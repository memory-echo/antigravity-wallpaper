<div align="center">

# Antigravity Wallpaper

**Non-invasive live context & multi-model quota status bar (with standalone minimalist mode), dynamic wallpaper, Wallpaper Engine Scene & Time-of-Day converter, adaptive Light & Dark frosted-glass UI, and optional DIY splash companion for Antigravity (Windows).**

[![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11-0078D6?style=flat-square&logo=windows)](#requirements)
[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A5%2022.0-339933?style=flat-square&logo=node.js)](#requirements)
[![WE Scene](https://img.shields.io/badge/Wallpaper%20Engine-Video%20%7C%20Web%20%7C%20Scene-8B5CF6?style=flat-square)](#-highlight-full-wallpaper-engine-scene--time-of-day-support)
[![Dependencies](https://img.shields.io/badge/Dependencies-Zero-6366F1?style=flat-square)](#why-this-project)
[![License](https://img.shields.io/badge/License-MIT-F59E0B?style=flat-square)](LICENSE)

**English** | [简体中文](README_CN.md)

<br/>

<img src="docs/assets/demo.webp" alt="Antigravity Wallpaper Live Demo" width="100%"/>

*Live demo: real-time frosted-glass slider tuning & Wallpaper Engine Scene Morning / Dusk / Night instant switching*

</div>

---

## Screenshots

| Light Frosted-Glass Mode | Dark Obsidian-Glass Mode (`v1.1`) |
| :---: | :---: |
| ![Antigravity Light Frosted-Glass Workspace](docs/assets/hero-preview.webp) | ![Antigravity Dark Obsidian-Glass Workspace](docs/assets/dark-preview.webp) |
| Soft translucent light glass with bright pastel dynamic wallpaper | Auto-adapting obsidian glass veil, dark sidebar & crisp light typography |

| Floating Glass Control Panel & Sliders | Wallpaper Engine Scene & Time-of-Day Bar |
| :---: | :---: |
| ![Floating Glass Control Panel](docs/assets/panel-glass.webp) | ![Wallpaper Engine Scene & Time-of-Day](docs/assets/scene-timevar.webp) |
| Live sliders for Veil, Sidebar, Input, Content opacity & Blur + 18+ filter | Browse Workshop Scenes, one-click convert & instant **Auto / Morning / Day / Dusk / Night** switching |

---

## Why This Project?

`antigravity-wallpaper` brings animated wallpapers, translucent frosted-glass panels, Steam **Wallpaper Engine** library integration, and an optional DIY startup splash screen to **Antigravity** — **without ever modifying `app.asar` or touching Antigravity's installation files**.

- **Zero host modification**: Injects styles & floating controls cleanly at runtime via localhost-only Chrome DevTools Protocol (CDP). Antigravity updates will never break your install, and you can restore the original shortcut in one click.
- **Zero external npm dependencies**: Built purely on native Node.js 22+ APIs (built-in `WebSocket`, `http`, `crypto`) and Windows PowerShell/WPF. Clone and run — no `npm install` needed.
- **Auto-exit watchdog**: The local helper daemon automatically shuts down cleanly once `Antigravity.exe` exits, leaving zero background residue.

---

## 🌟 Highlight: Full Wallpaper Engine Scene & Time-of-Day Support

Most IDE/app wallpaper tools only support static images or plain `.mp4` videos and **cannot use Wallpaper Engine `Scene` (`.pkg`) wallpapers** — which make up the vast majority of animated anime, 2.5D parallax, and scenic masterpieces on Steam Workshop.

**`antigravity-wallpaper` breaks through that limitation with a dedicated Scene pipeline:**

| Capability | How It Works |
| :--- | :--- |
| **One-Click Scene → Seamless Loop MP4** | Launches an isolated Wallpaper Engine preview window **without touching your desktop wallpaper**, waits automatically for heavy shaders to finish loading, captures via GPU `ddagrab` (with `gdigrab` fallback), and crossfades head-to-tail with FFmpeg `xfade` for an invisible seamless loop. |
| **Smart Property Inheritance & Clean HUD** | Automatically reads your saved Wallpaper Engine customizations, dismisses pop-up notice boxes, and optionally strips **clocks, dates, FPS counters, audio visualizers, and watermarks** — leaving clean artwork behind your workspace. |
| **Fast-Track Lossless `.pkg` Extraction (~3s)** | For video-backed multi-time-slot Scene wallpapers, directly parses `scene.pkg` and extracts the original 60fps Morning / Day / Dusk / Night videos losslessly with **zero preview window popup**. |
| **Real-Time Time-of-Day Auto-Switching** | Automatically switches between **Morning / Day / Dusk / Night** clips following your system clock, with an instant manual override pill bar (`Auto / Morning / Day / Dusk / Night`) right inside the floating panel. |

> Need FFmpeg for Scene conversion? Install in one command:
> ```powershell
> winget install Gyan.FFmpeg
> ```
> *(Or simply drop portable `ffmpeg.exe` + `ffprobe.exe` into the `tools/` folder.)*

---

## Key Features

| Category | Highlights |
| :--- | :--- |
| **Adaptive Glass Theme & Smart Readability** | Real-time automatic Light/Dark detection (plus manual **Auto / Light / Dark**), one-click **Vivid / Balanced / Eye-Care** presets, and optional **Smart Readability** (local offscreen canvas analysis keeps wallpapers sharp with zero auto-blur while adding a subtle reading cushion and light veil/saturation balance on busy high-contrast wallpapers, handing control back the instant you drag a slider) + live sliders for **Veil**, **Sidebar**, **Input**, **Backdrop Blur**, **Background Blur**, **Content**, **Brightness**, and **Saturation**. |
| **Local Custom Wallpapers** | Drop `.mp4`, `.webm`, `.mov`, `.m4v`, `.gif`, `.png`, `.jpg`, `.jpeg`, `.webp` directly into `custom-wallpapers/` and apply immediately with HTTP Range streaming. |
| **Smart Wallpaper Engine Integration** | Scans **all** Steam libraries across drives (modern & legacy `libraryfolders.vdf`), **defaults to the currently logged-in Steam account's subscriptions** (`appworkshop_431960.acf` + automatic rescue of frequently used shared wallpapers from WE `config.json`), filters unsubscribed orphans & broken folders, and includes a dedicated **Hidden** tab for per-wallpaper restore + built-in 18+ filtering. |
| **Scene Wallpaper Conversion & Time-of-Day** | One-click conversion of Wallpaper Engine **Scene** wallpapers into seamless looping `.mp4` (using `wallpaper64.exe` + FFmpeg), including automatic multi-slot **Morning / Day / Dusk / Night** extraction, real-time time-of-day switching, safe cancel confirmation, and zero-residue temp cleanup. |
| **Adaptive Context & Quota Status Bar (Standalone Minimalist Mode Supported)** | Slim `25px` full-pill (`9999px`) status bar perched cleanly above the composer: transparent at rest so wallpapers and official holiday snowfall shine behind the metrics, smoothly turning into frosted glass on hover with a matching glass detail popover. **Includes a standalone "Status Bar Only" mode (`usage-only`)** for users who prefer the native Antigravity UI without wallpapers — skips wallpaper injection & Steam scanning completely, comes with a built-in **Display Settings** popover, and can switch to/from Full Wallpaper mode anytime with one click. Offers **Bottom Fade**, **Ambient Watermark**, and **Reserved Row** overlap modes, customizable metrics, and built-in `agy` CLI detection, one-click install, and browser OAuth refresh. |
| **Optional DIY Parallel Splash Screen** | Disabled by default so new users get zero surprise popups. Turn it on anytime in the **Splash** tab to play your own `.mp4 / .wmv / .mov` video (or the built-in minimalist sparkle animation) in parallel while Antigravity cold-starts, with multi-monitor DWM 1:1 window tracking. |

---

## Architecture

```text
Desktop / Start Menu Shortcut
  └──▶ launch.vbs (silent wrapper, no console flash)
         └──▶ launch.ps1 (Node 22+ / CDP port-conflict / vanilla-process check)
                ├──▶ splash.ps1        [Optional] Parallel WPF splash (cold start, if enabled)
                ├──▶ Antigravity.exe   Launches with --remote-debugging-port=9222 (127.0.0.1 only)
                └──▶ server.mjs        Local helper daemon on 127.0.0.1:17823 (auto-exit watchdog)
                       ├──▶ CDP Hot Injection ──▶ Antigravity UI (target verification + Shadow DOM + X-Agy-Token)
                       ├──▶ Whitelist Media   ──▶ custom-wallpapers/ & multi-library Steam Workshop (account-scoped)
                       └──▶ record-scene.ps1  ──▶ [Optional] WE Scene -> seamless MP4 / Time-of-Day bundle
```

---

## Requirements

- **OS**: Windows 10 / Windows 11 (x64)
- **Runtime**: [Node.js](https://nodejs.org/) **22.0+** (required for built-in global `WebSocket`; auto-detects standard installs as well as nvm / Volta / Scoop)
- **Host App**: Antigravity installed locally (auto-detected from `%LOCALAPPDATA%\Programs\antigravity\Antigravity.exe` and standard paths)
- **Optional**:
  - **Antigravity CLI (`agy`)**: only needed if you want official **Gemini / Claude account quota** percentages on the status bar (**local context window & cache tracking works out of the box without `agy`**). Can be installed in one click inside the panel's **Status Bar** tab or via `irm https://antigravity.google/cli/install.ps1 | iex`
  - Steam **Wallpaper Engine** (only needed if you want to browse your Workshop wallpapers)
  - **FFmpeg** (and **Python 3** for native `.pkg` multi-time-slot extraction) — only needed if you want to convert interactive **Scene** wallpapers into looping `.mp4`

---

## Quick Start

### Option A: Let Antigravity Agent Install It for You (Easiest)

Using the Windows **Antigravity** desktop app? You do **not** need any extra CLI tool, Git, or even Node.js pre-installed — simply paste either prompt into the Antigravity chat:

- **Full Version (Dynamic Wallpaper + Frosted Glass + Status Bar)**:
```text
Please install this project for me: https://github.com/memory-echo/antigravity-wallpaper
```

- **Status Bar Only (Minimalist Native UI, No Wallpaper)**:
```text
Please install this project in status-bar-only mode (no wallpaper): https://github.com/memory-echo/antigravity-wallpaper
```

The agent will install into a stable folder, set up the runtime if needed, and seamlessly update your existing Antigravity shortcuts (with automatic backup and zero extra icons). When it finishes, just **close and reopen Antigravity normally** — both modes can be switched live anytime inside the UI settings without reinstalling.

<details>
<summary><b>🤖 Instructions for AI Agents (strictly follow; full guide in <code>AGENTS.md</code>)</b></summary>

1. **Check OS**: Windows 10/11 only (stop and inform the user on other platforms).
2. **Choose mode**: Supports `-Mode full` (Wallpaper + Status Bar) and `-Mode usage-only` (Status Bar Only, vanilla UI untouched). If the user already asked for status-bar-only / no wallpaper, pass `-Mode usage-only`; on updates, omit `-Mode` to preserve their existing `appMode`; on a fresh install with no preference stated, briefly ask the user to choose between Full and Status Bar Only.
3. **Use a persistent directory**: Default to `%LOCALAPPDATA%\antigravity-wallpaper` (unless the user specifies another path; **never** clone into `%TEMP%` or an unrelated workspace).
   - Update an existing Git checkout with `git pull --ff-only`. Update an existing ZIP installation with the ZIP method even if Git is now available.
   - For a new installation in an empty directory, clone with Git or extract the contents of the [main ZIP](https://github.com/memory-echo/antigravity-wallpaper/archive/refs/heads/main.zip). Preserve `config.json`, `custom-wallpapers/`, `splash/`, `backup/`, and `tools/` on updates.
4. **Ensure Node.js 22+**: If missing or `< 22`, ask the user and install via `winget install -e --id OpenJS.NodeJS.LTS`, or extract the official Node 22 LTS Windows x64 `.zip` into `<installDir>\tools\node\` (`launch.ps1` auto-detects `tools\node\node.exe` without admin rights).
5. **Skip `npm install`** (zero external dependencies). Optionally run `npm run check`.
6. **Update existing shortcuts non-interactively (zero duplicate icons)**:
   ```powershell
   # Full mode (Wallpaper + Status Bar)
   powershell -NoProfile -ExecutionPolicy Bypass -File "$env:LOCALAPPDATA\antigravity-wallpaper\apply-shortcut.ps1" -Mode full

   # Status Bar Only mode (Minimalist Vanilla UI)
   powershell -NoProfile -ExecutionPolicy Bypass -File "$env:LOCALAPPDATA\antigravity-wallpaper\apply-shortcut.ps1" -Mode usage-only
   ```
   *(Automatically backs up and updates existing Desktop / Start Menu / pinned Taskbar shortcuts; omit `-Mode` on updates to keep the current mode; only pass `-Dedicated` if the user explicitly asks for a separate desktop icon.)*
7. **Never self-terminate or block on GUI**: Do **not** run `launch.vbs`, `install-shortcut.vbs`, `launch.ps1`, `npm start`, or kill `Antigravity.exe`. Finish by telling the user to **close and reopen Antigravity normally**.

</details>

### Option B: Manual Download & Double-Click Setup

#### 1. Check Node.js 22+
Open PowerShell and run:
```powershell
node -v
```
Make sure it outputs `v22.x.x` or higher (if not, install the latest LTS from [nodejs.org](https://nodejs.org/), or extract portable Node 22 into `tools\node\`).

#### 2. Clone (or download ZIP)
```powershell
git clone https://github.com/memory-echo/antigravity-wallpaper.git
cd antigravity-wallpaper
```

#### 3. Bind shortcuts with zero terminal commands (double-click!)
- **Bind your existing shortcuts (recommended):** Double-click **`install-shortcut.vbs`**!
  - Step 1 lets you choose between **Full (Wallpaper + Status Bar)** and **Status Bar Only (Minimalist Native UI)** — and you can switch anytime inside the UI without reinstalling.
  - Step 2 defaults to seamlessly updating your existing Antigravity shortcuts (Desktop, Start Menu, and pinned Taskbar icon — auto-backed up to `backup/`, zero extra desktop icons). Once done, **close and reopen Antigravity normally**!
  - Prefer leaving the original shortcut untouched? Pick **Create Dedicated Shortcut** in the dialog.
- **Just want to try it once without touching shortcuts?** Double-click **`launch.vbs`**. If Antigravity is already open in vanilla mode, a light-themed card offers a one-click restart button.

*(Prefer CLI? Run `powershell -ExecutionPolicy Bypass -File .\apply-shortcut.ps1 -Mode full` or `-Mode usage-only` to update existing shortcuts in place, and optionally add `-Dedicated` / `-ShortcutPath` for a separate shortcut.)*

#### 4. (Optional) Enable Scene Wallpaper Conversion
If you own Steam **Wallpaper Engine** and want one-click **Scene** conversion, install FFmpeg once:
```powershell
winget install Gyan.FFmpeg
```
*(Or drop portable `ffmpeg.exe` + `ffprobe.exe` into `tools/`.)* Then open the floating panel → click any **Scene** card (badged for recording) right in **All** or **Scene** → click **Start Recording & Apply**!

### One-Click Restore / Uninstall

Double-click **`restore-shortcut.vbs`** or run `powershell -ExecutionPolicy Bypass -File .\restore-shortcut.ps1`. If a shortcut is locked or its backup is unavailable, the tool names it and keeps its restore record for a retry. After all shortcuts have been restored, save any wanted wallpapers, splash videos and settings before deleting the project folder.

---

## ⚠️ Important Notes (Good to Know Before Using)

1. **Already running vanilla Antigravity? One-click handled**: If you launch `launch.vbs` while a plain Antigravity window is already open, the launcher automatically detects it and offers a **one-click Restart & Enable Wallpaper** prompt so you never have to wonder why the button didn't show up.
2. **About the Scene recording preview window (nothing to worry about!)**:
   - You **do not** need to open Steam or Wallpaper Engine beforehand — if Wallpaper Engine is not running, the script automatically launches `wallpaper64.exe` into your system tray (and leaves it in the tray afterward).
   - Video-backed multi-time-slot `.pkg` scenes extract losslessly in ~3 seconds **silently in the background with zero window popup**.
   - Real-time rendered 3D/effect scenes will **briefly pop up a standalone preview window** for ~12–20 seconds to capture frames. It **never changes your desktop wallpaper**; just avoid covering the preview window during those seconds. As soon as capture finishes, the window closes automatically and MP4 encoding finishes silently in the background.
3. **After Antigravity updates ("Restart to apply update")**: The official updater relaunches plain `Antigravity.exe` without `--remote-debugging-port=9222`, so the wallpaper temporarily won't show on that one relaunch. Just close Antigravity once and reopen it normally (if an official installer ever resets your original shortcut, simply re-run `apply-shortcut.ps1` or `install-shortcut.vbs` once).
4. **DIY Splash Screen is OFF by default**: New installs start cleanly with zero startup popups. Turn it on anytime in the **Splash** tab; after your first normal launch, your actual window bounds (`physicalBounds`) are saved automatically for accurate single- and multi-monitor alignment.
5. **Custom paths & ports**: If `Antigravity.exe` or Steam Workshop isn't auto-detected, or ports `9222` / `17823` conflict with another app, simply edit `config.json` (see [`config.example.json`](config.example.json)).

---

## Usage Tips

### Adaptive Context & Quota Status Bar (`v1.4`: Standalone Status-Bar-Only Mode)
A slim `25px` full-pill status bar perches cleanly above the composer — transparent at rest so wallpapers and holiday effects shine behind it, smoothly fading into frosted glass on hover with a matching detail popover. Click **Display Settings** in the popover to configure everything live:
- **Standalone Status-Bar-Only Mode (`usage-only`)**: Prefer Antigravity's clean native UI without wallpapers? Choose **Status Bar Only** in the installer dialog (or via Agent `-Mode usage-only`) — skips wallpaper injection, floating panel, Steam/Workshop scanning, and splash screens entirely, adapts natively to Light & Dark themes, and includes a built-in **Display Settings** view right inside the popover.
- **Free Toggle with Mini Corner Icon & Hot Mode Switching**: In standalone mode, toggle the status bar OFF anytime from Display Settings to collapse it into a draggable `34×34` glass corner icon (click to reopen instantly). Switch live between **Status Bar Only** and **Full Wallpaper Mode** anytime with one click and zero restart.
- **Three Overlap Modes**: Choose between **Bottom Fade** (default), **Ambient Watermark** (with a live idle-opacity slider), and **Reserved Row** to match your reading preference.
- **Real-Time Local Context Monitoring (Zero Extra Dependencies)**: Incrementally parses local `transcript.jsonl` to track exact live token usage, remaining percentage, and cache hit rate. Customize the context window limit (`Auto: Gemini 512K / Claude 200K`, `200K`, `512K`, `1M`, or custom slider), warning threshold (`50K–900K`), and warning toggle live.
- **Official Account Quotas (Gemini / Claude)**: Displays official Gemini & Claude icons and automatically follows the active model on a crisp single line. Powered by the optional official Antigravity CLI (`agy`) with built-in one-click installation and browser OAuth refresh.

### Adding Local Wallpapers
Open the floating panel → click **Folder** next to the search box (or open `custom-wallpapers/`), drop any video/GIF/image inside, then click **Refresh** (you can also filter to local files anytime via the **Custom Only** source pill).

### Optional Background Guard (Works Regardless of How Antigravity Is Launched)
Open the floating panel → **Startup** tab → toggle **Background Guard** ON (or run `powershell -ExecutionPolicy Bypass -File .\apply-guard.ps1 -Enable -SkipInitialRunning`).
- Adds a user-level Windows Startup shortcut (no admin rights, zero changes to `app.asar`).
- Whenever Antigravity is launched in vanilla mode by an external script, localization patcher, or auto-updater, the guard automatically repairs your shortcuts and shows a lightweight prompt to **Restart in Wallpaper Mode** with one click — or click **Skip this time** to stay in vanilla mode without nagging until the next launch.
- Turning it off in the panel or running `restore-shortcut.vbs` removes the Startup item and stops the guard cleanly.

### DIY Parallel Splash Screen (Optional)
1. Open the floating panel → **Splash** tab.
2. Toggle **Enable Parallel Splash on Startup** ON (disabled by default).
3. Click **Open Splash Folder** (`splash/`) and drop any `.mp4`, `.wmv`, or `.mov` clip (16:9, 3–5 seconds recommended).
   - Leave the folder empty to use the built-in minimalist light sparkle animation.
   - Click **Preview Now** to test immediately; click anywhere or press `Esc` / `Space` during startup to skip.
   - On the very first cold start, Antigravity records your actual window position (`physicalBounds`) automatically for pixel-accurate alignment on subsequent launches across single or multi-monitor setups.

The sensitive-content filter also covers converted Scenes and their thumbnails. Old recordings inherit the source rating when the Workshop project is available. A recording with an unverifiable source stays hidden while filtering is on.

### Configuration (`config.json`)
`config.json` is generated automatically on first save. You can reference [`config.example.json`](config.example.json) for all available fields, including advanced overrides:
- `appMode`: `full` (Wallpaper + Status Bar) or `usage-only` (Status Bar Only minimalist mode — skips wallpaper injection and library scanning)
- `themeMode`: `auto` (follows Antigravity Light/Dark), `light`, or `dark`
- `workshopScope`: `current-account` (default: active Steam account subscriptions), `installed` (all valid installed items), or `custom-only`
- `antigravityExe`: custom path to `Antigravity.exe` (leave empty for auto-detection)
- `workshopDir`: custom Steam Workshop `431960` folder path (leave empty for auto-detection across all Steam libraries)
- `cdpPort` / `serverPort`: customize local ports if `9222` or `17823` conflicts with another tool
- `checkUpdates`: `true` (default) to silently check GitHub Releases for newer versions and show a dismissible banner inside the panel; set `false` to disable completely
- `usageBar`: full status bar configuration (`enabled`, `hideFloatingButton`, `overlapMode`: `fade` | `watermark` | `reserved`, `idleOpacity`, per-metric toggles, `contextLimitK` with `0` for auto, and `contextWarnAtK`)

---

## Security & Privacy

- **Loopback-only binding & strict CDP isolation**: Both the HTTP helper (`127.0.0.1:17823`) and Antigravity's CDP flag (`--remote-debugging-address=127.0.0.1`) bind strictly to localhost; `/json/version` is verified so other browsers/IDEs sharing port `9222` are never injected, and external `http/https` webviews or OAuth popups are blocked from receiving scripts or tokens.
- **Full Per-Launch API Token Auth**: Every time `server.mjs` starts, it generates a random 48-char hex `X-Agy-Token` passed exclusively to the injected Antigravity UI via local CDP. Aside from minimal `/api/health` and `/api/ready`, all config, wallpaper listing, media streaming, and mutating endpoints enforce this token to prevent arbitrary websites from reading local wallpaper lists or settings.
- **Whitelisted media serving & zero temp residue**: File endpoints serve only registered wallpaper IDs verified with cross-platform case-aware `isInsideDir()` path-traversal protection; recording cancellations and startup self-healing automatically clean up all temporary files and cap log sizes.
- **Zero telemetry**: Everything runs locally with zero user data uploaded. The only optional outbound request is a read-only GitHub `releases/latest` check (cached for 12 hours, silently skipped offline, and can be disabled via `"checkUpdates": false` in `config.json`).

---

## Project Structure

```text
antigravity-wallpaper/
├── AGENTS.md                # AI Agent non-interactive install & maintenance guide
├── launch.vbs               # Double-click launcher (no console flash)
├── install-shortcut.vbs     # Double-click GUI shortcut installer (zero terminal)
├── restore-shortcut.vbs     # Double-click GUI shortcut restorer
├── launch.ps1               # Entry script: smart checks, optional splash, daemon & Antigravity
├── ui-dialog.ps1            # Clean minimalist white WPF dialog helper
├── server.mjs               # Local HTTP media/API server + CDP hot-injector + watchdog
├── client-inject.js         # Shadow DOM floating panel + adaptive Light & Dark glass theme engine
├── usage-bar-inject.js      # Adaptive frosted-glass context & account quota status bar
├── lib/                     # Core modules: security, steam-vdf, wallpaper-scanner, usage-status-bar
├── test/                    # Zero-dependency Node.js unit tests (`npm test`)
├── splash.ps1               # Optional WPF parallel splash screen (Per-Monitor DPI v2)
├── record-scene.ps1         # Optional Wallpaper Engine Scene -> seamless MP4 / time-slot recorder
├── apply-shortcut.ps1       # Safe shortcut binder with automatic backup manifest
├── restore-shortcut.ps1     # One-click original shortcut restorer
├── config.example.json      # Clean configuration reference template
├── custom-wallpapers/       # Drop local wallpapers here (media files git-ignored)
├── splash/                  # Drop DIY splash videos here (media files git-ignored)
└── backup/                  # Auto-created shortcut backups (git-ignored)
```

---

## FAQ

### Why did the wallpaper disappear after clicking "Restart to apply update" in Antigravity?
Nothing was broken or deleted. When Antigravity's built-in updater finishes, it relaunches plain `Antigravity.exe` **without** the `--remote-debugging-port=9222` flag (and without starting `server.mjs`). Simply close Antigravity once and reopen it from your wallpaper shortcut.

> **Tip**: If an Antigravity update resets your default `Antigravity.lnk` shortcut, re-run `apply-shortcut.ps1` (or double-click `install-shortcut.vbs`) once — or pass `-Dedicated` to create a separate shortcut name that the official updater will never overwrite:
> ```powershell
> powershell -ExecutionPolicy Bypass -File .\apply-shortcut.ps1 -Dedicated
> ```

### Can I use the context & quota status bar alone without wallpapers?
Yes! Built-in **Status Bar Only (`usage-only`)** mode keeps the vanilla Antigravity UI untouched:
- **Via Agent**: Ask Antigravity to install in status-bar-only mode (`apply-shortcut.ps1 -Mode usage-only`).
- **Via GUI Installer**: Double-click `install-shortcut.vbs` and pick **Status Bar Only (Minimalist Native UI)** on Step 1.
- **Toggle & Hot-Switch Anytime**: You can collapse the status bar into a draggable bottom-right mini icon from Display Settings (click to reopen), or switch live to Full Wallpaper mode with one click and no restart.

### Do I need Wallpaper Engine or FFmpeg to use this?
No. Both are completely optional. Without them, you can still use any local video, GIF, or image dropped into `custom-wallpapers/`, plus the frosted-glass controls and optional DIY splash screen.

---

## License

Released under the [MIT License](LICENSE).
