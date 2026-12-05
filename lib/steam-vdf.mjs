const STEAM_ID64_BASE = 76561197960265728n;

/**
 * Case-insensitive property lookup on a plain object.
 */
export function getCi(obj, key) {
  if (!obj || typeof obj !== 'object') return undefined;
  if (Object.prototype.hasOwnProperty.call(obj, key)) return obj[key];
  const target = String(key).toLowerCase();
  for (const [k, v] of Object.entries(obj)) {
    if (k.toLowerCase() === target) return v;
  }
  return undefined;
}

/**
 * Convert a 64-bit SteamID string to its 32-bit Steam AccountID string.
 */
export function steamId64ToAccountId(steamId64) {
  const s = String(steamId64 || '').trim();
  if (!/^\d{15,20}$/.test(s)) return '';
  try {
    const val = BigInt(s);
    if (val <= STEAM_ID64_BASE) return '';
    return String(val - STEAM_ID64_BASE);
  } catch {
    return '';
  }
}

/**
 * Tokenize and parse Valve KeyValues (VDF / ACF) text into nested plain objects.
 */
export function parseVdf(rawText) {
  const text = typeof rawText === 'string'
    ? (rawText.charCodeAt(0) === 0xfeff ? rawText.slice(1) : rawText)
    : '';
  const tokens = [];
  const len = text.length;
  let i = 0;

  while (i < len) {
    const ch = text[i];

    // Whitespace
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      i++;
      continue;
    }

    // Single-line comment
    if (ch === '/' && text[i + 1] === '/') {
      i += 2;
      while (i < len && text[i] !== '\n') i++;
      continue;
    }

    // Braces
    if (ch === '{' || ch === '}') {
      tokens.push({ type: ch, value: ch });
      i++;
      continue;
    }

    // Quoted string
    if (ch === '"') {
      i++;
      let buf = '';
      while (i < len) {
        const c = text[i];
        if (c === '\\' && i + 1 < len) {
          const next = text[i + 1];
          if (next === 'n') buf += '\n';
          else if (next === 't') buf += '\t';
          else if (next === 'r') buf += '\r';
          else buf += next;
          i += 2;
          continue;
        }
        if (c === '"') {
          i++;
          break;
        }
        buf += c;
        i++;
      }
      tokens.push({ type: 'str', value: buf });
      continue;
    }

    // Unquoted token
    let buf = '';
    while (i < len) {
      const c = text[i];
      if (c === ' ' || c === '\t' || c === '\r' || c === '\n' || c === '{' || c === '}' || c === '"') {
        break;
      }
      if (c === '/' && text[i + 1] === '/') break;
      buf += c;
      i++;
    }
    if (buf) tokens.push({ type: 'str', value: buf });
  }

  let idx = 0;
  function parseBlock() {
    const obj = {};
    while (idx < tokens.length) {
      const tok = tokens[idx];
      if (tok.type === '}') {
        idx++;
        break;
      }
      if (tok.type !== 'str') {
        idx++;
        continue;
      }
      const key = tok.value;
      idx++;
      if (idx >= tokens.length) break;

      const next = tokens[idx];
      if (next.type === '{') {
        idx++;
        const child = parseBlock();
        obj[key] = child;
      } else if (next.type === 'str') {
        idx++;
        obj[key] = next.value;
      } else if (next.type === '}') {
        // Malformed key without value before closing brace
        break;
      }
    }
    return obj;
  }

  return parseBlock();
}

/**
 * Extract Steam library root directories from libraryfolders.vdf.
 * Supports both modern ("0" { "path" "D:\\SteamLibrary" }) and legacy ("1" "D:\\SteamLibrary") formats.
 */
export function extractLibraryPathsFromVdf(vdfText) {
  const out = [];
  const seen = new Set();
  const add = (rawPath) => {
    if (typeof rawPath !== 'string') return;
    const norm = rawPath.replace(/\\\\/g, '\\').replace(/[\\/]+$/, '').trim();
    if (!norm) return;
    const key = norm.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(norm);
  };

  try {
    const parsed = parseVdf(vdfText);
    const root = getCi(parsed, 'libraryfolders') || parsed;
    if (root && typeof root === 'object') {
      for (const [k, v] of Object.entries(root)) {
        if (typeof v === 'string' && /^\d+$/.test(k)) {
          add(v);
        } else if (v && typeof v === 'object') {
          const p = getCi(v, 'path');
          if (typeof p === 'string') add(p);
        }
      }
    }
  } catch {
    // fallback below
  }

  if (out.length === 0 && typeof vdfText === 'string') {
    for (const m of vdfText.matchAll(/"path"\s+"([^"]+)"/gi)) {
      add(m[1]);
    }
  }
  return out;
}

/**
 * Parse Steam's config/loginusers.vdf and return the most recently logged-in Steam account.
 */
export function parseLoginUsersMostRecentAccount(vdfText) {
  try {
    const parsed = parseVdf(vdfText);
    const users = getCi(parsed, 'users');
    if (!users || typeof users !== 'object') return null;

    let best = null;
    for (const [steamId64, info] of Object.entries(users)) {
      if (!info || typeof info !== 'object') continue;
      const accountId = steamId64ToAccountId(steamId64);
      if (!accountId) continue;
      const mostRecent = String(getCi(info, 'MostRecent') || '0').trim() === '1';
      const timestamp = Number(getCi(info, 'Timestamp')) || 0;
      const candidate = {
        steamId64,
        accountId,
        accountName: String(getCi(info, 'AccountName') || ''),
        personaName: String(getCi(info, 'PersonaName') || ''),
        mostRecent,
        timestamp,
      };
      if (!best) {
        best = candidate;
      } else if (candidate.mostRecent && !best.mostRecent) {
        best = candidate;
      } else if (candidate.mostRecent === best.mostRecent && candidate.timestamp > best.timestamp) {
        best = candidate;
      }
    }
    return best;
  } catch {
    return null;
  }
}

/**
 * Parse steamapps/workshop/appworkshop_431960.acf.
 * Returns installed item IDs and per-item WorkshopItemDetails (including subscribedby).
 */
export function parseAppWorkshopAcf(acfText) {
  const installedIds = new Set();
  const details = new Map();
  let hasAnySubscribedBy = false;

  try {
    const parsed = parseVdf(acfText);
    const root = getCi(parsed, 'AppWorkshop') || parsed;
    if (!root || typeof root !== 'object') {
      return { installedIds, details, hasAnySubscribedBy };
    }

    const installed = getCi(root, 'WorkshopItemsInstalled');
    if (installed && typeof installed === 'object') {
      for (const id of Object.keys(installed)) {
        if (/^\d+$/.test(id)) installedIds.add(id);
      }
    }

    const detailsObj = getCi(root, 'WorkshopItemDetails');
    if (detailsObj && typeof detailsObj === 'object') {
      for (const [id, entry] of Object.entries(detailsObj)) {
        if (!/^\d+$/.test(id) || !entry || typeof entry !== 'object') continue;
        const rawSub = String(getCi(entry, 'subscribedby') || '').trim();
        const subscribedBy = (/^\d+$/.test(rawSub) && rawSub !== '0') ? rawSub : '';
        if (subscribedBy) hasAnySubscribedBy = true;
        details.set(id, {
          subscribedBy,
          manifest: String(getCi(entry, 'manifest') || ''),
          timeUpdated: Number(getCi(entry, 'timeupdated')) || 0,
        });
      }
    }
  } catch {
    // ignore malformed acf
  }

  return { installedIds, details, hasAnySubscribedBy };
}

/**
 * Extract Workshop IDs that the current Windows user has actively applied, favorited,
 * organized into playlists/folders, or customized in Wallpaper Engine's config.json.
 * Helps rescue popular wallpapers shared across multiple Steam accounts on the same PC.
 */
export function extractWeUserReferencedWorkshopIds(weConfigObj, winUsername) {
  const ids = new Set();
  if (!weConfigObj || typeof weConfigObj !== 'object') return ids;

  let userSection = null;
  if (winUsername) {
    userSection = getCi(weConfigObj, winUsername);
  }
  if (!userSection || typeof userSection !== 'object') {
    // Fallback only if there is exactly one real user section in WE config.json
    const userEntries = Object.entries(weConfigObj).filter(
      ([k, v]) => !k.startsWith('?') && v && typeof v === 'object'
    );
    if (userEntries.length === 1) {
      userSection = userEntries[0][1];
    }
  }
  if (!userSection || typeof userSection !== 'object') return ids;

  const extractFromString = (str) => {
    if (typeof str !== 'string') return;
    for (const m of str.matchAll(/[\\/]431960[\\/](\d+)(?:[\\/]|$)/g)) {
      ids.add(m[1]);
    }
  };

  const visited = new Set();
  const walk = (node, depth = 0) => {
    if (!node || depth > 10) return;
    if (typeof node === 'string') {
      extractFromString(node);
      return;
    }
    if (typeof node !== 'object') return;
    if (visited.has(node)) return;
    visited.add(node);

    if (Array.isArray(node)) {
      for (const item of node) walk(item, depth + 1);
      return;
    }
    for (const [k, v] of Object.entries(node)) {
      extractFromString(k);
      walk(v, depth + 1);
    }
  };

  walk(userSection);
  return ids;
}

/**
 * Decide whether a Steam Workshop folder should be included under the chosen scan scope.
 * Returns { include: boolean, reason: string, rescuedByWeConfig?: boolean }.
 */
export function evaluateWorkshopInclusion({
  workshopId,
  acfInfo,
  activeAccountId,
  weUserIds,
  workshopScope = 'current-account',
}) {
  if (workshopScope === 'custom-only') {
    return { include: false, reason: 'custom-only' };
  }

  if (workshopScope === 'all-disk') {
    return { include: true, reason: 'all-disk' };
  }

  const hasInstalledList = Boolean(acfInfo && acfInfo.installedIds && acfInfo.installedIds.size > 0);
  if (hasInstalledList && !acfInfo.installedIds.has(workshopId)) {
    return { include: false, reason: 'orphan' };
  }

  if (workshopScope === 'installed') {
    return { include: true, reason: hasInstalledList ? 'installed-acf' : 'installed-no-acf' };
  }

  // Default: 'current-account'
  const canFilterByAccount = Boolean(
    activeAccountId &&
    acfInfo &&
    acfInfo.hasAnySubscribedBy &&
    acfInfo.details &&
    acfInfo.details.size > 0
  );

  if (!canFilterByAccount) {
    return { include: true, reason: 'fallback-installed' };
  }

  const detail = acfInfo.details.get(workshopId);
  if (detail && detail.subscribedBy === activeAccountId) {
    return { include: true, reason: 'subscribed-current-account' };
  }

  // Rescue popular wallpapers subscribed by multiple accounts on the same PC if the current
  // Windows user actively applied / favorited / playlisted / configured them in WE.
  if (weUserIds && weUserIds.has(workshopId)) {
    return { include: true, reason: 'rescued-we-config', rescuedByWeConfig: true };
  }

  return { include: false, reason: 'other-account' };
}
