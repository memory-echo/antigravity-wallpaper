const DEFAULT_REPO = 'memory-echo/antigravity-wallpaper';
const DEFAULT_CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const DEFAULT_TIMEOUT_MS = 2500;

export function parseSemver(raw) {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/^v/i, '');
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(cleaned);
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    prerelease: m[4] || '',
    normalized: `${Number(m[1])}.${Number(m[2])}.${Number(m[3])}${m[4] ? '-' + m[4] : ''}`,
  };
}

export function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return null;
  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;
  if (!pa.prerelease && !pb.prerelease) return 0;
  if (!pa.prerelease && pb.prerelease) return 1;
  if (pa.prerelease && !pb.prerelease) return -1;
  if (pa.prerelease === pb.prerelease) return 0;
  return pa.prerelease > pb.prerelease ? 1 : -1;
}

export function extractReleaseInfo(payload, repo = DEFAULT_REPO) {
  if (!payload || typeof payload !== 'object') return null;
  if (payload.draft === true || payload.prerelease === true) return null;
  const parsed = parseSemver(payload.tag_name);
  if (!parsed) return null;

  const expectedPrefix = `https://github.com/${repo}/`;
  const rawUrl = typeof payload.html_url === 'string' ? payload.html_url.trim() : '';
  const releaseUrl = rawUrl.startsWith(expectedPrefix)
    ? rawUrl
    : `https://github.com/${repo}/releases/tag/${encodeURIComponent(payload.tag_name.trim())}`;

  return {
    latestVersion: parsed.normalized,
    tagName: String(payload.tag_name).trim(),
    releaseUrl,
    publishedAt: typeof payload.published_at === 'string' ? payload.published_at : '',
  };
}

export function createUpdateChecker({
  currentVersion,
  repo = DEFAULT_REPO,
  cacheTtlMs = DEFAULT_CACHE_TTL_MS,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  fetchImpl = globalThis.fetch,
  now = () => Date.now(),
} = {}) {
  const normalizedCurrent = parseSemver(currentVersion)?.normalized || String(currentVersion || '0.0.0');
  let cached = null;
  let cachedAt = 0;
  let inFlight = null;

  function makeState(release = null, checkedAt = 0) {
    const latestVersion = release ? release.latestVersion : '';
    const cmp = latestVersion ? compareSemver(latestVersion, normalizedCurrent) : null;
    const hasUpdate = cmp === 1;
    return {
      currentVersion: normalizedCurrent,
      latestVersion,
      hasUpdate,
      releaseUrl: release ? release.releaseUrl : `https://github.com/${repo}/releases/latest`,
      publishedAt: release ? release.publishedAt : '',
      checkedAt,
    };
  }

  async function check({ enabled = true, force = false } = {}) {
    if (!enabled) {
      return makeState(null, 0);
    }
    const ts = now();
    if (!force && cached && ts - cachedAt < cacheTtlMs) {
      return cached;
    }
    if (inFlight) {
      return inFlight;
    }
    if (typeof fetchImpl !== 'function') {
      return makeState(null, 0);
    }

    inFlight = (async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const resp = await fetchImpl(`https://api.github.com/repos/${repo}/releases/latest`, {
          headers: {
            Accept: 'application/vnd.github+json',
            'User-Agent': `antigravity-wallpaper/${normalizedCurrent}`,
          },
          signal: controller.signal,
        });
        if (!resp || !resp.ok) {
          return cached || makeState(null, 0);
        }
        const data = await resp.json();
        const release = extractReleaseInfo(data, repo);
        const state = makeState(release, now());
        cached = state;
        cachedAt = state.checkedAt;
        return state;
      } catch {
        return cached || makeState(null, 0);
      } finally {
        clearTimeout(timer);
        inFlight = null;
      }
    })();

    return inFlight;
  }

  function getCached() {
    return cached || makeState(null, 0);
  }

  return { check, getCached };
}
