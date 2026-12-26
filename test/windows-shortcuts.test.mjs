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

async function setup(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'agy test 空格 '));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  await mkdir(path.join(root, 'lib'));
  for (const file of ['launch.vbs', 'launch.ps1', 'apply-shortcut.ps1', 'restore-shortcut.ps1', 'lib/windows-shortcuts.ps1']) {
    await copyFile(path.join(repo, file), path.join(root, file));
  }
  const exe = path.join(root, 'Portable App', 'Antigravity.exe');
  await mkdir(path.dirname(exe));
  await writeFile(exe, 'fixture only: never executed');
  const ps = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const options = { cwd: root, windowsHide: true, env: { ...process.env, AGY_FIXTURE: root, AGY_TEST_EXE: exe } };
  const run = (code, env = {}) => exec(ps, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-EncodedCommand', Buffer.from("$ErrorActionPreference = 'Stop'\n" + code, 'utf16le').toString('base64')],
    { ...options, env: { ...options.env, ...env } });
  const bind = (name, ...extra) => exec(ps, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-File', path.join(root, 'apply-shortcut.ps1'), '-ShortcutPath', path.join(root, name), ...extra], options);
  const restore = () => exec(ps, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-File', path.join(root, 'restore-shortcut.ps1')], options);
  const manifest = async () => JSON.parse(await readFile(path.join(root, 'backup', 'shortcuts.json'), 'utf8'));
  const original = name => run([
    "$ws = New-Object -ComObject WScript.Shell",
    "$link = $ws.CreateShortcut((Join-Path $env:AGY_FIXTURE $env:AGY_LINK))",
    "$link.TargetPath = $env:AGY_TEST_EXE",
    "$link.Arguments = '\"C:\\Work Space\\sample.code-workspace\"'",
    "$link.WorkingDirectory = $env:AGY_FIXTURE",
    "$link.Save()",
  ].join('\n'), { AGY_LINK: name });
  return { root, exe, options, run, bind, restore, manifest, original };
}

test('Windows preserves link targets, workspace arguments and working directories through launch and restore', windows, async t => {
  const f = await setup(t);
  const link = 'Workshop.lnk';
  await f.original(link);
  const alternate = path.join(f.root, 'Other Install', 'Antigravity.exe');
  await mkdir(path.dirname(alternate));
  await writeFile(alternate, 'another fixture');
  await writeFile(path.join(f.root, 'config.json'), JSON.stringify({ antigravityExe: alternate }));
  const originalBytes = await readFile(path.join(f.root, link));
  await f.bind(link);
  const [[key, entry]] = Object.entries(await f.manifest());
  assert.equal(entry.exe, f.exe);
  assert.equal(entry.arguments, '"C:\\Work Space\\sample.code-workspace"');
  assert.equal(entry.workingDirectory, f.root);
  await f.bind(link);
  assert.deepEqual(Object.keys(await f.manifest()), [key]);

  await writeFile(path.join(f.root, 'server.mjs'),
    "import fs from 'node:fs'; fs.writeFileSync(new URL('./helper-started', import.meta.url), 'ok');");
  // Exercise the real launch script and real Node argument parsing. Only the fixture's node script can start.
  await f.run([
    "function Get-Process { param($Name,$ErrorAction) if ($Name -ne 'Antigravity') { throw 'Unexpected process query' } }",
    "function Invoke-WebRequest { param($Uri,[switch]$UseBasicParsing,$TimeoutSec)",
    "  if ($Uri -like '*/api/health' -and (Test-Path -LiteralPath (Join-Path $env:AGY_FIXTURE 'helper-started'))) {",
    "    return @{ StatusCode=200; Content='{\"ok\":true,\"pid\":123,\"app\":\"antigravity-wallpaper\"}' }",
    "  }; throw 'Fixture endpoint is offline'",
    "}",
    "function Start-Process { param($FilePath,$ArgumentList,$WorkingDirectory,$WindowStyle,[switch]$PassThru)",
    "  if ($FilePath -eq $env:AGY_TEST_EXE) {",
    "    $result = @{exe=$FilePath;args=$ArgumentList;cwd=$WorkingDirectory} | ConvertTo-Json",
    "    [IO.File]::WriteAllText((Join-Path $env:AGY_FIXTURE 'launch-result.json'),$result); return",
    "  }",
    "  if ([IO.Path]::GetFileName($FilePath) -ne 'node.exe' -or $WorkingDirectory -ne $env:AGY_FIXTURE) { throw 'Unexpected process launch' }",
    "  Microsoft.PowerShell.Management\\Start-Process @PSBoundParameters -Wait",
    "}",
    "& (Join-Path $env:AGY_FIXTURE 'launch.ps1') -ShortcutKey $env:AGY_KEY",
  ].join('\n'), { AGY_KEY: key });
  const launched = JSON.parse(await readFile(path.join(f.root, 'launch-result.json'), 'utf8'));
  assert.equal(launched.exe, f.exe);
  assert.equal(launched.cwd, f.root);
  assert.match(launched.args, /--remote-debugging-address=127\.0\.0\.1/);
  assert.ok(launched.args.endsWith(entry.arguments));
  await f.restore();
  assert.deepEqual(await readFile(path.join(f.root, link)), originalBytes);
});

test('Windows removes a repeatedly installed dedicated link and preserves a user replacement', windows, async t => {
  const f = await setup(t);
  const name = 'Antigravity (Wallpaper).lnk';
  await f.bind(name, '-Dedicated', '-AntigravityExe', f.exe);
  await f.bind(name, '-Dedicated', '-AntigravityExe', f.exe);
  assert.equal(Object.values(await f.manifest())[0].created, true);
  await f.restore();
  await assert.rejects(readFile(path.join(f.root, name)), { code: 'ENOENT' });
  await f.bind(name, '-Dedicated', '-AntigravityExe', f.exe);
  await f.original(name);
  const replacement = await readFile(path.join(f.root, name));
  await f.restore();
  assert.deepEqual(await readFile(path.join(f.root, name)), replacement);
});

test('Windows restores each available link and keeps only locked entries for retry', windows, async t => {
  const f = await setup(t);
  const originals = new Map();
  for (const name of ['Desktop.lnk', 'Start.lnk', 'Taskbar.lnk']) {
    await f.original(name);
    originals.set(name, await readFile(path.join(f.root, name)));
    await f.bind(name);
  }
  const result = await f.run([
    "$lock = [IO.File]::Open((Join-Path $env:AGY_FIXTURE 'Start.lnk'),'Open','ReadWrite','None')",
    "try { & (Join-Path $env:AGY_FIXTURE 'restore-shortcut.ps1'); $code = $LASTEXITCODE } finally { $lock.Dispose() }",
    "Write-Output ('RESTORE_EXIT=' + $code)",
  ].join('\n'));
  assert.match(result.stdout, /RESTORE_EXIT=1/);
  assert.deepEqual(Object.values(await f.manifest()).map(e => path.basename(e.lnk)), ['Start.lnk']);
  for (const name of ['Desktop.lnk', 'Taskbar.lnk']) {
    assert.deepEqual(await readFile(path.join(f.root, name)), originals.get(name));
  }
  await f.restore();
  assert.deepEqual(await readFile(path.join(f.root, 'Start.lnk')), originals.get('Start.lnk'));
  assert.deepEqual(await f.manifest(), {});
});

test('Windows restores a legacy manifest that backed up its own dedicated wrapper', windows, async t => {
  const f = await setup(t);
  const name = 'Antigravity (Wallpaper).lnk';
  const lnk = path.join(f.root, name);
  const bak = 'Antigravity.custom.lnk.bak';
  await f.bind(name, '-AntigravityExe', f.exe);
  await copyFile(lnk, path.join(f.root, 'backup', bak));
  await writeFile(path.join(f.root, 'backup', 'shortcuts.json'), JSON.stringify({ custom: { name, lnk, bak, created: false } }));
  await f.restore();
  await assert.rejects(readFile(lnk), { code: 'ENOENT' });
  assert.deepEqual(await f.manifest(), {});
});

test('the VBS entry point forwards the shortcut key from a path containing spaces', windows, async t => {
  const f = await setup(t);
  const marker = path.join(f.root, 'vbs-result');
  await writeFile(path.join(f.root, 'launch.ps1'), [
    'param([string]$ShortcutKey)',
    "[IO.File]::WriteAllText((Join-Path $PSScriptRoot 'vbs-result'), $ShortcutKey)",
  ].join('\n'));
  await exec('cscript.exe', ['//nologo', path.join(f.root, 'launch.vbs'), 'sample-1'], f.options);
  let result;
  for (let i = 0; i < 100 && !result; i++) {
    result = await readFile(marker, 'utf8').catch(() => '');
    if (!result) await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.equal(result, 'sample-1');
});

test('wallpaper mode replaces existing debugger switches and retains quoted workspace arguments', windows, async t => {
  const f = await setup(t);
  const workspace = '"C:\\Work Space\\my --remote-debugging-port=1234 project.code-workspace"';
  const positional = '-- --remote-debugging-port=9821';
  const original = [workspace, '--remote-debugging-port', '9311', '"--remote-debugging-address=localhost"', '--remote-debugging-pipe', '--new-window', positional].join(' ');
  const result = await f.run([
    ". (Join-Path $env:AGY_FIXTURE 'lib\\windows-shortcuts.ps1')",
    'Get-WallpaperLaunchArguments $env:AGY_ARGS 9222',
  ].join('\n'), { AGY_ARGS: original });
  assert.equal(result.stdout.trim(), `--remote-debugging-port=9222 --remote-debugging-address=127.0.0.1 ${workspace} --new-window ${positional}`);
});

test('a user can cancel a restart while the editor is still waiting to save', windows, async t => {
  const f = await setup(t);
  await writeFile(path.join(f.root, 'config.json'), JSON.stringify({ antigravityExe: f.exe }));
  await f.run([
    "$editor = [pscustomobject]@{MainWindowHandle=1}",
    "$editor | Add-Member -MemberType ScriptMethod -Name CloseMainWindow -Value {",
    "  [IO.File]::WriteAllText((Join-Path $env:AGY_FIXTURE 'close-requested'), 'yes'); return $true",
    "}",
    "function Get-Process { param($Name,$ErrorAction) return $editor }",
    "function Stop-Process { throw 'Unexpected forced shutdown' }",
    "function Start-Process { throw 'Unexpected relaunch' }",
    "function Invoke-WebRequest { param($Uri,[switch]$UseBasicParsing,$TimeoutSec)",
    "  if ($Uri -like '*/api/health') { return @{ Content='{\"ok\":true,\"pid\":123,\"app\":\"antigravity-wallpaper\"}' } }",
    "  throw 'Fixture editor has no debug endpoint'",
    "}",
    "function Show-AgyDialog { param($Title,$Message,$Badge,$Hint,$PrimaryText,$SecondaryText)",
    "  if ($Title -eq '检测到原版 Antigravity 正在运行') { return 'primary' }",
    "  if ($Title -ne '正在等待编辑器退出') { throw $Title }",
    "  [IO.File]::WriteAllText((Join-Path $env:AGY_FIXTURE 'cancelled'), 'yes'); return 'secondary'",
    "}",
    "& (Join-Path $env:AGY_FIXTURE 'launch.ps1')",
  ].join('\n'));
  assert.equal(await readFile(path.join(f.root, 'close-requested'), 'utf8'), 'yes');
  assert.equal(await readFile(path.join(f.root, 'cancelled'), 'utf8'), 'yes');
});

test('apply-shortcut tolerates malformed config.json and rolls back journal & backup on read-only shortcut failure', windows, async t => {
  const f = await setup(t);
  await writeFile(path.join(f.root, 'config.json'), '{ invalid json');
  const writable = 'Writable.lnk';
  await f.original(writable);
  await f.bind(writable);
  assert.equal(Object.keys(await f.manifest()).length, 1);

  const readonlyName = 'ReadOnly.lnk';
  const readonlyPath = path.join(f.root, readonlyName);
  await f.original(readonlyName);
  const originalBytes = await readFile(readonlyPath);
  const result = await f.run([
    "$item = Get-Item -LiteralPath (Join-Path $env:AGY_FIXTURE 'ReadOnly.lnk')",
    "$item.IsReadOnly = $true",
    "try { & (Join-Path $env:AGY_FIXTURE 'apply-shortcut.ps1') -ShortcutPath $item.FullName; $code = $LASTEXITCODE } finally { $item.IsReadOnly = $false }",
    "Write-Output ('BIND_EXIT=' + $code)",
  ].join('\n'));
  assert.match(result.stdout, /BIND_EXIT=1/);
  assert.deepEqual(await readFile(readonlyPath), originalBytes);
  const entries = Object.values(await f.manifest());
  assert.deepEqual(entries.map(e => path.basename(e.lnk)), [writable]);
  await f.restore();
  assert.deepEqual(await f.manifest(), {});
});

test('launch.ps1 notifies the user when shortcuts.json is corrupted instead of crashing silently', windows, async t => {
  const f = await setup(t);
  await mkdir(path.join(f.root, 'backup'), { recursive: true });
  await writeFile(path.join(f.root, 'backup', 'shortcuts.json'), '{ broken manifest');
  const result = await f.run([
    "function Show-AgyDialog { param($Title,$Message,$Badge,$Hint,$PrimaryText,$SecondaryText)",
    "  [IO.File]::WriteAllText((Join-Path $env:AGY_FIXTURE 'notice-title'), $Title); return 'primary'",
    "}",
    "& (Join-Path $env:AGY_FIXTURE 'launch.ps1') -ShortcutKey 'desktop'",
    "Write-Output ('LAUNCH_EXIT=' + $LASTEXITCODE)",
  ].join('\n'));
  assert.match(result.stdout, /LAUNCH_EXIT=1/);
  assert.equal(await readFile(path.join(f.root, 'notice-title'), 'utf8'), '快捷方式绑定清单无法读取');
});

test('launch.ps1 stops a newly spawned helper if the user cancels restart while waiting to save', windows, async t => {
  const f = await setup(t);
  await writeFile(path.join(f.root, 'config.json'), JSON.stringify({ antigravityExe: f.exe }));
  await f.run([
    "$script:helperStarted = $false",
    "$editor = [pscustomobject]@{MainWindowHandle=1}",
    "$editor | Add-Member -MemberType ScriptMethod -Name CloseMainWindow -Value { return $true }",
    "function Get-Process { param($Name,$ErrorAction) return $editor }",
    "function Stop-Process { param($Id,$ErrorAction)",
    "  [IO.File]::WriteAllText((Join-Path $env:AGY_FIXTURE 'stopped-helper-pid'), [string]$Id)",
    "}",
    "function Start-Process { param($FilePath,$ArgumentList,$WorkingDirectory,$WindowStyle,[switch]$PassThru)",
    "  if ([IO.Path]::GetFileName($FilePath) -ne 'node.exe') { throw 'Unexpected process launch' }",
    "  $script:helperStarted = $true",
    "  return [pscustomobject]@{ Id = 424242; HasExited = $false }",
    "}",
    "function Invoke-WebRequest { param($Uri,[switch]$UseBasicParsing,$TimeoutSec)",
    "  if ($Uri -like '*/api/health' -and $script:helperStarted) { return @{ Content='{\"ok\":true,\"pid\":424242,\"app\":\"antigravity-wallpaper\"}' } }",
    "  throw 'Fixture endpoint is offline'",
    "}",
    "function Show-AgyDialog { param($Title,$Message,$Badge,$Hint,$PrimaryText,$SecondaryText)",
    "  if ($Title -eq '检测到原版 Antigravity 正在运行') { return 'primary' }",
    "  if ($Title -eq '正在等待编辑器退出') { return 'secondary' }",
    "  throw $Title",
    "}",
    "& (Join-Path $env:AGY_FIXTURE 'launch.ps1')",
  ].join('\n'));
  assert.equal(await readFile(path.join(f.root, 'stopped-helper-pid'), 'utf8'), '424242');
});

test('apply-shortcut -Repair self-heals shortcuts overwritten by Antigravity updates and ignores non-Antigravity replacements', windows, async t => {
  const f = await setup(t);
  const startLnk = 'StartMenu.lnk';
  const otherLnk = 'Other.lnk';
  await f.original(startLnk);
  await f.original(otherLnk);
  const startOrigBytes = await readFile(path.join(f.root, startLnk));
  await f.bind(startLnk);
  await f.bind(otherLnk);

  // Simulate Antigravity auto-update overwriting StartMenu.lnk back to Antigravity.exe
  await f.original(startLnk);
  // Simulate user replacing Other.lnk with an unrelated app (notepad.exe)
  await f.run([
    "$ws = New-Object -ComObject WScript.Shell",
    "$link = $ws.CreateShortcut((Join-Path $env:AGY_FIXTURE 'Other.lnk'))",
    "$link.TargetPath = (Join-Path $env:WINDIR 'System32\\notepad.exe')",
    "$link.Arguments = ''",
    "$link.Save()",
  ].join('\n'));

  const repairRes = await f.run([
    "& (Join-Path $env:AGY_FIXTURE 'apply-shortcut.ps1') -Repair",
  ].join('\n'));
  assert.match(repairRes.stdout, /StartMenu\.lnk/);

  const inspect = await f.run([
    "$ws = New-Object -ComObject WScript.Shell",
    "$s = $ws.CreateShortcut((Join-Path $env:AGY_FIXTURE 'StartMenu.lnk'))",
    "$o = $ws.CreateShortcut((Join-Path $env:AGY_FIXTURE 'Other.lnk'))",
    "@{ startTarget = [IO.Path]::GetFileName($s.TargetPath); startArgs = $s.Arguments; otherTarget = [IO.Path]::GetFileName($o.TargetPath) } | ConvertTo-Json -Compress",
  ].join('\n'));
  const details = JSON.parse(inspect.stdout.trim());
  assert.equal(details.startTarget.toLowerCase(), 'wscript.exe');
  assert.match(details.startArgs, /launch\.vbs/);
  assert.equal(details.otherTarget.toLowerCase(), 'notepad.exe');

  // Restore still cleanly recovers original StartMenu.lnk bytes, and subsequent -Repair is a no-op
  await f.restore();
  assert.deepEqual(await readFile(path.join(f.root, startLnk)), startOrigBytes);
  assert.deepEqual(await f.manifest(), {});
  const afterRestore = await f.run("& (Join-Path $env:AGY_FIXTURE 'apply-shortcut.ps1') -Repair");
  assert.equal(afterRestore.stdout.trim(), '');
});

test('apply-shortcut adopts a previously bound shortcut after the user moves it into a subfolder', windows, async t => {
  const f = await setup(t);
  const oldName = 'Desktop.lnk';
  await f.original(oldName);
  const origBytes = await readFile(path.join(f.root, oldName));
  await f.bind(oldName);
  const [[origKey, origEntry]] = Object.entries(await f.manifest());

  const movedDir = path.join(f.root, 'Tools', 'Google');
  const movedPath = path.join(movedDir, 'Antigravity.lnk');
  await mkdir(movedDir, { recursive: true });
  await f.run([
    "Move-Item -LiteralPath (Join-Path $env:AGY_FIXTURE 'Desktop.lnk') -Destination $env:AGY_MOVED",
  ].join('\n'), { AGY_MOVED: movedPath });

  await f.run([
    "& (Join-Path $env:AGY_FIXTURE 'apply-shortcut.ps1') -ShortcutPath $env:AGY_MOVED",
  ].join('\n'), { AGY_MOVED: movedPath });

  const updated = await f.manifest();
  assert.deepEqual(Object.keys(updated), [origKey]);
  assert.equal(updated[origKey].lnk, movedPath);
  assert.equal(updated[origKey].bak, origEntry.bak);

  await f.restore();
  assert.deepEqual(await readFile(movedPath), origBytes);
});

test('apply-shortcut -Mode usage-only persists mode safely, preserves existing settings, recovers corrupt config and skips splash on launch', windows, async t => {
  const f = await setup(t);
  const link = 'Antigravity.lnk';
  await f.original(link);

  // 1. Existing config fields are preserved when enabling usage-only mode
  const cfgPath = path.join(f.root, 'config.json');
  await writeFile(cfgPath, JSON.stringify({
    serverPort: 17999,
    splashEnabled: true,
    usageBar: { enabled: false, showClaude: false },
  }, null, 2), 'utf8');

  const out1 = await f.bind(link, '-Mode', 'usage-only');
  assert.match(out1.stdout, /usage-only/);
  const cfg1 = JSON.parse(await readFile(cfgPath, 'utf8'));
  assert.equal(cfg1.appMode, 'usage-only');
  assert.equal(cfg1.serverPort, 17999);
  assert.equal(cfg1.usageBar.enabled, true);
  assert.equal(cfg1.usageBar.showClaude, false);

  // 2. Re-running without -Mode preserves existing appMode (update-safe)
  await f.bind(link);
  const cfg2 = JSON.parse(await readFile(cfgPath, 'utf8'));
  assert.equal(cfg2.appMode, 'usage-only');

  // 3. Switching back to full mode via -Mode full preserves other fields
  await f.bind(link, '-Mode', 'full');
  const cfg3 = JSON.parse(await readFile(cfgPath, 'utf8'));
  assert.equal(cfg3.appMode, 'full');
  assert.equal(cfg3.serverPort, 17999);

  // 4. Corrupt config.json is backed up before writing -UsageBarOnly
  await writeFile(cfgPath, '{ broken json', 'utf8');
  await f.bind(link, '-UsageBarOnly');
  const cfg4 = JSON.parse(await readFile(cfgPath, 'utf8'));
  assert.equal(cfg4.appMode, 'usage-only');
  assert.equal(cfg4.usageBar.enabled, true);
  const files = await f.run("Get-ChildItem -LiteralPath $env:AGY_FIXTURE -Filter 'config.json.corrupt.*.bak' -Name");
  assert.match(files.stdout, /config\.json\.corrupt\.\d+\.bak/);

  // 5. launch.ps1 skips splash.ps1 in usage-only mode even if splashEnabled is true
  await writeFile(cfgPath, JSON.stringify({ appMode: 'usage-only', splashEnabled: true }), 'utf8');
  await writeFile(path.join(f.root, 'splash.ps1'), 'Write-Output "should-not-run"', 'utf8');
  await writeFile(path.join(f.root, 'server.mjs'),
    "import fs from 'node:fs'; fs.writeFileSync(new URL('./helper-started', import.meta.url), 'ok');");
  const [[key]] = Object.entries(await f.manifest());
  await f.run([
    "function Get-Process { param($Name,$ErrorAction) if ($Name -ne 'Antigravity') { throw 'Unexpected process query' } }",
    "function Invoke-WebRequest { param($Uri,[switch]$UseBasicParsing,$TimeoutSec)",
    "  if ($Uri -like '*/api/health' -and (Test-Path -LiteralPath (Join-Path $env:AGY_FIXTURE 'helper-started'))) {",
    "    return @{ StatusCode=200; Content='{\"ok\":true,\"pid\":123,\"app\":\"antigravity-wallpaper\",\"appMode\":\"usage-only\"}' }",
    "  }; throw 'Fixture endpoint is offline'",
    "}",
    "function Start-Process { param($FilePath,$ArgumentList,$WorkingDirectory,$WindowStyle,[switch]$PassThru)",
    "  if ($ArgumentList -match 'splash\\.ps1') { throw 'Splash should not start in usage-only mode' }",
    "  if ($FilePath -eq $env:AGY_TEST_EXE) {",
    "    [IO.File]::WriteAllText((Join-Path $env:AGY_FIXTURE 'launch-ok.txt'), 'ok'); return",
    "  }",
    "  if ([IO.Path]::GetFileName($FilePath) -ne 'node.exe') { throw 'Unexpected process launch: ' + $FilePath }",
    "  Microsoft.PowerShell.Management\\Start-Process @PSBoundParameters -Wait",
    "}",
    "& (Join-Path $env:AGY_FIXTURE 'launch.ps1') -ShortcutKey $env:AGY_KEY",
  ].join('\n'), { AGY_KEY: key });
  assert.equal(await readFile(path.join(f.root, 'launch-ok.txt'), 'utf8'), 'ok');
});
