param(
  [switch]$IncludeStartMenu,
  [switch]$Dedicated,
  [switch]$Gui,
  [switch]$Repair,
  [ValidateSet('', 'full', 'usage-only')][string]$Mode = '',
  [switch]$UsageBarOnly,
  [string]$ShortcutPath = '',
  [string]$AntigravityExe = ''
)

$ErrorActionPreference = 'Stop'

$root = $PSScriptRoot
$backupDir = Join-Path $root 'backup'
$manifestPath = Join-Path $backupDir 'shortcuts.json'
$configPath = Join-Path $root 'config.json'
$vbsPath = Join-Path $root 'launch.vbs'
$dialogScript = Join-Path $root 'ui-dialog.ps1'
$wscriptExe = Join-Path $env:WINDIR 'System32\wscript.exe'

if ($Gui -and (Test-Path -LiteralPath $dialogScript)) {
  . $dialogScript
}

. (Join-Path $root 'lib\windows-shortcuts.ps1')

function Find-DesktopShortcut {
  $desktopDirs = @(
    [Environment]::GetFolderPath('Desktop'),
    [Environment]::GetFolderPath('CommonDesktopDirectory')
  ) | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -Unique

  foreach ($desktop in $desktopDirs) {
    $direct = Join-Path $desktop 'Antigravity.lnk'
    if (Test-Path -LiteralPath $direct) { return $direct }
  }

  # Also check up to two levels of subfolders on Desktop (e.g. Desktop\Tools\Google\Antigravity.lnk)
  foreach ($desktop in $desktopDirs) {
    $level1 = @(Get-ChildItem -LiteralPath $desktop -Directory -ErrorAction SilentlyContinue)
    foreach ($dir1 in $level1) {
      $candidate = Join-Path $dir1.FullName 'Antigravity.lnk'
      if (Test-Path -LiteralPath $candidate) { return $candidate }
    }
    foreach ($dir1 in $level1) {
      $level2 = @(Get-ChildItem -LiteralPath $dir1.FullName -Directory -ErrorAction SilentlyContinue)
      foreach ($dir2 in $level2) {
        $candidate = Join-Path $dir2.FullName 'Antigravity.lnk'
        if (Test-Path -LiteralPath $candidate) { return $candidate }
      }
    }
  }

  return $null
}

if (-not (Test-Path -LiteralPath $vbsPath)) {
  if ($Gui -and (Get-Command Show-AgyDialog -ErrorAction SilentlyContinue)) {
    [void](Show-AgyDialog -Title '找不到启动脚本' -Message "目录中缺少 launch.vbs：$vbsPath" -PrimaryText '知道了')
    exit 1
  }
  throw "找不到启动脚本：$vbsPath"
}

if ($UsageBarOnly -and [string]::IsNullOrWhiteSpace($Mode)) {
  $Mode = 'usage-only'
}

function ConvertTo-OrderedHashtable {
  param($InputObject)
  if ($null -eq $InputObject) { return $null }
  if ($InputObject -is [System.Collections.IDictionary]) {
    $out = [ordered]@{}
    foreach ($k in $InputObject.Keys) {
      $out[$k] = ConvertTo-OrderedHashtable $InputObject[$k]
    }
    return $out
  }
  if ($InputObject -is [System.Management.Automation.PSCustomObject]) {
    $out = [ordered]@{}
    foreach ($prop in $InputObject.PSObject.Properties) {
      $out[$prop.Name] = ConvertTo-OrderedHashtable $prop.Value
    }
    return $out
  }
  if ($InputObject -is [System.Collections.IEnumerable] -and -not ($InputObject -is [string])) {
    $list = New-Object System.Collections.Generic.List[object]
    foreach ($item in $InputObject) {
      $list.Add((ConvertTo-OrderedHashtable $item))
    }
    return ,$list.ToArray()
  }
  return $InputObject
}

function Save-AppModeConfig {
  param(
    [Parameter(Mandatory = $true)][string]$Path,
    [Parameter(Mandatory = $true)][string]$AppMode
  )
  $cfg = [ordered]@{}
  if (Test-Path -LiteralPath $Path) {
    try {
      $raw = [IO.File]::ReadAllText($Path, [Text.UTF8Encoding]::new($false))
      if ($raw.Length -gt 0 -and $raw[0] -eq [char]0xFEFF) { $raw = $raw.Substring(1) }
      if (-not [string]::IsNullOrWhiteSpace($raw)) {
        $parsed = $raw | ConvertFrom-Json
        $converted = ConvertTo-OrderedHashtable $parsed
        if ($converted -is [System.Collections.IDictionary]) {
          $cfg = $converted
        }
      }
    } catch {
      $corruptBak = "$Path.corrupt.$([DateTimeOffset]::UtcNow.ToUnixTimeSeconds()).bak"
      try { [IO.File]::Copy($Path, $corruptBak, $true) } catch {}
      Write-Warning "现有 config.json 无法解析，已备份至 $corruptBak 并重建配置：$($_.Exception.Message)"
      $cfg = [ordered]@{}
    }
  }

  $cfg['appMode'] = $AppMode
  if ($AppMode -eq 'usage-only') {
    $ub = if ($cfg.Contains('usageBar') -and $cfg['usageBar'] -is [System.Collections.IDictionary]) {
      $cfg['usageBar']
    } else {
      [ordered]@{}
    }
    $ub['enabled'] = $true
    $cfg['usageBar'] = $ub
  }

  $json = ($cfg | ConvertTo-Json -Depth 10) + [Environment]::NewLine
  $utf8NoBom = [Text.UTF8Encoding]::new($false)
  $tmp = "$Path.$PID.$([Guid]::NewGuid().ToString('N')).tmp"
  try {
    [IO.File]::WriteAllText($tmp, $json, $utf8NoBom)
    if ([IO.File]::Exists($Path)) {
      [IO.File]::Replace($tmp, $Path, [System.Management.Automation.Language.NullString]::Value)
    } else {
      [IO.File]::Move($tmp, $Path)
    }
  } catch {
    if ([IO.File]::Exists($tmp)) {
      try { [IO.File]::Delete($tmp) } catch {}
    }
    throw
  }
}

# Interactive GUI mode for one-click double-click install
if ($Gui -and (-not $Repair) -and [string]::IsNullOrWhiteSpace($Mode) -and (Get-Command Show-AgyDialog -ErrorAction SilentlyContinue)) {
  $modeChoice = Show-AgyDialog `
    -Badge '安装向导 (1/2)' `
    -Title '选择启用功能模式' `
    -Message '可选择完整版（动态壁纸 + 自适应磨砂主题 + 状态条），或极简的「仅状态条模式」（保留 Antigravity 原生界面，不加载壁纸与悬浮球）。' `
    -Hint '两种模式安装后均可随时在界面设置中一键互相切换，无需重新安装或重启。' `
    -PrimaryText '完整版（壁纸 + 状态条）' `
    -SecondaryText '仅状态条（极简原生）'

  if ($modeChoice -eq 'close') {
    exit 0
  } elseif ($modeChoice -eq 'secondary') {
    $Mode = 'usage-only'
  } else {
    $Mode = 'full'
  }
}

$effectiveMode = $Mode
if ([string]::IsNullOrWhiteSpace($effectiveMode) -and (Test-Path -LiteralPath $configPath)) {
  try {
    $existingMode = [string](Get-Content -LiteralPath $configPath -Raw -Encoding UTF8 | ConvertFrom-Json).appMode
    if ($existingMode -eq 'usage-only') { $effectiveMode = 'usage-only' }
  } catch {}
}
if ([string]::IsNullOrWhiteSpace($effectiveMode)) {
  $effectiveMode = 'full'
}

if ($Gui -and (-not $Repair) -and (-not $Dedicated) -and [string]::IsNullOrWhiteSpace($ShortcutPath) -and (Get-Command Show-AgyDialog -ErrorAction SilentlyContinue)) {
  $modeDesc = if ($effectiveMode -eq 'usage-only') { '仅状态条模式' } else { '完整版（壁纸 + 状态条）' }
  $choice = Show-AgyDialog `
    -Badge '安装向导 (2/2)' `
    -Title '选择快捷方式绑定方式' `
    -Message "当前已选「$modeDesc」。默认直接接管现有的 Antigravity 快捷方式（桌面 / 开始菜单 / 任务栏），不新增多余图标，原图标会自动备份到 backup/ 目录。" `
    -Hint '绑定完成后，关闭并像平时一样重新打开 Antigravity 即可生效；随时双击 restore-shortcut.vbs 可一键还原。如不希望改动原图标，也可以选择创建独立快捷方式。' `
    -PrimaryText '接管原快捷方式（推荐）' `
    -SecondaryText '创建独立快捷方式'

  if ($choice -eq 'close') {
    exit 0
  } elseif ($choice -eq 'secondary') {
    $Dedicated = $true
  }
}

if ($Dedicated -and [string]::IsNullOrWhiteSpace($ShortcutPath)) {
  $desktopDir = [Environment]::GetFolderPath('Desktop')
  $dedicatedName = if ($effectiveMode -eq 'usage-only') { 'Antigravity (Status Bar).lnk' } else { 'Antigravity (Wallpaper).lnk' }
  $ShortcutPath = Join-Path $desktopDir $dedicatedName
}

$configuredExe = ''
if (Test-Path -LiteralPath $configPath) {
  try {
    $configuredExe = [string](Get-Content -LiteralPath $configPath -Raw -Encoding UTF8 | ConvertFrom-Json).antigravityExe
  } catch {
    if (-not $Gui -and -not $Repair) { Write-Warning "读取 config.json 失败，已忽略其中的 antigravityExe 配置：$($_.Exception.Message)" }
  }
}
if ($Repair) {
  $repaired = Repair-WallpaperShortcuts -RootDir $root -BackupDir $backupDir -ManifestPath $manifestPath -LauncherVbs $vbsPath -WscriptExe $wscriptExe -ConfiguredExe $configuredExe
  foreach ($item in $repaired) { Write-Output "已自动修复快捷方式：$item" }
  exit 0
}
if ($AntigravityExe -and ([IO.Path]::GetFileName($AntigravityExe) -ne 'Antigravity.exe' -or -not [IO.File]::Exists($AntigravityExe))) {
  throw "指定的 Antigravity.exe 不存在或文件名不符：$AntigravityExe"
}

if (-not (Test-Path -LiteralPath $backupDir)) {
  New-Item -ItemType Directory -Path $backupDir -Force | Out-Null
}

$targets = New-Object System.Collections.Generic.List[hashtable]

if (-not [string]::IsNullOrWhiteSpace($ShortcutPath)) {
  $targets.Add(@{
    Key  = 'custom'
    Name = '桌面独立壁纸快捷方式'
    Lnk  = $ShortcutPath
    Bak  = (Join-Path $backupDir 'Antigravity.custom.lnk.bak')
    CreateIfMissing = $true
  })
} else {
  $foundDesktop = Find-DesktopShortcut
  if ($foundDesktop) {
    $targets.Add(@{
      Key  = 'desktop'
      Name = '桌面快捷方式'
      Lnk  = $foundDesktop
      Bak  = (Join-Path $backupDir 'Antigravity.desktop.lnk.bak')
      CreateIfMissing = $false
    })
  }

  $startMenuRoots = @(
    (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'),
    (Join-Path $env:ProgramData 'Microsoft\Windows\Start Menu\Programs')
  ) | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -Unique

  $startCandidates = New-Object System.Collections.Generic.List[string]
  foreach ($smRoot in $startMenuRoots) {
    $startCandidates.Add((Join-Path $smRoot 'Antigravity.lnk'))
    $startCandidates.Add((Join-Path $smRoot 'Antigravity\Antigravity.lnk'))
  }
  $foundStart = $startCandidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
  if ($foundStart) {
    $targets.Add(@{
      Key  = 'startmenu'
      Name = '开始菜单快捷方式'
      Lnk  = $foundStart
      Bak  = (Join-Path $backupDir 'Antigravity.startmenu.lnk.bak')
      CreateIfMissing = $false
    })
  } elseif ($IncludeStartMenu -and (-not $Gui)) {
    Write-Warning "未找到开始菜单快捷方式（已检查：$($startCandidates -join ', ')）"
  }

  $taskbarDir = Join-Path $env:APPDATA 'Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar'
  $foundTaskbar = Join-Path $taskbarDir 'Antigravity.lnk'
  if (Test-Path -LiteralPath $foundTaskbar) {
    $targets.Add(@{
      Key  = 'taskbar'
      Name = '任务栏固定快捷方式'
      Lnk  = $foundTaskbar
      Bak  = (Join-Path $backupDir 'Antigravity.taskbar.lnk.bak')
      CreateIfMissing = $false
    })
  }

  # Only create a Desktop shortcut if no existing Desktop / Start Menu / Taskbar shortcut was found
  if ($targets.Count -eq 0) {
    $desktop = [Environment]::GetFolderPath('Desktop')
    $targets.Add(@{
      Key  = 'desktop'
      Name = '桌面快捷方式'
      Lnk  = (Join-Path $desktop 'Antigravity.lnk')
      Bak  = (Join-Path $backupDir 'Antigravity.desktop.lnk.bak')
      CreateIfMissing = $true
    })
  }
}

if ($IncludeStartMenu -and (-not [string]::IsNullOrWhiteSpace($ShortcutPath))) {
  $startMenuRoot = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'
  $startCandidates = @(
    (Join-Path $startMenuRoot 'Antigravity.lnk'),
    (Join-Path $startMenuRoot 'Antigravity\Antigravity.lnk')
  )
  $foundStart = $startCandidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
  if ($foundStart) {
    $targets.Add(@{
      Key  = 'startmenu'
      Name = '开始菜单快捷方式'
      Lnk  = $foundStart
      Bak  = (Join-Path $backupDir 'Antigravity.startmenu.lnk.bak')
      CreateIfMissing = $false
    })
  } elseif (-not $Gui) {
    Write-Warning "未找到开始菜单快捷方式（已检查：$($startCandidates -join ', ')）"
  }
}

function Set-WallpaperShortcut {
  param([string]$Path, [string]$Name, [string]$LegacyBackup, $FallbackProfile)
  $Path = [IO.Path]::GetFullPath($Path)
  if ([IO.Path]::GetExtension($Path) -ne '.lnk') { throw "请选择 .lnk 快捷方式：$Path" }
  $exists = [IO.File]::Exists($Path)
  $current = if ($exists) { Get-ShortcutDetails $wshell $Path }
  $alreadyBound = Test-WallpaperShortcut $current $vbsPath
  $key = $manifest.Keys | Where-Object { [IO.Path]::GetFullPath([string]$manifest[$_].lnk) -ieq $Path } | Select-Object -First 1
  if (-not $key -and $alreadyBound) {
    # If the user moved a previously bound shortcut into a subfolder, adopt its embedded manifest key
    $embeddedKey = Get-WallpaperShortcutKey $current $vbsPath
    if ($embeddedKey -and $manifest.ContainsKey($embeddedKey) -and -not [IO.File]::Exists([string]$manifest[$embeddedKey].lnk)) {
      $key = $embeddedKey
    }
  }
  $prior = if ($key) { $manifest[$key] }
  if (-not $key) { $key = [Guid]::NewGuid().ToString('N') }
  $original = $current
  $bak = if ($prior) { [string]$prior.bak } else { '' }
  if (-not $prior -and $alreadyBound -and $LegacyBackup -and [IO.File]::Exists($LegacyBackup)) {
    $bak = [IO.Path]::GetFileName($LegacyBackup)
  }
  if ($bak) {
    $backupPath = Join-Path $backupDir $bak
    if (-not [IO.File]::Exists($backupPath)) { throw "缺少原始快捷方式备份：$backupPath" }
    if ($alreadyBound -or -not $exists -or -not $prior -or -not $prior.exe) {
      $backupDetails = Get-ShortcutDetails $wshell $backupPath
      if (Test-WallpaperShortcut $backupDetails $vbsPath) { $bak = '' }
      if ($alreadyBound -or -not $exists) { $original = $backupDetails }
    }
  }
  if ($alreadyBound -and -not $prior -and -not $bak) { throw '缺少首次绑定记录，无法确认原图标。请保留现有备份。' }
  $direct = $original -and $original.exe -and [IO.Path]::GetFileName($original.exe) -eq 'Antigravity.exe'
  if (-not $direct -and $FallbackProfile -and -not $prior) { $original = $FallbackProfile; $direct = $true }
  $preferred = @($AntigravityExe)
  if ($alreadyBound -and $prior -and $prior.exe) { $preferred += $prior.exe }
  if ($direct) { $preferred += $original.exe }
  if ($prior -and $prior.exe) { $preferred += $prior.exe }
  $preferred += $configuredExe
  $exe = Resolve-AntigravityExe $preferred
  if (-not $exe -and $Gui) {
    $script:AntigravityExe = Select-AntigravityExe
    $exe = Resolve-AntigravityExe @($AntigravityExe)
  }
  if (-not $exe) { throw '未找到 Antigravity.exe。请用 -AntigravityExe 指定完整路径后重试。' }
  $arguments = if ($direct) { [string]$original.arguments } elseif ($prior) { [string]$prior.arguments }
  $workingDir = if ($direct) { [string]$original.workingDirectory } elseif ($prior) { [string]$prior.workingDirectory }
  $createdBakNow = $false
  if (-not $bak -and $exists -and -not $alreadyBound) {
    $bak = "$key.$([Guid]::NewGuid().ToString('N')).lnk.bak"
    [IO.File]::Copy($Path, (Join-Path $backupDir $bak))
    $createdBakNow = $true
  }
  # Journal the original state before changing the link. A failed save is safe to retry or restore.
  $manifest[$key] = [ordered]@{
    name = $Name; lnk = $Path; bak = $bak; created = (-not $bak)
    exe = $exe; arguments = [string]$arguments; workingDirectory = [string]$workingDir
  }
  Write-ShortcutManifest $manifestPath $manifest
  [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($Path)) | Out-Null
  try {
    $shortcut = $wshell.CreateShortcut($Path)
    $shortcut.TargetPath = $wscriptExe
    $shortcut.Arguments = ('"{0}" {1}' -f $vbsPath, $key)
    $shortcut.WorkingDirectory = $root
    $shortcut.IconLocation = "$exe,0"
    $shortcut.Save()
  } catch {
    $script:lastFailedProfile = $manifest[$key]
    if (-not $prior) {
      # Only roll back if the target shortcut was never created or still matches our fresh backup.
      $unchanged = (-not [IO.File]::Exists($Path)) -or (
        $createdBakNow -and [Collections.StructuralComparisons]::StructuralEqualityComparer.Equals(
          [IO.File]::ReadAllBytes($Path), [IO.File]::ReadAllBytes((Join-Path $backupDir $bak)))
      )
      if ($unchanged) {
        $manifest.Remove($key)
        try { Write-ShortcutManifest $manifestPath $manifest } catch {}
        if ($createdBakNow) {
          Remove-Item -LiteralPath (Join-Path $backupDir $bak) -Force -ErrorAction SilentlyContinue
        }
      }
    }
    throw
  }
  return $Path
}

$wshell = New-Object -ComObject WScript.Shell
$summaryLines = New-Object System.Collections.Generic.List[string]
$failures = New-Object System.Collections.Generic.List[string]
$firstBound = ''
$lastFailedProfile = $null
$lock = $null
try {
  $lock = Open-ShortcutLock $backupDir
  $manifest = Read-ShortcutManifest $manifestPath
  foreach ($t in $targets) {
    $lastFailedProfile = $null
    try {
      if (-not $t.CreateIfMissing -and -not [IO.File]::Exists($t.Lnk)) { throw '未找到快捷方式。' }
      $bound = Set-WallpaperShortcut $t.Lnk $t.Name $t.Bak
      if (-not $firstBound) { $firstBound = $bound }
      $summaryLines.Add("已绑定$($t.Name)：$bound")
    } catch {
      $reason = $_.Exception.Message
      $publicDesktop = [Environment]::GetFolderPath('CommonDesktopDirectory')
      $cause = $_.Exception
      while ($cause -and $cause.HResult -ne -2147024891) { $cause = $cause.InnerException } # E_ACCESSDENIED
      if ($cause -and $t.Key -eq 'desktop' -and $publicDesktop -and $t.Lnk.StartsWith($publicDesktop + '\', [StringComparison]::OrdinalIgnoreCase)) {
        try {
          $fallback = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Antigravity (Wallpaper).lnk'
          $profile = if ($lastFailedProfile) { $lastFailedProfile } else { $manifest.Values | Where-Object { [IO.Path]::GetFullPath([string]$_.lnk) -ieq [IO.Path]::GetFullPath($t.Lnk) } | Select-Object -First 1 }
          $bound = Set-WallpaperShortcut $fallback '桌面独立壁纸快捷方式' '' $profile
          if (-not $firstBound) { $firstBound = $bound }
          $summaryLines.Add("公共桌面只读，已绑定个人桌面图标：$bound")
          continue
        } catch { $reason += " / $($_.Exception.Message)" }
      }
      $failures.Add("$($t.Lnk) — $reason")
    }
  }
} catch {
  $failures.Add($_.Exception.Message)
} finally {
  if ($lock) { $lock.Dispose() }
}

if ($failures.Count -eq 0 -and (-not [string]::IsNullOrWhiteSpace($Mode))) {
  try {
    Save-AppModeConfig -Path $configPath -AppMode $Mode
    $modeLabel = if ($Mode -eq 'usage-only') { '仅状态条模式 (usage-only)' } else { '完整版：动态壁纸 + 状态条 (full)' }
    $summaryLines.Insert(0, "已配置运行模式：$modeLabel")
  } catch {
    $failures.Add("$configPath — 写入运行模式配置失败：$($_.Exception.Message)")
  }
}

$hasGuiDialog = $Gui -and [bool](Get-Command Show-AgyDialog -ErrorAction SilentlyContinue)
if ($failures.Count -gt 0) {
  $msg = (@($summaryLines.ToArray()) + @($failures.ToArray())) -join [Environment]::NewLine
  if ($hasGuiDialog) {
    [void](Show-AgyDialog -Title '部分或全部快捷方式未能绑定' -Message $msg -Hint '可重试，或使用 -Dedicated 绑定个人桌面的独立图标。' -PrimaryText '知道了')
  } else {
    $summaryLines | Write-Output
    $failures | ForEach-Object { Write-Warning $_ }
  }
  exit 1
}
if ($hasGuiDialog) {
  $doneHint = if ($effectiveMode -eq 'usage-only') {
    '关闭 Antigravity 后，通过上面列出的图标打开即可；进入任意对话就能看到输入框上方的状态条（悬停可进入显示设置，也可随时启用壁纸）。'
  } else {
    '关闭 Antigravity 后，通过上面列出的图标打开即可。'
  }
  $choice = Show-AgyDialog -Badge '绑定完成' -Title '快捷方式已准备就绪' -Message ($summaryLines -join [Environment]::NewLine) -Hint $doneHint -PrimaryText '立即启动 Antigravity' -SecondaryText '完成'
  if ($choice -eq 'primary' -and $firstBound) { Start-Process -FilePath $firstBound }
} else {
  $summaryLines | Write-Output
}
