param(
  [switch]$IncludeStartMenu,
  [switch]$CreateDesktopShortcut,
  [switch]$Gui,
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

function Resolve-AntigravityExe {
  param([string]$OverridePath = '')

  $candidates = New-Object System.Collections.Generic.List[string]
  if (-not [string]::IsNullOrWhiteSpace($OverridePath)) { $candidates.Add($OverridePath) }

  if (Test-Path -LiteralPath $configPath) {
    try {
      $cfg = Get-Content -LiteralPath $configPath -Raw -Encoding UTF8 | ConvertFrom-Json
      if ($cfg.antigravityExe) { $candidates.Add([string]$cfg.antigravityExe) }
    } catch {}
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
    if ($p -and (Test-Path -LiteralPath $p)) { return $p }
  }

  $cmd = Get-Command 'Antigravity.exe' -ErrorAction SilentlyContinue
  if ($cmd -and $cmd.Source -and (Test-Path -LiteralPath $cmd.Source)) { return $cmd.Source }
  return $null
}

function Find-DesktopShortcut {
  $desktopDirs = @(
    [Environment]::GetFolderPath('Desktop'),
    [Environment]::GetFolderPath('CommonDesktopDirectory')
  ) | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -Unique

  foreach ($desktop in $desktopDirs) {
    $direct = Join-Path $desktop 'Antigravity.lnk'
    if (Test-Path -LiteralPath $direct) { return $direct }
  }

  # Also check one-level subfolders on Desktop (e.g. Desktop\Tools\Antigravity.lnk)
  foreach ($desktop in $desktopDirs) {
    $nested = Get-ChildItem -LiteralPath $desktop -Directory -ErrorAction SilentlyContinue | ForEach-Object {
      $candidate = Join-Path $_.FullName 'Antigravity.lnk'
      if (Test-Path -LiteralPath $candidate) { $candidate }
    } | Select-Object -First 1
    if ($nested) { return $nested }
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

# Interactive GUI mode for one-click double-click install
if ($Gui -and [string]::IsNullOrWhiteSpace($ShortcutPath) -and (Get-Command Show-AgyDialog -ErrorAction SilentlyContinue)) {
  $choice = Show-AgyDialog `
    -Badge '一键绑定快捷方式' `
    -Title '选择快捷方式绑定方式' `
    -Message '推荐使用「独立壁纸快捷方式」：在桌面新建一个「Antigravity (Wallpaper)」图标，完全不碰原版图标，且 Antigravity 官方更新时永远不会被覆盖。' `
    -Hint '也可以选择直接替换原桌面图标（会自动在 backup/ 目录留存原图标备份，随时双击 restore-shortcut.vbs 即可一键还原）。' `
    -PrimaryText '创建独立快捷方式（推荐）' `
    -SecondaryText '替换原桌面快捷方式'

  if ($choice -eq 'close') {
    exit 0
  } elseif ($choice -eq 'primary') {
    $desktopDir = [Environment]::GetFolderPath('Desktop')
    $ShortcutPath = Join-Path $desktopDir 'Antigravity (Wallpaper).lnk'
  }
}

$resolvedAgExe = Resolve-AntigravityExe -OverridePath $AntigravityExe
if (-not $resolvedAgExe -and (-not $Gui)) {
  Write-Warning '未自动找到 Antigravity.exe，快捷方式仍会创建，但图标将使用默认图标。你可以通过 -AntigravityExe 参数或在 config.json 中指定 antigravityExe。'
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
  } else {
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

if ($IncludeStartMenu) {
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

$manifest = @{}
if (Test-Path -LiteralPath $manifestPath) {
  try {
    $raw = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
    foreach ($prop in $raw.PSObject.Properties) {
      $manifest[$prop.Name] = $prop.Value
    }
  } catch {}
}

$wshell = New-Object -ComObject WScript.Shell
$summaryLines = New-Object System.Collections.Generic.List[string]

foreach ($t in $targets) {
  $existed = Test-Path -LiteralPath $t.Lnk
  if (-not $existed -and -not $t.CreateIfMissing) {
    if (-not $Gui) { Write-Warning "未找到$($t.Name)：$($t.Lnk)" }
    continue
  }

  $parentDir = Split-Path -Path $t.Lnk -Parent
  if ($parentDir -and -not (Test-Path -LiteralPath $parentDir)) {
    New-Item -ItemType Directory -Path $parentDir -Force | Out-Null
  }

  if ($existed) {
    # Only back up on first run to avoid overwriting the original shortcut backup
    if (-not (Test-Path -LiteralPath $t.Bak)) {
      Copy-Item -LiteralPath $t.Lnk -Destination $t.Bak -Force
      if (-not $Gui) { Write-Output "已备份$($t.Name) -> $($t.Bak)" }
    } elseif (-not $Gui) {
      Write-Output "保留已有原始备份 -> $($t.Bak)"
    }
    $manifest[$t.Key] = [ordered]@{
      name    = $t.Name
      lnk     = $t.Lnk
      bak     = (Split-Path -Path $t.Bak -Leaf)
      created = $false
    }
  } else {
    if (-not $manifest.ContainsKey($t.Key)) {
      $manifest[$t.Key] = [ordered]@{
        name    = $t.Name
        lnk     = $t.Lnk
        bak     = ''
        created = $true
      }
    }
  }

  $saveTarget = $t.Lnk
  $usedUserFallback = $false
  try {
    $sc = $wshell.CreateShortcut($saveTarget)
    $sc.TargetPath = $wscriptExe
    $sc.Arguments = "`"$vbsPath`""
    $sc.WorkingDirectory = $root
    if ($resolvedAgExe -and (Test-Path -LiteralPath $resolvedAgExe)) {
      $sc.IconLocation = "$resolvedAgExe,0"
    }
    $sc.Save()
  } catch {
    # Common Desktop (C:\Users\Public\Desktop) may deny non-admin writes; fall back cleanly to user Desktop
    $userDesktop = [Environment]::GetFolderPath('Desktop')
    $fallbackLnk = Join-Path $userDesktop 'Antigravity (Wallpaper).lnk'
    if ($userDesktop -and ($saveTarget -ne $fallbackLnk)) {
      try {
        $sc2 = $wshell.CreateShortcut($fallbackLnk)
        $sc2.TargetPath = $wscriptExe
        $sc2.Arguments = "`"$vbsPath`""
        $sc2.WorkingDirectory = $root
        if ($resolvedAgExe -and (Test-Path -LiteralPath $resolvedAgExe)) {
          $sc2.IconLocation = "$resolvedAgExe,0"
        }
        $sc2.Save()
        $saveTarget = $fallbackLnk
        $usedUserFallback = $true
        $manifest[$t.Key] = [ordered]@{
          name    = '桌面独立壁纸快捷方式'
          lnk     = $fallbackLnk
          bak     = ''
          created = $true
        }
      } catch {
        if ($Gui -and (Get-Command Show-AgyDialog -ErrorAction SilentlyContinue)) {
          [void](Show-AgyDialog -Badge '权限提示' -Title '无法写入目标快捷方式' -Message "写入 $($t.Lnk) 失败：$($_.Exception.Message)" -Hint '可尝试右键以管理员身份运行，或选择在个人桌面创建独立快捷方式。' -PrimaryText '知道了')
        } else {
          Write-Warning "写入$($t.Name)失败：$($_.Exception.Message)"
        }
        continue
      }
    } else {
      throw
    }
  }
  $actionWord = if ($usedUserFallback) { '原快捷方式位于只读公共桌面，已改为在个人桌面创建' } elseif ($existed) { '已更新' } else { '已创建' }
  $line = "$actionWord$($t.Name)：$saveTarget"
  $summaryLines.Add($line)
  if (-not $Gui) { Write-Output $line }
}

if ($manifest.Count -gt 0) {
  $json = $manifest | ConvertTo-Json -Depth 4
  [System.IO.File]::WriteAllText($manifestPath, $json + "`r`n", (New-Object System.Text.UTF8Encoding($false)))
}

if ($Gui -and (Get-Command Show-AgyDialog -ErrorAction SilentlyContinue)) {
  $msg = if ($summaryLines.Count -gt 0) {
    ($summaryLines -join "`n") + "`n`n以后直接双击桌面图标即可自动启用动态壁纸与毛玻璃界面。"
  } else {
    '未处理任何快捷方式，请确认桌面路径可访问。'
  }
  $doneChoice = Show-AgyDialog `
    -Badge '绑定完成' `
    -Title '快捷方式已准备就绪' `
    -Message $msg `
    -Hint '随时双击项目内的 restore-shortcut.vbs 即可一键恢复原状，零残留。' `
    -PrimaryText '立即启动 Antigravity' `
    -SecondaryText '完成'
  if ($doneChoice -eq 'primary') {
    Start-Process -FilePath $wscriptExe -ArgumentList @("`"$vbsPath`"")
  }
}
