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

$restored = 0
$logs = New-Object System.Collections.Generic.List[string]

if (Test-Path -LiteralPath $manifestPath) {
  try {
    $raw = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
    foreach ($prop in $raw.PSObject.Properties) {
      $entry = $prop.Value
      $lnk = [string]$entry.lnk
      $bakLeaf = [string]$entry.bak
      $name = if ($entry.name) { [string]$entry.name } else { $prop.Name }

      if ($bakLeaf) {
        $bakFull = Join-Path $backupDir $bakLeaf
        if ($lnk -and (Test-Path -LiteralPath $bakFull)) {
          Copy-Item -LiteralPath $bakFull -Destination $lnk -Force
          $line = "已恢复$name：$lnk"
          $logs.Add($line)
          if (-not $Gui) { Write-Output $line }
          $restored++
        }
      } elseif ($entry.created -eq $true -and $lnk -and (Test-Path -LiteralPath $lnk)) {
        Remove-Item -LiteralPath $lnk -Force
        $line = "已移除由脚本创建的$name：$lnk"
        $logs.Add($line)
        if (-not $Gui) { Write-Output $line }
        $restored++
      }
    }
  } catch {
    if (-not $Gui) { Write-Warning "读取快捷方式清单失败，将回退到默认备份探测：$($_.Exception.Message)" }
  }
}

# Fallback for legacy backups created before shortcuts.json existed
if ($restored -eq 0) {
  $desktop = [Environment]::GetFolderPath('Desktop')
  $desktopLnk = Join-Path $desktop 'Antigravity.lnk'
  if (-not (Test-Path -LiteralPath $desktopLnk) -and (Test-Path -LiteralPath $desktop)) {
    $nested = Get-ChildItem -LiteralPath $desktop -Directory -ErrorAction SilentlyContinue | ForEach-Object {
      $c = Join-Path $_.FullName 'Antigravity.lnk'
      if (Test-Path -LiteralPath $c) { $c }
    } | Select-Object -First 1
    if ($nested) { $desktopLnk = $nested }
  }

  $startMenuRoot = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'
  $startLnk = @(
    (Join-Path $startMenuRoot 'Antigravity.lnk'),
    (Join-Path $startMenuRoot 'Antigravity\Antigravity.lnk')
  ) | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
  if (-not $startLnk) { $startLnk = Join-Path $startMenuRoot 'Antigravity.lnk' }

  $legacyTargets = @(
    @{ Name = '桌面快捷方式'; Lnk = $desktopLnk; Bak = (Join-Path $backupDir 'Antigravity.desktop.lnk.bak') },
    @{ Name = '开始菜单快捷方式'; Lnk = $startLnk; Bak = (Join-Path $backupDir 'Antigravity.startmenu.lnk.bak') }
  )

  foreach ($t in $legacyTargets) {
    if ($t.Lnk -and (Test-Path -LiteralPath $t.Bak)) {
      Copy-Item -LiteralPath $t.Bak -Destination $t.Lnk -Force
      $line = "已恢复$($t.Name)：$($t.Lnk)"
      $logs.Add($line)
      if (-not $Gui) { Write-Output $line }
      $restored++
    }
  }
}

if ($restored -eq 0) {
  $noneMsg = '未发现快捷方式备份文件，当前快捷方式无需恢复。'
  if ($Gui -and (Get-Command Show-AgyDialog -ErrorAction SilentlyContinue)) {
    [void](Show-AgyDialog -Badge '一键还原' -Title '无需恢复' -Message $noneMsg -PrimaryText '知道了')
  } else {
    Write-Output $noneMsg
  }
} elseif ($Gui -and (Get-Command Show-AgyDialog -ErrorAction SilentlyContinue)) {
  [void](Show-AgyDialog `
    -Badge '一键还原完成' `
    -Title '已恢复原版快捷方式' `
    -Message ($logs -join "`n") `
    -Hint 'Antigravity 本体文件从未被修改；如需彻底卸载，直接删除本文件夹即可。' `
    -PrimaryText '好的')
}
