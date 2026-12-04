param(
  [string]$ConfigPath = "",
  [switch]$Preview,
  [int]$MaxSeconds = 20
)

$ErrorActionPreference = 'Stop'

if (-not ([System.Management.Automation.PSTypeName]'AgyWinFocus').Type) {
  Add-Type @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
public static class AgyWinFocus {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }

  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr dpiContext);
  [DllImport("shcore.dll")] static extern int GetProcessDpiAwareness(IntPtr hprocess, out int value);
  [DllImport("user32.dll")] static extern bool SystemParametersInfo(uint uiAction, uint uiParam, ref RECT pvParam, uint fWinIni);
  [DllImport("user32.dll")] static extern int GetSystemMetrics(int nIndex);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
  [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr hWnd);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out RECT pvAttribute, int cbAttribute);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] static extern bool AllowSetForegroundWindow(int dwProcessId);

  public static bool EnablePerMonitorDpi() {
    try { return SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { return false; }
  }

  public static int GetSelfDpiAwareness() {
    int v = 0;
    try { GetProcessDpiAwareness(IntPtr.Zero, out v); } catch {}
    return v;
  }

  public static bool GetPrimaryWorkAreaPhysical(out int left, out int top, out int width, out int height) {
    left = 0; top = 0; width = 1920; height = 1080;
    try {
      RECT r = new RECT();
      if (SystemParametersInfo(0x0030, 0, ref r, 0)) {
        left = r.Left;
        top = r.Top;
        width = Math.Max(640, r.Right - r.Left);
        height = Math.Max(360, r.Bottom - r.Top);
        return true;
      }
    } catch {}
    return false;
  }

  public static bool GetVirtualScreenPhysical(out int left, out int top, out int width, out int height) {
    left = 0; top = 0; width = 1920; height = 1080;
    try {
      int vx = GetSystemMetrics(76);
      int vy = GetSystemMetrics(77);
      int vw = GetSystemMetrics(78);
      int vh = GetSystemMetrics(79);
      if (vw >= 640 && vh >= 360) {
        left = vx;
        top = vy;
        width = vw;
        height = vh;
        return true;
      }
    } catch {}
    return GetPrimaryWorkAreaPhysical(out left, out top, out width, out height);
  }

  private static IntPtr FindMainWindow(out RECT outRect, out bool isZoomed) {
    outRect = new RECT();
    isZoomed = false;
    var pids = new HashSet<uint>();
    foreach (var p in Process.GetProcessesByName("Antigravity")) {
      pids.Add((uint)p.Id);
    }
    if (pids.Count == 0) return IntPtr.Zero;

    IntPtr found = IntPtr.Zero;
    RECT foundRect = new RECT();
    bool foundZoom = false;

    EnumWindows((hWnd, lParam) => {
      if (!IsWindowVisible(hWnd)) return true;
      uint pid;
      GetWindowThreadProcessId(hWnd, out pid);
      if (!pids.Contains(pid)) return true;
      RECT r;
      int hr = DwmGetWindowAttribute(hWnd, 9, out r, Marshal.SizeOf(typeof(RECT)));
      if (hr != 0) GetWindowRect(hWnd, out r);
      int w = r.Right - r.Left;
      int h = r.Bottom - r.Top;
      if (w < 400 || h < 300) return true;
      foundZoom = IsZoomed(hWnd);
      foundRect = r;
      found = hWnd;
      return false;
    }, IntPtr.Zero);

    outRect = foundRect;
    isZoomed = foundZoom;
    return found;
  }

  public static bool TryGetAntigravityPhysicalRect(out int left, out int top, out int width, out int height, out bool isZoomed) {
    left = 0; top = 0; width = 0; height = 0; isZoomed = false;
    try {
      RECT r;
      bool z;
      IntPtr hWnd = FindMainWindow(out r, out z);
      if (hWnd == IntPtr.Zero) return false;
      left = r.Left;
      top = r.Top;
      width = r.Right - r.Left;
      height = r.Bottom - r.Top;
      isZoomed = z;
      return width >= 400 && height >= 300;
    } catch {
      return false;
    }
  }

  public static bool SetSplashPhysicalRect(IntPtr hWnd, int left, int top, int width, int height) {
    if (hWnd == IntPtr.Zero) return false;
    return SetWindowPos(hWnd, new IntPtr(-1), left, top, width, height, 0x0010);
  }

  public static bool GetWindowPhysicalRect(IntPtr hWnd, out int left, out int top, out int width, out int height) {
    left = 0; top = 0; width = 0; height = 0;
    if (hWnd == IntPtr.Zero) return false;
    RECT r;
    if (!GetWindowRect(hWnd, out r)) return false;
    left = r.Left; top = r.Top; width = r.Right - r.Left; height = r.Bottom - r.Top;
    return true;
  }

  public static void ActivateAntigravity() {
    try {
      AllowSetForegroundWindow(-1);
      RECT r;
      bool z;
      IntPtr hWnd = FindMainWindow(out r, out z);
      if (hWnd != IntPtr.Zero) {
        if (IsIconic(hWnd)) ShowWindowAsync(hWnd, 9);
        SetForegroundWindow(hWnd);
      }
    } catch {}
  }
}
'@
}

$pmv2Ok = [AgyWinFocus]::EnablePerMonitorDpi()
$selfAw = [AgyWinFocus]::GetSelfDpiAwareness()

Add-Type -AssemblyName PresentationFramework
Add-Type -AssemblyName PresentationCore
Add-Type -AssemblyName WindowsBase
Add-Type -AssemblyName System.Net.Http

$root = $PSScriptRoot
if ([string]::IsNullOrWhiteSpace($ConfigPath)) {
  $ConfigPath = Join-Path $root 'config.json'
}
$splashLogPath = Join-Path $root 'splash.log'

$serverPort = 17823
$splashMuted = $true
$splashVolume = 0.6
$configuredSplashFile = ''
$configuredPhysicalBounds = $null
$configuredWindowBounds = $null

if (Test-Path $ConfigPath) {
  try {
    $cfg = Get-Content -Path $ConfigPath -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($cfg.serverPort) { $serverPort = [int]$cfg.serverPort }
    if ($null -ne $cfg.splashMuted) { $splashMuted = [bool]$cfg.splashMuted }
    if ($null -ne $cfg.splashVolume) {
      $splashVolume = [Math]::Min(1.0, [Math]::Max(0.0, [double]$cfg.splashVolume))
    }
    if ($cfg.splashFile) { $configuredSplashFile = [string]$cfg.splashFile }
    if ($cfg.physicalBounds) { $configuredPhysicalBounds = $cfg.physicalBounds }
    if ($cfg.windowBounds) { $configuredWindowBounds = $cfg.windowBounds }
  } catch {
  }
}

$splashDir = Join-Path $root 'splash'
$videoPath = $null
if (Test-Path $splashDir) {
  $exts = @('.mp4', '.wmv', '.mov')
  $candidates = Get-ChildItem -Path $splashDir -File -ErrorAction SilentlyContinue |
    Where-Object { $exts -contains $_.Extension.ToLowerInvariant() } |
    Sort-Object Name
  if ($configuredSplashFile) {
    $match = $candidates | Where-Object { $_.Name -eq $configuredSplashFile } | Select-Object -First 1
    if ($match) { $videoPath = $match.FullName }
  }
  if (-not $videoPath -and $candidates) {
    $videoPath = ($candidates | Select-Object -First 1).FullName
  }
}

$hasVideo = [bool]$videoPath
$subtitleText = if ($Preview) { '开机动画预览 · 点击任意处关闭' } else { '正在准备浅色空间...' }

# Resolve initial raw physical pixels:
# 1) Live Antigravity visible window DWM bounds (exact 1:1 across any monitor)
# 2) Saved config.physicalBounds (validated inside virtual desktop bounds)
# 3) Fallback 88% centered 16:9 inside primary work area
$waL = 0; $waT = 0; $waW = 1920; $waH = 1080
[void][AgyWinFocus]::GetPrimaryWorkAreaPhysical([ref]$waL, [ref]$waT, [ref]$waW, [ref]$waH)
$vsL = $waL; $vsT = $waT; $vsW = $waW; $vsH = $waH
[void][AgyWinFocus]::GetVirtualScreenPhysical([ref]$vsL, [ref]$vsT, [ref]$vsW, [ref]$vsH)
$vsR = $vsL + $vsW
$vsB = $vsT + $vsH

$script:pxL = 0; $script:pxT = 0; $script:pxW = 0; $script:pxH = 0; $script:pxZoomed = $false
$useExact = $false

$liveL = 0; $liveT = 0; $liveW = 0; $liveH = 0; $liveZ = $false
if ([AgyWinFocus]::TryGetAntigravityPhysicalRect([ref]$liveL, [ref]$liveT, [ref]$liveW, [ref]$liveH, [ref]$liveZ)) {
  $script:pxW = [Math]::Min($liveW, $vsW)
  $script:pxH = [Math]::Min($liveH, $vsH)
  $script:pxL = [Math]::Max($vsL, [Math]::Min($liveL, $vsR - $script:pxW))
  $script:pxT = [Math]::Max($vsT, [Math]::Min($liveT, $vsB - $script:pxH))
  $script:pxZoomed = $liveZ
  $useExact = $true
} elseif ($configuredPhysicalBounds -and $null -ne $configuredPhysicalBounds.width -and $null -ne $configuredPhysicalBounds.height) {
  $pw = [int]$configuredPhysicalBounds.width
  $ph = [int]$configuredPhysicalBounds.height
  $pl = [int]$configuredPhysicalBounds.left
  $pt = [int]$configuredPhysicalBounds.top
  if ($pw -ge 400 -and $ph -ge 300 -and $pl -ge ($vsL - 100) -and $pt -ge ($vsT - 100) -and $pl -lt $vsR -and $pt -lt $vsB) {
    $script:pxW = [Math]::Min($pw, $vsW)
    $script:pxH = [Math]::Min($ph, $vsH)
    $script:pxL = [Math]::Max($vsL, [Math]::Min($pl, $vsR - $script:pxW))
    $script:pxT = [Math]::Max($vsT, [Math]::Min($pt, $vsB - $script:pxH))
    $useExact = $true
  }
}

if (-not $useExact) {
  $availW = [Math]::Max(800, [Math]::Round($waW * 0.88))
  $availH = [Math]::Max(450, [Math]::Round($waH * 0.88))
  if (($availW * 9.0 / 16.0) -le $availH) {
    $script:pxW = $availW
    $script:pxH = [Math]::Round($script:pxW * 9.0 / 16.0)
  } else {
    $script:pxH = $availH
    $script:pxW = [Math]::Round($script:pxH * 16.0 / 9.0)
  }
  $script:pxL = [Math]::Round($waL + ($waW - $script:pxW) / 2.0)
  $script:pxT = [Math]::Round($waT + ($waH - $script:pxH) / 2.0)
}

$initCorner = if ($script:pxZoomed) { 0 } else { 8 }
$initBg = if ($hasVideo) { '#FF000000' } else { '#FFFFFFFF' }

$xaml = @"
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        WindowStartupLocation="Manual"
        WindowStyle="None"
        AllowsTransparency="True"
        Background="Transparent"
        Topmost="True"
        ShowInTaskbar="False"
        Focusable="True"
        ResizeMode="NoResize">
  <Border x:Name="CardBorder" CornerRadius="$initCorner" BorderThickness="0" Background="$initBg">
    <Grid>
      <!-- Built-in minimalist light Gemini sparkle fallback -->
      <Grid x:Name="DefaultLayer">
        <Grid.Background>
          <LinearGradientBrush StartPoint="0,0" EndPoint="1,1">
            <GradientStop Color="#FFFFFFFF" Offset="0"/>
            <GradientStop Color="#FFF5F7FF" Offset="0.6"/>
            <GradientStop Color="#FFEEF2FF" Offset="1"/>
          </LinearGradientBrush>
        </Grid.Background>

        <Ellipse Width="260" Height="260" HorizontalAlignment="Center" VerticalAlignment="Center" Opacity="0.28">
          <Ellipse.Fill>
            <RadialGradientBrush>
              <GradientStop Color="#FFA5B4FC" Offset="0"/>
              <GradientStop Color="#00FFFFFF" Offset="1"/>
            </RadialGradientBrush>
          </Ellipse.Fill>
        </Ellipse>

        <StackPanel HorizontalAlignment="Center" VerticalAlignment="Center">
          <Grid Width="92" Height="92" HorizontalAlignment="Center" Margin="0,0,0,14">
            <Path x:Name="MainStar"
                  Data="M46,6 C49,28 64,43 86,46 C64,49 49,64 46,86 C43,64 28,49 6,46 C28,43 43,28 46,6 Z"
                  RenderTransformOrigin="0.5,0.5">
              <Path.RenderTransform>
                <ScaleTransform ScaleX="1" ScaleY="1"/>
              </Path.RenderTransform>
              <Path.Fill>
                <LinearGradientBrush StartPoint="0,0" EndPoint="1,1">
                  <GradientStop Color="#FF6366F1" Offset="0"/>
                  <GradientStop Color="#FFA855F7" Offset="1"/>
                </LinearGradientBrush>
              </Path.Fill>
            </Path>
            <Path Data="M76,12 C77,17 80,20 85,21 C80,22 77,25 76,30 C75,25 72,22 67,21 C72,20 75,17 76,12 Z"
                  Fill="#FF818CF8" Opacity="0.85"/>
            <Path Data="M16,66 C16.8,70 19,72.2 23,73 C19,73.8 16.8,76 16,80 C15.2,76 13,73.8 9,73 C13,72.2 15.2,70 16,66 Z"
                  Fill="#FFC084FC" Opacity="0.8"/>
          </Grid>

          <TextBlock Text="Antigravity"
                     FontFamily="Segoe UI"
                     FontSize="22"
                     FontWeight="SemiBold"
                     Foreground="#FF1E293B"
                     HorizontalAlignment="Center"/>
          <TextBlock x:Name="SubtitleText"
                     Text="$subtitleText"
                     FontFamily="Microsoft YaHei UI"
                     FontSize="12.5"
                     Foreground="#FF64748B"
                     Margin="0,6,0,0"
                     HorizontalAlignment="Center"/>
        </StackPanel>
      </Grid>
    </Grid>
  </Border>
</Window>
"@

$reader = New-Object System.Xml.XmlNodeReader ([xml]$xaml)
$window = [Windows.Markup.XamlReader]::Load($reader)

$cardBorder = $window.FindName('CardBorder')
$defaultLayer = $window.FindName('DefaultLayer')
$mainStar = $window.FindName('MainStar')

if ($mainStar) {
  $sb = New-Object System.Windows.Media.Animation.Storyboard
  $sb.RepeatBehavior = [System.Windows.Media.Animation.RepeatBehavior]::Forever
  $sb.AutoReverse = $true

  $scaleAnimX = New-Object System.Windows.Media.Animation.DoubleAnimation(0.94, 1.06, [TimeSpan]::FromSeconds(1.1))
  $scaleAnimY = New-Object System.Windows.Media.Animation.DoubleAnimation(0.94, 1.06, [TimeSpan]::FromSeconds(1.1))
  $ease = New-Object System.Windows.Media.Animation.SineEase
  $ease.EasingMode = [System.Windows.Media.Animation.EasingMode]::EaseInOut
  $scaleAnimX.EasingFunction = $ease
  $scaleAnimY.EasingFunction = $ease

  [System.Windows.Media.Animation.Storyboard]::SetTarget($scaleAnimX, $mainStar)
  [System.Windows.Media.Animation.Storyboard]::SetTargetProperty($scaleAnimX, (New-Object System.Windows.PropertyPath '(UIElement.RenderTransform).(ScaleTransform.ScaleX)'))
  [System.Windows.Media.Animation.Storyboard]::SetTarget($scaleAnimY, $mainStar)
  [System.Windows.Media.Animation.Storyboard]::SetTargetProperty($scaleAnimY, (New-Object System.Windows.PropertyPath '(UIElement.RenderTransform).(ScaleTransform.ScaleY)'))

  $sb.Children.Add($scaleAnimX)
  $sb.Children.Add($scaleAnimY)
  $window.Add_Loaded({ $sb.Begin() })
}

$script:splashHwnd = [IntPtr]::Zero
$script:videoEnded = $false
$script:videoEndedAt = $null
$script:appReady = $false
$script:closingStarted = $false
$script:skipRequested = $false
$script:startedAt = [DateTime]::UtcNow
$script:readyTask = $null
$script:player = $null
$script:videoDrawing = $null
$script:videoBrush = $null
$script:isVideoActive = $false

$updateBrushStretch = {
  param([double]$w, [double]$h)
  if ($null -eq $script:videoBrush) { return }
  $aspect = $w / [Math]::Max(1.0, $h)
  if ($aspect -lt 1.15) {
    $script:videoBrush.Stretch = [System.Windows.Media.Stretch]::Uniform
  } else {
    $script:videoBrush.Stretch = [System.Windows.Media.Stretch]::UniformToFill
  }
}

$writeDiag = {
  param([string]$tag)
  try {
    $al = 0; $at = 0; $aw = 0; $ah = 0
    [void][AgyWinFocus]::GetWindowPhysicalRect($script:splashHwnd, [ref]$al, [ref]$at, [ref]$aw, [ref]$ah)
    $src = [System.Windows.PresentationSource]::FromVisual($window)
    $m11 = if ($src) { $src.CompositionTarget.TransformToDevice.M11 } else { 1.0 }
    $bwPx = [Math]::Round($cardBorder.ActualWidth * $m11)
    $bhPx = [Math]::Round($cardBorder.ActualHeight * $m11)
    $nat = if ($script:player) { "$($script:player.NaturalVideoWidth)x$($script:player.NaturalVideoHeight)" } else { "none" }
    $line = "$tag PMV2=$pmv2Ok SelfAW=$selfAw M11=$m11 WorkAreaPx=$waL,$waT,${waW}x${waH} TargetPx=$($script:pxL),$($script:pxT),$($script:pxW)x$($script:pxH) ActualWinRectPx=$al,$at,${aw}x${ah} BorderPx=${bwPx}x${bhPx} NaturalVideo=$nat"
    Set-Content -Path $splashLogPath -Value $line -Encoding UTF8
  } catch {}
}

$window.Add_SourceInitialized({
  $script:splashHwnd = (New-Object System.Windows.Interop.WindowInteropHelper($window)).Handle
  [void][AgyWinFocus]::SetSplashPhysicalRect($script:splashHwnd, $script:pxL, $script:pxT, $script:pxW, $script:pxH)
})

$window.Add_ContentRendered({
  [void][AgyWinFocus]::SetSplashPhysicalRect($script:splashHwnd, $script:pxL, $script:pxT, $script:pxW, $script:pxH)
  & $writeDiag 'RENDERED'
})

$httpClient = New-Object System.Net.Http.HttpClient
$httpClient.Timeout = [TimeSpan]::FromMilliseconds(400)
$readyUrl = "http://127.0.0.1:$serverPort/api/ready"

if ($hasVideo -and $cardBorder) {
  $script:player = New-Object System.Windows.Media.MediaPlayer
  $script:player.IsMuted = $splashMuted
  $script:player.Volume = $splashVolume

  $script:videoDrawing = New-Object System.Windows.Media.VideoDrawing
  $script:videoDrawing.Player = $script:player
  $script:videoDrawing.Rect = New-Object System.Windows.Rect(0, 0, 2560, 1440)

  $script:videoBrush = New-Object System.Windows.Media.DrawingBrush($script:videoDrawing)
  $script:videoBrush.AlignmentX = [System.Windows.Media.AlignmentX]::Center
  $script:videoBrush.AlignmentY = [System.Windows.Media.AlignmentY]::Center
  & $updateBrushStretch $script:pxW $script:pxH

  $cardBorder.Background = $script:videoBrush
  $defaultLayer.Visibility = [System.Windows.Visibility]::Collapsed
  $script:isVideoActive = $true

  $script:player.Add_MediaOpened({
    if ($script:player.NaturalVideoWidth -gt 0 -and $script:player.NaturalVideoHeight -gt 0) {
      $script:videoDrawing.Rect = New-Object System.Windows.Rect(0, 0, $script:player.NaturalVideoWidth, $script:player.NaturalVideoHeight)
    }
    & $writeDiag 'MEDIA_OPENED'
  })

  $script:player.Add_MediaEnded({
    $script:videoEnded = $true
    $script:videoEndedAt = [DateTime]::UtcNow
    try { $script:player.Pause() } catch {}
  })

  $script:player.Add_MediaFailed({
    $cardBorder.Background = [System.Windows.Media.Brushes]::White
    $defaultLayer.Visibility = [System.Windows.Visibility]::Visible
    $script:isVideoActive = $false
  })

  $window.Add_Loaded({
    try {
      $script:player.Open((New-Object System.Uri($videoPath)))
      $script:player.Play()
    } catch {}
  })
}

$releaseResources = {
  if ($null -ne $timer) {
    try { $timer.Stop() } catch {}
  }
  if ($null -ne $script:player) {
    try { $script:player.Pause() } catch {}
    try { $script:player.Stop() } catch {}
    try { $script:player.Close() } catch {}
  }
  if ($null -ne $script:videoDrawing) {
    try { $script:videoDrawing.Player = $null } catch {}
  }
  if ($null -ne $cardBorder) {
    try { $cardBorder.Background = $null } catch {}
  }
  $script:videoBrush = $null
  $script:videoDrawing = $null
  $script:player = $null
  if ($null -ne $httpClient) {
    try { $httpClient.Dispose() } catch {}
  }
}

$beginFadeOut = {
  if ($script:closingStarted) { return }
  $script:closingStarted = $true
  if (-not $Preview) {
    [AgyWinFocus]::ActivateAntigravity()
  }
  $fadeEase = New-Object System.Windows.Media.Animation.CubicEase
  $fadeEase.EasingMode = [System.Windows.Media.Animation.EasingMode]::EaseOut
  $fade = New-Object System.Windows.Media.Animation.DoubleAnimation(1.0, 0.0, [TimeSpan]::FromMilliseconds(350))
  $fade.EasingFunction = $fadeEase
  $fade.Add_Completed({
    & $releaseResources
    $window.Close()
  })
  $window.BeginAnimation([System.Windows.UIElement]::OpacityProperty, $fade)
}

$window.Add_Loaded({
  try {
    [void]$window.Activate()
    [void]$window.Focus()
  } catch {}
})

$window.Add_MouseLeftButtonDown({
  $script:skipRequested = $true
  & $beginFadeOut
})

$window.Add_PreviewKeyDown({
  if ($_.Key -eq [System.Windows.Input.Key]::Escape -or $_.Key -eq [System.Windows.Input.Key]::Space) {
    $_.Handled = $true
    $script:skipRequested = $true
    & $beginFadeOut
  }
})

$timer = New-Object System.Windows.Threading.DispatcherTimer
$timer.Interval = [TimeSpan]::FromMilliseconds(40)
$timer.Add_Tick({
  if ($script:closingStarted) {
    $timer.Stop()
    return
  }

  $elapsed = ([DateTime]::UtcNow - $script:startedAt).TotalSeconds

  if ($elapsed -ge $MaxSeconds) {
    $timer.Stop()
    & $beginFadeOut
    return
  }

  if (-not $Preview) {
    # Sync 1:1 with Antigravity's actual physical DWM window rect (multi-monitor aware)
    $al = 0; $at = 0; $aw = 0; $ah = 0; $az = $false
    if ([AgyWinFocus]::TryGetAntigravityPhysicalRect([ref]$al, [ref]$at, [ref]$aw, [ref]$ah, [ref]$az)) {
      $nw = [Math]::Min($aw, $vsW)
      $nh = [Math]::Min($ah, $vsH)
      $nl = [Math]::Max($vsL, [Math]::Min($al, $vsR - $nw))
      $nt = [Math]::Max($vsT, [Math]::Min($at, $vsB - $nh))
      $moved = ([Math]::Abs($script:pxL - $nl) -ge 2) -or ([Math]::Abs($script:pxT - $nt) -ge 2) -or ([Math]::Abs($script:pxW - $nw) -ge 2) -or ([Math]::Abs($script:pxH - $nh) -ge 2)
      if ($moved -or ($az -ne $script:pxZoomed)) {
        $script:pxL = $nl; $script:pxT = $nt; $script:pxW = $nw; $script:pxH = $nh; $script:pxZoomed = $az
        [void][AgyWinFocus]::SetSplashPhysicalRect($script:splashHwnd, $nl, $nt, $nw, $nh)
        $cardBorder.CornerRadius = New-Object System.Windows.CornerRadius($(if ($az) { 0 } else { 8 }))
        & $updateBrushStretch $nw $nh
        & $writeDiag 'SYNCED'
      }
    }

    if ($null -eq $script:readyTask) {
      $script:readyTask = $httpClient.GetStringAsync($readyUrl)
    } elseif ($script:readyTask.IsCompleted) {
      if ($script:readyTask.Status -eq [System.Threading.Tasks.TaskStatus]::RanToCompletion) {
        try {
          $json = $script:readyTask.Result | ConvertFrom-Json
          if ($json.ready -eq $true) {
            $script:appReady = $true
          }
        } catch {}
      }
      $script:readyTask = $null
    }
  }

  $nearEnd = $false
  if ($script:isVideoActive -and $null -ne $script:player -and $script:player.NaturalDuration.HasTimeSpan) {
    $remaining = ($script:player.NaturalDuration.TimeSpan - $script:player.Position).TotalSeconds
    if ($remaining -le 0.35) {
      $nearEnd = $true
    }
  }

  $animDone = if ($script:isVideoActive) {
    $script:videoEnded
  } else {
    if ($Preview) { $elapsed -ge 2.2 } else { $elapsed -ge 1.8 }
  }

  if ($Preview) {
    if ($nearEnd -or $animDone) {
      $timer.Stop()
      & $beginFadeOut
    }
  } else {
    $videoGraceTimeout = ($script:isVideoActive -and $script:videoEnded -and $null -ne $script:videoEndedAt -and (([DateTime]::UtcNow - $script:videoEndedAt).TotalSeconds -ge 2.5))
    if (($script:appReady -and ($nearEnd -or $animDone)) -or $videoGraceTimeout) {
      $timer.Stop()
      & $beginFadeOut
    }
  }
})

$window.Add_Closed({
  & $releaseResources
})

$timer.Start()
[void]$window.ShowDialog()
