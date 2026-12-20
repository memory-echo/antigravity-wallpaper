param(
  [switch]$Gui
)

$ErrorActionPreference = 'Stop'

$root = $PSScriptRoot
$backupDir = Join-Path $root 'backup'
$manifestPath = Join-Path $backupDir 'shortcuts.json'
$dialogScript = Join-Path $root 'ui-dialog.ps1'

if ($Gui -and (Test-Path -LiteralPath $dialogScript)) {
  . $dialogScript
}

. (Join-Path $root 'lib\windows-shortcuts.ps1')
$guardHelper = Join-Path $root 'lib\windows-guard.ps1'
if (Test-Path -LiteralPath $guardHelper) { . $guardHelper }
$vbsPath = Join-Path $root 'launch.vbs'
$guardVbs = Join-Path $root 'guard.vbs'
$guardPs1 = Join-Path $root 'guard.ps1'
$wshell = New-Object -ComObject WScript.Shell
$logs = New-Object System.Collections.Generic.List[string]
$failures = New-Object System.Collections.Generic.List[string]

function Get-LegacyEntries {
  $entries = @{}
  $desktop = [Environment]::GetFolderPath('Desktop')
  $desktopLnk = Join-Path $desktop 'Antigravity.lnk'
  if (-not [IO.File]::Exists($desktopLnk) -and [IO.Directory]::Exists($desktop)) {
    $nested = Get-ChildItem -LiteralPath $desktop -Directory -ErrorAction SilentlyContinue |
      ForEach-Object { Join-Path $_.FullName 'Antigravity.lnk' } |
      Where-Object { [IO.File]::Exists($_) } | Select-Object -First 1
    if ($nested) { $desktopLnk = $nested }
  }
  $startRoot = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'
  $startLnk = Join-Path $startRoot 'Antigravity.lnk'
  $nestedStart = Join-Path $startRoot 'Antigravity\Antigravity.lnk'
  if (-not [IO.File]::Exists($startLnk) -and [IO.File]::Exists($nestedStart)) { $startLnk = $nestedStart }
  foreach ($target in @(
    @{ key = 'desktop'; name = '桌面快捷方式'; lnk = $desktopLnk; bak = 'Antigravity.desktop.lnk.bak' },
    @{ key = 'startmenu'; name = '开始菜单快捷方式'; lnk = $startLnk; bak = 'Antigravity.startmenu.lnk.bak' }
  )) {
    if ([IO.File]::Exists((Join-Path $backupDir $target.bak))) {
      $entries[$target.key] = $target
    }
  }
  return $entries
}

$lock = $null
try {
  if ([IO.Directory]::Exists($backupDir)) {
    $lock = Open-ShortcutLock $backupDir
    if ([IO.File]::Exists($manifestPath)) {
      $manifest = Read-ShortcutManifest $manifestPath
    } else {
      $manifest = Get-LegacyEntries
      if ($manifest.Count) { Write-ShortcutManifest $manifestPath $manifest }
    }
    foreach ($key in @($manifest.Keys)) {
      $entry = $manifest[$key]
      try {
        $lnk = [string]$entry.lnk
        $created = $entry.created -eq $true
        if ($entry.bak) {
          $backup = Join-Path $backupDir $entry.bak
          if (-not [IO.File]::Exists($backup)) { throw "缺少备份：$backup" }
          # Older repeat installs sometimes backed up the wallpaper wrapper itself.
          if (-not $entry.exe) {
            $oldLink = Get-ShortcutDetails $wshell $backup
            $created = Test-WallpaperShortcut $oldLink $vbsPath
          }
        } elseif (-not $created) {
          throw '没有可用的原始备份。'
        }
        if ($created) {
          if ([IO.File]::Exists($lnk)) {
            $current = Get-ShortcutDetails $wshell $lnk
            if (Test-WallpaperShortcut $current $vbsPath) {
              [IO.File]::Delete($lnk)
            } else {
              $logs.Add("已保留用户替换的图标：$lnk")
            }
          }
        } else {
          $matches = [IO.File]::Exists($lnk) -and [Collections.StructuralComparisons]::StructuralEqualityComparer.Equals(
            [IO.File]::ReadAllBytes($lnk), [IO.File]::ReadAllBytes($backup))
          if (-not $matches) { Copy-Item -LiteralPath $backup -Destination $lnk -Force }
        }
        $manifest.Remove($key)
        try { Write-ShortcutManifest $manifestPath $manifest } catch { $manifest[$key] = $entry; throw }
        if ($entry.bak -and -not ($manifest.Values | Where-Object { $_.bak -eq $entry.bak })) {
          Remove-Item -LiteralPath $backup -Force -ErrorAction SilentlyContinue
        }
        $logs.Add("已完成还原：$lnk")
      } catch {
        $failures.Add("$($entry.lnk) — $($_.Exception.Message)")
      }
    }
  }
  if (Get-Command Disable-WallpaperGuard -ErrorAction SilentlyContinue) {
    $removedGuard = Disable-WallpaperGuard -BackupDir $backupDir -GuardVbs $guardVbs -GuardPs1 $guardPs1
    if ($removedGuard) { $logs.Add('已关闭并移除后台壁纸守护自启项') }
  }
} catch {
  $failures.Add($_.Exception.Message)
} finally {
  if ($lock) { $lock.Dispose() }
}

$hasGuiDialog = $Gui -and [bool](Get-Command Show-AgyDialog -ErrorAction SilentlyContinue)
if ($failures.Count -gt 0) {
  $msg = (@($logs.ToArray()) + @($failures.ToArray())) -join [Environment]::NewLine
  if ($hasGuiDialog) {
    [void](Show-AgyDialog -Title '仍有快捷方式待还原' -Message $msg -Hint '请保留项目和备份目录。解除占用或恢复写权限后，再运行还原程序。' -PrimaryText '知道了')
  } else {
    $logs | Write-Output
    $failures | ForEach-Object { Write-Warning $_ }
  }
  exit 1
}
if ($logs.Count -eq 0) { $logs.Add('没有需要还原的快捷方式。') }
if ($hasGuiDialog) {
  [void](Show-AgyDialog -Badge '一键还原完成' -Title '快捷方式还原完成' -Message ($logs -join [Environment]::NewLine) -Hint '删除项目目录前，请先备份要保留的壁纸、开机视频与配置。' -PrimaryText '好的')
} else {
  $logs | Write-Output
}
