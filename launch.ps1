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

function Resolve-AntigravityExe {
  param([string]$ConfiguredPath = '')

  $candidates = New-Object System.Collections.Generic.List[string]
  if (-not [string]::IsNullOrWhiteSpace($ConfiguredPath)) {
    $candidates.Add($ConfiguredPath)
  }
  if ($env:LOCALAPPDATA) {
    $candidates.Add((Join-Path $env:LOCALAPPDATA 'Programs\antigravity\Antigravity.exe'))
    $candidates.Add((Join-Path $env:LOCALAPPDATA 'Programs\Antigravity\Antigravity.exe'))
  }
  if ($env:ProgramFiles) {
    $candidates.Add((Join-Path $env:ProgramFiles 'Antigravity\Antigravity.exe'))
  }
  if (${env:ProgramFiles(x86)}) {
    $candidates.Add((Join-Path ${env:ProgramFiles(x86)} 'Antigravity\Antigravity.exe'))
  }

  foreach ($p in $candidates) {
    if ($p -and (Test-Path -LiteralPath $p)) {
      return $p
    }
  }

  $cmd = Get-Command 'Antigravity.exe' -ErrorAction SilentlyContinue
  if ($cmd -and $cmd.Source -and (Test-Path -LiteralPath $cmd.Source)) {
    return $cmd.Source
  }
  return $null
}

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

function Test-LocalEndpoint {
  param([string]$Url, [int]$TimeoutSec = 1)
  try {
    $resp = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec $TimeoutSec
    return ($resp.StatusCode -eq 200)
  } catch {
    return $false
  }
}

function Get-CdpEndpointState {
  param([int]$Port, [int]$TimeoutSec = 1)
  try {
    $resp = Invoke-WebRequest -Uri "http://127.0.0.1:$Port/json/version" -UseBasicParsing -TimeoutSec $TimeoutSec
    if ($resp.StatusCode -ne 200) { return 'none' }
    $info = $resp.Content | ConvertFrom-Json
    $combined = "$($info.Browser) $($info.'User-Agent')"
    if ($combined -match '(?i)antigravity') { return 'antigravity' }
    if ($combined -match '(?i)\b(cursor|visual studio code|vscode|slack|discord|obsidian|notion|spotify)\b') { return 'foreign' }
    if ($combined -match '(?i)\belectron/') { return 'antigravity' }
    return 'foreign'
  } catch {
    return 'none'
  }
}

$serverPort = 17823
$cdpPort = 9222
$splashEnabled = $false
$configuredAgExe = ''

if (Test-Path -LiteralPath $configPath) {
  try {
    $cfg = Get-Content -LiteralPath $configPath -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($cfg.serverPort) { $serverPort = [int]$cfg.serverPort }
    if ($cfg.cdpPort) { $cdpPort = [int]$cfg.cdpPort }
    if ($null -ne $cfg.splashEnabled) { $splashEnabled = [bool]$cfg.splashEnabled }
    if ($cfg.antigravityExe) { $configuredAgExe = [string]$cfg.antigravityExe }
  } catch {
  }
}

$antigravityExe = Resolve-AntigravityExe -ConfiguredPath $configuredAgExe
if (-not ($antigravityExe -and (Test-Path -LiteralPath $antigravityExe))) {
  $choice = Show-NiceNotice `
    -Title '未自动找到 Antigravity.exe' `
    -Message '未能从默认安装目录探测到 Antigravity 主程序。' `
    -Hint '你可以打开项目文件夹，编辑 config.json 并将 "antigravityExe" 设为你的 Antigravity.exe 完整路径后重试。' `
    -PrimaryText '打开项目文件夹' `
    -SecondaryText '关闭'
  if ($choice -eq 'primary') {
    Start-Process -FilePath 'explorer.exe' -ArgumentList @($root)
  }
  exit 0
}

# Check whether another app (e.g. Chrome/Cursor) is already occupying the configured CDP port
$cdpState = Get-CdpEndpointState -Port $cdpPort -TimeoutSec 1
if ($cdpState -eq 'foreign') {
  $choice = Show-NiceNotice `
    -Badge '端口冲突提示' `
    -Title "本地调试端口 $cdpPort 已被其他程序占用" `
    -Message '检测到其他浏览器或软件正在占用当前调试端口，为防止误注入其他应用，已暂停挂载。' `
    -Hint '可关闭占用的调试窗口，或打开项目目录编辑 config.json 将 "cdpPort" 改为其他端口（如 9223）后重试。' `
    -PrimaryText '打开项目文件夹' `
    -SecondaryText '关闭'
  if ($choice -eq 'primary') {
    Start-Process -FilePath 'explorer.exe' -ArgumentList @($root)
  }
  exit 0
}

# Detect already-running vanilla Antigravity (running without local CDP port)
$isAgRunning = [bool](Get-Process -Name 'Antigravity' -ErrorAction SilentlyContinue)
if ($isAgRunning) {
  if ($cdpState -ne 'antigravity') {
    $choice = Show-NiceNotice `
      -Badge '首次启用提示' `
      -Title '检测到原版 Antigravity 正在运行' `
      -Message '当前打开的 Antigravity 未挂载本地壁纸通信端口，无法直接注入动态壁纸与磨砂玻璃界面。' `
      -Hint '点击「一键重启并启用壁纸」即可优雅关闭当前窗口并立即以壁纸模式重新打开（请确认没有未保存的工作）。' `
      -PrimaryText '一键重启并启用壁纸' `
      -SecondaryText '暂不重启'
    if ($choice -ne 'primary') {
      exit 0
    }

    # Gracefully close existing Antigravity windows, then ensure process exit
    $procs = Get-Process -Name 'Antigravity' -ErrorAction SilentlyContinue
    foreach ($p in $procs) {
      try { [void]$p.CloseMainWindow() } catch {}
    }
    for ($w = 0; $w -lt 20; $w++) {
      Start-Sleep -Milliseconds 200
      if (-not (Get-Process -Name 'Antigravity' -ErrorAction SilentlyContinue)) { break }
    }
    $leftover = Get-Process -Name 'Antigravity' -ErrorAction SilentlyContinue
    if ($leftover) {
      $leftover | Stop-Process -Force -ErrorAction SilentlyContinue
      Start-Sleep -Milliseconds 400
    }
    $isAgRunning = $false
  }
}

# Check Node.js 22+ before starting local wallpaper daemon
$serverAlive = Test-LocalEndpoint -Url "http://127.0.0.1:$serverPort/api/health" -TimeoutSec 1
$canStartServer = $serverAlive
$nodeExe = $null

if (-not $serverAlive) {
  $nodeExe = Resolve-NodeExe
  if (-not $nodeExe) {
    $choice = Show-NiceNotice `
      -Badge '运行环境提示' `
      -Title '需要安装 Node.js 22+' `
      -Message '未检测到 Node.js，动态壁纸本地服务暂时无法启动（无需任何 npm 依赖，装完即可直接运行）。' `
      -Hint '推荐安装 Node.js 22 LTS 或更高版本，装好后重新双击启动器即可生效。' `
      -PrimaryText '前往官网下载 Node.js' `
      -SecondaryText '先打开原版 Antigravity'
    if ($choice -eq 'primary') {
      Start-Process 'https://nodejs.org/'
      exit 0
    } elseif ($choice -ne 'secondary') {
      exit 0
    }
  } else {
    $nodeVer = Get-NodeMajorVersion -NodeExePath $nodeExe
    if ($nodeVer.Major -gt 0 -and $nodeVer.Major -lt 22) {
      $choice = Show-NiceNotice `
        -Badge '运行环境提示' `
        -Title "当前 Node.js 版本过低（$($nodeVer.Raw)）" `
        -Message '动态壁纸服务依赖 Node.js 22+ 原生 WebSocket，当前版本暂不支持。' `
        -Hint '升级至 Node.js 22 LTS 后，重新双击启动器即可立刻体验完整功能。' `
        -PrimaryText '前往官网升级 Node.js' `
        -SecondaryText '先打开原版 Antigravity'
      if ($choice -eq 'primary') {
        Start-Process 'https://nodejs.org/'
        exit 0
      } elseif ($choice -ne 'secondary') {
        exit 0
      }
    } else {
      $canStartServer = $true
    }
  }
}

# 1. Start parallel splash screen immediately if enabled and Antigravity is cold-starting
if ((-not $isAgRunning) -and $splashEnabled -and $canStartServer -and (Test-Path -LiteralPath $splashScript)) {
  Start-Process -FilePath 'powershell.exe' -ArgumentList @(
    '-NoProfile',
    '-ExecutionPolicy', 'Bypass',
    '-WindowStyle', 'Hidden',
    '-STA',
    '-File', $splashScript
  ) -WindowStyle Hidden
}

# 2. Ensure local wallpaper/CDP daemon is running
if ((-not $serverAlive) -and $canStartServer -and $nodeExe) {
  Start-Process -FilePath $nodeExe -ArgumentList @($serverScript) -WorkingDirectory $root -WindowStyle Hidden
}

# 3. Launch Antigravity with local-only CDP port
Start-Process -FilePath $antigravityExe -ArgumentList @(
  "--remote-debugging-port=$cdpPort",
  '--remote-debugging-address=127.0.0.1'
)
