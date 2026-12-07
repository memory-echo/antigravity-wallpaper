# Shared scene property builder for record-scene.ps1 (Windows PowerShell 5.1).

function Build-SceneAutoProperties {
  param(
    [string]$ProjectJsonPath,
    [string]$WeExePath = '',
    [bool]$HideHudWidgets = $true
  )
  $props = [ordered]@{}
  $diag = {
    param([string]$Message)
    if (Get-Command Write-Diag -ErrorAction SilentlyContinue) {
      Write-Diag $Message
    }
  }

  # Layer 1: Read-only inherit user's saved WE properties for this wallpaper (Monitor0 preferred)
  if ($WeExePath) {
    try {
      $weDir = Split-Path -Parent $WeExePath
      $weCfgPath = Join-Path $weDir 'config.json'
      if (Test-Path -LiteralPath $weCfgPath) {
        $weCfg = Get-Content -LiteralPath $weCfgPath -Raw -Encoding UTF8 | ConvertFrom-Json
        $normTarget = ($ProjectJsonPath -replace '\\', '/').ToLowerInvariant()
        $folderId = Split-Path -Leaf (Split-Path -Parent $ProjectJsonPath)
        foreach ($uProp in $weCfg.PSObject.Properties) {
          $uVal = $uProp.Value
          if ($uVal -and ($uVal.PSObject.Properties.Name -contains 'wproperties')) {
            $wprops = $uVal.wproperties
            foreach ($wpEntry in $wprops.PSObject.Properties) {
              $kNorm = ($wpEntry.Name -replace '\\', '/').ToLowerInvariant()
              if ($kNorm -eq $normTarget -or ($folderId -and $kNorm.Contains("/$folderId/"))) {
                $monitors = $wpEntry.Value
                if ($monitors) {
                  $chosen = $null
                  if ($monitors.PSObject.Properties.Name -contains 'Monitor0') {
                    $chosen = $monitors.Monitor0
                  } else {
                    $firstMon = $monitors.PSObject.Properties | Select-Object -First 1
                    if ($firstMon) { $chosen = $firstMon.Value }
                  }
                  if ($chosen) {
                    foreach ($kv in $chosen.PSObject.Properties) {
                      $props[$kv.Name] = $kv.Value
                    }
                  }
                }
                break
              }
            }
            break
          }
        }
      }
    } catch {
      & $diag ("Inherit wproperties skipped: " + $_.Exception.Message)
    }
  }

  # Always mute during capture
  $props['volume'] = 0

  # Layer 2 & 3: Inspect project.json properties to suppress prompt boxes & optional HUD text widgets
  try {
    $pjObj = Get-Content -LiteralPath $ProjectJsonPath -Raw -Encoding UTF8 | ConvertFrom-Json
    $pjProps = $null
    if ($pjObj -and $pjObj.general -and $pjObj.general.properties) {
      $pjProps = $pjObj.general.properties
    }
    if ($pjProps) {
      $excludeAnimRe = '(?i)(呼吸|动画|头发|发丝|飘动|眨眼|粒子|特效|光效|视差|随.*时间变化|固定时间|时间段|时间变化|昼夜|天气变化|景深|蝴蝶|花瓣|光点|水波|bloom|parallax|cloud|rain|snow|petal|butterfly|water\s*flow|water\s*wave|wave|fire|smoke|leaf|flower|grass|tree|curtain|cloth|blink|time\s*of\s*day|day.?night)'
      $excludeFormatRe = '(?i)(24\s*h|12\s*h|12\s*时制|24\s*小时|hour\s*format|clock\s*format|time-system|24hour)'
      $promptRe = '(?i)(提示框|入场提示|提示文本|弹窗|公告框|使用说明|注意事项|prompt\s*box|entry\s*prompt|welcome\s*box|notice\s*box)'
      $invertedHudHideRe = '(?i)(关闭作者营销词|hide\s*marketing|remove\s*media\s*poster|turnoffalbumcoverposter|turn\s*off\s*(hot\s*temperature|pollen\s*warning|torrential\s*rain))'
      $invertedPrefixRe = '(?i)^[^\p{L}\p{Nd}]*(关闭|隐藏|移除|取消显示|hide\s+|remove\s+|turn\s+off\s+|disable\s+)'
      $exactHudLabelRe = '(?i)^(时间|日期|星期|时钟|日历|帧率|水印|音频|频谱|clock|date|day|time|weekday|calendar|fps|watermark|visualizer)$'
      $hudRe = '(?i)(总组件|时钟|时间组件|时间开关|显示时间|时间显示|日期|星期|日历|秒数|帧率|早中晚|问候|组件自定义文字|自定义文字|弹幕开关|天气状态显示|组件倒影|水印|音频条|音频\s*audio\b|底部音频|音频光圈|音频光环|音频可视化|可视化音频|频谱|音乐组件|音乐播放|媒体集成|媒体中心|媒体信息|歌曲显示|歌词|鼠标尾迹|鼠标拖尾|鼠标轨迹|光标拖尾|光标波纹|赞助信息|倒计时|系统信息|ui_editor_preset_clock|ui_editor_properties_date|ui_settings_audio|\b(clock|date|time|weekday|calendar|fps|soundbar|visualizer)\b|timeswitch|showday|showseconds|day\s*(display|component|abbreviation|of\s*week)|riqixianshi|shijxianshi|framerate|time\s*component|date\s*component|week\s*component|second\s*display|custom\s*text|screen\s*text|component\s*reflection|watermark|audio\s*(bar|bars|visual|vis\.?|aperture|ring)|visualized\s*audio|audioring|audiobars|bottom\s*audio|music\s*player|media\s*(integration|center|info)|display\s*media|playing\s*songs?|mouse\s*trail|cursor\s*(trail|ripple)|general\s*component)'
      $hudComboRe = '(?i)(总组件|general\s*component|音频条|音频组件|audio\s*(bars?|visual|strip|component)|audiobars|\bvisualizer\b|ui_settings_audio|音频可视化|频谱|时钟|clock|时间样式|时间显示|时间组件|时间\s*/\s*(样式|clock)|time\s*(style|component|display)|time\s*/\s*style|日期|date|星期|week\s*component|日历|calendar|帧率|\bfps\b|媒体集成|media\s*integration|天气图标|weather\s*icons?|提示框|功能简要介绍|组件底部)'
      $hudComboKeyRe = '(?i)^(fps|clock|clockstyle|time|date|day\d*|week\d*|calendar|audiobars?|audiovisualizer|mediaintegration|weathericons?)$'
      $hudOpacitySliderRe = '(?i)(((clock|date|time|week|day|calendar|fps|audio|visual|visualizer|watermark|signature|hud|text|component|时钟|时间|日期|星期|日历|帧率|音频|频谱|水印|署名|签名|文字|组件).{0,24}(opacity|alpha|transparen|透明|不透明|显示度))|((opacity|alpha|transparen|透明|不透明|显示度).{0,24}(clock|date|time|week|day|calendar|fps|audio|visual|visualizer|watermark|signature|hud|text|component|时钟|时间|日期|星期|日历|帧率|音频|频谱|水印|署名|签名|文字|组件))|(音频光环亮度))'
      $offToken = '(?:关|关闭|无|隐藏|不显示|不开启|off|none|hide|hidden|close|closed|disable|disabled|nothing|no)'
      $offOptRe = "(?i)^(${offToken}(\s*[/|·\-()（）]?\s*${offToken})?|no\s+(clock|date|time|audio|bar|bars|visualizer|text|hud|icon|icons|widget|media))$"

      # Sort properties by declared order so we can detect clock position sliders right after a toggle-less clock combo
      $orderedProps = @($pjProps.PSObject.Properties | Sort-Object {
        $val = $_.Value
        if ($val -and ($val.PSObject.Properties.Name -contains 'order')) { [int]$val.order } else { 9999 }
      })

      $clockComboOrder = -999
      foreach ($p in $orderedProps) {
        $k = $p.Name
        $v = $p.Value
        if (-not $v) { continue }
        $pType = if ($v.PSObject.Properties.Name -contains 'type') { [string]$v.type } else { '' }
        $pOrder = if ($v.PSObject.Properties.Name -contains 'order') { [int]$v.order } else { 9999 }
        $rawText = if ($v.PSObject.Properties.Name -contains 'text') { [string]$v.text } else { '' }
        $cleanText = ([regex]::Replace($rawText, '<[^>]+>', ' ') -replace '\s+', ' ').Trim()
        $combined = "$k $cleanText"

        if ($pType -eq 'bool') {
          if ($combined -match $excludeAnimRe -or $combined -match $excludeFormatRe) { continue }
          if ($HideHudWidgets -and ($combined -match $invertedHudHideRe)) {
            $props[$k] = $true
            continue
          }
          if ($cleanText -match $invertedPrefixRe) { continue }
          if ($combined -match $promptRe) {
            $props[$k] = $false
            continue
          }
          if ($HideHudWidgets -and (($cleanText -match $exactHudLabelRe) -or ($combined -match $hudRe))) {
            $props[$k] = $false
            continue
          }
        } elseif ($HideHudWidgets -and $pType -eq 'combo') {
          if ($combined -match $excludeAnimRe) { continue }
          if ((($cleanText -match $exactHudLabelRe) -or ($k -match $hudComboKeyRe) -or ($combined -match $hudComboRe)) -and ($v.PSObject.Properties.Name -contains 'options')) {
            $turnedOff = $false
            foreach ($opt in $v.options) {
              $lbl = ([regex]::Replace([string]$opt.label, '<[^>]+>', ' ') -replace '\s+', ' ').Trim()
              if ($lbl -match $offOptRe) {
                $props[$k] = $opt.value
                $turnedOff = $true
                break
              }
            }
            if (-not $turnedOff -and (($cleanText -match $exactHudLabelRe) -or ($combined -match '(?i)(时钟|clock|时间样式|时间显示|time\s*(style|display))'))) {
              $clockComboOrder = $pOrder
            }
          }
        } elseif ($HideHudWidgets -and $pType -eq 'slider') {
          $sMin = if ($v.PSObject.Properties.Name -contains 'min') { [double]$v.min } else { 0 }
          $sMax = if ($v.PSObject.Properties.Name -contains 'max') { [double]$v.max } else { 0 }
          if ($sMin -eq 0 -and ($combined -notmatch $excludeAnimRe) -and ($combined -match $hudOpacitySliderRe)) {
            $props[$k] = 0
            continue
          }
          if (($pOrder -gt $clockComboOrder) -and ($pOrder -le ($clockComboOrder + 3))) {
            # Push toggle-less clock completely off-screen using its adjacent X/Y sliders
            if ($cleanText -match '(?i)(^[xy]轴?$|位置\s*[xy]|pos.*[xy])' -and ($cleanText -notmatch '(?i)(人物|character|镜头|lens)')) {
              if ($sMax -ge 2500) { $props[$k] = $sMax }
              elseif ($sMin -le -2000) { $props[$k] = $sMin }
            }
          }
        }
      }
    }
  } catch {
    & $diag ("Scan project.json properties skipped: " + $_.Exception.Message)
  }

  return $props
}
