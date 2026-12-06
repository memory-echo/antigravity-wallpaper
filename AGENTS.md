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

### Step 2: Choose Stable Install Directory
Default install directory (unless the user explicitly requests another path):
```powershell
$installDir = Join-Path $env:LOCALAPPDATA 'antigravity-wallpaper'
```

### Step 3: Download or Update (Works With or Without `git`)
- **If `git` is installed**:
  - If `$installDir\.git` exists: run `git -C $installDir pull --ff-only`.
  - Otherwise: run `git clone https://github.com/memory-echo/antigravity-wallpaper.git $installDir`.
- **If `git` is NOT installed** (common for non-developer desktop users):
  - Download `https://github.com/memory-echo/antigravity-wallpaper/archive/refs/heads/main.zip` with PowerShell `Invoke-WebRequest` and extract with `Expand-Archive` to a temporary folder. Note that the archive extracts into a single `antigravity-wallpaper-main\` subfolder — copy the **contents** of that subfolder into `$installDir` (do NOT nest `antigravity-wallpaper-main\` inside `$installDir`, and do NOT wipe existing `config.json`, `custom-wallpapers/`, `splash/`, `backup/`, or `tools/`). Clean up the temporary zip/extract folder afterward.

### Step 4: Ensure Node.js 22+ (Works for Pure Desktop Users)
Check whether a usable Node.js 22+ exists (`node -v`, standard install paths, or `$installDir\tools\node\node.exe`).
- If Node.js 22+ is already available, continue to Step 5.
- If missing or `< 22`:
  1. **Preferred**: Ask the user for confirmation and install via `winget`:
     ```powershell
     winget install -e --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements
     ```
  2. **No-winget / No-admin fallback**: Download the official Node.js 22 LTS Windows x64 portable `.zip` from `https://nodejs.org/dist/latest-v22.x/` (`SHASUMS256.txt` lists the exact `node-v22.*-win-x64.zip` filename) and extract it into `$installDir\tools\node\`. `launch.ps1` automatically detects `$installDir\tools\node\node.exe` and `$installDir\tools\node\*\node.exe` with no admin rights or global PATH changes required.

### Step 5: Bind Existing Antigravity Shortcuts (Zero Extra Icons)
Run the non-interactive shortcut binder:
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File "$installDir\apply-shortcut.ps1"
```
- By default, this automatically backs up and updates the user's **existing** Antigravity shortcuts (Desktop, Start Menu, and pinned Taskbar shortcut if present) without creating duplicate icons.
- Only pass `-Dedicated` if the user explicitly asks to create a separate `Antigravity (Wallpaper).lnk` icon instead of updating existing shortcuts.

### Step 6: Optional Verification
If Node 22+ is accessible from your shell, you may run:
```powershell
npm --prefix $installDir run check
```
Do **not** run `npm start` or `launch.vbs`.

### Step 7: Optional FFmpeg Note (Do Not Block Install)
Only mention or install FFmpeg (`winget install Gyan.FFmpeg`) if the user specifically asks for Steam Wallpaper Engine **Scene** wallpaper conversion. Regular video/web/image wallpapers and frosted-glass UI work without FFmpeg.

### Step 8: Tell the User to Restart Antigravity
Report concisely:
1. Where `antigravity-wallpaper` was installed (`$installDir`) and which existing shortcuts were updated (with automatic backup in `backup/`).
2. Instruct the user: **close Antigravity and reopen it normally** — the floating wallpaper button will appear in the bottom-right corner automatically.

---

## Non-Interactive Uninstall / Restore

If the user asks to uninstall or revert:
1. Run:
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File "$installDir\restore-shortcut.ps1"
   ```
2. If the user also wants files removed, delete `$installDir` after shortcut restoration succeeds (or remind them to close Antigravity first if `server.mjs` is holding a log file open).
