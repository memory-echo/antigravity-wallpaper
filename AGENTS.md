# Agent Installation & Maintenance Guide (`antigravity-wallpaper`)

When a user gives you this repository URL inside **Antigravity** (or another coding agent on Windows) and asks you to install, update, or uninstall `antigravity-wallpaper`, follow this exact non-interactive workflow.

## Hard Safety Rules (Read First)

1. **NEVER terminate or restart `Antigravity.exe`** (`Stop-Process`, `taskkill`, or triggering `launch.ps1`'s restart prompt) — you are likely running *inside* Antigravity right now, and killing it will abruptly abort this conversation.
2. **NEVER run GUI / blocking scripts from an agent shell**: do NOT run `launch.vbs`, `install-shortcut.vbs`, `restore-shortcut.vbs`, `launch.ps1`, `apply-shortcut.ps1 -Gui`, or `npm start`.
   - The `.vbs` and `-Gui` scripts open blocking WPF dialogs that will hang your terminal.
   - `npm start` cannot attach to an already-running vanilla Antigravity instance that was started without `--remote-debugging-port=9222`.
3. **NEVER clone into a temporary folder or the user's unrelated code workspace**: shortcuts point directly to `<installDir>\launch.vbs`. Always install into a stable persistent directory.
4. **NEVER run `npm install`**: this project has zero external npm dependencies.

---

## Non-Interactive Install / Update Steps (Windows 10/11)

### Step 1: Verify OS
Confirm the host OS is Windows. If not Windows, inform the user that `antigravity-wallpaper` is currently Windows-only and stop.

### Step 2: Determine Feature Mode (`full` vs `usage-only`)
This project supports two modes that can be switched anytime in the UI without reinstalling:
- **`full`**: Dynamic wallpapers + adaptive frosted-glass theme + live context & quota status bar + optional splash screen.
- **`usage-only`** *(Status Bar Only / Minimalist)*: Keeps the vanilla Antigravity UI completely untouched (no wallpaper injection, no floating button, no Steam/Wallpaper Engine scan, no splash) and only injects the slim context & quota status bar above the composer, with a built-in **Display Settings** popover.

Choose the mode without unnecessary back-and-forth:
- If the user already asked for **status bar only / no wallpaper / minimalist** (e.g., "只要状态条", "纯状态条", "status bar only", "without wallpaper"), use `-Mode usage-only`.
- If the user already asked for **wallpapers / full version**, use `-Mode full`.
- If this is an **update** to an existing installation (`$installDir\config.json` already exists) and the user did not ask to switch modes, **omit `-Mode`** so their existing `appMode` is preserved.
- If this is a **fresh install** and the user only pasted the repo URL without stating a preference, ask one brief question offering **(1) Full (Wallpaper + Status Bar)** vs **(2) Status Bar Only (Minimalist Vanilla UI)** before running Step 6. (If running non-interactively without user input, default to `full`.)

### Step 3: Choose Stable Install Directory
Default install directory (unless the user explicitly requests another path):
```powershell
$installDir = Join-Path $env:LOCALAPPDATA 'antigravity-wallpaper'
```

### Step 4: Download or Update (Works With or Without `git`)
- Existing Git checkout (`$installDir\.git` present): use `git -C $installDir pull --ff-only`. If Git is unavailable, ask the user to make it available before updating the checkout.
- Existing ZIP installation (project files present without `.git`): update using the ZIP procedure below, including when Git has since been installed.
- New installation: use `git clone https://github.com/memory-echo/antigravity-wallpaper.git $installDir` when Git is available and the destination is absent or empty. Otherwise use the ZIP procedure for an empty destination. Choose another directory if the destination contains unrelated files.
- ZIP procedure: download `https://github.com/memory-echo/antigravity-wallpaper/archive/refs/heads/main.zip` into a temporary directory, extract it, and copy the project files from inside `antigravity-wallpaper-main\` into `$installDir`. Preserve `config.json`, `custom-wallpapers/`, `splash/`, `backup/`, and `tools/`. Clean up the temporary download after copying.

### Step 5: Ensure Node.js 22+ (Works for Pure Desktop Users)
Check whether a usable Node.js 22+ exists (`node -v`, standard install paths, or `$installDir\tools\node\node.exe`).
- If Node.js 22+ is already available, continue to Step 6.
- If missing or `< 22`:
  1. **Preferred**: Ask the user for confirmation and install via `winget`:
     ```powershell
     winget install -e --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements
     ```
  2. **No-winget / No-admin fallback**: Download the official Node.js 22 LTS Windows x64 portable `.zip` from `https://nodejs.org/dist/latest-v22.x/` (`SHASUMS256.txt` lists the exact `node-v22.*-win-x64.zip` filename) and extract it into `$installDir\tools\node\`. `launch.ps1` automatically detects `$installDir\tools\node\node.exe` and `$installDir\tools\node\*\node.exe` with no admin rights or global PATH changes required.

### Step 6: Bind Existing Antigravity Shortcuts (Zero Extra Icons)
Run the non-interactive shortcut binder with the chosen mode:
- **Full mode (Wallpaper + Status Bar)**:
  ```powershell
  powershell -NoProfile -ExecutionPolicy Bypass -File "$installDir\apply-shortcut.ps1" -Mode full
  ```
- **Status Bar Only mode (Minimalist Vanilla UI, no wallpaper)**:
  ```powershell
  powershell -NoProfile -ExecutionPolicy Bypass -File "$installDir\apply-shortcut.ps1" -Mode usage-only
  ```
- **Updating an existing installation (preserve current mode in `config.json`)**:
  ```powershell
  powershell -NoProfile -ExecutionPolicy Bypass -File "$installDir\apply-shortcut.ps1"
  ```
- By default, this automatically backs up and updates the user's **existing** Antigravity shortcuts (Desktop, Start Menu, and pinned Taskbar shortcut if present) without creating duplicate icons.
- Only pass `-Dedicated` if the user explicitly asks to create a separate desktop icon (`Antigravity (Wallpaper).lnk` for full mode, or `Antigravity (Status Bar).lnk` for `usage-only`) instead of updating existing shortcuts.

### Step 7: Optional Verification
If Node 22+ is accessible from your shell, you may run:
```powershell
npm --prefix $installDir run check
```
Do **not** run `npm start` or `launch.vbs`.

### Step 8: Optional Dependencies Note (Do Not Block Install)
- **Antigravity CLI (`agy`)** *(optional, for official Gemini / Claude quota percentages in the Usage Status Bar)*:
  - Check whether `%LOCALAPPDATA%\agy\bin\agy.exe` or `agy` on `PATH` exists.
  - Note: Context window token/cache monitoring works 100% locally without `agy`. If `agy` is missing, let the user know they can click **"安装 agy"** directly inside the status bar popover (or **"一键安装 agy CLI"** in the full panel's **状态条** tab, or run `irm https://antigravity.google/cli/install.ps1 | iex` in PowerShell). If the user explicitly asks for quota tracking during installation, you may run `irm https://antigravity.google/cli/install.ps1 | iex` for them.
- **FFmpeg** *(optional, for Wallpaper Engine Scene recording only — skip entirely in `usage-only` mode)*:
  - Only mention or install FFmpeg (`winget install Gyan.FFmpeg`) if the user specifically asks for Steam Wallpaper Engine **Scene** wallpaper conversion. Regular video/web/image wallpapers, frosted-glass UI, and the usage status bar work without FFmpeg.

### Step 9: Tell the User to Restart Antigravity
Report concisely:
1. Where `antigravity-wallpaper` was installed (`$installDir`), which mode was configured (`full` or `usage-only`), and which existing shortcuts were updated (with automatic backup in `backup/`).
2. Instruct the user: **close Antigravity and reopen it normally** —
   - In **`full`** mode: the status bar and wallpaper control panel will appear automatically.
   - In **`usage-only`** mode: the native UI stays untouched, the status bar appears above the chat composer, and hovering it lets the user open **显示设置** (toggle the bar off into a draggable bottom-right mini icon, adjust metrics/overlap/theme, or one-click switch to full wallpaper mode anytime without restarting).

---

## Non-Interactive Uninstall / Restore

If the user asks to uninstall or revert:
1. Run:
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File "$installDir\restore-shortcut.ps1"
   ```
2. A nonzero restore exit code means some shortcuts still need attention. Keep the install and backup directories and retry after resolving the reported failures. Back up any wanted media and settings before removing files.
3. If the user also wants files removed, delete `$installDir` after shortcut restoration succeeds (or remind them to close Antigravity first if `server.mjs` is holding a log file open).
