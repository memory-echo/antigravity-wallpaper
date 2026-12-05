param(
  [Parameter(Mandatory = $true)][string]$ProjectJson,
  [Parameter(Mandatory = $true)][string]$OutputMp4,
  [string]$ThumbSource = '',
  [string]$ThumbDest = '',
  [int]$DurationSec = 14,
  [int]$Width = 1920,
  [int]$Height = 1080,
  [int]$Fps = 30,
  [string]$CleanHud = 'true',
  [string]$RecordTimeSlots = 'auto',
  [string]$Title = '',
  [string]$StatusFile = '',
  [string]$TempDir = ''
)

$ErrorActionPreference = 'Continue'
$inv = [System.Globalization.CultureInfo]::InvariantCulture
$logFile = Join-Path $PSScriptRoot 'record-scene.log'

# Cap diagnostic log size at 512 KB so it never grows unbounded
try {
  if ((Test-Path -LiteralPath $logFile) -and ((Get-Item -LiteralPath $logFile).Length -gt 524288)) {
    $tail = Get-Content -LiteralPath $logFile -Tail 200 -Encoding UTF8 -ErrorAction SilentlyContinue
    if ($tail) {
      [System.IO.File]::WriteAllLines($logFile, $tail, (New-Object System.Text.UTF8Encoding($false)))
    }
  }
} catch {}

function Write-Diag {
  param([string]$Line)
  try {
    $ts = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss.fff')
    [System.IO.File]::AppendAllText($logFile, "[$ts] $Line`r`n", (New-Object System.Text.UTF8Encoding($false)))
  } catch {}
}

function Write-Status {
  param(
    [string]$Stage,
    [int]$Progress,
    [string]$Message,
    [string]$ErrorText = '',
    [string]$OutputFile = ''
  )
  if (-not $StatusFile) { return }
  try {
    $obj = [ordered]@{
      stage = $Stage
      progress = $Progress
      message = $Message
      error = $ErrorText
      outputFile = $OutputFile
      updatedAt = (Get-Date).ToString('o')
    }
    $json = $obj | ConvertTo-Json -Compress
    $tmp = "$StatusFile.tmp"
    [System.IO.File]::WriteAllText($tmp, $json, (New-Object System.Text.UTF8Encoding($false)))
    Move-Item -LiteralPath $tmp -Destination $StatusFile -Force
  } catch {}
}

function Format-WinArg {
  param([string]$Arg)
  if ($null -eq $Arg) { return '""' }
  if ($Arg.Length -eq 0) { return '""' }
  # Wallpaper Engine RAW~(...)~END payload must be passed unescaped
  if ($Arg.StartsWith('RAW~(') -and $Arg.EndsWith(')~END')) { return $Arg }
  if ($Arg -notmatch '[\s"]') { return $Arg }
  $escaped = $Arg -replace '(\\*)"', '$1$1\"'
  $escaped = $escaped -replace '(\\+)$', '$1$1'
  return '"' + $escaped + '"'
}

function Invoke-NativeTool {
  param(
    [Parameter(Mandatory = $true)][string]$ExePath,
    [Parameter(Mandatory = $true)][string[]]$ArgList,
    [int]$TimeoutMs = 120000
  )
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $ExePath
  $psi.Arguments = (($ArgList | ForEach-Object { Format-WinArg $_ }) -join ' ')
  $psi.UseShellExecute = $false
  $psi.CreateNoWindow = $true
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true

  $proc = New-Object System.Diagnostics.Process
  $proc.StartInfo = $psi
  [void]$proc.Start()
  $stdoutTask = $proc.StandardOutput.ReadToEndAsync()
  $stderrTask = $proc.StandardError.ReadToEndAsync()
  $exited = $proc.WaitForExit($TimeoutMs)
  if (-not $exited) {
    try { $proc.Kill() } catch {}
    return [pscustomobject]@{ ExitCode = -999; StdOut = ''; StdErr = 'Process timeout' }
  }
  $proc.WaitForExit()
  return [pscustomobject]@{
    ExitCode = $proc.ExitCode
    StdOut = $stdoutTask.Result
    StdErr = $stderrTask.Result
  }
}

function Start-WeControl {
  param(
    [Parameter(Mandatory = $true)][string]$WeExe,
    [Parameter(Mandatory = $true)][string[]]$ArgList
  )
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $WeExe
  $psi.Arguments = (($ArgList | ForEach-Object { Format-WinArg $_ }) -join ' ')
  $psi.UseShellExecute = $false
  $psi.CreateNoWindow = $true
  Write-Diag ("WE_CMD: " + $psi.Arguments)
  $p = [System.Diagnostics.Process]::Start($psi)
  if ($p) { $p.Dispose() }
}

function Build-SceneAutoProperties {
  param(
    [string]$ProjectJsonPath,
    [string]$WeExePath,
    [bool]$HideHudWidgets
  )
  $props = [ordered]@{}

  # Layer 1: Read-only inherit user's saved WE properties for this wallpaper (Monitor0 preferred)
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
    Write-Diag ("Inherit wproperties skipped: " + $_.Exception.Message)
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
      $excludeAnimRe = '(?i)(呼吸|动画|头发|发丝|飘动|眨眼|粒子|特效|光效|视差|随.*时间变化|昼夜|天气变化|景深|蝴蝶|花瓣|光点|bloom|parallax|cloud|rain|snow|petal|butterfly|water|wave|fire|smoke|leaf|flower|grass|tree|curtain|cloth|blink)'
      $promptRe = '(?i)(提示框|入场提示|提示文本|弹窗|公告框|使用说明|注意事项|prompt\s*box|entry\s*prompt|welcome\s*box|notice\s*box)'
      $hudRe = '(?i)(总组件|时钟|时间组件|显示时间|时间显示|日期|星期|秒数|帧率|早中晚|问候|组件自定义文字|自定义文字|水印|音频条|底部音频|音频光圈|音频光环|音频可视化|频谱|音乐组件|音乐播放|媒体集成|歌词|鼠标尾迹|鼠标拖尾|光标拖尾|光标波纹|赞助信息|倒计时|系统信息|^(时间|日期|星期|时钟|日历)$|\b(clock|date|day|time|weekday|fps|soundbar)\b|framerate|time\s*component|date\s*component|week\s*component|second\s*display|custom\s*text|watermark|audio\s*(bar|visual|aperture|ring)|bottom\s*audio|music\s*player|media\s*integration|mouse\s*trail|cursor\s*(trail|ripple)|general\s*component)'
      $offOptRe = '(?i)^(关|关闭|无|隐藏|不显示|off|none|hide|disable|disabled)$'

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
          if ($cleanText -match $excludeAnimRe) { continue }
          if ($combined -match $promptRe) {
            $props[$k] = $false
            continue
          }
          if ($HideHudWidgets -and ($combined -match $hudRe)) {
            $props[$k] = $false
            continue
          }
        } elseif ($HideHudWidgets -and $pType -eq 'combo') {
          if ($cleanText -match $excludeAnimRe) { continue }
          if (($combined -match '(?i)(音频条|audio\s*bar|时钟|clock|时间样式|time\s*style|日期|date|帧率|fps|提示框|功能简要介绍)') -and ($v.PSObject.Properties.Name -contains 'options')) {
            $turnedOff = $false
            foreach ($opt in $v.options) {
              $lbl = ([regex]::Replace([string]$opt.label, '<[^>]+>', ' ') -replace '\s+', ' ').Trim()
              if ($lbl -match $offOptRe) {
                $props[$k] = $opt.value
                $turnedOff = $true
                break
              }
            }
            if (-not $turnedOff -and ($combined -match '(?i)(时钟|clock|时间样式|time\s*style)')) {
              $clockComboOrder = $pOrder
            }
          }
        } elseif ($HideHudWidgets -and $pType -eq 'slider' -and ($pOrder -gt $clockComboOrder) -and ($pOrder -le ($clockComboOrder + 3))) {
          # Push toggle-less clock completely off-screen using its adjacent X/Y sliders
          if ($cleanText -match '(?i)(^[xy]轴?$|位置\s*[xy]|pos.*[xy])' -and ($cleanText -notmatch '(?i)(人物|character|镜头|lens)')) {
            $sMin = if ($v.PSObject.Properties.Name -contains 'min') { [double]$v.min } else { 0 }
            $sMax = if ($v.PSObject.Properties.Name -contains 'max') { [double]$v.max } else { 0 }
            if ($sMax -ge 2500) { $props[$k] = $sMax }
            elseif ($sMin -le -2000) { $props[$k] = $sMin }
          }
        }
      }
    }
  } catch {
    Write-Diag ("Scan project.json properties skipped: " + $_.Exception.Message)
  }

  return $props
}

function Detect-TimeSlotPlan {
  param([string]$ProjectJsonPath)
  try {
    $pjObj = Get-Content -LiteralPath $ProjectJsonPath -Raw -Encoding UTF8 | ConvertFrom-Json
    if (-not ($pjObj -and $pjObj.general -and $pjObj.general.properties)) { return $null }
    $pjProps = $pjObj.general.properties

    # Find optional timevarying toggle & custom hour thresholds
    $timeVaryingKey = $null
    $hours = @{ morning = 5; day = 9; dusk = 17; night = 20 }
    foreach ($p in $pjProps.PSObject.Properties) {
      $k = $p.Name; $v = $p.Value
      if (-not $v) { continue }
      $pType = if ($v.PSObject.Properties.Name -contains 'type') { [string]$v.type } else { '' }
      $rawText = if ($v.PSObject.Properties.Name -contains 'text') { [string]$v.text } else { '' }
      $cleanText = ([regex]::Replace($rawText, '<[^>]+>', ' ') -replace '\s+', ' ').Trim()
      $comb = "$k $cleanText"

      if ($pType -eq 'bool' -and ($comb -match '(?i)(随现实时间变化|timevarying|auto.?time)')) {
        $timeVaryingKey = $k
      }
      if ($pType -eq 'textinput' -or $pType -eq 'slider') {
        $n = 0
        if ([int]::TryParse([string]$v.value, [ref]$n) -and $n -ge 0 -and $n -le 23) {
          if ($comb -match '(?i)(morningtime|清晨开始)') { $hours['morning'] = $n }
          elseif ($comb -match '(?i)(daytime|白天开始)') { $hours['day'] = $n }
          elseif ($comb -match '(?i)(dusktime|黄昏开始)') { $hours['dusk'] = $n }
          elseif ($comb -match '(?i)(nighttime|夜晚开始)') { $hours['night'] = $n }
        }
      }
    }

    # Find time-of-day selector combo
    foreach ($p in $pjProps.PSObject.Properties) {
      $k = $p.Name; $v = $p.Value
      if (-not $v) { continue }
      $pType = if ($v.PSObject.Properties.Name -contains 'type') { [string]$v.type } else { '' }
      if ($pType -ne 'combo' -or -not ($v.PSObject.Properties.Name -contains 'options')) { continue }
      $rawText = if ($v.PSObject.Properties.Name -contains 'text') { [string]$v.text } else { '' }
      $cleanText = ([regex]::Replace($rawText, '<[^>]+>', ' ') -replace '\s+', ' ').Trim()
      if ("$k $cleanText" -notmatch '(?i)(时间段选择|时间变化|time\s*of\s*day|time\s*period|day.?night)') { continue }

      $found = [ordered]@{}
      foreach ($opt in $v.options) {
        $lbl = ([regex]::Replace([string]$opt.label, '<[^>]+>', ' ') -replace '\s+', ' ').Trim()
        if ($lbl -match '(?i)(渐变|gradient|automatic|自动|auto)') { continue }
        $slotKey = $null; $cnLabel = $null
        if ($lbl -match '(?i)(清晨|早晨|黎明|morning|dawn)') { $slotKey = 'morning'; $cnLabel = '清晨' }
        elseif ($lbl -match '(?i)(白天|正午|日间|\bday\b|daytime)') { $slotKey = 'day'; $cnLabel = '白天' }
        elseif ($lbl -match '(?i)(黄昏|傍晚|日落|夕阳|dusk|sunset|evening)') { $slotKey = 'dusk'; $cnLabel = '黄昏' }
        elseif ($lbl -match '(?i)(夜晚|夜间|深夜|黑夜|\bnight\b)' -and ($lbl -notmatch '(?i)lights\s*on')) { $slotKey = 'night'; $cnLabel = '夜晚' }

        if ($slotKey -and -not $found.Contains($slotKey)) {
          $found[$slotKey] = [ordered]@{
            key = $slotKey
            label = $cnLabel
            startHour = $hours[$slotKey]
            comboValue = $opt.value
          }
        }
      }

      if ($found.Count -ge 2) {
        $slots = @($found.Values | Sort-Object { $_.startHour })
        $pjTitle = if ($pjObj.title) { [string]$pjObj.title } else { '' }
        return [ordered]@{
          comboKey = $k
          timeVaryingKey = $timeVaryingKey
          title = $pjTitle
          slots = $slots
        }
      }
    }
  } catch {
    Write-Diag ("Detect-TimeSlotPlan error: " + $_.Exception.Message)
  }
  return $null
}

function Capture-RawClip {
  param(
    [string]$FfmpegExe,
    [int]$RecX, [int]$RecY, [int]$RecW, [int]$RecH,
    [int]$FpsVal,
    [double]$RawSecVal,
    [string]$OutRawPath
  )
  $rawSecStr = $RawSecVal.ToString('0.###', $inv)
  $errs = @()

  if (Test-Path -LiteralPath $OutRawPath) { Remove-Item -LiteralPath $OutRawPath -Force -ErrorAction SilentlyContinue }
  $ddaFilter = "ddagrab=output_idx=0:draw_mouse=0:allow_fallback=1:offset_x=${RecX}:offset_y=${RecY}:video_size=${RecW}x${RecH}:framerate=${FpsVal},hwdownload,format=bgra,format=yuv420p"
  $ddaArgs = @(
    '-y', '-hide_banner', '-loglevel', 'warning',
    '-filter_complex', $ddaFilter,
    '-t', $rawSecStr,
    '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '16',
    $OutRawPath
  )
  $res = Invoke-NativeTool -ExePath $FfmpegExe -ArgList $ddaArgs -TimeoutMs ([int](($RawSecVal + 25) * 1000))
  $sz = if (Test-Path -LiteralPath $OutRawPath) { (Get-Item -LiteralPath $OutRawPath).Length } else { 0 }
  Write-Diag ("ddagrab(idx=0) exit={0} bytes={1} err={2}" -f $res.ExitCode, $sz, ($res.StdErr -replace "`r?`n", ' | '))
  if ($res.ExitCode -eq 0 -and $sz -gt 65536) {
    return [pscustomobject]@{ Ok = $true; Error = '' }
  }
  $errs += ("ddagrab[0](bytes=$sz): " + (($res.StdErr -split "`r?`n" | Where-Object { $_.Trim() } | Select-Object -Last 2) -join ' '))

  if (Test-Path -LiteralPath $OutRawPath) { Remove-Item -LiteralPath $OutRawPath -Force -ErrorAction SilentlyContinue }
  $gdiArgs = @(
    '-y', '-hide_banner', '-loglevel', 'warning',
    '-f', 'gdigrab',
    '-framerate', [string]$FpsVal,
    '-offset_x', [string]$RecX,
    '-offset_y', [string]$RecY,
    '-video_size', "${RecW}x${RecH}",
    '-draw_mouse', '0',
    '-i', 'desktop',
    '-t', $rawSecStr,
    '-pix_fmt', 'yuv420p',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '16',
    $OutRawPath
  )
  $res2 = Invoke-NativeTool -ExePath $FfmpegExe -ArgList $gdiArgs -TimeoutMs ([int](($RawSecVal + 25) * 1000))
  $sz2 = if (Test-Path -LiteralPath $OutRawPath) { (Get-Item -LiteralPath $OutRawPath).Length } else { 0 }
  Write-Diag ("gdigrab exit={0} bytes={1} err={2}" -f $res2.ExitCode, $sz2, ($res2.StdErr -replace "`r?`n", ' | '))
  if ($res2.ExitCode -eq 0 -and $sz2 -gt 65536) {
    return [pscustomobject]@{ Ok = $true; Error = '' }
  }
  $errs += ("gdigrab(bytes=$sz2): " + (($res2.StdErr -split "`r?`n" | Where-Object { $_.Trim() } | Select-Object -Last 2) -join ' '))
  return [pscustomobject]@{ Ok = $false; Error = ($errs -join ' ; ') }
}

function Encode-SeamlessLoop {
  param(
    [string]$FfmpegExe,
    [string]$FfprobeExe,
    [string]$InRawPath,
    [string]$OutMp4Path,
    [string]$OutThumbPath,
    [string]$FallbackThumbSource,
    [double]$FadeSecVal,
    [double]$DefaultRawSec
  )
  $actualDur = $DefaultRawSec
  if ($FfprobeExe) {
    $pr = Invoke-NativeTool -ExePath $FfprobeExe -ArgList @('-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', $InRawPath) -TimeoutMs 15000
    $parsedDur = 0.0
    if ($pr.ExitCode -eq 0 -and $pr.StdOut -and [double]::TryParse($pr.StdOut.Trim(), [System.Globalization.NumberStyles]::Float, $inv, [ref]$parsedDur) -and $parsedDur -gt 3.0) {
      $actualDur = $parsedDur
    }
  }

  $effFade = [Math]::Min($FadeSecVal, [Math]::Max(0.6, [Math]::Round($actualDur * 0.12, 3)))
  $effOutDur = [Math]::Round($actualDur - $effFade, 3)
  $effOffset = [Math]::Round($effOutDur - $effFade, 3)
  $effEnd = [Math]::Round($actualDur, 3)
  Write-Diag "Encoding rawDur=$actualDur fade=$effFade offset=$effOffset -> $OutMp4Path"

  $encOk = $false
  if ($effOffset -gt 1.0) {
    $fStr = $effFade.ToString('0.###', $inv)
    $oStr = $effOffset.ToString('0.###', $inv)
    $eStr = $effEnd.ToString('0.###', $inv)
    $loopGraph = "[0:v]split=2[v1][v2];[v1]trim=start=${fStr}:end=${eStr},setpts=PTS-STARTPTS[body];[v2]trim=start=0:end=${fStr},setpts=PTS-STARTPTS[head];[body][head]xfade=transition=fade:duration=${fStr}:offset=${oStr},format=yuv420p[out]"
    $encArgs = @(
      '-y', '-hide_banner', '-loglevel', 'warning',
      '-i', $InRawPath,
      '-filter_complex', $loopGraph,
      '-map', '[out]',
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '19',
      '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an',
      $OutMp4Path
    )
    $er = Invoke-NativeTool -ExePath $FfmpegExe -ArgList $encArgs -TimeoutMs 120000
    $osz = if (Test-Path -LiteralPath $OutMp4Path) { (Get-Item -LiteralPath $OutMp4Path).Length } else { 0 }
    Write-Diag ("xfade encode exit={0} bytes={1}" -f $er.ExitCode, $osz)
    if ($er.ExitCode -eq 0 -and $osz -gt 32768) { $encOk = $true }
  }

  if (-not $encOk) {
    $encFallback = @(
      '-y', '-hide_banner', '-loglevel', 'warning',
      '-i', $InRawPath,
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '19',
      '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an',
      $OutMp4Path
    )
    $er2 = Invoke-NativeTool -ExePath $FfmpegExe -ArgList $encFallback -TimeoutMs 120000
    $osz2 = if (Test-Path -LiteralPath $OutMp4Path) { (Get-Item -LiteralPath $OutMp4Path).Length } else { 0 }
    Write-Diag ("fallback encode exit={0} bytes={1}" -f $er2.ExitCode, $osz2)
    if ($er2.ExitCode -eq 0 -and $osz2 -gt 32768) { $encOk = $true }
  }

  if (-not $encOk) { return $false }

  if ($OutThumbPath) {
    $null = Invoke-NativeTool -ExePath $FfmpegExe -ArgList @('-y', '-hide_banner', '-loglevel', 'error', '-ss', '2', '-i', $OutMp4Path, '-frames:v', '1', '-vf', 'scale=480:-2', '-q:v', '3', $OutThumbPath) -TimeoutMs 15000
    if ((-not (Test-Path -LiteralPath $OutThumbPath)) -and $FallbackThumbSource -and (Test-Path -LiteralPath $FallbackThumbSource)) {
      Copy-Item -LiteralPath $FallbackThumbSource -Destination $OutThumbPath -Force -ErrorAction SilentlyContinue
    }
  }
  return $true
}

function Find-PythonExe {
  foreach ($name in @('python', 'python3', 'py')) {
    $cmd = Get-Command $name -ErrorAction SilentlyContinue
    if (-not ($cmd -and $cmd.Source -and (Test-Path -LiteralPath $cmd.Source))) { continue }
    # Skip Windows Store App Execution Alias stub that opens Store instead of running Python
    if ($cmd.Source -match '\\WindowsApps\\python3?\.exe$') { continue }
    $probe = Invoke-NativeTool -ExePath $cmd.Source -ArgList @('-c', 'import sys; print(sys.version_info[0])') -TimeoutMs 5000
    if ($probe.ExitCode -eq 0 -and $probe.StdOut.Trim() -eq '3') {
      return $cmd.Source
    }
  }
  return $null
}

function Try-ExtractNativePkgTimeSlots {
  param(
    [string]$ProjectJsonPath,
    [object]$TimePlan,
    [string]$BundleDir,
    [string]$FfmpegExe,
    [string]$FfprobeExe,
    [string]$TitleVal,
    [string]$ParentTempDir = ''
  )
  try {
    $sceneDir = Split-Path -Parent $ProjectJsonPath
    $pkgPath = Join-Path $sceneDir 'scene.pkg'
    if (-not (Test-Path -LiteralPath $pkgPath)) { return $false }
    $pyExe = Find-PythonExe
    if (-not $pyExe) { return $false }

    $baseTmp = if (-not [string]::IsNullOrWhiteSpace($ParentTempDir)) { $ParentTempDir } else { [System.IO.Path]::GetTempPath() }
    $tmpExtractDir = Join-Path $baseTmp ("agy_pkg_ext_" + [Guid]::NewGuid().ToString('N').Substring(0, 8))
    New-Item -ItemType Directory -Path $tmpExtractDir -Force | Out-Null
    $slotsSpecJson = ($TimePlan.slots | ConvertTo-Json -Compress)
    $pyCode = @'
import struct, os, sys, json, re, subprocess

pkg_path, out_dir, ffmpeg_exe, ffprobe_exe, wid, title_val, slots_json = sys.argv[1:8]
slots = json.loads(slots_json)
if isinstance(slots, dict):
    slots = [slots]

key_pats = {
    'morning': re.compile(r'(清晨|早晨|黎明|morning|dawn)', re.I),
    'day':     re.compile(r'(白天|正午|日间|\bday\b|daytime)', re.I),
    'dusk':    re.compile(r'(黄昏|傍晚|日落|夕阳|dusk|sunset|evening)', re.I),
    'night':   re.compile(r'(夜晚|夜间|深夜|黑夜|\bnight\b)', re.I),
}

with open(pkg_path, 'rb') as f:
    vlen = struct.unpack('<I', f.read(4))[0]
    f.read(vlen)
    count = struct.unpack('<I', f.read(4))[0]
    entries = []
    for _ in range(count):
        nlen = struct.unpack('<I', f.read(4))[0]
        name = f.read(nlen).decode('utf-8', errors='ignore')
        offset, length = struct.unpack('<II', f.read(8))
        entries.append((name, offset, length))
    data_start = f.tell()

    tex_videos = []
    for name, offset, length in entries:
        if not name.lower().endswith('.tex') or length < 5_000_000:
            continue
        f.seek(data_start + offset)
        head = f.read(256)
        ftyp = head.find(b'ftyp')
        if ftyp >= 4:
            tex_videos.append((name, offset, length, ftyp - 4))

    if len(tex_videos) < 2:
        sys.exit(2)

    matched = []
    for s in slots:
        pat = key_pats.get(s['key'])
        if not pat:
            continue
        hit = next((t for t in tex_videos if pat.search(t[0]) and '渐变' not in t[0] and '变化' not in t[0]), None)
        if hit:
            matched.append((s, hit))

    if len(matched) < 2:
        sys.exit(2)

    os.makedirs(out_dir, exist_ok=True)
    manifest_slots = []
    for s, (name, offset, length, mp4_off) in matched:
        f.seek(data_start + offset + mp4_off)
        raw_path = os.path.join(out_dir, f"_raw_{s['key']}.mp4")
        final_mp4 = os.path.join(out_dir, f"{s['key']}.mp4")
        thumb_jpg = os.path.join(out_dir, f"{s['key']}.jpg")
        with open(raw_path, 'wb') as out:
            rem = length - mp4_off
            while rem > 0:
                chunk = f.read(min(1048576, rem))
                if not chunk:
                    break
                out.write(chunk)
                rem -= len(chunk)

        pr = subprocess.run(
            [ffprobe_exe, '-v', 'error', '-select_streams', 'v:0',
             '-show_entries', 'stream=codec_name,pix_fmt',
             '-of', 'default=noprint_wrappers=1', raw_path],
            capture_output=True, encoding='utf-8', errors='replace'
        )
        info = (pr.stdout or '').lower()
        if 'h264' in info and 'yuv420p' in info:
            subprocess.run([ffmpeg_exe, '-y', '-hide_banner', '-loglevel', 'error',
                            '-i', raw_path, '-c:v', 'copy', '-movflags', '+faststart', '-an', final_mp4], check=True)
        else:
            subprocess.run([ffmpeg_exe, '-y', '-hide_banner', '-loglevel', 'error',
                            '-i', raw_path, '-vf', 'scale=min(2560\\,iw):-2', '-c:v', 'libx264',
                            '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p',
                            '-movflags', '+faststart', '-an', final_mp4], check=True)
        os.remove(raw_path)

        subprocess.run([ffmpeg_exe, '-y', '-hide_banner', '-loglevel', 'error',
                        '-ss', '1', '-i', final_mp4, '-frames:v', '1',
                        '-vf', 'scale=480:-2', '-q:v', '3', thumb_jpg], check=True)
        manifest_slots.append({
            'key': s['key'],
            'label': s['label'],
            'startHour': int(s['startHour']),
            'file': f"{s['key']}.mp4",
            'thumb': f"{s['key']}.jpg",
        })

    manifest = {
        'version': 1,
        'workshopId': wid,
        'title': title_val,
        'sourceMode': 'pkg-native-extract',
        'slots': manifest_slots,
    }
    with open(os.path.join(out_dir, 'manifest.json'), 'w', encoding='utf-8') as mf:
        json.dump(manifest, mf, ensure_ascii=False, indent=2)
    print('NATIVE_EXTRACTED=' + str(len(manifest_slots)))
'@
    $pyFile = Join-Path $tmpExtractDir 'extract.py'
    [System.IO.File]::WriteAllText($pyFile, $pyCode, (New-Object System.Text.UTF8Encoding($false)))
    $workshopId = Split-Path -Leaf $sceneDir
    $bundleTmp = Join-Path $tmpExtractDir 'bundle'
    $r = Invoke-NativeTool -ExePath $pyExe -ArgList @($pyFile, $pkgPath, $bundleTmp, $FfmpegExe, $FfprobeExe, $workshopId, $TitleVal, $slotsSpecJson) -TimeoutMs 120000
    Write-Diag ("NativePkgExtract exit={0} out={1} err={2}" -f $r.ExitCode, ($r.StdOut -replace "`r?`n", ' '), ($r.StdErr -replace "`r?`n", ' '))
    if ($r.ExitCode -eq 0 -and (Test-Path -LiteralPath (Join-Path $bundleTmp 'manifest.json'))) {
      if (Test-Path -LiteralPath $BundleDir) { Remove-Item -LiteralPath $BundleDir -Recurse -Force -ErrorAction SilentlyContinue }
      Move-Item -LiteralPath $bundleTmp -Destination $BundleDir -Force
      Remove-Item -LiteralPath $tmpExtractDir -Recurse -Force -ErrorAction SilentlyContinue
      return $true
    }
    Remove-Item -LiteralPath $tmpExtractDir -Recurse -Force -ErrorAction SilentlyContinue
  } catch {
    Write-Diag ("NativePkgExtract exception: " + $_.Exception.Message)
  }
  return $false
}

function Find-ToolExe {
  param([string]$Name)
  $localTool = Join-Path $PSScriptRoot "tools\$Name.exe"
  if (Test-Path -LiteralPath $localTool) { return $localTool }
  $cmd = Get-Command $Name -ErrorAction SilentlyContinue
  if ($cmd -and $cmd.Source -and (Test-Path -LiteralPath $cmd.Source)) {
    return $cmd.Source
  }
  if ($env:USERPROFILE) {
    $scoop = Join-Path $env:USERPROFILE "scoop\shims\$Name.exe"
    if (Test-Path -LiteralPath $scoop) { return $scoop }
  }
  $wingetRoot = Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Packages'
  if (Test-Path -LiteralPath $wingetRoot) {
    $hit = Get-ChildItem -Path $wingetRoot -Filter "$Name.exe" -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($hit) { return $hit.FullName }
  }
  $choco = Join-Path 'C:\ProgramData\chocolatey\bin' "$Name.exe"
  if (Test-Path -LiteralPath $choco) { return $choco }
  return $null
}

function Find-WallpaperEngineExe {
  $steamRoots = New-Object System.Collections.Generic.List[string]
  try {
    $regSteam = (Get-ItemProperty -Path 'HKCU:\Software\Valve\Steam' -Name 'SteamPath' -ErrorAction SilentlyContinue).SteamPath
    if ($regSteam) {
      $norm = $regSteam -replace '/', '\'
      if (Test-Path -LiteralPath $norm) { $steamRoots.Add($norm) }
      $vdfPath = Join-Path $norm 'steamapps\libraryfolders.vdf'
      if (Test-Path -LiteralPath $vdfPath) {
        $vdf = Get-Content -LiteralPath $vdfPath -Raw -Encoding UTF8 -ErrorAction SilentlyContinue
        foreach ($m in [regex]::Matches($vdf, '"path"\s+"([^"]+)"')) {
          $lib = $m.Groups[1].Value -replace '\\\\', '\'
          if ($lib -and (Test-Path -LiteralPath $lib)) { $steamRoots.Add($lib) }
        }
        foreach ($m in [regex]::Matches($vdf, '(?m)^\s*"\d+"\s+"([A-Za-z]:[^"]+)"')) {
          $lib = $m.Groups[1].Value -replace '\\\\', '\'
          if ($lib -and (Test-Path -LiteralPath $lib)) { $steamRoots.Add($lib) }
        }
      }
    }
  } catch {}

  foreach ($fallback in @('C:\Program Files (x86)\Steam', 'C:\Program Files\Steam', 'D:\Steam', 'D:\SteamLibrary', 'E:\Steam', 'E:\SteamLibrary', 'F:\Steam', 'F:\SteamLibrary', 'G:\Steam', 'G:\SteamLibrary', 'H:\Steam', 'H:\SteamLibrary')) {
    if (Test-Path -LiteralPath $fallback) { $steamRoots.Add($fallback) }
  }

  $seen = @{}
  foreach ($sr in $steamRoots) {
    $key = $sr.TrimEnd('\').ToLowerInvariant()
    if ($seen.ContainsKey($key)) { continue }
    $seen[$key] = $true
    foreach ($exeName in @('wallpaper64.exe', 'wallpaper32.exe')) {
      $c = Join-Path $sr "steamapps\common\wallpaper_engine\$exeName"
      if (Test-Path -LiteralPath $c) { return $c }
    }
  }
  $proc = Get-Process -Name 'wallpaper64','wallpaper32' -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($proc -and $proc.Path -and (Test-Path -LiteralPath $proc.Path)) {
    return $proc.Path
  }
  return $null
}

Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Text;
public class AgySceneWin {
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int nIndex);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindow(string lpClassName, string lpWindowName);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr hWnd, out RECT lpRect);
  [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr hWnd, ref POINT lpPoint);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);
  [DllImport("user32.dll")] public static extern IntPtr GetThreadDesktop(uint dwThreadId);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] public static extern IntPtr OpenInputDesktop(uint dwFlags, bool fInherit, uint dwDesiredAccess);
  [DllImport("user32.dll")] public static extern bool CloseDesktop(IntPtr hDesktop);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern bool GetUserObjectInformation(IntPtr hObj, int nIndex, StringBuilder pvInfo, int nLength, out int lpnLengthNeeded);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }

  public static string GetDesktopInfo() {
    string td = ReadDeskName(GetThreadDesktop(GetCurrentThreadId()));
    IntPtr inp = OpenInputDesktop(0, false, 0x0001);
    string id = ReadDeskName(inp);
    if (inp != IntPtr.Zero) CloseDesktop(inp);
    return "thread=" + td + " input=" + id;
  }
  private static string ReadDeskName(IntPtr h) {
    if (h == IntPtr.Zero) return "NULL";
    StringBuilder sb = new StringBuilder(128);
    int need = 0;
    GetUserObjectInformation(h, 2, sb, 256, out need);
    return sb.ToString();
  }

  public static double SampleRegionBrightness(int x, int y, int w, int h) {
    try {
      int sx = x + w / 4;
      int sy = y + h / 4;
      int sw = Math.Max(32, w / 2);
      int sh = Math.Max(32, h / 2);
      using (Bitmap bmp = new Bitmap(sw, sh)) {
        using (Graphics g = Graphics.FromImage(bmp)) {
          g.CopyFromScreen(sx, sy, 0, 0, new Size(sw, sh));
        }
        double sum = 0;
        int cnt = 0;
        int stepX = Math.Max(1, sw / 16);
        int stepY = Math.Max(1, sh / 16);
        for (int py = 0; py < sh; py += stepY) {
          for (int px = 0; px < sw; px += stepX) {
            Color c = bmp.GetPixel(px, py);
            sum += (0.299 * c.R + 0.587 * c.G + 0.114 * c.B);
            cnt++;
          }
        }
        return cnt > 0 ? (sum / cnt) : -1.0;
      }
    } catch {
      return -1.0;
    }
  }
}
"@ -ReferencedAssemblies System.Drawing

try { [AgySceneWin]::SetProcessDpiAwarenessContext([IntPtr](-4)) | Out-Null } catch {}

$winName = 'AGY_SCENE_REC'
$weExe = $null
$tempDir = if (-not [string]::IsNullOrWhiteSpace($TempDir)) { $TempDir } else { Join-Path ([System.IO.Path]::GetTempPath()) ("agy_scene_rec_" + [Guid]::NewGuid().ToString('N').Substring(0, 8)) }
$rawMp4 = Join-Path $tempDir 'raw.mp4'
$tmpOutMp4 = Join-Path $tempDir 'loop.mp4'
$hadWeUiBefore = $false
$windowOpened = $false

try {
  Write-Diag "=== START record-scene === ProjectJson=$ProjectJson Duration=$DurationSec Desk=$([AgySceneWin]::GetDesktopInfo())"
  Write-Status -Stage 'init' -Progress 5 -Message '正在检查录制环境与 Wallpaper Engine...'

  if (-not (Test-Path -LiteralPath $ProjectJson)) {
    throw "找不到场景配置文件：$ProjectJson"
  }

  $weExe = Find-WallpaperEngineExe
  if (-not $weExe) {
    throw '未找到 Wallpaper Engine（wallpaper64.exe），请确认已安装并运行。'
  }

  $ffmpeg = Find-ToolExe -Name 'ffmpeg'
  $ffprobe = Find-ToolExe -Name 'ffprobe'
  if (-not $ffmpeg) {
    throw '未找到 FFmpeg，无法录制场景壁纸。请在终端运行 winget install Gyan.FFmpeg（或将 ffmpeg.exe 放入 tools\ 目录）后重试。'
  }
  Write-Diag "Tools: WE=$weExe FFMPEG=$ffmpeg"

  New-Item -ItemType Directory -Path $tempDir -Force | Out-Null
  $outDir = Split-Path -Parent $OutputMp4
  if ($outDir) { New-Item -ItemType Directory -Path $outDir -Force | Out-Null }
  if ($ThumbDest) {
    $thumbDir = Split-Path -Parent $ThumbDest
    if ($thumbDir) { New-Item -ItemType Directory -Path $thumbDir -Force | Out-Null }
  }

  # Fast path: if this is a video-backed Time-Varying Scene (.pkg embeds native 60fps MP4s per slot),
  # extract them directly in ~3s with zero window popup and original lossless quality!
  $wantTimeSlotsEarly = -not ($RecordTimeSlots -match '^(0|false|no|off)$')
  $earlyTimePlan = if ($wantTimeSlotsEarly) { Detect-TimeSlotPlan -ProjectJsonPath $ProjectJson } else { $null }
  if ($earlyTimePlan -and $earlyTimePlan.slots.Count -ge 2 -and $ffprobe) {
    $bundleDirFast = [System.IO.Path]::ChangeExtension($OutputMp4, '.timevar')
    $titleFast = if ($Title) { $Title } elseif ($earlyTimePlan.title) { $earlyTimePlan.title } else { (Split-Path -Leaf (Split-Path -Parent $ProjectJson)) }
    Write-Status -Stage 'encoding' -Progress 30 -Message '检测到内置原版多时段高清视频，正在无损直出全天候时段包...'
    if (Try-ExtractNativePkgTimeSlots -ProjectJsonPath $ProjectJson -TimePlan $earlyTimePlan -BundleDir $bundleDirFast -FfmpegExe $ffmpeg -FfprobeExe $ffprobe -TitleVal $titleFast -ParentTempDir $tempDir) {
      if (Test-Path -LiteralPath $OutputMp4) { Remove-Item -LiteralPath $OutputMp4 -Force -ErrorAction SilentlyContinue }
      if ($ThumbDest -and (Test-Path -LiteralPath $ThumbDest)) { Remove-Item -LiteralPath $ThumbDest -Force -ErrorAction SilentlyContinue }
      Write-Diag "=== SUCCESS (NATIVE PKG TIMEVAR) === Bundle=$bundleDirFast"
      Write-Status -Stage 'done' -Progress 100 -Message ("全天候 {0} 时段原版视频已无损直出入库！" -f $earlyTimePlan.slots.Count) -OutputFile $bundleDirFast
      exit 0
    }
  }

  # Physical screen size
  $screenW = [AgySceneWin]::GetSystemMetrics(0)
  $screenH = [AgySceneWin]::GetSystemMetrics(1)
  if ($screenW -lt 800) { $screenW = 1920 }
  if ($screenH -lt 600) { $screenH = 1080 }

  $capW = [Math]::Min($Width, $screenW - 80)
  $capH = [Math]::Min($Height, $screenH - 80)
  if ($capW / 16.0 -gt $capH / 9.0) {
    $capW = [int]([Math]::Floor(($capH * 16.0 / 9.0) / 2.0) * 2)
  } else {
    $capH = [int]([Math]::Floor(($capW * 9.0 / 16.0) / 2.0) * 2)
  }
  $capW = [Math]::Max(640, $capW - ($capW % 2))
  $capH = [Math]::Max(360, $capH - ($capH % 2))
  $capX = [int]([Math]::Max(0, [Math]::Floor(($screenW - $capW) / 2)))
  $capY = [int]([Math]::Max(0, [Math]::Floor(($screenH - $capH) / 2)))
  Write-Diag "Screen=${screenW}x${screenH} TargetWindow=${capX},${capY} ${capW}x${capH}"

  $uiBefore = [AgySceneWin]::FindWindow('WPEUI', $null)
  if ($uiBefore -ne [IntPtr]::Zero -and [AgySceneWin]::IsWindowVisible($uiBefore)) {
    $hadWeUiBefore = $true
  }

  # Auto-launch Wallpaper Engine to tray if not running (no need to manually open Steam/tray)
  $weRunning = [bool](Get-Process -Name 'wallpaper64','wallpaper32' -ErrorAction SilentlyContinue)
  if (-not $weRunning) {
    Write-Status -Stage 'init' -Progress 10 -Message '检测到 Wallpaper Engine 未运行，正在自动拉起到托盘（无需手动开 Steam）...'
    Write-Diag "Auto-launching Wallpaper Engine: $weExe"
    try {
      Start-Process -FilePath $weExe -WindowStyle Minimized | Out-Null
    } catch {
      throw ("自动启动 Wallpaper Engine 失败：" + $_.Exception.Message)
    }
    for ($waitWe = 0; $waitWe -lt 20; $waitWe++) {
      Start-Sleep -Milliseconds 300
      if (Get-Process -Name 'wallpaper64','wallpaper32' -ErrorAction SilentlyContinue) { break }
    }
    # Give WE tray IPC a moment to finish initializing and dismiss any auto-opened browser UI
    Start-Sleep -Milliseconds 2500
    if (-not $hadWeUiBefore) {
      $uiBoot = [AgySceneWin]::FindWindow('WPEUI', $null)
      if ($uiBoot -ne [IntPtr]::Zero) {
        [AgySceneWin]::PostMessage($uiBoot, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null
      }
    }
  }

  # Close any stale preview window first
  Start-WeControl -WeExe $weExe -ArgList @('-control', 'closeWallpaper', '-playInWindow', $winName)
  Start-Sleep -Milliseconds 350

  Write-Status -Stage 'opening' -Progress 14 -Message '正在打开独立场景预览窗（不会改动你的桌面壁纸，录完自动关闭）...'

  $openArgs = @(
    '-control', 'openWallpaper',
    '-file', $ProjectJson,
    '-playInWindow', $winName,
    '-width', [string]$capW,
    '-height', [string]$capH,
    '-x', [string]$capX,
    '-y', [string]$capY,
    '-borderless'
  )
  Start-WeControl -WeExe $weExe -ArgList $openArgs

  $hwnd = [IntPtr]::Zero
  for ($i = 0; $i -lt 60; $i++) {
    Start-Sleep -Milliseconds 200
    $hwnd = [AgySceneWin]::FindWindow('WPEOverlappedWallpaper', $winName)
    if ($hwnd -ne [IntPtr]::Zero) { break }
    # If WE just cold-started, retry the openWallpaper control command once after ~4s
    if ($i -eq 20 -and (-not $weRunning)) {
      Write-Diag 'Retrying openWallpaper control command after WE cold-start'
      Start-WeControl -WeExe $weExe -ArgList $openArgs
    }
  }
  if ($hwnd -eq [IntPtr]::Zero) {
    throw '未能打开 Wallpaper Engine 独立预览窗，请确认 Wallpaper Engine 可正常启动后再重试。'
  }
  $windowOpened = $true

  # Keep native WE window style intact so DirectX swapchain never goes black; place topmost & focus
  [AgySceneWin]::SetWindowPos($hwnd, [IntPtr](-1), $capX, $capY, $capW, $capH, 0x0040) | Out-Null
  [AgySceneWin]::SetForegroundWindow($hwnd) | Out-Null
  Start-WeControl -WeExe $weExe -ArgList @('-control', 'play')

  # Apply inherited WE properties + auto-hide prompt boxes & optional HUD clocks/dates/FPS
  $hideHud = -not ($CleanHud -match '^(0|false|no|off)$')
  $autoProps = Build-SceneAutoProperties -ProjectJsonPath $ProjectJson -WeExePath $weExe -HideHudWidgets $hideHud
  if ($autoProps.Count -gt 0) {
    $propsJson = $autoProps | ConvertTo-Json -Compress
    Write-Diag ("APPLY_PROPS(cleanHud=$hideHud, count=$($autoProps.Count)): " + ($autoProps.Keys -join ','))
    Start-Sleep -Milliseconds 600
    Start-WeControl -WeExe $weExe -ArgList @('-control', 'applyProperties', '-location', $winName, '-properties', "RAW~($propsJson)~END")
    Start-Sleep -Milliseconds 700
  }

  if (-not $hadWeUiBefore) {
    Start-Sleep -Milliseconds 300
    $uiNow = [AgySceneWin]::FindWindow('WPEUI', $null)
    if ($uiNow -ne [IntPtr]::Zero) {
      [AgySceneWin]::PostMessage($uiNow, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null
    }
  }

  # Read exact interior client area on screen (excludes any window border/titlebar)
  Start-Sleep -Milliseconds 500
  $cr = New-Object AgySceneWin+RECT
  [AgySceneWin]::GetClientRect($hwnd, [ref]$cr) | Out-Null
  $pt = New-Object AgySceneWin+POINT
  $pt.X = 0; $pt.Y = 0
  [AgySceneWin]::ClientToScreen($hwnd, [ref]$pt) | Out-Null
  $recW = ($cr.Right - $cr.Left) - (($cr.Right - $cr.Left) % 2)
  $recH = ($cr.Bottom - $cr.Top) - (($cr.Bottom - $cr.Top) % 2)
  $recX = [Math]::Max(0, $pt.X)
  $recY = [Math]::Max(0, $pt.Y)
  if ($recW -lt 320 -or $recH -lt 180) {
    $recW = $capW; $recH = $capH; $recX = $capX; $recY = $capY
  }
  # Clamp inside physical screen bounds so gdigrab/ddagrab never exceed screen size
  if ($recX + $recW -gt $screenW) { $recW = ($screenW - $recX) - (($screenW - $recX) % 2) }
  if ($recY + $recH -gt $screenH) { $recH = ($screenH - $recY) - (($screenH - $recY) % 2) }
  Write-Diag "ClientRect=${recX},${recY} ${recW}x${recH}"

  # Smart warmup: wait up to 14s until heavy scenes finish loading off the black screen
  Write-Status -Stage 'warmup' -Progress 22 -Message '等待场景材质加载完成（大体积场景需 3~8 秒）...'
  $brightReady = $false
  for ($w = 0; $w -lt 28; $w++) {
    $lum = [AgySceneWin]::SampleRegionBrightness($recX, $recY, $recW, $recH)
    if ($w -eq 0 -or $w % 4 -eq 0 -or $lum -ge 6.0) {
      Write-Diag ("Warmup step={0} lum={1:0.0}" -f $w, $lum)
    }
    if ($lum -ge 6.0) {
      $brightReady = $true
      break
    }
    if ($lum -lt 0 -and $w -ge 6) {
      # Screen sampling unavailable, fall back to fixed 3.5s warmup
      break
    }
    Start-Sleep -Milliseconds 500
  }
  if ($brightReady) {
    Write-Status -Stage 'warmup' -Progress 28 -Message '画面已就绪，稳定动画 1.5 秒后开始录制...'
    Start-Sleep -Milliseconds 1500
  } else {
    Start-Sleep -Milliseconds 1500
  }

  $fadeSec = 1.5
  $rawSec = [double]$DurationSec + $fadeSec
  $wantTimeSlots = -not ($RecordTimeSlots -match '^(0|false|no|off)$')
  $timePlan = if ($wantTimeSlots) { Detect-TimeSlotPlan -ProjectJsonPath $ProjectJson } else { $null }

  if ($timePlan -and $timePlan.slots.Count -ge 2) {
    # Multi-slot Time-Varying recording mode (e.g. 清晨 / 白天 / 黄昏 / 夜晚)
    $slotCount = $timePlan.slots.Count
    Write-Diag ("TIMEVAR_MODE slots=$slotCount combo=$($timePlan.comboKey) tvKey=$($timePlan.timeVaryingKey)")
    $rawFiles = @()

    for ($si = 0; $si -lt $slotCount; $si++) {
      $slot = $timePlan.slots[$si]
      $slotProps = [ordered]@{}
      if ($timePlan.timeVaryingKey) { $slotProps[$timePlan.timeVaryingKey] = $false }
      $slotProps[$timePlan.comboKey] = $slot.comboValue
      $slotJson = $slotProps | ConvertTo-Json -Compress
      $pctRec = [int](28 + ($si / [double]$slotCount) * 44)
      Write-Status -Stage 'recording' -Progress $pctRec -Message ("正在切换并录制「{0}」时段（{1}/{2}，请勿遮挡预览窗）..." -f $slot.label, ($si + 1), $slotCount)
      Write-Diag ("SWITCH_SLOT [$($slot.key)/$($slot.label)]: $slotJson")
      Start-WeControl -WeExe $weExe -ArgList @('-control', 'applyProperties', '-location', $winName, '-properties', "RAW~($slotJson)~END")
      Start-Sleep -Milliseconds 2500

      $slotRaw = Join-Path $tempDir ("raw_" + $slot.key + ".mp4")
      $capRes = Capture-RawClip -FfmpegExe $ffmpeg -RecX $recX -RecY $recY -RecW $recW -RecH $recH -FpsVal $Fps -RawSecVal $rawSec -OutRawPath $slotRaw
      if (-not $capRes.Ok) {
        $brief = $capRes.Error
        if ($brief.Length -gt 220) { $brief = $brief.Substring(0, 220) + '...' }
        throw ("录制「{0}」时段失败：{1}" -f $slot.label, $brief)
      }
      $rawFiles += [ordered]@{ slot = $slot; rawPath = $slotRaw }
    }

    # Immediately close preview window so the screen is free while encoding all slots
    Start-WeControl -WeExe $weExe -ArgList @('-control', 'closeWallpaper', '-playInWindow', $winName)
    $windowOpened = $false

    $bundleDir = [System.IO.Path]::ChangeExtension($OutputMp4, '.timevar')
    $tmpBundleDir = Join-Path $tempDir 'bundle'
    New-Item -ItemType Directory -Path $tmpBundleDir -Force | Out-Null

    $manifestSlots = @()
    for ($si = 0; $si -lt $rawFiles.Count; $si++) {
      $entry = $rawFiles[$si]
      $slot = $entry.slot
      $pctEnc = [int](74 + ($si / [double]$rawFiles.Count) * 24)
      Write-Status -Stage 'encoding' -Progress $pctEnc -Message ("预览窗已关闭，正在合成「{0}」无缝循环 MP4（{1}/{2}）..." -f $slot.label, ($si + 1), $rawFiles.Count)

      $mp4Name = "$($slot.key).mp4"
      $jpgName = "$($slot.key).jpg"
      $ok = Encode-SeamlessLoop -FfmpegExe $ffmpeg -FfprobeExe $ffprobe -InRawPath $entry.rawPath -OutMp4Path (Join-Path $tmpBundleDir $mp4Name) -OutThumbPath (Join-Path $tmpBundleDir $jpgName) -FallbackThumbSource $ThumbSource -FadeSecVal $fadeSec -DefaultRawSec $rawSec
      if (-not $ok) {
        throw ("合成「{0}」时段循环 MP4 失败，请重试。" -f $slot.label)
      }
      $manifestSlots += [ordered]@{
        key = $slot.key
        label = $slot.label
        startHour = [int]$slot.startHour
        file = $mp4Name
        thumb = $jpgName
      }
    }

    $workshopId = Split-Path -Leaf (Split-Path -Parent $ProjectJson)
    $bundleTitle = if ($Title) { $Title } elseif ($timePlan.title) { $timePlan.title } else { $workshopId }
    $manifest = [ordered]@{
      version = 1
      workshopId = $workshopId
      title = $bundleTitle
      duration = $DurationSec
      cleanHud = $hideHud
      slots = $manifestSlots
      createdAt = (Get-Date).ToString('o')
    }
    $manifestJson = $manifest | ConvertTo-Json -Depth 5
    [System.IO.File]::WriteAllText((Join-Path $tmpBundleDir 'manifest.json'), $manifestJson, (New-Object System.Text.UTF8Encoding($false)))

    if (Test-Path -LiteralPath $bundleDir) {
      Remove-Item -LiteralPath $bundleDir -Recurse -Force -ErrorAction SilentlyContinue
    }
    Move-Item -LiteralPath $tmpBundleDir -Destination $bundleDir -Force

    # Remove superseded single-file MP4 & thumb if present to avoid duplicate cards
    if (Test-Path -LiteralPath $OutputMp4) { Remove-Item -LiteralPath $OutputMp4 -Force -ErrorAction SilentlyContinue }
    if ($ThumbDest -and (Test-Path -LiteralPath $ThumbDest)) { Remove-Item -LiteralPath $ThumbDest -Force -ErrorAction SilentlyContinue }

    Write-Diag "=== SUCCESS (TIMEVAR) === Bundle=$bundleDir Slots=$($manifestSlots.Count)"
    Write-Status -Stage 'done' -Progress 100 -Message ("全天候 {0} 时段录制完成，已自动入库！" -f $manifestSlots.Count) -OutputFile $bundleDir
    exit 0
  }

  # Standard single-clip Scene recording mode
  Write-Status -Stage 'recording' -Progress 35 -Message ("正在录制场景动画（约 {0} 秒，请勿遮挡预览窗）..." -f [int][Math]::Ceiling($rawSec))
  $capRes = Capture-RawClip -FfmpegExe $ffmpeg -RecX $recX -RecY $recY -RecW $recW -RecH $recH -FpsVal $Fps -RawSecVal $rawSec -OutRawPath $rawMp4

  # Immediately close preview window so the screen is free while encoding
  Start-WeControl -WeExe $weExe -ArgList @('-control', 'closeWallpaper', '-playInWindow', $winName)
  $windowOpened = $false

  if (-not $capRes.Ok) {
    $brief = $capRes.Error
    if ($brief.Length -gt 220) { $brief = $brief.Substring(0, 220) + '...' }
    throw "录屏抓帧失败（详情已记入 record-scene.log）：$brief"
  }

  Write-Status -Stage 'encoding' -Progress 76 -Message '预览窗已关闭，正在合成无缝循环 MP4...'
  $encOk = Encode-SeamlessLoop -FfmpegExe $ffmpeg -FfprobeExe $ffprobe -InRawPath $rawMp4 -OutMp4Path $tmpOutMp4 -OutThumbPath $ThumbDest -FallbackThumbSource $ThumbSource -FadeSecVal $fadeSec -DefaultRawSec $rawSec
  if (-not $encOk) {
    throw '合成循环 MP4 失败，请重试。'
  }

  Move-Item -LiteralPath $tmpOutMp4 -Destination $OutputMp4 -Force
  $staleBundle = [System.IO.Path]::ChangeExtension($OutputMp4, '.timevar')
  if ($staleBundle -and (Test-Path -LiteralPath $staleBundle)) {
    Remove-Item -LiteralPath $staleBundle -Recurse -Force -ErrorAction SilentlyContinue
  }
  Write-Diag "=== SUCCESS === Output=$OutputMp4"
  Write-Status -Stage 'done' -Progress 100 -Message '录制完成，已自动入库并应用！' -OutputFile $OutputMp4
  exit 0
} catch {
  $msg = $_.Exception.Message
  Write-Diag "=== ERROR === $msg"
  Write-Status -Stage 'error' -Progress 0 -Message '录制失败' -ErrorText $msg
  [Console]::Error.WriteLine($msg)
  exit 1
} finally {
  if ($windowOpened -and $weExe) {
    try {
      Start-WeControl -WeExe $weExe -ArgList @('-control', 'closeWallpaper', '-playInWindow', $winName)
    } catch {}
  }
  if (Test-Path -LiteralPath $tempDir) {
    Remove-Item -LiteralPath $tempDir -Recurse -Force -ErrorAction SilentlyContinue
  }
}
