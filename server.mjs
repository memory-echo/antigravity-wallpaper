import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn, execFile } from 'node:child_process';

if (typeof globalThis.WebSocket !== 'function') {
  console.error('antigravity-wallpaper requires Node.js 22+ (native WebSocket support).');
  process.exit(1);
}

const API_TOKEN = crypto.randomBytes(24).toString('hex');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const CONFIG_PATH = path.join(__dirname, 'config.json');
const CLIENT_INJECT_PATH = path.join(__dirname, 'client-inject.js');
const CUSTOM_DIR = path.join(__dirname, 'custom-wallpapers');
const CUSTOM_THUMBS_DIR = path.join(CUSTOM_DIR, '.thumbs');
const SPLASH_DIR = path.join(__dirname, 'splash');
const SPLASH_PS1 = path.join(__dirname, 'splash.ps1');
const RECORD_SCENE_PS1 = path.join(__dirname, 'record-scene.ps1');
const LOG_PATH = path.join(__dirname, 'server.log');
const NSFW_TITLE_RE = /\b(r-?18|18\+|nsfw|hentai|ecchi|nude|naked|porn|xxx|erotic|lewd|uncensored)\b|成人|里番|色情|露点|无修|禁漫|绅士福利/i;

function logError(msg) {
  const line = `[${new Date().toISOString()}] ${msg}\n`;
  fsp.appendFile(LOG_PATH, line, 'utf8').catch(() => {});
}

const DEFAULT_CONFIG = {
  enabled: true,
  paused: false,
  hideAdult: true,
  selectedId: '',
  timeSlotOverride: 'auto',
  veilOpacity: 0.36,
  sidebarOpacity: 0,
  inputOpacity: 0.56,
  contentOpacity: 0.86,
  blurPx: 14,
  brightness: 1.04,
  saturation: 1.05,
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
};

const ALLOWED_CONFIG_KEYS = new Set([
  'enabled',
  'paused',
  'hideAdult',
  'selectedId',
  'timeSlotOverride',
  'veilOpacity',
  'sidebarOpacity',
  'inputOpacity',
  'contentOpacity',
  'blurPx',
  'brightness',
  'saturation',
  'splashEnabled',
  'splashMuted',
  'splashVolume',
  'splashFile',
  'buttonPos',
  'windowBounds',
  'physicalBounds',
]);

const MEDIA_EXTS = new Set(['.mp4', '.webm', '.mov', '.m4v', '.gif', '.png', '.jpg', '.jpeg', '.webp']);
const VIDEO_EXTS = new Set(['.mp4', '.webm', '.mov', '.m4v']);
const SPLASH_VIDEO_EXTS = new Set(['.mp4', '.wmv', '.mov']);
const PREVIEW_CANDIDATES = ['preview.jpg', 'preview.jpeg', 'preview.png', 'preview.gif', 'preview.webp'];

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

async function readJsonBomSafe(filePath) {
  const raw = await fsp.readFile(filePath, 'utf8');
  const clean = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
  return JSON.parse(clean);
}

async function loadConfig() {
  try {
    const parsed = await readJsonBomSafe(CONFIG_PATH);
    return sanitizeConfig({ ...DEFAULT_CONFIG, ...parsed });
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

function sanitizeConfig(cfg) {
  const out = { ...DEFAULT_CONFIG, ...cfg };
  out.enabled = Boolean(out.enabled);
  out.paused = Boolean(out.paused);
  out.hideAdult = out.hideAdult === undefined ? true : Boolean(out.hideAdult);
  out.selectedId = typeof out.selectedId === 'string' ? out.selectedId : '';
  const validOverrides = new Set(['auto', 'morning', 'day', 'dusk', 'night']);
  out.timeSlotOverride = validOverrides.has(out.timeSlotOverride) ? out.timeSlotOverride : 'auto';
  out.veilOpacity = clamp(out.veilOpacity, 0, 0.9, DEFAULT_CONFIG.veilOpacity);
  out.sidebarOpacity = clamp(out.sidebarOpacity, 0, 0.92, DEFAULT_CONFIG.sidebarOpacity);
  out.inputOpacity = clamp(out.inputOpacity, 0.15, 0.98, DEFAULT_CONFIG.inputOpacity);
  out.contentOpacity = clamp(out.contentOpacity, 0.4, 0.98, DEFAULT_CONFIG.contentOpacity);
  out.blurPx = clamp(out.blurPx, 0, 32, DEFAULT_CONFIG.blurPx);
  out.brightness = clamp(out.brightness, 0.5, 1.5, DEFAULT_CONFIG.brightness);
  out.saturation = clamp(out.saturation, 0.4, 1.6, DEFAULT_CONFIG.saturation);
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
  out.cdpPort = Number.isInteger(Number(out.cdpPort)) ? Number(out.cdpPort) : 9222;
  out.serverPort = cliPort && Number.isInteger(cliPort) ? cliPort : (Number.isInteger(Number(out.serverPort)) ? Number(out.serverPort) : 17823);
  return out;
}

let config = await loadConfig();

async function saveConfig(nextConfig) {
  config = sanitizeConfig(nextConfig);
  await fsp.writeFile(CONFIG_PATH, JSON.stringify(config, null, 2) + '\n', 'utf8');
  return config;
}

// In-memory whitelisted media registry (prevents arbitrary path access)
let wallpaperList = [];
let wallpaperMap = new Map();

function isInsideDir(targetPath, rootDir) {
  const resolvedRoot = path.resolve(rootDir);
  const resolvedTarget = path.resolve(targetPath);
  return resolvedTarget === resolvedRoot || resolvedTarget.startsWith(resolvedRoot + path.sep);
}

async function fileExists(p) {
  try {
    const st = await fsp.stat(p);
    return st.isFile();
  } catch {
    return false;
  }
}

async function dirExists(p) {
  try {
    const st = await fsp.stat(p);
    return st.isDirectory();
  } catch {
    return false;
  }
}

let cachedSteamEnv = null;

function querySteamRegistryPath() {
  return new Promise((resolve) => {
    execFile(
      'reg',
      ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'],
      { windowsHide: true, timeout: 3000 },
      (err, stdout) => {
        if (err || !stdout) return resolve('');
        const match = /SteamPath\s+REG_\w+\s+(.+)/i.exec(stdout);
        resolve(match ? match[1].trim().replace(/\//g, '\\') : '');
      }
    );
  });
}

async function detectSteamEnv(forceRefresh = false) {
  if (cachedSteamEnv && !forceRefresh) return cachedSteamEnv;

  const steamRoots = [];
  const regSteam = await querySteamRegistryPath();
  if (regSteam) {
    steamRoots.push(regSteam);
    const vdfPath = path.join(regSteam, 'steamapps', 'libraryfolders.vdf');
    try {
      const vdf = await fsp.readFile(vdfPath, 'utf8');
      for (const m of vdf.matchAll(/"path"\s+"([^"]+)"/g)) {
        const lib = m[1].replace(/\\\\/g, '\\').trim();
        if (lib) steamRoots.push(lib);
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
    'F:\\SteamLibrary',
  ]) {
    steamRoots.push(fb);
  }

  const seen = new Set();
  let workshopDir = '';
  let wallpaperEngineExe = '';

  for (const root of steamRoots) {
    const norm = root.replace(/[\\/]+$/, '');
    const key = norm.toLowerCase();
    if (!norm || seen.has(key)) continue;
    seen.add(key);

    if (!workshopDir) {
      const ws = path.join(norm, 'steamapps', 'workshop', 'content', '431960');
      if (await dirExists(ws)) workshopDir = ws;
    }
    if (!wallpaperEngineExe) {
      for (const exeName of ['wallpaper64.exe', 'wallpaper32.exe']) {
        const exe = path.join(norm, 'steamapps', 'common', 'wallpaper_engine', exeName);
        if (await fileExists(exe)) {
          wallpaperEngineExe = exe;
          break;
        }
      }
    }
    if (workshopDir && wallpaperEngineExe) break;
  }

  cachedSteamEnv = { workshopDir, wallpaperEngineExe };
  return cachedSteamEnv;
}

function detectSceneTimeSlots(meta) {
  const props = meta && meta.general && meta.general.properties;
  if (!props || typeof props !== 'object') return 0;
  for (const [k, v] of Object.entries(props)) {
    if (!v || typeof v !== 'object' || v.type !== 'combo' || !Array.isArray(v.options)) continue;
    const cleanText = String(v.text || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (!/(时间段选择|时间变化|time\s*of\s*day|time\s*period|day.?night)/i.test(`${k} ${cleanText}`)) continue;
    const keys = new Set();
    for (const opt of v.options) {
      const lbl = String(opt && opt.label ? opt.label : '').replace(/<[^>]+>/g, ' ').trim();
      if (/(渐变|gradient|automatic|自动|auto)/i.test(lbl)) continue;
      if (/(清晨|早晨|黎明|morning|dawn)/i.test(lbl)) keys.add('morning');
      else if (/(白天|正午|日间|\bday\b|daytime)/i.test(lbl)) keys.add('day');
      else if (/(黄昏|傍晚|日落|夕阳|dusk|sunset|evening)/i.test(lbl)) keys.add('dusk');
      else if (/(夜晚|夜间|深夜|黑夜|\bnight\b)/i.test(lbl) && !/lights\s*on/i.test(lbl)) keys.add('night');
    }
    if (keys.size >= 2) return keys.size;
  }
  return 0;
}

async function findPreviewFile(folderPath, declaredPreview) {
  if (declaredPreview && typeof declaredPreview === 'string') {
    const candidate = path.resolve(folderPath, declaredPreview);
    if (isInsideDir(candidate, folderPath) && (await fileExists(candidate))) {
      return candidate;
    }
  }
  for (const name of PREVIEW_CANDIDATES) {
    const candidate = path.join(folderPath, name);
    if (await fileExists(candidate)) {
      return candidate;
    }
  }
  return null;
}

async function findCustomThumb(baseName) {
  for (const ext of ['.jpg', '.jpeg', '.png', '.webp']) {
    const candidate = path.join(CUSTOM_THUMBS_DIR, baseName + ext);
    if (await fileExists(candidate)) {
      return candidate;
    }
  }
  return null;
}

function classifyAdult(meta, title) {
  const rating = typeof meta.contentrating === 'string' ? meta.contentrating.trim().toLowerCase() : '';
  const tags = Array.isArray(meta.tags) ? meta.tags.join(' ') : '';
  if (rating === 'mature' || rating === 'questionable') {
    return { rating, isAdult: true };
  }
  if (NSFW_TITLE_RE.test(`${title} ${tags}`)) {
    return { rating: rating || 'filtered', isAdult: true };
  }
  return { rating, isAdult: false };
}

async function scanWallpapers() {
  const items = [];
  const nextMap = new Map();
  const recordedScenes = new Map();

  // 1. Scan custom-wallpapers/ first (both files and *.timevar multi-slot bundles)
  try {
    await fsp.mkdir(CUSTOM_DIR, { recursive: true });
    const entries = await fsp.readdir(CUSTOM_DIR, { withFileTypes: true });
    // Scan .timevar bundles first so they take precedence over single-clip files for recordedScenes
    for (const entry of entries) {
      if (!entry.isDirectory() || !entry.name.endsWith('.timevar')) continue;
      const bundlePath = path.join(CUSTOM_DIR, entry.name);
      const manifestPath = path.join(bundlePath, 'manifest.json');
      let mf;
      try {
        mf = await readJsonBomSafe(manifestPath);
      } catch {
        continue;
      }
      if (!mf || !Array.isArray(mf.slots) || mf.slots.length === 0) continue;
      const id = 'timevar:' + Buffer.from(entry.name, 'utf8').toString('base64url');
      const validSlots = [];
      for (const s of mf.slots) {
        if (!s || !s.file) continue;
        const fp = path.resolve(bundlePath, s.file);
        if (!isInsideDir(fp, bundlePath) || !(await fileExists(fp))) continue;
        const tp = s.thumb ? path.resolve(bundlePath, s.thumb) : null;
        const hasT = Boolean(tp && isInsideDir(tp, bundlePath) && (await fileExists(tp)));
        validSlots.push({
          key: String(s.key || 'slot'),
          label: String(s.label || s.key || '时段'),
          startHour: Number.isFinite(Number(s.startHour)) ? Number(s.startHour) : 0,
          file: s.file,
          mediaUrl: `/timevar/${encodeURIComponent(id)}/${encodeURIComponent(s.file)}`,
          thumbUrl: hasT ? `/timevar/${encodeURIComponent(id)}/${encodeURIComponent(s.thumb)}` : null,
          thumbPath: hasT ? tp : null,
        });
      }
      if (validSlots.length === 0) continue;
      validSlots.sort((a, b) => a.startHour - b.startHour);
      const prefSlot = validSlots.find((s) => s.key === 'day' && s.thumbPath) || validSlots.find((s) => s.thumbPath) || validSlots[0];
      const wid = mf.workshopId ? String(mf.workshopId) : null;
      if (wid) recordedScenes.set(wid, id);
      const baseTitle = (typeof mf.title === 'string' && mf.title.trim()) ? mf.title.trim() : entry.name.replace(/\.timevar$/i, '');
      const item = {
        id,
        source: 'custom',
        kind: 'timevar',
        title: `${baseTitle}（全天候 ${validSlots.length} 时段）`,
        fileName: entry.name,
        ext: '.timevar',
        rating: 'everyone',
        isAdult: false,
        hasThumb: Boolean(prefSlot && prefSlot.thumbUrl),
        thumbUrl: prefSlot ? prefSlot.thumbUrl : null,
        mediaUrl: validSlots[0].mediaUrl,
        filePath: bundlePath,
        dir: bundlePath,
        previewPath: prefSlot ? prefSlot.thumbPath : null,
        workshopId: wid,
        slots: validSlots.map(({ thumbPath, ...pub }) => pub),
      };
      items.push(item);
      nextMap.set(id, item);
    }

    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (!MEDIA_EXTS.has(ext)) continue;
      const fullPath = path.join(CUSTOM_DIR, entry.name);
      const baseName = path.basename(entry.name, ext);
      const id = 'custom:' + Buffer.from(entry.name, 'utf8').toString('base64url');
      const kind = VIDEO_EXTS.has(ext) ? 'video' : 'image';
      const customThumb = kind === 'image' ? fullPath : await findCustomThumb(baseName);
      const sceneMatch = /^Scene_(\d+)_(.+)$/i.exec(baseName);
      if (sceneMatch && !recordedScenes.has(sceneMatch[1])) {
        recordedScenes.set(sceneMatch[1], id);
      }
      const displayTitle = sceneMatch ? `${sceneMatch[2]}（场景已录）` : baseName;
      const item = {
        id,
        source: 'custom',
        kind,
        title: displayTitle,
        fileName: entry.name,
        ext,
        rating: 'everyone',
        isAdult: false,
        hasThumb: Boolean(customThumb),
        thumbUrl: customThumb ? `/thumb/${encodeURIComponent(id)}` : null,
        mediaUrl: `/media/${encodeURIComponent(id)}`,
        filePath: fullPath,
        dir: CUSTOM_DIR,
        previewPath: customThumb,
        workshopId: sceneMatch ? sceneMatch[1] : null,
      };
      items.push(item);
      nextMap.set(id, item);
    }
  } catch {
    // ignore custom folder errors
  }

  // 2. Scan Steam Workshop Wallpaper Engine folder (only local downloads, no defaultprojects)
  let effectiveWorkshopDir = '';
  if (config.workshopDir && await dirExists(config.workshopDir)) {
    effectiveWorkshopDir = config.workshopDir;
  } else {
    const steamEnv = await detectSteamEnv(true);
    effectiveWorkshopDir = steamEnv.workshopDir || '';
  }

  if (effectiveWorkshopDir) {
    try {
      const entries = await fsp.readdir(effectiveWorkshopDir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const folderPath = path.join(effectiveWorkshopDir, entry.name);
        const pjPath = path.join(folderPath, 'project.json');
        let meta;
        try {
          meta = await readJsonBomSafe(pjPath);
        } catch {
          continue;
        }
        const type = typeof meta.type === 'string' ? meta.type.toLowerCase() : 'unknown';
        if (type !== 'video' && type !== 'web' && type !== 'scene') {
          continue;
        }

        const title = (typeof meta.title === 'string' && meta.title.trim()) ? meta.title.trim() : entry.name;
        const { rating, isAdult } = classifyAdult(meta, title);
        const previewPath = await findPreviewFile(folderPath, meta.preview);
        const id = `we:${entry.name}`;

        if (type === 'scene') {
          const timeSlotCount = detectSceneTimeSlots(meta);
          const item = {
            id,
            workshopId: entry.name,
            source: 'workshop',
            kind: 'scene',
            title,
            fileName: 'project.json',
            ext: '.json',
            rating,
            isAdult,
            hasThumb: Boolean(previewPath),
            thumbUrl: previewPath ? `/thumb/${encodeURIComponent(id)}` : null,
            mediaUrl: null,
            filePath: pjPath,
            projectJsonPath: pjPath,
            dir: folderPath,
            previewPath,
            recordedId: recordedScenes.get(entry.name) || null,
            hasTimeSlots: timeSlotCount >= 2,
            timeSlotCount,
          };
          items.push(item);
          nextMap.set(id, item);
          continue;
        }

        if (!meta.file || typeof meta.file !== 'string') continue;

        const targetFile = path.resolve(folderPath, meta.file);
        if (!isInsideDir(targetFile, folderPath) || !(await fileExists(targetFile))) {
          continue;
        }

        const ext = path.extname(targetFile).toLowerCase();
        if (type === 'video' && !VIDEO_EXTS.has(ext) && ext !== '.gif') {
          continue;
        }

        const item = {
          id,
          workshopId: entry.name,
          source: 'workshop',
          kind: type,
          title,
          fileName: path.basename(targetFile),
          ext,
          rating,
          isAdult,
          hasThumb: Boolean(previewPath),
          thumbUrl: previewPath ? `/thumb/${encodeURIComponent(id)}` : null,
          mediaUrl: type === 'web'
            ? `/web/${encodeURIComponent(id)}/`
            : `/media/${encodeURIComponent(id)}`,
          filePath: targetFile,
          dir: folderPath,
          previewPath,
        };
        items.push(item);
        nextMap.set(id, item);
      }
    } catch {
      // ignore missing workshop folder
    }
  }

  // Sort: custom first (by title), then workshop (by title)
  items.sort((a, b) => {
    if (a.source !== b.source) return a.source === 'custom' ? -1 : 1;
    return a.title.localeCompare(b.title, 'zh-CN');
  });

  wallpaperList = items;
  wallpaperMap = nextMap;
  return getWallpapersResponse();
}

function getWallpapersResponse() {
  const hideAdult = Boolean(config.hideAdult);
  let videoCount = 0;
  let webCount = 0;
  let customCount = 0;
  let sceneCount = 0;
  let hiddenAdultPlayable = 0;
  let hiddenAdultScene = 0;

  const visibleItems = [];
  for (const item of wallpaperList) {
    if (hideAdult && item.isAdult) {
      if (item.kind === 'scene') hiddenAdultScene++;
      else hiddenAdultPlayable++;
      continue;
    }
    visibleItems.push(toPublicItem(item));
    if (item.source === 'custom') customCount++;
    else if (item.kind === 'video') videoCount++;
    else if (item.kind === 'web') webCount++;
    else if (item.kind === 'scene') sceneCount++;
  }

  return {
    items: visibleItems,
    counts: {
      total: customCount + videoCount + webCount,
      video: videoCount,
      web: webCount,
      custom: customCount,
      scene: sceneCount,
      hiddenAdult: hiddenAdultPlayable + hiddenAdultScene,
      hiddenAdultPlayable,
      hiddenAdultScene,
      hideAdult,
    },
  };
}

function toPublicItem(item) {
  return {
    id: item.id,
    workshopId: item.workshopId || null,
    source: item.source,
    kind: item.kind,
    title: item.title,
    fileName: item.fileName,
    ext: item.ext,
    rating: item.rating || '',
    isAdult: Boolean(item.isAdult),
    hasThumb: item.hasThumb,
    thumbUrl: item.thumbUrl,
    mediaUrl: item.mediaUrl,
    recordedId: item.recordedId || null,
    hasTimeSlots: Boolean(item.hasTimeSlots),
    timeSlotCount: item.timeSlotCount || 0,
    slots: item.slots || null,
  };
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
        attachedTargets.delete(this.targetId);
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
          hasHost: Boolean(document.getElementById('agy-wp-host')),
          textLen: document.body ? (document.body.innerText || '').trim().length : 0,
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

      if (!v || !v.loaded || !v.hasHost || v.ver !== 8) {
        await this.send('Page.enable');
        await this.send('Runtime.enable');
        await this.send('Page.setBypassCSP', { enabled: true });

        const clientSrc = await fsp.readFile(CLIENT_INJECT_PATH, 'utf8');
        const bootstrap = {
          serverUrl: `http://127.0.0.1:${config.serverPort}`,
          apiToken: API_TOKEN,
          config,
        };
        const payload = `window.__AGY_WP_BOOTSTRAP__ = ${JSON.stringify(bootstrap)};\n${clientSrc}`;

        await this.send('Page.addScriptToEvaluateOnNewDocument', { source: payload });
        const evalRes = await this.send('Runtime.evaluate', { expression: payload, awaitPromise: false });
        if (evalRes && evalRes.exceptionDetails) {
          logError(`Inject exception on ${this.url}: ${JSON.stringify(evalRes.exceptionDetails)}`);
        }
        this.injected = true;
        await new Promise((r) => setTimeout(r, 200));
        v = await this.probePage().catch(() => null);
      }

      if (v && v.loaded && v.hasHost) {
        this.injected = true;
      }

      if (v && v.rs === 'complete' && v.hasHost && v.textLen > 0) {
        this.ready = true;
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
    if (this.closed || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    try {
      await this.send('Runtime.evaluate', {
        expression: `window.__AGY_WP_APPLY__ && window.__AGY_WP_APPLY__(${JSON.stringify(nextCfg)})`,
        awaitPromise: false,
      });
    } catch {
      // ignore push errors on closing targets
    }
  }
}

const attachedTargets = new Map();
let cdpPolling = false;

function isMainAntigravityPage(t) {
  if (!t || t.type !== 'page' || !t.webSocketDebuggerUrl) return false;
  const u = String(t.url || '');
  if (!u || u === 'about:blank') return false;
  if (u.startsWith('devtools://') || u.startsWith('data:') || u.startsWith('chrome-extension://')) return false;
  return true;
}

async function pollCdp() {
  if (cdpPolling) return;
  cdpPolling = true;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1200);
    const resp = await fetch(`http://127.0.0.1:${config.cdpPort}/json/list`, {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!resp.ok) return;
    const targets = await resp.json();
    const validTargets = Array.isArray(targets) ? targets.filter(isMainAntigravityPage) : [];

    for (const t of validTargets) {
      if (attachedTargets.has(t.id)) {
        const existing = attachedTargets.get(t.id);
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
          attachedTargets.delete(t.id);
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

function isAuthorized(req) {
  const tok = req.headers['x-agy-token'];
  return typeof tok === 'string' && tok === API_TOKEN;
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

async function readSceneJobStatus() {
  if (sceneJob.statusFile) {
    try {
      const data = await readJsonBomSafe(sceneJob.statusFile);
      if (data && typeof data === 'object') {
        if (sceneJob.active || data.stage === 'done' || data.stage === 'error') {
          sceneJob.stage = data.stage || sceneJob.stage;
          sceneJob.progress = Number.isFinite(Number(data.progress)) ? Number(data.progress) : sceneJob.progress;
          sceneJob.message = data.message || sceneJob.message;
          if (data.error) sceneJob.error = data.error;
        }
      }
    } catch {
      // status file might be mid-write or not yet created
    }
  }
  return {
    ok: true,
    active: sceneJob.active,
    id: sceneJob.id,
    title: sceneJob.title,
    stage: sceneJob.stage,
    progress: sceneJob.progress,
    message: sceneJob.message,
    error: sceneJob.error,
    resultId: sceneJob.resultId,
  };
}

async function startSceneRecord({ id, duration = 14, autoApply = true, cleanHud = true, recordTimeSlots = true }) {
  if (sceneJob.active) {
    return {
      status: 409,
      payload: { ok: false, error: `正在录制「${sceneJob.title}」，请稍候或先取消。` },
    };
  }

  const item = wallpaperMap.get(String(id || ''));
  if (!item || item.kind !== 'scene' || !item.projectJsonPath) {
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
  const statusFile = path.join(os.tmpdir(), `agy_scene_status_${Date.now()}.json`);

  await fsp.mkdir(CUSTOM_DIR, { recursive: true });
  await fsp.mkdir(CUSTOM_THUMBS_DIR, { recursive: true });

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
    '-RecordTimeSlots', recordTimeSlots === false ? 'false' : 'true',
    '-Title', item.title,
    '-StatusFile', statusFile,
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
    child,
    autoApply: autoApply !== false,
  };

  child.on('exit', async (code) => {
    const jobRef = sceneJob;
    if (jobRef.child !== child) return;
    jobRef.active = false;
    jobRef.child = null;

    // Read final status from file before cleanup
    await readSceneJobStatus().catch(() => {});

    const hasBundle = await dirExists(bundleDir);
    const hasMp4 = await fileExists(outputMp4);
    if (code === 0 && (hasBundle || hasMp4)) {
      await scanWallpapers();
      const createdId = hasBundle
        ? ('timevar:' + Buffer.from(bundleName, 'utf8').toString('base64url'))
        : ('custom:' + Buffer.from(fileName, 'utf8').toString('base64url'));
      jobRef.stage = 'done';
      jobRef.progress = 100;
      jobRef.resultId = createdId;
      jobRef.error = '';
      jobRef.message = hasBundle
        ? `「${jobRef.title}」全天候时段录制完成，已自动入库！`
        : `「${jobRef.title}」录制完成，已自动入库！`;
      if (jobRef.autoApply) {
        try {
          const saved = await saveConfig({ ...config, enabled: true, selectedId: createdId, timeSlotOverride: 'auto' });
          await broadcastConfig(saved);
        } catch (err) {
          logError(`Auto-apply recorded scene failed: ${err.message}`);
        }
      }
    } else if (jobRef.stage !== 'cancelled') {
      jobRef.stage = 'error';
      jobRef.progress = 0;
      if (!jobRef.error) {
        jobRef.error = stderrBuf.trim().split(/\r?\n/).filter(Boolean).slice(-1)[0] || `录制进程异常退出（代码 ${code}）`;
      }
      jobRef.message = '录制失败';
      logError(`Scene record failed (${jobRef.id}): ${jobRef.error}`);
    }

    const sf = jobRef.statusFile;
    jobRef.statusFile = '';
    if (sf) {
      fsp.unlink(sf).catch(() => {});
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
  const child = sceneJob.child;
  sceneJob.stage = 'cancelled';
  sceneJob.active = false;
  sceneJob.progress = 0;
  sceneJob.message = '已取消录制';
  sceneJob.error = '';

  if (child && child.pid) {
    try {
      execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {});
    } catch {}
  }

  // Always close any leftover WE preview window
  const steamEnv = await detectSteamEnv();
  const wePath = steamEnv.wallpaperEngineExe;
  if (wePath && fs.existsSync(wePath)) {
    try {
      const c = spawn(wePath, ['-control', 'closeWallpaper', '-playInWindow', 'AGY_SCENE_REC'], {
        windowsHide: true,
        detached: true,
        stdio: 'ignore',
      });
      c.unref();
    } catch {}
  }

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

    if (req.method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, { ok: true, pid: process.pid, version: '1.0.0' });
    }

    if (req.method === 'GET' && pathname === '/api/ready') {
      const sessions = [...attachedTargets.values()];
      const cdpConnected = sessions.length > 0;
      const injected = sessions.some((s) => s.injected);
      const ready = sessions.some((s) => s.ready);
      const activeTarget = sessions.find((s) => s.ready) || sessions[0] || null;
      return sendJson(res, 200, {
        ok: true,
        cdpConnected,
        injected,
        ready,
        activeTargetTitle: activeTarget ? activeTarget.title : '',
      });
    }

    if (req.method === 'GET' && pathname === '/api/config') {
      return sendJson(res, 200, config);
    }

    if (req.method === 'POST' && pathname === '/api/config') {
      if (!isAuthorized(req)) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      const patch = await readRequestBody(req);
      const next = { ...config };
      for (const [k, v] of Object.entries(patch || {})) {
        if (ALLOWED_CONFIG_KEYS.has(k)) {
          next[k] = v;
        }
      }
      const saved = await saveConfig(next);
      await broadcastConfig(saved);
      return sendJson(res, 200, saved);
    }

    if (req.method === 'GET' && pathname === '/api/wallpapers') {
      if (reqUrl.searchParams.get('refresh') === '1' || wallpaperList.length === 0) {
        const result = await scanWallpapers();
        return sendJson(res, 200, result);
      }
      return sendJson(res, 200, getWallpapersResponse());
    }

    if (req.method === 'GET' && pathname === '/api/scene/status') {
      return sendJson(res, 200, await readSceneJobStatus());
    }

    if (req.method === 'POST' && pathname === '/api/scene/record') {
      if (!isAuthorized(req)) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      const body = await readRequestBody(req);
      const result = await startSceneRecord(body || {});
      return sendJson(res, result.status || 200, result.payload);
    }

    if (req.method === 'POST' && pathname === '/api/scene/cancel') {
      if (!isAuthorized(req)) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      const result = await cancelSceneRecord();
      return sendJson(res, 200, result);
    }

    if (req.method === 'GET' && pathname === '/api/splash') {
      const info = await scanSplash();
      return sendJson(res, 200, info);
    }

    if (req.method === 'POST' && pathname === '/api/splash/preview') {
      if (!isAuthorized(req)) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      const child = spawn(
        'powershell.exe',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-STA', '-File', SPLASH_PS1, '-Preview'],
        { detached: true, stdio: 'ignore' }
      );
      child.unref();
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === 'POST' && pathname === '/api/open-folder') {
      if (!isAuthorized(req)) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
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
      return await serveFile(req, res, CLIENT_INJECT_PATH, 'no-store');
    }

    // Time-varying bundle asset serving: /timevar/:id/:file
    const tvMatch = /^\/timevar\/([^/]+)\/([^/]+)$/.exec(pathname);
    if ((req.method === 'GET' || req.method === 'HEAD') && tvMatch) {
      const id = decodeURIComponent(tvMatch[1]);
      const file = decodeURIComponent(tvMatch[2]);
      const item = wallpaperMap.get(id);
      if (!item || item.kind !== 'timevar') {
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
      const id = decodeURIComponent(mediaMatch[1]);
      const item = wallpaperMap.get(id);
      if (!item || (item.kind !== 'video' && item.kind !== 'image')) {
        res.writeHead(404);
        res.end('Media not found');
        return;
      }
      return await serveFile(req, res, item.filePath, 'public, max-age=300');
    }

    // Thumbnail streaming: /thumb/:id
    const thumbMatch = /^\/thumb\/([^/]+)$/.exec(pathname);
    if ((req.method === 'GET' || req.method === 'HEAD') && thumbMatch) {
      const id = decodeURIComponent(thumbMatch[1]);
      const item = wallpaperMap.get(id);
      if (!item || !item.previewPath) {
        res.writeHead(404);
        res.end('Thumbnail not found');
        return;
      }
      return await serveFile(req, res, item.previewPath, 'public, max-age=3600');
    }

    // Web wallpaper asset serving: /web/:id/*
    const webMatch = /^\/web\/([^/]+)\/(.*)$/.exec(pathname);
    if ((req.method === 'GET' || req.method === 'HEAD') && webMatch) {
      const id = decodeURIComponent(webMatch[1]);
      const rel = decodeURIComponent(webMatch[2] || '');
      const item = wallpaperMap.get(id);
      if (!item || item.kind !== 'web') {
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
const startedAt = Date.now();
let sawAntigravity = false;
let missingStreak = 0;

function startLoops() {
  const tickCdp = async () => {
    await pollCdp();
    const anyReady = [...attachedTargets.values()].some((s) => s.ready);
    const interval = anyReady ? 2500 : 400;
    cdpTimer = setTimeout(tickCdp, interval);
  };
  tickCdp();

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
  if (sceneJob && sceneJob.active) {
    cancelSceneRecord().catch(() => {});
  }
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
    if (resp.ok) return true;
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

await scanWallpapers();
server.listen(config.serverPort, '127.0.0.1', () => {
  startLoops();
});
