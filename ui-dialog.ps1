function Show-AgyDialog {
  param(
    [Parameter(Mandatory = $true)][string]$Title,
    [Parameter(Mandatory = $true)][string]$Message,
    [string]$Badge = 'Antigravity Wallpaper',
    [string]$Hint = '',
    [string]$PrimaryText = '知道了',
    [string]$SecondaryText = ''
  )

  try {
    Add-Type -AssemblyName PresentationFramework -ErrorAction Stop
    Add-Type -AssemblyName PresentationCore -ErrorAction Stop
    Add-Type -AssemblyName WindowsBase -ErrorAction Stop
  } catch {
    return 'close'
  }

  $esc = {
    param([string]$s)
    if ($null -eq $s) { return '' }
    return [System.Security.SecurityElement]::Escape($s)
  }

  $xTitle = & $esc $Title
  $xBadge = & $esc $Badge
  $xMsg   = & $esc $Message
  $xHint  = & $esc $Hint
  $xPrim  = & $esc $PrimaryText
  $xSec   = & $esc $SecondaryText

  $hintVis = if ([string]::IsNullOrWhiteSpace($Hint)) { 'Collapsed' } else { 'Visible' }
  $secVis  = if ([string]::IsNullOrWhiteSpace($SecondaryText)) { 'Collapsed' } else { 'Visible' }

  $xaml = @"
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        WindowStartupLocation="CenterScreen"
        WindowStyle="None"
        AllowsTransparency="True"
        Background="Transparent"
        SizeToContent="Height"
        Width="428"
        Topmost="True"
        ShowInTaskbar="True"
        ResizeMode="NoResize"
        Title="$xBadge"
        UseLayoutRounding="True"
        SnapsToDevicePixels="True"
        TextOptions.TextFormattingMode="Display"
        TextOptions.TextRenderingMode="ClearType"
        Opacity="0">
  <Window.Resources>
    <Style x:Key="PrimaryBtn" TargetType="Button">
      <Setter Property="Height" Value="34"/>
      <Setter Property="Padding" Value="16,0"/>
      <Setter Property="Foreground" Value="#FFFFFFFF"/>
      <Setter Property="FontFamily" Value="Microsoft YaHei UI, Segoe UI"/>
      <Setter Property="FontSize" Value="12.5"/>
      <Setter Property="FontWeight" Value="Medium"/>
      <Setter Property="Cursor" Value="Hand"/>
      <Setter Property="BorderThickness" Value="0"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="Button">
            <Border x:Name="Bd" CornerRadius="8" Padding="{TemplateBinding Padding}" Background="#FF111827">
              <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/>
            </Border>
            <ControlTemplate.Triggers>
              <Trigger Property="IsMouseOver" Value="True">
                <Setter TargetName="Bd" Property="Background" Value="#FF1F2937"/>
              </Trigger>
              <Trigger Property="IsPressed" Value="True">
                <Setter TargetName="Bd" Property="Background" Value="#FF030712"/>
              </Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>

    <Style x:Key="SecondaryBtn" TargetType="Button">
      <Setter Property="Height" Value="34"/>
      <Setter Property="Padding" Value="14,0"/>
      <Setter Property="Foreground" Value="#FF374151"/>
      <Setter Property="FontFamily" Value="Microsoft YaHei UI, Segoe UI"/>
      <Setter Property="FontSize" Value="12.5"/>
      <Setter Property="FontWeight" Value="Normal"/>
      <Setter Property="Cursor" Value="Hand"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="Button">
            <Border x:Name="Bd" CornerRadius="8" Padding="{TemplateBinding Padding}"
                    Background="#FFFFFFFF" BorderBrush="#FFD1D5DB" BorderThickness="1">
              <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/>
            </Border>
            <ControlTemplate.Triggers>
              <Trigger Property="IsMouseOver" Value="True">
                <Setter TargetName="Bd" Property="Background" Value="#FFF9FAFB"/>
                <Setter TargetName="Bd" Property="BorderBrush" Value="#FF9CA3AF"/>
              </Trigger>
              <Trigger Property="IsPressed" Value="True">
                <Setter TargetName="Bd" Property="Background" Value="#FFF3F4F6"/>
              </Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>

    <Style x:Key="CloseBtn" TargetType="Button">
      <Setter Property="Width" Value="26"/>
      <Setter Property="Height" Value="26"/>
      <Setter Property="Foreground" Value="#FF9CA3AF"/>
      <Setter Property="FontFamily" Value="Segoe UI"/>
      <Setter Property="FontSize" Value="13"/>
      <Setter Property="Cursor" Value="Hand"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="Button">
            <Border x:Name="Bd" CornerRadius="6" Background="Transparent">
              <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/>
            </Border>
            <ControlTemplate.Triggers>
              <Trigger Property="IsMouseOver" Value="True">
                <Setter TargetName="Bd" Property="Background" Value="#FFF3F4F6"/>
                <Setter Property="Foreground" Value="#FF111827"/>
              </Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>
  </Window.Resources>

  <Grid Margin="16">
    <Border x:Name="Card" CornerRadius="14" Background="#FFFFFFFF" BorderBrush="#FFE5E7EB" BorderThickness="1">
      <Border.Effect>
        <DropShadowEffect Color="#FF000000" BlurRadius="22" ShadowDepth="6" Opacity="0.10"/>
      </Border.Effect>

      <StackPanel Margin="22,18,22,20">
        <!-- Header (draggable) -->
        <Grid x:Name="DragHeader" Background="Transparent" Margin="0,0,0,10">
          <Grid.ColumnDefinitions>
            <ColumnDefinition Width="*"/>
            <ColumnDefinition Width="Auto"/>
          </Grid.ColumnDefinitions>

          <StackPanel Grid.Column="0" VerticalAlignment="Center">
            <TextBlock Text="$xBadge"
                       FontFamily="Segoe UI, Microsoft YaHei UI"
                       FontSize="11"
                       Foreground="#FF6B7280"/>
            <TextBlock Text="$xTitle"
                       FontFamily="Microsoft YaHei UI, Segoe UI"
                       FontSize="15"
                       FontWeight="SemiBold"
                       Foreground="#FF111827"
                       TextWrapping="Wrap"
                       Margin="0,2,0,0"/>
          </StackPanel>

          <Button x:Name="BtnClose" Grid.Column="1" Content="✕" Style="{StaticResource CloseBtn}" VerticalAlignment="Top"/>
        </Grid>

        <!-- Message body -->
        <TextBlock Text="$xMsg"
                   FontFamily="Microsoft YaHei UI, Segoe UI"
                   FontSize="13"
                   LineHeight="21"
                   Foreground="#FF374151"
                   TextWrapping="Wrap"
                   Margin="0,2,0,0"/>

        <!-- Optional subtle hint box -->
        <Border Visibility="$hintVis"
                Background="#FFF9FAFB"
                BorderBrush="#FFE5E7EB"
                BorderThickness="1"
                CornerRadius="8"
                Padding="11,8"
                Margin="0,12,0,0">
          <TextBlock Text="$xHint"
                     FontFamily="Microsoft YaHei UI, Segoe UI"
                     FontSize="11.5"
                     LineHeight="18"
                     Foreground="#FF6B7280"
                     TextWrapping="Wrap"/>
        </Border>

        <!-- Action buttons -->
        <StackPanel Orientation="Horizontal" HorizontalAlignment="Right" Margin="0,18,0,0">
          <Button x:Name="BtnSecondary"
                  Content="$xSec"
                  Visibility="$secVis"
                  Style="{StaticResource SecondaryBtn}"
                  Margin="0,0,8,0"/>
          <Button x:Name="BtnPrimary"
                  Content="$xPrim"
                  Style="{StaticResource PrimaryBtn}"/>
        </StackPanel>
      </StackPanel>
    </Border>
  </Grid>
</Window>
"@

  $reader = New-Object System.Xml.XmlNodeReader ([xml]$xaml)
  $win = [Windows.Markup.XamlReader]::Load($reader)

  $script:agyDialogResult = 'close'
  $btnPrimary   = $win.FindName('BtnPrimary')
  $btnSecondary = $win.FindName('BtnSecondary')
  $btnClose     = $win.FindName('BtnClose')
  $dragHeader   = $win.FindName('DragHeader')

  $btnPrimary.Add_Click({
    $script:agyDialogResult = 'primary'
    $win.Close()
  })
  if ($btnSecondary) {
    $btnSecondary.Add_Click({
      $script:agyDialogResult = 'secondary'
      $win.Close()
    })
  }
  $btnClose.Add_Click({
    $script:agyDialogResult = 'close'
    $win.Close()
  })
  $dragHeader.Add_MouseLeftButtonDown({
    try { $win.DragMove() } catch {}
  })
  $win.Add_PreviewKeyDown({
    if ($_.Key -eq [System.Windows.Input.Key]::Escape) {
      $script:agyDialogResult = 'close'
      $win.Close()
    } elseif ($_.Key -eq [System.Windows.Input.Key]::Enter) {
      $script:agyDialogResult = 'primary'
      $win.Close()
    }
  })
  $win.Add_Loaded({
    $fade = New-Object System.Windows.Media.Animation.DoubleAnimation(0.0, 1.0, [TimeSpan]::FromMilliseconds(140))
    $win.BeginAnimation([System.Windows.UIElement]::OpacityProperty, $fade)
    try { [void]$win.Activate() } catch {}
  })

  [void]$win.ShowDialog()
  return $script:agyDialogResult
}
