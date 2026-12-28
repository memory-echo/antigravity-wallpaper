// Antigravity Usage Status Bar (Slim Full-Width Frosted-Glass Pill - CDP Hot-Injected Client)
(function () {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window !== window.top) return;

  const USAGE_BAR_VER = 20;
  const initBoot = (window.__AGY_WP_BOOTSTRAP__ && typeof window.__AGY_WP_BOOTSTRAP__ === 'object')
    ? window.__AGY_WP_BOOTSTRAP__
    : {};
  const initSession = typeof initBoot.session === 'string' ? initBoot.session : '';
  const existing = window.__AGY_USAGE_BAR_INST__;
  if (existing && window.__AGY_USAGE_BAR_VER__ === USAGE_BAR_VER && window.__AGY_USAGE_BAR_SESSION__ === initSession) {
    if (initBoot.config && typeof window.__AGY_USAGE_BAR_APPLY__ === 'function') {
      window.__AGY_USAGE_BAR_APPLY__(initBoot.config);
    }
    if (typeof existing.onReconnect === 'function') {
      existing.onReconnect();
    }
    return;
  }
  if (existing && typeof existing.destroy === 'function') {
    try { existing.destroy(); } catch (_) {}
  }

  const HOST_ID = 'agy-usage-status-bar';
  const MINI_TRIGGER_ID = 'agy-ub-mini-trigger';
  const SCROLLER_FADE_STYLE_ID = 'agy-ub-scroller-fade-style';
  const RING_R = 5.3;
  const RING_C = 2 * Math.PI * RING_R;

  const DEFAULT_USAGE_BAR = {
    enabled: true,
    hideFloatingButton: true,
    overlapMode: 'fade', // 'fade' (正文底部渐隐) | 'watermark' (状态条淡化作水印背景) | 'reserved' (独立占位不重叠)
    idleOpacity: 0.45, // 0.20..0.85, used in 'watermark' mode
    showContext: true,
    showContextTokens: false,
    showCacheHit: false,
    showContextWarning: true,
    contextLimitK: 0, // 0 = auto (Gemini 512K / Claude 200K)
    contextWarnAtK: 300,
    showGemini: true,
    showClaude: true,
    showFiveHour: true,
    showWeekly: true,
    showCountdown: true,
    showModelName: true,
  };

  function normalizeUsageBarCfg(rawCfg) {
    const root = rawCfg && typeof rawCfg === 'object' ? rawCfg : {};
    const src = root.usageBar && typeof root.usageBar === 'object' ? root.usageBar : {};
    const boolOr = (k) => (src[k] === undefined ? DEFAULT_USAGE_BAR[k] : Boolean(src[k]));
    const rawOverlap = typeof src.overlapMode === 'string' ? src.overlapMode.trim().toLowerCase() : '';
    const overlapMode = (rawOverlap === 'fade' || rawOverlap === 'watermark' || rawOverlap === 'reserved')
      ? rawOverlap
      : DEFAULT_USAGE_BAR.overlapMode;
    const rawIdleOpacity = Number(src.idleOpacity);
    const idleOpacity = Number.isFinite(rawIdleOpacity)
      ? Math.round(Math.min(0.85, Math.max(0.2, rawIdleOpacity)) * 100) / 100
      : DEFAULT_USAGE_BAR.idleOpacity;
    const rawLimit = Number(src.contextLimitK);
    const contextLimitK = Number.isFinite(rawLimit)
      ? (rawLimit <= 0 ? 0 : Math.min(2048, Math.max(64, Math.round(rawLimit))))
      : DEFAULT_USAGE_BAR.contextLimitK;
    const rawWarn = Number(src.contextWarnAtK);
    const contextWarnAtK = Number.isFinite(rawWarn)
      ? Math.min(1800, Math.max(50, Math.round(rawWarn)))
      : DEFAULT_USAGE_BAR.contextWarnAtK;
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

  function computeEffectiveContext(ac, ub) {
    if (!ac) return null;
    const defaultLimit = Number(ac.defaultContextLimit) || (ac.modelFamily === 'claude' ? 200000 : 512000);
    const limit = ub.contextLimitK > 0 ? ub.contextLimitK * 1000 : defaultLimit;
    const desiredWarn = ub.contextWarnAtK * 1000;
    const recommendedLimit = desiredWarn < limit ? desiredWarn : Math.round(limit * 0.85);
    const tokens = Number(ac.contextTokens || 0);
    const usedPct = ac.isNewChat ? 0 : Math.min(100, Math.round((tokens / limit) * 1000) / 10);
    const remainingPct = ac.isNewChat ? 100 : Math.max(0, Math.round((100 - usedPct) * 10) / 10);
    const overRecommended = !ac.isNewChat && tokens >= recommendedLimit;
    return {
      ...ac,
      contextLimit: limit,
      recommendedLimit,
      usedPct,
      remainingPct,
      overRecommended,
    };
  }

  const initBootCfg = (window.__AGY_WP_BOOTSTRAP__ && window.__AGY_WP_BOOTSTRAP__.config) || {};

  const state = {
    disposed: false,
    fullConfig: initBootCfg,
    ubConfig: normalizeUsageBarCfg(initBootCfg),
    snapshot: null,
    inFlight: false,
    pendingForce: false,
    lastUrl: '',
    lastHasMessages: false,
    hovered: false,
    pinned: false,
    settingsOpen: false,
    configError: '',
    authCodeSubmitting: false,
    authCodeError: '',
    modeSwitching: false,
    copiedCmd: false,
    hoverOpenTimer: null,
    hoverCloseTimer: null,
    fastPollTimer: null,
    pollTimer: null,
    mountTimer: null,
    observer: null,
    rootAttrObserver: null,
    host: null,
    shadow: null,
    refs: null,
    miniHost: null,
    miniBtn: null,
    fadedScroller: null,
  };

  async function callUsageApi(subpath, payload, timeoutMs) {
    const boot = window.__AGY_WP_BOOTSTRAP__;
    if (!boot || !boot.serverUrl || !boot.apiToken) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs || 32000);
    try {
      const resp = await fetch(boot.serverUrl + subpath, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Agy-Token': boot.apiToken,
        },
        body: JSON.stringify(payload || {}),
        signal: controller.signal,
      });
      if (!resp.ok) return null;
      return await resp.json();
    } catch (_) {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  function fmtTokens(n) {
    const val = Number(n || 0);
    if (val >= 1000000) return (val / 1000000).toFixed(2) + 'M';
    if (val >= 1000) return (val / 1000).toFixed(1) + 'K';
    return String(val);
  }

  function fmtTime(ms) {
    if (!ms) return '--:--:--';
    const d = new Date(ms);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    const ss = String(d.getSeconds()).padStart(2, '0');
    return hh + ':' + mm + ':' + ss;
  }

  function fmtCountdownCompact(resetMs) {
    if (!resetMs) return '';
    const diff = resetMs - Date.now();
    if (diff <= 0) return '0m';
    const mins = Math.floor(diff / 60000);
    const days = Math.floor(mins / 1440);
    const hours = Math.floor((mins % 1440) / 60);
    const remMins = mins % 60;
    if (days > 0) return days + 'd' + hours + 'h';
    if (hours > 0) return hours + 'h' + remMins + 'm';
    return Math.max(1, remMins) + 'm';
  }

  function fmtCountdownFull(resetMs) {
    if (!resetMs) return '满额待激活';
    const diff = resetMs - Date.now();
    if (diff <= 0) return '即将重置';
    const mins = Math.floor(diff / 60000);
    const days = Math.floor(mins / 1440);
    const hours = Math.floor((mins % 1440) / 60);
    const remMins = mins % 60;
    if (days > 0) return days + '天' + hours + '小时后重置';
    if (hours > 0) return hours + '小时' + remMins + '分后重置';
    return Math.max(1, remMins) + '分钟后重置';
  }

  function parseRgba(bg) {
    if (!bg || bg === 'transparent') return null;
    const m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)$/.exec(bg.trim());
    if (!m) return null;
    return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: m[4] === undefined ? 1 : Number(m[4]) };
  }

  function detectDarkTheme() {
    try {
      const root = document.documentElement;
      if (root.classList.contains('agy-wp-theme-dark')) return true;
      if (root.classList.contains('agy-wp-theme-light')) return false;

      const mode = state.fullConfig && state.fullConfig.themeMode;
      if (mode === 'dark') return true;
      if (mode === 'light') return false;

      const probeNodes = [root, document.body, document.querySelector('#root'), document.querySelector('.agy-shell')].filter(Boolean);
      for (const el of probeNodes) {
        const dt = String(el.getAttribute('data-theme') || el.getAttribute('data-color-mode') || '').trim().toLowerCase();
        if (dt === 'dark') return true;
        if (dt === 'light') return false;
        if (el.classList) {
          for (const tk of el.classList) {
            const lw = tk.toLowerCase();
            if (lw === 'dark' || lw === 'theme-dark' || lw === 'vscode-dark' || lw === 'dark-theme') return true;
            if (lw === 'light' || lw === 'theme-light' || lw === 'vscode-light' || lw === 'light-theme') return false;
          }
        }
      }

      const textHost = document.querySelector('#root') || document.body;
      if (textHost) {
        const fg = parseRgba(getComputedStyle(textHost).color);
        if (fg && fg.a > 0.4) {
          const lum = 0.299 * fg.r + 0.587 * fg.g + 0.114 * fg.b;
          if (lum >= 155) return true;
          if (lum <= 115) return false;
        }
      }
    } catch (_) {}
    return Boolean(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  }

  function detectHostFontFamily() {
    try {
      const target = document.querySelector('#root') || document.body;
      if (target) {
        const ff = getComputedStyle(target).fontFamily;
        if (ff && ff.trim()) return ff.trim();
      }
    } catch (_) {}
    return '"Google Sans Flex", "Google Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  }

  function detectWallpaperActive() {
    try {
      return document.documentElement.classList.contains('agy-wp-active');
    } catch (_) {
      return false;
    }
  }

  function toneForRemaining(pct, isContext) {
    if (pct === null || pct === undefined || !Number.isFinite(pct)) return 'muted';
    if (pct <= 15) return 'danger';
    if (pct <= (isContext ? 28 : 35)) return 'warn';
    return isContext ? 'accent' : 'ok';
  }

  const OFFICIAL_GEMINI_ICON_URL = 'https://www.gstatic.com/antigravity/logos/gemini-model-icon.png';

  function createFallbackGeminiSvg() {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', '14');
    svg.setAttribute('height', '14');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('class', 'brand-ico is-gemini');
    const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
    const grad = document.createElementNS('http://www.w3.org/2000/svg', 'linearGradient');
    const gid = 'agy-gem-grad-' + Math.random().toString(36).slice(2, 7);
    grad.setAttribute('id', gid);
    grad.setAttribute('x1', '0%');
    grad.setAttribute('y1', '0%');
    grad.setAttribute('x2', '100%');
    grad.setAttribute('y2', '100%');
    for (const [off, col] of [['0%', '#4285F4'], ['35%', '#34A853'], ['68%', '#FBBC05'], ['100%', '#EA4335']]) {
      const stop = document.createElementNS('http://www.w3.org/2000/svg', 'stop');
      stop.setAttribute('offset', off);
      stop.setAttribute('stop-color', col);
      grad.appendChild(stop);
    }
    defs.appendChild(grad);
    svg.appendChild(defs);
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', 'M8 1C8.4 4.95 11.05 7.6 15 8C11.05 8.4 8.4 11.05 8 15C7.6 11.05 4.95 8.4 1 8C4.95 7.6 7.6 4.95 8 1Z');
    path.setAttribute('fill', `url(#${gid})`);
    svg.appendChild(path);
    return svg;
  }

  function createBrandIconSvg(kind) {
    if (kind === 'gemini') {
      const img = document.createElement('img');
      img.src = OFFICIAL_GEMINI_ICON_URL;
      img.alt = '';
      img.width = 14;
      img.height = 14;
      img.draggable = false;
      img.referrerPolicy = 'no-referrer';
      img.className = 'brand-ico brand-img';
      img.addEventListener('error', () => {
        if (img.parentNode) {
          img.parentNode.replaceChild(createFallbackGeminiSvg(), img);
        }
      }, { once: true });
      return img;
    }
    // Official Anthropic Claude terracotta starburst mark (#D97757)
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', '14');
    svg.setAttribute('height', '14');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('class', 'brand-ico is-claude');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute(
      'd',
      'M17.304 3.541h-3.672l6.696 16.918H24Zm-10.608 0L0 20.459h3.744l1.37-3.553h7.005l1.369 3.553h3.744L10.536 3.541Zm-.371 10.223L8.616 7.82l2.291 5.945Z'
    );
    // Use official Claude 12-ray sunburst emblem for instant visual recognition
    path.setAttribute(
      'd',
      'M12 1.8l1.2 6.3 4.3-4.7-2.6 5.9 6.2-1.8-5.1 3.9 6.2 1.9-6.3.9 4.7 4.4-5.9-2.6 1.8 6.2-3.9-5.1-1.9 6.2-.9-6.3-4.4 4.7 2.6-5.9-6.2 1.8 5.1-3.9-6.2-1.9 6.3-.9-4.7-4.4 5.9 2.6-1.8-6.2 3.9 5.1z'
    );
    path.setAttribute('fill', '#D97757');
    svg.appendChild(path);
    return svg;
  }

  function createRingSvg(pct, tone) {
    const valid = typeof pct === 'number' && Number.isFinite(pct);
    const clamped = valid ? Math.max(0, Math.min(100, pct)) : 0;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', '14');
    svg.setAttribute('height', '14');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('class', 'ring tone-' + tone);

    const track = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    track.setAttribute('cx', '8');
    track.setAttribute('cy', '8');
    track.setAttribute('r', String(RING_R));
    track.setAttribute('class', 'ring-track');

    const fill = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    fill.setAttribute('cx', '8');
    fill.setAttribute('cy', '8');
    fill.setAttribute('r', String(RING_R));
    fill.setAttribute('class', 'ring-fill');
    fill.setAttribute('stroke-dasharray', RING_C.toFixed(3));
    fill.setAttribute('stroke-dashoffset', (RING_C * (1 - clamped / 100)).toFixed(3));

    svg.appendChild(track);
    svg.appendChild(fill);
    return svg;
  }

  async function copyTextSafe(text) {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (_) {}
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return Boolean(ok);
    } catch (_) {
      return false;
    }
  }

  function syncPopoverVisibility() {
    if (!state.refs) return;
    const open = state.hovered || state.pinned;
    state.refs.popover.classList.toggle('is-visible', open);
    state.refs.bar.classList.toggle('is-open', open);
    state.refs.bar.classList.toggle('is-pinned', state.pinned);
    state.refs.bar.setAttribute('aria-expanded', String(open));
  }

  function scheduleOpenPopover() {
    if (state.hoverCloseTimer) {
      clearTimeout(state.hoverCloseTimer);
      state.hoverCloseTimer = null;
    }
    if (state.hovered || state.hoverOpenTimer) return;
    state.hoverOpenTimer = setTimeout(() => {
      state.hoverOpenTimer = null;
      state.hovered = true;
      syncPopoverVisibility();
    }, 125);
  }

  function scheduleClosePopover() {
    if (state.hoverOpenTimer) {
      clearTimeout(state.hoverOpenTimer);
      state.hoverOpenTimer = null;
    }
    if (state.hoverCloseTimer) clearTimeout(state.hoverCloseTimer);
    state.hoverCloseTimer = setTimeout(() => {
      state.hoverCloseTimer = null;
      state.hovered = false;
      syncPopoverVisibility();
    }, 180);
  }

  function buildShadowUi(shadow) {
    const style = document.createElement('style');
    style.textContent = `
      /* Zero layout height in overlay modes ('fade' / 'watermark') so the chat scroll pane extends
         all the way down to .surface-composer without hard clipping; 'reserved' reserves its own row.
         Keep z-index: auto on :host so .bar (z-index: 3) sits above holiday snow (z-index: 2)
         while .popover (z-index: 60) floats cleanly above all. */
      :host {
        display: block;
        position: relative;
        z-index: auto;
        width: 100%;
        height: 0;
        overflow: visible;
        pointer-events: none;
        font-family: var(--ub-host-font, inherit);
        --ub-idle-opacity: 0.45;
        --ub-idle-sat: 0.62;

        /* Vanilla Light Antigravity Defaults */
        --ub-text: #0f172a;
        --ub-text-sub: #334155;
        --ub-text-muted: #64748b;
        --ub-text-halo: none;
        --ub-bar-bg: rgba(15, 23, 42, 0.032);
        --ub-bar-bg-hover: rgba(15, 23, 42, 0.075);
        --ub-bar-border: rgba(15, 23, 42, 0.08);
        --ub-bar-border-hover: rgba(15, 23, 42, 0.14);
        --ub-bar-shadow: none;
        --ub-bar-shadow-hover: 0 2px 10px rgba(15, 23, 42, 0.05);
        --ub-specular: none;

        /* Popover matches Wallpaper Control Panel 1:1 (Vanilla Light) */
        --ub-pop-bg: rgba(255, 255, 255, 0.82);
        --ub-pop-border: rgba(15, 23, 42, 0.09);
        --ub-pop-shadow: 0 20px 50px rgba(15, 23, 42, 0.14), inset 0 1px 0 rgba(255, 255, 255, 0.65);
        --ub-card-bg: rgba(255, 255, 255, 0.46);
        --ub-card-border: rgba(15, 23, 42, 0.07);
        --ub-btn-bg: rgba(255, 255, 255, 0.52);
        --ub-btn-border: rgba(15, 23, 42, 0.09);
        --ub-btn-hover: rgba(255, 255, 255, 0.80);
        --ub-primary: #2563eb;
        --ub-primary-hover: #1d4ed8;
        --ub-sep: rgba(15, 23, 42, 0.13);
        --ub-ring-track: rgba(15, 23, 42, 0.16);
        --ub-focus: #2563eb;

        /* Vivid readable status colors (Light) */
        --ub-ok: #059669;
        --ub-accent: #4f46e5;
        --ub-warn: #ea580c;
        --ub-danger: #e11d48;
        --ub-muted: #94a3b8;
        --ub-gemini-fg: #4f46e5;
        --ub-claude-fg: #d97706;
      }

      /* Light Wallpaper Active: Sheer Misty Frosted Glass (Bar + Popover unified) */
      :host([data-wp-active="1"]) {
        --ub-text: rgba(15, 23, 42, 0.92);
        --ub-text-sub: rgba(15, 23, 42, 0.72);
        --ub-text-muted: rgba(15, 23, 42, 0.56);
        --ub-text-halo: 0 0 9px rgba(255, 255, 255, 0.52);
        --ub-bar-bg: rgba(var(--agy-surface-rgb, 255, 255, 255), 0.10);
        --ub-bar-bg-hover: rgba(15, 23, 42, 0.085);
        --ub-bar-border: rgba(255, 255, 255, 0.58);
        --ub-bar-border-hover: rgba(255, 255, 255, 0.78);
        --ub-bar-shadow: 0 4px 16px var(--agy-shadow-color, rgba(15, 23, 42, 0.05));
        --ub-bar-shadow-hover: 0 6px 20px var(--agy-shadow-color, rgba(15, 23, 42, 0.09));
        --ub-specular: inset 0 1px 0 rgba(255, 255, 255, 0.45);
        --ub-pop-bg: rgba(var(--agy-surface-rgb, 255, 255, 255), 0.30);
        --ub-pop-border: rgba(255, 255, 255, 0.62);
        --ub-pop-shadow: 0 20px 50px rgba(15, 23, 42, 0.13), inset 0 1px 0 rgba(255, 255, 255, 0.52);
        --ub-card-bg: rgba(255, 255, 255, 0.20);
        --ub-card-border: rgba(255, 255, 255, 0.42);
        --ub-btn-bg: rgba(255, 255, 255, 0.28);
        --ub-btn-border: rgba(255, 255, 255, 0.48);
        --ub-btn-hover: rgba(255, 255, 255, 0.54);
        --ub-sep: rgba(15, 23, 42, 0.16);
        --ub-ring-track: rgba(15, 23, 42, 0.17);
      }

      /* Vanilla Dark Antigravity */
      :host([data-theme="dark"]) {
        --ub-text: #f8fafc;
        --ub-text-sub: #cbd5e1;
        --ub-text-muted: #94a3b8;
        --ub-text-halo: none;
        --ub-bar-bg: rgba(255, 255, 255, 0.045);
        --ub-bar-bg-hover: rgba(255, 255, 255, 0.10);
        --ub-bar-border: rgba(255, 255, 255, 0.11);
        --ub-bar-border-hover: rgba(255, 255, 255, 0.20);
        --ub-bar-shadow: none;
        --ub-bar-shadow-hover: 0 4px 16px rgba(0, 0, 0, 0.24);
        --ub-specular: inset 0 1px 0 rgba(255, 255, 255, 0.07);

        /* Popover matches Wallpaper Control Panel 1:1 (Vanilla Dark) */
        --ub-pop-bg: rgba(15, 20, 32, 0.84);
        --ub-pop-border: rgba(255, 255, 255, 0.13);
        --ub-pop-shadow: 0 24px 60px rgba(0, 0, 0, 0.52), inset 0 1px 0 rgba(255, 255, 255, 0.08);
        --ub-card-bg: rgba(255, 255, 255, 0.06);
        --ub-card-border: rgba(255, 255, 255, 0.10);
        --ub-btn-bg: rgba(255, 255, 255, 0.08);
        --ub-btn-border: rgba(255, 255, 255, 0.12);
        --ub-btn-hover: rgba(255, 255, 255, 0.16);
        --ub-primary: #3b82f6;
        --ub-primary-hover: #2563eb;
        --ub-sep: rgba(255, 255, 255, 0.16);
        --ub-ring-track: rgba(255, 255, 255, 0.20);
        --ub-focus: #60a5fa;

        /* Vivid readable status colors (Dark) */
        --ub-ok: #34d399;
        --ub-accent: #818cf8;
        --ub-warn: #fbbf24;
        --ub-danger: #fb7185;
        --ub-muted: #94a3b8;
        --ub-gemini-fg: #818cf8;
        --ub-claude-fg: #fbbf24;
      }

      /* Dark Wallpaper Active: Sheer Obsidian Misty Glass (Bar + Popover unified) */
      :host([data-theme="dark"][data-wp-active="1"]) {
        --ub-text: rgba(248, 250, 252, 0.96);
        --ub-text-sub: rgba(226, 232, 240, 0.80);
        --ub-text-muted: rgba(203, 213, 225, 0.62);
        --ub-text-halo: 0 1px 8px rgba(0, 0, 0, 0.58);
        --ub-bar-bg: rgba(var(--agy-surface-rgb, 14, 18, 28), 0.20);
        --ub-bar-bg-hover: rgba(255, 255, 255, 0.11);
        --ub-bar-border: rgba(255, 255, 255, 0.17);
        --ub-bar-border-hover: rgba(255, 255, 255, 0.28);
        --ub-bar-shadow: 0 6px 20px var(--agy-shadow-color, rgba(0, 0, 0, 0.28));
        --ub-bar-shadow-hover: 0 8px 24px var(--agy-shadow-color, rgba(0, 0, 0, 0.38));
        --ub-specular: inset 0 1px 0 rgba(255, 255, 255, 0.10);
        --ub-pop-bg: rgba(var(--agy-surface-rgb, 14, 18, 28), 0.38);
        --ub-pop-border: rgba(255, 255, 255, 0.16);
        --ub-pop-shadow: 0 24px 60px rgba(0, 0, 0, 0.48), inset 0 1px 0 rgba(255, 255, 255, 0.09);
        --ub-card-bg: rgba(255, 255, 255, 0.055);
        --ub-card-border: rgba(255, 255, 255, 0.10);
        --ub-btn-bg: rgba(255, 255, 255, 0.07);
        --ub-btn-border: rgba(255, 255, 255, 0.13);
        --ub-btn-hover: rgba(255, 255, 255, 0.15);
      }

      * {
        box-sizing: border-box;
      }
      button, input, textarea, select {
        font-family: inherit;
      }

      /* Overlay anchored 1px above .surface-composer (zero flow height in fade/watermark modes) */
      .wrap {
        position: absolute;
        left: 0;
        right: 0;
        bottom: 0;
        width: 100%;
        padding-bottom: 1px;
        pointer-events: none;
      }

      /* Reserved mode: bar claims its own 26px row so it never overlaps messages/code */
      :host([data-overlap="reserved"]) {
        height: auto;
        pointer-events: auto;
      }
      :host([data-overlap="reserved"]) .wrap {
        position: relative;
        left: auto;
        right: auto;
        bottom: auto;
        pointer-events: auto;
      }
      :host([data-overlap="reserved"]) .bar {
        pointer-events: auto;
      }

      /* Full-width, 25px slim, true full-pill (9999px) bar:
         transparent at rest (wakes to frosted glass on hover); in 'watermark' mode dims & softens
         via --ub-idle-opacity / --ub-idle-sat so chat text & code remain the hero */
      .bar {
        position: relative;
        z-index: 3;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        width: 100%;
        height: 25px;
        min-height: 25px;
        padding: 0 12px;
        border-radius: 9999px;
        font-size: 11.4px;
        line-height: 1;
        font-variant-numeric: tabular-nums;
        cursor: pointer;
        user-select: none;
        pointer-events: none;
        color: var(--ub-text-sub);
        text-shadow: var(--ub-text-halo);
        opacity: 1;
        filter: none;
        background: transparent;
        backdrop-filter: none;
        -webkit-backdrop-filter: none;
        border: 1px solid transparent;
        box-shadow: none;
        transition: opacity 0.18s ease, filter 0.18s ease, background-color 0.18s ease, border-color 0.18s ease, box-shadow 0.18s ease, backdrop-filter 0.18s ease;
      }
      :host([data-overlap="watermark"]) .bar {
        opacity: var(--ub-idle-opacity, 0.45);
        filter: saturate(var(--ub-idle-sat, 0.62));
        text-shadow: none;
      }
      .bar:hover,
      .bar.is-open,
      :host([data-overlap="watermark"]) .bar:hover,
      :host([data-overlap="watermark"]) .bar.is-open {
        opacity: 1;
        filter: saturate(1);
        text-shadow: var(--ub-text-halo);
        background: var(--ub-bar-bg-hover);
        border-color: var(--ub-bar-border);
        box-shadow: var(--ub-specular), var(--ub-bar-shadow-hover);
        backdrop-filter: blur(var(--agy-blur, 14px)) saturate(1.3);
        -webkit-backdrop-filter: blur(var(--agy-blur, 14px)) saturate(1.3);
      }
      .bar.is-open {
        pointer-events: auto;
      }
      .bar.is-pinned {
        border-color: color-mix(in oklab, var(--ub-primary) 42%, var(--ub-bar-border-hover));
      }
      .bar:focus-visible {
        outline: 2px solid var(--ub-focus);
        outline-offset: 2px;
      }

      .items {
        display: flex;
        align-items: center;
        gap: 13px;
        height: 100%;
        flex-wrap: nowrap;
        min-width: 0;
        overflow: hidden;
        pointer-events: auto;
      }
      .pool-group {
        display: inline-flex;
        align-items: center;
        gap: 11px;
        min-width: 0;
      }
      .pool-label {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        font-size: 12.4px;
        font-weight: 500;
        color: var(--ub-text);
        white-space: nowrap;
        line-height: 1;
      }
      .brand-ico {
        flex-shrink: 0;
        display: block;
      }
      .brand-img {
        width: 14px;
        height: 14px;
        object-fit: contain;
        user-select: none;
        pointer-events: none;
      }
      .brand-ico.is-gemini { color: var(--ub-gemini-fg); }
      .brand-ico.is-claude { color: var(--ub-claude-fg); }

      /* Pixel-aligned metric: ring vertically centered, text tokens baseline-aligned */
      .item {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        white-space: nowrap;
      }
      .item-text {
        display: inline-flex;
        align-items: baseline;
        gap: 4px;
        line-height: 1;
      }
      .item-lbl {
        color: var(--ub-text-sub);
        font-size: 12.2px;
        font-weight: 400;
      }
      .val {
        font-size: 11.5px;
        font-weight: 500;
        color: var(--ub-text);
      }
      .sub {
        color: var(--ub-text-muted);
        font-size: 11.4px;
        font-weight: 400;
      }
      .meta-txt {
        color: var(--ub-text-muted);
        font-size: 11.4px;
        font-weight: 400;
      }

      .ring {
        display: block;
        transform: rotate(-90deg);
        flex-shrink: 0;
      }
      .ring-track {
        fill: none;
        stroke: var(--ub-ring-track);
        stroke-width: 2.35;
      }
      .ring-fill {
        fill: none;
        stroke: currentColor;
        stroke-width: 2.35;
        stroke-linecap: round;
        transition: stroke-dashoffset 0.28s ease;
      }
      .tone-ok { color: var(--ub-ok); }
      .tone-accent { color: var(--ub-accent); }
      .tone-warn { color: var(--ub-warn); }
      .tone-danger { color: var(--ub-danger); }
      .tone-muted { color: var(--ub-muted); }

      .sep {
        width: 1px;
        height: 10px;
        background: var(--ub-sep);
        flex-shrink: 0;
      }

      .right {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        height: 100%;
        font-size: 11.2px;
        color: var(--ub-text-sub);
        white-space: nowrap;
        flex-shrink: 0;
        pointer-events: auto;
      }
      .warn-chip {
        display: inline-flex;
        align-items: center;
        height: 17px;
        padding: 0 7px;
        border-radius: 9999px;
        font-size: 10.8px;
        font-weight: 500;
        background: color-mix(in oklab, var(--ub-warn) 16%, transparent);
        color: var(--ub-warn);
        text-shadow: none;
      }
      .warn-chip.is-danger {
        background: color-mix(in oklab, var(--ub-danger) 16%, transparent);
        color: var(--ub-danger);
      }

      .model-txt {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        color: var(--ub-text-sub);
        font-size: 12px;
        font-weight: 400;
        line-height: 1;
      }
      .dot {
        width: 5px;
        height: 5px;
        border-radius: 9999px;
        background: var(--ub-primary);
        opacity: 0;
        transition: opacity 0.16s ease;
        flex-shrink: 0;
      }
      .dot.is-loading {
        opacity: 1;
        animation: um-pulse 0.9s ease-in-out infinite;
      }

      .pill-action {
        appearance: none;
        display: inline-flex;
        align-items: center;
        gap: 4.5px;
        height: 18px;
        padding: 0 8px;
        border-radius: 9999px;
        border: 1px solid color-mix(in oklab, var(--ub-warn) 38%, transparent);
        background: color-mix(in oklab, var(--ub-warn) 13%, transparent);
        color: var(--ub-warn);
        font-family: inherit;
        font-size: 10.6px;
        font-weight: 600;
        line-height: 1;
        cursor: pointer;
        white-space: nowrap;
        text-shadow: none;
        transition: background-color 0.15s ease, border-color 0.15s ease, transform 0.12s ease;
      }
      .pill-action:hover {
        background: color-mix(in oklab, var(--ub-warn) 22%, transparent);
      }
      .pill-action:active {
        transform: scale(0.97);
      }
      .pill-action:focus-visible {
        outline: 2px solid var(--ub-focus);
        outline-offset: 2px;
      }
      .pill-action:disabled {
        opacity: 0.72;
        cursor: default;
        transform: none;
      }
      .pill-action.is-waiting,
      .pill-action.is-dep {
        border-color: color-mix(in oklab, var(--ub-primary) 38%, transparent);
        background: color-mix(in oklab, var(--ub-primary) 12%, transparent);
        color: var(--ub-primary);
      }
      .pill-action.is-waiting:hover,
      .pill-action.is-dep:hover {
        background: color-mix(in oklab, var(--ub-primary) 20%, transparent);
      }
      .pill-action.is-syncing {
        border-color: color-mix(in oklab, var(--ub-ok) 38%, transparent);
        background: color-mix(in oklab, var(--ub-ok) 13%, transparent);
        color: var(--ub-ok);
      }
      .pill-dot {
        width: 5px;
        height: 5px;
        border-radius: 9999px;
        background: currentColor;
        flex-shrink: 0;
      }
      .pill-action.is-waiting .pill-dot,
      .pill-action.is-syncing .pill-dot {
        animation: um-pulse 1s ease-in-out infinite;
      }

      @keyframes um-pulse {
        0%, 100% { opacity: 0.3; }
        50% { opacity: 1; }
      }

      /* Detail Popover — Unified 1:1 with Wallpaper Control Panel Glass Aesthetic */
      .popover {
        position: absolute;
        left: 0;
        bottom: calc(100% + 7px);
        width: min(392px, 100%);
        padding: 13px 15px 12px;
        border-radius: 18px;
        border: 1px solid var(--ub-pop-border);
        background: var(--ub-pop-bg);
        backdrop-filter: blur(22px) saturate(1.42);
        -webkit-backdrop-filter: blur(22px) saturate(1.42);
        color: var(--ub-text);
        box-shadow: var(--ub-pop-shadow);
        font-size: 12px;
        line-height: 1.45;
        font-variant-numeric: tabular-nums;
        display: flex;
        flex-direction: column;
        gap: 10px;
        opacity: 0;
        transform: translateY(6px) scale(0.985);
        transform-origin: bottom left;
        pointer-events: none;
        transition: opacity 0.17s cubic-bezier(0.16, 1, 0.3, 1), transform 0.17s cubic-bezier(0.16, 1, 0.3, 1);
        z-index: 60;
      }
      .popover.is-visible {
        opacity: 1;
        transform: translateY(0) scale(1);
        pointer-events: auto;
      }
      @media (prefers-reduced-motion: reduce) {
        .popover, .bar, .ring-fill {
          transition: none !important;
        }
      }

      .pop-card {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 10px 11px;
        border-radius: 12px;
        background: var(--ub-card-bg);
        border: 1px solid var(--ub-card-border);
      }
      .pop-title {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        font-size: 11.5px;
        font-weight: 600;
        color: var(--ub-text);
      }
      .pop-title-right {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        font-size: 11px;
        font-weight: 500;
        color: var(--ub-text-muted);
      }
      .ctx-meter {
        position: relative;
        width: 100%;
        height: 5px;
        border-radius: 9999px;
        background: var(--ub-ring-track);
        overflow: hidden;
      }
      .ctx-meter-fill {
        height: 100%;
        border-radius: 9999px;
        background: linear-gradient(90deg, var(--ub-primary), var(--ub-accent));
        transition: width 0.25s ease;
      }
      .ctx-meter-fill.is-warn {
        background: linear-gradient(90deg, var(--ub-warn), var(--ub-danger));
      }
      .ctx-rec-tick {
        position: absolute;
        top: 0;
        bottom: 0;
        width: 1.5px;
        background: var(--ub-text-muted);
        opacity: 0.65;
      }

      .pop-grid {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 8px;
      }
      .pop-kv {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
      }
      .pop-k {
        font-size: 10.5px;
        color: var(--ub-text-muted);
      }
      .pop-v {
        font-size: 11.8px;
        font-weight: 600;
        color: var(--ub-text);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .pop-note {
        font-size: 11px;
        line-height: 1.5;
        color: var(--ub-warn);
        background: color-mix(in oklab, var(--ub-warn) 11%, transparent);
        border: 1px solid color-mix(in oklab, var(--ub-warn) 24%, transparent);
        border-radius: 9px;
        padding: 6px 9px;
      }
      .pop-note.is-waiting,
      .pop-note.is-info {
        color: var(--ub-primary);
        background: color-mix(in oklab, var(--ub-primary) 10%, transparent);
        border-color: color-mix(in oklab, var(--ub-primary) 22%, transparent);
      }
      .pop-note.is-syncing {
        color: var(--ub-ok);
        background: color-mix(in oklab, var(--ub-ok) 11%, transparent);
        border-color: color-mix(in oklab, var(--ub-ok) 24%, transparent);
      }
      .pop-note-actions {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
        margin-top: 6px;
      }

      .pop-qblock {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .pop-qblock + .pop-qblock {
        padding-top: 8px;
        border-top: 1px solid var(--ub-card-border);
      }
      .pop-qhead {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 11.4px;
        font-weight: 600;
        color: var(--ub-text);
      }
      .pop-qrow {
        display: flex;
        flex-direction: column;
        gap: 3px;
      }
      .pop-qline {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 8px;
        font-size: 11.2px;
        color: var(--ub-text-sub);
      }
      .pop-qsub {
        font-size: 10.6px;
        color: var(--ub-text-muted);
        font-weight: 400;
      }
      .pop-track {
        width: 100%;
        height: 4px;
        border-radius: 9999px;
        background: var(--ub-ring-track);
        overflow: hidden;
      }
      .pop-fill {
        height: 100%;
        border-radius: 9999px;
        background: currentColor;
        transition: width 0.25s ease;
      }

      .pop-foot {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding-top: 2px;
        font-size: 11px;
        color: var(--ub-text-muted);
      }
      .pop-foot-btns {
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }
      /* Same 8px-radius clean glass buttons as Wallpaper Panel .icon-btn & .primary-btn */
      .pop-btn {
        appearance: none;
        height: 26px;
        padding: 0 9px;
        border-radius: 8px;
        border: 1px solid var(--ub-btn-border);
        background: var(--ub-btn-bg);
        color: var(--ub-text-sub);
        font-family: inherit;
        font-size: 11.2px;
        font-weight: 500;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 4px;
        transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease, transform 0.12s ease;
      }
      .pop-btn:hover {
        background: var(--ub-btn-hover);
        color: var(--ub-text);
      }
      .pop-btn:active {
        transform: scale(0.97);
      }
      .pop-btn:focus-visible {
        outline: 2px solid var(--ub-focus);
        outline-offset: 2px;
      }
      .pop-btn.is-primary {
        border: none;
        background: var(--ub-primary);
        color: #ffffff;
      }
      .pop-btn.is-primary:hover {
        background: var(--ub-primary-hover);
        color: #ffffff;
      }
      .pop-btn.is-auth {
        border-color: color-mix(in oklab, var(--ub-warn) 40%, transparent);
        background: color-mix(in oklab, var(--ub-warn) 13%, transparent);
        color: var(--ub-warn);
        font-weight: 600;
      }
      .pop-btn.is-auth:hover {
        background: color-mix(in oklab, var(--ub-warn) 22%, transparent);
      }
      .pop-btn:disabled {
        opacity: 0.55;
        cursor: default;
        transform: none;
      }
      .update-dot {
        width: 6px;
        height: 6px;
        border-radius: 9999px;
        background: var(--ub-primary);
      }
      .empty-hint {
        font-size: 11.2px;
        color: var(--ub-text-muted);
      }

      /* Built-in Standalone Settings View (when wallpaper panel is not loaded) */
      .popover.is-settings {
        width: min(352px, calc(100vw - 24px));
        max-height: min(72vh, 490px);
        overflow-y: auto;
        scrollbar-width: thin;
      }
      .set-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 0 2px;
      }
      .set-title {
        font-size: 12.2px;
        font-weight: 600;
        color: var(--ub-text);
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }
      .set-tag {
        font-size: 10px;
        font-weight: 600;
        padding: 1px 6px;
        border-radius: 9999px;
        background: color-mix(in oklab, var(--ub-primary) 13%, transparent);
        color: var(--ub-primary);
      }
      .set-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .set-label {
        font-size: 11.2px;
        color: var(--ub-text-sub);
        font-weight: 500;
      }
      .set-sub {
        font-size: 10.6px;
        line-height: 1.45;
        color: var(--ub-text-muted);
      }
      .set-pills {
        display: inline-flex;
        align-items: center;
        gap: 3px;
        padding: 2px;
        border-radius: 8px;
        background: var(--ub-btn-bg);
        border: 1px solid var(--ub-btn-border);
      }
      .set-pill {
        appearance: none;
        border: none;
        background: transparent;
        color: var(--ub-text-sub);
        font-size: 10.8px;
        font-weight: 500;
        padding: 3px 7px;
        border-radius: 6px;
        cursor: pointer;
        transition: background 0.14s ease, color 0.14s ease;
      }
      .set-pill:hover {
        color: var(--ub-text);
      }
      .set-pill.active {
        background: var(--ub-primary);
        color: #ffffff;
      }
      .set-chip-grid {
        display: flex;
        flex-wrap: wrap;
        gap: 5px;
      }
      .set-chip {
        appearance: none;
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 4px 8px;
        border-radius: 9999px;
        border: 1px solid var(--ub-btn-border);
        background: var(--ub-btn-bg);
        color: var(--ub-text-muted);
        font-size: 10.8px;
        font-weight: 500;
        cursor: pointer;
        transition: background 0.14s ease, border-color 0.14s ease, color 0.14s ease;
      }
      .set-chip:hover {
        background: var(--ub-btn-hover);
        color: var(--ub-text);
      }
      .set-chip.on {
        border-color: color-mix(in oklab, var(--ub-primary) 42%, transparent);
        background: color-mix(in oklab, var(--ub-primary) 13%, transparent);
        color: var(--ub-text);
      }
      .set-chip-dot {
        width: 5px;
        height: 5px;
        border-radius: 9999px;
        background: currentColor;
        opacity: 0.4;
      }
      .set-chip.on .set-chip-dot {
        background: var(--ub-primary);
        opacity: 1;
      }
      .set-slider-wrap {
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .set-slider-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 10.8px;
        color: var(--ub-text-sub);
      }
      .set-slider {
        width: 100%;
        height: 4px;
        accent-color: var(--ub-primary);
        cursor: pointer;
      }
      .set-err {
        font-size: 10.8px;
        color: var(--ub-danger);
      }
      .set-switch {
        position: relative;
        width: 34px;
        height: 19px;
        border-radius: 9999px;
        border: 1px solid var(--ub-btn-border);
        background: var(--ub-ring-track);
        cursor: pointer;
        padding: 0;
        flex-shrink: 0;
        transition: background 0.16s ease, border-color 0.16s ease;
      }
      .set-switch::after {
        content: '';
        position: absolute;
        top: 2px;
        left: 2px;
        width: 13px;
        height: 13px;
        border-radius: 9999px;
        background: #ffffff;
        box-shadow: 0 1px 3px rgba(0, 0, 0, 0.22);
        transition: transform 0.16s ease;
      }
      .set-switch.on {
        background: var(--ub-primary);
        border-color: var(--ub-primary);
      }
      .set-switch.on::after {
        transform: translateX(15px);
      }
      .set-switch:focus-visible {
        outline: 2px solid var(--ub-focus);
        outline-offset: 2px;
      }
      .pop-code-row {
        display: flex;
        align-items: center;
        gap: 6px;
        margin-top: 7px;
      }
      .pop-code-input {
        flex: 1 1 auto;
        min-width: 0;
        height: 26px;
        padding: 0 8px;
        border-radius: 7px;
        border: 1px solid var(--ub-btn-border);
        background: var(--ub-btn-bg);
        color: var(--ub-text);
        font-size: 11.2px;
        outline: none;
        transition: border-color 0.14s ease, background 0.14s ease;
      }
      .pop-code-input::placeholder {
        color: var(--ub-text-muted);
      }
      .pop-code-input:focus {
        border-color: var(--ub-focus);
        background: var(--ub-btn-hover);
      }
      .pop-code-err {
        margin-top: 5px;
        font-size: 10.6px;
        color: var(--ub-danger);
      }
    `;

    const wrap = document.createElement('div');
    wrap.className = 'wrap';

    const popover = document.createElement('div');
    popover.className = 'popover';

    const bar = document.createElement('div');
    bar.className = 'bar';
    bar.setAttribute('role', 'button');
    bar.setAttribute('tabindex', '0');
    bar.setAttribute('aria-expanded', 'false');
    bar.setAttribute('aria-label', '对话上下文与账号额度状态条');

    const items = document.createElement('div');
    items.className = 'items';

    const right = document.createElement('div');
    right.className = 'right';

    bar.appendChild(items);
    bar.appendChild(right);

    wrap.addEventListener('mouseenter', scheduleOpenPopover);
    wrap.addEventListener('mouseleave', scheduleClosePopover);

    // Forward mouse wheel scrolling over the bar to the chat scroll container underneath
    bar.addEventListener('wheel', (e) => {
      const scroller = findChatScroller();
      if (!scroller) return;
      const mult = e.deltaMode === 1 ? 16 : (e.deltaMode === 2 ? scroller.clientHeight : 1);
      if (e.deltaY) scroller.scrollTop += e.deltaY * mult;
      if (e.deltaX) scroller.scrollLeft += e.deltaX * mult;
    }, { passive: true });

    const togglePin = (e) => {
      e.stopPropagation();
      state.pinned = !state.pinned;
      if (!state.pinned && state.settingsOpen) {
        state.settingsOpen = false;
        renderPopoverContent(state.snapshot);
      }
      syncPopoverVisibility();
      if (state.pinned && !state.settingsOpen) {
        const authSt = getQuotaAuthStatus(state.snapshot);
        const depSt = getQuotaDepStatus(state.snapshot);
        refreshSnapshot(authSt === 'ok' && depSt === 'installed');
      }
    };

    bar.addEventListener('click', togglePin);
    bar.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        togglePin(e);
      } else if (e.key === 'Escape' && (state.pinned || state.hovered)) {
        e.preventDefault();
        state.pinned = false;
        state.hovered = false;
        if (state.settingsOpen) {
          state.settingsOpen = false;
          renderPopoverContent(state.snapshot);
        }
        syncPopoverVisibility();
      }
    });
    popover.addEventListener('click', (e) => {
      e.stopPropagation();
    });

    wrap.appendChild(popover);
    wrap.appendChild(bar);
    shadow.appendChild(style);
    shadow.appendChild(wrap);

    return { wrap, bar, items, right, popover };
  }

  function getQuotaAuthStatus(snap) {
    const raw = snap && snap.quota && snap.quota.authStatus ? String(snap.quota.authStatus) : 'ok';
    if (raw === 'required' || raw === 'waiting' || raw === 'syncing') return raw;
    return 'ok';
  }

  function getQuotaDepStatus(snap) {
    const raw = snap && snap.quota && snap.quota.depStatus ? String(snap.quota.depStatus) : 'installed';
    if (raw === 'missing' || raw === 'installing' || raw === 'install_failed') return raw;
    return 'installed';
  }

  function syncFastPolling(snap) {
    const authSt = getQuotaAuthStatus(snap);
    const depSt = getQuotaDepStatus(snap);
    const shouldFast = !state.disposed && state.ubConfig.enabled && (authSt === 'waiting' || authSt === 'syncing' || depSt === 'installing');
    if (shouldFast && !state.fastPollTimer) {
      state.fastPollTimer = setInterval(() => {
        if (document.hidden || state.disposed || !state.ubConfig.enabled) return;
        refreshSnapshot(false);
      }, 1300);
    } else if (!shouldFast && state.fastPollTimer) {
      clearInterval(state.fastPollTimer);
      state.fastPollTimer = null;
    }
  }

  function buildEnabledPools(snap, ub) {
    const groups = (snap && snap.quota && snap.quota.groups) || {};
    const list = [];

    if (ub.showGemini) {
      list.push({
        key: 'gemini',
        brand: 'gemini',
        label: 'Gemini',
        data: groups.gemini || null,
      });
    }

    if (ub.showClaude) {
      list.push({
        key: 'claude',
        brand: 'claude',
        label: 'Claude',
        data: groups.claude || groups.claude_gpt || null,
      });
    }

    return list;
  }

  function detectComposerSelectedModel() {
    try {
      const el = document.querySelector('.surface-composer [data-testid="model-selector-trigger-label"], [data-testid="model-selector-trigger-label"]');
      const txt = el && el.textContent ? el.textContent.trim() : '';
      if (!txt) return { label: '', family: '' };
      const low = txt.toLowerCase();
      const family = low.includes('claude') ? 'claude' : 'gemini';
      return { label: txt, family };
    } catch (_) {
      return { label: '', family: '' };
    }
  }

  function resolveActiveBrand(snap) {
    const ac = snap && snap.context;
    if (ac && !ac.isNewChat && ac.modelFamily) {
      return ac.modelFamily === 'claude' ? 'claude' : 'gemini';
    }
    const sel = detectComposerSelectedModel();
    if (sel.family) return sel.family;
    return ac && ac.modelFamily === 'claude' ? 'claude' : 'gemini';
  }

  function selectBarPools(allEnabledPools, snap) {
    if (allEnabledPools.length <= 1) {
      return allEnabledPools;
    }
    const family = resolveActiveBrand(snap);
    if (family === 'claude') {
      const m = allEnabledPools.find((p) => p.key === 'claude');
      return m ? [m] : [allEnabledPools[0]];
    }
    const g = allEnabledPools.find((p) => p.key === 'gemini');
    return g ? [g] : [allEnabledPools[0]];
  }

  function createBarMetricNode(label, pct, subText, isContext, forceWarn) {
    const valid = typeof pct === 'number' && Number.isFinite(pct);
    let tone = toneForRemaining(valid ? pct : null, isContext);
    if (forceWarn && tone === 'accent') tone = 'warn';

    const span = document.createElement('span');
    span.className = 'item';
    span.appendChild(createRingSvg(valid ? pct : 0, tone));

    const txtGroup = document.createElement('span');
    txtGroup.className = 'item-text';

    const lbl = document.createElement('span');
    lbl.className = 'item-lbl';
    lbl.textContent = label;
    txtGroup.appendChild(lbl);

    const val = document.createElement('span');
    val.className = 'val';
    val.textContent = valid ? Math.round(Math.max(0, Math.min(100, pct))) + '%' : '--';
    txtGroup.appendChild(val);

    if (subText) {
      const sub = document.createElement('span');
      sub.className = 'sub';
      sub.textContent = subText;
      txtGroup.appendChild(sub);
    }

    span.appendChild(txtGroup);
    return { wrap: span, txtGroup };
  }

  function hasWallpaperPanel() {
    return typeof window.__AGY_WP_OPEN_TAB__ === 'function';
  }

  function openWallpaperTab(tabName) {
    state.pinned = false;
    state.hovered = false;
    state.settingsOpen = false;
    syncPopoverVisibility();
    if (typeof window.__AGY_WP_OPEN_TAB__ === 'function') {
      window.__AGY_WP_OPEN_TAB__(tabName || 'all');
    } else if (typeof window.__AGY_WP_TOGGLE_PANEL__ === 'function') {
      window.__AGY_WP_TOGGLE_PANEL__();
    }
  }

  async function saveConfigPatch(patch, reRenderSettings) {
    if (state.disposed) return null;
    state.configError = '';
    const saved = await callUsageApi('/api/config', patch, 10000);
    if (state.disposed) return null;
    if (!saved || typeof saved !== 'object') {
      state.configError = '设置尚未保存，请检查本地服务';
      if (state.settingsOpen) renderSettingsPopover();
      return null;
    }
    if (window.__AGY_WP_BOOTSTRAP__) {
      window.__AGY_WP_BOOTSTRAP__.config = saved;
    }
    applyExternalConfig(saved);
    if (reRenderSettings && state.settingsOpen) {
      renderSettingsPopover();
    }
    return saved;
  }

  function saveUsageSubPatch(subPatch) {
    const nextUb = { ...state.ubConfig, ...subPatch };
    state.ubConfig = normalizeUsageBarCfg({ usageBar: nextUb });
    state.fullConfig = { ...state.fullConfig, usageBar: { ...(state.fullConfig.usageBar || {}), ...subPatch } };
    if (!state.ubConfig.enabled) {
      unmountHost();
      syncMiniTrigger();
    } else {
      syncMiniTrigger();
      ensureMounted();
      renderSnapshot(true);
      if (state.settingsOpen) renderSettingsPopover();
    }
    return saveConfigPatch({ usageBar: subPatch }, true);
  }

  function renderSettingsPopover() {
    if (!state.refs || !state.refs.popover) return;
    const popover = state.refs.popover;
    popover.classList.add('is-settings');
    popover.replaceChildren();

    const ub = state.ubConfig;
    const themeMode = (state.fullConfig && (state.fullConfig.themeMode === 'light' || state.fullConfig.themeMode === 'dark'))
      ? state.fullConfig.themeMode
      : 'auto';

    // Header
    const head = document.createElement('div');
    head.className = 'set-head';
    const title = document.createElement('div');
    title.className = 'set-title';
    title.textContent = '状态条显示设置';
    const tag = document.createElement('span');
    tag.className = 'set-tag';
    tag.textContent = '纯状态条';
    title.appendChild(tag);

    const backBtn = document.createElement('button');
    backBtn.type = 'button';
    backBtn.className = 'pop-btn';
    backBtn.id = 'ubSettingsBackBtn';
    backBtn.textContent = '返回';
    backBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      state.settingsOpen = false;
      popover.classList.remove('is-settings');
      renderPopoverContent(state.snapshot);
    });
    head.appendChild(title);
    head.appendChild(backBtn);
    popover.appendChild(head);

    // Card 0: Master toggle (collapses bar into bottom-right mini trigger icon)
    const masterCard = document.createElement('div');
    masterCard.className = 'pop-card';
    const mRow = document.createElement('div');
    mRow.className = 'set-row';
    const mLbl = document.createElement('span');
    mLbl.className = 'set-label';
    mLbl.textContent = '启用输入框上方状态条';
    const mSw = document.createElement('button');
    mSw.type = 'button';
    mSw.id = 'ubStandaloneEnableSwitch';
    mSw.className = 'set-switch' + (ub.enabled ? ' on' : '');
    mSw.setAttribute('role', 'switch');
    mSw.setAttribute('aria-checked', ub.enabled ? 'true' : 'false');
    mSw.setAttribute('aria-label', '启用或关闭输入框上方状态条');
    mSw.addEventListener('click', (e) => {
      e.stopPropagation();
      const nextEnabled = !state.ubConfig.enabled;
      if (!nextEnabled) {
        state.settingsOpen = false;
        state.pinned = false;
        state.hovered = false;
      }
      saveUsageSubPatch({ enabled: nextEnabled });
    });
    mRow.appendChild(mLbl);
    mRow.appendChild(mSw);
    masterCard.appendChild(mRow);
    const mSub = document.createElement('div');
    mSub.className = 'set-sub';
    mSub.textContent = '关闭后状态条会隐藏，并在右下角保留迷你图标，点击图标可随时重新打开。';
    masterCard.appendChild(mSub);
    popover.appendChild(masterCard);

    // Card 1: Overlap mode & idle opacity
    const ovCard = document.createElement('div');
    ovCard.className = 'pop-card';
    const ovRow = document.createElement('div');
    ovRow.className = 'set-row';
    const ovLbl = document.createElement('span');
    ovLbl.className = 'set-label';
    ovLbl.textContent = '正文重叠方式';
    const ovPills = document.createElement('div');
    ovPills.className = 'set-pills';
    const overlapItems = [
      { key: 'fade', label: '正文渐隐', note: '状态条不占正文高度，底部重叠处正文柔和渐隐。' },
      { key: 'watermark', label: '水印背景', note: '正文完整穿透，状态条平时淡化，悬停瞬间恢复清晰。' },
      { key: 'reserved', label: '独立占位', note: '状态条独立占一行，与正文彻底错开不重叠。' },
    ];
    const curOverlap = ub.overlapMode || 'fade';
    for (const item of overlapItems) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'set-pill' + (curOverlap === item.key ? ' active' : '');
      b.dataset.overlap = item.key;
      b.textContent = item.label;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        saveUsageSubPatch({ overlapMode: item.key });
      });
      ovPills.appendChild(b);
    }
    ovRow.appendChild(ovLbl);
    ovRow.appendChild(ovPills);
    ovCard.appendChild(ovRow);

    if (curOverlap === 'watermark') {
      const idleOp = Math.min(0.85, Math.max(0.2, Number(ub.idleOpacity) || 0.45));
      const sWrap = document.createElement('div');
      sWrap.className = 'set-slider-wrap';
      const sHead = document.createElement('div');
      sHead.className = 'set-slider-head';
      const sTitle = document.createElement('span');
      sTitle.textContent = '静止浓度（悬停恢复清晰）';
      const sVal = document.createElement('span');
      sVal.textContent = Math.round(idleOp * 100) + '%';
      sHead.appendChild(sTitle);
      sHead.appendChild(sVal);
      const rng = document.createElement('input');
      rng.type = 'range';
      rng.className = 'set-slider';
      rng.min = '0.2';
      rng.max = '0.85';
      rng.step = '0.05';
      rng.value = String(idleOp);
      rng.addEventListener('input', () => {
        const v = Math.round(Math.min(0.85, Math.max(0.2, Number(rng.value) || 0.45)) * 100) / 100;
        sVal.textContent = Math.round(v * 100) + '%';
        state.ubConfig = normalizeUsageBarCfg({ usageBar: { ...state.ubConfig, idleOpacity: v } });
        renderSnapshot(true);
      });
      rng.addEventListener('change', () => {
        const v = Math.round(Math.min(0.85, Math.max(0.2, Number(rng.value) || 0.45)) * 100) / 100;
        saveUsageSubPatch({ idleOpacity: v });
      });
      sWrap.appendChild(sHead);
      sWrap.appendChild(rng);
      ovCard.appendChild(sWrap);
    }
    const ovNote = document.createElement('div');
    ovNote.className = 'set-sub';
    ovNote.textContent = (overlapItems.find((x) => x.key === curOverlap) || overlapItems[0]).note;
    ovCard.appendChild(ovNote);
    popover.appendChild(ovCard);

    // Card 2: Visible metrics chips
    const metricCard = document.createElement('div');
    metricCard.className = 'pop-card';
    const ctxSub = document.createElement('div');
    ctxSub.className = 'set-label';
    ctxSub.textContent = '上下文与会话（纯本地解析）';
    metricCard.appendChild(ctxSub);

    const ctxGrid = document.createElement('div');
    ctxGrid.className = 'set-chip-grid';
    const ctxItems = [
      { key: 'showContext', label: '上下文余量' },
      { key: 'showContextTokens', label: 'Token 数值' },
      { key: 'showCacheHit', label: '缓存命中' },
      { key: 'showContextWarning', label: '超线提醒' },
      { key: 'showModelName', label: '当前模型' },
    ];
    for (const c of ctxItems) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'set-chip' + (ub[c.key] ? ' on' : '');
      chip.dataset.ubkey = c.key;
      chip.setAttribute('aria-pressed', ub[c.key] ? 'true' : 'false');
      const dot = document.createElement('span');
      dot.className = 'set-chip-dot';
      const txt = document.createElement('span');
      txt.textContent = c.label;
      chip.appendChild(dot);
      chip.appendChild(txt);
      chip.addEventListener('click', (e) => {
        e.stopPropagation();
        saveUsageSubPatch({ [c.key]: !ub[c.key] });
      });
      ctxGrid.appendChild(chip);
    }
    metricCard.appendChild(ctxGrid);

    const qSub = document.createElement('div');
    qSub.className = 'set-label';
    qSub.style.marginTop = '3px';
    qSub.textContent = '官方账号额度（需 agy CLI）';
    metricCard.appendChild(qSub);

    const qGrid = document.createElement('div');
    qGrid.className = 'set-chip-grid';
    const qItems = [
      { key: 'showGemini', label: 'Gemini' },
      { key: 'showClaude', label: 'Claude' },
      { key: 'showFiveHour', label: '5h 限额' },
      { key: 'showWeekly', label: '周限额' },
      { key: 'showCountdown', label: '倒计时' },
    ];
    for (const c of qItems) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'set-chip' + (ub[c.key] ? ' on' : '');
      chip.dataset.ubkey = c.key;
      chip.setAttribute('aria-pressed', ub[c.key] ? 'true' : 'false');
      const dot = document.createElement('span');
      dot.className = 'set-chip-dot';
      const txt = document.createElement('span');
      txt.textContent = c.label;
      chip.appendChild(dot);
      chip.appendChild(txt);
      chip.addEventListener('click', (e) => {
        e.stopPropagation();
        saveUsageSubPatch({ [c.key]: !ub[c.key] });
      });
      qGrid.appendChild(chip);
    }
    metricCard.appendChild(qGrid);
    popover.appendChild(metricCard);

    // Card 3: Context limit & warning threshold
    const limCard = document.createElement('div');
    limCard.className = 'pop-card';
    const limRow = document.createElement('div');
    limRow.className = 'set-row';
    const limLbl = document.createElement('span');
    limLbl.className = 'set-label';
    limLbl.textContent = '上下文总量上限';
    const limPills = document.createElement('div');
    limPills.className = 'set-pills';
    const limitPresets = [
      { val: 0, label: '自动' },
      { val: 200, label: '200K' },
      { val: 512, label: '512K' },
      { val: 1000, label: '1M' },
    ];
    const curLim = Number(ub.contextLimitK || 0);
    for (const p of limitPresets) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'set-pill' + (curLim === p.val ? ' active' : '');
      b.dataset.limitk = String(p.val);
      b.textContent = p.label;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        saveUsageSubPatch({ contextLimitK: p.val });
      });
      limPills.appendChild(b);
    }
    limRow.appendChild(limLbl);
    limRow.appendChild(limPills);
    limCard.appendChild(limRow);

    const warnAtK = Number(ub.contextWarnAtK || 300);
    const wWrap = document.createElement('div');
    wWrap.className = 'set-slider-wrap';
    wWrap.style.opacity = ub.showContextWarning ? '1' : '0.5';
    const wHead = document.createElement('div');
    wHead.className = 'set-slider-head';
    const wTitle = document.createElement('span');
    wTitle.textContent = '超线提醒阈值';
    const wVal = document.createElement('span');
    wVal.textContent = warnAtK + 'K';
    wHead.appendChild(wTitle);
    wHead.appendChild(wVal);
    const wRng = document.createElement('input');
    wRng.type = 'range';
    wRng.className = 'set-slider';
    wRng.min = '50';
    wRng.max = '900';
    wRng.step = '10';
    wRng.value = String(Math.min(900, Math.max(50, warnAtK)));
    wRng.addEventListener('input', () => {
      const v = Number(wRng.value) || 300;
      wVal.textContent = v + 'K';
      state.ubConfig = normalizeUsageBarCfg({ usageBar: { ...state.ubConfig, contextWarnAtK: v } });
      renderSnapshot(true);
    });
    wRng.addEventListener('change', () => {
      const v = Number(wRng.value) || 300;
      saveUsageSubPatch({ contextWarnAtK: v });
    });
    wWrap.appendChild(wHead);
    wWrap.appendChild(wRng);
    limCard.appendChild(wWrap);
    popover.appendChild(limCard);

    // Card 4: Theme & switch to full wallpaper mode
    const modeCard = document.createElement('div');
    modeCard.className = 'pop-card';
    const thRow = document.createElement('div');
    thRow.className = 'set-row';
    const thLbl = document.createElement('span');
    thLbl.className = 'set-label';
    thLbl.textContent = '状态条配色';
    const thPills = document.createElement('div');
    thPills.className = 'set-pills';
    const themeItems = [
      { key: 'auto', label: '自动' },
      { key: 'light', label: '浅色' },
      { key: 'dark', label: '深色' },
    ];
    for (const tItem of themeItems) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'set-pill' + (themeMode === tItem.key ? ' active' : '');
      b.dataset.thememode = tItem.key;
      b.textContent = tItem.label;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        state.fullConfig = { ...state.fullConfig, themeMode: tItem.key };
        renderSnapshot(true);
        renderSettingsPopover();
        saveConfigPatch({ themeMode: tItem.key }, true);
      });
      thPills.appendChild(b);
    }
    thRow.appendChild(thLbl);
    thRow.appendChild(thPills);
    modeCard.appendChild(thRow);

    const wpRow = document.createElement('div');
    wpRow.className = 'set-row';
    wpRow.style.marginTop = '2px';
    const wpDesc = document.createElement('span');
    wpDesc.className = 'set-sub';
    wpDesc.textContent = '想体验动态壁纸与磨砂玻璃界面？';
    const wpBtn = document.createElement('button');
    wpBtn.type = 'button';
    wpBtn.className = 'pop-btn';
    wpBtn.id = 'ubEnableFullModeBtn';
    wpBtn.disabled = Boolean(state.modeSwitching);
    wpBtn.textContent = state.modeSwitching ? '正在启用…' : '启用动态壁纸';
    wpBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (state.modeSwitching) return;
      state.modeSwitching = true;
      renderSettingsPopover();
      try {
        const res = await saveConfigPatch({ appMode: 'full', enabled: true }, false);
        if (res) {
          state.settingsOpen = false;
          state.pinned = false;
          state.hovered = false;
          popover.classList.remove('is-settings');
          syncPopoverVisibility();
          renderPopoverContent(state.snapshot);
        }
      } finally {
        state.modeSwitching = false;
      }
    });
    wpRow.appendChild(wpDesc);
    wpRow.appendChild(wpBtn);
    modeCard.appendChild(wpRow);
    popover.appendChild(modeCard);

    // Footer
    const foot = document.createElement('div');
    foot.className = 'pop-foot';
    const statusTxt = document.createElement('span');
    if (state.configError) {
      statusTxt.className = 'set-err';
      statusTxt.textContent = state.configError;
    } else {
      statusTxt.textContent = '更改自动保存并即时生效';
    }
    const doneBtn = document.createElement('button');
    doneBtn.type = 'button';
    doneBtn.className = 'pop-btn is-primary';
    doneBtn.id = 'ubSettingsDoneBtn';
    doneBtn.textContent = '完成';
    doneBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      state.settingsOpen = false;
      state.pinned = false;
      state.hovered = false;
      popover.classList.remove('is-settings');
      syncPopoverVisibility();
      renderPopoverContent(state.snapshot);
    });
    foot.appendChild(statusTxt);
    foot.appendChild(doneBtn);
    popover.appendChild(foot);
  }

  function renderPopoverContent(snap) {
    const popover = state.refs.popover;
    if (state.settingsOpen && !hasWallpaperPanel()) {
      renderSettingsPopover();
      return;
    }
    popover.classList.remove('is-settings');
    popover.replaceChildren();
    const ub = state.ubConfig;
    const ac = computeEffectiveContext(snap ? snap.context : null, ub);

    // Card 1: Context Window
    if (ub.showContext || (!ub.showGemini && !ub.showClaude)) {
      const ctxCard = document.createElement('div');
      ctxCard.className = 'pop-card';

      const ctxTitle = document.createElement('div');
      ctxTitle.className = 'pop-title';
      const t1 = document.createElement('span');
      t1.textContent = '当前对话上下文';
      const t2 = document.createElement('span');
      t2.className = 'pop-title-right';
      const turnText = ac && !ac.isNewChat && ac.turnCount > 0 ? ` · 第 ${ac.turnCount} 轮` : '';
      t2.textContent = (ac ? ac.modelLabel : '暂无记录') + turnText;
      ctxTitle.appendChild(t1);
      ctxTitle.appendChild(t2);
      ctxCard.appendChild(ctxTitle);

      if (ac) {
        const meter = document.createElement('div');
        meter.className = 'ctx-meter';
        const fill = document.createElement('div');
        const usedPct = Math.max(0, Math.min(100, Number(ac.usedPct || 0)));
        fill.className = 'ctx-meter-fill' + (ac.overRecommended || ac.remainingPct <= 15 ? ' is-warn' : '');
        fill.style.width = (ac.isNewChat ? 0 : Math.max(usedPct, ac.contextTokens > 0 ? 1.5 : 0)) + '%';
        meter.appendChild(fill);

        if (ac.contextLimit > 0 && ac.recommendedLimit > 0 && ac.recommendedLimit < ac.contextLimit) {
          const tick = document.createElement('span');
          tick.className = 'ctx-rec-tick';
          tick.style.left = Math.min(98, Math.round((ac.recommendedLimit / ac.contextLimit) * 1000) / 10) + '%';
          tick.title = '建议新开对话参考线 (' + fmtTokens(ac.recommendedLimit) + ')';
          meter.appendChild(tick);
        }
        ctxCard.appendChild(meter);

        const grid = document.createElement('div');
        grid.className = 'pop-grid';
        const recText = ac.recommendedLimit ? fmtTokens(ac.recommendedLimit) : '300K';
        const hitLabel = ac.lastCacheHitRate === 0 && ac.convCacheHitRate > 0 ? '剩余 / 缓存均值' : '剩余 / 缓存命中';
        const hitVal = ac.lastCacheHitRate === 0 && ac.convCacheHitRate > 0 ? ac.convCacheHitRate : ac.cacheHitRate;
        const pairs = [
          ['已用 / 建议线', fmtTokens(ac.contextTokens) + ' / ' + recText],
          [hitLabel, ac.remainingPct + '% / ' + hitVal + '%'],
          ['窗口上限 / 输出', fmtTokens(ac.contextLimit) + ' / ' + fmtTokens(ac.outputTokens)],
        ];
        for (const [k, v] of pairs) {
          const kv = document.createElement('div');
          kv.className = 'pop-kv';
          const ke = document.createElement('span');
          ke.className = 'pop-k';
          ke.textContent = k;
          const ve = document.createElement('span');
          ve.className = 'pop-v';
          ve.textContent = v;
          kv.appendChild(ke);
          kv.appendChild(ve);
          grid.appendChild(kv);
        }
        ctxCard.appendChild(grid);

        if (ub.showContextWarning && ac.overRecommended) {
          const note = document.createElement('div');
          note.className = 'pop-note';
          note.textContent = '上下文已达 ' + recText + ' 提醒线，可执行 /compact 压缩或整理后开启新对话。';
          ctxCard.appendChild(note);
        }
      }
      popover.appendChild(ctxCard);
    }

    // Card 2: Official Quotas & Dependency Status
    const wantsAnyQuota = (ub.showGemini || ub.showClaude) && (ub.showFiveHour || ub.showWeekly);
    if (wantsAnyQuota) {
      const qCard = document.createElement('div');
      qCard.className = 'pop-card';

      const qTitle = document.createElement('div');
      qTitle.className = 'pop-title';
      const qt1 = document.createElement('span');
      qt1.textContent = '官方账号限额';
      const qt2 = document.createElement('span');
      qt2.className = 'pop-title-right';
      const depVer = snap && snap.quota && snap.quota.depVersion ? `agy v${snap.quota.depVersion}` : '';
      qt2.textContent = snap && snap.quota && snap.quota.fetchedAt ? '同步 ' + fmtTime(snap.quota.fetchedAt) : depVer;
      qTitle.appendChild(qt1);
      qTitle.appendChild(qt2);
      qCard.appendChild(qTitle);

      const depStatus = getQuotaDepStatus(snap);
      const authStatus = getQuotaAuthStatus(snap);
      const authReason = snap && snap.quota && snap.quota.authReason ? String(snap.quota.authReason) : '';
      const installCmd = (snap && snap.quota && snap.quota.installCmd) || 'irm https://antigravity.google/cli/install.ps1 | iex';

      if (depStatus === 'missing' || depStatus === 'install_failed') {
        const note = document.createElement('div');
        note.className = 'pop-note' + (depStatus === 'missing' ? ' is-info' : '');
        const msg = document.createElement('div');
        msg.textContent = depStatus === 'install_failed'
          ? '自动安装 agy CLI 未完成（' + ((snap && snap.quota && snap.quota.depError) || '请检查网络') + '）。可重试一键安装，或复制命令到 PowerShell 运行：'
          : '官方额度检测依赖 Antigravity CLI (agy)（免管理员，装于用户目录；上下文监控无需此依赖已正常工作）。';
        note.appendChild(msg);

        const acts = document.createElement('div');
        acts.className = 'pop-note-actions';

        const instBtn = document.createElement('button');
        instBtn.type = 'button';
        instBtn.className = 'pop-btn is-primary';
        instBtn.textContent = depStatus === 'install_failed' ? '重试一键安装' : '一键安装 agy CLI';
        instBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          triggerInstallAgy();
        });
        acts.appendChild(instBtn);

        const copyBtn = document.createElement('button');
        copyBtn.type = 'button';
        copyBtn.className = 'pop-btn';
        copyBtn.textContent = state.copiedCmd ? '已复制命令' : '复制命令';
        copyBtn.addEventListener('click', async (e) => {
          e.stopPropagation();
          const ok = await copyTextSafe(installCmd);
          if (ok) {
            state.copiedCmd = true;
            renderSnapshot();
            setTimeout(() => {
              state.copiedCmd = false;
              if (!state.disposed) renderSnapshot();
            }, 2000);
          }
        });
        acts.appendChild(copyBtn);

        const recheckBtn = document.createElement('button');
        recheckBtn.type = 'button';
        recheckBtn.className = 'pop-btn';
        recheckBtn.textContent = '重新检测';
        recheckBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          refreshSnapshot(true);
        });
        acts.appendChild(recheckBtn);

        note.appendChild(acts);
        qCard.appendChild(note);
      } else if (depStatus === 'installing') {
        const note = document.createElement('div');
        note.className = 'pop-note is-waiting';
        note.textContent = '正在从 antigravity.google 下载安装官方 agy CLI（约 20~60 秒），完成后将自动启用额度同步…';
        qCard.appendChild(note);
      } else if (authStatus === 'waiting') {
        const note = document.createElement('div');
        note.className = 'pop-note is-waiting';
        const msg = document.createElement('div');
        msg.id = 'ubAuthWaitMsg';
        const expAt = Number(snap && snap.quota && snap.quota.oauthExpiresAt) || 0;
        const remSec = expAt > 0 ? Math.max(0, Math.ceil((expAt - Date.now()) / 1000)) : 0;
        msg.textContent = remSec > 0
          ? `请在浏览器完成授权并粘贴剪切码（当前会话剩余 ${remSec}s，回车提交）：`
          : '请在浏览器完成 Google 授权；若页面显示授权码（剪切码），请粘贴到下方并回车提交：';
        note.appendChild(msg);

        const row = document.createElement('div');
        row.className = 'pop-code-row';

        const inp = document.createElement('input');
        inp.type = 'text';
        inp.id = 'ubAuthCodeInput';
        inp.className = 'pop-code-input';
        inp.autocomplete = 'off';
        inp.spellcheck = false;
        inp.placeholder = '粘贴浏览器给的授权码…';
        inp.disabled = Boolean(state.authCodeSubmitting);

        const subBtn = document.createElement('button');
        subBtn.type = 'button';
        subBtn.id = 'ubSubmitCodeBtn';
        subBtn.className = 'pop-btn is-primary';
        subBtn.disabled = Boolean(state.authCodeSubmitting);
        subBtn.textContent = state.authCodeSubmitting ? '提交中…' : '提交';

        const doSubmit = (e) => {
          if (e) e.stopPropagation();
          const val = String(inp.value || '').trim();
          if (!val) {
            state.authCodeError = '请先粘贴浏览器页面提供的授权码';
            let errEl = note.querySelector('.pop-code-err');
            if (!errEl) {
              errEl = document.createElement('div');
              errEl.className = 'pop-code-err';
              note.appendChild(errEl);
            }
            errEl.textContent = state.authCodeError;
            inp.focus();
            return;
          }
          inp.value = '';
          submitInteractiveAuthCode(val);
        };

        inp.addEventListener('click', (e) => e.stopPropagation());
        inp.addEventListener('keydown', (e) => {
          e.stopPropagation();
          if (e.key === 'Enter') {
            e.preventDefault();
            doSubmit(e);
          }
        });
        subBtn.addEventListener('click', doSubmit);

        row.appendChild(inp);
        row.appendChild(subBtn);
        note.appendChild(row);

        if (state.authCodeError) {
          const errEl = document.createElement('div');
          errEl.className = 'pop-code-err';
          errEl.textContent = state.authCodeError;
          note.appendChild(errEl);
        }
        qCard.appendChild(note);
      } else if (authStatus === 'syncing') {
        const note = document.createElement('div');
        note.className = 'pop-note is-syncing';
        note.textContent = '已收到授权信息，正在校验并同步官方账号限额…';
        qCard.appendChild(note);
      } else if (authStatus === 'required') {
        const note = document.createElement('div');
        note.className = 'pop-note';
        if (authReason === 'invalid_code') {
          note.textContent = '授权码无效或已超过 60 秒窗口，请点下方「更新登录」重新获取（浏览器已登录 Google 时点允许会秒出新码）。';
        } else if (authReason === 'timeout') {
          note.textContent = '本次 60 秒授权窗口已到期（若刚才已在浏览器登录过 Google，点下方「更新登录」将秒出新剪切码，复制粘贴即可）。';
        } else if (authReason === 'closed') {
          note.textContent = '登录页面已关闭，尚未完成授权；点击下方「更新登录」可重新拉起。';
        } else if (authReason === 'cancelled') {
          note.textContent = '已取消等待登录；需要同步官方限额时点击下方按钮即可。';
        } else {
          note.textContent = '首次使用或登录过期，需在浏览器完成一次 agy 授权以读取官方额度。';
        }
        qCard.appendChild(note);
      }

      if (depStatus === 'installed') {
        const enabledPools = buildEnabledPools(snap, ub);
        const poolsWithData = enabledPools.filter((p) => p.data && (p.data.fiveH || p.data.weekly));
        if (poolsWithData.length > 0) {
          for (const pool of poolsWithData) {
            const block = document.createElement('div');
            block.className = 'pop-qblock';

            const head = document.createElement('div');
            head.className = 'pop-qhead';
            const lbl = document.createElement('span');
            lbl.className = 'pool-label';
            lbl.appendChild(createBrandIconSvg(pool.brand));
            const name = document.createElement('span');
            name.textContent = pool.label;
            lbl.appendChild(name);
            head.appendChild(lbl);
            block.appendChild(head);

            const slots = [];
            if (ub.showFiveHour && pool.data.fiveH) slots.push({ label: '5 小时限额', data: pool.data.fiveH });
            if (ub.showWeekly && pool.data.weekly) slots.push({ label: '周限额', data: pool.data.weekly });

            for (const slot of slots) {
              const row = document.createElement('div');
              row.className = 'pop-qrow';
              const line = document.createElement('div');
              line.className = 'pop-qline';
              const lLeft = document.createElement('span');
              lLeft.textContent = slot.label;
              const lRight = document.createElement('span');
              const pct = slot.data.remainingPct;
              const tone = toneForRemaining(pct, false);
              lRight.className = 'val tone-' + tone;
              lRight.textContent = pct + '% ';
              const sub = document.createElement('span');
              sub.className = 'pop-qsub';
              sub.textContent = fmtCountdownFull(slot.data.resetMs);
              lRight.appendChild(sub);
              line.appendChild(lLeft);
              line.appendChild(lRight);

              const track = document.createElement('div');
              track.className = 'pop-track';
              const fill = document.createElement('div');
              fill.className = 'pop-fill tone-' + tone;
              fill.style.width = Math.max(0, Math.min(100, pct)) + '%';
              track.appendChild(fill);

              row.appendChild(line);
              row.appendChild(track);
              block.appendChild(row);
            }
            qCard.appendChild(block);
          }
        } else if (snap && snap.quota && snap.quota.planNote) {
          const note = document.createElement('div');
          note.className = 'pop-note is-info';
          note.textContent = snap.quota.planNote;
          qCard.appendChild(note);
        } else if (authStatus === 'ok') {
          const empty = document.createElement('div');
          empty.className = 'pop-qsub';
          empty.textContent = snap && snap.quota && snap.quota.error
            ? '暂未取到官方限额：' + snap.quota.error
            : '正在同步官方账号限额…';
          qCard.appendChild(empty);
        }
      }
      popover.appendChild(qCard);
    }

    // Footer — Unified Wallpaper Panel buttons
    const foot = document.createElement('div');
    foot.className = 'pop-foot';
    const fTime = document.createElement('span');
    fTime.textContent = (state.pinned ? '已固定 · ' : '') + '更新于 ' + fmtTime(snap ? snap.generatedAt : 0);

    const btns = document.createElement('div');
    btns.className = 'pop-foot-btns';

    const setBtn = document.createElement('button');
    setBtn.type = 'button';
    setBtn.className = 'pop-btn';
    setBtn.id = 'ubOpenSettingsBtn';
    setBtn.textContent = '显示设置';
    setBtn.title = hasWallpaperPanel() ? '打开壁纸与状态条控制面板' : '打开状态条显示设置';
    if (hasWallpaperPanel() && window.__AGY_WP_HAS_UPDATE__) {
      const uDot = document.createElement('span');
      uDot.className = 'update-dot';
      setBtn.appendChild(uDot);
    }
    setBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (hasWallpaperPanel()) {
        openWallpaperTab('usage');
      } else {
        state.settingsOpen = true;
        state.pinned = true;
        state.configError = '';
        syncPopoverVisibility();
        renderSettingsPopover();
      }
    });
    btns.appendChild(setBtn);

    const depStatus = getQuotaDepStatus(snap);
    const authStatus = getQuotaAuthStatus(snap);
    const btn = document.createElement('button');
    btn.type = 'button';

    if (wantsAnyQuota && (depStatus === 'missing' || depStatus === 'install_failed')) {
      btn.className = 'pop-btn is-primary';
      btn.textContent = '安装 agy';
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        triggerInstallAgy();
      });
    } else if (wantsAnyQuota && depStatus === 'installing') {
      btn.className = 'pop-btn';
      btn.disabled = true;
      btn.textContent = '安装中…';
    } else if (wantsAnyQuota && authStatus === 'required') {
      btn.className = 'pop-btn is-auth';
      btn.disabled = Boolean(state.inFlight);
      btn.textContent = '更新登录';
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        startInteractiveLogin();
      });
    } else if (wantsAnyQuota && authStatus === 'waiting') {
      btn.className = 'pop-btn';
      btn.textContent = '取消等待';
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        cancelInteractiveLogin();
      });
    } else if (wantsAnyQuota && authStatus === 'syncing') {
      btn.className = 'pop-btn';
      btn.disabled = true;
      btn.textContent = '同步中…';
    } else {
      btn.className = 'pop-btn';
      btn.disabled = Boolean(state.inFlight);
      btn.textContent = state.inFlight ? '刷新中…' : '刷新';
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        refreshSnapshot(true);
      });
    }
    btns.appendChild(btn);

    foot.appendChild(fTime);
    foot.appendChild(btns);
    popover.appendChild(foot);
  }

  function renderSnapshot(skipPopover) {
    if (state.disposed || !state.host || !state.refs) return;
    const ub = state.ubConfig;
    const idleOp = Math.min(0.85, Math.max(0.2, Number(ub.idleOpacity) || 0.45));
    const idleSat = Math.round((0.32 + 0.68 * idleOp) * 100) / 100;
    state.host.style.setProperty('--ub-host-font', detectHostFontFamily());
    state.host.style.setProperty('--ub-idle-opacity', String(idleOp));
    state.host.style.setProperty('--ub-idle-sat', String(idleSat));
    state.host.setAttribute('data-theme', detectDarkTheme() ? 'dark' : 'light');
    state.host.setAttribute('data-wp-active', detectWallpaperActive() ? '1' : '0');
    state.host.setAttribute('data-overlap', ub.overlapMode || 'fade');
    syncScrollerFadeMask();

    const { items, right } = state.refs;
    items.replaceChildren();
    right.replaceChildren();

    const snap = state.snapshot;
    const depStatus = getQuotaDepStatus(snap);
    const authStatus = getQuotaAuthStatus(snap);
    const authReason = snap && snap.quota && snap.quota.authReason ? String(snap.quota.authReason) : '';
    syncFastPolling(snap);

    const wantsAnyQuota = (ub.showGemini || ub.showClaude) && (ub.showFiveHour || ub.showWeekly);
    let leftCount = 0;

    // 1. Quota metrics on left (clean — brand icon now lives next to model name on the right)
    if (wantsAnyQuota && depStatus === 'installed') {
      const allEnabled = buildEnabledPools(snap, ub);
      const visiblePools = selectBarPools(allEnabled, snap);

      visiblePools.forEach((pool, idx) => {
        if (idx > 0) {
          const sep = document.createElement('span');
          sep.className = 'sep';
          items.appendChild(sep);
        }
        const pGroup = document.createElement('span');
        pGroup.className = 'pool-group';

        if (ub.showFiveHour) {
          const fiveData = pool.data && pool.data.fiveH;
          const cd = ub.showCountdown && fiveData ? fmtCountdownCompact(fiveData.resetMs) : '';
          pGroup.appendChild(createBarMetricNode('5h', fiveData ? fiveData.remainingPct : null, cd, false, false).wrap);
        }
        if (ub.showWeekly) {
          const weekData = pool.data && pool.data.weekly;
          const cd = ub.showCountdown && weekData ? fmtCountdownCompact(weekData.resetMs) : '';
          pGroup.appendChild(createBarMetricNode('周', weekData ? weekData.remainingPct : null, cd, false, false).wrap);
        }

        items.appendChild(pGroup);
        leftCount++;
      });
    }

    const ac = computeEffectiveContext(snap ? snap.context : null, ub);

    // 2. Context item on left
    if (ub.showContext) {
      if (leftCount > 0) {
        const sep = document.createElement('span');
        sep.className = 'sep';
        items.appendChild(sep);
      }
      const ctxBuilt = createBarMetricNode(
        '上下文',
        ac ? ac.remainingPct : null,
        '',
        true,
        Boolean(ub.showContextWarning && ac && ac.overRecommended)
      );
      if (ac && !ac.isNewChat && ub.showContextTokens) {
        const tkTxt = document.createElement('span');
        tkTxt.className = 'meta-txt';
        tkTxt.textContent = fmtTokens(ac.contextTokens);
        ctxBuilt.txtGroup.appendChild(tkTxt);
      }
      if (ac && !ac.isNewChat && ub.showCacheHit) {
        const hitVal = ac.lastCacheHitRate === 0 && ac.convCacheHitRate > 0 ? ac.convCacheHitRate : ac.cacheHitRate;
        const chTxt = document.createElement('span');
        chTxt.className = 'meta-txt';
        chTxt.textContent = '缓存' + Math.round(hitVal) + '%';
        ctxBuilt.txtGroup.appendChild(chTxt);
      }
      items.appendChild(ctxBuilt.wrap);
      leftCount++;
    }

    // 3. Action pills & Model label on right (clean, zero redundant icon)
    if (wantsAnyQuota && (depStatus === 'missing' || depStatus === 'install_failed' || depStatus === 'installing')) {
      const depBtn = document.createElement('button');
      depBtn.type = 'button';
      const dot = document.createElement('span');
      dot.className = 'pill-dot';
      const lbl = document.createElement('span');
      if (depStatus === 'installing') {
        depBtn.className = 'pill-action is-waiting';
        depBtn.disabled = true;
        lbl.textContent = '正在安装 agy CLI…';
      } else if (depStatus === 'install_failed') {
        depBtn.className = 'pill-action';
        lbl.textContent = 'agy 安装未完成 · 查看';
        depBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          state.pinned = true;
          syncPopoverVisibility();
        });
      } else {
        depBtn.className = 'pill-action is-dep';
        lbl.textContent = '安装 agy 检测额度';
        depBtn.title = '点击展开或一键安装官方 Antigravity CLI (agy) 以启用额度监控';
        depBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          state.pinned = true;
          syncPopoverVisibility();
        });
      }
      depBtn.appendChild(dot);
      depBtn.appendChild(lbl);
      right.appendChild(depBtn);
    } else if (wantsAnyQuota && authStatus !== 'ok') {
      const authBtn = document.createElement('button');
      authBtn.type = 'button';
      const aDot = document.createElement('span');
      aDot.className = 'pill-dot';
      const aLbl = document.createElement('span');

      if (authStatus === 'required') {
        authBtn.className = 'pill-action';
        aLbl.textContent = '更新登录状态';
        authBtn.title = authReason === 'closed'
          ? '登录页面已关闭，尚未完成登录；点击重新拉起登录'
          : '点击拉起浏览器完成官方额度登录授权';
        authBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          startInteractiveLogin();
        });
      } else if (authStatus === 'waiting') {
        authBtn.className = 'pill-action is-waiting';
        aLbl.textContent = '等待登录 / 填授权码';
        authBtn.title = '点击展开浮窗粘贴浏览器提供的授权码（若浏览器自动完成回调则无需输入）';
        authBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          state.settingsOpen = false;
          state.pinned = true;
          syncPopoverVisibility();
          if (!state.refs.popover.querySelector('#ubAuthCodeInput')) {
            renderPopoverContent(state.snapshot);
          }
          const inp = state.refs.popover.querySelector('#ubAuthCodeInput');
          if (inp) setTimeout(() => inp.focus(), 30);
        });
      } else if (authStatus === 'syncing') {
        authBtn.className = 'pill-action is-syncing';
        authBtn.disabled = true;
        aLbl.textContent = '正在同步额度…';
      }
      authBtn.appendChild(aDot);
      authBtn.appendChild(aLbl);
      right.appendChild(authBtn);
    }

    if (ub.showContext && ub.showContextWarning && ac && (ac.remainingPct <= 15 || ac.overRecommended)) {
      const warnChip = document.createElement('span');
      warnChip.className = 'warn-chip' + (ac.remainingPct <= 15 ? ' is-danger' : '');
      warnChip.textContent = ac.remainingPct <= 15 ? '建议 /compact' : '建议新对话';
      right.appendChild(warnChip);
    }

    const isLoading = authStatus === 'ok' && depStatus === 'installed' && Boolean(
      state.inFlight || (snap && snap.quota && snap.quota.loading)
    );

    if (ub.showModelName && ac && ac.modelLabel) {
      const mTxt = document.createElement('span');
      mTxt.className = 'model-txt';
      const activeBrand = resolveActiveBrand(snap);
      mTxt.appendChild(createBrandIconSvg(activeBrand));
      const mLabel = document.createElement('span');
      mLabel.textContent = ac.modelLabel;
      const dot = document.createElement('span');
      dot.className = 'dot' + (isLoading ? ' is-loading' : '');
      mTxt.appendChild(mLabel);
      mTxt.appendChild(dot);
      right.appendChild(mTxt);
      leftCount++;
    } else if (isLoading) {
      const dot = document.createElement('span');
      dot.className = 'dot is-loading';
      right.appendChild(dot);
    }

    if (leftCount === 0 && right.childElementCount === 0) {
      const hint = document.createElement('span');
      hint.className = 'empty-hint';
      hint.textContent = '状态条已开启 · 悬停可打开显示设置';
      items.appendChild(hint);
    }

    if (state.settingsOpen && hasWallpaperPanel()) {
      state.settingsOpen = false;
    }
    const preserveCodeInput = Boolean(
      state.refs.popover.querySelector('#ubAuthCodeInput') &&
      depStatus === 'installed' &&
      authStatus === 'waiting' &&
      !state.authCodeSubmitting
    );
    if (preserveCodeInput) {
      const waitMsg = state.refs.popover.querySelector('#ubAuthWaitMsg');
      const expAt = Number(snap && snap.quota && snap.quota.oauthExpiresAt) || 0;
      if (waitMsg && expAt > 0) {
        const remSec = Math.max(0, Math.ceil((expAt - Date.now()) / 1000));
        waitMsg.textContent = remSec > 0
          ? `请在浏览器完成授权并粘贴剪切码（当前会话剩余 ${remSec}s，回车提交）：`
          : '本次 60s 窗口即将到期，若提交失败请重新点一次「更新登录」（秒出新码）：';
      }
    }
    if (!skipPopover && !state.settingsOpen && !preserveCodeInput) {
      renderPopoverContent(snap);
    }
  }

  function isBlankNewChat() {
    try {
      return !document.querySelector('[data-testid="user-message-content"], [class*="user-input-step"], [data-testid="thinking-collapsible-trigger"]');
    } catch (_) {
      return false;
    }
  }

  function extractConversationIdFromLocation() {
    const uuidRe = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
    try {
      const href = String(window.location.href || '');
      const m = href.match(uuidRe);
      if (m) return m[0];
      const el = document.querySelector('[data-conversation-id], [aria-current="page"], [aria-selected="true"]');
      if (el) {
        const raw = el.getAttribute('data-conversation-id') || el.getAttribute('data-id') || el.getAttribute('href') || '';
        const m2 = String(raw).match(uuidRe);
        if (m2) return m2[0];
      }
      return '';
    } catch (_) {
      return '';
    }
  }

  async function startInteractiveLogin() {
    if (state.disposed || !state.ubConfig.enabled) return;
    state.authCodeError = '';
    state.settingsOpen = false;
    state.pinned = true;
    syncPopoverVisibility();
    try {
      const res = await callUsageApi('/api/usage/login', {
        conversationId: extractConversationIdFromLocation(),
        isNewChat: isBlankNewChat(),
      });
      if (res && res.snapshot) state.snapshot = res.snapshot;
    } finally {
      renderSnapshot();
      const inp = state.refs && state.refs.popover ? state.refs.popover.querySelector('#ubAuthCodeInput') : null;
      if (inp) setTimeout(() => inp.focus(), 40);
    }
  }

  async function submitInteractiveAuthCode(code) {
    if (state.disposed || state.authCodeSubmitting) return;
    state.authCodeSubmitting = true;
    state.authCodeError = '';
    try {
      const res = await callUsageApi('/api/usage/submit-code', {
        code,
        conversationId: extractConversationIdFromLocation(),
        isNewChat: isBlankNewChat(),
      });
      if (res && res.snapshot) {
        state.snapshot = res.snapshot;
      }
      if (!res || !res.submitted) {
        state.authCodeError = '授权会话已超时或结束，请重新点击「更新登录」获取新授权码';
      }
    } finally {
      state.authCodeSubmitting = false;
      renderSnapshot();
    }
  }

  async function cancelInteractiveLogin() {
    if (state.disposed) return;
    state.authCodeError = '';
    try {
      const res = await callUsageApi('/api/usage/cancel-login', {
        conversationId: extractConversationIdFromLocation(),
        isNewChat: isBlankNewChat(),
      });
      if (res && res.snapshot) state.snapshot = res.snapshot;
    } finally {
      renderSnapshot();
    }
  }

  async function triggerInstallAgy() {
    if (state.disposed) return;
    try {
      const res = await callUsageApi('/api/usage/install-agy', {
        conversationId: extractConversationIdFromLocation(),
        isNewChat: isBlankNewChat(),
      });
      if (res && res.snapshot) state.snapshot = res.snapshot;
    } finally {
      renderSnapshot();
    }
  }

  async function refreshSnapshot(forceQuota) {
    if (state.disposed || !state.ubConfig.enabled) return;
    if (state.inFlight) {
      if (forceQuota) state.pendingForce = true;
      return;
    }
    state.inFlight = true;
    renderSnapshot();
    try {
      const res = await callUsageApi('/api/usage/snapshot', {
        conversationId: extractConversationIdFromLocation(),
        isNewChat: isBlankNewChat(),
        forceQuota: Boolean(forceQuota),
      });
      if (res && res.snapshot) {
        state.snapshot = res.snapshot;
      }
    } finally {
      state.inFlight = false;
      renderSnapshot();
      if (state.pendingForce && !state.disposed && state.ubConfig.enabled) {
        state.pendingForce = false;
        refreshSnapshot(true);
      }
    }
  }

  function isElementVisible(el) {
    if (!el || !el.isConnected) return false;
    try {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.right > 0 && r.left < window.innerWidth;
    } catch (_) {
      return false;
    }
  }

  function pickEditorCandidate(editors, excludeSelector) {
    let bestEditor = null;
    let bestPriority = -1;
    let bestLeft = Infinity;
    let bestBottom = -1;

    for (let i = 0; i < editors.length; i++) {
      const ed = editors[i];
      if (!isElementVisible(ed)) continue;
      if (excludeSelector && ed.closest && ed.closest(excludeSelector)) continue;
      const r = ed.getBoundingClientRect();
      if (r.width < 200 || r.height < 14) continue;
      if (r.right <= 20 || r.left >= window.innerWidth - 20) continue;
      if (r.bottom < window.innerHeight * 0.25 || r.top >= window.innerHeight) continue;

      const priority = ed.getAttribute('data-lexical-editor') === 'true' ? 2 : 1;
      const better =
        priority > bestPriority ||
        (priority === bestPriority && (r.left < bestLeft - 4 || (Math.abs(r.left - bestLeft) <= 4 && r.bottom > bestBottom)));
      if (better) {
        bestPriority = priority;
        bestLeft = r.left;
        bestBottom = r.bottom;
        bestEditor = ed;
      }
    }
    return bestEditor;
  }

  // Mount OUTSIDE .surface-composer (immediately above it with a tight 2px gap) so New Chat
  // controls ("此计算机 / 无项目") stay grouped with the composer card, while transparent default
  // + z-index: 3 let seasonal snowdrift and falling snow sit right behind the bar's text.
  function findComposerAnchor() {
    const outerComposer = document.querySelector('.surface-composer');
    if (outerComposer && isElementVisible(outerComposer)) {
      return outerComposer;
    }

    const innerCard = document.querySelector('.surface-composer-card');
    if (innerCard && isElementVisible(innerCard)) {
      return innerCard;
    }

    const tagged = document.querySelector('[data-agy-zone="composer"]');
    if (tagged && isElementVisible(tagged)) {
      return tagged;
    }

    const editors = document.querySelectorAll('[data-lexical-editor="true"][contenteditable="true"], [role="textbox"][contenteditable="true"], [role="combobox"][contenteditable="true"], textarea');
    const excludeSelector = '.monaco-editor, .cm-editor, .xterm, [role="dialog"], [data-sidebar-scroll-container="true"], #agy-wp-host';
    const bestEditor = pickEditorCandidate(editors, excludeSelector) || pickEditorCandidate(editors, '#agy-wp-host');
    if (!bestEditor) return null;

    const edRect = bestEditor.getBoundingClientRect();
    const maxCardH = Math.min(440, window.innerHeight * 0.45);
    let cur = bestEditor.parentElement;
    let outermostMatch = null;
    let fallbackCard = null;

    for (let depth = 0; depth < 9 && cur && cur !== document.body; depth++) {
      if (cur.querySelector && cur.querySelector('[data-testid="user-message-content"]')) {
        break;
      }
      if (cur.classList && cur.classList.contains('surface-composer')) {
        return cur;
      }
      const r = cur.getBoundingClientRect();
      if (r.height > maxCardH || r.width > edRect.width + 260) {
        break;
      }
      if (r.height >= 40) {
        fallbackCard = cur;
        const cs = getComputedStyle(cur);
        const radius = parseFloat(cs.borderTopLeftRadius || '0') || 0;
        const borderW = parseFloat(cs.borderTopWidth || '0') || 0;
        const boxShadow = cs.boxShadow && cs.boxShadow !== 'none';
        if (radius >= 6 || borderW > 0 || boxShadow) {
          outermostMatch = cur;
        }
      }
      cur = cur.parentElement;
    }
    return outermostMatch || fallbackCard;
  }

  function notifyHostMountState(isMounted) {
    try {
      document.documentElement.classList.toggle('agy-ub-mounted', Boolean(isMounted));
      if (typeof window.__AGY_WP_SYNC_TRIGGER__ === 'function') {
        window.__AGY_WP_SYNC_TRIGGER__();
      }
    } catch (_) {}
  }

  function ensureScrollerFadeStyle() {
    let el = document.getElementById(SCROLLER_FADE_STYLE_ID);
    if (!el) {
      el = document.createElement('style');
      el.id = SCROLLER_FADE_STYLE_ID;
      el.textContent = `
        [data-agy-ub-fade="1"] {
          -webkit-mask-image: linear-gradient(
            to bottom,
            rgba(0, 0, 0, 0) 0px,
            rgba(0, 0, 0, 1) 28px,
            rgba(0, 0, 0, 1) calc(100% - 34px),
            rgba(0, 0, 0, 0.14) calc(100% - 6px),
            rgba(0, 0, 0, 0.04) 100%
          ) !important;
          mask-image: linear-gradient(
            to bottom,
            rgba(0, 0, 0, 0) 0px,
            rgba(0, 0, 0, 1) 28px,
            rgba(0, 0, 0, 1) calc(100% - 34px),
            rgba(0, 0, 0, 0.14) calc(100% - 6px),
            rgba(0, 0, 0, 0.04) 100%
          ) !important;
        }
      `;
      (document.head || document.documentElement).appendChild(el);
    }
  }

  function clearScrollerFadeMask() {
    if (state.fadedScroller) {
      try { state.fadedScroller.removeAttribute('data-agy-ub-fade'); } catch (_) {}
      state.fadedScroller = null;
    }
    try {
      const leftovers = document.querySelectorAll('[data-agy-ub-fade="1"]');
      for (let i = 0; i < leftovers.length; i++) {
        leftovers[i].removeAttribute('data-agy-ub-fade');
      }
    } catch (_) {}
  }

  function syncScrollerFadeMask() {
    const wantFade = !state.disposed && state.ubConfig.enabled && state.ubConfig.overlapMode === 'fade' && !isBlankNewChat();
    if (!wantFade) {
      clearScrollerFadeMask();
      return;
    }
    const scroller = findChatScroller(true);
    if (!scroller) {
      clearScrollerFadeMask();
      return;
    }
    ensureScrollerFadeStyle();
    if (state.fadedScroller && state.fadedScroller !== scroller) {
      try { state.fadedScroller.removeAttribute('data-agy-ub-fade'); } catch (_) {}
    }
    scroller.setAttribute('data-agy-ub-fade', '1');
    state.fadedScroller = scroller;
  }

  function unmountHost() {
    state.pinned = false;
    state.hovered = false;
    clearScrollerFadeMask();
    if (state.fastPollTimer) {
      clearInterval(state.fastPollTimer);
      state.fastPollTimer = null;
    }
    if (state.host && state.host.parentElement) {
      try { state.host.parentElement.removeChild(state.host); } catch (_) {}
    }
    notifyHostMountState(false);
  }

  function ensureMounted() {
    if (state.disposed) return false;
    if (!state.ubConfig.enabled) {
      unmountHost();
      return false;
    }

    const anchor = findComposerAnchor();
    if (!anchor || !anchor.parentElement) {
      notifyHostMountState(false);
      return false;
    }

    if (!state.host) {
      const stale = document.getElementById(HOST_ID);
      if (stale && stale.parentElement) {
        try { stale.parentElement.removeChild(stale); } catch (_) {}
      }
      const host = document.createElement('div');
      host.id = HOST_ID;
      host.setAttribute('data-agy-usage-bar', '1');
      const shadow = host.attachShadow({ mode: 'open' });
      state.host = host;
      state.shadow = shadow;
      state.refs = buildShadowUi(shadow);
    }

    if (anchor.previousElementSibling !== state.host) {
      anchor.parentElement.insertBefore(state.host, anchor);
    }
    notifyHostMountState(true);
    renderSnapshot();
    return true;
  }

  function isHostMounted() {
    return Boolean(state.host && state.host.isConnected && state.refs && isElementVisible(state.refs.bar));
  }

  function findChatScroller(allowNonOverflow) {
    try {
      let cur = state.host ? state.host.parentElement : null;
      for (let depth = 0; depth < 10 && cur && cur !== document.body; depth++) {
        const parent = cur.parentElement;
        if (parent && parent.children.length > 1) {
          for (let i = 0; i < parent.children.length; i++) {
            const sib = parent.children[i];
            if (sib === cur) continue;
            const candidate = sib.matches && sib.matches('.overflow-y-auto, [class*="overflow-y-auto"]')
              ? sib
              : (sib.querySelector ? sib.querySelector('.overflow-y-auto, [class*="overflow-y-auto"]') : null);
            if (candidate && (allowNonOverflow || candidate.scrollHeight > candidate.clientHeight + 2)) {
              return candidate;
            }
          }
        }
        cur = parent;
      }
      const fallback = document.querySelector('.overflow-y-auto.overscroll-y-none');
      if (fallback && (allowNonOverflow || fallback.scrollHeight > fallback.clientHeight + 2)) return fallback;
    } catch (_) {}
    return null;
  }

  function scheduleEnsureMount() {
    if (state.disposed || state.mountTimer) return;
    state.mountTimer = setTimeout(() => {
      state.mountTimer = null;
      if (state.disposed) return;
      if (!state.ubConfig.enabled) {
        unmountHost();
        return;
      }
      const wasMounted = isHostMounted();
      const nowMounted = ensureMounted();
      const curUrl = String(window.location.href || '');
      const hasMsgs = !isBlankNewChat();
      if (nowMounted && (!wasMounted || curUrl !== state.lastUrl || hasMsgs !== state.lastHasMessages)) {
        state.lastUrl = curUrl;
        state.lastHasMessages = hasMsgs;
        refreshSnapshot(false);
      }
    }, 180);
  }

  const onDocClick = (e) => {
    if (state.pinned && state.host && !state.host.contains(e.target)) {
      state.pinned = false;
      if (state.settingsOpen) {
        state.settingsOpen = false;
        renderPopoverContent(state.snapshot);
      }
      syncPopoverVisibility();
    }
  };

  const onKeyDown = (e) => {
    if (!state.ubConfig.enabled) return;
    if (e && e.key === 'Escape' && state.pinned) {
      state.pinned = false;
      if (state.settingsOpen) {
        state.settingsOpen = false;
        renderPopoverContent(state.snapshot);
      }
      syncPopoverVisibility();
      return;
    }
    if (e && e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      const active = document.activeElement;
      const role = active ? active.getAttribute('role') : '';
      if (active && (active.getAttribute('data-lexical-editor') === 'true' || role === 'textbox' || role === 'combobox' || active.tagName === 'TEXTAREA')) {
        setTimeout(() => refreshSnapshot(false), 1500);
        setTimeout(() => refreshSnapshot(false), 3800);
      }
    }
  };

  function removeMiniTrigger() {
    if (state.miniHost && state.miniHost.parentElement) {
      try { state.miniHost.parentElement.removeChild(state.miniHost); } catch (_) {}
    }
    state.miniHost = null;
    state.miniBtn = null;
  }

  function applyMiniTriggerPos() {
    if (!state.miniBtn) return;
    const bp = (state.fullConfig && state.fullConfig.buttonPos && typeof state.fullConfig.buttonPos === 'object')
      ? state.fullConfig.buttonPos
      : { right: 18, bottom: 18 };
    const maxR = Math.max(8, window.innerWidth - 44);
    const maxB = Math.max(8, window.innerHeight - 44);
    const right = Math.min(maxR, Math.max(8, Number(bp.right) || 18));
    const bottom = Math.min(maxB, Math.max(8, Number(bp.bottom) || 18));
    state.miniBtn.style.right = right + 'px';
    state.miniBtn.style.bottom = bottom + 'px';
  }

  function syncMiniTrigger() {
    if (state.disposed) {
      removeMiniTrigger();
      return;
    }
    const shouldShow = !hasWallpaperPanel() && !state.ubConfig.enabled;
    if (!shouldShow) {
      removeMiniTrigger();
      return;
    }
    const isDark = detectDarkTheme();
    if (state.miniHost && state.miniHost.isConnected && state.miniBtn) {
      state.miniHost.setAttribute('data-theme', isDark ? 'dark' : 'light');
      applyMiniTriggerPos();
      return;
    }

    const old = document.getElementById(MINI_TRIGGER_ID);
    if (old && old.parentElement) {
      try { old.parentElement.removeChild(old); } catch (_) {}
    }

    const mHost = document.createElement('div');
    mHost.id = MINI_TRIGGER_ID;
    mHost.setAttribute('data-theme', isDark ? 'dark' : 'light');
    mHost.style.position = 'fixed';
    mHost.style.inset = '0';
    mHost.style.pointerEvents = 'none';
    mHost.style.zIndex = '2147483640';

    const mShadow = mHost.attachShadow({ mode: 'open' });
    const mStyle = document.createElement('style');
    mStyle.textContent = `
      .mini-trigger {
        pointer-events: auto;
        position: fixed;
        width: 34px;
        height: 34px;
        border-radius: 11px;
        border: 1px solid rgba(15, 23, 42, 0.09);
        background: rgba(255, 255, 255, 0.74);
        backdrop-filter: blur(18px) saturate(1.3);
        -webkit-backdrop-filter: blur(18px) saturate(1.3);
        box-shadow: 0 4px 16px rgba(15, 23, 42, 0.08);
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        color: #475569;
        padding: 0;
        user-select: none;
        transition: transform 0.16s ease, background 0.16s ease, box-shadow 0.16s ease, color 0.16s ease;
      }
      .mini-trigger:hover {
        background: rgba(255, 255, 255, 0.94);
        color: #0f172a;
        box-shadow: 0 8px 22px rgba(15, 23, 42, 0.12);
        transform: translateY(-1px);
      }
      .mini-trigger:active {
        transform: scale(0.96);
      }
      .mini-trigger:focus-visible {
        outline: 2px solid #2563eb;
        outline-offset: 2px;
      }
      :host([data-theme="dark"]) .mini-trigger {
        background: rgba(18, 24, 38, 0.78);
        border-color: rgba(255, 255, 255, 0.14);
        color: #cbd5e1;
        box-shadow: 0 6px 20px rgba(0, 0, 0, 0.35);
      }
      :host([data-theme="dark"]) .mini-trigger:hover {
        background: rgba(28, 36, 54, 0.94);
        color: #ffffff;
      }
      :host([data-theme="dark"]) .mini-trigger:focus-visible {
        outline-color: #60a5fa;
      }
    `;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'ubMiniTriggerBtn';
    btn.className = 'mini-trigger';
    btn.title = '打开状态条（拖拽可调整位置）';
    btn.setAttribute('aria-label', '重新打开上下文与额度状态条');
    const makeSvg = (tag, attrs) => {
      const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
      return el;
    };
    const svg = makeSvg('svg', {
      width: '16',
      height: '16',
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '1.8',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    });
    svg.appendChild(makeSvg('rect', { x: '3', y: '5', width: '18', height: '14', rx: '4' }));
    svg.appendChild(makeSvg('path', { d: 'M7.5 12h4.5' }));
    svg.appendChild(makeSvg('circle', { cx: '16', cy: '12', r: '1.5' }));
    btn.appendChild(svg);

    let dragState = null;
    btn.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const curRight = parseFloat(btn.style.right) || 18;
      const curBottom = parseFloat(btn.style.bottom) || 18;
      dragState = {
        id: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        startRight: curRight,
        startBottom: curBottom,
        moved: false,
      };
      try { btn.setPointerCapture(e.pointerId); } catch (_) {}
    });
    btn.addEventListener('pointermove', (e) => {
      if (!dragState || e.pointerId !== dragState.id) return;
      const dx = e.clientX - dragState.startX;
      const dy = e.clientY - dragState.startY;
      if (!dragState.moved && Math.hypot(dx, dy) > 4) {
        dragState.moved = true;
      }
      if (!dragState.moved) return;
      const maxR = Math.max(8, window.innerWidth - 44);
      const maxB = Math.max(8, window.innerHeight - 44);
      const nr = Math.round(Math.min(maxR, Math.max(8, dragState.startRight - dx)));
      const nb = Math.round(Math.min(maxB, Math.max(8, dragState.startBottom - dy)));
      btn.style.right = nr + 'px';
      btn.style.bottom = nb + 'px';
    });
    const finishDrag = (e) => {
      if (!dragState || e.pointerId !== dragState.id) return;
      const wasMoved = dragState.moved;
      try { btn.releasePointerCapture(e.pointerId); } catch (_) {}
      dragState = null;
      if (wasMoved) {
        const right = Math.round(parseFloat(btn.style.right) || 18);
        const bottom = Math.round(parseFloat(btn.style.bottom) || 18);
        state.fullConfig = { ...state.fullConfig, buttonPos: { right, bottom } };
        saveConfigPatch({ buttonPos: { right, bottom } }, false);
        btn.dataset.justDragged = '1';
        setTimeout(() => { delete btn.dataset.justDragged; }, 80);
      }
    };
    btn.addEventListener('pointerup', finishDrag);
    btn.addEventListener('pointercancel', finishDrag);
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (btn.dataset.justDragged) return;
      saveUsageSubPatch({ enabled: true });
      refreshSnapshot(false);
    });

    mShadow.appendChild(mStyle);
    mShadow.appendChild(btn);
    (document.body || document.documentElement).appendChild(mHost);
    state.miniHost = mHost;
    state.miniBtn = btn;
    applyMiniTriggerPos();
  }

  function applyExternalConfig(nextFullCfg) {
    if (state.disposed || !nextFullCfg || typeof nextFullCfg !== 'object') return;
    const prevUb = state.ubConfig;
    const prevHadQuota = (prevUb.showGemini || prevUb.showClaude) && (prevUb.showFiveHour || prevUb.showWeekly);
    state.fullConfig = { ...state.fullConfig, ...nextFullCfg };
    if (nextFullCfg.usageBar && typeof nextFullCfg.usageBar === 'object') {
      state.fullConfig.usageBar = { ...(state.fullConfig.usageBar || {}), ...nextFullCfg.usageBar };
    }
    state.ubConfig = normalizeUsageBarCfg(state.fullConfig);

    if (!state.ubConfig.enabled) {
      unmountHost();
      syncMiniTrigger();
      return;
    }

    syncMiniTrigger();
    const mounted = ensureMounted();
    if (!prevUb.enabled && state.ubConfig.enabled && mounted) {
      refreshSnapshot(false);
      return;
    }

    const nowHasQuota = (state.ubConfig.showGemini || state.ubConfig.showClaude) &&
      (state.ubConfig.showFiveHour || state.ubConfig.showWeekly);
    if (!prevHadQuota && nowHasQuota && (!state.snapshot || !state.snapshot.quota || !state.snapshot.quota.groups)) {
      refreshSnapshot(true);
      return;
    }

    renderSnapshot();
  }

  function start() {
    if (state.disposed) return;
    syncMiniTrigger();
    if (state.ubConfig.enabled) {
      ensureMounted();
      state.lastUrl = String(window.location.href || '');
      state.lastHasMessages = !isBlankNewChat();
      refreshSnapshot(false);
    } else {
      notifyHostMountState(false);
    }

    if (typeof MutationObserver === 'function') {
      if (document.body) {
        state.observer = new MutationObserver(() => {
          syncMiniTrigger();
          if (!state.ubConfig.enabled) return;
          const hasMsgs = !isBlankNewChat();
          if (!isHostMounted() || String(window.location.href || '') !== state.lastUrl || hasMsgs !== state.lastHasMessages) {
            scheduleEnsureMount();
          }
        });
        state.observer.observe(document.body, { childList: true, subtree: true });
      }
      if (document.documentElement) {
        state.rootAttrObserver = new MutationObserver(() => {
          if (state.disposed) return;
          const isDark = detectDarkTheme();
          if (state.ubConfig.enabled && state.host) {
            state.host.setAttribute('data-theme', isDark ? 'dark' : 'light');
            state.host.setAttribute('data-wp-active', detectWallpaperActive() ? '1' : '0');
          }
          if (state.miniHost) {
            state.miniHost.setAttribute('data-theme', isDark ? 'dark' : 'light');
          }
        });
        state.rootAttrObserver.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ['class', 'data-theme', 'data-color-mode'],
        });
      }
    }

    window.addEventListener('resize', scheduleEnsureMount, { passive: true });
    window.addEventListener('resize', applyMiniTriggerPos, { passive: true });
    document.addEventListener('click', onDocClick, true);
    window.addEventListener('keydown', onKeyDown, true);

    state.pollTimer = setInterval(() => {
      if (document.hidden || state.disposed) return;
      syncMiniTrigger();
      if (!state.ubConfig.enabled) return;
      ensureMounted();
      refreshSnapshot(false);
    }, 4000);
  }

  function destroy() {
    state.disposed = true;
    if (state.hoverOpenTimer) clearTimeout(state.hoverOpenTimer);
    if (state.hoverCloseTimer) clearTimeout(state.hoverCloseTimer);
    if (state.fastPollTimer) clearInterval(state.fastPollTimer);
    if (state.pollTimer) clearInterval(state.pollTimer);
    if (state.mountTimer) clearTimeout(state.mountTimer);
    if (state.observer) {
      try { state.observer.disconnect(); } catch (_) {}
      state.observer = null;
    }
    if (state.rootAttrObserver) {
      try { state.rootAttrObserver.disconnect(); } catch (_) {}
      state.rootAttrObserver = null;
    }
    window.removeEventListener('resize', scheduleEnsureMount);
    window.removeEventListener('resize', applyMiniTriggerPos);
    document.removeEventListener('click', onDocClick, true);
    window.removeEventListener('keydown', onKeyDown, true);
    if (window.__AGY_USAGE_BAR_APPLY__ === applyExternalConfig) {
      delete window.__AGY_USAGE_BAR_APPLY__;
    }
    unmountHost();
    removeMiniTrigger();
    const fadeStyle = document.getElementById(SCROLLER_FADE_STYLE_ID);
    if (fadeStyle && fadeStyle.parentElement) {
      try { fadeStyle.parentElement.removeChild(fadeStyle); } catch (_) {}
    }
    state.host = null;
    state.shadow = null;
    state.refs = null;
  }

  window.__AGY_USAGE_BAR_VER__ = USAGE_BAR_VER;
  window.__AGY_USAGE_BAR_SESSION__ = initSession;
  window.__AGY_USAGE_BAR_APPLY__ = applyExternalConfig;
  window.__AGY_USAGE_BAR_INST__ = {
    destroy,
    onReconnect() {
      if (state.ubConfig.enabled) {
        ensureMounted();
        refreshSnapshot(false);
      }
    },
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();
