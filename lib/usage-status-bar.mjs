import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';

const QUOTA_TTL_MS = 3 * 60 * 1000;
const MIN_TURN_QUOTA_REFRESH_MS = 30 * 1000;
const SILENT_AUTH_TIMEOUT_MS = 65 * 1000;
const INTERACTIVE_START_TIMEOUT_MS = 45 * 1000;
const POST_AUTH_FETCH_TIMEOUT_MS = 75 * 1000;
const OAUTH_CODE_WINDOW_MS = 60 * 1000;
const INSTALL_CLI_TIMEOUT_MS = 180 * 1000;
const FAILURE_COOLDOWN_MS = 3 * 60 * 1000;
const RECOMMENDED_CONTEXT_LIMIT = 300000;
const MAX_TX_CACHE_ENTRIES = 40;
const DIR_SCAN_TTL_MS = 3500;
const BIN_HIT_TTL_MS = 20 * 1000;
const BIN_MISS_TTL_MS = 8 * 1000;

export const AGY_INSTALL_COMMAND = 'irm https://antigravity.google/cli/install.ps1 | iex';

export const DEFAULT_USAGE_BAR_CONFIG = Object.freeze({
  enabled: true,
  hideFloatingButton: true,
  overlapMode: 'fade', // 'fade' (正文底部渐隐) | 'watermark' (状态条淡化作水印背景) | 'reserved' (独立占位不重叠)
  idleOpacity: 0.45, // 0.20..0.85, used in 'watermark' mode
  showContext: true,
  showContextTokens: false,
  showCacheHit: false,
  showContextWarning: true,
  contextLimitK: 0, // 0 = auto per model (Gemini 512K, Claude 200K); >0 = custom K (64..2048)
  contextWarnAtK: 300, // K tokens threshold for warning chip/note (50..1800)
  showGemini: true,
  showClaude: true,
  showFiveHour: true,
  showWeekly: true,
  showCountdown: true,
  showModelName: true,
});

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_OVERLAP_MODES = new Set(['fade', 'watermark', 'reserved']);

export function sanitizeUsageBarConfig(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const boolOr = (key) => (src[key] === undefined ? DEFAULT_USAGE_BAR_CONFIG[key] : Boolean(src[key]));
  const rawOverlap = typeof src.overlapMode === 'string' ? src.overlapMode.trim().toLowerCase() : '';
  const overlapMode = VALID_OVERLAP_MODES.has(rawOverlap) ? rawOverlap : DEFAULT_USAGE_BAR_CONFIG.overlapMode;
  const rawIdleOpacity = Number(src.idleOpacity);
  const idleOpacity = Number.isFinite(rawIdleOpacity)
    ? Math.round(Math.min(0.85, Math.max(0.2, rawIdleOpacity)) * 100) / 100
    : DEFAULT_USAGE_BAR_CONFIG.idleOpacity;
  const rawLimit = Number(src.contextLimitK);
  const contextLimitK = Number.isFinite(rawLimit)
    ? (rawLimit <= 0 ? 0 : Math.min(2048, Math.max(64, Math.round(rawLimit))))
    : DEFAULT_USAGE_BAR_CONFIG.contextLimitK;
  const rawWarn = Number(src.contextWarnAtK);
  const contextWarnAtK = Number.isFinite(rawWarn)
    ? Math.min(1800, Math.max(50, Math.round(rawWarn)))
    : DEFAULT_USAGE_BAR_CONFIG.contextWarnAtK;
  return {
    enabled: boolOr('enabled'),
    hideFloatingButton: boolOr('hideFloatingButton'),
    overlapMode,
    idleOpacity,
    showContext: boolOr('showContext'),
    showContextTokens: boolOr('showContextTokens'),
    showCacheHit: boolOr('showCacheHit'),
    showContextWarning: boolOr('showContextWarning'),
    contextLimitK,
    contextWarnAtK,
    showGemini: boolOr('showGemini'),
    showClaude: boolOr('showClaude'),
    showFiveHour: boolOr('showFiveHour'),
    showWeekly: boolOr('showWeekly'),
    showCountdown: boolOr('showCountdown'),
    showModelName: boolOr('showModelName'),
  };
}

export function getDefaultContextLimit(modelId) {
  const id = String(modelId || '').toLowerCase();
  if (id.includes('claude')) return 200000;
  if (id.includes('gpt-oss') || id.includes('gpt-4o')) return 128000;
  if (id.includes('gpt-5') || id.includes('o3') || id.includes('o4')) return 200000;
  return 512000;
}

export function detectModelFamily(modelId) {
  const id = String(modelId || '').toLowerCase();
  if (id.includes('claude')) return 'claude';
  if (id.includes('gpt') || /^o[134](?:-|$)/.test(id)) return 'gpt';
  return 'gemini';
}

export function formatModelShort(modelId) {
  const raw = String(modelId || '').trim();
  const id = raw.toLowerCase();
  if (!id || id === 'unknown') return '未知模型';
  if (id.includes('gemini-4-neon')) return 'Gemini 4 Neon';
  if (id.includes('gemini-4-carbon')) return 'Gemini 4 Carbon';
  if (id.includes('gemini-4-helium')) return 'Gemini 4 Helium';
  if (id.includes('helium')) return 'Gemini Helium';
  if (id.includes('gemini-4-argon')) return 'Gemini 4 Argon';
  if (id.includes('gemini-4-hydrogen')) return 'Gemini 4 Hydrogen';
  if (id.includes('gemini-3.8-flash')) return 'Gemini 3.8 Flash';
  if (id.includes('gemini-2.5-pro')) return 'Gemini 2.5 Pro';
  if (id.includes('gemini-2.5-flash')) return 'Gemini 2.5 Flash';
  if (id.includes('orchestrator')) return 'Orchestrator';
  if (id.includes('claude-opus') || id.includes('claude-4-opus')) return 'Claude Opus';
  if (id.includes('claude-sonnet') || id.includes('claude-4-sonnet')) return 'Claude Sonnet';
  if (id.includes('claude-haiku')) return 'Claude Haiku';
  if (id.includes('gpt-oss')) return 'GPT-OSS';
  const cleaned = raw.replace(/-(?:xhigh|high|medium|low|thinking)$/i, '');
  return cleaned
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => {
      if (/^(?:gpt|oss|ai)$/i.test(part)) return part.toUpperCase();
      if (/^\d/.test(part)) return part;
      return part.charAt(0).toUpperCase() + part.slice(1);
    })
    .join(' ');
}

function parseQuotaResetTimestamp(rawReset) {
  const s = String(rawReset || '').trim();
  if (!s || s === '-' || /^n\/?a$/i.test(s)) return null;
  // ConPTY / TTY human-readable local time format: "2027-01-03 16:23 CST"
  // Always construct in local timezone so ambiguous abbreviations like "CST" (China vs US Central) never shift by 14h.
  const localMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})(?::(\d{2}))?(?:\s+[A-Za-z0-9+-]+)?$/);
  let resetMs = NaN;
  if (localMatch) {
    resetMs = new Date(
      Number(localMatch[1]),
      Number(localMatch[2]) - 1,
      Number(localMatch[3]),
      Number(localMatch[4]),
      Number(localMatch[5]),
      localMatch[6] ? Number(localMatch[6]) : 0
    ).getTime();
  } else {
    resetMs = Date.parse(s);
  }
  return Number.isFinite(resetMs) && resetMs > 86400000 ? resetMs : null;
}

export function parseQuotaTsv(rawText) {
  const result = {
    gemini: { key: 'gemini', name: 'Gemini', shared: false, fiveH: null, weekly: null },
    claude_gpt: { key: 'claude_gpt', name: 'Claude·GPT', shared: true, fiveH: null, weekly: null },
    claude: { key: 'claude', name: 'Claude', shared: false, fiveH: null, weekly: null },
    gpt: { key: 'gpt', name: 'GPT', shared: false, fiveH: null, weekly: null },
  };
  let matchedCount = 0;
  const lines = String(rawText || '').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    let rawGroup = '';
    let rawMetric = '';
    let rawPct = '';
    let rawReset = '';

    if (trimmed.includes('\t')) {
      const parts = trimmed.split('\t');
      if (parts.length < 3) continue;
      rawGroup = parts[0].trim();
      rawMetric = parts[1].trim().toLowerCase();
      rawPct = parts[2].trim();
      rawReset = (parts[3] || '').trim();
    } else {
      // ConPTY / TTY space-aligned table row, e.g.:
      // "Gemini Models          Weekly Limit Remaining     91%   2027-01-03 16:23 CST"
      const tblMatch = trimmed.match(/^(.+?)\s{2,}((?:weekly|five\s*hour|5\s*h)[^%]*?)\s+(\d+(?:\.\d+)?)%(?:\s+(.+))?$/i);
      if (!tblMatch) continue;
      rawGroup = tblMatch[1].trim();
      rawMetric = tblMatch[2].trim().toLowerCase();
      rawPct = tblMatch[3].trim() + '%';
      rawReset = (tblMatch[4] || '').trim();
    }

    const m = rawPct.match(/^(\d+(?:\.\d+)?)%$/);
    if (!m) continue;
    const pct = Number(m[1]);
    const validReset = parseQuotaResetTimestamp(rawReset);

    const hasClaude = /claude/i.test(rawGroup);
    const hasGpt = /gpt/i.test(rawGroup);
    let bucket = 'gemini';
    if (hasClaude && hasGpt) bucket = 'claude_gpt';
    else if (hasClaude) bucket = 'claude';
    else if (hasGpt) bucket = 'gpt';

    const slot = rawMetric.includes('five') || rawMetric.includes('5h') || rawMetric.includes('hour') ? 'fiveH' : 'weekly';
    result[bucket][slot] = { remainingPct: pct, resetMs: validReset };
    matchedCount++;
  }

  if (matchedCount === 0) return null;
  if (!result.gemini.fiveH && !result.gemini.weekly) result.gemini = null;
  if (!result.claude_gpt.fiveH && !result.claude_gpt.weekly) result.claude_gpt = null;
  if (!result.claude.fiveH && !result.claude.weekly) result.claude = null;
  if (!result.gpt.fiveH && !result.gpt.weekly) result.gpt = null;
  return result;
}

function sanitizePublicError(rawMsg) {
  let text = String(rawMsg || '').trim();
  if (!text) return '';
  text = text.replace(/[A-Za-z]:\\Users\\[^\\\s"']+/gi, '%USERPROFILE%');
  if (text.length > 180) text = text.slice(0, 177) + '...';
  return text;
}

export function createUsageStatusBarService(serviceOptions = {}) {
  const installRoot = serviceOptions.installRoot || process.cwd();
  const brainRoot = serviceOptions.brainRoot || path.join(os.homedir(), '.gemini', 'antigravity', 'brain');
  const getUsageBarConfig = typeof serviceOptions.getUsageBarConfig === 'function'
    ? serviceOptions.getUsageBarConfig
    : () => DEFAULT_USAGE_BAR_CONFIG;
  const resolveBinaryOverride = typeof serviceOptions.resolveBinaryOverride === 'function'
    ? serviceOptions.resolveBinaryOverride
    : null;
  const execUsageOverride = typeof serviceOptions.execUsageOverride === 'function'
    ? serviceOptions.execUsageOverride
    : null;
  const runInstallOverride = typeof serviceOptions.runInstallOverride === 'function'
    ? serviceOptions.runInstallOverride
    : null;

  const txCache = new Map();
  let dirScanCache = { scannedAt: 0, rootMtimeMs: 0, items: [] };
  let binCache = { checkedAt: 0, found: false, exePath: '', version: '', mtimeMs: 0 };
  const versionCache = new Map();

  function touchTxCache(key, entry) {
    if (txCache.has(key)) txCache.delete(key);
    txCache.set(key, entry);
    while (txCache.size > MAX_TX_CACHE_ENTRIES) {
      const oldestKey = txCache.keys().next().value;
      if (oldestKey === undefined) break;
      txCache.delete(oldestKey);
    }
  }

  function applyJsonlBufferToAccumulator(acc, textChunk, fallbackMtimeMs) {
    const lines = textChunk.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      let obj;
      try {
        obj = JSON.parse(line);
      } catch {
        continue;
      }
      const ts = obj.created_at ? Date.parse(obj.created_at) : NaN;
      if (Number.isFinite(ts) && ts > acc.maxTs) acc.maxTs = ts;

      const hasTokens =
        typeof obj.input_tokens === 'number' ||
        typeof obj.cache_read_tokens === 'number' ||
        typeof obj.output_tokens === 'number';
      if (!hasTokens) continue;

      const inputTokens = Number(obj.input_tokens || 0);
      const cacheReadTokens = Number(obj.cache_read_tokens || 0);
      const outputTokens = Number(obj.output_tokens || 0);
      acc.totalInputTokens += inputTokens;
      acc.totalCacheReadTokens += cacheReadTokens;
      acc.turnCount += 1;
      const turn = {
        stepIndex: Number(obj.step_index || 0),
        model: obj.model || 'unknown',
        inputTokens,
        cacheReadTokens,
        outputTokens,
        contextTokens: inputTokens + cacheReadTokens,
        ts: Number.isFinite(ts) ? ts : fallbackMtimeMs,
      };
      if (!acc.lastTurn || turn.ts >= acc.lastTurn.ts || turn.stepIndex >= acc.lastTurn.stepIndex) {
        acc.lastTurn = turn;
      }
    }
  }

  async function parseTranscriptSummary(filePath, convId, mtimeMs, size) {
    const cached = txCache.get(filePath);
    if (cached && cached.mtimeMs === mtimeMs && cached.size === size) {
      touchTxCache(filePath, cached);
      return cached.data;
    }

    // Incremental byte-offset read when an active transcript appends new JSONL lines
    if (cached && cached.acc && size > cached.offset && cached.offset > 0 && size - cached.offset <= 4 * 1024 * 1024) {
      let fh = null;
      try {
        const deltaBytes = size - cached.offset;
        const buf = Buffer.allocUnsafe(deltaBytes);
        fh = await fsp.open(filePath, 'r');
        const { bytesRead } = await fh.read(buf, 0, deltaBytes, cached.offset);
        await fh.close();
        fh = null;
        if (bytesRead > 0) {
          const validSlice = buf.subarray(0, bytesRead);
          const lastNl = validSlice.lastIndexOf(0x0a); // '\n'
          if (lastNl >= 0) {
            const completeChunk = validSlice.subarray(0, lastNl + 1).toString('utf8');
            const nextAcc = {
              maxTs: Math.max(cached.acc.maxTs, mtimeMs),
              totalInputTokens: cached.acc.totalInputTokens,
              totalCacheReadTokens: cached.acc.totalCacheReadTokens,
              turnCount: cached.acc.turnCount,
              lastTurn: cached.acc.lastTurn,
            };
            applyJsonlBufferToAccumulator(nextAcc, completeChunk, mtimeMs);
            const totalPrompt = nextAcc.totalInputTokens + nextAcc.totalCacheReadTokens;
            const convCacheHitRate = totalPrompt > 0
              ? Math.round((nextAcc.totalCacheReadTokens / totalPrompt) * 1000) / 10
              : 0;
            const nextOffset = cached.offset + lastNl + 1;
            const data = {
              id: convId,
              updatedAt: nextAcc.maxTs,
              lastTurn: nextAcc.lastTurn,
              convCacheHitRate,
              turnCount: nextAcc.turnCount,
            };
            touchTxCache(filePath, {
              mtimeMs: nextOffset === size ? mtimeMs : cached.mtimeMs,
              size: nextOffset,
              offset: nextOffset,
              acc: nextAcc,
              data,
            });
            return data;
          }
        }
      } catch {
        if (fh) await fh.close().catch(() => {});
      }
    }

    const rawBuf = await fsp.readFile(filePath);
    const lastNl = rawBuf.lastIndexOf(0x0a);
    const effectiveOffset = lastNl >= 0 ? lastNl + 1 : rawBuf.length;
    const content = rawBuf.subarray(0, effectiveOffset).toString('utf8');
    const acc = {
      maxTs: mtimeMs,
      totalInputTokens: 0,
      totalCacheReadTokens: 0,
      turnCount: 0,
      lastTurn: null,
    };
    applyJsonlBufferToAccumulator(acc, content, mtimeMs);

    const totalPromptTokens = acc.totalInputTokens + acc.totalCacheReadTokens;
    const convCacheHitRate = totalPromptTokens > 0
      ? Math.round((acc.totalCacheReadTokens / totalPromptTokens) * 1000) / 10
      : 0;

    const data = {
      id: convId,
      updatedAt: acc.maxTs,
      lastTurn: acc.lastTurn,
      convCacheHitRate,
      turnCount: acc.turnCount,
    };
    touchTxCache(filePath, {
      mtimeMs: effectiveOffset === rawBuf.length ? mtimeMs : 0,
      size: effectiveOffset,
      offset: effectiveOffset,
      acc,
      data,
    });
    return data;
  }

  function makeEmptyContext(convId) {
    const ubCfg = sanitizeUsageBarConfig(getUsageBarConfig());
    const limit = ubCfg.contextLimitK > 0 ? ubCfg.contextLimitK * 1000 : 512000;
    const recommendedLimit = Math.min(Math.round(limit * 0.9), ubCfg.contextWarnAtK * 1000);
    return {
      conversationId: convId || '',
      model: '',
      modelLabel: '新对话',
      modelFamily: 'gemini',
      isNewChat: true,
      contextTokens: 0,
      defaultContextLimit: 512000,
      contextLimit: limit,
      recommendedLimit,
      overRecommended: false,
      usedPct: 0,
      remainingPct: 100,
      cacheHitRate: 0,
      lastCacheHitRate: 0,
      convCacheHitRate: 0,
      turnCount: 0,
      outputTokens: 0,
      turnStamp: '',
    };
  }

  function buildContextResult(target) {
    const t = target.lastTurn;
    const ubCfg = sanitizeUsageBarConfig(getUsageBarConfig());
    const defaultLimit = getDefaultContextLimit(t.model);
    const limit = ubCfg.contextLimitK > 0 ? ubCfg.contextLimitK * 1000 : defaultLimit;
    const desiredWarn = ubCfg.contextWarnAtK * 1000;
    const recommendedLimit = desiredWarn < limit ? desiredWarn : Math.round(limit * 0.85);
    const overRecommended = t.contextTokens >= recommendedLimit;
    const usedPct = Math.min(100, Math.round((t.contextTokens / limit) * 1000) / 10);
    const remainingPct = Math.max(0, Math.round((100 - usedPct) * 10) / 10);
    const lastCacheHitRate = t.contextTokens > 0 ? Math.round((t.cacheReadTokens / t.contextTokens) * 1000) / 10 : 0;
    const convCacheHitRate = typeof target.convCacheHitRate === 'number' ? target.convCacheHitRate : lastCacheHitRate;
    const cacheHitRate = lastCacheHitRate > 0 ? lastCacheHitRate : convCacheHitRate;
    const modelFamily = detectModelFamily(t.model);

    return {
      conversationId: target.id,
      model: t.model,
      modelLabel: formatModelShort(t.model),
      modelFamily,
      isNewChat: false,
      contextTokens: t.contextTokens,
      defaultContextLimit: defaultLimit,
      contextLimit: limit,
      recommendedLimit,
      overRecommended,
      usedPct,
      remainingPct,
      cacheHitRate,
      lastCacheHitRate,
      convCacheHitRate,
      turnCount: target.turnCount || 1,
      outputTokens: t.outputTokens,
      turnStamp: `${target.id}:${t.stepIndex}:${t.ts}`,
    };
  }

  async function scanRecentTranscriptFiles() {
    const now = Date.now();
    let rootStat;
    try {
      rootStat = await fsp.stat(brainRoot);
    } catch {
      return [];
    }

    if (
      dirScanCache.items.length > 0 &&
      now - dirScanCache.scannedAt < DIR_SCAN_TTL_MS &&
      dirScanCache.rootMtimeMs === rootStat.mtimeMs
    ) {
      // Refresh top 6 candidates in parallel so active streaming turns update immediately
      const topSlice = dirScanCache.items.slice(0, 6);
      await Promise.all(
        topSlice.map(async (item) => {
          try {
            const st = await fsp.stat(item.txPath);
            if (st.isFile() && st.size > 0) {
              item.mtimeMs = st.mtimeMs;
              item.size = st.size;
            }
          } catch {}
        })
      );
      dirScanCache.items.sort((a, b) => b.mtimeMs - a.mtimeMs);
      return dirScanCache.items;
    }

    let entries;
    try {
      entries = await fsp.readdir(brainRoot, { withFileTypes: true });
    } catch {
      return [];
    }

    const dirs = entries.filter((d) => d.isDirectory() && UUID_RE.test(d.name));
    const files = [];
    const BATCH = 32;
    for (let i = 0; i < dirs.length; i += BATCH) {
      const slice = dirs.slice(i, i + BATCH);
      const chunkRes = await Promise.all(
        slice.map(async (d) => {
          const txPath = path.join(brainRoot, d.name, '.system_generated', 'logs', 'transcript.jsonl');
          try {
            const st = await fsp.stat(txPath);
            if (st.isFile() && st.size > 0) {
              return { txPath, id: d.name, mtimeMs: st.mtimeMs, size: st.size };
            }
          } catch {}
          return null;
        })
      );
      for (const item of chunkRes) {
        if (item) files.push(item);
      }
    }

    files.sort((a, b) => b.mtimeMs - a.mtimeMs);
    dirScanCache = { scannedAt: now, rootMtimeMs: rootStat.mtimeMs, items: files };
    return files;
  }

  async function readActiveContext(preferredConvId, isNewChat) {
    const cleanConvId = typeof preferredConvId === 'string' && UUID_RE.test(preferredConvId.trim())
      ? preferredConvId.trim()
      : '';
    if (isNewChat) {
      return makeEmptyContext(cleanConvId);
    }

    // O(1) direct lookup when active conversation UUID is known
    if (cleanConvId) {
      const directPath = path.join(brainRoot, cleanConvId, '.system_generated', 'logs', 'transcript.jsonl');
      try {
        const st = await fsp.stat(directPath);
        if (st.isFile() && st.size > 0) {
          const parsed = await parseTranscriptSummary(directPath, cleanConvId, st.mtimeMs, st.size);
          if (parsed && parsed.lastTurn) {
            return buildContextResult(parsed);
          }
        }
      } catch {
        // Conversation transcript not written yet
      }
      return makeEmptyContext(cleanConvId);
    }

    const files = await scanRecentTranscriptFiles();
    if (files.length === 0) return makeEmptyContext('');

    for (const f of files.slice(0, 6)) {
      const parsed = await parseTranscriptSummary(f.txPath, f.id, f.mtimeMs, f.size);
      if (parsed && parsed.lastTurn) {
        return buildContextResult(parsed);
      }
    }
    return makeEmptyContext('');
  }

  function readAgyVersion(exePath, mtimeMs) {
    const cached = versionCache.get(exePath);
    if (cached && cached.mtimeMs === mtimeMs) return cached.version;
    let ver = '';
    try {
      const isCmd = /\.(?:cmd|bat)$/i.test(exePath);
      const out = isCmd
        ? execFileSync('cmd.exe', ['/d', '/s', '/c', `"${exePath}" --version`], {
            encoding: 'utf8',
            windowsHide: true,
            timeout: 2500,
          })
        : execFileSync(exePath, ['--version'], {
            encoding: 'utf8',
            windowsHide: true,
            timeout: 2500,
          });
      const firstLine = String(out || '').trim().split(/\r?\n/)[0] || '';
      const m = firstLine.match(/(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/);
      ver = m ? m[1] : firstLine.slice(0, 32);
    } catch {
      ver = '';
    }
    versionCache.set(exePath, { mtimeMs, version: ver });
    return ver;
  }

  function resolveAgyBinary(forceReprobe = false) {
    if (resolveBinaryOverride) {
      return resolveBinaryOverride(forceReprobe);
    }

    const now = Date.now();
    if (!forceReprobe && binCache.checkedAt > 0) {
      if (binCache.found && now - binCache.checkedAt < BIN_HIT_TTL_MS && fs.existsSync(binCache.exePath)) {
        return binCache;
      }
      if (!binCache.found && now - binCache.checkedAt < BIN_MISS_TTL_MS) {
        return binCache;
      }
    }

    const home = os.homedir();
    const localAppData = process.env.LOCALAPPDATA || '';
    const appData = process.env.APPDATA || '';
    const candidates = [
      path.join(installRoot, 'tools', 'agy', 'bin', 'agy.exe'),
      path.join(installRoot, 'tools', 'agy', 'agy.exe'),
      localAppData ? path.join(localAppData, 'agy', 'bin', 'agy.exe') : '',
      path.join(home, '.local', 'bin', 'agy.exe'),
      appData ? path.join(appData, 'npm', 'agy.cmd') : '',
    ].filter(Boolean);

    let foundPath = '';
    for (const candidate of candidates) {
      try {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          foundPath = candidate;
          break;
        }
      } catch {}
    }

    if (!foundPath && process.platform === 'win32') {
      try {
        const whereOut = execFileSync('where.exe', ['agy'], {
          encoding: 'utf8',
          windowsHide: true,
          timeout: 1500,
        });
        const lines = String(whereOut || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
        for (const line of lines) {
          if (fs.existsSync(line)) {
            foundPath = line;
            break;
          }
        }
      } catch {}
    }

    if (!foundPath) {
      binCache = { checkedAt: now, found: false, exePath: '', version: '', mtimeMs: 0 };
      return binCache;
    }

    let mtimeMs = 0;
    try {
      mtimeMs = fs.statSync(foundPath).mtimeMs;
    } catch {}
    const version = readAgyVersion(foundPath, mtimeMs);
    binCache = { checkedAt: now, found: true, exePath: foundPath, version, mtimeMs };
    return binCache;
  }

  function suppressAgyBgUpdater() {
    try {
      const cliDir = path.join(os.homedir(), '.gemini', 'antigravity-cli');
      const stampPath = path.join(cliDir, 'last_check.timestamp');
      const now = new Date();
      if (!fs.existsSync(stampPath)) {
        fs.mkdirSync(cliDir, { recursive: true });
        fs.writeFileSync(stampPath, '', 'utf8');
      }
      fs.utimesSync(stampPath, now, now);
    } catch {
      // ignore
    }
  }

  function normalizeProxyUrl(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) return s;
    return 'http://' + s;
  }

  function resolveProxyEnv() {
    if (
      process.env.HTTPS_PROXY ||
      process.env.https_proxy ||
      process.env.HTTP_PROXY ||
      process.env.http_proxy ||
      process.env.ALL_PROXY ||
      process.env.all_proxy
    ) {
      return {};
    }
    if (process.platform !== 'win32') return {};
    try {
      const out = execFileSync(
        'reg.exe',
        ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'],
        { encoding: 'utf8', windowsHide: true, timeout: 1500 }
      );
      const enableMatch = out.match(/^\s*ProxyEnable\s+REG_DWORD\s+0x([0-9a-f]+)/im);
      if (!enableMatch || parseInt(enableMatch[1], 16) !== 1) return {};
      const serverMatch = out.match(/^\s*ProxyServer\s+REG_SZ\s+(.+)$/im);
      if (!serverMatch) return {};
      const rawServer = serverMatch[1].trim();
      if (!rawServer) return {};

      let httpProxy = '';
      let httpsProxy = '';
      if (rawServer.includes('=')) {
        const entries = rawServer.split(';');
        for (const item of entries) {
          const idx = item.indexOf('=');
          if (idx <= 0) continue;
          const k = item.slice(0, idx).trim().toLowerCase();
          const v = normalizeProxyUrl(item.slice(idx + 1));
          if (!v) continue;
          if (k === 'http') httpProxy = v;
          else if (k === 'https') httpsProxy = v;
          else if (k === 'socks' && !httpProxy && !httpsProxy) {
            const socksUrl = /^socks/i.test(item.slice(idx + 1).trim())
              ? item.slice(idx + 1).trim()
              : 'socks5://' + item.slice(idx + 1).trim();
            httpProxy = socksUrl;
            httpsProxy = socksUrl;
          }
        }
        if (!httpsProxy && httpProxy) httpsProxy = httpProxy;
        if (!httpProxy && httpsProxy) httpProxy = httpsProxy;
      } else {
        const url = normalizeProxyUrl(rawServer);
        httpProxy = url;
        httpsProxy = url;
      }

      if (!httpProxy && !httpsProxy) return {};
      const baseNoProxy = process.env.NO_PROXY || process.env.no_proxy || '';
      const noProxyParts = baseNoProxy ? baseNoProxy.split(',').map((x) => x.trim()).filter(Boolean) : [];
      for (const local of ['localhost', '127.0.0.1', '::1']) {
        if (!noProxyParts.includes(local)) noProxyParts.push(local);
      }
      const noProxy = noProxyParts.join(',');
      return {
        HTTP_PROXY: httpProxy,
        HTTPS_PROXY: httpsProxy,
        http_proxy: httpProxy,
        https_proxy: httpsProxy,
        NO_PROXY: noProxy,
        no_proxy: noProxy,
      };
    } catch {
      return {};
    }
  }

  function hasOAuthStarted(logText) {
    return /consumerOAuth:\s*starting OAuth flow|Print mode:\s*triggering interactive OAuth/i.test(String(logText || ''));
  }

  function hasAuthSucceeded(logText) {
    return /consumerOAuth:\s*(?:token acquired|authentication completed successfully)|ChainedAuth:\s*(?:interactive auth completed|authenticated via keyring)|OAuth:\s*authenticated successfully|Print mode:\s*silent auth succeeded|Print mode:\s*running slash command \/usage/i.test(
      String(logText || '')
    );
  }

  // Note: agy ALWAYS logs "You are not logged into Antigravity" during early startup
  // BEFORE keyring silent auth runs; never treat that startup warning as an auth failure.
  function hasAuthFailedOrNotLoggedIn(logText) {
    const text = String(logText || '');
    if (hasAuthSucceeded(text)) return false;
    return /Print mode:\s*(?:silent auth failed|triggering interactive OAuth)|consumerOAuth:.*(?:failed|error|canceled|timeout)|invalid_grant|token refresh failed/i.test(
      text
    );
  }

  function readLogTailSafe(logPath) {
    if (!logPath) return '';
    try {
      if (!fs.existsSync(logPath)) return '';
      return fs.readFileSync(logPath, 'utf8');
    } catch {
      return '';
    }
  }

  function buildBrowserLoginWatcherPsScript(captureBaseline) {
    return [
      '$ErrorActionPreference = "SilentlyContinue"',
      '$uiaReady = $false',
      'try {',
      '  Add-Type -AssemblyName UIAutomationClient',
      '  Add-Type -AssemblyName UIAutomationTypes',
      '  $uiaReady = $true',
      '} catch {}',
      '$browsers = @("chrome","msedge","brave","firefox","opera","vivaldi","360chrome","qqbrowser")',
      '$pattern = "(Google\\s*(账号|帳號|Accounts?)|accounts\\.google\\.com|oauth-callback|antigravity\\.google|Sign in\\s*-\\s*Google|登录\\s*-\\s*Google|登入\\s*-\\s*Google|Choose an account|选择账号|2-Step Verification|两步验证|Verify it.?s you|验证您的身份)"',
      'function Get-OAuthTabCount {',
      '  $count = 0',
      '  $procs = Get-Process -Name $browsers -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 }',
      '  foreach ($p in $procs) {',
      '    $windowMatched = $false',
      '    if ($uiaReady) {',
      '      try {',
      '        $el = [System.Windows.Automation.AutomationElement]::FromHandle($p.MainWindowHandle)',
      '        if ($el -ne $null) {',
      '          $cond = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::TabItem)',
      '          $tabs = $el.FindAll([System.Windows.Automation.TreeScope]::Descendants, $cond)',
      '          if ($tabs -ne $null -and $tabs.Count -gt 0) {',
      '            $windowMatched = $true',
      '            foreach ($t in $tabs) {',
      '              $name = $t.Current.Name',
      '              if ($name -and ($name -match $pattern)) { $count++ }',
      '            }',
      '          }',
      '        }',
      '      } catch {}',
      '    }',
      '    if (-not $windowMatched) {',
      '      $title = $p.MainWindowTitle',
      '      if ($title -and ($title -match $pattern)) { $count++ }',
      '    }',
      '  }',
      '  return $count',
      '}',
      captureBaseline ? '$baseline = Get-OAuthTabCount' : '$baseline = 0',
      '[Console]::WriteLine("READY:" + $baseline)',
      '[Console]::Out.Flush()',
      '$seen = $false',
      '$missingStreak = 0',
      'while ($true) {',
      '  Start-Sleep -Milliseconds 1800',
      '  $cnt = Get-OAuthTabCount',
      '  if (($baseline -eq 0 -and $cnt -ge 1) -or ($baseline -gt 0 -and $cnt -gt $baseline)) {',
      '    if (-not $seen) {',
      '      $seen = $true',
      '      [Console]::WriteLine("SEEN:" + $cnt)',
      '      [Console]::Out.Flush()',
      '    }',
      '    $missingStreak = 0',
      '  } elseif ($seen) {',
      '    $missingStreak++',
      '    if ($missingStreak -ge 2) {',
      '      [Console]::WriteLine("CLOSED")',
      '      [Console]::Out.Flush()',
      '      break',
      '    }',
      '  }',
      '}',
    ].join('\n');
  }

  function startBrowserLoginWatcher(options) {
    const opts = options && typeof options === 'object' ? options : {};
    const captureBaseline = Boolean(opts.captureBaseline);
    const onClosed = typeof opts.onClosed === 'function' ? opts.onClosed : null;
    if (process.platform !== 'win32') {
      return { readyPromise: Promise.resolve(), stop() {} };
    }

    let stopped = false;
    let closedEmitted = false;
    let ps = null;
    let resolveReady = null;
    const readyPromise = new Promise((resolve) => {
      resolveReady = resolve;
      setTimeout(resolve, 1500);
    });

    try {
      const script = buildBrowserLoginWatcherPsScript(captureBaseline);
      const encoded = Buffer.from(script, 'utf16le').toString('base64');
      ps = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded],
        {
          cwd: os.tmpdir(),
          stdio: ['ignore', 'pipe', 'ignore'],
          windowsHide: true,
        }
      );
      let buf = '';
      ps.stdout.on('data', (chunk) => {
        if (stopped) return;
        buf += chunk.toString('utf8');
        const lines = buf.split(/\r?\n/);
        buf = lines.pop() || '';
        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line) continue;
          if (line.startsWith('READY:')) {
            if (resolveReady) resolveReady();
          } else if (line === 'CLOSED' && !closedEmitted) {
            closedEmitted = true;
            if (onClosed) onClosed();
          }
        }
      });
      ps.on('error', () => {
        if (resolveReady) resolveReady();
      });
      ps.on('close', () => {
        if (resolveReady) resolveReady();
      });
    } catch {
      if (resolveReady) resolveReady();
    }

    return {
      readyPromise,
      stop() {
        if (stopped) return;
        stopped = true;
        try {
          if (ps && !ps.killed) ps.kill();
        } catch {
          // ignore
        }
        ps = null;
      },
    };
  }

  function killProcessSafe(child) {
    if (!child) return;
    try {
      if (child.__isConPtyWrapper && child.stdin && !child.stdin.destroyed) {
        try { child.stdin.write('__AGY_CANCEL__\n'); } catch {}
        setTimeout(() => {
          try { if (!child.killed) child.kill(); } catch {}
        }, 400).unref();
        return;
      }
      if (!child.killed) child.kill();
    } catch {
      // ignore
    }
  }

  function unlinkSafe(filePath) {
    if (!filePath) return;
    try {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch {
      // ignore
    }
  }

  const ptyRunnerPs1 = path.join(installRoot, 'lib', 'win-pty-runner.ps1');

  function spawnAgyCommand(exePath, args, spawnEnv, interactive = false) {
    if (interactive && process.platform === 'win32' && !/\.(?:cmd|bat)$/i.test(exePath) && fs.existsSync(ptyRunnerPs1)) {
      const logArg = args.find((a) => String(a).startsWith('--log-file='));
      const logPath = logArg ? String(logArg).slice('--log-file='.length) : path.join(os.tmpdir(), `agy-pty-${process.pid}.log`);
      const child = spawn(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy',
          'Bypass',
          '-WindowStyle',
          'Hidden',
          '-File',
          ptyRunnerPs1,
          '-ExePath',
          exePath,
          '-LogFile',
          logPath,
        ],
        {
          cwd: os.tmpdir(),
          env: spawnEnv,
          stdio: ['pipe', 'pipe', 'pipe'],
          windowsHide: true,
        }
      );
      child.__isConPtyWrapper = true;
      return child;
    }
    const stdio = [interactive ? 'pipe' : 'ignore', 'pipe', 'pipe'];
    if (/\.(?:cmd|bat)$/i.test(exePath)) {
      const quotedArgs = args.map((a) => `"${String(a).replace(/"/g, '""')}"`).join(' ');
      return spawn('cmd.exe', ['/d', '/s', '/c', `""${exePath}" ${quotedArgs}"`], {
        cwd: os.tmpdir(),
        env: spawnEnv,
        stdio,
        windowsHide: true,
      });
    }
    return spawn(exePath, args, {
      cwd: os.tmpdir(),
      env: spawnEnv,
      stdio,
      windowsHide: true,
    });
  }

  function hasCodePrompt(text) {
    return /paste the authorization code|authorization code here|enter.*authorization code/i.test(String(text || ''));
  }

  function execAgyUsage(exePath, options) {
    if (execUsageOverride) {
      return execUsageOverride(exePath, options);
    }
    suppressAgyBgUpdater();
    const opts = options && typeof options === 'object' ? options : {};
    const interactive = Boolean(opts.interactive);
    const onOAuthStarted = typeof opts.onOAuthStarted === 'function' ? opts.onOAuthStarted : null;
    const onCodePrompt = typeof opts.onCodePrompt === 'function' ? opts.onCodePrompt : null;
    const onAuthCompleted = typeof opts.onAuthCompleted === 'function' ? opts.onAuthCompleted : null;
    const onCancelRegister = typeof opts.onCancelRegister === 'function' ? opts.onCancelRegister : null;
    const onSubmitCodeRegister = typeof opts.onSubmitCodeRegister === 'function' ? opts.onSubmitCodeRegister : null;

    return new Promise(async (resolve, reject) => {
      const tmpLog = path.join(
        os.tmpdir(),
        `agy-usage-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.log`
      );

      let settled = false;
      let oauthStarted = false;
      let codePromptSeen = false;
      let codeSubmitted = false;
      let authCompleted = false;
      let child = null;
      let watcher = null;
      let logPollTimer = null;
      let phaseTimer = null;

      function clearTimers() {
        if (logPollTimer) {
          clearInterval(logPollTimer);
          logPollTimer = null;
        }
        if (phaseTimer) {
          clearTimeout(phaseTimer);
          phaseTimer = null;
        }
      }

      function stopWatcher() {
        if (watcher) {
          try { watcher.stop(); } catch {}
          watcher = null;
        }
      }

      function finish(err, value) {
        if (settled) return;
        settled = true;
        clearTimers();
        stopWatcher();
        if (onCancelRegister) onCancelRegister(null, cancelFn);
        if (onSubmitCodeRegister) onSubmitCodeRegister(null, submitCodeFn);
        setTimeout(() => unlinkSafe(tmpLog), 800);
        if (err) reject(err);
        else resolve(value);
      }

      function makeTypedError(code, message) {
        const e = new Error(message);
        e.code = code;
        return e;
      }

      function handleBrowserClosed() {
        if (settled || authCompleted || codePromptSeen || codeSubmitted) return;
        const latestLog = readLogTailSafe(tmpLog);
        if (hasAuthSucceeded(latestLog)) {
          markAuthCompleted();
          return;
        }
        const proc = child;
        finish(makeTypedError('AUTH_WINDOW_CLOSED', '登录窗口已关闭，尚未完成登录'));
        killProcessSafe(proc);
      }

      function markAuthCompleted() {
        if (authCompleted || settled) return;
        authCompleted = true;
        stopWatcher();
        if (phaseTimer) {
          clearTimeout(phaseTimer);
          phaseTimer = null;
        }
        if (onAuthCompleted) onAuthCompleted();
        phaseTimer = setTimeout(() => {
          if (settled) return;
          const proc = child;
          finish(makeTypedError('FETCH_TIMEOUT_AFTER_AUTH', '登录已成功，拉取额度较慢将在后台继续同步'));
          killProcessSafe(proc);
        }, POST_AUTH_FETCH_TIMEOUT_MS);
      }

      function markCodePromptSeen() {
        if (codePromptSeen || settled) return;
        codePromptSeen = true;
        // Stop auto-killing when browser tab closes: user may copy the code and close the tab before pasting.
        stopWatcher();
        if (!oauthStarted) {
          markOAuthStarted();
        }
        if (onCodePrompt) onCodePrompt();
      }

      function markOAuthStarted() {
        if (oauthStarted || settled) return;
        oauthStarted = true;
        if (phaseTimer) {
          clearTimeout(phaseTimer);
          phaseTimer = null;
        }
        if (onOAuthStarted) onOAuthStarted();
      }

      function inspectLog() {
        if (settled) return;
        const logText = readLogTailSafe(tmpLog);
        if (!logText) return;
        if (!authCompleted && hasAuthSucceeded(logText)) {
          markAuthCompleted();
          return;
        }
        if (!interactive && !authCompleted && hasAuthFailedOrNotLoggedIn(logText)) {
          const proc = child;
          finish(makeTypedError('AUTH_REQUIRED', '登录状态已失效，需要更新登录'));
          killProcessSafe(proc);
          return;
        }
        if (!oauthStarted && hasOAuthStarted(logText)) {
          markOAuthStarted();
        }
      }

      const cancelFn = function (reasonCode) {
        if (settled) return;
        const proc = child;
        finish(makeTypedError(reasonCode || 'AUTH_CANCELLED', '已取消等待登录'));
        killProcessSafe(proc);
      };
      const submitCodeFn = function (rawCode) {
        if (settled || !interactive || !child || !child.stdin || child.stdin.destroyed) {
          return false;
        }
        const clean = String(rawCode || '')
          .split(/\r?\n/)
          .map((s) => s.trim())
          .find(Boolean) || '';
        if (!clean) return false;
        try {
          codeSubmitted = true;
          stopWatcher();
          child.stdin.write(clean + '\n');
          if (phaseTimer) {
            clearTimeout(phaseTimer);
            phaseTimer = null;
          }
          if (onAuthCompleted) onAuthCompleted();
          phaseTimer = setTimeout(() => {
            if (settled) return;
            const latestLog = readLogTailSafe(tmpLog);
            const proc = child;
            if (hasAuthSucceeded(latestLog)) {
              finish(makeTypedError('FETCH_TIMEOUT_AFTER_AUTH', '登录已成功，拉取额度较慢将在后台继续同步'));
            } else {
              finish(makeTypedError('FETCH_TIMEOUT', '提交授权码后同步额度超时'));
            }
            killProcessSafe(proc);
          }, POST_AUTH_FETCH_TIMEOUT_MS);
          return true;
        } catch {
          return false;
        }
      };
      if (onCancelRegister) onCancelRegister(cancelFn, cancelFn);
      if (interactive && onSubmitCodeRegister) onSubmitCodeRegister(submitCodeFn, submitCodeFn);

      const spawnEnv = Object.assign({}, process.env, resolveProxyEnv());
      try {
        child = spawnAgyCommand(exePath, ['-p=/usage', '--print-timeout=0s', '--log-file=' + tmpLog], spawnEnv, interactive);
      } catch (err) {
        finish(err);
        return;
      }
      if (child.stdin) {
        child.stdin.on('error', () => {});
      }

      let stdout = '';
      let stderr = '';

      phaseTimer = setTimeout(() => {
        if (settled) return;
        inspectLog();
        if (settled || oauthStarted || authCompleted || codeSubmitted) return;
        const logText = readLogTailSafe(tmpLog);
        const proc = child;
        if (hasAuthFailedOrNotLoggedIn(logText)) {
          finish(makeTypedError('AUTH_REQUIRED', '登录状态已失效，需要更新登录'));
        } else {
          finish(makeTypedError('FETCH_TIMEOUT', '同步官方限额超时'));
        }
        killProcessSafe(proc);
      }, interactive ? INTERACTIVE_START_TIMEOUT_MS : SILENT_AUTH_TIMEOUT_MS);

      logPollTimer = setInterval(inspectLog, 400);

      child.stdout.on('data', (d) => {
        const chunk = d.toString('utf8');
        stdout += chunk;
        if (interactive && !codePromptSeen && hasCodePrompt(stdout)) {
          markCodePromptSeen();
        }
      });
      child.stderr.on('data', (d) => {
        const chunk = d.toString('utf8');
        stderr += chunk;
        if (interactive && !codePromptSeen && hasCodePrompt(stderr)) {
          markCodePromptSeen();
        }
      });
      child.on('error', (err) => {
        if (err && err.code === 'ENOENT') {
          binCache.checkedAt = 0;
          finish(makeTypedError('DEP_MISSING', '未检测到 agy CLI'));
          return;
        }
        finish(err);
      });
      child.on('close', (code) => {
        if (settled) return;
        const logText = readLogTailSafe(tmpLog);
        const combinedOut = (stdout + '\n' + stderr).trim();
        if (code === 0 && combinedOut) {
          finish(null, combinedOut);
          return;
        }
        if (hasAuthSucceeded(logText)) {
          if (combinedOut) {
            finish(null, combinedOut);
          } else {
            finish(makeTypedError('FETCH_TIMEOUT_AFTER_AUTH', '登录已成功，正在同步额度'));
          }
          return;
        }
        if (codeSubmitted && !hasAuthSucceeded(logText)) {
          finish(makeTypedError('AUTH_CODE_INVALID', '授权码无效或已超过 60 秒有效期，请重新点击登录获取新授权码'));
          return;
        }
        if (!hasAuthSucceeded(logText) && (oauthStarted || hasOAuthStarted(logText) || hasAuthFailedOrNotLoggedIn(logText))) {
          const isTimeout = /authentication failed or timed out|timeout 60s/i.test(combinedOut + '\n' + logText);
          finish(makeTypedError(
            isTimeout ? 'AUTH_TIMEOUT' : 'AUTH_REQUIRED',
            isTimeout ? '本次 60 秒授权窗口已到期，请点击重新获取新授权码' : '尚未完成登录，需要更新登录状态'
          ));
          return;
        }
        finish(new Error(sanitizePublicError(stderr || stdout) || `agy exited ${code}`));
      });
    });
  }

  const depInstallState = {
    inFlight: null,
    child: null,
    lastError: '',
  };

  function runOfficialAgyInstall() {
    if (runInstallOverride) {
      return runInstallOverride();
    }
    if (process.platform !== 'win32') {
      return Promise.reject(new Error('自动安装仅支持 Windows PowerShell'));
    }
    return new Promise((resolve, reject) => {
      const psScript = [
        '$ErrorActionPreference = "Stop"',
        '$ProgressPreference = "SilentlyContinue"',
        '[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12',
        '$content = Invoke-RestMethod -Uri "https://antigravity.google/cli/install.ps1" -UseBasicParsing -TimeoutSec 45',
        'if (-not $content) { throw "无法获取官方安装脚本" }',
        '& ([scriptblock]::Create($content))',
      ].join('\n');
      const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
      const spawnEnv = Object.assign({}, process.env, resolveProxyEnv());
      let settled = false;
      let stderr = '';
      let child = null;

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        killProcessSafe(child);
        depInstallState.child = null;
        reject(new Error('下载安装 agy CLI 超时，请检查网络连接或复制命令在终端手动安装'));
      }, INSTALL_CLI_TIMEOUT_MS);

      try {
        child = spawn(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded],
          {
            cwd: os.tmpdir(),
            env: spawnEnv,
            stdio: ['ignore', 'pipe', 'pipe'],
            windowsHide: true,
          }
        );
        depInstallState.child = child;
      } catch (err) {
        clearTimeout(timer);
        return reject(err);
      }

      child.stderr.on('data', (d) => { stderr += d.toString('utf8'); });
      child.on('error', (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        depInstallState.child = null;
        reject(err);
      });
      child.on('close', (code) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        depInstallState.child = null;
        const bin = resolveAgyBinary(true);
        if (bin.found) {
          resolve(bin);
          return;
        }
        const reason = sanitizePublicError(stderr) || `安装脚本退出码 ${code}`;
        reject(new Error(reason));
      });
    });
  }

  const quotaState = {
    fetchedAt: 0,
    lastAttemptAt: 0,
    lastTurnStamp: '',
    groups: null,
    planNote: '',
    error: null,
    inFlight: null,
    activeCancel: null,
    activeSubmitCode: null,
    codePromptSeen: false,
    oauthExpiresAt: 0,
    authStatus: 'ok',
    authReason: '',
    autoPaused: false,
  };

  function triggerQuotaRefresh(options) {
    const opts = options && typeof options === 'object' ? options : {};
    const interactive = Boolean(opts.interactive);
    const bin = resolveAgyBinary(Boolean(opts.reprobeDep));
    if (!bin.found) {
      return Promise.resolve(quotaState);
    }

    if (quotaState.inFlight) {
      if (interactive && quotaState.authStatus !== 'waiting' && quotaState.authStatus !== 'syncing') {
        if (typeof quotaState.activeCancel === 'function') {
          try { quotaState.activeCancel('AUTH_SUPERSEDED'); } catch {}
        }
      } else {
        return quotaState.inFlight;
      }
    }

    if (interactive) {
      quotaState.authStatus = 'waiting';
      quotaState.authReason = '';
      quotaState.codePromptSeen = false;
      quotaState.oauthExpiresAt = Date.now() + OAUTH_CODE_WINDOW_MS;
      quotaState.error = null;
    }

    quotaState.lastAttemptAt = Date.now();
    const runPromise = (async () => {
      let scheduleFollowupSilentFetch = false;
      try {
        const raw = await execAgyUsage(bin.exePath, {
          interactive,
          onOAuthStarted: () => {
            quotaState.authStatus = 'waiting';
            quotaState.authReason = '';
            quotaState.oauthExpiresAt = Date.now() + OAUTH_CODE_WINDOW_MS;
            quotaState.autoPaused = true;
            quotaState.error = null;
          },
          onCodePrompt: () => {
            quotaState.codePromptSeen = true;
            quotaState.oauthExpiresAt = Date.now() + OAUTH_CODE_WINDOW_MS;
            if (quotaState.authStatus !== 'syncing') {
              quotaState.authStatus = 'waiting';
            }
          },
          onAuthCompleted: () => {
            quotaState.oauthExpiresAt = 0;
            if (quotaState.authStatus === 'waiting') {
              quotaState.authStatus = 'syncing';
            }
          },
          onCancelRegister: (fn, owner) => {
            if (fn) {
              quotaState.activeCancel = fn;
            } else if (!owner || quotaState.activeCancel === owner) {
              quotaState.activeCancel = null;
            }
          },
          onSubmitCodeRegister: (fn, owner) => {
            if (fn) {
              quotaState.activeSubmitCode = fn;
            } else if (!owner || quotaState.activeSubmitCode === owner) {
              quotaState.activeSubmitCode = null;
              quotaState.codePromptSeen = false;
            }
          },
        });
        let parsed = parseQuotaTsv(raw);
        // If ConPTY interactive login succeeded and persisted keyring credentials but terminal formatting mangled the TSV,
        // run one fast silent fetch to retrieve clean stdout TSV.
        if (!parsed && interactive && !execUsageOverride) {
          try {
            const cleanRaw = await execAgyUsage(bin.exePath, { interactive: false });
            parsed = parseQuotaTsv(cleanRaw);
          } catch {}
        }
        if (parsed) {
          quotaState.groups = parsed;
          quotaState.planNote = '';
          quotaState.fetchedAt = Date.now();
          quotaState.error = null;
          quotaState.authStatus = 'ok';
          quotaState.authReason = '';
          quotaState.autoPaused = false;
        } else {
          const text = String(raw || '').trim();
          if (/workspace|credits|enterprise|pay as you go|team/i.test(text)) {
            quotaState.planNote = sanitizePublicError(text.split(/\r?\n/)[0]);
            quotaState.fetchedAt = Date.now();
            quotaState.error = null;
            quotaState.authStatus = 'ok';
            quotaState.authReason = '';
            quotaState.autoPaused = false;
          } else {
            quotaState.error = '暂未返回可解析的额度数据';
            quotaState.authStatus = 'ok';
            quotaState.authReason = '';
            quotaState.autoPaused = false;
          }
        }
      } catch (err) {
        const code = err && err.code ? String(err.code) : '';
        quotaState.oauthExpiresAt = 0;
        if (code === 'AUTH_SUPERSEDED') {
          return quotaState;
        }
        if (code === 'DEP_MISSING') {
          quotaState.error = null;
          return quotaState;
        }
        if (code === 'FETCH_TIMEOUT_AFTER_AUTH') {
          // Credentials were already saved to keyring! Never downgrade back to 'required'.
          quotaState.authStatus = 'ok';
          quotaState.authReason = '';
          quotaState.autoPaused = false;
          quotaState.error = null;
          scheduleFollowupSilentFetch = true;
          return quotaState;
        }
        const msg = sanitizePublicError(err && err.message ? err.message : String(err));
        quotaState.error = msg;
        if (code === 'AUTH_WINDOW_CLOSED') {
          quotaState.authStatus = 'required';
          quotaState.authReason = 'closed';
          quotaState.autoPaused = true;
        } else if (code === 'AUTH_CANCELLED') {
          quotaState.authStatus = 'required';
          quotaState.authReason = 'cancelled';
          quotaState.autoPaused = true;
        } else if (code === 'AUTH_CODE_INVALID') {
          quotaState.authStatus = 'required';
          quotaState.authReason = 'invalid_code';
          quotaState.autoPaused = true;
        } else if (code === 'AUTH_TIMEOUT') {
          quotaState.authStatus = 'required';
          quotaState.authReason = 'timeout';
          quotaState.autoPaused = true;
        } else if (code === 'AUTH_REQUIRED') {
          quotaState.authStatus = 'required';
          quotaState.authReason = 'unauthenticated';
          quotaState.autoPaused = true;
        } else if (quotaState.authStatus === 'waiting' || quotaState.authStatus === 'syncing') {
          // Transient network timeout without auth failure: return to ok so silent retry can run
          quotaState.authStatus = 'ok';
          quotaState.authReason = '';
          quotaState.autoPaused = false;
        }
      } finally {
        if (quotaState.inFlight === runPromise) {
          quotaState.inFlight = null;
        }
        if (scheduleFollowupSilentFetch && !execUsageOverride) {
          setTimeout(() => {
            triggerQuotaRefresh({ interactive: false }).catch(() => {});
          }, 300).unref?.();
        }
      }
      return quotaState;
    })();

    quotaState.inFlight = runPromise;
    return runPromise;
  }

  function buildQuotaPayload(reprobeDep = false) {
    const bin = resolveAgyBinary(reprobeDep);
    let depStatus = 'installed';
    if (depInstallState.inFlight) {
      depStatus = 'installing';
    } else if (!bin.found) {
      depStatus = depInstallState.lastError ? 'install_failed' : 'missing';
    }
    return {
      depStatus,
      depVersion: bin.found ? bin.version : '',
      depError: !bin.found ? depInstallState.lastError : '',
      installCmd: AGY_INSTALL_COMMAND,
      fetchedAt: quotaState.fetchedAt,
      loading: Boolean(quotaState.inFlight),
      groups: quotaState.groups,
      planNote: quotaState.planNote,
      error: bin.found ? quotaState.error : null,
      authStatus: bin.found ? quotaState.authStatus : 'ok',
      authReason: bin.found ? quotaState.authReason : '',
      oauthExpiresAt: bin.found && quotaState.authStatus === 'waiting' ? quotaState.oauthExpiresAt : 0,
      canSubmitCode: Boolean(bin.found && quotaState.authStatus === 'waiting' && typeof quotaState.activeSubmitCode === 'function'),
      autoPaused: bin.found ? quotaState.autoPaused : false,
    };
  }

  async function collectSnapshot(opts) {
    const options = opts && typeof opts === 'object' ? opts : {};
    const preferredConvId = typeof options.conversationId === 'string' ? options.conversationId : '';
    const isNewChat = options.isNewChat === true;
    const forceQuota = options.forceQuota === true;
    const reprobeDep = options.reprobeDep === true || forceQuota;

    const ubCfg = sanitizeUsageBarConfig(getUsageBarConfig());
    const wantsContext = ubCfg.enabled && ubCfg.showContext;
    const wantsAnyQuota = ubCfg.enabled && (ubCfg.showGemini || ubCfg.showClaude) && (ubCfg.showFiveHour || ubCfg.showWeekly);

    const context = (wantsContext || forceQuota || options.includeContext === true)
      ? await readActiveContext(preferredConvId, isNewChat)
      : makeEmptyContext(preferredConvId);

    const bin = resolveAgyBinary(reprobeDep);
    if (bin.found) {
      depInstallState.lastError = '';
      const turnStamp = context ? context.turnStamp : '';
      const now = Date.now();
      const age = now - quotaState.fetchedAt;
      const attemptAge = now - quotaState.lastAttemptAt;
      const turnChanged = Boolean(turnStamp && turnStamp !== quotaState.lastTurnStamp);
      if (turnStamp) quotaState.lastTurnStamp = turnStamp;

      const isWaitingAuth = quotaState.authStatus === 'waiting' || quotaState.authStatus === 'syncing';
      if (!isWaitingAuth && (wantsAnyQuota || forceQuota)) {
        if (forceQuota) {
          quotaState.autoPaused = false;
          await triggerQuotaRefresh({ interactive: false, reprobeDep });
        } else if (!quotaState.autoPaused) {
          if (!quotaState.groups && quotaState.fetchedAt === 0) {
            if (quotaState.lastAttemptAt === 0 || attemptAge >= FAILURE_COOLDOWN_MS) {
              triggerQuotaRefresh({ interactive: false });
            }
          } else if (
            (age >= QUOTA_TTL_MS || (turnChanged && age >= MIN_TURN_QUOTA_REFRESH_MS)) &&
            attemptAge >= MIN_TURN_QUOTA_REFRESH_MS
          ) {
            triggerQuotaRefresh({ interactive: false });
          }
        }
      }
    }

    return {
      generatedAt: Date.now(),
      context,
      quota: buildQuotaPayload(false),
    };
  }

  async function startInteractiveLogin(opts) {
    const options = opts && typeof opts === 'object' ? opts : {};
    const preferredConvId = typeof options.conversationId === 'string' ? options.conversationId : '';
    const isNewChat = options.isNewChat === true;
    const bin = resolveAgyBinary(true);
    if (bin.found) {
      quotaState.autoPaused = false;
      triggerQuotaRefresh({ interactive: true });
    }
    const context = await readActiveContext(preferredConvId, isNewChat);
    return {
      generatedAt: Date.now(),
      context,
      quota: buildQuotaPayload(false),
    };
  }

  async function submitAuthCode(opts) {
    const options = opts && typeof opts === 'object' ? opts : {};
    const preferredConvId = typeof options.conversationId === 'string' ? options.conversationId : '';
    const isNewChat = options.isNewChat === true;
    const rawCode = typeof options.code === 'string' ? options.code : '';
    let submitted = false;
    if (typeof quotaState.activeSubmitCode === 'function') {
      submitted = Boolean(quotaState.activeSubmitCode(rawCode));
    }
    if (submitted) {
      await new Promise((r) => setTimeout(r, 250));
    }
    const context = await readActiveContext(preferredConvId, isNewChat);
    return {
      submitted,
      generatedAt: Date.now(),
      context,
      quota: buildQuotaPayload(false),
    };
  }

  async function cancelInteractiveLogin(opts) {
    const options = opts && typeof opts === 'object' ? opts : {};
    const preferredConvId = typeof options.conversationId === 'string' ? options.conversationId : '';
    const isNewChat = options.isNewChat === true;
    if (typeof quotaState.activeCancel === 'function') {
      try { quotaState.activeCancel('AUTH_CANCELLED'); } catch {}
    } else if (quotaState.authStatus === 'waiting') {
      quotaState.authStatus = 'required';
      quotaState.authReason = 'cancelled';
      quotaState.autoPaused = true;
    }
    const context = await readActiveContext(preferredConvId, isNewChat);
    return {
      generatedAt: Date.now(),
      context,
      quota: buildQuotaPayload(false),
    };
  }

  async function startInstallAgy(opts) {
    const options = opts && typeof opts === 'object' ? opts : {};
    const preferredConvId = typeof options.conversationId === 'string' ? options.conversationId : '';
    const isNewChat = options.isNewChat === true;

    const existing = resolveAgyBinary(true);
    if (existing.found) {
      depInstallState.lastError = '';
      quotaState.autoPaused = false;
      triggerQuotaRefresh({ interactive: false });
    } else if (!depInstallState.inFlight) {
      depInstallState.lastError = '';
      const task = (async () => {
        try {
          await runOfficialAgyInstall();
          depInstallState.lastError = '';
          quotaState.autoPaused = false;
          triggerQuotaRefresh({ interactive: false, reprobeDep: true });
        } catch (err) {
          depInstallState.lastError = sanitizePublicError(err && err.message ? err.message : String(err)) || '安装失败';
        } finally {
          if (depInstallState.inFlight === task) {
            depInstallState.inFlight = null;
          }
        }
      })();
      depInstallState.inFlight = task;
    }

    const context = await readActiveContext(preferredConvId, isNewChat);
    return {
      generatedAt: Date.now(),
      context,
      quota: buildQuotaPayload(false),
    };
  }

  function dispose() {
    if (typeof quotaState.activeCancel === 'function') {
      try { quotaState.activeCancel('AUTH_CANCELLED'); } catch {}
    }
    if (depInstallState.child) {
      killProcessSafe(depInstallState.child);
      depInstallState.child = null;
    }
  }

  return {
    collectSnapshot,
    startInteractiveLogin,
    submitAuthCode,
    cancelInteractiveLogin,
    startInstallAgy,
    resolveAgyBinary,
    dispose,
  };
}
