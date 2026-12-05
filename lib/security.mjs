import path from 'node:path';

/**
 * Cross-platform path containment check that handles Windows case-insensitivity
 * and rejects path traversal ("..") or cross-drive jumps.
 */
export function isInsideDir(targetPath, rootDir, platform = process.platform) {
  if (typeof targetPath !== 'string' || typeof rootDir !== 'string' || !targetPath || !rootDir) {
    return false;
  }
  const pathMod = platform === 'win32' ? path.win32 : path.posix;
  const resolvedRoot = pathMod.resolve(rootDir);
  const resolvedTarget = pathMod.resolve(targetPath);

  if (platform === 'win32') {
    const normRoot = resolvedRoot.toLowerCase();
    const normTarget = resolvedTarget.toLowerCase();
    const rel = path.win32.relative(normRoot, normTarget);
    if (rel === '') return true;
    return rel !== '..' && !rel.startsWith('..\\') && !path.win32.isAbsolute(rel);
  }

  const rel = pathMod.relative(resolvedRoot, resolvedTarget);
  if (rel === '') return true;
  return rel !== '..' && !rel.startsWith('../') && !pathMod.isAbsolute(rel);
}

/**
 * Verify that a CDP /json/version payload belongs to Antigravity (or Electron hosting it)
 * rather than a desktop browser (Chrome/Edge) or another Electron IDE (Cursor/VS Code).
 */
export function isAntigravityCdpVersion(versionInfo) {
  if (!versionInfo || typeof versionInfo !== 'object') return false;
  const browser = String(versionInfo.Browser || '');
  const ua = String(versionInfo['User-Agent'] || '');
  const combined = `${browser} ${ua}`;

  if (/antigravity/i.test(combined)) return true;
  if (/\b(cursor|visual studio code|vscode|slack|discord|obsidian|notion|spotify|feishu|lark)\b/i.test(combined)) {
    return false;
  }
  if (/\belectron\//i.test(combined)) return true;

  // Reject plain desktop Chrome / Edge / Chromium browsers sharing port 9222
  return false;
}

/**
 * Filter CDP /json/list entries to genuine Antigravity page targets.
 */
export function isMainAntigravityPage(target) {
  if (!target || target.type !== 'page' || !target.webSocketDebuggerUrl) return false;
  const u = String(target.url || '');
  const title = String(target.title || '');
  if (!u || u === 'about:blank') return false;
  if (
    u.startsWith('devtools://') ||
    u.startsWith('data:') ||
    u.startsWith('chrome-extension://') ||
    u.startsWith('chrome://') ||
    u.startsWith('edge://')
  ) {
    return false;
  }
  // Never inject local wallpaper script / API token into external websites opened in built-in browser or OAuth popups
  if (u.startsWith('http://') || u.startsWith('https://')) {
    try {
      const host = new URL(u).hostname.toLowerCase();
      if (host !== '127.0.0.1' && host !== 'localhost' && host !== '::1' && host !== '[::1]') {
        return false;
      }
    } catch {
      return false;
    }
  }
  if (/\b(cursor|visual studio code)\b/i.test(title) && !/antigravity/i.test(title)) {
    return false;
  }
  return true;
}

/**
 * Validate whether an HTTP request carries the required per-session API token.
 * POST/mutating requests require the X-Agy-Token header; GET/HEAD requests may also pass ?t=token
 * (needed for <video>, <img>, and range media streams).
 */
export function isAuthorizedRequest(req, reqUrl, apiToken, allowQueryToken = false) {
  if (!apiToken || typeof apiToken !== 'string') return false;
  const headerTok = req && req.headers ? req.headers['x-agy-token'] : '';
  if (typeof headerTok === 'string' && headerTok === apiToken) return true;
  if (allowQueryToken && reqUrl && reqUrl.searchParams) {
    const queryTok = reqUrl.searchParams.get('t');
    if (typeof queryTok === 'string' && queryTok === apiToken) return true;
  }
  return false;
}
