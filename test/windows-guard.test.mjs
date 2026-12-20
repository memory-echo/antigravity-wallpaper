import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, mkdir, copyFile, readFile, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const exec = promisify(execFile);
const repo = fileURLToPath(new URL('../', import.meta.url));
const windows = { skip: process.platform !== 'win32' };

async function setupGuardFixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'agy guard 空格 '));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  await mkdir(path.join(root, 'lib'));
  await mkdir(path.join(root, 'backup'));
  await mkdir(path.join(root, 'startup'));
  for (const file of ['guard.vbs', 'guard.ps1', 'apply-guard.ps1', 'launch.ps1', 'lib/windows-shortcuts.ps1', 'lib/windows-guard.ps1']) {
    await copyFile(path.join(repo, file), path.join(root, file));
  }
  const exe = path.join(root, 'Portable App', 'Antigravity.exe');
  await mkdir(path.dirname(exe));
  await writeFile(exe, 'fixture only');
  const ps = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const run = (code, env = {}) => exec(
    ps,
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from("$ErrorActionPreference = 'Stop'\n" + code, 'utf16le').toString('base64')],
    { cwd: root, windowsHide: true, env: { ...process.env, AGY_FIXTURE: root, AGY_TEST_EXE: exe, ...env } }
  );
  return { root, exe, run };
}

test('Enable/Disable-WallpaperGuard creates and cleans up Startup shortcut in isolated folder with spaces', windows, async t => {
  const f = await setupGuardFixture(t);
  const { stdout } = await f.run([
    ". (Join-Path $env:AGY_FIXTURE 'lib\\windows-shortcuts.ps1')",
    ". (Join-Path $env:AGY_FIXTURE 'lib\\windows-guard.ps1')",
    "$startup = Join-Path $env:AGY_FIXTURE 'startup'",
    "$vbs = Join-Path $env:AGY_FIXTURE 'guard.vbs'",
    "$ps1 = Join-Path $env:AGY_FIXTURE 'guard.ps1'",
    "$bak = Join-Path $env:AGY_FIXTURE 'backup'",
    "$wscript = Join-Path $env:WINDIR 'System32\\wscript.exe'",
    "$lnk = Enable-WallpaperGuard -RootDir $env:AGY_FIXTURE -BackupDir $bak -GuardVbs $vbs -GuardPs1 $ps1 -WscriptExe $wscript -StartupDir $startup -IconExe $env:AGY_TEST_EXE",
    "$on = Test-GuardEnabled -GuardVbs $vbs -StartupDir $startup",
    "$removed = Disable-WallpaperGuard -BackupDir $bak -GuardVbs $vbs -GuardPs1 $ps1 -StartupDir $startup",
    "$off = Test-GuardEnabled -GuardVbs $vbs -StartupDir $startup",
    "@{ lnk = [IO.Path]::GetFileName($lnk); on = $on; removed = $removed; off = $off } | ConvertTo-Json -Compress",
  ].join('\n'));
  const res = JSON.parse(stdout.trim());
  assert.equal(res.lnk, 'Antigravity Wallpaper Guard.lnk');
  assert.equal(res.on, true);
  assert.equal(res.removed, true);
  assert.equal(res.off, false);
});

test('Invoke-GuardTick prompts once per vanilla launch, respects skip, and triggers switch on next launch', windows, async t => {
  const f = await setupGuardFixture(t);
  const { stdout } = await f.run([
    ". (Join-Path $env:AGY_FIXTURE 'lib\\windows-guard.ps1')",
    "$state = @{ wasRunning = $false; pendingSince = $null }",
    "$script:running = $true; $script:wpMode = $false; $script:choice = 'secondary'",
    "$script:prompts = 0; $script:repairs = 0; $script:launches = 0",
    "$tick = {",
    "  Invoke-GuardTick -State $state -IsAntigravityRunning { $script:running } -HasWallpaperMode { $script:wpMode } `",
    "    -RepairShortcuts { $script:repairs++ } -PromptSwitch { $script:prompts++; return $script:choice } -LaunchWallpaperMode { $script:launches++ }",
    "}",
    "# 1. Vanilla starts -> settles first, then prompts once after settle window",
    "$r1 = & $tick",
    "$state.pendingSince = [DateTime]::UtcNow.AddSeconds(-4)",
    "$r2 = & $tick",
    "# 2. Subsequent ticks while still running stay quiet",
    "$r3 = & $tick",
    "# 3. Antigravity exits -> resets and runs shortcut repair",
    "$script:running = $false",
    "$r4 = & $tick",
    "# 4. Relaunched in wallpaper mode -> never prompts",
    "$script:running = $true; $script:wpMode = $true",
    "$r5 = & $tick",
    "# 5. Exits and relaunches vanilla -> user clicks primary -> triggers LaunchWallpaperMode",
    "$script:running = $false; [void](& $tick)",
    "$script:running = $true; $script:wpMode = $false; $script:choice = 'primary'",
    "[void](& $tick); $state.pendingSince = [DateTime]::UtcNow.AddSeconds(-4)",
    "$r6 = & $tick",
    "@{ r1=$r1; r2=$r2; r3=$r3; r4=$r4; r5=$r5; r6=$r6; prompts=$script:prompts; repairs=$script:repairs; launches=$script:launches } | ConvertTo-Json -Compress",
  ].join('\n'));
  const res = JSON.parse(stdout.trim());
  assert.equal(res.r1, 'settling');
  assert.equal(res.r2, 'skipped');
  assert.equal(res.r3, 'active');
  assert.equal(res.r4, 'idle');
  assert.equal(res.r5, 'wallpaper-active');
  assert.equal(res.r6, 'switched');
  assert.equal(res.prompts, 2);
  assert.equal(res.repairs, 4);
  assert.equal(res.launches, 1);
});

test('launch.ps1 -SkipRestartPrompt avoids duplicate restart confirmation when invoked from guard', windows, async t => {
  const f = await setupGuardFixture(t);
  await writeFile(path.join(f.root, 'config.json'), JSON.stringify({ antigravityExe: f.exe }));
  await f.run([
    "$editor = [pscustomobject]@{MainWindowHandle=1}",
    "$editor | Add-Member -MemberType ScriptMethod -Name CloseMainWindow -Value {",
    "  [IO.File]::WriteAllText((Join-Path $env:AGY_FIXTURE 'closed-directly'), 'yes'); return $true",
    "}",
    "function Get-Process { param($Name,$ErrorAction) return $editor }",
    "function Start-Process { throw 'Unexpected relaunch' }",
    "function Invoke-WebRequest { param($Uri,[switch]$UseBasicParsing,$TimeoutSec)",
    "  if ($Uri -like '*/api/health') { return @{ Content='{\"ok\":true,\"pid\":123,\"app\":\"antigravity-wallpaper\"}' } }",
    "  throw 'No CDP'",
    "}",
    "function Show-AgyDialog { param($Title,$Message,$Badge,$Hint,$PrimaryText,$SecondaryText)",
    "  if ($Title -eq '检测到原版 Antigravity 正在运行') { throw 'Duplicate restart prompt shown!' }",
    "  if ($Title -eq '正在等待编辑器退出') { return 'secondary' }",
    "  throw $Title",
    "}",
    "& (Join-Path $env:AGY_FIXTURE 'launch.ps1') -SkipRestartPrompt",
  ].join('\n'));
  assert.equal(await readFile(path.join(f.root, 'closed-directly'), 'utf8'), 'yes');
});
