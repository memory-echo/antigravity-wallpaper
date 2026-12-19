# Shared by the shortcut installer, launcher and restorer (Windows PowerShell 5.1).
function Read-ShortcutManifest {
  param([string]$Path)
  $entries = @{}
  if (Test-Path -LiteralPath $Path) {
    $data = Get-Content -LiteralPath $Path -Raw -Encoding UTF8 | ConvertFrom-Json -ErrorAction Stop
    if ($data -isnot [pscustomobject]) { throw "快捷方式清单无效：$Path" }
    foreach ($prop in $data.PSObject.Properties) {
      $entry = $prop.Value
      if (-not $entry.lnk -or -not [IO.Path]::IsPathRooted($entry.lnk) -or [IO.Path]::GetExtension($entry.lnk) -ne '.lnk') {
        throw "快捷方式清单中的路径无效：$($prop.Name)"
      }
      if ($entry.bak -and ([IO.Path]::GetFileName($entry.bak) -ne $entry.bak -or $entry.bak -notlike '*.lnk.bak')) {
        throw "快捷方式备份名无效：$($entry.bak)"
      }
      $entries[$prop.Name] = $entry
    }
  }
  return $entries
}

function Write-ShortcutManifest {
  param([string]$Path, [hashtable]$Entries)
  $tmp = "$Path.$([Guid]::NewGuid().ToString('N')).tmp"
  try {
    [IO.File]::WriteAllText($tmp, (ConvertTo-Json -InputObject $Entries -Depth 5), (New-Object Text.UTF8Encoding($false)))
    if ([IO.File]::Exists($Path)) {
      [IO.File]::Replace($tmp, $Path, [System.Management.Automation.Language.NullString]::Value)
    } else {
      [IO.File]::Move($tmp, $Path)
    }
  } finally {
    if ([IO.File]::Exists($tmp)) { [IO.File]::Delete($tmp) }
  }
}

function Open-ShortcutLock {
  param([string]$BackupDir)
  try {
    return [IO.File]::Open((Join-Path $BackupDir 'shortcuts.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
  } catch {
    throw "无法锁定快捷方式备份目录，请确认可写并等待其他绑定或还原操作完成：$BackupDir"
  }
}

function Get-ShortcutDetails {
  param($Shell, [string]$Path)
  # WScript.Shell only reads files ending in .lnk, including when reading a .bak.
  $readPath = $Path
  $tempLink = $null
  try {
    if ([IO.Path]::GetExtension($Path) -ne '.lnk') {
      $tempLink = Join-Path ([IO.Path]::GetTempPath()) ("agy-" + [Guid]::NewGuid().ToString('N') + '.lnk')
      [IO.File]::Copy($Path, $tempLink)
      $readPath = $tempLink
    }
    $link = $Shell.CreateShortcut($readPath)
    return [pscustomobject]@{ exe = $link.TargetPath; arguments = $link.Arguments; workingDirectory = $link.WorkingDirectory }
  } finally {
    if ($tempLink -and [IO.File]::Exists($tempLink)) { [IO.File]::Delete($tempLink) }
  }
}

function Test-WallpaperShortcut {
  param($Details, [string]$Launcher)
  if (-not $Details -or -not $Details.exe -or [IO.Path]::GetFileName($Details.exe) -ne 'wscript.exe') { return $false }
  $pattern = '^"?' + [regex]::Escape($Launcher) + '"?(?:\s|$)'
  return ($Details.arguments -match $pattern)
}

function Get-WallpaperShortcutKey {
  param($Details, [string]$Launcher)
  if (-not (Test-WallpaperShortcut $Details $Launcher)) { return $null }
  $pattern = '^"?' + [regex]::Escape($Launcher) + '"?\s+([A-Za-z0-9_-]{1,80})(?:\s|$)'
  if ($Details.arguments -match $pattern) { return $Matches[1] }
  return $null
}

function Repair-WallpaperShortcuts {
  param(
    [string]$RootDir,
    [string]$BackupDir,
    [string]$ManifestPath,
    [string]$LauncherVbs,
    [string]$WscriptExe,
    [string]$ConfiguredExe = ''
  )
  $repaired = New-Object System.Collections.Generic.List[string]
  if (-not [IO.File]::Exists($ManifestPath) -or -not [IO.File]::Exists($LauncherVbs)) {
    return $repaired
  }
  $lock = $null
  try {
    $lock = Open-ShortcutLock $BackupDir
    $manifest = Read-ShortcutManifest $ManifestPath
    if ($manifest.Count -eq 0) { return $repaired }
    $wshell = New-Object -ComObject WScript.Shell
    $dirty = $false
    foreach ($key in @($manifest.Keys)) {
      $entry = $manifest[$key]
      $lnkPath = [string]$entry.lnk
      if (-not $lnkPath -or -not [IO.File]::Exists($lnkPath)) { continue }
      try {
        $current = Get-ShortcutDetails $wshell $lnkPath
        if (Test-WallpaperShortcut $current $LauncherVbs) { continue }
        # Only self-heal shortcuts that were reset directly back to Antigravity.exe (e.g. by an Antigravity auto-update).
        if (-not $current -or -not $current.exe -or [IO.Path]::GetFileName($current.exe) -ine 'Antigravity.exe') { continue }
        $exe = Resolve-AntigravityExe @($current.exe, $entry.exe, $ConfiguredExe)
        if (-not $exe) { continue }
        $bak = if ($entry.bak) { [string]$entry.bak } else { '' }
        if ($bak -and -not [IO.File]::Exists((Join-Path $BackupDir $bak))) {
          # Refresh missing backup from the newly reset genuine Antigravity.exe shortcut
          [IO.File]::Copy($lnkPath, (Join-Path $BackupDir $bak))
        } elseif (-not $bak -and $entry.created -ne $true) {
          $bak = "$key.$([Guid]::NewGuid().ToString('N')).lnk.bak"
          [IO.File]::Copy($lnkPath, (Join-Path $BackupDir $bak))
        }
        $arguments = if ($current.arguments) { [string]$current.arguments } elseif ($entry.arguments) { [string]$entry.arguments } else { '' }
        $workingDir = if ($current.workingDirectory) { [string]$current.workingDirectory } elseif ($entry.workingDirectory) { [string]$entry.workingDirectory } else { '' }
        $sc = $wshell.CreateShortcut($lnkPath)
        $sc.TargetPath = $WscriptExe
        $sc.Arguments = ('"{0}" {1}' -f $LauncherVbs, $key)
        $sc.WorkingDirectory = $RootDir
        $sc.IconLocation = "$exe,0"
        $sc.Save()
        $manifest[$key] = [ordered]@{
          name = if ($entry.name) { [string]$entry.name } else { $key }
          lnk = [IO.Path]::GetFullPath($lnkPath)
          bak = $bak
          created = (-not $bak)
          exe = $exe
          arguments = $arguments
          workingDirectory = $workingDir
        }
        $dirty = $true
        $repaired.Add($lnkPath)
      } catch {
        # Best-effort per shortcut; never block launching or break other entries
      }
    }
    if ($dirty) { Write-ShortcutManifest $ManifestPath $manifest }
  } catch {
    # Ignore lock contention or unreadable manifest during background repair
  } finally {
    if ($lock) { $lock.Dispose() }
  }
  return $repaired
}

function Resolve-AntigravityExe {
  param([string[]]$PreferredPaths)
  $candidates = @($PreferredPaths) + @(
    (Join-Path $env:LOCALAPPDATA 'Programs\Antigravity\Antigravity.exe'),
    (Join-Path $env:ProgramFiles 'Antigravity\Antigravity.exe')
  )
  if (${env:ProgramFiles(x86)}) { $candidates += Join-Path ${env:ProgramFiles(x86)} 'Antigravity\Antigravity.exe' }
  $command = Get-Command 'Antigravity.exe' -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($command) { $candidates += $command.Source }
  foreach ($candidate in $candidates) {
    if ($candidate -and [IO.Path]::GetFileName($candidate) -ieq 'Antigravity.exe' -and [IO.File]::Exists($candidate)) {
      return [IO.Path]::GetFullPath($candidate)
    }
  }
}

function Select-AntigravityExe {
  Add-Type -AssemblyName System.Windows.Forms
  $picker = New-Object Windows.Forms.OpenFileDialog
  try {
    $picker.Title = '选择 Antigravity.exe'
    $picker.Filter = 'Antigravity.exe|Antigravity.exe'
    if ($picker.ShowDialog() -eq 'OK') { return $picker.FileName }
  } finally { $picker.Dispose() }
}

function Get-WallpaperLaunchArguments {
  param([string]$Original, [int]$Port)
  $managed = "--remote-debugging-port=$Port --remote-debugging-address=127.0.0.1"
  if ($Original -notmatch '--remote-debugging-') { return "$managed $Original".TrimEnd() }

  # Keep raw argument spelling. On Windows, an odd number of backslashes makes a quote literal.
  $words = New-Object System.Collections.Generic.List[string]
  $quoted = $false
  $slashes = 0
  $start = 0
  for ($i = 0; $i -lt $Original.Length; $i++) {
    $ch = $Original[$i]
    if ($ch -eq '"' -and $slashes % 2 -eq 0) { $quoted = -not $quoted }
    if (-not $quoted -and ($ch -eq ' ' -or $ch -eq [char]9)) {
      if ($i -gt $start) { $words.Add($Original.Substring($start, $i - $start)) }
      $start = $i + 1
    }
    if ($ch -eq '\') { $slashes++ } else { $slashes = 0 }
  }
  if ($start -lt $Original.Length) { $words.Add($Original.Substring($start)) }

  $kept = New-Object System.Collections.Generic.List[string]
  $kept.Add($managed)
  $switches = $true
  for ($i = 0; $i -lt $words.Count; $i++) {
    $arg = $words[$i].Replace('"', '')
    if ($arg -eq '--') { $switches = $false }
    if ($switches -and $arg -match '^--remote-debugging-(port|address|pipe)(=|$)') {
      if ($i + 1 -lt $words.Count) {
        $next = $words[$i + 1].Trim('"')
        if (($arg -eq '--remote-debugging-port' -and $next -match '^\d+$') -or
            ($arg -eq '--remote-debugging-address' -and ($next -eq 'localhost' -or $next -as [ipaddress]))) { $i++ }
      }
      continue
    }
    $kept.Add($words[$i])
  }
  return ($kept -join ' ')
}
