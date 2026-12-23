param(
  [switch]$SkipInitialRunning
)

$ErrorActionPreference = 'Continue'

$root = $PSScriptRoot
$backupDir = Join-Path $root 'backup'
$manifestPath = Join-Path $backupDir 'shortcuts.json'
$configPath = Join-Path $root 'config.json'
$launchPs1 = Join-Path $root 'launch.ps1'
$launchVbs = Join-Path $root 'launch.vbs'
$dialogScript = Join-Path $root 'ui-dialog.ps1'
$wscriptExe = Join-Path $env:WINDIR 'System32\wscript.exe'

. (Join-Path $root 'lib\windows-shortcuts.ps1')
. (Join-Path $root 'lib\windows-guard.ps1')
if (Test-Path -LiteralPath $dialogScript) {
  . $dialogScript
}

[IO.Directory]::CreateDirectory($backupDir) | Out-Null
$lockPath = Join-Path $backupDir 'guard.lock'
$pidPath = Join-Path $backupDir 'guard.pid'
$lockStream = $null
try {
  $lockStream = [IO.File]::Open($lockPath, 'OpenOrCreate', 'ReadWrite', 'None')
} catch {
  # Another guard instance is already running
  exit 0
}

function Read-GuardConfig {
  $cdpPort = 9222
  $serverPort = 17823
  $agExe = ''
  if ([IO.File]::Exists($configPath)) {
    try {
      $cfg = Get-Content -LiteralPath $configPath -Raw -Encoding UTF8 | ConvertFrom-Json
      if ($cfg.cdpPort) { $cdpPort = [int]$cfg.cdpPort }
      if ($cfg.serverPort) { $serverPort = [int]$cfg.serverPort }
      if ($cfg.antigravityExe) { $agExe = [string]$cfg.antigravityExe }
    } catch {}
  }
  return [pscustomobject]@{ cdpPort = $cdpPort; serverPort = $serverPort; antigravityExe = $agExe }
}

function Test-CdpReady {
  param([int]$Port)
  try {
    $resp = Invoke-WebRequest -Uri "http://127.0.0.1:$Port/json/version" -UseBasicParsing -TimeoutSec 1
    if ($resp.StatusCode -ne 200) { return $false }
    $info = $resp.Content | ConvertFrom-Json
    $combined = "$($info.Browser) $($info.'User-Agent')"
    if ($combined -match '(?i)antigravity') { return $true }
    if ($combined -match '(?i)\b(cursor|visual studio code|vscode|slack|discord|obsidian|notion|spotify)\b') { return $false }
    return ($combined -match '(?i)\belectron/')
  } catch {
    return $false
  }
}

try {
  [IO.File]::WriteAllText($pidPath, [string]$PID, (New-Object Text.UTF8Encoding($false)))

  $hasVisibleEditor = {
    $procs = @(Get-Process -Name 'Antigravity' -ErrorAction SilentlyContinue)
    return [bool](@($procs | Where-Object { $_.MainWindowHandle -ne 0 }).Count -gt 0)
  }

  $state = @{
    wasRunning = [bool]($SkipInitialRunning -and (& $hasVisibleEditor))
    pendingSince = $null
  }

  while ($true) {
    $cfg = Read-GuardConfig

    [void](Invoke-GuardTick -State $state `
      -IsAntigravityRunning $hasVisibleEditor `
      -HasWallpaperMode { (Test-AntigravityHasDebugArg -CdpPort $cfg.cdpPort) -or (Test-CdpReady -Port $cfg.cdpPort) } `
      -RepairShortcuts {
        [void](Repair-WallpaperShortcuts -RootDir $root -BackupDir $backupDir -ManifestPath $manifestPath -LauncherVbs $launchVbs -WscriptExe $wscriptExe -ConfiguredExe $cfg.antigravityExe)
      } `
      -PromptSwitch {
        if (Get-Command Show-AgyDialog -ErrorAction SilentlyContinue) {
          return (Show-AgyDialog `
            -Badge '壁纸守护提醒' `
            -Title '检测到原版 Antigravity 已启动' `
            -Message '当前窗口未以壁纸模式启动（可能由汉化脚本、自动更新或直接打开）。点击下方即可温和重启并启用动态壁纸。' `
            -Hint '如果现在不想切换，点「本次先不用」即可，本次运行不会再打扰，下次重新打开时就会自动恢复壁纸。' `
            -PrimaryText '重启并启用壁纸' `
            -SecondaryText '本次先不用')
        }
        return 'secondary'
      } `
      -LaunchWallpaperMode {
        Start-Process -FilePath 'powershell.exe' -ArgumentList ('-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -STA -File "{0}" -SkipRestartPrompt' -f $launchPs1) -WorkingDirectory $root -WindowStyle Hidden
      })

    Start-Sleep -Seconds 3
  }
} finally {
  if ([IO.File]::Exists($pidPath)) {
    Remove-Item -LiteralPath $pidPath -Force -ErrorAction SilentlyContinue
  }
  if ($lockStream) { $lockStream.Dispose() }
}
