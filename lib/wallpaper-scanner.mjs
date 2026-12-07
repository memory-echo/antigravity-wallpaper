import fsp from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { isInsideDir } from './security.mjs';
import {
  evaluateWorkshopInclusion,
  extractWeUserReferencedWorkshopIds,
  parseAppWorkshopAcf,
} from './steam-vdf.mjs';

export const MEDIA_EXTS = new Set(['.mp4', '.webm', '.mov', '.m4v', '.gif', '.png', '.jpg', '.jpeg', '.webp']);
export const VIDEO_EXTS = new Set(['.mp4', '.webm', '.mov', '.m4v']);
export const PREVIEW_CANDIDATES = ['preview.jpg', 'preview.jpeg', 'preview.png', 'preview.gif', 'preview.webp'];
export const NSFW_TITLE_RE = /\b(r-?18|18\+|nsfw|hentai|ecchi|nude|naked|porn|xxx|erotic|lewd|uncensored)\b|成人|里番|色情|露点|无修|禁漫|绅士福利/i;

export async function readJsonBomSafe(filePath) {
  const raw = await fsp.readFile(filePath, 'utf8');
  const clean = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
  return JSON.parse(clean);
}

export async function fileExists(p) {
  try {
    const st = await fsp.stat(p);
    return st.isFile();
  } catch {
    return false;
  }
}

export async function dirExists(p) {
  try {
    const st = await fsp.stat(p);
    return st.isDirectory();
  } catch {
    return false;
  }
}

export function detectSceneTimeSlots(meta) {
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

export function classifyAdult(meta, title) {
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

export function isBlockedByContentFilter(item, hideAdult) {
  return Boolean(hideAdult && item && (item.isAdult || item.rating === 'unverified'));
}

export async function saveSceneRating(customDir, workshopId, { rating, isAdult }) {
  if (!/^\d+$/.test(workshopId)) throw new Error('Invalid Workshop ID');
  const folder = path.join(customDir, '.ratings');
  const target = path.join(folder, workshopId + '.json');
  await fsp.mkdir(folder, { recursive: true });
  const serialized = JSON.stringify({ rating, isAdult });
  const tmp = target + '.' + randomUUID() + '.tmp';
  try {
    await fsp.writeFile(tmp, serialized, 'utf8');
    try {
      await fsp.rename(tmp, target);
    } catch {
      await fsp.writeFile(target, serialized, 'utf8');
    }
  } finally {
    await fsp.rm(tmp, { force: true });
  }
}

async function getRecordedSceneRating(customDir, workshopDirs, workshopId, title) {
  if (!/^\d+$/.test(workshopId)) return { rating: 'unverified', isAdult: false };
  let saved;
  try {
    const data = await readJsonBomSafe(path.join(customDir, '.ratings', workshopId + '.json'));
    if (typeof data?.rating === 'string' && typeof data.isAdult === 'boolean') {
      saved = { rating: data.rating, isAdult: data.isAdult };
    }
  } catch { /* Older recordings have no rating sidecar. */ }

  // The source may be outside the current account's listing, or the user may be in Custom Only.
  for (const dir of workshopDirs) {
    let meta;
    try { meta = await readJsonBomSafe(path.join(dir, workshopId, 'project.json')); } catch { continue; }
    if (!meta || typeof meta !== 'object') continue;
    const current = classifyAdult(meta, meta.title || title);
    if (saved?.rating !== current.rating || saved?.isAdult !== current.isAdult) {
      await saveSceneRating(customDir, workshopId, current).catch(() => {});
    }
    return current;
  }
  return saved || { rating: 'unverified', isAdult: NSFW_TITLE_RE.test(title) };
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

async function findCustomThumb(customThumbsDir, baseName) {
  for (const ext of ['.jpg', '.jpeg', '.png', '.webp']) {
    const candidate = path.join(customThumbsDir, baseName + ext);
    if (await fileExists(candidate)) {
      return candidate;
    }
  }
  return null;
}

async function hasValidSceneAssets(folderPath, declaredFile) {
  // Published WE scenes compile scene.json into scene.pkg
  const pkgPath = path.join(folderPath, 'scene.pkg');
  try {
    const st = await fsp.stat(pkgPath);
    if (st.isFile() && st.size > 0) return true;
  } catch {
    // check declared file or any .pkg below
  }

  if (declaredFile && typeof declaredFile === 'string') {
    const candidate = path.resolve(folderPath, declaredFile);
    if (isInsideDir(candidate, folderPath)) {
      try {
        const st = await fsp.stat(candidate);
        if (st.isFile() && st.size > 0) return true;
      } catch {
        // continue
      }
    }
  }

  try {
    const files = await fsp.readdir(folderPath, { withFileTypes: true });
    for (const f of files) {
      if (f.isFile() && f.name.toLowerCase().endsWith('.pkg')) {
        const st = await fsp.stat(path.join(folderPath, f.name));
        if (st.size > 0) return true;
      }
    }
  } catch {
    // ignore
  }
  return false;
}

/**
 * Scan custom-wallpapers/ and one or more Steam Workshop 431960 directories.
 */
export async function scanWallpapersFromDisk({
  customDir,
  customThumbsDir,
  workshopDirs = [],
  workshopScope = 'current-account',
  activeSteamAccount = null,
  wallpaperEngineConfigPath = '',
  winUsername = '',
}) {
  const items = [];
  const nextMap = new Map();
  const recordedScenes = new Map();
  const ratings = new Map();
  const ratingFor = (id, title) => {
    if (!ratings.has(id)) ratings.set(id, getRecordedSceneRating(customDir, workshopDirs, id, title));
    return ratings.get(id);
  };

  // 1. Scan custom-wallpapers/ first (both *.timevar multi-slot bundles and single media files)
  try {
    await fsp.mkdir(customDir, { recursive: true });
    const entries = await fsp.readdir(customDir, { withFileTypes: true });

    // Scan .timevar bundles first so they take precedence over single-clip files for recordedScenes
    for (const entry of entries) {
      if (!entry.isDirectory() || !entry.name.endsWith('.timevar')) continue;
      const bundlePath = path.join(customDir, entry.name);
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
        if (!s || typeof s.file !== 'string' || !s.file) continue;
        const fp = path.resolve(bundlePath, s.file);
        if (!isInsideDir(fp, bundlePath) || !(await fileExists(fp))) continue;
        const tp = typeof s.thumb === 'string' && s.thumb ? path.resolve(bundlePath, s.thumb) : null;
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
      const wid = mf.workshopId ? String(mf.workshopId) : /^Scene_(\d+)_/i.exec(entry.name)?.[1] || null;
      if (wid) recordedScenes.set(wid, id);
      const baseTitle = (typeof mf.title === 'string' && mf.title.trim()) ? mf.title.trim() : entry.name.replace(/\.timevar$/i, '');
      const item = {
        id,
        source: 'custom',
        kind: 'timevar',
        title: `${baseTitle}（全天候 ${validSlots.length} 时段）`,
        fileName: entry.name,
        ext: '.timevar',
        ...(wid ? await ratingFor(wid, baseTitle) : { rating: 'everyone', isAdult: false }),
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
      const fullPath = path.join(customDir, entry.name);
      const baseName = path.basename(entry.name, ext);
      const id = 'custom:' + Buffer.from(entry.name, 'utf8').toString('base64url');
      const kind = VIDEO_EXTS.has(ext) ? 'video' : 'image';
      const customThumb = kind === 'image' ? fullPath : await findCustomThumb(customThumbsDir, baseName);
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
        ...(sceneMatch ? await ratingFor(sceneMatch[1], displayTitle) : { rating: 'everyone', isAdult: false }),
        hasThumb: Boolean(customThumb),
        thumbUrl: customThumb ? `/thumb/${encodeURIComponent(id)}` : null,
        mediaUrl: `/media/${encodeURIComponent(id)}`,
        filePath: fullPath,
        dir: customDir,
        previewPath: customThumb,
        workshopId: sceneMatch ? sceneMatch[1] : null,
      };
      items.push(item);
      nextMap.set(id, item);
    }
  } catch {
    // ignore custom folder errors
  }

  // 2. Load Wallpaper Engine's per-Windows-user config.json to rescue shared popular wallpapers
  let weUserIds = new Set();
  if (wallpaperEngineConfigPath && (await fileExists(wallpaperEngineConfigPath))) {
    try {
      const weCfg = await readJsonBomSafe(wallpaperEngineConfigPath);
      weUserIds = extractWeUserReferencedWorkshopIds(weCfg, winUsername);
    } catch {
      // ignore unreadable WE config.json
    }
  }

  const scanInfo = {
    workshopDirs: [],
    requestedScope: workshopScope,
    effectiveScope: workshopScope,
    fallbackReason: '',
    activeSteamAccount: activeSteamAccount
      ? { accountId: activeSteamAccount.accountId, personaName: activeSteamAccount.personaName || '' }
      : null,
    filteredOtherAccounts: 0,
    filteredOrphans: 0,
    filteredBroken: 0,
    recoveredFromWeConfig: 0,
    acfFoundCount: 0,
  };

  const activeAccountId = activeSteamAccount && activeSteamAccount.accountId ? String(activeSteamAccount.accountId) : '';
  const seenWorkshopIds = new Set();
  let anyDirUsedAccountFilter = false;
  let anyDirUsedAcf = false;

  if (workshopScope !== 'custom-only') {
    const dedupDirs = [];
    const seenDirKeys = new Set();
    for (const d of workshopDirs) {
      if (!d || typeof d !== 'string') continue;
      const resolved = path.resolve(d);
      const key = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
      if (seenDirKeys.has(key)) continue;
      if (await dirExists(resolved)) {
        seenDirKeys.add(key);
        dedupDirs.push(resolved);
      }
    }

    scanInfo.workshopDirs = dedupDirs;

    for (const wsDir of dedupDirs) {
      // Locate sibling appworkshop_431960.acf (parent of content/431960 -> steamapps/workshop)
      const workshopRoot = path.resolve(wsDir, '..', '..');
      const acfPath = path.join(workshopRoot, 'appworkshop_431960.acf');
      let acfInfo = null;
      if (await fileExists(acfPath)) {
        try {
          const acfRaw = await fsp.readFile(acfPath, 'utf8');
          acfInfo = parseAppWorkshopAcf(acfRaw);
          scanInfo.acfFoundCount++;
          if (acfInfo.installedIds.size > 0) anyDirUsedAcf = true;
          if (activeAccountId && acfInfo.hasAnySubscribedBy) anyDirUsedAccountFilter = true;
        } catch {
          acfInfo = null;
        }
      }

      let entries;
      try {
        entries = await fsp.readdir(wsDir, { withFileTypes: true });
      } catch {
        continue;
      }

      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const workshopId = entry.name;
        if (seenWorkshopIds.has(workshopId)) continue;

        const decision = evaluateWorkshopInclusion({
          workshopId,
          acfInfo,
          activeAccountId,
          weUserIds,
          workshopScope,
        });

        if (!decision.include) {
          if (decision.reason === 'orphan') scanInfo.filteredOrphans++;
          else if (decision.reason === 'other-account') scanInfo.filteredOtherAccounts++;
          continue;
        }

        const folderPath = path.join(wsDir, workshopId);
        const pjPath = path.join(folderPath, 'project.json');
        let meta;
        try {
          meta = await readJsonBomSafe(pjPath);
        } catch {
          scanInfo.filteredBroken++;
          continue;
        }

        const type = typeof meta.type === 'string' ? meta.type.toLowerCase() : 'unknown';
        if (type !== 'video' && type !== 'web' && type !== 'scene') {
          continue;
        }

        const title = (typeof meta.title === 'string' && meta.title.trim()) ? meta.title.trim() : workshopId;
        const { rating, isAdult } = classifyAdult(meta, title);
        const previewPath = await findPreviewFile(folderPath, meta.preview);
        const id = `we:${workshopId}`;

        if (type === 'scene') {
          const hasAssets = await hasValidSceneAssets(folderPath, meta.file);
          if (!hasAssets) {
            scanInfo.filteredBroken++;
            continue;
          }
          const timeSlotCount = detectSceneTimeSlots(meta);
          const item = {
            id,
            workshopId,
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
            recordedId: recordedScenes.get(workshopId) || null,
            hasTimeSlots: timeSlotCount >= 2,
            timeSlotCount,
            rescuedByWeConfig: Boolean(decision.rescuedByWeConfig),
          };
          if (decision.rescuedByWeConfig) scanInfo.recoveredFromWeConfig++;
          seenWorkshopIds.add(workshopId);
          items.push(item);
          nextMap.set(id, item);
          continue;
        }

        if (!meta.file || typeof meta.file !== 'string') {
          scanInfo.filteredBroken++;
          continue;
        }

        const targetFile = path.resolve(folderPath, meta.file);
        if (!isInsideDir(targetFile, folderPath) || !(await fileExists(targetFile))) {
          scanInfo.filteredBroken++;
          continue;
        }

        const ext = path.extname(targetFile).toLowerCase();
        if (type === 'video' && !VIDEO_EXTS.has(ext) && ext !== '.gif') {
          continue;
        }

        const item = {
          id,
          workshopId,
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
          rescuedByWeConfig: Boolean(decision.rescuedByWeConfig),
        };
        if (decision.rescuedByWeConfig) scanInfo.recoveredFromWeConfig++;
        seenWorkshopIds.add(workshopId);
        items.push(item);
        nextMap.set(id, item);
      }
    }

    if (workshopScope === 'current-account' && !anyDirUsedAccountFilter && dedupDirs.length > 0) {
      if (!activeAccountId) {
        scanInfo.effectiveScope = anyDirUsedAcf ? 'installed' : 'all-disk';
        scanInfo.fallbackReason = 'no-active-account';
      } else if (scanInfo.acfFoundCount === 0) {
        scanInfo.effectiveScope = 'all-disk';
        scanInfo.fallbackReason = 'no-acf';
      } else {
        scanInfo.effectiveScope = anyDirUsedAcf ? 'installed' : 'all-disk';
        scanInfo.fallbackReason = 'no-subscribedby';
      }
    } else if (workshopScope === 'installed' && !anyDirUsedAcf && dedupDirs.length > 0) {
      scanInfo.effectiveScope = 'all-disk';
      scanInfo.fallbackReason = 'no-acf';
    }
  }

  // Sort: custom first (by title), then workshop (by title)
  items.sort((a, b) => {
    if (a.source !== b.source) return a.source === 'custom' ? -1 : 1;
    return a.title.localeCompare(b.title, 'zh-CN');
  });

  return { items, map: nextMap, scanInfo };
}

export function buildWallpaperListing(wallpaperList, config, scanInfo) {
  const hideAdult = Boolean(config.hideAdult);
  const hiddenSet = new Set(Array.isArray(config.hiddenIds) ? config.hiddenIds : []);
  let videoCount = 0;
  let webCount = 0;
  let customCount = 0;
  let sceneCount = 0;
  let hiddenAdultPlayable = 0;
  let hiddenAdultScene = 0;
  let hiddenByUser = 0;

  const visibleItems = [];
  const hiddenItems = [];
  for (const item of wallpaperList) {
    if (isBlockedByContentFilter(item, hideAdult)) {
      if (item.kind === 'scene') hiddenAdultScene++;
      else hiddenAdultPlayable++;
      continue;
    }
    if (hiddenSet.has(item.id)) {
      hiddenByUser++;
      hiddenItems.push(toPublicItem(item));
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
    hiddenItems,
    counts: {
      total: customCount + videoCount + webCount,
      video: videoCount,
      web: webCount,
      custom: customCount,
      scene: sceneCount,
      hiddenAdult: hiddenAdultPlayable + hiddenAdultScene,
      hiddenAdultPlayable,
      hiddenAdultScene,
      hiddenByUser,
      hideAdult,
    },
    scanInfo,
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
    rescuedByWeConfig: Boolean(item.rescuedByWeConfig),
  };
}
