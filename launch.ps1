param(
  [ValidatePattern('^[a-zA-Z0-9_-]{1,80}$')][string]$ShortcutKey,
  [switch]$SkipRestartPrompt
)

$ErrorActionPreference = 'Stop'

$root = $PSScriptRoot
$configPath = Join-Path $root 'config.json'
$serverScript = Join-Path $root 'server.mjs'
$splashScript = Join-Path $root 'splash.ps1'
$dialogScript = Join-Path $root 'ui-dialog.ps1'

if (Test-Path -LiteralPath $dialogScript) {
  . $dialogScript
}

function Show-NiceNotice {
  param(
    [string]$Title,
    [string]$Message,
    [string]$Badge = 'Antigravity Wallpaper',
    [string]$Hint = '',
    [string]$PrimaryText = '知道了',
    [string]$SecondaryText = ''
  )
  if (Get-Command Show-AgyDialog -ErrorAction SilentlyContinue) {
    return (Show-AgyDialog -Title $Title -Message $Message -Badge $Badge -Hint $Hint -PrimaryText $PrimaryText -SecondaryText $SecondaryText)
  }
  return 'close'
}

. (Join-Path $root 'lib\windows-shortcuts.ps1')

function Get-NodeMajorVersion {
  param([string]$NodeExePath)
  try {
    $ver = (& $NodeExePath -v 2>$null | Out-String).Trim()
    if ($ver -match '^v(\d+)\.') {
      return [pscustomobject]@{ Raw = $ver; Major = [int]$Matches[1] }
    }
  } catch {}
  return [pscustomobject]@{ Raw = ''; Major = 0 }
}

function Resolve-NodeExe {
  $candidates = New-Object System.Collections.Generic.List[string]
  $add = {
    param([string]$p)
    if ($p -and (Test-Path -LiteralPath $p) -and (-not $candidates.Contains($p))) {
      $candidates.Add($p)
    }
  }

  $nodeCmd = Get-Command 'node.exe' -ErrorAction SilentlyContinue
  if ($nodeCmd -and $nodeCmd.Source) { & $add $nodeCmd.Source }
  $toolsNodeDir = Join-Path $root 'tools\node'
  & $add (Join-Path $toolsNodeDir 'node.exe')
  if (Test-Path -LiteralPath $toolsNodeDir) {
    Get-ChildItem -LiteralPath $toolsNodeDir -Directory -ErrorAction SilentlyContinue |
      Sort-Object Name -Descending |
      ForEach-Object { & $add (Join-Path $_.FullName 'node.exe') }
  }
  if ($env:NVM_SYMLINK) { & $add (Join-Path $env:NVM_SYMLINK 'node.exe') }
  if ($env:LOCALAPPDATA) { & $add (Join-Path $env:LOCALAPPDATA 'Programs\nodejs\node.exe') }
  if ($env:ProgramFiles) { & $add (Join-Path $env:ProgramFiles 'nodejs\node.exe') }
  if (${env:ProgramFiles(x86)}) { & $add (Join-Path ${env:ProgramFiles(x86)} 'nodejs\node.exe') }
  if ($env:USERPROFILE) {
    & $add (Join-Path $env:USERPROFILE 'scoop\shims\node.exe')
    & $add (Join-Path $env:USERPROFILE '.volta\bin\node.exe')
  }
  if ($env:APPDATA) {
    $nvmRoot = Join-Path $env:APPDATA 'nvm'
    if (Test-Path -LiteralPath $nvmRoot) {
      Get-ChildItem -LiteralPath $nvmRoot -Directory -ErrorAction SilentlyContinue |
        Sort-Object Name -Descending |
        ForEach-Object { & $add (Join-Path $_.FullName 'node.exe') }
    }
  }

  if ($candidates.Count -eq 0) { return $null }
  foreach ($c in $candidates) {
    $v = Get-NodeMajorVersion -NodeExePath $c
    if ($v.Major -ge 22) { return $c }
  }
  return $candidates[0]
}

function Get-WallpaperServiceState {
  try {
    $resp = Invoke-WebRequest -Uri "http://127.0.0.1:$serverPort/api/health" -UseBasicParsing -TimeoutSec 1
  } catch {
    if ($_.Exception.Response) { return 'foreign' }
    return 'none'
  }
  try {
    $info = $resp.Content | ConvertFrom-Json
    if ($info.ok -eq $true -and $info.pid -gt 0 -and
        ($info.app -eq 'antigravity-wallpaper' -or (-not $info.app -and $info.version -eq '1.1.0'))) { return 'ready' }
  } catch {}
  return 'foreign'
}

function Get-CdpEndpointState {
  param([int]$Port, [int]$TimeoutSec = 1)
  try {
    $resp = Invoke-WebRequest -Uri "http://127.0.0.1:$Port/json/version" -UseBasicParsing -TimeoutSec $TimeoutSec
  } catch {
    if ($_.Exception.Response) { return 'foreign' }
    return 'none'
  }
  try {
    if ($resp.StatusCode -ne 200) { return 'foreign' }
    $info = $resp.Content | ConvertFrom-Json
    $combined = "$($info.Browser) $($info.'User-Agent')"
    if ($combined -match '(?i)antigravity') { return 'antigravity' }
    if ($combined -match '(?i)\b(cursor|visual studio code|vscode|slack|discord|obsidian|notion|spotify)\b') { return 'foreign' }
    if ($combined -match '(?i)\belectron/') { return 'antigravity' }
    return 'foreign'
  } catch {
    return 'foreign'
  }
}

$serverPort = 17823
$cdpPort = 9222
$splashEnabled = $false
$appMode = 'full'
$configuredAgExe = ''

if (Test-Path -LiteralPath $configPath) {
  try {
    $cfg = Get-Content -LiteralPath $configPath -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($cfg.serverPort) { $serverPort = [int]$cfg.serverPort }
    if ($cfg.cdpPort) { $cdpPort = [int]$cfg.cdpPort }
    if ($null -ne $cfg.splashEnabled) { $splashEnabled = [bool]$cfg.splashEnabled }
    if ($cfg.appMode -eq 'usage-only') { $appMode = 'usage-only' }
    if ($cfg.antigravityExe) { $configuredAgExe = [string]$cfg.antigravityExe }
  } catch {
  }
}
$isUsageOnly = ($appMode -eq 'usage-only')
$modeNoun = if ($isUsageOnly) { '状态条' } else { '壁纸' }
$badgeText = if ($isUsageOnly) { 'Antigravity Status Bar' } else { 'Antigravity Wallpaper' }

$launchProfile = $null
if ($ShortcutKey) {
  $manifestPath = Join-Path $root 'backup\shortcuts.json'
  try {
    $manifest = Read-ShortcutManifest $manifestPath
  } catch {
    [void](Show-NiceNotice -Title '快捷方式绑定清单无法读取' -Message $_.Exception.Message -Hint '请检查 backup\shortcuts.json，或重新运行 install-shortcut.vbs 修复绑定后再试。')
    exit 1
  }
  $launchProfile = $manifest[$ShortcutKey]
  if (-not $launchProfile) {
    [void](Show-NiceNotice -Title '找不到这个快捷方式的绑定记录' -Message '请重新运行 install-shortcut.vbs 后再打开。')
    exit 1
  }
}
$rememberedFile = Join-Path $root 'backup\antigravity-path.txt'
$rememberedExe = if ([IO.File]::Exists($rememberedFile)) { [IO.File]::ReadAllText($rememberedFile).Trim() }
$antigravityExe = Resolve-AntigravityExe @($launchProfile.exe, $configuredAgExe, $rememberedExe)
if (-not $antigravityExe) {
  $choice = Show-NiceNotice -Title '未自动找到 Antigravity.exe' -Message '请选择已安装的 Antigravity.exe，启动器会记住这个位置。' -PrimaryText '选择程序' -SecondaryText '取消'
  if ($choice -ne 'primary') { exit 0 }
  $antigravityExe = Resolve-AntigravityExe @((Select-AntigravityExe))
  if (-not $antigravityExe) { exit 0 }
  [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($rememberedFile)) | Out-Null
  [IO.File]::WriteAllText($rememberedFile, $antigravityExe)
}

function Start-Editor {
  param([switch]$Wallpaper)
  $params = @{ FilePath = $antigravityExe }
  $arguments = [string]$launchProfile.arguments
  if ($Wallpaper) { $arguments = Get-WallpaperLaunchArguments $arguments $cdpPort }
  if ($arguments) { $params.ArgumentList = $arguments }
  if ($launchProfile.workingDirectory -and [IO.Directory]::Exists($launchProfile.workingDirectory)) {
    $params.WorkingDirectory = $launchProfile.workingDirectory
  }
  Start-Process @params
}

$cdpState = Get-CdpEndpointState -Port $cdpPort
$serviceState = Get-WallpaperServiceState
if ($cdpState -eq 'foreign' -or $serviceState -eq 'foreign') {
  $busyPort = if ($cdpState -eq 'foreign') { $cdpPort } else { $serverPort }
  [void](Show-NiceNotice -Title "本地端口 $busyPort 已被其他程序占用" -Message '请关闭占用端口的程序，或参考 config.example.json 修改 cdpPort / serverPort 后重试。')
  exit 1
}

if ($serviceState -ne 'ready') {
  $nodeExe = Resolve-NodeExe
  if (-not $nodeExe -or (Get-NodeMajorVersion $nodeExe).Major -lt 22) {
    $choice = Show-NiceNotice -Title '需要可用的 Node.js 22+' -Message '安装 Node.js 22 或更新版本，也可以将便携版放入 tools\node。' -PrimaryText '前往官网下载 Node.js' -SecondaryText '先打开原版 Antigravity'
    if ($choice -eq 'primary') { Start-Process 'https://nodejs.org/' }
    if ($choice -eq 'secondary') { Start-Editor }
    exit 0
  }
}

$isAgRunning = [bool](Get-Process -Name 'Antigravity' -ErrorAction SilentlyContinue)
$needsRestart = $isAgRunning -and $cdpState -ne 'antigravity'
if ($needsRestart -and (-not $SkipRestartPrompt)) {
  $choice = Show-NiceNotice -Badge $badgeText -Title '检测到原版 Antigravity 正在运行' -Message "请保存工作。启动器会请求正常关闭窗口，等待编辑器退出后再以${modeNoun}模式打开。" -PrimaryText "重启并启用${modeNoun}" -SecondaryText '暂不重启'
  if ($choice -ne 'primary') { exit 0 }
}

$startedHelper = $null
if ($serviceState -ne 'ready') {
  try {
    $helper = Start-Process -FilePath $nodeExe -ArgumentList ('"{0}"' -f $serverScript) -WorkingDirectory $root -WindowStyle Hidden -PassThru
    $startedHelper = $helper
    $deadline = [DateTime]::UtcNow.AddSeconds(12)
    do {
      $serviceState = Get-WallpaperServiceState
      if ($serviceState -eq 'ready') { break }
      if ($helper.HasExited) {
        # Another concurrent launch may have just bound the port and made our helper exit 0 on EADDRINUSE.
        $serviceState = Get-WallpaperServiceState
        if ($serviceState -eq 'ready') { break }
        throw "本地服务未能在端口 $serverPort 就绪。"
      }
      if ($serviceState -eq 'foreign') { throw "本地服务未能在端口 $serverPort 就绪。" }
      Start-Sleep -Milliseconds 180
    } while ([DateTime]::UtcNow -lt $deadline)
    if ($serviceState -ne 'ready') { throw "等待本地服务端口 $serverPort 超时。" }
  } catch {
    $choice = Show-NiceNotice -Badge $badgeText -Title "${modeNoun}服务未启动" -Message $_.Exception.Message -Hint '请检查项目路径、端口和 server.log 后重试。' -PrimaryText '先打开原版 Antigravity' -SecondaryText '关闭'
    if ($choice -eq 'primary') { Start-Editor }
    exit 1
  }
}

if ($needsRestart) {
  foreach ($p in @(Get-Process -Name 'Antigravity' -ErrorAction SilentlyContinue)) {
    if ($p.MainWindowHandle -ne 0) { try { [void]$p.CloseMainWindow() } catch {} }
  }
  while ($true) {
    $deadline = [DateTime]::UtcNow.AddSeconds(3)
    do {
      Start-Sleep -Milliseconds 200
      $stillRunning = @(Get-Process -Name 'Antigravity' -ErrorAction SilentlyContinue)
    } while ($stillRunning.Count -gt 0 -and [DateTime]::UtcNow -lt $deadline)
    if ($stillRunning.Count -eq 0) { break }

    $visibleWindows = @($stillRunning | Where-Object { $_.MainWindowHandle -ne 0 })
    if ($visibleWindows.Count -gt 0) {
      # Visible editor window(s) are still open: never force kill; let the user save or cancel.
      $choice = Show-NiceNotice -Title '正在等待编辑器退出' -Message '请处理编辑器的保存提示，或自行关闭剩余窗口。' -PrimaryText '继续等待' -SecondaryText '取消重启'
      if ($choice -ne 'primary') {
        if ($startedHelper -and (-not $startedHelper.HasExited)) {
          try { Stop-Process -Id $startedHelper.Id -ErrorAction SilentlyContinue } catch {}
        }
        exit 0
      }
    } else {
      # All visible windows are closed; remaining processes are tray-resident or background sidecar Antigravity.exe instances.
      $choice = Show-NiceNotice `
        -Badge $badgeText `
        -Title 'Antigravity 仍在托盘或后台运行' `
        -Message "编辑器窗口已关闭，但主程序仍驻留在系统托盘或后台进程中，无法直接以${modeNoun}模式重新启动。" `
        -Hint "点击「结束后台并重启」会清理托盘与后台残留进程并立即以${modeNoun}模式打开；也可以右键右下角托盘图标选「退出」后重试。" `
        -PrimaryText '结束后台并重启' `
        -SecondaryText '取消重启'
      if ($choice -ne 'primary') {
        if ($startedHelper -and (-not $startedHelper.HasExited)) {
          try { Stop-Process -Id $startedHelper.Id -ErrorAction SilentlyContinue } catch {}
        }
        exit 0
      }
      foreach ($p in @(Get-Process -Name 'Antigravity' -ErrorAction SilentlyContinue)) {
        try { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue } catch {}
      }
      $killDeadline = [DateTime]::UtcNow.AddSeconds(5)
      do {
        Start-Sleep -Milliseconds 200
        $afterKill = @(Get-Process -Name 'Antigravity' -ErrorAction SilentlyContinue)
      } while ($afterKill.Count -gt 0 -and [DateTime]::UtcNow -lt $killDeadline)
      if ($afterKill.Count -eq 0) { break }
    }
  }
  $isAgRunning = $false
}
if ((-not $isAgRunning) -and (-not $isUsageOnly) -and $splashEnabled -and [IO.File]::Exists($splashScript)) {
  Start-Process -FilePath 'powershell.exe' -ArgumentList ('-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -STA -File "{0}"' -f $splashScript) -WindowStyle Hidden
}
# Self-heal any previously bound shortcut (e.g. Start Menu) that an Antigravity auto-update reset back to Antigravity.exe.
try {
  $backupDir = Join-Path $root 'backup'
  $manifestPath = Join-Path $backupDir 'shortcuts.json'
  $vbsPath = Join-Path $root 'launch.vbs'
  $wscriptExe = Join-Path $env:WINDIR 'System32\wscript.exe'
  [void](Repair-WallpaperShortcuts -RootDir $root -BackupDir $backupDir -ManifestPath $manifestPath -LauncherVbs $vbsPath -WscriptExe $wscriptExe -ConfiguredExe $configuredAgExe)
} catch {}
Start-Editor -Wallpaper
