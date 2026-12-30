import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn, execFile } from 'node:child_process';
import {
  isAntigravityCdpVersion,
  isAuthorizedRequest,
  isInsideDir,
  isMainAntigravityPage,
} from './lib/security.mjs';
import {
  extractLibraryPathsFromVdf,
  parseLoginUsersMostRecentAccount,
} from './lib/steam-vdf.mjs';
import {
  dirExists,
  fileExists,
  readJsonBomSafe,
  scanWallpapersFromDisk,
  buildWallpaperListing,
  isBlockedByContentFilter,
  saveSceneRating,
} from './lib/wallpaper-scanner.mjs';
import { createUpdateChecker } from './lib/update-checker.mjs';
import {
  DEFAULT_USAGE_BAR_CONFIG,
  sanitizeUsageBarConfig,
  createUsageStatusBarService,
} from './lib/usage-status-bar.mjs';

if (typeof globalThis.WebSocket !== 'function') {
  console.error('antigravity-wallpaper requires Node.js 22+ (native WebSocket support).');
  process.exit(1);
}

const API_TOKEN = crypto.randomBytes(24).toString('hex');
const INJECT_VERSION = 33;
const USAGE_BAR_INJECT_VERSION = 20;
const CLIENT_SESSION = crypto.randomUUID();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_VERSION = (() => {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'));
    return typeof pkg.version === 'string' && pkg.version.trim() ? pkg.version.trim() : '1.4.1';
  } catch {
    return '1.4.1';
  }
})();
const updateChecker = createUpdateChecker({ currentVersion: APP_VERSION });

const CONFIG_PATH = path.join(__dirname, 'config.json');
const CLIENT_INJECT_PATH = path.join(__dirname, 'client-inject.js');
const USAGE_BAR_INJECT_PATH = path.join(__dirname, 'usage-bar-inject.js');
const usageBarService = createUsageStatusBarService({
  installRoot: __dirname,
  getUsageBarConfig: () => config?.usageBar,
});
const CUSTOM_DIR = path.join(__dirname, 'custom-wallpapers');
const CUSTOM_THUMBS_DIR = path.join(CUSTOM_DIR, '.thumbs');
const SPLASH_DIR = path.join(__dirname, 'splash');
const SPLASH_PS1 = path.join(__dirname, 'splash.ps1');
const RECORD_SCENE_PS1 = path.join(__dirname, 'record-scene.ps1');
const APPLY_SHORTCUT_PS1 = path.join(__dirname, 'apply-shortcut.ps1');
const APPLY_GUARD_PS1 = path.join(__dirname, 'apply-guard.ps1');
const SHORTCUT_MANIFEST_PATH = path.join(__dirname, 'backup', 'shortcuts.json');
const LOG_PATH = path.join(__dirname, 'server.log');
const MAX_LOG_BYTES = 512 * 1024;
let logWriteCount = 0;

async function trimLogIfOversized(logFilePath) {
  try {
    const st = await fsp.stat(logFilePath);
    if (st.size <= MAX_LOG_BYTES) return;
    const raw = await fsp.readFile(logFilePath, 'utf8');
    const kept = raw.slice(-Math.floor(MAX_LOG_BYTES / 2));
    const nlIdx = kept.indexOf('\n');
    const clean = nlIdx >= 0 ? kept.slice(nlIdx + 1) : kept;
    await fsp.writeFile(logFilePath, clean, 'utf8');
  } catch {
    // ignore log rotation errors
  }
}

function logError(msg) {
  const line = `[${new Date().toISOString()}] ${msg}\n`;
  logWriteCount++;
  fsp.appendFile(LOG_PATH, line, 'utf8')
    .then(() => {
      if (logWriteCount % 50 === 0) {
        trimLogIfOversized(LOG_PATH).catch(() => {});
      }
    })
    .catch(() => {});
}

function removePathWithRetry(targetPath, isDir = false, attempt = 0) {
  if (!targetPath) return;
  const op = isDir
    ? fsp.rm(targetPath, { recursive: true, force: true })
    : fsp.unlink(targetPath);
  op.catch(() => {
    if (attempt < 2) {
      const delay = attempt === 0 ? 450 : 1400;
      setTimeout(() => removePathWithRetry(targetPath, isDir, attempt + 1), delay).unref();
    }
  });
}

async function cleanupOrphanTempFiles() {
  // 1. Clean abandoned scene recording / pkg extraction temp artifacts in OS tmpdir
  try {
    const tmpRoot = os.tmpdir();
    const entries = await fsp.readdir(tmpRoot, { withFileTypes: true });
    for (const entry of entries) {
      const name = entry.name;
      const isSceneTempDir = entry.isDirectory() && (name.startsWith('agy_scene_rec_') || name.startsWith('agy_pkg_ext_'));
      const isSceneStatus = entry.isFile() && name.startsWith('agy_scene_status_') && (name.endsWith('.json') || name.endsWith('.json.tmp'));
      const isUsageTemp = entry.isFile() && name.startsWith('agy-usage-') && (name.endsWith('.log') || name.endsWith('.txt') || name.endsWith('.vbs'));
      if (!isSceneTempDir && !isSceneStatus && !isUsageTemp) continue;
      const full = path.join(tmpRoot, name);
      // Other installs and running recorders share the OS temp directory.
      const stat = await fsp.stat(full).catch(() => null);
      const maxAgeMs = isUsageTemp ? 2 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000;
      if (!stat || Date.now() - stat.mtimeMs < maxAgeMs) continue;
      if (isSceneTempDir) {
        await fsp.rm(full, { recursive: true, force: true }).catch(() => {});
      } else {
        await fsp.unlink(full).catch(() => {});
      }
    }
  } catch {
    // ignore tmpdir scan errors
  }

  // 2. Clean any stray atomic config temp files left after an abrupt crash
  try {
    const rootEntries = await fsp.readdir(__dirname, { withFileTypes: true });
    for (const entry of rootEntries) {
      if (entry.isFile() && /^config\.json\.\d+\.\d+\.tmp$/i.test(entry.name)) {
        const full = path.join(__dirname, entry.name);
        const stat = await fsp.stat(full).catch(() => null);
        if (stat && Date.now() - stat.mtimeMs > 60_000) await fsp.unlink(full).catch(() => {});
      }
    }
  } catch {
    // ignore
  }
}

const DEFAULT_CONFIG = {
  appMode: 'full',
  enabled: true,
  paused: false,
  hideAdult: true,
  themeMode: 'auto',
  workshopScope: 'current-account',
  hiddenIds: [],
  selectedId: '',
  timeSlotOverride: 'auto',
  veilOpacity: 0.36,
  sidebarOpacity: 0,
  inputOpacity: 0.56,
  contentOpacity: 0.86,
  blurPx: 14,
  bgBlurPx: 0,
  brightness: 1.04,
  saturation: 1.05,
  smartReadability: true,
  splashEnabled: false,
  splashMuted: true,
  splashVolume: 0.6,
  splashFile: '',
  buttonPos: { right: 18, bottom: 18 },
  windowBounds: null,
  physicalBounds: null,
  cdpPort: 9222,
  serverPort: 17823,
  workshopDir: '',
  antigravityExe: '',
  checkUpdates: true,
  dismissedUpdateVersion: '',
  usageBar: { ...DEFAULT_USAGE_BAR_CONFIG },
};

const ALLOWED_CONFIG_KEYS = new Set([
  'appMode',
  'enabled',
  'paused',
  'hideAdult',
  'themeMode',
  'workshopScope',
  'hiddenIds',
  'selectedId',
  'timeSlotOverride',
  'veilOpacity',
  'sidebarOpacity',
  'inputOpacity',
  'contentOpacity',
  'blurPx',
  'bgBlurPx',
  'brightness',
  'saturation',
  'smartReadability',
  'splashEnabled',
  'splashMuted',
  'splashVolume',
  'splashFile',
  'buttonPos',
  'windowBounds',
  'physicalBounds',
  'checkUpdates',
  'dismissedUpdateVersion',
  'usageBar',
]);

const SPLASH_VIDEO_EXTS = new Set(['.mp4', '.wmv', '.mov']);

const MIME_MAP = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.wmv': 'video/x-ms-wmv',
  '.gif': 'image/gif',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

const args = process.argv.slice(2);
const noWatchdog = args.includes('--no-watchdog');
const portArgIdx = args.indexOf('--port');
const cliPort = portArgIdx >= 0 && args[portArgIdx + 1] ? Number(args[portArgIdx + 1]) : null;

function getMime(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_MAP[ext] || 'application/octet-stream';
}

function clamp(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

async function loadConfig() {
  try {
    const parsed = await readJsonBomSafe(CONFIG_PATH);
    return sanitizeConfig({ ...DEFAULT_CONFIG, ...parsed });
  } catch {
    return sanitizeConfig({ ...DEFAULT_CONFIG });
  }
}

function sanitizeConfig(cfg) {
  const out = { ...DEFAULT_CONFIG, ...cfg };
  out.appMode = out.appMode === 'usage-only' ? 'usage-only' : 'full';
  out.enabled = Boolean(out.enabled);
  out.paused = Boolean(out.paused);
  out.hideAdult = out.hideAdult === undefined ? true : Boolean(out.hideAdult);
  const validThemeModes = new Set(['auto', 'light', 'dark']);
  out.themeMode = validThemeModes.has(out.themeMode) ? out.themeMode : 'auto';
  const validScopes = new Set(['current-account', 'installed', 'all-disk', 'custom-only']);
  out.workshopScope = validScopes.has(out.workshopScope) ? out.workshopScope : 'current-account';
  if (Array.isArray(out.hiddenIds)) {
    const uniq = new Set();
    for (const id of out.hiddenIds) {
      if (typeof id === 'string' && id.trim() && uniq.size < 500) {
        uniq.add(id.trim());
      }
    }
    out.hiddenIds = [...uniq];
  } else {
    out.hiddenIds = [];
  }
  out.selectedId = typeof out.selectedId === 'string' ? out.selectedId : '';
  const validOverrides = new Set(['auto', 'morning', 'day', 'dusk', 'night']);
  out.timeSlotOverride = validOverrides.has(out.timeSlotOverride) ? out.timeSlotOverride : 'auto';
  out.veilOpacity = clamp(out.veilOpacity, 0, 0.9, DEFAULT_CONFIG.veilOpacity);
  out.sidebarOpacity = clamp(out.sidebarOpacity, 0, 0.92, DEFAULT_CONFIG.sidebarOpacity);
  out.inputOpacity = clamp(out.inputOpacity, 0.15, 0.98, DEFAULT_CONFIG.inputOpacity);
  out.contentOpacity = clamp(out.contentOpacity, 0.4, 0.98, DEFAULT_CONFIG.contentOpacity);
  out.blurPx = clamp(out.blurPx, 0, 32, DEFAULT_CONFIG.blurPx);
  out.bgBlurPx = clamp(out.bgBlurPx, 0, 14, DEFAULT_CONFIG.bgBlurPx);
  out.brightness = clamp(out.brightness, 0.5, 1.5, DEFAULT_CONFIG.brightness);
  out.saturation = clamp(out.saturation, 0.4, 1.6, DEFAULT_CONFIG.saturation);
  out.smartReadability = out.smartReadability === undefined ? DEFAULT_CONFIG.smartReadability : Boolean(out.smartReadability);
  out.splashEnabled = Boolean(out.splashEnabled);
  out.splashMuted = Boolean(out.splashMuted);
  out.splashVolume = clamp(out.splashVolume, 0, 1, DEFAULT_CONFIG.splashVolume);
  out.splashFile = typeof out.splashFile === 'string' ? out.splashFile : '';
  const bp = out.buttonPos && typeof out.buttonPos === 'object' ? out.buttonPos : DEFAULT_CONFIG.buttonPos;
  out.buttonPos = {
    right: clamp(bp.right, 8, 2000, 18),
    bottom: clamp(bp.bottom, 8, 2000, 18),
  };
  if (out.windowBounds && typeof out.windowBounds === 'object' && Number.isFinite(Number(out.windowBounds.width)) && Number.isFinite(Number(out.windowBounds.height))) {
    const wb = out.windowBounds;
    out.windowBounds = {
      left: clamp(wb.left, -8000, 16000, 0),
      top: clamp(wb.top, -8000, 16000, 0),
      width: clamp(wb.width, 400, 8000, 1280),
      height: clamp(wb.height, 300, 8000, 800),
    };
  } else {
    out.windowBounds = null;
  }
  if (out.physicalBounds && typeof out.physicalBounds === 'object' && Number.isFinite(Number(out.physicalBounds.width)) && Number.isFinite(Number(out.physicalBounds.height))) {
    const pb = out.physicalBounds;
    out.physicalBounds = {
      left: clamp(pb.left, -16000, 32000, 0),
      top: clamp(pb.top, -16000, 32000, 0),
      width: clamp(pb.width, 400, 16000, 1280),
      height: clamp(pb.height, 300, 16000, 800),
    };
  } else {
    out.physicalBounds = null;
  }
  out.workshopDir = typeof out.workshopDir === 'string' ? out.workshopDir.trim() : '';
  out.antigravityExe = typeof out.antigravityExe === 'string' ? out.antigravityExe.trim() : '';
  out.checkUpdates = out.checkUpdates === undefined ? true : Boolean(out.checkUpdates);
  out.dismissedUpdateVersion = typeof out.dismissedUpdateVersion === 'string' ? out.dismissedUpdateVersion.trim().slice(0, 40) : '';
  out.usageBar = sanitizeUsageBarConfig(out.usageBar);
  out.cdpPort = Number.isInteger(Number(out.cdpPort)) ? Number(out.cdpPort) : 9222;
  out.serverPort = cliPort && Number.isInteger(cliPort) ? cliPort : (Number.isInteger(Number(out.serverPort)) ? Number(out.serverPort) : 17823);
  return out;
}

let config = await loadConfig();
let configWriteChain = Promise.resolve();

function saveConfig(nextConfig) {
  const sanitized = sanitizeConfig(nextConfig);
  config = sanitized;
  const serialized = JSON.stringify(sanitized, null, 2) + '\n';
  const task = configWriteChain.then(async () => {
    const tmpPath = `${CONFIG_PATH}.${process.pid}.${Date.now()}.tmp`;
    await fsp.writeFile(tmpPath, serialized, 'utf8');
    try {
      await fsp.rename(tmpPath, CONFIG_PATH);
    } catch {
      await fsp.writeFile(CONFIG_PATH, serialized, 'utf8');
      await fsp.unlink(tmpPath).catch(() => {});
    }
    return sanitized;
  });
  configWriteChain = task.catch(() => {});
  return task;
}

// In-memory whitelisted media registry (prevents arbitrary path access)
let wallpaperList = [];
let wallpaperMap = new Map();
let lastScanInfo = {
  workshopDirs: [],
  requestedScope: config.workshopScope,
  effectiveScope: config.workshopScope,
  fallbackReason: '',
  activeSteamAccount: null,
  filteredOtherAccounts: 0,
  filteredOrphans: 0,
  filteredBroken: 0,
  recoveredFromWeConfig: 0,
  acfFoundCount: 0,
};

let cachedSteamEnv = null;

function queryRegistryValue(keyPath, valueName) {
  return new Promise((resolve) => {
    execFile(
      'reg',
      ['query', keyPath, '/v', valueName],
      { windowsHide: true, timeout: 3000 },
      (err, stdout) => {
        if (err || !stdout) return resolve('');
        const re = new RegExp(`${valueName}\\s+REG_\\w+\\s+(.+)`, 'i');
        const match = re.exec(stdout);
        resolve(match ? match[1].trim() : '');
      }
    );
  });
}

async function querySteamActiveAccountId() {
  const raw = await queryRegistryValue('HKCU\\Software\\Valve\\Steam\\ActiveProcess', 'ActiveUser');
  if (!raw) return '';
  let parsed = 0;
  if (/^0x[0-9a-f]+$/i.test(raw)) {
    parsed = parseInt(raw, 16);
  } else if (/^\d+$/.test(raw)) {
    parsed = parseInt(raw, 10);
  }
  return Number.isSafeInteger(parsed) && parsed > 0 ? String(parsed) : '';
}

async function detectSteamEnv(forceRefresh = false) {
  if (cachedSteamEnv && !forceRefresh) return cachedSteamEnv;

  const steamRoots = [];
  const rawSteamPath = await queryRegistryValue('HKCU\\Software\\Valve\\Steam', 'SteamPath');
  const regSteam = rawSteamPath ? rawSteamPath.replace(/\//g, '\\') : '';
  if (regSteam) {
    steamRoots.push(regSteam);
    const vdfPath = path.join(regSteam, 'steamapps', 'libraryfolders.vdf');
    try {
      const vdf = await fsp.readFile(vdfPath, 'utf8');
      for (const lib of extractLibraryPathsFromVdf(vdf)) {
        steamRoots.push(lib);
      }
    } catch {
      // ignore unreadable libraryfolders.vdf
    }
  }

  for (const fb of [
    'C:\\Program Files (x86)\\Steam',
    'C:\\Program Files\\Steam',
    'D:\\Steam',
    'D:\\SteamLibrary',
    'E:\\Steam',
    'E:\\SteamLibrary',
    'F:\\Steam',
    'F:\\SteamLibrary',
    'G:\\Steam',
    'G:\\SteamLibrary',
    'H:\\Steam',
    'H:\\SteamLibrary',
  ]) {
    steamRoots.push(fb);
  }

  const seen = new Set();
  const workshopDirs = [];
  let wallpaperEngineExe = '';
  let wallpaperEngineConfigPath = '';
  let primarySteamRoot = regSteam || '';

  for (const root of steamRoots) {
    const norm = root.replace(/[\\/]+$/, '');
    const key = norm.toLowerCase();
    if (!norm || seen.has(key)) continue;
    seen.add(key);

    if (!primarySteamRoot && (await fileExists(path.join(norm, 'config', 'loginusers.vdf')))) {
      primarySteamRoot = norm;
    }

    const ws = path.join(norm, 'steamapps', 'workshop', 'content', '431960');
    if (await dirExists(ws)) {
      workshopDirs.push(ws);
    }

    if (!wallpaperEngineExe) {
      for (const exeName of ['wallpaper64.exe', 'wallpaper32.exe']) {
        const exe = path.join(norm, 'steamapps', 'common', 'wallpaper_engine', exeName);
        if (await fileExists(exe)) {
          wallpaperEngineExe = exe;
          const cfgCandidate = path.join(path.dirname(exe), 'config.json');
          if (await fileExists(cfgCandidate)) {
            wallpaperEngineConfigPath = cfgCandidate;
          }
          break;
        }
      }
    }
  }

  // Detect currently logged-in (or most recent) Steam account ID for per-account Workshop filtering
  let activeSteamAccount = null;
  const activeRegAccountId = await querySteamActiveAccountId();
  let loginUsersAccount = null;
  if (primarySteamRoot) {
    try {
      const loginVdf = await fsp.readFile(path.join(primarySteamRoot, 'config', 'loginusers.vdf'), 'utf8');
      loginUsersAccount = parseLoginUsersMostRecentAccount(loginVdf);
    } catch {
      // ignore missing loginusers.vdf
    }
  }
  if (activeRegAccountId) {
    const personaName =
      loginUsersAccount && loginUsersAccount.accountId === activeRegAccountId
        ? loginUsersAccount.personaName
        : '';
    activeSteamAccount = { accountId: activeRegAccountId, personaName, source: 'registry' };
  } else if (loginUsersAccount) {
    activeSteamAccount = {
      accountId: loginUsersAccount.accountId,
      personaName: loginUsersAccount.personaName,
      source: 'loginusers',
    };
  }

  cachedSteamEnv = {
    steamPath: primarySteamRoot,
    workshopDir: workshopDirs[0] || '',
    workshopDirs,
    wallpaperEngineExe,
    wallpaperEngineConfigPath,
    activeSteamAccount,
  };
  return cachedSteamEnv;
}

let currentScan = null;
let scannedKey = '';

function scanWallpapers(refresh = true) {
  const { workshopDir, workshopScope } = config;
  const key = JSON.stringify([workshopDir, workshopScope]);
  if (!refresh && currentScan?.key === key) return currentScan.promise;
  if (!refresh && !currentScan && scannedKey === key) return Promise.resolve(buildWallpaperListing(wallpaperList, config, lastScanInfo));
  const previous = currentScan?.promise || Promise.resolve();
  const scan = { key };
  scan.promise = previous.catch(() => {}).then(async () => {
    const result = await scanLibrary(workshopDir, workshopScope);
    scannedKey = key;
    return result;
  }).finally(() => { if (currentScan === scan) currentScan = null; });
  currentScan = scan;
  return scan.promise;
}

async function scanLibrary(workshopDir, workshopScope) {
  const steamEnv = await detectSteamEnv(true);
  let targetWorkshopDirs = [];
  if (workshopDir && (await dirExists(workshopDir))) {
    targetWorkshopDirs = [workshopDir];
  } else {
    targetWorkshopDirs = steamEnv.workshopDirs || [];
  }

  let winUsername = '';
  try {
    winUsername = os.userInfo().username || '';
  } catch {
    winUsername = process.env.USERNAME || '';
  }

  const result = await scanWallpapersFromDisk({
    customDir: CUSTOM_DIR,
    customThumbsDir: CUSTOM_THUMBS_DIR,
    workshopDirs: targetWorkshopDirs,
    workshopScope,
    activeSteamAccount: steamEnv.activeSteamAccount,
    wallpaperEngineConfigPath: steamEnv.wallpaperEngineConfigPath,
    winUsername,
  });

  wallpaperList = result.items;
  wallpaperMap = result.map;
  lastScanInfo = result.scanInfo;
  return buildWallpaperListing(wallpaperList, config, lastScanInfo);
}

function runGuardAction(action = 'status') {
  return new Promise((resolve) => {
    if (process.platform !== 'win32' || !fs.existsSync(APPLY_GUARD_PS1)) {
      return resolve({ ok: false, enabled: false, running: false, error: 'Guard script unavailable' });
    }
    const psArgs = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', APPLY_GUARD_PS1];
    if (action === 'enable') psArgs.push('-Enable', '-SkipInitialRunning');
    else if (action === 'disable') psArgs.push('-Disable');
    else psArgs.push('-Status');

    execFile('powershell.exe', psArgs, { windowsHide: true, timeout: 15000 }, (err, stdout, stderr) => {
      if (err) {
        return resolve({ ok: false, enabled: false, running: false, error: (stderr || err.message || 'Guard command failed').trim() });
      }
      try {
        const line = String(stdout || '').trim().split(/\r?\n/).filter(Boolean).pop() || '{}';
        const parsed = JSON.parse(line);
        resolve({
          ok: true,
          enabled: Boolean(parsed.enabled),
          running: Boolean(parsed.running),
          pid: Number(parsed.pid) || 0,
        });
      } catch {
        resolve({ ok: false, enabled: false, running: false, error: 'Invalid guard status output' });
      }
    });
  });
}

async function scanSplash() {
  const files = [];
  try {
    await fsp.mkdir(SPLASH_DIR, { recursive: true });
    const entries = await fsp.readdir(SPLASH_DIR, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (SPLASH_VIDEO_EXTS.has(ext)) {
        files.push(entry.name);
      }
    }
    files.sort((a, b) => a.localeCompare(b, 'zh-CN'));
  } catch {
    // ignore
  }
  let activeFile = '';
  if (config.splashFile && files.includes(config.splashFile)) {
    activeFile = config.splashFile;
  } else if (files.length > 0) {
    activeFile = files[0];
  }
  return {
    enabled: config.splashEnabled,
    muted: config.splashMuted,
    volume: config.splashVolume,
    activeFile,
    files,
  };
}

// ============================================================================
// CDP Auto-Injector Manager
// ============================================================================
class CdpSession {
  constructor(target) {
    this.targetId = target.id;
    this.title = target.title || '';
    this.url = target.url || '';
    this.wsUrl = target.webSocketDebuggerUrl;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.injected = false;
    this.ready = false;
    this.closed = false;
    this.inFlight = false;
    this.lastBoundsSync = 0;
  }

  connect() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;
      const timer = setTimeout(() => {
        if (!this.closed) {
          ws.close();
          reject(new Error('CDP connect timeout'));
        }
      }, 3000);

      ws.addEventListener('open', () => {
        clearTimeout(timer);
        resolve();
      });

      ws.addEventListener('message', (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.id && this.pending.has(msg.id)) {
            const p = this.pending.get(msg.id);
            this.pending.delete(msg.id);
            clearTimeout(p.timer);
            if (msg.error) p.reject(new Error(msg.error.message || 'CDP error'));
            else p.resolve(msg.result);
          }
        } catch {
          // ignore malformed messages
        }
      });

      ws.addEventListener('close', () => {
        clearTimeout(timer);
        this.closed = true;
        for (const p of this.pending.values()) {
          clearTimeout(p.timer);
          p.reject(new Error('WebSocket closed'));
        }
        this.pending.clear();
        if (attachedTargets.get(this.targetId) === this) attachedTargets.delete(this.targetId);
      });

      ws.addEventListener('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        return reject(new Error('WebSocket not open'));
      }
      const id = this.nextId++;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout: ${method}`));
      }, 4000);
      this.pending.set(id, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async probePage() {
    const res = await this.send('Runtime.evaluate', {
      expression: `(() => {
        const dpr = window.devicePixelRatio || 1;
        const left = Math.round(window.screenX + Math.max(0, (window.outerWidth - window.innerWidth) / 2));
        const top = Math.round(window.screenY);
        const width = Math.round(window.innerWidth);
        const height = Math.round(window.innerHeight);
        return {
          rs: document.readyState,
          loaded: Boolean(window.__AGY_WP_LOADED__),
          ver: window.__AGY_WP_VERSION__ || 0,
          ubVer: window.__AGY_USAGE_BAR_VER__ || 0,
          ubSession: window.__AGY_USAGE_BAR_SESSION__ || '',
          hasHost: Boolean(document.getElementById('agy-wp-host')),
          session: window.__AGY_WP_SESSION__,
          hasContent: ${this.ready ? 'true' : "Boolean(document.body?.innerText?.trim())"},
          bounds: { left, top, width, height },
          physicalBounds: {
            left: Math.round(left * dpr),
            top: Math.round(top * dpr),
            width: Math.round(width * dpr),
            height: Math.round(height * dpr)
          }
        };
      })()`,
      returnByValue: true,
    });
    return res && res.result ? res.result.value : null;
  }

  async ensureInjectedAndReady() {
    if (this.closed || this.inFlight || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.inFlight = true;
    try {
      let v = null;
      try {
        v = await this.probePage();
      } catch {
        // runtime might not be enabled yet
      }

      if (!v || v.rs === 'loading') {
        this.ready = this.injected = false;
        return;
      }
      const usageOnly = config.appMode === 'usage-only';
      const needWp = !usageOnly && (!v.loaded || !v.hasHost || v.ver !== INJECT_VERSION || v.session !== CLIENT_SESSION);
      const needTeardownWp = usageOnly && (v.loaded || v.hasHost);
      const needUb = v.ubVer !== USAGE_BAR_INJECT_VERSION || v.ubSession !== CLIENT_SESSION;
      if (needTeardownWp) {
        await this.send('Page.enable');
        await this.send('Runtime.enable');
        await this.send('Runtime.evaluate', {
          expression: `if (window === window.top && location.href === ${JSON.stringify(this.url)}) {
            if (typeof window.__AGY_WP_TEARDOWN__ === 'function') {
              try { window.__AGY_WP_TEARDOWN__(); } catch {}
            }
          }`,
        });
      }
      if (needWp) {
        this.ready = this.injected = false;
        await this.send('Page.enable');
        await this.send('Runtime.enable');
        await this.send('Page.setBypassCSP', { enabled: true });
        const clientSrc = await fsp.readFile(CLIENT_INJECT_PATH, 'utf8');
        const boot = { serverUrl: `http://127.0.0.1:${config.serverPort}`, apiToken: API_TOKEN, session: CLIENT_SESSION, version: APP_VERSION, config };
        // Bind only the currently verified top-level document, with fresh settings on each navigation.
        const payload = `if (window === window.top && location.href === ${JSON.stringify(this.url)}) {
          window.__AGY_WP_BOOTSTRAP__ = ${JSON.stringify(boot)};
          ${clientSrc}
        }`;
        const result = await this.send('Runtime.evaluate', { expression: payload });
        if (result.exceptionDetails) throw new Error(result.exceptionDetails.text || 'Wallpaper UI initialization failed');
      }
      if (needWp || needUb || needTeardownWp) {
        try {
          if (!needWp) {
            await this.send('Page.enable');
            await this.send('Runtime.enable');
            await this.send('Page.setBypassCSP', { enabled: true });
          }
          const usageBarSrc = await fsp.readFile(USAGE_BAR_INJECT_PATH, 'utf8');
          const ubBoot = { serverUrl: `http://127.0.0.1:${config.serverPort}`, apiToken: API_TOKEN, session: CLIENT_SESSION, version: APP_VERSION, config };
          const ubPayload = `if (window === window.top && location.href === ${JSON.stringify(this.url)}) {
            if (!window.__AGY_WP_BOOTSTRAP__) window.__AGY_WP_BOOTSTRAP__ = ${JSON.stringify(ubBoot)};
            else {
              window.__AGY_WP_BOOTSTRAP__.serverUrl = ${JSON.stringify(ubBoot.serverUrl)};
              window.__AGY_WP_BOOTSTRAP__.apiToken = ${JSON.stringify(API_TOKEN)};
              window.__AGY_WP_BOOTSTRAP__.session = ${JSON.stringify(CLIENT_SESSION)};
              window.__AGY_WP_BOOTSTRAP__.version = ${JSON.stringify(APP_VERSION)};
              window.__AGY_WP_BOOTSTRAP__.config = ${JSON.stringify(config)};
            }
            ${usageBarSrc}
          }`;
          const ubRes = await this.send('Runtime.evaluate', { expression: ubPayload });
          if (ubRes.exceptionDetails) {
            logError(`Usage status bar injection error: ${ubRes.exceptionDetails.text || 'unknown'}`);
          }
        } catch (ubErr) {
          logError(`Usage status bar injection failed: ${ubErr.message}`);
        }
      }
      if (needWp || needUb || needTeardownWp) {
        v = await this.probePage();
      }

      this.injected = usageOnly
        ? Boolean(v?.ubVer === USAGE_BAR_INJECT_VERSION && v.ubSession === CLIENT_SESSION)
        : Boolean(v?.hasHost && v.session === CLIENT_SESSION && v.ver === INJECT_VERSION);
      this.ready = Boolean(this.injected && v.rs === 'complete' && v.hasContent);
      if (this.ready) {
        if (v.bounds && v.bounds.width >= 400 && v.bounds.height >= 300) {
          const cur = config.windowBounds;
          const curP = config.physicalBounds;
          const pb = v.physicalBounds || curP;
          const diff =
            !cur ||
            Math.abs(v.bounds.left - cur.left) >= 2 ||
            Math.abs(v.bounds.top - cur.top) >= 2 ||
            Math.abs(v.bounds.width - cur.width) >= 2 ||
            Math.abs(v.bounds.height - cur.height) >= 2 ||
            (pb && (
              !curP ||
              Math.abs(pb.left - curP.left) >= 2 ||
              Math.abs(pb.top - curP.top) >= 2 ||
              Math.abs(pb.width - curP.width) >= 2 ||
              Math.abs(pb.height - curP.height) >= 2
            ));
          const now = Date.now();
          if (diff && now - this.lastBoundsSync > 1500) {
            this.lastBoundsSync = now;
            await saveConfig({ ...config, windowBounds: v.bounds, physicalBounds: pb || null }).catch(() => {});
          }
        }
      }
    } catch (err) {
      logError(`ensureInjectedAndReady failed (${this.url}): ${err.message}`);
    } finally {
      this.inFlight = false;
    }
  }

  async pushConfig(nextCfg) {
    if (!this.injected || this.closed || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    try {
      await this.send('Runtime.evaluate', {
        expression: `if (location.href === ${JSON.stringify(this.url)} && (window.__AGY_WP_SESSION__ === ${JSON.stringify(CLIENT_SESSION)} || window.__AGY_USAGE_BAR_SESSION__ === ${JSON.stringify(CLIENT_SESSION)})) {
          window.__AGY_WP_APPLY__?.(${JSON.stringify(nextCfg)});
          window.__AGY_USAGE_BAR_APPLY__?.(${JSON.stringify(nextCfg)});
        }`,
        awaitPromise: false,
      });
    } catch {
      // ignore push errors on closing targets
    }
  }
}

const attachedTargets = new Map();
let cdpPolling = false;
let lastForeignCdpLogAt = 0;

async function fetchJsonWithTimeout(url, timeoutMs = 1200) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, { signal: controller.signal });
    if (!resp.ok) return null;
    return await resp.json();
  } finally {
    clearTimeout(timer);
  }
}

async function pollCdp() {
  if (cdpPolling) return;
  cdpPolling = true;
  try {
    // Verify the CDP port belongs to Antigravity/Electron before attaching (prevents injecting into Chrome/Cursor)
    const ver = await fetchJsonWithTimeout(`http://127.0.0.1:${config.cdpPort}/json/version`, 1000);
    if (!ver) return;
    if (!isAntigravityCdpVersion(ver)) {
      const now = Date.now();
      if (now - lastForeignCdpLogAt > 30000) {
        lastForeignCdpLogAt = now;
        logError(`Skipped non-Antigravity CDP endpoint on port ${config.cdpPort}: ${ver.Browser || ''} / ${ver['User-Agent'] || ''}`);
      }
      return;
    }

    const targets = await fetchJsonWithTimeout(`http://127.0.0.1:${config.cdpPort}/json/list`, 1200);
    const validTargets = Array.isArray(targets) ? targets.filter(isMainAntigravityPage) : [];

    const validIds = new Set(validTargets.map(t => t.id));
    for (const [id, session] of attachedTargets) {
      if (!validIds.has(id)) {
        session.ws?.close();
        attachedTargets.delete(id);
      }
    }
    for (const t of validTargets) {
      if (attachedTargets.has(t.id)) {
        const existing = attachedTargets.get(t.id);
        if (existing.url !== t.url) {
          existing.url = t.url;
          existing.ready = existing.injected = false;
        }
        existing.title = t.title || existing.title;
        existing.ensureInjectedAndReady();
        continue;
      }
      const session = new CdpSession(t);
      attachedTargets.set(t.id, session);
      session.connect()
        .then(() => session.ensureInjectedAndReady())
        .catch((err) => {
          logError(`CDP connect failed (${t.url}): ${err.message}`);
          if (attachedTargets.get(t.id) === session) attachedTargets.delete(t.id);
        });
    }
  } catch {
    // CDP not up yet
  } finally {
    cdpPolling = false;
  }
}

async function broadcastConfig(nextCfg) {
  const tasks = [];
  for (const session of attachedTargets.values()) {
    tasks.push(session.pushConfig(nextCfg));
  }
  await Promise.allSettled(tasks);
}

// ============================================================================
// HTTP Helpers & File Range Streaming
// ============================================================================
function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Agy-Token',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

async function readRequestBody(req, maxBytes = 256 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      throw new Error('Payload too large');
    }
    chunks.push(chunk);
  }
  const str = Buffer.concat(chunks).toString('utf8');
  return str ? JSON.parse(str) : {};
}

async function serveFile(req, res, filePath, cacheControl = 'no-store') {
  let stat;
  try {
    stat = await fsp.stat(filePath);
    if (!stat.isFile()) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
  } catch {
    res.writeHead(404);
    res.end('Not found');
    return;
  }

  const total = stat.size;
  const contentType = getMime(filePath);
  const commonHeaders = {
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': cacheControl,
  };

  const rangeHeader = req.headers.range;
  if (rangeHeader) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
    if (!match) {
      res.writeHead(416, { ...commonHeaders, 'Content-Range': `bytes */${total}` });
      res.end();
      return;
    }
    let start = match[1] ? Number(match[1]) : 0;
    let end = match[2] ? Number(match[2]) : total - 1;
    if (!match[1] && match[2]) {
      const suffixLen = Number(match[2]);
      start = Math.max(0, total - suffixLen);
      end = total - 1;
    }
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end >= total || start > end) {
      res.writeHead(416, { ...commonHeaders, 'Content-Range': `bytes */${total}` });
      res.end();
      return;
    }
    res.writeHead(206, {
      ...commonHeaders,
      'Content-Range': `bytes ${start}-${end}/${total}`,
      'Content-Length': end - start + 1,
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    const stream = fs.createReadStream(filePath, { start, end });
    stream.on('error', () => { try { res.destroy(); } catch {} });
    res.on('close', () => { try { stream.destroy(); } catch {} });
    stream.pipe(res);
    return;
  }

  res.writeHead(200, {
    ...commonHeaders,
    'Content-Length': total,
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const stream = fs.createReadStream(filePath);
  stream.on('error', () => { try { res.destroy(); } catch {} });
  res.on('close', () => { try { stream.destroy(); } catch {} });
  stream.pipe(res);
}

// ============================================================================
// Scene Wallpaper Recording Manager (Scheme A: WE playInWindow + FFmpeg xfade)
// ============================================================================
let sceneJob = {
  active: false,
  id: '',
  workshopId: '',
  title: '',
  stage: 'idle',
  progress: 0,
  message: '',
  error: '',
  resultId: '',
  outputFileName: '',
  statusFile: '',
  tempDir: '',
  recordTimeSlots: true,
  child: null,
  autoApply: true,
};

function sanitizeSceneFileTitle(title, fallback) {
  const cleaned = String(title || '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 42)
    .trim();
  return cleaned || String(fallback || 'scene');
}

async function readSceneJobStatus(job = sceneJob) {
  const statusFile = job.statusFile;
  if (statusFile && job.active && job.stage !== 'cancelled') {
    try {
      const data = await readJsonBomSafe(statusFile);
      if (data && job.active && job.statusFile === statusFile && job.stage !== 'cancelled') {
        job.stage = data.stage || job.stage;
        job.progress = Number.isFinite(Number(data.progress)) ? Number(data.progress) : job.progress;
        job.message = data.message || job.message;
        if (data.error) job.error = data.error;
      }
    } catch {
      // status file might be mid-write or not yet created
    }
  }
  return {
    ok: true,
    active: job.active,
    id: job.id,
    title: job.title,
    stage: job.stage,
    progress: job.progress,
    message: job.message,
    error: job.error,
    resultId: job.resultId,
  };
}

let sceneStarting = false;

async function startSceneRecord({ id, duration = 14, autoApply = true, cleanHud = true, recordTimeSlots = true }) {
  if (sceneStarting || sceneJob.active) {
    return {
      status: 409,
      payload: { ok: false, error: `正在录制「${sceneJob.title || '场景壁纸'}」，请稍候或先取消。` },
    };
  }

  const item = wallpaperMap.get(String(id || ''));
  if (!item || item.kind !== 'scene' || !item.projectJsonPath || isBlockedByContentFilter(item, config.hideAdult)) {
    return {
      status: 404,
      payload: { ok: false, error: '未找到对应的场景壁纸。' },
    };
  }

  const dur = Math.round(clamp(duration, 8, 30, 14));
  const safeTitle = sanitizeSceneFileTitle(item.title, item.workshopId);
  const baseName = `Scene_${item.workshopId}_${safeTitle}`;
  const fileName = `${baseName}.mp4`;
  const bundleName = `${baseName}.timevar`;
  const outputMp4 = path.join(CUSTOM_DIR, fileName);
  const bundleDir = path.join(CUSTOM_DIR, bundleName);
  const thumbDest = path.join(CUSTOM_THUMBS_DIR, `${baseName}.jpg`);
  const stamp = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const statusFile = path.join(os.tmpdir(), `agy_scene_status_${stamp}.json`);
  const tempDir = path.join(os.tmpdir(), `agy_scene_rec_${stamp}`);
  const wantTimeSlots = recordTimeSlots !== false;

  sceneStarting = true;
  try {
    await saveSceneRating(CUSTOM_DIR, item.workshopId, item);
    await fsp.mkdir(CUSTOM_THUMBS_DIR, { recursive: true });
  } finally {
    sceneStarting = false;
  }

  const psArgs = [
    '-NoProfile',
    '-ExecutionPolicy', 'Bypass',
    '-WindowStyle', 'Hidden',
    '-File', RECORD_SCENE_PS1,
    '-ProjectJson', item.projectJsonPath,
    '-OutputMp4', outputMp4,
    '-ThumbSource', item.previewPath || '',
    '-ThumbDest', thumbDest,
    '-DurationSec', String(dur),
    '-Width', '1920',
    '-Height', '1080',
    '-Fps', '30',
    '-CleanHud', cleanHud === false ? 'false' : 'true',
    '-RecordTimeSlots', wantTimeSlots ? 'true' : 'false',
    '-Title', item.title,
    '-StatusFile', statusFile,
    '-TempDir', tempDir,
  ];

  const child = spawn('powershell.exe', psArgs, {
    windowsHide: true,
    stdio: ['ignore', 'ignore', 'pipe'],
  });

  let stderrBuf = '';
  child.stderr.on('data', (chunk) => {
    stderrBuf += chunk.toString('utf8');
    if (stderrBuf.length > 4000) stderrBuf = stderrBuf.slice(-4000);
  });

  sceneJob = {
    active: true,
    id: item.id,
    workshopId: item.workshopId,
    title: item.title,
    stage: 'init',
    progress: 5,
    message: '正在准备录制场景壁纸...',
    error: '',
    resultId: '',
    outputFileName: fileName,
    statusFile,
    tempDir,
    recordTimeSlots: wantTimeSlots,
    child,
    autoApply: autoApply !== false,
  };

  const job = sceneJob;
  child.once('error', err => { stderrBuf = err.message; });
  child.once('close', async (code) => {
    job.child = null;
    try {
      if (job.cancelCleanup) await job.cancelCleanup;
      if (job.stage === 'cancelled') return;
      await readSceneJobStatus(job);
      job.statusFile = '';
      const hasBundle = await dirExists(bundleDir);
      const hasMp4 = await fileExists(outputMp4);
      if (code !== 0 || (!hasBundle && !hasMp4)) {
        throw new Error(job.error || stderrBuf.trim().split(/\r?\n/).filter(Boolean).pop() || `录制进程异常退出（代码 ${code}）`);
      }
      const useBundle = hasBundle && (job.recordTimeSlots || !hasMp4);
      if (!useBundle && hasBundle) await fsp.rm(bundleDir, { recursive: true, force: true });
      await scanWallpapers();
      const createdId = useBundle
        ? ('timevar:' + Buffer.from(bundleName, 'utf8').toString('base64url'))
        : ('custom:' + Buffer.from(fileName, 'utf8').toString('base64url'));
      job.stage = 'done';
      job.progress = 100;
      job.resultId = createdId;
      job.error = '';
      job.message = useBundle
        ? `「${job.title}」全天候时段录制完成，已自动入库！`
        : `「${job.title}」录制完成，已自动入库！`;
      if (job.autoApply) {
        try {
          await saveConfig({ ...config, enabled: true, selectedId: createdId, timeSlotOverride: 'auto' });
          await broadcastConfig(config);
        } catch (err) {
          logError(`Auto-apply recorded scene failed: ${err.message}`);
        }
      }
    } catch (err) {
      job.stage = 'error';
      job.progress = 0;
      job.error = err.message;
      job.message = '录制失败';
      logError(`Scene record failed (${job.id}): ${err.message}`);
    } finally {
      job.active = false;
      job.statusFile = '';
      job.tempDir = '';
      removePathWithRetry(statusFile);
      removePathWithRetry(`${statusFile}.tmp`);
      removePathWithRetry(tempDir, true);
    }
  });

  return {
    status: 200,
    payload: {
      ok: true,
      active: true,
      id: item.id,
      title: item.title,
      stage: 'init',
      progress: 5,
      message: sceneJob.message,
    },
  };
}

async function cancelSceneRecord() {
  const job = sceneJob;
  const child = job.child;
  if (job.cancelCleanup) {
    await job.cancelCleanup;
    return { ok: true, cancelled: true };
  }
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) {
    return { ok: true, cancelled: false };
  }

  job.stage = 'cancelled';
  job.message = '已取消录制';
  job.progress = 0;
  job.error = '';
  job.cancelCleanup = (async () => {
    await new Promise((resolve, reject) => {
      execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, err => {
        if (err && job.child && child.exitCode === null && child.signalCode === null) reject(err);
        else resolve();
      });
    });
    const { wallpaperEngineExe } = await detectSteamEnv();
    if (wallpaperEngineExe) {
      await new Promise(resolve => execFile(wallpaperEngineExe,
        ['-control', 'closeWallpaper', '-playInWindow', 'AGY_SCENE_REC'],
        { windowsHide: true, timeout: 5000 }, resolve));
    }
  })();
  try {
    await job.cancelCleanup;
  } catch (err) {
    job.cancelCleanup = null;
    job.stage = 'recording';
    job.message = '未能取消录制，请重试。';
    throw err;
  }
  if (child.exitCode === null && child.signalCode === null) {
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 1500);
      child.once('close', () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }
  job.active = false;
  return { ok: true, cancelled: true };
}

// ============================================================================
// HTTP Server
// ============================================================================
const server = http.createServer(async (req, res) => {
  try {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, X-Agy-Token',
      });
      res.end();
      return;
    }

    const reqUrl = new URL(req.url, `http://127.0.0.1:${config.serverPort}`);
    const pathname = reqUrl.pathname;

    // Public minimal health & readiness checks (used by launch.ps1 & splash.ps1)
    if (req.method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, { ok: true, app: 'antigravity-wallpaper', appMode: config.appMode, pid: process.pid, version: APP_VERSION });
    }

    if (req.method === 'GET' && pathname === '/api/ready') {
      const sessions = [...attachedTargets.values()];
      const cdpConnected = sessions.length > 0;
      const injected = sessions.some((s) => s.injected);
      const ready = sessions.some((s) => s.ready);
      return sendJson(res, 200, {
        ok: true,
        cdpConnected,
        injected,
        ready,
      });
    }

    // Authenticated API endpoints (prevent arbitrary websites from reading local wallpaper library or config)
    if (req.method === 'GET' && pathname === '/api/config') {
      if (!isAuthorizedRequest(req, reqUrl, API_TOKEN, false)) {
        return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      }
      return sendJson(res, 200, config);
    }

    if (req.method === 'POST' && pathname === '/api/config') {
      if (!isAuthorizedRequest(req, reqUrl, API_TOKEN, false)) {
        return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      }
      const patch = await readRequestBody(req);
      const prevScope = config.workshopScope;
      const prevWorkshopDir = config.workshopDir;
      const prevAppMode = config.appMode;
      const next = { ...config };
      for (const [k, v] of Object.entries(patch || {})) {
        if (!ALLOWED_CONFIG_KEYS.has(k)) continue;
        if (k === 'usageBar' && v && typeof v === 'object' && !Array.isArray(v)) {
          next.usageBar = { ...(config.usageBar || {}), ...v };
        } else {
          next[k] = v;
        }
      }
      if (prevAppMode !== 'usage-only' && next.appMode === 'usage-only') {
        next.usageBar = { ...(next.usageBar || {}), enabled: true };
      }
      const saved = await saveConfig(next);
      if (saved.appMode !== 'usage-only' && (saved.workshopScope !== prevScope || saved.workshopDir !== prevWorkshopDir || prevAppMode === 'usage-only')) {
        await scanWallpapers(false);
      }
      if (saved.appMode !== prevAppMode) {
        await Promise.all([...attachedTargets.values()].map((s) => s.ensureInjectedAndReady()));
      }
      await broadcastConfig(config);
      return sendJson(res, 200, config);
    }

    if (req.method === 'GET' && pathname === '/api/wallpapers') {
      if (!isAuthorizedRequest(req, reqUrl, API_TOKEN, false)) {
        return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      }
      const result = await scanWallpapers(reqUrl.searchParams.get('refresh') === '1');
      return sendJson(res, 200, result);
    }

    if (req.method === 'GET' && pathname === '/api/scene/status') {
      if (!isAuthorizedRequest(req, reqUrl, API_TOKEN, false)) {
        return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      }
      return sendJson(res, 200, await readSceneJobStatus());
    }

    if (req.method === 'POST' && pathname === '/api/scene/record') {
      if (!isAuthorizedRequest(req, reqUrl, API_TOKEN, false)) {
        return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      }
      const body = await readRequestBody(req);
      const result = await startSceneRecord(body || {});
      return sendJson(res, result.status || 200, result.payload);
    }

    if (req.method === 'POST' && pathname === '/api/scene/cancel') {
      if (!isAuthorizedRequest(req, reqUrl, API_TOKEN, false)) {
        return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      }
      const result = await cancelSceneRecord();
      return sendJson(res, 200, result);
    }

    if (req.method === 'GET' && pathname === '/api/splash') {
      if (!isAuthorizedRequest(req, reqUrl, API_TOKEN, false)) {
        return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      }
      const info = await scanSplash();
      return sendJson(res, 200, info);
    }

    if (req.method === 'GET' && pathname === '/api/update') {
      if (!isAuthorizedRequest(req, reqUrl, API_TOKEN, false)) {
        return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      }
      const force = reqUrl.searchParams.get('force') === '1';
      const info = await updateChecker.check({ enabled: config.checkUpdates !== false, force });
      return sendJson(res, 200, { ok: true, ...info });
    }

    if (req.method === 'POST' && pathname === '/api/usage/snapshot') {
      if (!isAuthorizedRequest(req, reqUrl, API_TOKEN, false)) {
        return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      }
      const body = await readRequestBody(req);
      const snapshot = await usageBarService.collectSnapshot(body || {});
      return sendJson(res, 200, { ok: true, snapshot });
    }

    if (req.method === 'POST' && pathname === '/api/usage/login') {
      if (!isAuthorizedRequest(req, reqUrl, API_TOKEN, false)) {
        return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      }
      const body = await readRequestBody(req);
      const snapshot = await usageBarService.startInteractiveLogin(body || {});
      return sendJson(res, 200, { ok: true, snapshot });
    }

    if (req.method === 'POST' && pathname === '/api/usage/submit-code') {
      if (!isAuthorizedRequest(req, reqUrl, API_TOKEN, false)) {
        return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      }
      const body = await readRequestBody(req);
      const result = await usageBarService.submitAuthCode(body || {});
      const { submitted, ...snapshot } = result;
      return sendJson(res, 200, { ok: true, submitted: Boolean(submitted), snapshot });
    }

    if (req.method === 'POST' && pathname === '/api/usage/cancel-login') {
      if (!isAuthorizedRequest(req, reqUrl, API_TOKEN, false)) {
        return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      }
      const body = await readRequestBody(req);
      const snapshot = await usageBarService.cancelInteractiveLogin(body || {});
      return sendJson(res, 200, { ok: true, snapshot });
    }

    if (req.method === 'POST' && pathname === '/api/usage/install-agy') {
      if (!isAuthorizedRequest(req, reqUrl, API_TOKEN, false)) {
        return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      }
      const body = await readRequestBody(req);
      const snapshot = await usageBarService.startInstallAgy(body || {});
      return sendJson(res, 200, { ok: true, snapshot });
    }

    if (req.method === 'GET' && pathname === '/api/guard') {
      if (!isAuthorizedRequest(req, reqUrl, API_TOKEN, false)) {
        return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      }
      const info = await runGuardAction('status');
      return sendJson(res, info.ok ? 200 : 500, info);
    }

    if (req.method === 'POST' && pathname === '/api/guard') {
      if (!isAuthorizedRequest(req, reqUrl, API_TOKEN, false)) {
        return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      }
      const body = await readRequestBody(req);
      const wantEnable = Boolean(body && body.enabled);
      const info = await runGuardAction(wantEnable ? 'enable' : 'disable');
      return sendJson(res, info.ok ? 200 : 500, info);
    }

    if (req.method === 'POST' && pathname === '/api/splash/preview') {
      if (!isAuthorizedRequest(req, reqUrl, API_TOKEN, false)) {
        return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      }
      const child = spawn(
        'powershell.exe',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-STA', '-File', SPLASH_PS1, '-Preview'],
        { detached: true, stdio: 'ignore' }
      );
      child.unref();
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === 'POST' && pathname === '/api/open-folder') {
      if (!isAuthorizedRequest(req, reqUrl, API_TOKEN, false)) {
        return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      }
      const body = await readRequestBody(req);
      const targetDir = body.target === 'splash' ? SPLASH_DIR : (body.target === 'custom' ? CUSTOM_DIR : null);
      if (!targetDir) {
        return sendJson(res, 400, { ok: false, error: 'Invalid folder target' });
      }
      await fsp.mkdir(targetDir, { recursive: true });
      const child = spawn('explorer.exe', [targetDir], { detached: true, stdio: 'ignore' });
      child.unref();
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === 'GET' && pathname === '/client-inject.js') {
      if (!isAuthorizedRequest(req, reqUrl, API_TOKEN, true)) {
        res.writeHead(401);
        res.end('Unauthorized');
        return;
      }
      return await serveFile(req, res, CLIENT_INJECT_PATH, 'no-store');
    }

    // Time-varying bundle asset serving: /timevar/:id/:file
    const tvMatch = /^\/timevar\/([^/]+)\/([^/]+)$/.exec(pathname);
    if ((req.method === 'GET' || req.method === 'HEAD') && tvMatch) {
      if (!isAuthorizedRequest(req, reqUrl, API_TOKEN, true)) {
        res.writeHead(401);
        res.end('Unauthorized');
        return;
      }
      const id = decodeURIComponent(tvMatch[1]);
      const file = decodeURIComponent(tvMatch[2]);
      const item = wallpaperMap.get(id);
      if (!item || item.kind !== 'timevar' || isBlockedByContentFilter(item, config.hideAdult)) {
        res.writeHead(404);
        res.end('Timevar bundle not found');
        return;
      }
      const targetPath = path.resolve(item.dir, file);
      if (!isInsideDir(targetPath, item.dir)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      return await serveFile(req, res, targetPath, 'public, max-age=300');
    }

    // Media streaming: /media/:id
    const mediaMatch = /^\/media\/([^/]+)$/.exec(pathname);
    if ((req.method === 'GET' || req.method === 'HEAD') && mediaMatch) {
      if (!isAuthorizedRequest(req, reqUrl, API_TOKEN, true)) {
        res.writeHead(401);
        res.end('Unauthorized');
        return;
      }
      const id = decodeURIComponent(mediaMatch[1]);
      const item = wallpaperMap.get(id);
      if (!item || (item.kind !== 'video' && item.kind !== 'image') || isBlockedByContentFilter(item, config.hideAdult)) {
        res.writeHead(404);
        res.end('Media not found');
        return;
      }
      return await serveFile(req, res, item.filePath, 'public, max-age=300');
    }

    // Thumbnail streaming: /thumb/:id
    const thumbMatch = /^\/thumb\/([^/]+)$/.exec(pathname);
    if ((req.method === 'GET' || req.method === 'HEAD') && thumbMatch) {
      if (!isAuthorizedRequest(req, reqUrl, API_TOKEN, true)) {
        res.writeHead(401);
        res.end('Unauthorized');
        return;
      }
      const id = decodeURIComponent(thumbMatch[1]);
      const item = wallpaperMap.get(id);
      if (!item || !item.previewPath || isBlockedByContentFilter(item, config.hideAdult)) {
        res.writeHead(404);
        res.end('Thumbnail not found');
        return;
      }
      return await serveFile(req, res, item.previewPath, 'public, max-age=3600');
    }

    // Web wallpaper asset serving: /web/:id/* (whitelisted web wallpaper directory)
    const webMatch = /^\/web\/([^/]+)\/(.*)$/.exec(pathname);
    if ((req.method === 'GET' || req.method === 'HEAD') && webMatch) {
      const id = decodeURIComponent(webMatch[1]);
      const rel = decodeURIComponent(webMatch[2] || '');
      const item = wallpaperMap.get(id);
      if (!item || item.kind !== 'web' || isBlockedByContentFilter(item, config.hideAdult)) {
        res.writeHead(404);
        res.end('Web wallpaper not found');
        return;
      }
      const targetPath = rel ? path.resolve(item.dir, rel) : item.filePath;
      if (!isInsideDir(targetPath, item.dir)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      return await serveFile(req, res, targetPath, 'no-store');
    }

    res.writeHead(404);
    res.end('Not found');
  } catch (err) {
    sendJson(res, 500, { ok: false, error: err.message });
  }
});

// ============================================================================
// Watchdog: exits cleanly once Antigravity.exe closes
// ============================================================================
function checkAntigravityRunning() {
  return new Promise((resolve) => {
    execFile('tasklist', ['/FI', 'IMAGENAME eq Antigravity.exe', '/NH'], { windowsHide: true }, (err, stdout) => {
      if (err) return resolve(true);
      resolve(/Antigravity\.exe/i.test(stdout || ''));
    });
  });
}

let cdpTimer = null;
let watchdogTimer = null;
let shortcutRepairTimer = null;
let shortcutRepairInFlight = false;
const shortcutMtimes = new Map();
const startedAt = Date.now();
let sawAntigravity = false;
let missingStreak = 0;

async function snapshotShortcutMtimes() {
  try {
    const manifest = await readJsonBomSafe(SHORTCUT_MANIFEST_PATH);
    if (!manifest || typeof manifest !== 'object') {
      shortcutMtimes.clear();
      return { hasEntries: false, changed: false };
    }
    const entries = Object.values(manifest).filter((e) => e && typeof e.lnk === 'string' && e.lnk);
    if (entries.length === 0) {
      shortcutMtimes.clear();
      return { hasEntries: false, changed: false };
    }
    const currentPaths = new Set();
    let changed = false;
    for (const entry of entries) {
      const lnk = entry.lnk;
      currentPaths.add(lnk);
      const st = await fsp.stat(lnk).catch(() => null);
      const mtime = st ? st.mtimeMs : -1;
      if (shortcutMtimes.has(lnk) && shortcutMtimes.get(lnk) !== mtime && mtime > 0) {
        changed = true;
      }
      shortcutMtimes.set(lnk, mtime);
    }
    for (const oldPath of [...shortcutMtimes.keys()]) {
      if (!currentPaths.has(oldPath)) shortcutMtimes.delete(oldPath);
    }
    return { hasEntries: true, changed };
  } catch {
    return { hasEntries: false, changed: false };
  }
}

async function checkAndRepairShortcuts({ force = false, detached = false } = {}) {
  if (process.platform !== 'win32' || shortcutRepairInFlight) return;
  const { hasEntries, changed } = await snapshotShortcutMtimes();
  if (!hasEntries || (!force && !changed)) return;
  if (!(await fileExists(APPLY_SHORTCUT_PS1))) return;

  const psArgs = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', APPLY_SHORTCUT_PS1, '-Repair'];
  if (detached) {
    try {
      const child = spawn('powershell.exe', psArgs, { windowsHide: true, detached: true, stdio: 'ignore' });
      child.unref();
    } catch {}
    return;
  }

  shortcutRepairInFlight = true;
  try {
    await new Promise((resolve) => {
      execFile('powershell.exe', psArgs, { windowsHide: true, timeout: 15000 }, () => resolve());
    });
    await snapshotShortcutMtimes();
  } finally {
    shortcutRepairInFlight = false;
  }
}

function startLoops() {
  const tickCdp = async () => {
    await pollCdp();
    const anyReady = [...attachedTargets.values()].some((s) => s.ready);
    const interval = anyReady ? 2500 : 400;
    cdpTimer = setTimeout(tickCdp, interval);
  };
  tickCdp();

  if (process.platform === 'win32') {
    setTimeout(() => {
      checkAndRepairShortcuts({ force: true }).catch(() => {});
    }, 4000).unref();
    shortcutRepairTimer = setInterval(() => {
      checkAndRepairShortcuts({ force: false }).catch(() => {});
    }, 15000);
    shortcutRepairTimer.unref();
  }

  if (!noWatchdog) {
    watchdogTimer = setInterval(async () => {
      const running = await checkAntigravityRunning();
      if (running) {
        sawAntigravity = true;
        missingStreak = 0;
        return;
      }
      const elapsed = Date.now() - startedAt;
      if (sawAntigravity) {
        missingStreak++;
        if (missingStreak >= 2) {
          shutdown();
        }
      } else if (elapsed > 45000) {
        shutdown();
      }
    }, 5000);
  }
}

function shutdown() {
  if (cdpTimer) clearTimeout(cdpTimer);
  if (watchdogTimer) clearInterval(watchdogTimer);
  if (shortcutRepairTimer) clearInterval(shortcutRepairTimer);
  checkAndRepairShortcuts({ force: false, detached: true }).catch(() => {});
  if (sceneJob && sceneJob.active) {
    cancelSceneRecord().catch(() => {});
  }
  try { usageBarService.dispose(); } catch {}
  for (const s of attachedTargets.values()) {
    try { s.ws && s.ws.close(); } catch {}
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1000).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

async function checkExistingServer() {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 800);
    const resp = await fetch(`http://127.0.0.1:${config.serverPort}/api/health`, { signal: controller.signal });
    clearTimeout(timer);
    if (resp.ok) {
      const info = await resp.json();
      return info?.ok === true && info.pid > 0 && (info.app === 'antigravity-wallpaper' || (!info.app && info.version === '1.1.0'));
    }
  } catch {
    return false;
  }
  return false;
}

server.on('error', async (err) => {
  if (err && err.code === 'EADDRINUSE') {
    const alive = await checkExistingServer();
    if (alive) {
      process.exit(0);
    }
  }
  console.error(err);
  process.exit(1);
});

await trimLogIfOversized(LOG_PATH);
server.listen(config.serverPort, '127.0.0.1', () => {
  cleanupOrphanTempFiles().catch(err => logError(err.message));
  if (config.appMode !== 'usage-only') {
    scanWallpapers(false).catch(err => logError(`Initial wallpaper scan failed: ${err.message}`));
  }
  if (config.checkUpdates !== false) {
    setTimeout(() => {
      updateChecker.check({ enabled: config.checkUpdates !== false }).catch(() => {});
    }, 3000).unref();
  }
  startLoops();
});
