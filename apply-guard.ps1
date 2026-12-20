param(
  [switch]$Enable,
  [switch]$Disable,
  [switch]$Status,
  [switch]$SkipInitialRunning,
  [string]$StartupDir = ''
)

$ErrorActionPreference = 'Stop'

$root = $PSScriptRoot
$backupDir = Join-Path $root 'backup'
$configPath = Join-Path $root 'config.json'
$guardVbs = Join-Path $root 'guard.vbs'
$guardPs1 = Join-Path $root 'guard.ps1'
$wscriptExe = Join-Path $env:WINDIR 'System32\wscript.exe'

. (Join-Path $root 'lib\windows-shortcuts.ps1')
. (Join-Path $root 'lib\windows-guard.ps1')

$configuredExe = ''
if ([IO.File]::Exists($configPath)) {
  try {
    $configuredExe = [string](Get-Content -LiteralPath $configPath -Raw -Encoding UTF8 | ConvertFrom-Json).antigravityExe
  } catch {}
}

if ($Enable) {
  $iconExe = Resolve-AntigravityExe @($configuredExe)
  [void](Enable-WallpaperGuard -RootDir $root -BackupDir $backupDir -GuardVbs $guardVbs -GuardPs1 $guardPs1 -WscriptExe $wscriptExe -StartupDir $StartupDir -IconExe $iconExe -StartNow -SkipInitialRunning:$SkipInitialRunning)
  $deadline = [DateTime]::UtcNow.AddSeconds(2.5)
  while ([DateTime]::UtcNow -lt $deadline) {
    if ((Get-GuardRunningPid -BackupDir $backupDir -GuardPs1 $guardPs1) -gt 0) { break }
    Start-Sleep -Milliseconds 180
  }
} elseif ($Disable) {
  [void](Disable-WallpaperGuard -BackupDir $backupDir -GuardVbs $guardVbs -GuardPs1 $guardPs1 -StartupDir $StartupDir)
}

$enabled = Test-GuardEnabled -GuardVbs $guardVbs -StartupDir $StartupDir
$guardPid = Get-GuardRunningPid -BackupDir $backupDir -GuardPs1 $guardPs1
$startupLnk = Get-GuardStartupShortcutPath -StartupDir $StartupDir

[ordered]@{
  ok = $true
  enabled = $enabled
  running = ($guardPid -gt 0)
  pid = $guardPid
  startupLnk = $startupLnk
} | ConvertTo-Json -Compress
