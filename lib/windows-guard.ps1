# Shared background guard helpers for antigravity-wallpaper (Windows PowerShell 5.1).

function Get-GuardStartupShortcutPath {
  param([string]$StartupDir = '')
  $dir = if ($StartupDir) { $StartupDir } else { [Environment]::GetFolderPath('Startup') }
  if (-not $dir) { return '' }
  return (Join-Path $dir 'Antigravity Wallpaper Guard.lnk')
}

function Test-GuardShortcut {
  param($Details, [string]$GuardVbs)
  if (-not $Details -or -not $Details.exe -or [IO.Path]::GetFileName($Details.exe) -ine 'wscript.exe') { return $false }
  $pattern = '^"?' + [regex]::Escape($GuardVbs) + '"?(?:\s|$)'
  return ($Details.arguments -match $pattern)
}

function Test-GuardEnabled {
  param(
    [string]$GuardVbs,
    [string]$StartupDir = ''
  )
  $lnk = Get-GuardStartupShortcutPath -StartupDir $StartupDir
  if (-not $lnk -or -not [IO.File]::Exists($lnk)) { return $false }
  try {
    $ws = New-Object -ComObject WScript.Shell
    $details = Get-ShortcutDetails $ws $lnk
    return (Test-GuardShortcut $details $GuardVbs)
  } catch {
    return $false
  }
}

function Get-GuardRunningPid {
  param(
    [string]$BackupDir,
    [string]$GuardPs1
  )
  $pidFile = Join-Path $BackupDir 'guard.pid'
  if (-not [IO.File]::Exists($pidFile)) { return 0 }
  $raw = ''
  try { $raw = [IO.File]::ReadAllText($pidFile).Trim() } catch { return 0 }
  $guardPid = 0
  if (-not [int]::TryParse($raw, [ref]$guardPid) -or $guardPid -le 0) { return 0 }
  try {
    $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$guardPid" -ErrorAction SilentlyContinue
    if ($proc -and $proc.Name -ieq 'powershell.exe' -and $proc.CommandLine -and $proc.CommandLine.IndexOf($GuardPs1, [StringComparison]::OrdinalIgnoreCase) -ge 0) {
      return $guardPid
    }
  } catch {}
  return 0
}

function Stop-WallpaperGuardProcess {
  param(
    [string]$BackupDir,
    [string]$GuardPs1
  )
  $guardPid = Get-GuardRunningPid -BackupDir $BackupDir -GuardPs1 $GuardPs1
  if ($guardPid -gt 0) {
    try { Stop-Process -Id $guardPid -Force -ErrorAction SilentlyContinue } catch {}
  }
  $pidFile = Join-Path $BackupDir 'guard.pid'
  if ([IO.File]::Exists($pidFile)) {
    Remove-Item -LiteralPath $pidFile -Force -ErrorAction SilentlyContinue
  }
}

function Enable-WallpaperGuard {
  param(
    [string]$RootDir,
    [string]$BackupDir,
    [string]$GuardVbs,
    [string]$GuardPs1,
    [string]$WscriptExe,
    [string]$StartupDir = '',
    [string]$IconExe = '',
    [switch]$StartNow,
    [switch]$SkipInitialRunning
  )
  if (-not [IO.File]::Exists($GuardVbs)) { throw "找不到守护启动脚本：$GuardVbs" }
  $lnk = Get-GuardStartupShortcutPath -StartupDir $StartupDir
  if (-not $lnk) { throw '无法定位 Windows 用户启动目录。' }
  [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($lnk)) | Out-Null
  $ws = New-Object -ComObject WScript.Shell
  $sc = $ws.CreateShortcut($lnk)
  $sc.TargetPath = $WscriptExe
  $sc.Arguments = ('"{0}"' -f $GuardVbs)
  $sc.WorkingDirectory = $RootDir
  if ($IconExe -and [IO.File]::Exists($IconExe)) {
    $sc.IconLocation = "$IconExe,0"
  }
  $sc.Description = 'Antigravity Wallpaper Background Guard'
  $sc.Save()

  if ($StartNow) {
    $existingPid = Get-GuardRunningPid -BackupDir $BackupDir -GuardPs1 $GuardPs1
    if ($existingPid -le 0) {
      $argStr = if ($SkipInitialRunning) { ('"{0}" -SkipInitialRunning' -f $GuardVbs) } else { ('"{0}"' -f $GuardVbs) }
      Start-Process -FilePath $WscriptExe -ArgumentList $argStr -WorkingDirectory $RootDir -WindowStyle Hidden
    }
  }
  return $lnk
}

function Disable-WallpaperGuard {
  param(
    [string]$BackupDir,
    [string]$GuardVbs,
    [string]$GuardPs1,
    [string]$StartupDir = ''
  )
  $lnk = Get-GuardStartupShortcutPath -StartupDir $StartupDir
  $removed = $false
  if ($lnk -and [IO.File]::Exists($lnk)) {
    try {
      $ws = New-Object -ComObject WScript.Shell
      $details = Get-ShortcutDetails $ws $lnk
      if (Test-GuardShortcut $details $GuardVbs) {
        [IO.File]::Delete($lnk)
        $removed = $true
      }
    } catch {}
  }
  Stop-WallpaperGuardProcess -BackupDir $BackupDir -GuardPs1 $GuardPs1
  return $removed
}

function Test-AntigravityHasDebugArg {
  param([int]$CdpPort = 9222)
  try {
    $procs = Get-CimInstance Win32_Process -Filter "Name='Antigravity.exe'" -ErrorAction SilentlyContinue
    foreach ($p in @($procs)) {
      if ($p.CommandLine -and $p.CommandLine -match ("--remote-debugging-port\s*=\s*" + $CdpPort + '(?:\s|"|$)')) {
        return $true
      }
    }
  } catch {}
  return $false
}

function Invoke-GuardTick {
  param(
    [hashtable]$State,
    [scriptblock]$IsAntigravityRunning,
    [scriptblock]$HasWallpaperMode,
    [scriptblock]$RepairShortcuts,
    [scriptblock]$PromptSwitch,
    [scriptblock]$LaunchWallpaperMode,
    [scriptblock]$EnsureServerRunning = $null
  )
  $running = [bool](& $IsAntigravityRunning)
  if (-not $running) {
    if ($State.wasRunning) {
      $State.wasRunning = $false
      $State.pendingSince = $null
      try { [void](& $RepairShortcuts) } catch {}
    } else {
      $State.pendingSince = $null
    }
    return 'idle'
  }

  if ($State.wasRunning) {
    return 'active'
  }

  if (& $HasWallpaperMode) {
    $State.wasRunning = $true
    $State.pendingSince = $null
    if ($EnsureServerRunning) {
      try { [void](& $EnsureServerRunning) } catch {}
    }
    return 'wallpaper-active'
  }

  # Wait one settle tick before prompting so freshly launched wallpaper-mode processes finish initializing
  $now = [DateTime]::UtcNow
  if (-not $State.pendingSince) {
    $State.pendingSince = $now
    return 'settling'
  }
  if (($now - $State.pendingSince).TotalMilliseconds -lt 2500) {
    return 'settling'
  }

  $State.wasRunning = $true
  $State.pendingSince = $null
  try { [void](& $RepairShortcuts) } catch {}
  $choice = & $PromptSwitch
  if ($choice -eq 'primary') {
    & $LaunchWallpaperMode
    return 'switched'
  }
  return 'skipped'
}
