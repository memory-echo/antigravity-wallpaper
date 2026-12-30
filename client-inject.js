(() => {
  const boot = window.__AGY_WP_BOOTSTRAP__ || {};
  const SERVER_URL = boot.serverUrl || 'http://127.0.0.1:17823';
  const API_TOKEN = boot.apiToken || '';
  const APP_VERSION = boot.version || '1.4.1';
  const INJECT_VERSION = 33;

  function apiHeaders(extra = {}) {
    return API_TOKEN ? { 'X-Agy-Token': API_TOKEN, ...extra } : { ...extra };
  }

  function authAssetUrl(relPath) {
    if (!relPath) return '';
    if (/^data:/i.test(relPath)) return relPath;
    const base = `${SERVER_URL}${relPath}`;
    if (!API_TOKEN || relPath.startsWith('/web/')) return base;
    const sep = base.includes('?') ? '&' : '?';
    return `${base}${sep}t=${encodeURIComponent(API_TOKEN)}`;
  }

  if (window.__AGY_WP_LOADED__ && window.__AGY_WP_VERSION__ === INJECT_VERSION &&
      window.__AGY_WP_SESSION__ === boot.session && document.getElementById('agy-wp-host')) {
    if (boot.config && typeof window.__AGY_WP_APPLY__ === 'function') {
      window.__AGY_WP_APPLY__(boot.config);
    }
    return;
  }
  if (typeof window.__AGY_WP_TEARDOWN__ === 'function') {
    try { window.__AGY_WP_TEARDOWN__(); } catch {}
  }
  window.__AGY_WP_SESSION__ = boot.session;
  let disposed = false;
  let configRevision = 0;
  let libraryRequest = 0;
  window.__AGY_WP_LOADED__ = true;
  window.__AGY_WP_VERSION__ = INJECT_VERSION;

  const DEFAULT_USAGE_BAR = {
    enabled: true,
    hideFloatingButton: true,
    overlapMode: 'fade',
    idleOpacity: 0.45,
    showContext: true,
    showContextTokens: false,
    showCacheHit: false,
    showContextWarning: true,
    contextLimitK: 0,
    contextWarnAtK: 300,
    showGemini: true,
    showClaude: true,
    showFiveHour: true,
    showWeekly: true,
    showCountdown: true,
    showModelName: true,
  };

  const DEFAULT_UI = {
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
    workshopDir: '',
    checkUpdates: true,
    dismissedUpdateVersion: '',
    usageBar: { ...DEFAULT_USAGE_BAR },
  };

  const LOOK_PRESETS = {
    vivid: {
      veilOpacity: 0.18,
      sidebarOpacity: 0,
      inputOpacity: 0.46,
      contentOpacity: 0.80,
      blurPx: 12,
      bgBlurPx: 0,
      brightness: 1.04,
      saturation: 1.08,
      smartReadability: false,
    },
    balanced: {
      veilOpacity: 0.36,
      sidebarOpacity: 0,
      inputOpacity: 0.56,
      contentOpacity: 0.86,
      blurPx: 14,
      bgBlurPx: 0,
      brightness: 1.04,
      saturation: 1.05,
      smartReadability: false,
    },
    eyecare: {
      veilOpacity: 0.48,
      sidebarOpacity: 0.16,
      inputOpacity: 0.68,
      contentOpacity: 0.90,
      blurPx: 15,
      bgBlurPx: 1.5,
      brightness: 1.0,
      saturation: 0.94,
      smartReadability: false,
    },
  };

  let state = {
    config: {
      ...DEFAULT_UI,
      ...(boot.config || {}),
      usageBar: { ...DEFAULT_USAGE_BAR, ...((boot.config && boot.config.usageBar) || {}) },
    },
    wallpapers: [],
    libraryLoaded: false,
    libraryError: false,
    saveError: false,
    updateInfo: null,
    hiddenWallpapers: [],
    counts: { total: 0, video: 0, web: 0, custom: 0, scene: 0, hiddenAdult: 0, hiddenByUser: 0, hideAdult: true },
    scanInfo: null,
    splash: { enabled: false, muted: true, activeFile: '', files: [] },
    guard: { loaded: false, busy: false, enabled: false, running: false, error: '' },
    usageStatus: { loaded: false, loading: false, copied: false, snapshot: null },
    panelOpen: false,
    activeTab: 'all', // 'all' | 'video' | 'scene' | 'hidden' | 'usage' | 'splash'
    search: '',
    advancedSlidersOpen: false,
    pendingSceneId: '',
    sceneDuration: 14,
    sceneCleanHud: true,
    sceneRecordTimeSlots: true,
    sceneStatus: { active: false, id: '', title: '', stage: 'idle', progress: 0, message: '', error: '', resultId: '' },
    confirmCancelScene: false,
    dismissedBannerKey: '',
    effectiveTheme: 'light',
    readabilityKey: '',
    readabilityMetrics: null,
  };

  // ============================================================================
  // Dual-Theme (Light / Dark) Auto-Detector
  // ============================================================================
  function parseRgba(bg) {
    if (!bg || bg === 'transparent') return null;
    const m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)$/.exec(bg.trim());
    if (!m) return null;
    return {
      r: Number(m[1]),
      g: Number(m[2]),
      b: Number(m[3]),
      a: m[4] === undefined ? 1 : Number(m[4]),
    };
  }

  function colorLuminance(c) {
    if (!c) return 0;
    return 0.299 * c.r + 0.587 * c.g + 0.114 * c.b;
  }

  const DARK_THEME_CLASSES = new Set(['theme-dark', 'vscode-dark', 'dark-theme', 'dark']);
  const LIGHT_THEME_CLASSES = new Set(['theme-light', 'vscode-light', 'light-theme', 'light']);

  function detectHostTheme() {
    const mode = state.config.themeMode || 'auto';
    if (mode === 'light' || mode === 'dark') return mode;

    // 1. Check explicit theme class tokens / attributes on root containers
    //    (exact classList token check avoids false positives on Tailwind utilities like "dark:bg-zinc-950")
    const probeNodes = [
      document.documentElement,
      document.body,
      document.querySelector('#root'),
      document.querySelector('#root > div'),
      document.querySelector('.agy-shell'),
    ].filter(Boolean);

    for (const el of probeNodes) {
      const dataTheme = String(el.getAttribute('data-theme') || el.getAttribute('data-color-mode') || '').trim().toLowerCase();
      if (dataTheme === 'dark') return 'dark';
      if (dataTheme === 'light') return 'light';
      if (el.classList && el.classList.length > 0) {
        for (const token of el.classList) {
          const lower = token.toLowerCase();
          if (DARK_THEME_CLASSES.has(lower)) return 'dark';
          if (LIGHT_THEME_CLASSES.has(lower)) return 'light';
        }
      }
    }

    // 2. Inspect text color luminance (reliable even after backgrounds become transparent)
    const textHost = document.querySelector('#root') || document.body;
    if (textHost) {
      const fg = parseRgba(getComputedStyle(textHost).color);
      if (fg && fg.a > 0.4) {
        const lum = colorLuminance(fg);
        if (lum >= 155) return 'dark';
        if (lum <= 115) return 'light';
      }
    }

    // 3. Fallback to OS color-scheme preference
    try {
      if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
        return 'dark';
      }
    } catch {}
    return 'light';
  }

  function detectHostFontFamily() {
    try {
      const target = document.querySelector('#root') || document.body;
      if (target) {
        const ff = getComputedStyle(target).fontFamily;
        if (ff && ff.trim()) return ff.trim();
      }
    } catch {}
    return '"Google Sans Flex", "Google Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  }

  function syncHostThemeClass() {
    const nextTheme = detectHostTheme();
    state.effectiveTheme = nextTheme;
    const isDark = nextTheme === 'dark';
    const isWpActive = document.documentElement.classList.contains('agy-wp-active');
    document.documentElement.classList.toggle('agy-wp-theme-dark', isDark);
    document.documentElement.classList.toggle('agy-wp-theme-light', !isDark);
    const hostEl = document.getElementById('agy-wp-host');
    if (hostEl) {
      hostEl.style.setProperty('--agy-host-font', detectHostFontFamily());
    }
    if (refs && refs.panel) {
      refs.panel.classList.toggle('dark', isDark);
      refs.panel.classList.toggle('wp-glass', isWpActive);
    }
    if (refs && refs.triggerBtn) {
      refs.triggerBtn.classList.toggle('dark', isDark);
    }
    return isDark;
  }

  // ============================================================================
  // Global Adaptive Glass Theme Styles (Light + Dark)
  // ============================================================================
  const STYLE_ID = 'agy-wp-global-style';
  const SURFACE_STYLE_ID = 'agy-wp-surface-style';
  function ensureGlobalStyle() {
    if (document.getElementById(STYLE_ID) && document.getElementById(SURFACE_STYLE_ID)) return;
    let style = document.getElementById(STYLE_ID);
    if (!style) {
      style = document.createElement('style');
      style.id = STYLE_ID;
      (document.head || document.documentElement).appendChild(style);
    }
    style.textContent = `
      :root {
        --agy-veil-alpha: 0.36;
        --agy-sidebar-alpha: 0;
        --agy-input-alpha: 0.56;
        --agy-content-alpha: 0.86;
        --agy-blur: 14px;
        --agy-bg-blur: 0px;
        --agy-bg-scale: 1;
        --agy-reading-scrim: 0;
        --agy-brightness: 1.04;
        --agy-saturation: 1.05;
        --agy-surface-rgb: 255, 255, 255;
        --agy-bg-fallback: #f8fafc;
        --agy-glass-border: rgba(255, 255, 255, 0.72);
        --agy-soft-border: rgba(255, 255, 255, 0.48);
        --agy-dialog-border: rgba(15, 23, 42, 0.08);
        --agy-hover-bg: rgba(255, 255, 255, 0.40);
        --agy-bubble-alpha: 0.56;
        --agy-code-alpha: 0.42;
        --agy-pre-alpha: 0.78;
        --agy-muted-alpha: 0.40;
        --agy-shadow-color: rgba(15, 23, 42, 0.06);
      }

      html.agy-wp-theme-dark {
        --agy-surface-rgb: 14, 18, 28;
        --agy-bg-fallback: #0b0f19;
        --agy-glass-border: rgba(255, 255, 255, 0.14);
        --agy-soft-border: rgba(255, 255, 255, 0.10);
        --agy-dialog-border: rgba(255, 255, 255, 0.14);
        --agy-hover-bg: rgba(255, 255, 255, 0.11);
        --agy-bubble-alpha: 0.62;
        --agy-code-alpha: 0.52;
        --agy-pre-alpha: 0.78;
        --agy-muted-alpha: 0.46;
        --agy-shadow-color: rgba(0, 0, 0, 0.34);
      }

      #agy-wp-bg-layer {
        position: fixed;
        inset: 0;
        z-index: 0;
        pointer-events: none;
        overflow: hidden;
        background: var(--agy-bg-fallback);
        opacity: 0;
        transition: opacity 0.35s ease;
      }
      html.agy-wp-active #agy-wp-bg-layer {
        opacity: 1;
      }
      #agy-wp-bg-layer .agy-wp-media {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        object-fit: cover;
        border: 0;
        filter: brightness(var(--agy-brightness)) saturate(var(--agy-saturation)) blur(var(--agy-bg-blur));
        transform: scale(var(--agy-bg-scale)) translateZ(0);
        transition: filter 0.28s ease, transform 0.28s ease;
      }
      #agy-wp-veil {
        position: absolute;
        inset: 0;
        background:
          radial-gradient(ellipse 74% 88% at 54% 50%,
            rgba(var(--agy-surface-rgb), var(--agy-reading-scrim)) 0%,
            rgba(var(--agy-surface-rgb), calc(var(--agy-reading-scrim) * 0.55)) 58%,
            transparent 100%),
          rgba(var(--agy-surface-rgb), var(--agy-veil-alpha));
        transition: background 0.28s ease;
      }

    `;
    let surfaces = document.getElementById(SURFACE_STYLE_ID);
    if (!surfaces) {
      surfaces = document.createElement('style');
      surfaces.id = SURFACE_STYLE_ID;
      (document.head || document.documentElement).appendChild(surfaces);
    }
    surfaces.textContent = `
      html.agy-wp-active,
      html.agy-wp-active body,
      html.agy-wp-active #root {
        background: transparent !important;
        background-color: transparent !important;
      }
      html.agy-wp-active #root {
        position: relative;
        z-index: 1;
      }

      html.agy-wp-active,
      html.agy-wp-active body,
      html.agy-wp-active .theme-light,
      html.agy-wp-active .theme-dark,
      html.agy-wp-active .agy-shell,
      html.agy-wp-active .agy-inset-shell {
        --background: transparent !important;
        --color-background: transparent !important;
        --shell-canvas: transparent !important;
        --sidebar: transparent !important;
        --color-sidebar: transparent !important;
      }

      html.agy-wp-active .agy-shell,
      html.agy-wp-active .agy-inset-shell,
      html.agy-wp-active .agy-sheet,
      html.agy-wp-active .agy-sheet > div,
      html.agy-wp-active .agy-sheet .bg-background,
      html.agy-wp-active .agy-inset-shell .bg-background,
      html.agy-wp-active .agy-sheet .flex-1.min-h-0.flex.flex-col,
      html.agy-wp-active .agy-sheet .flex-grow.basis-0.overflow-hidden,
      html.agy-wp-active [class*="bg-[var(--shell-canvas)]"],
      html.agy-wp-active [data-agy-zone="shell"],
      html.agy-wp-active [data-agy-zone="topbar"],
      html.agy-wp-active [data-agy-zone="header"] {
        background: transparent !important;
        background-color: transparent !important;
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
        border: none !important;
        border-color: transparent !important;
        box-shadow: none !important;
      }

      html.agy-wp-active [data-agy-zone="topbar"] button:hover,
      html.agy-wp-active [data-agy-zone="topbar"] [role="menuitem"]:hover {
        background: var(--agy-hover-bg) !important;
        background-color: var(--agy-hover-bg) !important;
        border-radius: 6px !important;
      }

      html.agy-wp-active .agy-inset-shell > .bg-sidebar,
      html.agy-wp-active [data-agy-zone="sidebar"] {
        background: transparent !important;
        background-color: transparent !important;
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
        border-right: none !important;
        border-color: transparent !important;
        box-shadow: none !important;
      }
      html.agy-wp-active.agy-wp-sidebar-tinted .agy-inset-shell > .bg-sidebar,
      html.agy-wp-active.agy-wp-sidebar-tinted [data-agy-zone="sidebar"] {
        background: rgba(var(--agy-surface-rgb), var(--agy-sidebar-alpha)) !important;
        background-color: rgba(var(--agy-surface-rgb), var(--agy-sidebar-alpha)) !important;
        backdrop-filter: blur(var(--agy-blur)) saturate(1.25) !important;
        -webkit-backdrop-filter: blur(var(--agy-blur)) saturate(1.25) !important;
        border-right: 1px solid var(--agy-soft-border) !important;
      }

      html.agy-wp-active .bg-sidebar .bg-sidebar,
      html.agy-wp-active [data-agy-zone="sidebar-inner"],
      html.agy-wp-active .bg-sidebar a,
      html.agy-wp-active .bg-sidebar button,
      html.agy-wp-active .bg-sidebar .agy-button,
      html.agy-wp-active .bg-sidebar .agy-button-custom,
      html.agy-wp-active .bg-sidebar .agy-sidebar-row,
      html.agy-wp-active [data-agy-zone="sidebar-active"] {
        background: transparent !important;
        background-color: transparent !important;
        border-color: transparent !important;
        box-shadow: none !important;
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
      }
      html.agy-wp-active [data-agy-zone="sidebar-active"] {
        font-weight: 600 !important;
      }
      html.agy-wp-active .bg-sidebar a:hover,
      html.agy-wp-active .bg-sidebar button:hover,
      html.agy-wp-active .bg-sidebar .agy-sidebar-row:hover {
        background: var(--agy-hover-bg) !important;
        background-color: var(--agy-hover-bg) !important;
        backdrop-filter: blur(10px) !important;
        -webkit-backdrop-filter: blur(10px) !important;
        border-radius: 10px !important;
      }
      html.agy-wp-active .bg-sidebar .agy-sidebar-row:hover a,
      html.agy-wp-active .bg-sidebar .agy-sidebar-row:hover a:hover {
        background: transparent !important;
        background-color: transparent !important;
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
      }

      html.agy-wp-active [data-agy-zone="fade-mask"],
      html.agy-wp-active div.pointer-events-none.absolute.bottom-0 {
        background: transparent !important;
        background-color: transparent !important;
        background-image: none !important;
      }

      html.agy-wp-active .surface-composer,
      html.agy-wp-active .surface-composer[data-agy-zone="composer"] {
        background: transparent !important;
        background-color: transparent !important;
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
        box-shadow: none !important;
        border: none !important;
      }
      html.agy-wp-active .surface-composer-card,
      html.agy-wp-active [data-agy-zone="composer"]:not(.surface-composer) {
        background: rgba(var(--agy-surface-rgb), var(--agy-input-alpha)) !important;
        background-color: rgba(var(--agy-surface-rgb), var(--agy-input-alpha)) !important;
        backdrop-filter: blur(var(--agy-blur)) saturate(1.3) !important;
        -webkit-backdrop-filter: blur(var(--agy-blur)) saturate(1.3) !important;
        border: 1px solid var(--agy-glass-border) !important;
        border-radius: 18px !important;
        box-shadow: 0 8px 30px var(--agy-shadow-color) !important;
      }

      /* Avoid stripping native background from primary submit/send buttons inside composer */
      html.agy-wp-active .agy-inset-shell .agy-aux-tab,
      html.agy-wp-active .agy-inset-shell [data-agy-zone="topbar"] button.agy-button-custom,
      html.agy-wp-active .agy-inset-shell [data-agy-zone="topbar"] .agy-button-icon-lg,
      html.agy-wp-active .agy-inset-shell > header button.agy-button-custom {
        background: transparent !important;
        background-color: transparent !important;
        border-color: transparent !important;
        box-shadow: none !important;
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
      }
      html.agy-wp-active .agy-inset-shell .agy-aux-tab:hover,
      html.agy-wp-active .agy-inset-shell [data-agy-zone="topbar"] button.agy-button-custom:hover,
      html.agy-wp-active .agy-inset-shell [data-agy-zone="topbar"] .agy-button-icon-lg:hover {
        background: var(--agy-hover-bg) !important;
        background-color: var(--agy-hover-bg) !important;
        backdrop-filter: blur(12px) !important;
        -webkit-backdrop-filter: blur(12px) !important;
      }

      html.agy-wp-active .agy-user-bubble {
        background: rgba(var(--agy-surface-rgb), var(--agy-bubble-alpha)) !important;
        background-color: rgba(var(--agy-surface-rgb), var(--agy-bubble-alpha)) !important;
        backdrop-filter: blur(14px) saturate(1.2) !important;
        -webkit-backdrop-filter: blur(14px) saturate(1.2) !important;
        border: 1px solid var(--agy-glass-border) !important;
        box-shadow: 0 4px 20px var(--agy-shadow-color) !important;
      }

      html.agy-wp-active [role="dialog"],
      html.agy-wp-active [role="menu"],
      html.agy-wp-active [role="listbox"],
      html.agy-wp-active [data-radix-popper-content-wrapper] > *,
      html.agy-wp-active .animate-overview-panel {
        --background: rgba(var(--agy-surface-rgb), var(--agy-content-alpha));
        background: rgba(var(--agy-surface-rgb), var(--agy-content-alpha)) !important;
        background-color: rgba(var(--agy-surface-rgb), var(--agy-content-alpha)) !important;
        backdrop-filter: blur(22px) saturate(1.3) !important;
        -webkit-backdrop-filter: blur(22px) saturate(1.3) !important;
        border: 1px solid var(--agy-dialog-border) !important;
      }

      html.agy-wp-active [data-agy-zone="aux-pane"] {
        background: transparent !important;
        background-color: transparent !important;
      }

      html.agy-wp-active [data-agy-zone="composer-inner"] {
        background: transparent !important;
        background-color: transparent !important;
      }

      html.agy-wp-active code:not(pre code) {
        background: rgba(var(--agy-surface-rgb), var(--agy-code-alpha)) !important;
        border: 1px solid var(--agy-soft-border) !important;
        border-radius: 6px !important;
      }

      html.agy-wp-active pre {
        background: rgba(var(--agy-surface-rgb), min(var(--agy-content-alpha), var(--agy-pre-alpha))) !important;
        backdrop-filter: blur(12px) !important;
        -webkit-backdrop-filter: blur(12px) !important;
        border: 1px solid var(--agy-glass-border) !important;
        border-radius: 12px !important;
      }

      html.agy-wp-active .agy-inset-shell .bg-muted {
        background: rgba(var(--agy-surface-rgb), var(--agy-muted-alpha)) !important;
        backdrop-filter: blur(10px) !important;
        -webkit-backdrop-filter: blur(10px) !important;
        border-color: var(--agy-soft-border) !important;
      }
    `;
  }

  // ============================================================================
  // Background Media Layer
  // ============================================================================
  let bgLayer = null;
  let currentMediaKey = '';

  function ensureBgLayer() {
    if (bgLayer && document.body && bgLayer.parentNode === document.body) return bgLayer;
    if (!document.body) return null;
    bgLayer = document.getElementById('agy-wp-bg-layer');
    if (!bgLayer) {
      bgLayer = document.createElement('div');
      bgLayer.id = 'agy-wp-bg-layer';
      bgLayer.innerHTML = '<div id="agy-wp-media-slot"></div><div id="agy-wp-veil"></div>';
      document.body.insertBefore(bgLayer, document.body.firstChild);
    }
    return bgLayer;
  }

  function allowedByContentFilter(item) {
    return !state.config.hideAdult || (!item.isAdult && item.rating !== 'unverified');
  }

  function resolveSelectedWallpaper() {
    const id = state.config.selectedId;
    if (!id) return null;
    return state.wallpapers.find((w) => w.id === id && w.kind !== 'scene' && allowedByContentFilter(w)) || null;
  }

  function resolveActiveTimeSlot(item) {
    if (!item || item.kind !== 'timevar' || !Array.isArray(item.slots) || item.slots.length === 0) return null;
    const ov = state.config.timeSlotOverride || 'auto';
    if (ov !== 'auto') {
      const manual = item.slots.find((s) => s.key === ov);
      if (manual) return manual;
    }
    const hour = new Date().getHours();
    const sorted = [...item.slots].sort((a, b) => Number(a.startHour) - Number(b.startHour));
    let picked = sorted[sorted.length - 1];
    for (const s of sorted) {
      if (hour >= Number(s.startHour)) {
        picked = s;
      }
    }
    return picked;
  }

  // ============================================================================
  // Smart Wallpaper Readability Analyzer (Local Offscreen Canvas, Zero Deps)
  // ============================================================================
  const readabilityCache = new Map();
  let readabilityToken = 0;

  function clamp01(v) {
    return v < 0 ? 0 : (v > 1 ? 1 : v);
  }

  function analyzePixelSource(source) {
    if (!source) return null;
    try {
      const w = 64;
      const h = 36;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;
      ctx.drawImage(source, 0, 0, w, h);
      const data = ctx.getImageData(0, 0, w, h).data;
      const lum = new Float32Array(w * h);
      const sat = new Float32Array(w * h);
      for (let i = 0, p = 0; i < data.length; i += 4, p++) {
        const r = data[i] / 255;
        const g = data[i + 1] / 255;
        const b = data[i + 2] / 255;
        lum[p] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        const maxC = r > g ? (r > b ? r : b) : (g > b ? g : b);
        const minC = r < g ? (r < b ? r : b) : (g < b ? g : b);
        sat[p] = maxC > 0 ? (maxC - minC) / maxC : 0;
      }

      // Focus on the central reading area where chat text & code sit
      const x0 = 10;
      const x1 = 56;
      const y0 = 3;
      const y1 = 33;
      let count = 0;
      let sumL = 0;
      let sumL2 = 0;
      let sumSat = 0;
      let sumEdge = 0;
      let busyPx = 0;

      for (let y = y0; y < y1; y++) {
        const row = y * w;
        for (let x = x0; x < x1; x++) {
          const idx = row + x;
          const l = lum[idx];
          sumL += l;
          sumL2 += l * l;
          sumSat += sat[idx];

          const gx = Math.abs(lum[idx + 1] - lum[idx - 1]);
          const gy = Math.abs(lum[idx + w] - lum[idx - w]);
          const lEdge = (gx + gy) * 0.5;

          const iL = (idx - 1) * 4;
          const iR = (idx + 1) * 4;
          const iT = (idx - w) * 4;
          const iB = (idx + w) * 4;
          const cEdge = (
            Math.abs(data[iR] - data[iL]) +
            Math.abs(data[iR + 1] - data[iL + 1]) +
            Math.abs(data[iR + 2] - data[iL + 2]) +
            Math.abs(data[iB] - data[iT]) +
            Math.abs(data[iB + 1] - data[iT + 1]) +
            Math.abs(data[iB + 2] - data[iT + 2])
          ) / (255 * 6);

          const edge = lEdge > cEdge ? lEdge : cEdge;
          sumEdge += edge;
          if (edge > 0.11) busyPx++;
          count++;
        }
      }
      if (count === 0) return null;
      const meanL = sumL / count;
      const varianceL = Math.max(0, sumL2 / count - meanL * meanL);
      const stdL = Math.sqrt(varianceL);
      const meanSat = sumSat / count;
      const meanEdge = sumEdge / count;
      const busyFrac = busyPx / count;

      const edgeScore = clamp01(meanEdge / 0.13);
      const busyFracScore = clamp01(busyFrac / 0.42);
      const contrastScore = clamp01(stdL / 0.28);
      const satScore = clamp01((meanSat - 0.25) / 0.45);
      const busyScore = clamp01(
        0.40 * edgeScore + 0.25 * busyFracScore + 0.20 * contrastScore + 0.15 * satScore
      );
      return { meanL, stdL, meanSat, meanEdge, busyFrac, busyScore };
    } catch {
      return null;
    }
  }

  function computeEffectiveLook(cfg, metrics = state.readabilityMetrics, effectiveTheme = state.effectiveTheme) {
    const baseVeil = Number(cfg.veilOpacity ?? DEFAULT_UI.veilOpacity);
    const baseSidebar = Number(cfg.sidebarOpacity ?? DEFAULT_UI.sidebarOpacity);
    const baseBgBlur = Number(cfg.bgBlurPx ?? DEFAULT_UI.bgBlurPx);
    const baseBrightness = Number(cfg.brightness ?? DEFAULT_UI.brightness);
    const baseSaturation = Number(cfg.saturation ?? DEFAULT_UI.saturation);

    let baseScrim = 0;
    if (baseBgBlur >= 1.5 || baseVeil >= 0.46) {
      const ratio = Math.max(baseBgBlur / 3, (baseVeil - 0.44) / 0.14);
      baseScrim = Number((clamp01(ratio) * 0.10).toFixed(2));
    }

    const smartOn = cfg.smartReadability !== false;
    if (!smartOn || !metrics) {
      return {
        veilOpacity: baseVeil,
        sidebarOpacity: baseSidebar,
        bgBlurPx: baseBgBlur,
        brightness: baseBrightness,
        saturation: baseSaturation,
        readingScrim: baseScrim,
        smartApplied: false,
        level: metrics ? (metrics.busyScore >= 0.62 ? 'busy' : (metrics.busyScore >= 0.42 ? 'moderate' : 'calm')) : 'unknown',
        busyScore: metrics ? metrics.busyScore : null,
        deltaVeil: 0,
        deltaBgBlur: 0,
        deltaSat: 0,
      };
    }

    const busy = metrics.busyScore;
    const themeClash = effectiveTheme === 'dark'
      ? clamp01((metrics.meanL - 0.38) / 0.52)
      : clamp01((0.62 - metrics.meanL) / 0.52);
    const busyFactor = clamp01((busy - 0.42) / 0.48);
    const clashFactor = clamp01((themeClash - 0.48) / 0.48);
    const intensity = clamp01(Math.max(busyFactor, clashFactor * 0.68, busyFactor * 0.72 + clashFactor * 0.38));

    if (intensity <= 0.05) {
      return {
        veilOpacity: baseVeil,
        sidebarOpacity: baseSidebar,
        bgBlurPx: baseBgBlur,
        brightness: baseBrightness,
        saturation: baseSaturation,
        readingScrim: baseScrim,
        smartApplied: false,
        level: 'calm',
        busyScore: busy,
        deltaVeil: 0,
        deltaBgBlur: 0,
        deltaSat: 0,
      };
    }

    // Keep wallpaper sharp: never auto-blur the background; use only subtle veil, reading cushion, and slight desaturation.
    const rawDeltaVeil = Number((intensity * 0.11).toFixed(2));
    const rawDeltaSat = Number((-busyFactor * 0.08).toFixed(2));
    const rawDeltaScrim = Number((intensity * 0.12).toFixed(2));
    const rawDeltaSidebar = baseSidebar < 0.08 ? Number((intensity * 0.10).toFixed(2)) : 0;

    const veilOpacity = Math.min(0.54, Math.max(baseVeil, Number((baseVeil + rawDeltaVeil).toFixed(2))));
    const bgBlurPx = baseBgBlur;
    const saturation = Math.max(0.86, Math.min(baseSaturation, Number((baseSaturation + rawDeltaSat).toFixed(2))));
    const sidebarOpacity = Math.min(0.18, Math.max(baseSidebar, Number((baseSidebar + rawDeltaSidebar).toFixed(2))));
    const readingScrim = Math.min(0.14, Math.max(baseScrim, rawDeltaScrim));

    const deltaVeil = Number((veilOpacity - baseVeil).toFixed(2));
    const deltaBgBlur = 0;
    const deltaSat = Number((saturation - baseSaturation).toFixed(2));
    const smartApplied = deltaVeil > 0.005 || deltaSat < -0.005 || readingScrim > baseScrim + 0.01;

    return {
      veilOpacity,
      sidebarOpacity,
      bgBlurPx,
      brightness: baseBrightness,
      saturation,
      readingScrim,
      smartApplied,
      level: intensity >= 0.62 ? 'busy' : 'moderate',
      busyScore: busy,
      deltaVeil,
      deltaBgBlur,
      deltaSat,
    };
  }

  function detectActivePreset(cfg) {
    if (cfg.smartReadability !== false) return '';
    const close = (a, b, eps = 0.02) => Math.abs(Number(a) - Number(b)) <= eps;
    for (const [name, p] of Object.entries(LOOK_PRESETS)) {
      if (
        close(cfg.veilOpacity ?? DEFAULT_UI.veilOpacity, p.veilOpacity, 0.02) &&
        close(cfg.bgBlurPx ?? DEFAULT_UI.bgBlurPx, p.bgBlurPx, 0.3) &&
        close(cfg.saturation ?? DEFAULT_UI.saturation, p.saturation, 0.03) &&
        close(cfg.sidebarOpacity ?? DEFAULT_UI.sidebarOpacity, p.sidebarOpacity, 0.03)
      ) {
        return name;
      }
    }
    return '';
  }

  function scheduleReadabilityAnalysis(item, activeTimeSlot, mediaEl) {
    if (!item || !state.config.enabled || !state.config.selectedId) {
      if (state.readabilityKey || state.readabilityMetrics) {
        state.readabilityKey = '';
        state.readabilityMetrics = null;
        applyCssVars(state.config);
        syncUiControls();
      }
      return;
    }

    const sampleRel = (activeTimeSlot && activeTimeSlot.thumbUrl) || item.thumbUrl || (item.kind === 'image' ? item.mediaUrl : '');
    const analysisKey = `${item.id}|${sampleRel || (activeTimeSlot ? activeTimeSlot.key : '')}`;
    if (analysisKey === state.readabilityKey && state.readabilityMetrics) {
      return;
    }
    state.readabilityKey = analysisKey;

    if (readabilityCache.has(analysisKey)) {
      state.readabilityMetrics = readabilityCache.get(analysisKey);
      applyCssVars(state.config);
      syncUiControls();
      return;
    }

    const token = ++readabilityToken;
    const commit = (metrics) => {
      if (disposed || token !== readabilityToken || state.readabilityKey !== analysisKey) return;
      if (metrics) {
        readabilityCache.set(analysisKey, metrics);
        state.readabilityMetrics = metrics;
      } else {
        state.readabilityMetrics = null;
      }
      applyCssVars(state.config);
      syncUiControls();
    };

    if (sampleRel) {
      const sampleUrl = authAssetUrl(sampleRel);
      const probe = new Image();
      if (/^https?:\/\//i.test(sampleUrl)) {
        probe.crossOrigin = 'anonymous';
      }
      probe.decoding = 'async';
      probe.onload = () => commit(analyzePixelSource(probe));
      probe.onerror = () => commit(null);
      probe.src = sampleUrl;
      return;
    }

    if (mediaEl && mediaEl.tagName === 'VIDEO') {
      const sampleVideo = () => {
        if (mediaEl.videoWidth > 0 && mediaEl.videoHeight > 0) {
          commit(analyzePixelSource(mediaEl));
        }
      };
      if (mediaEl.readyState >= 2) sampleVideo();
      else mediaEl.addEventListener('loadeddata', sampleVideo, { once: true });
      return;
    }

    state.readabilityMetrics = null;
  }

  function updateBackgroundMedia() {
    const layer = ensureBgLayer();
    if (!layer) return;
    const slot = layer.querySelector('#agy-wp-media-slot');
    if (!slot) return;

    syncHostThemeClass();

    const item = resolveSelectedWallpaper();
    const isActive = Boolean(state.config.enabled && state.config.selectedId && item);

    document.documentElement.classList.toggle('agy-wp-active', isActive);
    if (refs && refs.panel) {
      refs.panel.classList.toggle('wp-glass', isActive);
    }
    if (!isActive) {
      if (currentMediaKey) {
        slot.innerHTML = '';
        currentMediaKey = '';
      }
      scheduleReadabilityAnalysis(null, null, null);
      clearZones();
      return;
    }

    const activeTimeSlot = item.kind === 'timevar' ? resolveActiveTimeSlot(item) : null;
    const effectiveMediaUrl = activeTimeSlot ? activeTimeSlot.mediaUrl : item.mediaUrl;
    const effectiveKind = item.ext === '.gif' ? 'image' : (item.kind === 'timevar' ? 'video' : item.kind);
    const nextKey = `${item.id}|${effectiveKind}|${effectiveMediaUrl}`;
    const prevItemId = currentMediaKey ? currentMediaKey.split('|')[0] : '';
    const isSameTimevarCrossfade = Boolean(item.kind === 'timevar' && prevItemId === item.id && currentMediaKey !== nextKey);
    let activeMediaEl = slot.querySelector('.agy-wp-media');

    if (currentMediaKey !== nextKey) {
      currentMediaKey = nextKey;
      const fullUrl = authAssetUrl(effectiveMediaUrl);
      if (effectiveKind === 'video') {
        const video = document.createElement('video');
        video.className = 'agy-wp-media';
        if (/^https?:\/\//i.test(fullUrl)) video.crossOrigin = 'anonymous';
        video.autoplay = true;
        video.loop = true;
        video.muted = true;
        video.playsInline = true;
        video.src = fullUrl;
        activeMediaEl = video;

        if (isSameTimevarCrossfade && slot.children.length > 0) {
          const oldNodes = [...slot.children];
          video.style.opacity = '0';
          video.style.transition = 'opacity 1.1s ease';
          slot.appendChild(video);
          const reveal = () => {
            requestAnimationFrame(() => {
              video.style.opacity = '1';
            });
            setTimeout(() => {
              for (const n of oldNodes) {
                if (n.parentNode === slot) {
                  try { if (n.tagName === 'VIDEO') { n.pause(); n.removeAttribute('src'); n.load(); } } catch {}
                  n.remove();
                }
              }
            }, 1200);
          };
          video.addEventListener('loadeddata', () => {
            if (state.config.paused) {
              try { video.pause(); } catch {}
            } else {
              video.play().catch(() => {});
            }
            reveal();
          }, { once: true });
        } else {
          slot.innerHTML = '';
          if (state.config.paused) {
            video.addEventListener('loadeddata', () => {
              try { video.pause(); } catch {}
            }, { once: true });
          } else {
            video.play().catch(() => {});
          }
          slot.appendChild(video);
        }
      } else if (effectiveKind === 'image') {
        slot.innerHTML = '';
        const img = document.createElement('img');
        img.className = 'agy-wp-media';
        if (/^https?:\/\//i.test(fullUrl)) img.crossOrigin = 'anonymous';
        img.src = fullUrl;
        img.alt = '';
        slot.appendChild(img);
        activeMediaEl = img;
      } else if (effectiveKind === 'web') {
        slot.innerHTML = '';
        const iframe = document.createElement('iframe');
        iframe.className = 'agy-wp-media';
        iframe.src = fullUrl;
        iframe.sandbox = 'allow-scripts allow-same-origin';
        slot.appendChild(iframe);
        activeMediaEl = iframe;
      }
    } else {
      const vids = slot.querySelectorAll('video');
      for (const vid of vids) {
        if (state.config.paused && !vid.paused) vid.pause();
        if (!state.config.paused && vid.paused) vid.play().catch(() => {});
      }
    }
    scheduleReadabilityAnalysis(item, activeTimeSlot, activeMediaEl);
    scheduleZoneTagging(100);
  }

  function isHostFadeGradient(bgImage, isDark) {
    if (!bgImage || !bgImage.includes('linear-gradient')) return false;
    const matches = [...bgImage.matchAll(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)/g)];
    if (matches.length === 0) return false;
    let hasHostStop = false;
    for (const m of matches) {
      const r = Number(m[1]);
      const g = Number(m[2]);
      const b = Number(m[3]);
      const a = m[4] === undefined ? 1 : Number(m[4]);
      if (a <= 0.05) continue;
      const spread = Math.max(r, g, b) - Math.min(r, g, b);
      // Never hide colorful accent gradients (e.g. progress waves, badges)
      if (spread >= 40) return false;
      if (isDark) {
        if (r <= 56 && g <= 60 && b <= 72 && spread <= 18) hasHostStop = true;
      } else {
        if (r >= 225 && g >= 225 && b >= 225 && spread <= 18) hasHostStop = true;
      }
    }
    return hasHostStop;
  }

  // ============================================================================
  // Smart Adaptive-Glass DOM Zone Tagger (Light + Dark, Streaming-Safe)
  // ============================================================================
  let zoneTimer = null;

  function isSolidHostSurface(c, isDark) {
    if (!c || c.a < 0.72) return false;
    if (isDark) {
      return c.r <= 52 && c.g <= 56 && c.b <= 68;
    }
    return c.r >= 218 && c.g >= 218 && c.b >= 218;
  }

  function clearZones() {
    const tagged = document.querySelectorAll('[data-agy-zone]');
    for (const el of tagged) {
      el.removeAttribute('data-agy-zone');
    }
  }

  function tagZones() {
    if (!document.documentElement.classList.contains('agy-wp-active')) {
      clearZones();
      return;
    }

    const sheet = document.getElementById(SURFACE_STYLE_ID)?.sheet;
    if (!sheet) return;
    // Read the host's own surface colors; restore our overrides in the same paint.
    sheet.disabled = true;
    try {
      classifyZones();
    } finally {
      sheet.disabled = false;
    }
  }

  function classifyZones() {
    const isDark = syncHostThemeClass();
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 800;
    const root = document.querySelector('#root') || document.body;
    if (!root) return;

    const nextZones = new Map();
    const sidebars = new Set();
    const setZone = (el, zone) => {
      if (el && !nextZones.has(el)) nextZones.set(el, zone);
    };

    const isSkippedSubtree = (el) => {
      if (!el || el.nodeType !== 1) return true;
      if (el.id === 'agy-wp-bg-layer' || el.id === 'agy-wp-host') return true;
      const role = el.getAttribute('role');
      if (role === 'dialog' || role === 'menu' || role === 'listbox' || role === 'tooltip') return true;
      return false;
    };

    // 1. Tag composer (input container)
    const inputs = root.querySelectorAll('textarea, [contenteditable="true"]');
    for (const input of inputs) {
      const ir = input.getBoundingClientRect();
      if (ir.width < 120 || ir.height < 16) continue;
      if (ir.top < vh * 0.35) continue;

      let candidate = input.parentElement;
      let best = null;
      for (let hop = 0; hop < 6 && candidate && candidate !== root && candidate !== document.body; hop++) {
        const r = candidate.getBoundingClientRect();
        if (r.width >= 240 && r.height >= 44 && r.height <= 340 && r.width <= vw * 0.92) {
          const st = getComputedStyle(candidate);
          const bg = parseRgba(st.backgroundColor);
          const hasBorder = parseFloat(st.borderTopWidth) > 0 || parseFloat(st.borderRadius) >= 8;
          if ((bg && bg.a > 0.3) || hasBorder) {
            best = candidate;
          }
        }
        candidate = candidate.parentElement;
      }
      if (best) {
        setZone(best, 'composer');
        const innerEls = best.querySelectorAll('div, form');
        for (const inner of innerEls) {
          if (inner.closest('button')) continue;
          const bg = parseRgba(getComputedStyle(inner).backgroundColor);
          if (isSolidHostSurface(bg, isDark)) {
            setZone(inner, 'composer-inner');
          }
        }
      }
    }

    // 2. Scan structural containers incrementally (skip small leaf elements before getComputedStyle)
    const allEls = root.querySelectorAll('aside, header, main, section, div');
    for (const el of allEls) {
      if (isSkippedSubtree(el)) continue;
      if (nextZones.has(el)) continue;

      const isSidebarRow = el.classList.contains('agy-sidebar-row');
      const isPotentialMask = el.classList.contains('pointer-events-none');
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;

      if (!isSidebarRow && !isPotentialMask && r.width < 180 && r.height < 24) continue;

      const st = getComputedStyle(el);
      if (st.position === 'fixed' && Number(st.zIndex) >= 40) continue;

      // Neutral host gradient fade masks above composer (protects colorful UI gradients)
      if (
        st.pointerEvents === 'none' &&
        isHostFadeGradient(st.backgroundImage, isDark)
      ) {
        setZone(el, 'fade-mask');
        continue;
      }

      // Active sidebar conversation row with solid highlight
      if (isSidebarRow) {
        const bg = parseRgba(st.backgroundColor);
        if (bg && bg.a > 0.2) {
          setZone(el, 'sidebar-active');
        }
        continue;
      }

      // Top 30px title/menu bar
      if (r.top <= 4 && r.height >= 24 && r.height <= 38 && r.width >= vw * 0.7) {
        setZone(el, 'topbar');
        continue;
      }

      // Left-docked true sidebar
      const isTrueSidebar =
        (el.classList.contains('bg-sidebar') || el.tagName === 'ASIDE') &&
        r.left <= 16 &&
        r.width >= 180 &&
        r.width <= Math.min(480, vw * 0.45) &&
        r.height >= vh * 0.55;

      if (isTrueSidebar && ![...sidebars].some(parent => parent.contains(el))) {
        sidebars.add(el);
        setZone(el, 'sidebar');
        const innerEls = el.querySelectorAll('div, ul');
        for (const inner of innerEls) {
          const ir = inner.getBoundingClientRect();
          if (ir.width > 120 && ir.height > 120) {
            const ibg = parseRgba(getComputedStyle(inner).backgroundColor);
            if (isSolidHostSurface(ibg, isDark)) {
              setZone(inner, 'sidebar-inner');
            }
          }
        }
        continue;
      }

      // Right-side auxiliary pane
      if (
        el.classList.contains('flex-grow') &&
        el.classList.contains('basis-0') &&
        el.classList.contains('overflow-hidden') &&
        r.height >= vh * 0.45
      ) {
        const bg = parseRgba(st.backgroundColor);
        if (isSolidHostSurface(bg, isDark)) {
          setZone(el, 'aux-pane');
          continue;
        }
      }

      // Large opaque shell blocking the wallpaper
      if (r.width >= Math.min(220, vw * 0.18) && r.height >= vh * 0.40) {
        const bg = parseRgba(st.backgroundColor);
        if (isSolidHostSurface(bg, isDark)) {
          setZone(el, 'shell');
        }
      }
    }

    // Apply incremental diff to DOM so elements never flicker
    const existingTagged = document.querySelectorAll('[data-agy-zone]');
    for (const el of existingTagged) {
      if (!nextZones.has(el)) {
        el.removeAttribute('data-agy-zone');
      }
    }
    for (const [el, zone] of nextZones.entries()) {
      if (el.getAttribute('data-agy-zone') !== zone) {
        el.setAttribute('data-agy-zone', zone);
      }
    }
  }

  function scheduleZoneTagging(delay = 280) {
    if (zoneTimer) clearTimeout(zoneTimer);
    zoneTimer = setTimeout(tagZones, typeof delay === 'number' ? delay : 280);
  }

  const onWindowLayoutEvent = () => scheduleZoneTagging(120);
  let onWindowResizePanel = null;
  let onDocumentKeydown = null;
  let onDocumentPointerDown = null;
  let themeAttrObserver = null;
  let colorSchemeMedia = null;
  let onColorSchemeChange = null;

  function onHostThemeMaybeChanged() {
    if ((state.config.themeMode || 'auto') !== 'auto') return;
    const detected = detectHostTheme();
    if (detected !== state.effectiveTheme) {
      syncHostThemeClass();
      syncUiControls();
      renderGrid();
      scheduleZoneTagging(60);
    }
  }

  let observerStarted = false;
  let activeObserver = null;
  function startObserver() {
    if (observerStarted || !document.body) return;
    observerStarted = true;
    activeObserver = new MutationObserver((mutations) => {
      for (const m of mutations) {
        const t = m.target;
        if (!t || t.id === 'agy-wp-host' || t.id === 'agy-wp-bg-layer') continue;
        if (m.attributeName === 'data-agy-zone') continue;
        // Skip streaming text/code mutations inside markdown content to avoid layout thrashing
        if (t.nodeType === 1 && t.closest && (t.closest('pre, code, p, span, li') || t.closest('#agy-wp-host, #agy-wp-bg-layer'))) {
          continue;
        }
        scheduleZoneTagging(280);
        break;
      }
    });
    activeObserver.observe(document.body, {
      childList: true, subtree: true, attributes: true,
      attributeFilter: ['class', 'style', 'hidden', 'aria-selected', 'aria-expanded'],
    });

    // Watch root theme attributes so Light/Dark switches apply immediately in 'auto' mode
    themeAttrObserver = new MutationObserver(() => {
      onHostThemeMaybeChanged();
    });
    const themeTargets = [
      document.documentElement,
      document.body,
      document.querySelector('#root'),
      document.querySelector('#root > div'),
      document.querySelector('.agy-shell'),
    ].filter(Boolean);
    for (const el of themeTargets) {
      try {
        themeAttrObserver.observe(el, {
          attributes: true,
          attributeFilter: ['class', 'data-theme', 'data-color-mode', 'style'],
        });
      } catch {}
    }

    try {
      if (window.matchMedia) {
        colorSchemeMedia = window.matchMedia('(prefers-color-scheme: dark)');
        onColorSchemeChange = () => onHostThemeMaybeChanged();
        if (typeof colorSchemeMedia.addEventListener === 'function') {
          colorSchemeMedia.addEventListener('change', onColorSchemeChange);
        }
      }
    } catch {}

    window.addEventListener('resize', onWindowLayoutEvent, { passive: true });
  }

  let scenePollTimer = null;
  let timevarClockTimer = null;
  let usageTabPollTimer = null;

  function onTimevarClockTick() {
    const item = resolveSelectedWallpaper();
    if (item && item.kind === 'timevar') {
      updateBackgroundMedia();
      renderTimevarBar();
    }
  }

  window.__AGY_WP_TEARDOWN__ = () => {
    disposed = true;
    clearTimeout(saveDebounce);
    document.getElementById(SURFACE_STYLE_ID)?.remove();
    if (zoneTimer) clearTimeout(zoneTimer);
    if (scenePollTimer) clearInterval(scenePollTimer);
    if (timevarClockTimer) clearInterval(timevarClockTimer);
    if (usageTabPollTimer) clearInterval(usageTabPollTimer);
    delete window.__AGY_WP_OPEN_TAB__;
    delete window.__AGY_WP_TOGGLE_PANEL__;
    delete window.__AGY_WP_SYNC_TRIGGER__;
    delete window.__AGY_WP_HAS_UPDATE__;
    document.removeEventListener('visibilitychange', onTimevarClockTick);
    if (activeObserver) {
      try { activeObserver.disconnect(); } catch {}
      activeObserver = null;
    }
    if (themeAttrObserver) {
      try { themeAttrObserver.disconnect(); } catch {}
      themeAttrObserver = null;
    }
    if (colorSchemeMedia && onColorSchemeChange && typeof colorSchemeMedia.removeEventListener === 'function') {
      try { colorSchemeMedia.removeEventListener('change', onColorSchemeChange); } catch {}
    }
    colorSchemeMedia = null;
    onColorSchemeChange = null;
    window.removeEventListener('resize', onWindowLayoutEvent);
    if (onWindowResizePanel) window.removeEventListener('resize', onWindowResizePanel);
    if (onDocumentKeydown) document.removeEventListener('keydown', onDocumentKeydown);
    if (onDocumentPointerDown) document.removeEventListener('pointerdown', onDocumentPointerDown, true);
    clearZones();
    document.documentElement.classList.remove('agy-wp-active', 'agy-wp-sidebar-tinted', 'agy-wp-theme-dark', 'agy-wp-theme-light');
    const oldBg = document.getElementById('agy-wp-bg-layer');
    if (oldBg) oldBg.remove();
    const oldStyle = document.getElementById(STYLE_ID);
    if (oldStyle) oldStyle.remove();
    const oldHost = document.getElementById('agy-wp-host');
    if (oldHost) oldHost.remove();
    window.__AGY_WP_LOADED__ = false;
    delete window.__AGY_WP_APPLY__;
  };

  // ============================================================================
  // Config Application & Server Sync
  // ============================================================================
  function applyCssVars(cfg) {
    const eff = computeEffectiveLook(cfg);
    const rootStyle = document.documentElement.style;
    const bgScale = eff.bgBlurPx > 0 ? Number((1 + eff.bgBlurPx * 0.008).toFixed(4)) : 1;
    rootStyle.setProperty('--agy-veil-alpha', String(eff.veilOpacity));
    rootStyle.setProperty('--agy-sidebar-alpha', String(eff.sidebarOpacity));
    rootStyle.setProperty('--agy-input-alpha', String(cfg.inputOpacity ?? 0.56));
    rootStyle.setProperty('--agy-content-alpha', String(cfg.contentOpacity ?? 0.86));
    rootStyle.setProperty('--agy-blur', `${cfg.blurPx ?? 14}px`);
    rootStyle.setProperty('--agy-bg-blur', `${eff.bgBlurPx}px`);
    rootStyle.setProperty('--agy-bg-scale', String(bgScale));
    rootStyle.setProperty('--agy-reading-scrim', String(eff.readingScrim));
    rootStyle.setProperty('--agy-brightness', String(eff.brightness));
    rootStyle.setProperty('--agy-saturation', String(eff.saturation));
    document.documentElement.classList.toggle('agy-wp-sidebar-tinted', Number(eff.sidebarOpacity) > 0.01);
  }

  let lastMissingRefetchId = '';

  window.__AGY_WP_APPLY__ = (nextCfg) => {
    if (disposed) return;
    configRevision++;
    const prevHideAdult = Boolean(state.config.hideAdult);
    const prevScope = state.config.workshopScope || 'current-account';
    const prevDir = state.config.workshopDir;
    const prevHidden = state.config.hiddenIds || [];
    const mergedUsageBar = {
      ...DEFAULT_USAGE_BAR,
      ...(state.config.usageBar || {}),
      ...((nextCfg && nextCfg.usageBar) || {}),
      ...(inFlightPatch.usageBar || {}),
      ...(pendingPatch.usageBar || {}),
    };
    state.config = { ...state.config, ...(nextCfg || {}), ...inFlightPatch, ...pendingPatch, usageBar: mergedUsageBar };
    try { window.__AGY_USAGE_BAR_APPLY__?.(state.config); } catch {}
    if (state.activeTab === 'usage') {
      renderUsageTab();
    }
    const nextHideAdult = Boolean(state.config.hideAdult);
    const nextScope = state.config.workshopScope || 'current-account';
    const nextHidden = state.config.hiddenIds || [];
    const selId = state.config.selectedId || '';
    const missingSelected = Boolean(
      selId &&
      selId !== lastMissingRefetchId &&
      !state.wallpapers.some((w) => w.id === selId)
    );
    ensureGlobalStyle();
    syncHostThemeClass();
    applyCssVars(state.config);
    updateBackgroundMedia();
    syncUiControls();
    if (prevHideAdult !== nextHideAdult) {
      renderGrid();
      renderMetaLine();
    }
    if (prevHideAdult !== nextHideAdult || prevScope !== nextScope || prevDir !== state.config.workshopDir || prevHidden.length !== nextHidden.length || prevHidden.some((id, i) => id !== nextHidden[i]) || missingSelected) {
      if (missingSelected) lastMissingRefetchId = selId;
      loadWallpapers(false);
    }
  };

  let saveDebounce = null;
  let pendingPatch = {};
  let inFlightPatch = {};
  let saveQueue = Promise.resolve();
  async function savePatch(patch, immediate = false) {
    configRevision++;
    if (patch && patch.usageBar && typeof patch.usageBar === 'object') {
      const mergedUb = { ...DEFAULT_USAGE_BAR, ...(state.config.usageBar || {}), ...(pendingPatch.usageBar || {}), ...patch.usageBar };
      patch = { ...patch, usageBar: mergedUb };
    }
    Object.assign(pendingPatch, patch);
    state.config = { ...state.config, ...patch };
    try { window.__AGY_USAGE_BAR_APPLY__?.(state.config); } catch {}
    syncHostThemeClass();
    applyCssVars(state.config);
    updateBackgroundMedia();
    syncUiControls();
    if (state.activeTab === 'usage' && patch && 'usageBar' in patch) {
      renderUsageTab();
    }
    if ('hideAdult' in patch) {
      renderGrid();
      renderMetaLine();
    }

    const flush = () => {
      let succeeded = true;
      saveQueue = saveQueue.then(async () => {
        const changes = pendingPatch;
        if (disposed || !Object.keys(changes).length) return;
        pendingPatch = {};
        inFlightPatch = changes;
        try {
          const response = await fetch(`${SERVER_URL}/api/config`, {
            method: 'POST',
            headers: apiHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify(changes),
          });
          if (!response.ok) throw new Error(String(response.status));
          if (state.saveError) {
            state.saveError = false;
            if (!disposed) renderMetaLine();
          }
        } catch {
          succeeded = false;
          pendingPatch = { ...changes, ...pendingPatch };
          state.saveError = true;
          if (!disposed) renderMetaLine();
        } finally {
          inFlightPatch = {};
        }
      });
      return saveQueue.then(() => succeeded);
    };
    clearTimeout(saveDebounce);
    if (immediate) return await flush();
    saveDebounce = setTimeout(flush, 160);
    return true;
  }

  async function syncCurrentConfig() {
    const revision = configRevision;
    try {
      const response = await fetch(`${SERVER_URL}/api/config`, { headers: apiHeaders() });
      if (!response.ok) return;
      const saved = await response.json();
      if (!disposed && configRevision === revision) window.__AGY_WP_APPLY__(saved);
    } catch { /* The current bootstrap remains usable until the next handshake. */ }
  }

  async function loadWallpapers(refresh = false) {
    const request = ++libraryRequest;
    try {
      const res = await fetch(`${SERVER_URL}/api/wallpapers${refresh ? '?refresh=1' : ''}`, {
        headers: apiHeaders(),
      });
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      if (disposed || request !== libraryRequest) return;
      state.libraryLoaded = true;
      state.libraryError = false;
      state.wallpapers = Array.isArray(data.items) ? data.items : [];
      state.hiddenWallpapers = Array.isArray(data.hiddenItems) ? data.hiddenItems : [];
      state.counts = data.counts || state.counts;
      state.scanInfo = data.scanInfo || null;
      if (state.config.selectedId && state.wallpapers.some((w) => w.id === state.config.selectedId)) {
        lastMissingRefetchId = '';
      }
      updateBackgroundMedia();
      renderGrid();
      renderMetaLine();
      renderScopeBar();
      syncUiControls();
    } catch {
      if (disposed || request !== libraryRequest) return;
      state.libraryError = true;
      renderGrid();
    }
  }

  async function loadSplash() {
    try {
      const res = await fetch(`${SERVER_URL}/api/splash`, {
        headers: apiHeaders(),
      });
      if (!res.ok) return;
      state.splash = await res.json();
      renderSplashTab();
    } catch {
      // ignore
    }
  }

  async function loadGuard() {
    try {
      const res = await fetch(`${SERVER_URL}/api/guard`, {
        headers: apiHeaders(),
      });
      if (!res.ok) return;
      const data = await res.json();
      if (disposed) return;
      state.guard = {
        loaded: true,
        busy: false,
        enabled: Boolean(data.enabled),
        running: Boolean(data.running),
        error: '',
      };
      renderSplashTab();
    } catch {
      // ignore
    }
  }

  async function toggleGuard(nextEnabled) {
    if (state.guard.busy) return;
    state.guard = { ...state.guard, busy: true, error: '' };
    renderSplashTab();
    try {
      const res = await fetch(`${SERVER_URL}/api/guard`, {
        method: 'POST',
        headers: apiHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ enabled: Boolean(nextEnabled) }),
      });
      const data = await res.json();
      if (disposed) return;
      if (!res.ok || !data.ok) {
        state.guard = { ...state.guard, busy: false, error: data.error || '切换失败，请重试' };
      } else {
        state.guard = {
          loaded: true,
          busy: false,
          enabled: Boolean(data.enabled),
          running: Boolean(data.running),
          error: '',
        };
      }
      renderSplashTab();
    } catch {
      if (disposed) return;
      state.guard = { ...state.guard, busy: false, error: '无法连接壁纸服务' };
      renderSplashTab();
    }
  }

  async function checkAppUpdate() {
    if (state.config.checkUpdates === false) return;
    try {
      const res = await fetch(`${SERVER_URL}/api/update`, {
        headers: apiHeaders(),
      });
      if (!res.ok) return;
      const data = await res.json();
      if (disposed || !data || !data.ok) return;
      state.updateInfo = data;
      renderUpdateBanner();
    } catch {
      // offline or transient failure: stay silent
    }
  }

  async function pollSceneStatus() {
    try {
      const res = await fetch(`${SERVER_URL}/api/scene/status`, {
        headers: apiHeaders(),
      });
      if (!res.ok) return;
      const prevActive = Boolean(state.sceneStatus.active);
      const data = await res.json();
      if (disposed) return;
      state.sceneStatus = { ...state.sceneStatus, ...data };
      if (data.active) ensureScenePolling();
      else if (scenePollTimer) {
        clearInterval(scenePollTimer);
        scenePollTimer = null;
      }
      renderSceneBanner();
      if (prevActive && !data.active && data.stage === 'done') {
        state.pendingSceneId = '';
        await loadWallpapers(false);
      }
    } catch {
      // ignore transient errors
    }
  }

  function ensureScenePolling() {
    if (scenePollTimer) return;
    scenePollTimer = setInterval(pollSceneStatus, 700);
  }

  async function startSceneRecording(sceneId) {
    if (!sceneId || state.sceneStatus.active) return;
    state.dismissedBannerKey = '';
    try {
      const res = await fetch(`${SERVER_URL}/api/scene/record`, {
        method: 'POST',
        headers: apiHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          id: sceneId,
          duration: state.sceneDuration || 14,
          cleanHud: state.sceneCleanHud !== false,
          recordTimeSlots: state.sceneRecordTimeSlots !== false,
          autoApply: true,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        state.sceneStatus = {
          active: false,
          id: sceneId,
          title: '',
          stage: 'error',
          progress: 0,
          message: '无法启动录制',
          error: data.error || '请求失败',
          resultId: '',
        };
        renderSceneBanner();
        return;
      }
      state.pendingSceneId = '';
      state.sceneStatus = {
        active: true,
        id: data.id || sceneId,
        title: data.title || '',
        stage: data.stage || 'init',
        progress: data.progress || 5,
        message: data.message || '正在准备录制...',
        error: '',
        resultId: '',
      };
      renderSceneBanner();
      renderGrid();
      ensureScenePolling();
    } catch (err) {
      state.sceneStatus = {
        active: false,
        id: sceneId,
        title: '',
        stage: 'error',
        progress: 0,
        message: '录制请求失败',
        error: err && err.message ? err.message : '服务连接失败',
        resultId: '',
      };
      renderSceneBanner();
    }
  }

  async function cancelSceneRecording() {
    state.confirmCancelScene = false;
    try {
      const res = await fetch(`${SERVER_URL}/api/scene/cancel`, {
        method: 'POST',
        headers: apiHeaders(),
      });
      if (!res.ok) throw new Error(String(res.status));
      await pollSceneStatus();
    } catch {
      if (disposed) return;
      state.sceneStatus.message = '未能确认录制已取消，请检查壁纸服务后重试。';
      renderSceneBanner();
    }
  }

  // ============================================================================
  // Minimalist Light-Glass Shadow DOM UI
  // ============================================================================
  let shadow = null;
  let refs = {};

  function buildUi() {
    if (!document.body) return;
    let host = document.getElementById('agy-wp-host');
    if (host && shadow) return;
    if (!host) {
      host = document.createElement('div');
      host.id = 'agy-wp-host';
      document.body.appendChild(host);
    }
    shadow = host.shadowRoot || host.attachShadow({ mode: 'open' });
    shadow.innerHTML = `
      <style>
        :host {
          all: initial;
          position: fixed;
          inset: 0;
          pointer-events: none;
          z-index: 2147483000;
          font-family: var(--agy-host-font, "Google Sans Flex", "Google Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);
          color: #1e293b;
        }
        * { box-sizing: border-box; }
        button, input, textarea, select { font-family: inherit; }

        .trigger {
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
          transition: transform 0.16s ease, background 0.16s ease, box-shadow 0.16s ease, color 0.16s ease;
          user-select: none;
        }
        .trigger:hover {
          background: rgba(255, 255, 255, 0.94);
          color: #0f172a;
          box-shadow: 0 8px 22px rgba(15, 23, 42, 0.12);
          transform: translateY(-1px);
        }
        .trigger.active {
          color: #2563eb;
          border-color: rgba(37, 99, 235, 0.28);
        }
        .trigger.has-update::after {
          content: '';
          position: absolute;
          top: 4px;
          right: 4px;
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background: #2563eb;
          box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.9);
        }
        .trigger.dark.has-update::after {
          background: #60a5fa;
          box-shadow: 0 0 0 2px rgba(15, 23, 42, 0.9);
        }

        .panel {
          pointer-events: auto;
          position: fixed;
          width: 426px;
          max-width: calc(100vw - 28px);
          height: min(76vh, 660px);
          max-height: calc(100vh - 28px);
          display: none;
          flex-direction: column;
          background: rgba(255, 255, 255, 0.82);
          backdrop-filter: blur(26px) saturate(1.45);
          -webkit-backdrop-filter: blur(26px) saturate(1.45);
          border: 1px solid rgba(15, 23, 42, 0.09);
          border-radius: 18px;
          box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.65), 0 22px 54px rgba(15, 23, 42, 0.14);
          overflow: hidden;
        }
        .panel.wp-glass {
          background: rgba(255, 255, 255, 0.30);
          border-color: rgba(255, 255, 255, 0.62);
          backdrop-filter: blur(22px) saturate(1.42);
          -webkit-backdrop-filter: blur(22px) saturate(1.42);
          box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.52), 0 20px 50px rgba(15, 23, 42, 0.13);
        }
        .panel.wp-glass .head {
          border-bottom-color: rgba(255, 255, 255, 0.34);
        }
        .panel.wp-glass .meta,
        .panel.wp-glass .sub-note,
        .panel.wp-glass .scope-meta,
        .panel.wp-glass .slider-head,
        .panel.wp-glass .slider-label {
          color: #334155;
        }
        .panel.wp-glass .tabs,
        .panel.wp-glass .pill-group,
        .panel.wp-glass .dur-group {
          background: rgba(15, 23, 42, 0.065);
        }
        .panel.wp-glass .tab,
        .panel.wp-glass .pill-btn,
        .panel.wp-glass .dur-btn {
          color: #334155;
        }
        .panel.wp-glass .tab.active,
        .panel.wp-glass .pill-btn.active,
        .panel.wp-glass .dur-btn.active {
          background: rgba(255, 255, 255, 0.56);
          color: #0f172a;
        }
        .panel.wp-glass .icon-btn,
        .panel.wp-glass .search,
        .panel.wp-glass .ub-style-btn,
        .panel.wp-glass .ub-chip,
        .panel.wp-glass .splash-file-item {
          background: rgba(255, 255, 255, 0.28);
          border-color: rgba(255, 255, 255, 0.48);
          color: #1e293b;
        }
        .panel.wp-glass .icon-btn:hover,
        .panel.wp-glass .search:focus,
        .panel.wp-glass .ub-style-btn:hover,
        .panel.wp-glass .ub-chip:hover {
          background: rgba(255, 255, 255, 0.54);
        }
        .panel.wp-glass .ub-style-btn.active,
        .panel.wp-glass .ub-chip.on {
          background: rgba(239, 246, 255, 0.58);
          border-color: rgba(37, 99, 235, 0.45);
        }
        .panel.wp-glass .scope-row,
        .panel.wp-glass .filter-row,
        .panel.wp-glass .scene-guide,
        .panel.wp-glass .splash-card {
          background: rgba(255, 255, 255, 0.20);
          border-color: rgba(255, 255, 255, 0.42);
        }
        .panel.wp-glass .footer {
          background: rgba(255, 255, 255, 0.14);
          border-top-color: rgba(255, 255, 255, 0.36);
        }
        .panel.open {
          display: flex;
          animation: popIn 0.18s cubic-bezier(0.16, 1, 0.3, 1);
        }
        @keyframes popIn {
          from { opacity: 0; transform: translateY(8px) scale(0.98); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }

        .head {
          flex-shrink: 0;
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 13px 16px 10px;
          border-bottom: 1px solid rgba(15, 23, 42, 0.06);
        }
        .title-wrap {
          display: flex;
          align-items: baseline;
          gap: 8px;
        }
        .title {
          font-size: 13.5px;
          font-weight: 600;
          color: #0f172a;
          letter-spacing: 0.01em;
        }
        .meta {
          font-size: 11px;
          color: #64748b;
        }
        .head-actions {
          display: flex;
          align-items: center;
          gap: 8px;
        }

        .icon-btn {
          height: 26px;
          padding: 0 9px;
          border-radius: 8px;
          border: 1px solid rgba(15, 23, 42, 0.08);
          background: rgba(255, 255, 255, 0.72);
          color: #334155;
          font-size: 11.5px;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          gap: 4px;
          transition: background 0.15s ease, color 0.15s ease;
        }
        .icon-btn:hover {
          background: #ffffff;
          color: #0f172a;
        }
        .icon-btn.round {
          width: 26px;
          padding: 0;
          justify-content: center;
        }

        .switch {
          position: relative;
          width: 34px;
          height: 20px;
          border-radius: 999px;
          background: #cbd5e1;
          border: none;
          cursor: pointer;
          padding: 2px;
          transition: background 0.18s ease;
        }
        .switch.on { background: #3b82f6; }
        .switch::after {
          content: "";
          display: block;
          width: 16px;
          height: 16px;
          border-radius: 50%;
          background: #ffffff;
          box-shadow: 0 1px 3px rgba(15, 23, 42, 0.18);
          transition: transform 0.18s ease;
        }
        .switch.on::after { transform: translateX(14px); }

        .toolbar {
          flex-shrink: 0;
          padding: 10px 16px 8px;
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
        .tabs {
          display: grid;
          grid-auto-flow: column;
          grid-auto-columns: minmax(0, 1fr);
          background: rgba(241, 245, 249, 0.85);
          padding: 3px;
          border-radius: 10px;
          gap: 2px;
        }
        .tab {
          border: none;
          background: transparent;
          color: #64748b;
          font-size: 11px;
          font-weight: 500;
          padding: 5px 1px;
          border-radius: 7px;
          cursor: pointer;
          transition: background 0.15s ease, color 0.15s ease;
          white-space: nowrap;
        }
        .tab.active {
          background: #ffffff;
          color: #0f172a;
          box-shadow: 0 1px 3px rgba(15, 23, 42, 0.08);
        }

        .search-row {
          display: flex;
          gap: 6px;
          align-items: center;
        }
        .filter-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 4px 8px;
          border-radius: 9px;
          background: rgba(248, 250, 252, 0.82);
          border: 1px solid rgba(15, 23, 42, 0.06);
          font-size: 11.5px;
          color: #475569;
        }
        .filter-left {
          display: flex;
          align-items: center;
          gap: 6px;
          min-width: 0;
        }
        .filter-badge {
          font-size: 10.5px;
          color: #64748b;
          background: rgba(226, 232, 240, 0.65);
          padding: 1px 6px;
          border-radius: 999px;
        }
        .rec-banner {
          display: none;
          flex-direction: column;
          gap: 6px;
          padding: 8px 10px;
          border-radius: 10px;
          border: 1px solid rgba(37, 99, 235, 0.22);
          background: rgba(239, 246, 255, 0.9);
          font-size: 11.5px;
          color: #1e3a8a;
        }
        .rec-banner.show { display: flex; }
        .rec-banner.done {
          border-color: rgba(16, 185, 129, 0.3);
          background: rgba(236, 253, 245, 0.92);
          color: #065f46;
        }
        .rec-banner.error {
          border-color: rgba(239, 68, 68, 0.28);
          background: rgba(254, 242, 242, 0.92);
          color: #991b1b;
        }
        .rec-top {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
        }
        .rec-msg {
          font-size: 11px;
          opacity: 0.9;
          line-height: 1.4;
        }
        .rec-bar-bg {
          width: 100%;
          height: 5px;
          border-radius: 999px;
          background: rgba(148, 163, 184, 0.25);
          overflow: hidden;
        }
        .rec-bar-fill {
          height: 100%;
          width: 0%;
          border-radius: 999px;
          background: linear-gradient(90deg, #3b82f6, #6366f1);
          transition: width 0.28s ease;
        }
        .scene-guide {
          margin-bottom: 8px;
          padding: 7px 10px;
          border-radius: 10px;
          background: rgba(248, 250, 252, 0.85);
          border: 1px solid rgba(15, 23, 42, 0.06);
          font-size: 11px;
          color: #475569;
          line-height: 1.5;
        }
        .scene-action {
          margin-bottom: 8px;
          padding: 9px 10px;
          border-radius: 11px;
          background: rgba(255, 255, 255, 0.92);
          border: 1px solid rgba(59, 130, 246, 0.28);
          box-shadow: 0 4px 14px rgba(37, 99, 235, 0.08);
          display: flex;
          flex-direction: column;
          gap: 7px;
        }
        .scene-action-title {
          font-size: 12px;
          font-weight: 600;
          color: #0f172a;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .scene-action-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 6px;
          flex-wrap: wrap;
        }
        .dur-group {
          display: inline-flex;
          background: rgba(241, 245, 249, 0.9);
          padding: 2px;
          border-radius: 7px;
          gap: 2px;
        }
        .dur-btn {
          border: none;
          background: transparent;
          color: #64748b;
          font-size: 11px;
          padding: 3px 7px;
          border-radius: 5px;
          cursor: pointer;
        }
        .dur-btn.active {
          background: #ffffff;
          color: #0f172a;
          box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
        }
        .card-badge {
          position: absolute;
          top: 5px;
          right: 5px;
          padding: 2px 6px;
          border-radius: 999px;
          font-size: 9.5px;
          font-weight: 600;
          background: rgba(15, 23, 42, 0.56);
          color: #ffffff;
          backdrop-filter: blur(6px);
          -webkit-backdrop-filter: blur(6px);
          pointer-events: none;
        }
        .card-badge.recorded {
          background: rgba(16, 185, 129, 0.88);
        }
        .card-badge.timevar {
          background: linear-gradient(135deg, rgba(99, 102, 241, 0.9), rgba(59, 130, 246, 0.9));
        }
        .timevar-bar {
          display: none;
          align-items: center;
          justify-content: space-between;
          gap: 6px;
          padding: 6px 10px;
          border-radius: 10px;
          background: linear-gradient(135deg, rgba(238, 242, 255, 0.92), rgba(239, 246, 255, 0.92));
          border: 1px solid rgba(99, 102, 241, 0.22);
          font-size: 11px;
          color: #312e81;
          flex-wrap: wrap;
        }
        .timevar-bar.show { display: flex; }
        .tv-pills {
          display: inline-flex;
          gap: 3px;
          flex-wrap: wrap;
        }
        .tv-pill {
          border: 1px solid rgba(99, 102, 241, 0.22);
          background: rgba(255, 255, 255, 0.78);
          color: #3730a3;
          font-size: 10.5px;
          padding: 2px 7px;
          border-radius: 999px;
          cursor: pointer;
          transition: all 0.14s ease;
        }
        .tv-pill:hover { background: #ffffff; }
        .tv-pill.active {
          background: #4f46e5;
          border-color: #4f46e5;
          color: #ffffff;
        }
        .card-rerecord {
          position: absolute;
          top: 5px;
          left: 5px;
          padding: 2px 6px;
          border-radius: 999px;
          border: none;
          font-size: 9.5px;
          background: rgba(255, 255, 255, 0.88);
          color: #334155;
          cursor: pointer;
          opacity: 0;
          transition: opacity 0.14s ease;
        }
        .card:hover .card-rerecord { opacity: 1; }
        .card.pending-rec {
          border: 2px solid #6366f1;
          box-shadow: 0 4px 12px rgba(99, 102, 241, 0.22);
        }
        .search {
          flex: 1;
          height: 30px;
          padding: 0 10px;
          border-radius: 9px;
          border: 1px solid rgba(15, 23, 42, 0.09);
          background: rgba(255, 255, 255, 0.78);
          color: #0f172a;
          font-size: 12px;
          outline: none;
        }
        .search:focus {
          border-color: rgba(59, 130, 246, 0.5);
          background: #ffffff;
        }

        .body {
          flex: 1;
          min-height: 0;
          overflow-y: auto;
          padding: 4px 16px 12px;
        }
        .body::-webkit-scrollbar { width: 5px; }
        .body::-webkit-scrollbar-thumb {
          background: rgba(148, 163, 184, 0.45);
          border-radius: 99px;
        }

        .grid {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 8px;
        }
        .card {
          position: relative;
          aspect-ratio: 16 / 9;
          border-radius: 10px;
          overflow: hidden;
          border: 1.5px solid rgba(15, 23, 42, 0.08);
          background: #f1f5f9;
          cursor: pointer;
          transition: transform 0.14s ease, border-color 0.14s ease, box-shadow 0.14s ease;
        }
        .card-select {
          position: absolute; inset: 0; z-index: 1;
          border: 0; background: transparent; cursor: pointer;
        }
        .card-select:focus-visible { outline: 2px solid #2563eb; outline-offset: -3px; }
        .card-hide, .card-rerecord { z-index: 2; }
        .card:focus-within .card-hide, .card:focus-within .card-rerecord, .card:focus-within .card-caption { opacity: 1; }
        .icon-btn:disabled { opacity: .55; cursor: default; }
        .empty button { display: block; margin: 8px auto 0; }
        .card:hover {
          transform: translateY(-1px);
          border-color: rgba(59, 130, 246, 0.45);
        }
        .card.active {
          border: 2px solid #2563eb;
          box-shadow: 0 4px 12px rgba(37, 99, 235, 0.18);
        }
        .card img {
          width: 100%;
          height: 100%;
          object-fit: cover;
          display: block;
        }
        .card-placeholder {
          width: 100%;
          height: 100%;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 3px;
          background: linear-gradient(135deg, #f8fafc, #eef2ff);
          color: #64748b;
          font-size: 10.5px;
          padding: 6px;
          text-align: center;
        }
        .card-caption {
          position: absolute;
          left: 0;
          right: 0;
          bottom: 0;
          padding: 12px 6px 4px;
          background: linear-gradient(to top, rgba(15, 23, 42, 0.56), transparent);
          color: #ffffff;
          font-size: 10px;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          opacity: 0;
          transition: opacity 0.14s ease;
        }
        .card:hover .card-caption,
        .card.active .card-caption {
          opacity: 1;
        }
        .card.vanilla {
          background: linear-gradient(135deg, #ffffff, #f8fafc);
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 11.5px;
          font-weight: 500;
          color: #475569;
        }
        .empty {
          padding: 28px 12px;
          text-align: center;
          color: #64748b;
          font-size: 12px;
          line-height: 1.7;
        }

        .splash-box {
          display: flex;
          flex-direction: column;
          gap: 10px;
          padding-top: 4px;
        }
        .splash-card {
          border-radius: 12px;
          border: 1px solid rgba(15, 23, 42, 0.08);
          background: rgba(255, 255, 255, 0.72);
          padding: 12px;
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
        .row-between {
          display: flex;
          align-items: center;
          justify-content: space-between;
          font-size: 12px;
          color: #334155;
        }
        .sub-note {
          font-size: 11px;
          color: #64748b;
          line-height: 1.55;
        }
        .btn-row {
          display: flex;
          gap: 6px;
          flex-wrap: wrap;
        }
        .primary-btn {
          height: 28px;
          padding: 0 12px;
          border-radius: 8px;
          border: none;
          background: #2563eb;
          color: #ffffff;
          font-size: 12px;
          cursor: pointer;
        }
        .primary-btn:hover { background: #1d4ed8; }
        .splash-file-item {
          padding: 6px 10px;
          border-radius: 8px;
          border: 1px solid rgba(15, 23, 42, 0.08);
          background: rgba(255, 255, 255, 0.75);
          font-size: 12px;
          cursor: pointer;
          display: flex;
          justify-content: space-between;
          align-items: center;
        }
        .splash-file-item.active {
          border-color: #2563eb;
          color: #1d4ed8;
          background: rgba(239, 246, 255, 0.9);
        }

        .footer {
          flex-shrink: 0;
          border-top: 1px solid rgba(15, 23, 42, 0.06);
          background: rgba(248, 250, 252, 0.72);
          padding: 10px 16px 12px;
          display: flex;
          flex-direction: column;
          gap: 7px;
        }
        .slider-head {
          display: flex;
          justify-content: space-between;
          align-items: center;
          font-size: 11.5px;
          color: #475569;
          cursor: pointer;
        }
        .sliders-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 8px 14px;
          margin-top: 2px;
        }
        .slider-item {
          display: flex;
          flex-direction: column;
          gap: 3px;
        }
        .slider-label {
          display: flex;
          justify-content: space-between;
          font-size: 11px;
          color: #475569;
        }
        input[type="range"] {
          width: 100%;
          height: 4px;
          accent-color: #3b82f6;
          cursor: pointer;
        }

        .scope-row {
          display: flex;
          flex-direction: column;
          gap: 5px;
          padding: 6px 8px;
          border-radius: 9px;
          background: rgba(248, 250, 252, 0.82);
          border: 1px solid rgba(15, 23, 42, 0.06);
          font-size: 11px;
          color: #475569;
        }
        .scope-top {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 6px;
        }
        .pill-group {
          display: inline-flex;
          background: rgba(226, 232, 240, 0.72);
          padding: 2px;
          border-radius: 7px;
          gap: 2px;
        }
        .pill-btn {
          border: none;
          background: transparent;
          color: #64748b;
          font-size: 10.5px;
          padding: 2px 7px;
          border-radius: 5px;
          cursor: pointer;
          transition: background 0.14s ease, color 0.14s ease;
          white-space: nowrap;
        }
        .pill-btn.active {
          background: #ffffff;
          color: #0f172a;
          font-weight: 500;
          box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
        }
        .scope-meta {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 6px;
          font-size: 10.5px;
          color: #64748b;
          line-height: 1.4;
        }
        .scope-meta-text {
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .link-btn {
          border: none;
          background: transparent;
          color: #2563eb;
          font-size: 10.5px;
          padding: 0 2px;
          cursor: pointer;
          white-space: nowrap;
        }
        .link-btn:hover { text-decoration: underline; }
        .card-hide {
          position: absolute;
          top: 5px;
          left: 5px;
          width: 18px;
          height: 18px;
          border-radius: 999px;
          border: none;
          font-size: 11px;
          line-height: 1;
          background: rgba(15, 23, 42, 0.62);
          color: #ffffff;
          cursor: pointer;
          opacity: 0;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          transition: opacity 0.14s ease, background 0.14s ease;
        }
        .card:hover .card-hide { opacity: 1; }
        .card-hide:hover { background: rgba(239, 68, 68, 0.9); }
        .card.has-rerecord .card-hide { left: 42px; }
        .slider-head-left {
          display: flex;
          align-items: center;
          gap: 6px;
        }
        .slider-head-right {
          display: flex;
          align-items: center;
          gap: 6px;
        }
        .preset-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 6px;
          font-size: 11px;
          color: #475569;
        }
        .preset-left {
          display: flex;
          align-items: center;
          gap: 6px;
        }
        .smart-chip {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          height: 22px;
          padding: 0 8px;
          border-radius: 999px;
          border: 1px solid rgba(15, 23, 42, 0.10);
          background: rgba(255, 255, 255, 0.65);
          color: #475569;
          font-size: 10.5px;
          font-weight: 500;
          cursor: pointer;
          white-space: nowrap;
          transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
        }
        .smart-chip:hover {
          background: #ffffff;
          color: #0f172a;
        }
        .smart-chip.on {
          background: rgba(239, 246, 255, 0.92);
          border-color: rgba(37, 99, 235, 0.42);
          color: #1d4ed8;
        }
        .smart-chip.boosted {
          background: rgba(236, 253, 245, 0.92);
          border-color: rgba(16, 185, 129, 0.46);
          color: #047857;
        }
        .smart-dot {
          width: 6px;
          height: 6px;
          border-radius: 50%;
          background: #94a3b8;
          flex-shrink: 0;
        }
        .smart-chip.on .smart-dot { background: #3b82f6; }
        .smart-chip.boosted .smart-dot { background: #10b981; }
        .panel.wp-glass .preset-row { color: #334155; }
        .panel.wp-glass .smart-chip {
          background: rgba(255, 255, 255, 0.28);
          border-color: rgba(255, 255, 255, 0.48);
          color: #1e293b;
        }
        .panel.wp-glass .smart-chip.on {
          background: rgba(239, 246, 255, 0.62);
          border-color: rgba(37, 99, 235, 0.45);
          color: #1d4ed8;
        }
        .panel.wp-glass .smart-chip.boosted {
          background: rgba(236, 253, 245, 0.66);
          border-color: rgba(16, 185, 129, 0.48);
          color: #065f46;
        }
        .panel.dark .preset-row { color: #94a3b8; }
        .panel.dark.wp-glass .preset-row { color: #cbd5e1; }
        .panel.dark .smart-chip {
          background: rgba(255, 255, 255, 0.07);
          border-color: rgba(255, 255, 255, 0.13);
          color: #cbd5e1;
        }
        .panel.dark .smart-chip:hover {
          background: rgba(255, 255, 255, 0.14);
          color: #f8fafc;
        }
        .panel.dark .smart-chip.on {
          background: rgba(37, 99, 235, 0.24);
          border-color: rgba(96, 165, 250, 0.48);
          color: #93c5fd;
        }
        .panel.dark .smart-chip.boosted {
          background: rgba(16, 185, 129, 0.22);
          border-color: rgba(52, 211, 153, 0.46);
          color: #6ee7b7;
        }
        .sliders-advanced {
          display: none;
          grid-template-columns: 1fr 1fr;
          gap: 8px 14px;
          padding-top: 6px;
          border-top: 1px dashed rgba(15, 23, 42, 0.08);
        }
        .sliders-advanced.open { display: grid; }

        /* Dark-mode adaptive panel styles */
        .trigger.dark {
          background: rgba(18, 24, 38, 0.78);
          border-color: rgba(255, 255, 255, 0.14);
          color: #cbd5e1;
          box-shadow: 0 6px 20px rgba(0, 0, 0, 0.35);
        }
        .trigger.dark:hover {
          background: rgba(28, 36, 54, 0.94);
          color: #ffffff;
        }
        .trigger.dark.active {
          color: #60a5fa;
          border-color: rgba(96, 165, 250, 0.45);
        }
        .panel.dark {
          background: rgba(15, 20, 32, 0.84);
          border-color: rgba(255, 255, 255, 0.13);
          box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08), 0 24px 60px rgba(0, 0, 0, 0.52);
          color: #e2e8f0;
        }
        .panel.dark.wp-glass {
          background: rgba(14, 18, 28, 0.38);
          border-color: rgba(255, 255, 255, 0.16);
          backdrop-filter: blur(22px) saturate(1.40);
          -webkit-backdrop-filter: blur(22px) saturate(1.40);
        }
        .panel.dark.wp-glass .meta,
        .panel.dark.wp-glass .sub-note,
        .panel.dark.wp-glass .scope-meta,
        .panel.dark.wp-glass .slider-head,
        .panel.dark.wp-glass .slider-label {
          color: #cbd5e1;
        }
        .panel.dark.wp-glass .tab,
        .panel.dark.wp-glass .pill-btn,
        .panel.dark.wp-glass .dur-btn {
          color: #cbd5e1;
        }
        .panel.dark.wp-glass .tab.active,
        .panel.dark.wp-glass .pill-btn.active,
        .panel.dark.wp-glass .dur-btn.active {
          background: rgba(255, 255, 255, 0.16);
          color: #f8fafc;
        }
        .panel.dark.wp-glass .icon-btn,
        .panel.dark.wp-glass .search,
        .panel.dark.wp-glass .ub-style-btn,
        .panel.dark.wp-glass .ub-chip,
        .panel.dark.wp-glass .splash-file-item {
          background: rgba(255, 255, 255, 0.07);
          border-color: rgba(255, 255, 255, 0.13);
          color: #f1f5f9;
        }
        .panel.dark.wp-glass .scope-row,
        .panel.dark.wp-glass .filter-row,
        .panel.dark.wp-glass .scene-guide,
        .panel.dark.wp-glass .splash-card {
          background: rgba(255, 255, 255, 0.055);
          border-color: rgba(255, 255, 255, 0.11);
        }
        .panel.dark.wp-glass .footer {
          background: rgba(0, 0, 0, 0.16);
          border-top-color: rgba(255, 255, 255, 0.10);
        }
        .panel.dark .head { border-bottom-color: rgba(255, 255, 255, 0.09); }
        .panel.dark .title { color: #f8fafc; }
        .panel.dark .meta,
        .panel.dark .sub-note,
        .panel.dark .scope-meta,
        .panel.dark .slider-head,
        .panel.dark .slider-label { color: #94a3b8; }
        .panel.dark .icon-btn {
          background: rgba(255, 255, 255, 0.08);
          border-color: rgba(255, 255, 255, 0.12);
          color: #e2e8f0;
        }
        .panel.dark .icon-btn:hover {
          background: rgba(255, 255, 255, 0.16);
          color: #ffffff;
        }
        .panel.dark .tabs,
        .panel.dark .pill-group,
        .panel.dark .dur-group {
          background: rgba(255, 255, 255, 0.07);
        }
        .panel.dark .tab,
        .panel.dark .pill-btn,
        .panel.dark .dur-btn { color: #94a3b8; }
        .panel.dark .tab.active,
        .panel.dark .pill-btn.active,
        .panel.dark .dur-btn.active {
          background: rgba(255, 255, 255, 0.16);
          color: #f8fafc;
        }
        .panel.dark .search {
          background: rgba(255, 255, 255, 0.08);
          border-color: rgba(255, 255, 255, 0.12);
          color: #f8fafc;
        }
        .panel.dark .search:focus {
          background: rgba(255, 255, 255, 0.14);
          border-color: rgba(96, 165, 250, 0.55);
        }
        .panel.dark .filter-row,
        .panel.dark .scope-row,
        .panel.dark .scene-guide,
        .panel.dark .splash-card {
          background: rgba(255, 255, 255, 0.065);
          border-color: rgba(255, 255, 255, 0.10);
          color: #cbd5e1;
        }
        .panel.dark .footer {
          border-top-color: rgba(255, 255, 255, 0.09);
          background: rgba(0, 0, 0, 0.22);
        }
        .panel.dark .scene-action {
          background: rgba(24, 34, 52, 0.92);
          border-color: rgba(96, 165, 250, 0.32);
        }
        .panel.dark .scene-action-title,
        .panel.dark .row-between { color: #e2e8f0; }
        .panel.dark .filter-badge {
          background: rgba(51, 65, 85, 0.85);
          color: #cbd5e1;
        }
        .panel.dark .card {
          background: #1e293b;
          border-color: rgba(255, 255, 255, 0.10);
        }
        .panel.dark .card.vanilla {
          background: linear-gradient(135deg, #1e293b, #0f172a);
          color: #cbd5e1;
        }
        .panel.dark .card-placeholder {
          background: linear-gradient(135deg, #1e293b, #172554);
          color: #cbd5e1;
        }
        .panel.dark .splash-file-item {
          background: rgba(30, 41, 59, 0.8);
          border-color: rgba(255, 255, 255, 0.1);
          color: #e2e8f0;
        }
        .panel.dark .splash-file-item.active {
          border-color: #60a5fa;
          color: #93c5fd;
          background: rgba(30, 58, 138, 0.45);
        }
        .panel.dark .sliders-advanced {
          border-top-color: rgba(255, 255, 255, 0.08);
        }
        .panel.dark .switch { background: #475569; }
        .panel.dark .switch.on { background: #3b82f6; }
        .panel.dark .link-btn { color: #60a5fa; }
        .rec-confirm {
          margin-top: 6px;
          padding: 7px 9px;
          border-radius: 8px;
          background: rgba(254, 242, 242, 0.92);
          border: 1px solid rgba(239, 68, 68, 0.25);
          color: #991b1b;
          font-size: 11px;
          line-height: 1.5;
          display: flex;
          flex-direction: column;
          gap: 6px;
        }
        .rec-confirm-actions {
          display: flex;
          justify-content: flex-end;
          gap: 6px;
        }
        .danger-btn {
          height: 26px;
          padding: 0 10px;
          border-radius: 7px;
          border: none;
          background: #dc2626;
          color: #ffffff;
          font-size: 11px;
          font-weight: 500;
          cursor: pointer;
        }
        .danger-btn:hover { background: #b91c1c; }
        .tv-opt-label { color: #3730a3; }
        .panel.dark .tv-opt-label { color: #a5b4fc; }
        .hidden-bar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
        }
        .card-badge.restore {
          background: rgba(37, 99, 235, 0.88);
          color: #ffffff;
        }
        .update-banner {
          display: none;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          padding: 7px 10px;
          border-radius: 10px;
          background: rgba(239, 246, 255, 0.9);
          border: 1px solid rgba(59, 130, 246, 0.24);
          color: #1e40af;
          font-size: 11px;
          line-height: 1.4;
        }
        .update-banner.show { display: flex; }
        .update-banner-text {
          display: flex;
          flex-direction: column;
          gap: 1px;
          min-width: 0;
        }
        .update-banner-text strong { font-size: 11.5px; font-weight: 600; }
        .update-banner-actions {
          display: flex;
          align-items: center;
          gap: 5px;
          flex-shrink: 0;
        }
        .update-link {
          display: inline-flex;
          align-items: center;
          height: 24px;
          padding: 0 7px;
          border-radius: 7px;
          border: 1px solid rgba(37, 99, 235, 0.22);
          background: rgba(255, 255, 255, 0.85);
          color: #1d4ed8;
          font-size: 11px;
          text-decoration: none;
          cursor: pointer;
        }
        .update-link:hover { background: #ffffff; border-color: rgba(37, 99, 235, 0.42); }
        .update-dismiss {
          width: 22px;
          height: 22px;
          border: none;
          border-radius: 6px;
          background: transparent;
          color: inherit;
          opacity: 0.7;
          cursor: pointer;
          font-size: 14px;
          line-height: 1;
          padding: 0;
        }
        .update-dismiss:hover { opacity: 1; background: rgba(37, 99, 235, 0.1); }
        .panel.dark .update-banner {
          background: rgba(30, 58, 138, 0.36);
          border-color: rgba(96, 165, 250, 0.32);
          color: #bfdbfe;
        }
        .panel.dark .update-link {
          background: rgba(15, 23, 42, 0.72);
          border-color: rgba(96, 165, 250, 0.3);
          color: #93c5fd;
        }
        .panel.dark .update-link:hover { background: rgba(30, 41, 59, 0.92); }
        .card.hidden-card:hover .card-badge.restore {
          background: rgba(22, 163, 74, 0.94);
        }
        .panel.dark .rec-confirm {
          background: rgba(69, 10, 10, 0.65);
          border-color: rgba(248, 113, 113, 0.35);
          color: #fecaca;
        }
        .ub-style-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 7px;
        }
        .ub-style-btn {
          display: flex;
          flex-direction: column;
          align-items: flex-start;
          gap: 2px;
          padding: 7px 8px;
          border-radius: 9px;
          border: 1px solid rgba(15, 23, 42, 0.09);
          background: rgba(255, 255, 255, 0.72);
          color: #334155;
          cursor: pointer;
          text-align: left;
          transition: border-color 0.14s ease, background 0.14s ease, box-shadow 0.14s ease;
        }
        .ub-style-btn:hover {
          background: #ffffff;
          border-color: rgba(37, 99, 235, 0.35);
        }
        .ub-style-btn.active {
          border-color: #2563eb;
          background: rgba(239, 246, 255, 0.92);
          color: #1e40af;
          box-shadow: 0 2px 8px rgba(37, 99, 235, 0.12);
        }
        .ub-style-name {
          font-size: 11.5px;
          font-weight: 600;
        }
        .ub-style-desc {
          font-size: 10px;
          color: #64748b;
          line-height: 1.35;
        }
        .ub-style-btn.active .ub-style-desc {
          color: #3b82f6;
        }
        .ub-group-label {
          font-size: 11px;
          font-weight: 600;
          color: #64748b;
          margin-top: 2px;
        }
        .ub-chip-grid {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
        }
        .ub-chip {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          height: 26px;
          padding: 0 9px;
          border-radius: 999px;
          border: 1px solid rgba(15, 23, 42, 0.10);
          background: rgba(255, 255, 255, 0.72);
          color: #475569;
          font-size: 11.2px;
          font-weight: 500;
          cursor: pointer;
          transition: all 0.14s ease;
        }
        .ub-chip:hover {
          background: #ffffff;
          border-color: rgba(37, 99, 235, 0.35);
        }
        .ub-chip.on {
          border-color: rgba(37, 99, 235, 0.42);
          background: rgba(239, 246, 255, 0.94);
          color: #1d4ed8;
        }
        .ub-chip-dot {
          width: 6px;
          height: 6px;
          border-radius: 50%;
          background: #cbd5e1;
          transition: background 0.14s ease;
        }
        .ub-chip.on .ub-chip-dot {
          background: #2563eb;
        }
        .ub-status-pill {
          display: inline-flex;
          align-items: center;
          height: 20px;
          padding: 0 7px;
          border-radius: 999px;
          font-size: 10.5px;
          font-weight: 600;
          background: rgba(16, 185, 129, 0.12);
          color: #047857;
        }
        .ub-status-pill.warn {
          background: rgba(245, 158, 11, 0.14);
          color: #b45309;
        }
        .ub-status-pill.info {
          background: rgba(99, 102, 241, 0.13);
          color: #4338ca;
        }
        .panel.dark .ub-style-btn,
        .panel.dark .ub-chip {
          background: rgba(255, 255, 255, 0.075);
          border-color: rgba(255, 255, 255, 0.11);
          color: #cbd5e1;
        }
        .panel.dark .ub-style-btn:hover,
        .panel.dark .ub-chip:hover {
          background: rgba(255, 255, 255, 0.14);
          border-color: rgba(96, 165, 250, 0.45);
        }
        .panel.dark .ub-style-btn.active,
        .panel.dark .ub-chip.on {
          background: rgba(30, 58, 138, 0.48);
          border-color: #60a5fa;
          color: #bfdbfe;
        }
        .panel.dark .ub-style-desc,
        .panel.dark .ub-group-label {
          color: #94a3b8;
        }
        .panel.dark .ub-style-btn.active .ub-style-desc {
          color: #93c5fd;
        }
        .panel.dark .ub-chip-dot {
          background: #475569;
        }
        .panel.dark .ub-chip.on .ub-chip-dot {
          background: #60a5fa;
        }
        .panel.dark .ub-status-pill {
          background: rgba(16, 185, 129, 0.18);
          color: #6ee7b7;
        }
        .panel.dark .ub-status-pill.warn {
          background: rgba(245, 158, 11, 0.20);
          color: #fcd34d;
        }
        .panel.dark .ub-status-pill.info {
          background: rgba(99, 102, 241, 0.22);
          color: #c7d2fe;
        }
      </style>

      <button class="trigger" id="triggerBtn" type="button" aria-controls="panel" aria-expanded="false" title="壁纸与玻璃外观">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
          <rect x="3" y="4" width="18" height="16" rx="3.5"></rect>
          <circle cx="8.5" cy="9.5" r="1.4"></circle>
          <path d="M21 15l-4.5-4.5a1.5 1.5 0 0 0-2.1 0L6 19"></path>
        </svg>
      </button>

      <div class="panel" id="panel">
        <div class="head">
          <div class="title-wrap">
            <span class="title">壁纸与磨砂玻璃</span>
            <span class="meta" id="metaLine"></span>
          </div>
          <div class="head-actions">
            <button class="icon-btn" id="pauseBtn" type="button" title="暂停/播放动态背景">暂停</button>
            <button class="switch" id="enableSwitch" type="button" role="switch" aria-checked="true" aria-label="启用或关闭壁纸" title="启用/关闭壁纸"></button>
            <button class="icon-btn round" id="closeBtn" type="button" aria-label="收起壁纸面板" title="收起">×</button>
          </div>
        </div>

        <div class="toolbar">
          <div class="tabs" id="tabs">
            <button class="tab active" data-tab="all" type="button">全部</button>
            <button class="tab" data-tab="video" type="button">视频</button>
            <button class="tab" data-tab="scene" type="button">场景</button>
            <button class="tab" data-tab="hidden" id="hiddenTabBtn" type="button">已隐藏</button>
            <button class="tab" data-tab="usage" type="button">状态条</button>
            <button class="tab" data-tab="splash" type="button">启动</button>
          </div>
          <div class="search-row" id="searchRow">
            <input class="search" id="searchInput" type="text" placeholder="搜索壁纸名称..." />
            <button class="icon-btn" id="openCustomBtn" title="打开自定义壁纸目录">目录</button>
            <button class="icon-btn" id="refreshBtn" title="重新扫描壁纸">刷新</button>
          </div>
          <div class="scope-row" id="scopeRow">
            <div class="scope-top">
              <span>创意工坊来源</span>
              <div class="pill-group" id="scopePills">
                <button class="pill-btn" data-scope="current-account" type="button" title="仅显示当前登录 Steam 账号订阅的壁纸（含本机常用壁纸自动补回）">当前账号</button>
                <button class="pill-btn" data-scope="installed" type="button" title="显示本机 Steam 库已安装的全部有效壁纸（仍过滤取消订阅残留与损坏目录）">本机已安装</button>
                <button class="pill-btn" data-scope="custom-only" type="button" title="只显示 custom-wallpapers 目录里的本地壁纸">仅自定义</button>
              </div>
            </div>
            <div class="scope-meta" id="scopeMeta">
              <span class="scope-meta-text" id="scopeMetaText">正在读取壁纸库...</span>
              <button class="link-btn" id="restoreHiddenBtn" type="button" style="display:none;">管理已隐藏</button>
            </div>
          </div>
          <div class="filter-row" id="filterRow">
            <div class="filter-left">
              <span title="也隐藏无法确认来源分级的旧录制">隐藏成人/敏感内容</span>
              <span class="filter-badge" id="adultBadge">安全过滤</span>
            </div>
            <button class="switch" id="hideAdultSwitch" type="button" role="switch" aria-checked="true" aria-label="隐藏成人或敏感内容" title="切换是否隐藏 Mature / Questionable 内容"></button>
          </div>
          <div class="update-banner" id="updateBanner"></div>
          <div class="rec-banner" id="recBanner"></div>
          <div class="timevar-bar" id="timevarBar"></div>
        </div>

        <div class="body" id="bodyArea"></div>

        <div class="footer" id="footerArea">
          <div class="slider-head" id="slidersToggle">
            <div class="slider-head-left">
              <span>玻璃外观</span>
              <div class="pill-group" id="themePills" title="切换浅色/深色玻璃适配模式">
                <button class="pill-btn" data-theme="auto" type="button">自动</button>
                <button class="pill-btn" data-theme="light" type="button">浅色</button>
                <button class="pill-btn" data-theme="dark" type="button">深色</button>
              </div>
            </div>
            <div class="slider-head-right">
              <button class="icon-btn" id="advSlidersBtn" type="button">更多</button>
              <button class="icon-btn" id="resetLookBtn" type="button">恢复默认</button>
            </div>
          </div>
          <div class="preset-row">
            <div class="preset-left">
              <span>观感预设</span>
              <div class="pill-group" id="presetPills" title="一键切换背景通透度与阅读护眼强度">
                <button class="pill-btn" data-preset="vivid" type="button" title="低遮罩高鲜艳，适合素雅壁纸或通透党">通透</button>
                <button class="pill-btn" data-preset="balanced" type="button" title="默认均衡观感">均衡</button>
                <button class="pill-btn" data-preset="eyecare" type="button" title="轻度柔光 + 柔和正文底板 + 微量背景柔焦，兼顾清晰与护眼">护眼</button>
              </div>
            </div>
            <button class="smart-chip" id="smartEyeBtn" type="button" aria-pressed="true" title="自动识别花壁纸并轻度柔和文字区（不自动模糊壁纸）；手动拖动滑块即接管">
              <span class="smart-dot"></span>
              <span id="smartEyeText">智能护眼</span>
            </button>
          </div>
          <div class="sliders-grid" id="slidersGrid">
            <div class="slider-item">
              <div class="slider-label"><span id="lblVeil">柔光遮罩</span><span id="valVeil">36%</span></div>
              <input id="rngVeil" type="range" min="0" max="0.85" step="0.02" />
            </div>
            <div class="slider-item">
              <div class="slider-label"><span>侧边栏蒙版</span><span id="valSidebar">0%</span></div>
              <input id="rngSidebar" type="range" min="0" max="0.92" step="0.02" />
            </div>
            <div class="slider-item">
              <div class="slider-label"><span>输入框通透</span><span id="valInput">56%</span></div>
              <input id="rngInput" type="range" min="0.2" max="0.95" step="0.02" />
            </div>
            <div class="slider-item">
              <div class="slider-label"><span>毛玻璃模糊</span><span id="valBlur">14px</span></div>
              <input id="rngBlur" type="range" min="0" max="28" step="1" />
            </div>
          </div>
          <div class="sliders-advanced" id="slidersAdvanced">
            <div class="slider-item">
              <div class="slider-label"><span>背景柔焦</span><span id="valBgBlur">0px</span></div>
              <input id="rngBgBlur" type="range" min="0" max="12" step="0.5" />
            </div>
            <div class="slider-item">
              <div class="slider-label"><span>浮层/代码底色</span><span id="valContent">86%</span></div>
              <input id="rngContent" type="range" min="0.45" max="0.98" step="0.02" />
            </div>
            <div class="slider-item">
              <div class="slider-label"><span>壁纸亮度</span><span id="valBrightness">104%</span></div>
              <input id="rngBrightness" type="range" min="0.5" max="1.45" step="0.02" />
            </div>
            <div class="slider-item">
              <div class="slider-label"><span>壁纸饱和度</span><span id="valSaturation">105%</span></div>
              <input id="rngSaturation" type="range" min="0.4" max="1.6" step="0.05" />
            </div>
          </div>
        </div>
      </div>
    `;

    refs = {
      triggerBtn: shadow.getElementById('triggerBtn'),
      panel: shadow.getElementById('panel'),
      metaLine: shadow.getElementById('metaLine'),
      pauseBtn: shadow.getElementById('pauseBtn'),
      enableSwitch: shadow.getElementById('enableSwitch'),
      closeBtn: shadow.getElementById('closeBtn'),
      tabs: shadow.getElementById('tabs'),
      hiddenTabBtn: shadow.getElementById('hiddenTabBtn'),
      searchRow: shadow.getElementById('searchRow'),
      scopeRow: shadow.getElementById('scopeRow'),
      scopePills: shadow.getElementById('scopePills'),
      scopeMetaText: shadow.getElementById('scopeMetaText'),
      restoreHiddenBtn: shadow.getElementById('restoreHiddenBtn'),
      filterRow: shadow.getElementById('filterRow'),
      adultBadge: shadow.getElementById('adultBadge'),
      hideAdultSwitch: shadow.getElementById('hideAdultSwitch'),
      updateBanner: shadow.getElementById('updateBanner'),
      recBanner: shadow.getElementById('recBanner'),
      timevarBar: shadow.getElementById('timevarBar'),
      searchInput: shadow.getElementById('searchInput'),
      openCustomBtn: shadow.getElementById('openCustomBtn'),
      refreshBtn: shadow.getElementById('refreshBtn'),
      bodyArea: shadow.getElementById('bodyArea'),
      footerArea: shadow.getElementById('footerArea'),
      themePills: shadow.getElementById('themePills'),
      presetPills: shadow.getElementById('presetPills'),
      smartEyeBtn: shadow.getElementById('smartEyeBtn'),
      smartEyeText: shadow.getElementById('smartEyeText'),
      advSlidersBtn: shadow.getElementById('advSlidersBtn'),
      slidersAdvanced: shadow.getElementById('slidersAdvanced'),
      resetLookBtn: shadow.getElementById('resetLookBtn'),
      lblVeil: shadow.getElementById('lblVeil'),
      rngVeil: shadow.getElementById('rngVeil'),
      rngSidebar: shadow.getElementById('rngSidebar'),
      rngInput: shadow.getElementById('rngInput'),
      rngBlur: shadow.getElementById('rngBlur'),
      rngBgBlur: shadow.getElementById('rngBgBlur'),
      rngContent: shadow.getElementById('rngContent'),
      rngBrightness: shadow.getElementById('rngBrightness'),
      rngSaturation: shadow.getElementById('rngSaturation'),
      valVeil: shadow.getElementById('valVeil'),
      valSidebar: shadow.getElementById('valSidebar'),
      valInput: shadow.getElementById('valInput'),
      valBlur: shadow.getElementById('valBlur'),
      valBgBlur: shadow.getElementById('valBgBlur'),
      valContent: shadow.getElementById('valContent'),
      valBrightness: shadow.getElementById('valBrightness'),
      valSaturation: shadow.getElementById('valSaturation'),
    };

    syncHostThemeClass();
    positionTriggerAndPanel();
    bindUiEvents();
    syncUiControls();
    renderMetaLine();
    renderScopeBar();
    renderGrid();
  }

  function syncFloatingTriggerVisibility() {
    if (!refs.triggerBtn) return;
    const ub = { ...DEFAULT_USAGE_BAR, ...(state.config.usageBar || {}) };
    const barMounted = document.documentElement.classList.contains('agy-ub-mounted');
    const shouldHide = Boolean(ub.enabled && ub.hideFloatingButton && barMounted);
    refs.triggerBtn.style.display = shouldHide ? 'none' : 'flex';
  }

  function positionTriggerAndPanel() {
    if (!refs.triggerBtn || !refs.panel) return;
    syncFloatingTriggerVisibility();
    const pos = state.config.buttonPos || { right: 18, bottom: 18 };
    const right = Math.max(8, Math.min(window.innerWidth - 52, Number(pos.right) || 18));
    const bottom = Math.max(8, Math.min(window.innerHeight - 52, Number(pos.bottom) || 18));

    refs.triggerBtn.style.right = `${right}px`;
    refs.triggerBtn.style.bottom = `${bottom}px`;

    const triggerHidden = refs.triggerBtn.style.display === 'none';
    const panelRight = triggerHidden
      ? Math.max(14, Math.min(window.innerWidth - 438, 18))
      : Math.max(12, Math.min(window.innerWidth - 438, right));
    const spaceAbove = window.innerHeight - bottom - 46;
    if (triggerHidden) {
      refs.panel.style.right = `${panelRight}px`;
      refs.panel.style.bottom = '18px';
      refs.panel.style.top = 'auto';
    } else if (spaceAbove >= 320 || bottom < window.innerHeight * 0.5) {
      refs.panel.style.right = `${panelRight}px`;
      refs.panel.style.bottom = `${bottom + 44}px`;
      refs.panel.style.top = 'auto';
    } else {
      refs.panel.style.right = `${panelRight}px`;
      refs.panel.style.top = `${Math.max(12, window.innerHeight - bottom + 10)}px`;
      refs.panel.style.bottom = 'auto';
    }
  }

  function bindUiEvents() {
    // Draggable trigger button (click toggles panel, drag moves corner)
    let dragging = false;
    let moved = false;
    let startX = 0;
    let startY = 0;
    let startRight = 18;
    let startBottom = 18;

    refs.triggerBtn.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      dragging = true;
      moved = false;
      startX = e.clientX;
      startY = e.clientY;
      const pos = state.config.buttonPos || { right: 18, bottom: 18 };
      startRight = Number(pos.right) || 18;
      startBottom = Number(pos.bottom) || 18;
      refs.triggerBtn.setPointerCapture(e.pointerId);
    });

    refs.triggerBtn.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) moved = true;
      if (!moved) return;
      state.config.buttonPos = {
        right: Math.max(8, Math.min(window.innerWidth - 52, Math.round(startRight - dx))),
        bottom: Math.max(8, Math.min(window.innerHeight - 52, Math.round(startBottom - dy))),
      };
      positionTriggerAndPanel();
    });

    refs.triggerBtn.addEventListener('pointerup', (e) => {
      if (!dragging) return;
      dragging = false;
      try { refs.triggerBtn.releasePointerCapture(e.pointerId); } catch {}
      if (moved) {
        savePatch({ buttonPos: state.config.buttonPos }, true);
      }
    });
    refs.triggerBtn.addEventListener('pointercancel', () => { dragging = false; moved = false; });
    refs.triggerBtn.addEventListener('click', (event) => {
      if (!moved || event.detail === 0) togglePanel();
      moved = false;
    });

    refs.closeBtn.addEventListener('click', () => togglePanel(false));

    refs.enableSwitch.addEventListener('click', () => {
      savePatch({ enabled: !state.config.enabled }, true);
    });

    refs.hideAdultSwitch.addEventListener('click', async () => {
      const ok = await savePatch({ hideAdult: !state.config.hideAdult }, true);
      if (ok) await loadWallpapers(false);
    });

    refs.pauseBtn.addEventListener('click', () => {
      savePatch({ paused: !state.config.paused }, true);
    });

    const switchTab = (rawTab) => {
      if (!rawTab) return;
      const nextTab = rawTab === 'custom' ? 'all' : rawTab;
      if (state.activeTab !== nextTab) {
        state.pendingSceneId = '';
      }
      state.activeTab = nextTab;
      for (const t of refs.tabs.querySelectorAll('.tab')) {
        t.classList.toggle('active', t.dataset.tab === nextTab);
      }
      const isSplash = state.activeTab === 'splash';
      const isUsage = state.activeTab === 'usage';
      const isHidden = state.activeTab === 'hidden';
      if (!isUsage && usageTabPollTimer) {
        clearInterval(usageTabPollTimer);
        usageTabPollTimer = null;
      }
      refs.searchRow.style.display = (isSplash || isUsage) ? 'none' : 'flex';
      if (refs.scopeRow) refs.scopeRow.style.display = (isSplash || isUsage || isHidden) ? 'none' : 'flex';
      refs.filterRow.style.display = (isSplash || isUsage || isHidden) ? 'none' : 'flex';
      refs.footerArea.style.display = isSplash ? 'none' : 'flex';
      if (isSplash) {
        loadSplash();
        loadGuard();
      } else if (isUsage) {
        renderUsageTab();
        loadUsageStatus(false);
      } else {
        renderGrid();
      }
    };

    window.__AGY_WP_OPEN_TAB__ = (tabName) => {
      togglePanel(true);
      switchTab(tabName || 'usage');
    };
    window.__AGY_WP_TOGGLE_PANEL__ = () => {
      togglePanel();
    };
    window.__AGY_WP_SYNC_TRIGGER__ = () => {
      positionTriggerAndPanel();
    };

    refs.tabs.addEventListener('click', (e) => {
      const btn = e.target.closest('.tab');
      if (!btn) return;
      switchTab(btn.dataset.tab);
    });

    if (refs.scopePills) {
      refs.scopePills.addEventListener('click', async (e) => {
        const btn = e.target.closest('.pill-btn');
        if (!btn || !btn.dataset.scope) return;
        const nextScope = btn.dataset.scope;
        if (nextScope === state.config.workshopScope) return;
        const ok = await savePatch({ workshopScope: nextScope }, true);
        if (ok) await loadWallpapers(false);
      });
    }

    if (refs.restoreHiddenBtn) {
      refs.restoreHiddenBtn.addEventListener('click', () => {
        switchTab('hidden');
      });
    }

    if (refs.themePills) {
      refs.themePills.addEventListener('click', (e) => {
        const btn = e.target.closest('.pill-btn');
        if (!btn || !btn.dataset.theme) return;
        savePatch({ themeMode: btn.dataset.theme }, true);
      });
    }

    if (refs.presetPills) {
      refs.presetPills.addEventListener('click', (e) => {
        const btn = e.target.closest('.pill-btn');
        if (!btn || !btn.dataset.preset) return;
        const preset = LOOK_PRESETS[btn.dataset.preset];
        if (!preset) return;
        savePatch({ ...preset }, true);
      });
    }

    if (refs.smartEyeBtn) {
      refs.smartEyeBtn.addEventListener('click', () => {
        const nextOn = state.config.smartReadability === false;
        savePatch({ smartReadability: nextOn }, true);
      });
    }

    if (refs.advSlidersBtn && refs.slidersAdvanced) {
      refs.advSlidersBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        state.advancedSlidersOpen = !state.advancedSlidersOpen;
        refs.slidersAdvanced.classList.toggle('open', state.advancedSlidersOpen);
        refs.advSlidersBtn.textContent = state.advancedSlidersOpen ? '收起' : '更多';
      });
    }

    refs.searchInput.addEventListener('input', () => {
      state.search = refs.searchInput.value.trim().toLowerCase();
      renderGrid();
    });

    refs.openCustomBtn.addEventListener('click', () => {
      fetch(`${SERVER_URL}/api/open-folder`, {
        method: 'POST',
        headers: apiHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ target: 'custom' }),
      }).catch(() => {});
    });

    refs.refreshBtn.addEventListener('click', () => loadWallpapers(true));

    refs.resetLookBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      savePatch({
        themeMode: DEFAULT_UI.themeMode,
        veilOpacity: DEFAULT_UI.veilOpacity,
        sidebarOpacity: DEFAULT_UI.sidebarOpacity,
        inputOpacity: DEFAULT_UI.inputOpacity,
        contentOpacity: DEFAULT_UI.contentOpacity,
        blurPx: DEFAULT_UI.blurPx,
        bgBlurPx: DEFAULT_UI.bgBlurPx,
        brightness: DEFAULT_UI.brightness,
        saturation: DEFAULT_UI.saturation,
        smartReadability: DEFAULT_UI.smartReadability,
      }, true);
    });

    const buildSliderPatch = (key, val) => {
      if (state.config.smartReadability === false) {
        return { [key]: val };
      }
      const eff = computeEffectiveLook(state.config);
      if (eff.smartApplied) {
        return {
          veilOpacity: eff.veilOpacity,
          sidebarOpacity: eff.sidebarOpacity,
          bgBlurPx: eff.bgBlurPx,
          saturation: eff.saturation,
          smartReadability: false,
          [key]: val,
        };
      }
      return { smartReadability: false, [key]: val };
    };

    const bindSlider = (el, key) => {
      if (!el) return;
      el.addEventListener('input', () => {
        savePatch(buildSliderPatch(key, Number(el.value)), false);
      });
      el.addEventListener('change', () => {
        savePatch(buildSliderPatch(key, Number(el.value)), true);
      });
    };
    bindSlider(refs.rngVeil, 'veilOpacity');
    bindSlider(refs.rngSidebar, 'sidebarOpacity');
    bindSlider(refs.rngInput, 'inputOpacity');
    bindSlider(refs.rngBlur, 'blurPx');
    bindSlider(refs.rngBgBlur, 'bgBlurPx');
    bindSlider(refs.rngContent, 'contentOpacity');
    bindSlider(refs.rngBrightness, 'brightness');
    bindSlider(refs.rngSaturation, 'saturation');

    onWindowResizePanel = () => positionTriggerAndPanel();
    onDocumentKeydown = (e) => {
      if (e.key === 'Escape' && state.panelOpen) {
        togglePanel(false);
      }
    };
    onDocumentPointerDown = (e) => {
      if (!state.panelOpen || !refs.panel) return;
      const path = typeof e.composedPath === 'function' ? e.composedPath() : [e.target];
      if (path.includes(refs.panel) || (refs.triggerBtn && path.includes(refs.triggerBtn))) {
        return;
      }
      togglePanel(false, { skipFocusRestore: true });
    };
    window.addEventListener('resize', onWindowResizePanel, { passive: true });
    document.addEventListener('keydown', onDocumentKeydown);
    document.addEventListener('pointerdown', onDocumentPointerDown, true);
  }

  function togglePanel(force, opts) {
    const wasOpen = state.panelOpen;
    state.panelOpen = typeof force === 'boolean' ? force : !state.panelOpen;
    refs.panel.classList.toggle('open', state.panelOpen);
    refs.triggerBtn.classList.toggle('active', state.panelOpen);
    refs.triggerBtn.setAttribute('aria-expanded', String(state.panelOpen));
    if (wasOpen && !state.panelOpen) {
      if (usageTabPollTimer) {
        clearInterval(usageTabPollTimer);
        usageTabPollTimer = null;
      }
      if (!(opts && opts.skipFocusRestore) && refs.triggerBtn.style.display !== 'none') {
        refs.triggerBtn.focus();
      }
    }
    if (state.panelOpen) {
      syncHostThemeClass();
      positionTriggerAndPanel();
      loadWallpapers(false);
      if (state.activeTab === 'splash') {
        loadSplash();
        loadGuard();
      } else if (state.activeTab === 'usage') {
        renderUsageTab();
        loadUsageStatus(false);
      }
      pollSceneStatus();
      checkAppUpdate();
    }
  }

  function syncUiControls() {
    if (!refs.enableSwitch) return;
    const c = state.config;
    refs.enableSwitch.classList.toggle('on', Boolean(c.enabled));
    refs.enableSwitch.setAttribute('aria-checked', String(Boolean(c.enabled)));
    if (refs.hideAdultSwitch) {
      refs.hideAdultSwitch.classList.toggle('on', Boolean(c.hideAdult));
      refs.hideAdultSwitch.setAttribute('aria-checked', String(Boolean(c.hideAdult)));
    }
    const selected = resolveSelectedWallpaper();
    const canPause = c.enabled && (selected?.kind === 'video' || selected?.kind === 'timevar') && selected.ext !== '.gif';
    refs.pauseBtn.disabled = !canPause;
    refs.pauseBtn.textContent = canPause && c.paused ? '播放' : '暂停';
    refs.pauseBtn.title = canPause ? '暂停/播放动态背景' : '可暂停视频和全天候视频壁纸';
    if (refs.lblVeil) {
      refs.lblVeil.textContent = state.effectiveTheme === 'dark' ? '暗色柔光' : '浅白柔光';
    }
    const eff = computeEffectiveLook(c);
    refs.rngVeil.value = String(eff.veilOpacity);
    refs.rngSidebar.value = String(eff.sidebarOpacity);
    refs.rngInput.value = String(c.inputOpacity);
    refs.rngBlur.value = String(c.blurPx);
    refs.valVeil.textContent = `${Math.round(eff.veilOpacity * 100)}%`;
    refs.valSidebar.textContent = `${Math.round(eff.sidebarOpacity * 100)}%`;
    refs.valInput.textContent = `${Math.round(c.inputOpacity * 100)}%`;
    refs.valBlur.textContent = `${Math.round(c.blurPx)}px`;
    if (refs.rngBgBlur) {
      refs.rngBgBlur.value = String(eff.bgBlurPx);
      refs.valBgBlur.textContent = `${eff.bgBlurPx}px`;
    }
    if (refs.rngContent) {
      refs.rngContent.value = String(c.contentOpacity ?? DEFAULT_UI.contentOpacity);
      refs.valContent.textContent = `${Math.round((c.contentOpacity ?? DEFAULT_UI.contentOpacity) * 100)}%`;
    }
    if (refs.rngBrightness) {
      refs.rngBrightness.value = String(eff.brightness);
      refs.valBrightness.textContent = `${Math.round(eff.brightness * 100)}%`;
    }
    if (refs.rngSaturation) {
      refs.rngSaturation.value = String(eff.saturation);
      refs.valSaturation.textContent = `${Math.round(eff.saturation * 100)}%`;
    }

    if (refs.presetPills) {
      const activePreset = detectActivePreset(c);
      for (const btn of refs.presetPills.querySelectorAll('.pill-btn')) {
        btn.classList.toggle('active', btn.dataset.preset === activePreset);
      }
    }
    if (refs.smartEyeBtn && refs.smartEyeText) {
      const smartOn = c.smartReadability !== false;
      const boosted = Boolean(smartOn && eff.smartApplied);
      refs.smartEyeBtn.classList.toggle('on', smartOn && !boosted);
      refs.smartEyeBtn.classList.toggle('boosted', boosted);
      refs.smartEyeBtn.setAttribute('aria-pressed', String(smartOn));
      if (!smartOn) {
        refs.smartEyeText.textContent = '智能护眼';
        refs.smartEyeBtn.title = '开启后自动识别花/高反差壁纸并柔和文字区；手动拖动滑块即接管';
      } else if (boosted) {
        const pct = Math.round((eff.busyScore || 0) * 100);
        const notes = [];
        if (eff.deltaVeil > 0) notes.push(`柔光 +${Math.round(eff.deltaVeil * 100)}%`);
        if (eff.deltaBgBlur > 0) notes.push(`柔焦 +${eff.deltaBgBlur}px`);
        if (eff.deltaSat < 0) notes.push(`饱和 ${Math.round(eff.deltaSat * 100)}%`);
        refs.smartEyeText.textContent = '智能 · 已柔和';
        refs.smartEyeBtn.title = `检测到画面较复杂（复杂度 ${pct}%），已自动补偿（${notes.join(' / ') || '正文柔光底板'}）；手动拖动滑块即可接管`;
      } else if (eff.busyScore !== null) {
        refs.smartEyeText.textContent = '智能 · 清爽';
        refs.smartEyeBtn.title = `当前壁纸画面清爽（复杂度 ${Math.round(eff.busyScore * 100)}%），保持原画通透；切到花壁纸时会自动柔和文字区`;
      } else {
        refs.smartEyeText.textContent = '智能护眼';
        refs.smartEyeBtn.title = '已开启智能护眼：切到细节复杂或高反差壁纸时会自动柔和文字区';
      }
    }

    if (refs.themePills) {
      const tm = c.themeMode || 'auto';
      for (const btn of refs.themePills.querySelectorAll('.pill-btn')) {
        btn.classList.toggle('active', btn.dataset.theme === tm);
      }
    }
    if (refs.scopePills) {
      const sc = c.workshopScope || 'current-account';
      for (const btn of refs.scopePills.querySelectorAll('.pill-btn')) {
        btn.classList.toggle('active', btn.dataset.scope === sc);
      }
    }

    // Update active ring in grid
    const cards = refs.bodyArea ? refs.bodyArea.querySelectorAll('.card[data-id]') : [];
    for (const card of cards) {
      const targetId = card.dataset.applyId || card.dataset.id;
      card.classList.toggle('active', targetId === (c.selectedId || ''));
    }
    renderScopeBar();
    renderTimevarBar();
    renderUpdateBanner();
    positionTriggerAndPanel();
  }

  async function copyUpdatePrompt(text) {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {}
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
    } catch {
      return false;
    }
  }

  function renderUpdateBanner() {
    if (!refs.updateBanner || !refs.triggerBtn) return;
    const u = state.updateInfo;
    const latest = u && typeof u.latestVersion === 'string' ? u.latestVersion : '';
    const shouldShow = Boolean(
      state.config.checkUpdates !== false &&
      u &&
      u.hasUpdate &&
      latest &&
      latest !== (state.config.dismissedUpdateVersion || '')
    );
    refs.triggerBtn.classList.toggle('has-update', shouldShow);
    window.__AGY_WP_HAS_UPDATE__ = shouldShow;
    try { window.__AGY_USAGE_BAR_APPLY__?.(state.config); } catch {}
    refs.updateBanner.classList.toggle('show', shouldShow);
    if (!shouldShow) {
      refs.updateBanner.innerHTML = '';
      return;
    }
    const curVer = u.currentVersion || APP_VERSION;
    const safeUrl = (typeof u.releaseUrl === 'string' && u.releaseUrl.startsWith('https://github.com/memory-echo/antigravity-wallpaper/'))
      ? u.releaseUrl
      : 'https://github.com/memory-echo/antigravity-wallpaper/releases/latest';
    refs.updateBanner.innerHTML = `
      <div class="update-banner-text">
        <strong>发现新版本 v${escapeHtml(latest)}</strong>
        <span>当前 v${escapeHtml(curVer)} · 修复与优化已发布</span>
      </div>
      <div class="update-banner-actions">
        <button class="update-link" id="copyUpdateBtn" type="button" title="复制给 AI Agent 一键无损更新">复制更新指令</button>
        <a class="update-link" id="viewReleaseLink" href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer">查看</a>
        <button class="update-dismiss" id="dismissUpdateBtn" type="button" aria-label="忽略此版本更新提示" title="忽略此版本">×</button>
      </div>
    `;
    const copyBtn = shadow.getElementById('copyUpdateBtn');
    if (copyBtn) {
      copyBtn.addEventListener('click', async () => {
        const promptText = `帮我把本机的 antigravity-wallpaper 更新到最新版 v${latest}（按仓库 AGENTS.md 流程无损更新）`;
        const ok = await copyUpdatePrompt(promptText);
        copyBtn.textContent = ok ? '已复制，发给 AI' : '请查看发布页';
        setTimeout(() => {
          if (!disposed && copyBtn.isConnected) copyBtn.textContent = '复制更新指令';
        }, 2200);
      });
    }
    const dismissBtn = shadow.getElementById('dismissUpdateBtn');
    if (dismissBtn) {
      dismissBtn.addEventListener('click', () => {
        savePatch({ dismissedUpdateVersion: latest }, true);
      });
    }
  }

  function isRecordedSceneOutput(item) {
    return Boolean(item && item.source === 'custom' && item.workshopId);
  }

  function dedupScenePairs(list) {
    const ids = new Set(list.map((w) => w.id));
    return list.filter((w) => !(w.kind === 'scene' && w.recordedId && ids.has(w.recordedId)));
  }

  function getLinkedWallpaperIds(item) {
    if (!item || !item.id) return [];
    const ids = new Set([item.id]);
    if (item.kind === 'scene' && item.recordedId) {
      ids.add(item.recordedId);
    }
    const allKnown = [...state.wallpapers, ...state.hiddenWallpapers];
    for (const w of allKnown) {
      if (w.kind === 'scene' && w.recordedId === item.id) {
        ids.add(w.id);
      }
      if (isRecordedSceneOutput(item) && w.kind === 'scene' && w.workshopId && w.workshopId === item.workshopId) {
        ids.add(w.id);
      }
      if (item.kind === 'scene' && item.workshopId && isRecordedSceneOutput(w) && w.workshopId === item.workshopId) {
        ids.add(w.id);
      }
    }
    return [...ids];
  }

  function renderScopeBar() {
    if (!refs.scopeMetaText) return;
    const info = state.scanInfo;
    const scope = state.config.workshopScope || 'current-account';
    const hiddenByUser = dedupScenePairs(state.hiddenWallpapers.filter(allowedByContentFilter)).length;

    if (refs.hiddenTabBtn) {
      refs.hiddenTabBtn.textContent = hiddenByUser > 0 ? `已隐藏 ${hiddenByUser}` : '已隐藏';
    }

    if (refs.restoreHiddenBtn) {
      if (hiddenByUser > 0) {
        refs.restoreHiddenBtn.style.display = 'inline';
        refs.restoreHiddenBtn.textContent = `查看已隐藏(${hiddenByUser})`;
      } else {
        refs.restoreHiddenBtn.style.display = 'none';
      }
    }

    if (scope === 'custom-only') {
      refs.scopeMetaText.textContent = '当前仅显示 custom-wallpapers/ 目录';
      refs.scopeMetaText.title = '已关闭 Steam 创意工坊扫描，仅加载本地自定义目录';
      return;
    }

    if (!info) {
      refs.scopeMetaText.textContent = '等待扫描本地壁纸库...';
      return;
    }

    const dirs = Array.isArray(info.workshopDirs) ? info.workshopDirs : [];
    if (dirs.length === 0) {
      refs.scopeMetaText.textContent = '未检测到 Steam 创意工坊目录（仍可用本地自定义）';
      refs.scopeMetaText.title = '未在任何盘符检测到 steamapps\\workshop\\content\\431960';
      return;
    }

    const parts = [];
    if (info.effectiveScope === 'current-account' && info.activeSteamAccount) {
      parts.push('当前账号');
    } else if (info.fallbackReason === 'no-active-account') {
      parts.push('未识别登录账号，已回退本机已安装');
    } else if (info.fallbackReason === 'no-acf') {
      parts.push('无 Steam 清单，已扫描目录全部');
    } else if (info.effectiveScope === 'installed') {
      parts.push(`本机已安装（${dirs.length} 个 Steam 库）`);
    }

    const filteredTotal = (info.filteredOtherAccounts || 0) + (info.filteredOrphans || 0);
    if (filteredTotal > 0) {
      parts.push(`已过滤 ${filteredTotal} 项他号/残留`);
    }
    if (info.recoveredFromWeConfig > 0) {
      parts.push(`补回常用 ${info.recoveredFromWeConfig}`);
    }

    refs.scopeMetaText.textContent = parts.join(' · ') || `已扫描 ${dirs.length} 个壁纸目录`;
    refs.scopeMetaText.title = `扫描路径：\n${dirs.join('\n')}`;
  }

  function renderTimevarBar() {
    if (!refs.timevarBar) return;
    const item = resolveSelectedWallpaper();
    if (!item || item.kind !== 'timevar' || !Array.isArray(item.slots) || item.slots.length === 0) {
      refs.timevarBar.className = 'timevar-bar';
      refs.timevarBar.innerHTML = '';
      return;
    }
    const ov = state.config.timeSlotOverride || 'auto';
    const activeSlot = resolveActiveTimeSlot(item);
    const labelText = ov === 'auto'
      ? `全天候自动 · 当前：${activeSlot ? activeSlot.label : ''}`
      : `全天候固定 · ${activeSlot ? activeSlot.label : ''}`;

    refs.timevarBar.className = 'timevar-bar show';
    const pillsHtml = [
      `<button class="tv-pill ${ov === 'auto' ? 'active' : ''}" data-slot="auto" type="button">自动</button>`,
      ...item.slots.map((s) => `<button class="tv-pill ${ov === s.key ? 'active' : ''}" data-slot="${escapeHtml(s.key)}" type="button">${escapeHtml(s.label)}</button>`),
    ].join('');

    refs.timevarBar.innerHTML = `<span>${escapeHtml(labelText)}</span><div class="tv-pills">${pillsHtml}</div>`;
    refs.timevarBar.querySelectorAll('.tv-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        savePatch({ timeSlotOverride: btn.dataset.slot || 'auto' }, true);
      });
    });
  }

  function renderMetaLine() {
    if (!refs.metaLine) return;
    if (state.saveError) {
      refs.metaLine.textContent = '设置尚未保存，请检查壁纸服务后重试。';
    } else if (state.libraryLoaded) {
      const rawList = state.wallpapers.filter(allowedByContentFilter);
      const allCount = dedupScenePairs(rawList).length;
      const recordedIdsCoveredByScene = new Set(
        rawList.filter((w) => w.kind === 'scene' && w.recordedId).map((w) => w.recordedId)
      );
      const videoCount = rawList.filter(
        (w) => !isRecordedSceneOutput(w) && (w.kind === 'video' || w.kind === 'web' || w.kind === 'timevar')
      ).length;
      const sceneCount = rawList.filter(
        (w) => w.kind === 'scene' || (isRecordedSceneOutput(w) && !recordedIdsCoveredByScene.has(w.id))
      ).length;
      const parts = [];
      if (allCount > 0) parts.push(`全部 ${allCount}`);
      if (videoCount > 0) parts.push(`视频 ${videoCount}`);
      if (sceneCount > 0) parts.push(`场景 ${sceneCount}`);
      refs.metaLine.textContent = parts.join(' · ');
    } else {
      const total = state.counts.total || 0;
      const scene = state.counts.scene || 0;
      const parts = [];
      if (total > 0) parts.push(`可用 ${total}`);
      if (scene > 0) parts.push(`场景 ${scene}`);
      refs.metaLine.textContent = parts.join(' · ');
    }
    if (refs.adultBadge) {
      const hide = Boolean(state.config.hideAdult);
      const hidden = state.counts.hiddenAdult || 0;
      refs.adultBadge.textContent = hide
        ? (hidden > 0 ? `已隐藏 ${hidden} 项` : '已开启')
        : '已显示全部';
    }
  }

  function renderSceneBanner() {
    if (!refs.recBanner) return;
    const st = state.sceneStatus || {};
    if (!st.active) {
      state.confirmCancelScene = false;
    }
    const bannerKey = `${st.stage}|${st.id}|${st.resultId}|${st.error}`;
    const shouldShow =
      st.active ||
      ((st.stage === 'done' || st.stage === 'error' || st.stage === 'cancelled') && bannerKey !== state.dismissedBannerKey);

    refs.recBanner.className = 'rec-banner';
    if (!shouldShow) {
      refs.recBanner.innerHTML = '';
      return;
    }

    refs.recBanner.classList.add('show');
    if (st.stage === 'done' && !st.active) refs.recBanner.classList.add('done');
    if (st.stage === 'error' && !st.active) refs.recBanner.classList.add('error');

    const titleText = st.active
      ? `正在录制：${escapeHtml(st.title || '场景壁纸')}（${Math.round(st.progress || 0)}%）`
      : (st.stage === 'done'
        ? `录制完成：${escapeHtml(st.title || '')}`
        : (st.stage === 'cancelled' ? '已中断录制' : '录制失败'));
    const msgText = st.stage === 'error' && st.error ? st.error : (st.message || '');

    const confirmHtml = (st.active && state.confirmCancelScene)
      ? `
      <div class="rec-confirm">
        <div>确认中断当前录制吗？中断后不会保存已录制进度，所有临时文件将自动清理、不留残留垃圾。</div>
        <div class="rec-confirm-actions">
          <button class="icon-btn" id="recKeepGoingBtn" type="button">继续录制</button>
          <button class="danger-btn" id="recConfirmCancelBtn" type="button">确认中断并清理</button>
        </div>
      </div>`
      : '';

    refs.recBanner.innerHTML = `
      <div class="rec-top">
        <strong>${titleText}</strong>
        <button class="icon-btn" id="recBannerBtn" type="button">${st.active ? (state.confirmCancelScene ? '收起确认' : '取消') : '关闭'}</button>
      </div>
      <div class="rec-msg">${escapeHtml(msgText)}</div>
      ${st.active ? `<div class="rec-bar-bg"><div class="rec-bar-fill" style="width:${Math.max(5, Math.min(100, Number(st.progress) || 5))}%"></div></div>` : ''}
      ${confirmHtml}
    `;

    const btn = shadow.getElementById('recBannerBtn');
    if (btn) {
      btn.addEventListener('click', () => {
        if (st.active) {
          state.confirmCancelScene = !state.confirmCancelScene;
          renderSceneBanner();
        } else {
          state.dismissedBannerKey = bannerKey;
          renderSceneBanner();
        }
      });
    }
    const keepBtn = shadow.getElementById('recKeepGoingBtn');
    if (keepBtn) {
      keepBtn.addEventListener('click', () => {
        state.confirmCancelScene = false;
        renderSceneBanner();
      });
    }
    const confirmBtn = shadow.getElementById('recConfirmCancelBtn');
    if (confirmBtn) {
      confirmBtn.addEventListener('click', () => {
        state.confirmCancelScene = false;
        cancelSceneRecording();
      });
    }
  }

  function renderGrid() {
    if (!refs.bodyArea || state.activeTab === 'splash' || state.activeTab === 'usage') return;
    const isAllTab = state.activeTab === 'all';
    const isSceneTab = state.activeTab === 'scene';
    const isHiddenTab = state.activeTab === 'hidden';
    const rawList = (isHiddenTab ? state.hiddenWallpapers : state.wallpapers).filter(allowedByContentFilter);
    const sceneByRecordedId = new Map();
    const recordedIdsCoveredByScene = new Set();
    for (const w of rawList) {
      if (w.kind === 'scene' && w.recordedId) {
        sceneByRecordedId.set(w.recordedId, w);
        recordedIdsCoveredByScene.add(w.recordedId);
      }
    }

    let items;
    if (isAllTab || isHiddenTab) {
      items = dedupScenePairs(rawList);
    } else if (state.activeTab === 'video') {
      items = rawList.filter((w) => !isRecordedSceneOutput(w) && (w.kind === 'video' || w.kind === 'web' || w.kind === 'timevar'));
    } else if (isSceneTab) {
      items = rawList.filter((w) => w.kind === 'scene' || (isRecordedSceneOutput(w) && !recordedIdsCoveredByScene.has(w.id)));
    } else {
      items = dedupScenePairs(rawList);
    }
    const tabTotalCount = items.length;
    if (state.search) {
      items = items.filter((w) => w.title.toLowerCase().includes(state.search));
    }

    const frag = document.createDocumentFragment();

    // Hidden tab header: per-item restore guidance + optional restore-all button
    if (isHiddenTab && tabTotalCount > 0) {
      const hBar = document.createElement('div');
      hBar.className = 'scene-guide hidden-bar';
      hBar.innerHTML = `
        <span>共 ${tabTotalCount} 项已隐藏 · 点击任意卡片即可单独恢复</span>
        <button class="icon-btn" id="restoreAllHiddenBtn" type="button">全部恢复</button>
      `;
      frag.appendChild(hBar);
      hBar.querySelector('#restoreAllHiddenBtn').addEventListener('click', async () => {
        const visible = new Set();
        for (const w of rawList) {
          for (const lid of getLinkedWallpaperIds(w)) visible.add(lid);
        }
        await savePatch({ hiddenIds: (state.config.hiddenIds || []).filter((id) => !visible.has(id)) }, true);
        await loadWallpapers(false);
      });
    }

    // Inline scene record prompt (shown in both "all" and "scene" when user clicks a scene needing recording/re-recording)
    if (isAllTab || isSceneTab) {
      const pendingItem = state.pendingSceneId
        ? rawList.find((w) => w.id === state.pendingSceneId && w.kind === 'scene')
        : null;

      if (pendingItem && !state.sceneStatus.active) {
        const actionBox = document.createElement('div');
        actionBox.className = 'scene-action';
        const hasTv = Boolean(pendingItem.hasTimeSlots);
        const isRerecord = Boolean(pendingItem.recordedId);
        actionBox.innerHTML = `
          <div class="scene-action-title">${isRerecord ? '重新录制场景' : '该场景壁纸需转换录制后使用'}：${escapeHtml(pendingItem.title)}</div>
          <div class="sub-note">
            ${hasTv
              ? '无需提前开 Steam，若含原版时段视频将约 3 秒纯后台无损直出；否则将自动拉起 WE 并短暂弹出独立预览窗分时段录屏（不改桌面壁纸，录完自动关窗，期间请勿遮挡预览窗）。'
              : `无需提前开 Steam，未运行 WE 时会自动拉起到托盘；点击后将短暂弹出独立预览窗录制约 ${state.sceneDuration || 14} 秒（绝不改桌面壁纸，录完立刻关窗并在后台合成，录屏期间请勿遮挡）。`}
          </div>
          <label class="row-between" style="font-size:11.5px; cursor:pointer; user-select:none;">
            <span>纯净无字（自动隐藏时钟 / 日期 / FPS / 水印）</span>
            <input id="sceneCleanHudChk" type="checkbox" ${state.sceneCleanHud !== false ? 'checked' : ''} style="accent-color:#2563eb; cursor:pointer;" />
          </label>
          ${hasTv ? `
          <label class="row-between tv-opt-label" style="font-size:11.5px; cursor:pointer; user-select:none;">
            <span>全天候多时段（共 ${pendingItem.timeSlotCount} 时段，随时间自动变）</span>
            <input id="sceneTimeSlotsChk" type="checkbox" ${state.sceneRecordTimeSlots !== false ? 'checked' : ''} style="accent-color:#4f46e5; cursor:pointer;" />
          </label>` : ''}
          <div class="scene-action-row">
            <div class="dur-group">
              <button class="dur-btn ${state.sceneDuration === 12 ? 'active' : ''}" data-dur="12" type="button">12秒</button>
              <button class="dur-btn ${state.sceneDuration === 14 ? 'active' : ''}" data-dur="14" type="button">14秒</button>
              <button class="dur-btn ${state.sceneDuration === 20 ? 'active' : ''}" data-dur="20" type="button">20秒</button>
            </div>
            <div class="btn-row">
              <button class="primary-btn" id="startSceneRecBtn" type="button">${hasTv ? '生成全天候壁纸' : '开始录制并应用'}</button>
              <button class="icon-btn" id="cancelPickSceneBtn" type="button">取消</button>
            </div>
          </div>
        `;
        frag.appendChild(actionBox);
        actionBox.querySelector('#sceneCleanHudChk').addEventListener('change', (e) => {
          state.sceneCleanHud = Boolean(e.target.checked);
        });
        const tvChk = actionBox.querySelector('#sceneTimeSlotsChk');
        if (tvChk) {
          tvChk.addEventListener('change', (e) => {
            state.sceneRecordTimeSlots = Boolean(e.target.checked);
          });
        }
        actionBox.querySelectorAll('.dur-btn').forEach((b) => {
          b.addEventListener('click', () => {
            state.sceneDuration = Number(b.dataset.dur) || 14;
            renderGrid();
          });
        });
        actionBox.querySelector('#startSceneRecBtn').addEventListener('click', () => {
          startSceneRecording(pendingItem.id);
        });
        actionBox.querySelector('#cancelPickSceneBtn').addEventListener('click', () => {
          state.pendingSceneId = '';
          renderGrid();
        });
      } else if (isSceneTab) {
        const guide = document.createElement('div');
        guide.className = 'scene-guide';
        guide.textContent = `共 ${items.length} 个场景壁纸 · 支持自动拉起 WE 一键转无缝循环 MP4（绝不改桌面壁纸，录完自动关窗）；标有「已入库」的可直接点击使用。`;
        frag.appendChild(guide);
      }
    }

    const grid = document.createElement('div');
    grid.className = 'grid';

    // Always provide a quick vanilla card at the start of "all" when not searching
    if (isAllTab && !state.search) {
      const vanilla = document.createElement('button');
      vanilla.type = 'button';
      vanilla.className = `card vanilla${!state.config.selectedId ? ' active' : ''}`;
      vanilla.dataset.id = '';
      vanilla.textContent = state.effectiveTheme === 'dark' ? '深色原版' : '纯白原版';
      vanilla.addEventListener('click', () => {
        savePatch({ selectedId: '' }, true);
      });
      grid.appendChild(vanilla);
    }

    for (const item of items) {
      const isScene = item.kind === 'scene';
      const isRecScene = isRecordedSceneOutput(item);
      const sceneSource = isScene ? item : (sceneByRecordedId.get(item.id) || null);
      const applyId = isScene ? (item.recordedId || '') : item.id;
      const isActive = Boolean(!isHiddenTab && applyId && state.config.selectedId === applyId);
      const isPending = Boolean(
        !isHiddenTab &&
        state.pendingSceneId &&
        (item.id === state.pendingSceneId || (sceneSource && sceneSource.id === state.pendingSceneId))
      );
      const hasRerecord = Boolean(!isHiddenTab && sceneSource && (isScene ? item.recordedId : true));
      const needsRecordHint = !isHiddenTab && isScene && !item.recordedId;

      const card = document.createElement('div');
      card.className = `card${isHiddenTab ? ' hidden-card' : ''}${isActive ? ' active' : ''}${isPending ? ' pending-rec' : ''}${hasRerecord ? ' has-rerecord' : ''}`;
      card.dataset.id = item.id;
      if (applyId) card.dataset.applyId = applyId;
      card.title = isHiddenTab
        ? `点击单独恢复：${item.title}`
        : (needsRecordHint ? `${item.title}（场景壁纸 · 点击录制后可用）` : item.title);

      if (item.hasThumb && item.thumbUrl) {
        const img = document.createElement('img');
        img.loading = 'lazy';
        img.src = authAssetUrl(item.thumbUrl);
        img.alt = item.title;
        card.appendChild(img);
      } else {
        const ph = document.createElement('div');
        ph.className = 'card-placeholder';
        ph.textContent = item.kind === 'web'
          ? 'WEB 动态网页'
          : (isScene ? '场景壁纸' : '本地动态视频');
        card.appendChild(ph);
      }

      if (isHiddenTab) {
        const restoreBadge = document.createElement('div');
        restoreBadge.className = 'card-badge restore';
        restoreBadge.textContent = '点此恢复';
        card.appendChild(restoreBadge);
      } else if (item.kind === 'timevar') {
        const tvBadge = document.createElement('div');
        tvBadge.className = 'card-badge timevar';
        tvBadge.textContent = `全天候 ${Array.isArray(item.slots) ? item.slots.length : ''}时段`;
        card.appendChild(tvBadge);
      } else if (isScene) {
        const badge = document.createElement('div');
        badge.className = `card-badge${item.recordedId ? ' recorded' : (item.hasTimeSlots ? ' timevar' : '')}`;
        badge.textContent = item.recordedId
          ? '已入库'
          : (item.hasTimeSlots ? `${item.timeSlotCount}时段 · 需录制` : '需录制');
        card.appendChild(badge);
      } else if (isRecScene) {
        const badge = document.createElement('div');
        badge.className = 'card-badge recorded';
        badge.textContent = '已入库';
        card.appendChild(badge);
      }

      if (hasRerecord && sceneSource) {
        const reBtn = document.createElement('button');
        reBtn.className = 'card-rerecord';
        reBtn.type = 'button';
        reBtn.textContent = '重录';
        reBtn.title = '重新录制该场景壁纸';
        reBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          state.pendingSceneId = sceneSource.id;
          renderGrid();
          if (refs.bodyArea) refs.bodyArea.scrollTop = 0;
        });
        card.appendChild(reBtn);
      }

      if (!isHiddenTab) {
        const hideBtn = document.createElement('button');
        hideBtn.className = 'card-hide';
        hideBtn.type = 'button';
        hideBtn.textContent = '×';
        hideBtn.title = '隐藏这张壁纸（可随时在「已隐藏」栏单独恢复）';
        hideBtn.addEventListener('click', async (e) => {
          e.stopPropagation();
          const prevHidden = Array.isArray(state.config.hiddenIds) ? state.config.hiddenIds : [];
          const linked = getLinkedWallpaperIds(item);
          const nextHidden = [...new Set([...prevHidden, ...linked])];
          const patch = { hiddenIds: nextHidden };
          if (state.config.selectedId && linked.includes(state.config.selectedId)) {
            patch.selectedId = '';
          }
          if (state.pendingSceneId && linked.includes(state.pendingSceneId)) {
            state.pendingSceneId = '';
          }
          await savePatch(patch, true);
          await loadWallpapers(false);
        });
        card.appendChild(hideBtn);
      }

      const cap = document.createElement('div');
      cap.className = 'card-caption';
      cap.textContent = item.title;
      card.appendChild(cap);

      const select = document.createElement('button');
      select.type = 'button';
      select.className = 'card-select';
      select.setAttribute('aria-label', card.title);
      card.prepend(select);
      select.addEventListener('click', async () => {
        if (isHiddenTab) {
          const prevHidden = Array.isArray(state.config.hiddenIds) ? state.config.hiddenIds : [];
          const linked = new Set(getLinkedWallpaperIds(item));
          const nextHidden = prevHidden.filter((id) => !linked.has(id));
          await savePatch({ hiddenIds: nextHidden }, true);
          await loadWallpapers(false);
          return;
        }
        if (isScene) {
          if (item.recordedId) {
            savePatch({ enabled: true, selectedId: item.recordedId }, true);
          } else {
            state.pendingSceneId = item.id;
            renderGrid();
            if (refs.bodyArea) refs.bodyArea.scrollTop = 0;
          }
        } else {
          savePatch({ enabled: true, selectedId: item.id }, true);
        }
      });
      grid.appendChild(card);
    }

    if (grid.children.length) frag.appendChild(grid);
    if (items.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      const action = (label, callback) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'icon-btn';
        button.textContent = label;
        button.addEventListener('click', callback);
        empty.appendChild(button);
      };
      if (state.libraryError) {
        empty.textContent = '读取壁纸库失败。';
        action('重新读取', () => loadWallpapers(true));
      } else if (!state.libraryLoaded) {
        empty.textContent = '正在读取壁纸库…';
      } else if (state.search) {
        empty.textContent = '没有找到匹配的壁纸。';
        action('清除搜索', () => {
          state.search = refs.searchInput.value = '';
          renderGrid();
          refs.searchInput.focus();
        });
      } else if (isHiddenTab) {
        empty.textContent = '当前没有可显示的已隐藏壁纸。';
      } else if (isAllTab) {
        empty.textContent = '将视频、GIF 或图片放入自定义目录，然后点击「刷新」。';
        action('添加第一张壁纸', () => refs.openCustomBtn.click());
      } else if (state.config.workshopScope === 'current-account' && state.scanInfo?.filteredOtherAccounts > 0) {
        empty.textContent = '当前 Steam 账号暂无匹配壁纸，可切换到「本机已安装」。';
      } else {
        empty.textContent = '此分类暂无壁纸。';
      }
      frag.appendChild(empty);
    }
    refs.bodyArea.replaceChildren(frag);
  }

  function saveUsageBarPatch(subPatch, immediate = true) {
    const cur = { ...DEFAULT_USAGE_BAR, ...(state.config.usageBar || {}) };
    return savePatch({ usageBar: { ...cur, ...subPatch } }, immediate);
  }

  function syncUsageTabFastPoll(snap) {
    const depSt = snap?.quota?.depStatus || 'installed';
    const authSt = snap?.quota?.authStatus || 'ok';
    const needFast = state.panelOpen && state.activeTab === 'usage' && !disposed &&
      (depSt === 'installing' || authSt === 'waiting' || authSt === 'syncing');
    if (needFast && !usageTabPollTimer) {
      usageTabPollTimer = setInterval(() => {
        if (disposed || !state.panelOpen || state.activeTab !== 'usage') {
          clearInterval(usageTabPollTimer);
          usageTabPollTimer = null;
          return;
        }
        loadUsageStatus(false);
      }, 1500);
    } else if (!needFast && usageTabPollTimer) {
      clearInterval(usageTabPollTimer);
      usageTabPollTimer = null;
    }
  }

  async function loadUsageStatus(forceQuota = false) {
    if (state.usageStatus.loading && !forceQuota) return;
    const hadCodeInput = Boolean(shadow && shadow.getElementById('ubPanelAuthCodeInput'));
    state.usageStatus = { ...state.usageStatus, loading: true };
    if (state.activeTab === 'usage' && !hadCodeInput) renderUsageTab();
    try {
      const res = await fetch(`${SERVER_URL}/api/usage/snapshot`, {
        method: 'POST',
        headers: apiHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ forceQuota: Boolean(forceQuota), reprobeDep: true, includeContext: true }),
      });
      if (res.ok) {
        const data = await res.json();
        if (!disposed && data && data.snapshot) {
          const nextAuth = data.snapshot?.quota?.authStatus || 'ok';
          state.usageStatus = { ...state.usageStatus, loaded: true, loading: false, snapshot: data.snapshot };
          syncUsageTabFastPoll(data.snapshot);
          if (state.activeTab === 'usage' && !(hadCodeInput && nextAuth === 'waiting')) renderUsageTab();
          return;
        }
      }
    } catch {}
    if (!disposed) {
      state.usageStatus = { ...state.usageStatus, loaded: true, loading: false };
      if (state.activeTab === 'usage' && !hadCodeInput) renderUsageTab();
    }
  }

  async function invokeUsagePanelAction(endpoint, payload = {}) {
    state.usageStatus = { ...state.usageStatus, loading: true };
    renderUsageTab();
    try {
      const res = await fetch(`${SERVER_URL}${endpoint}`, {
        method: 'POST',
        headers: apiHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload || {}),
      });
      if (res.ok) {
        const data = await res.json();
        if (!disposed && data && data.snapshot) {
          state.usageStatus = { ...state.usageStatus, loaded: true, loading: false, snapshot: data.snapshot };
          syncUsageTabFastPoll(data.snapshot);
          renderUsageTab();
          return data;
        }
      }
    } catch {}
    if (!disposed) {
      state.usageStatus = { ...state.usageStatus, loading: false };
      renderUsageTab();
    }
    return null;
  }

  function renderUsageTab() {
    if (!refs.bodyArea || state.activeTab !== 'usage') return;
    const ub = { ...DEFAULT_USAGE_BAR, ...(state.config.usageBar || {}) };
    const snap = state.usageStatus.snapshot;
    const quota = snap?.quota || null;
    const depStatus = quota?.depStatus || (state.usageStatus.loaded ? 'installed' : 'checking');
    const authStatus = quota?.authStatus || 'ok';
    const depVer = quota?.depVersion ? `v${quota.depVersion}` : '';
    const installCmd = quota?.installCmd || 'irm https://antigravity.google/cli/install.ps1 | iex';

    const box = document.createElement('div');
    box.className = 'splash-box';

    // Card 1: Master switch, trigger visibility & overlap behavior
    const styleCard = document.createElement('div');
    styleCard.className = 'splash-card';
    const curOverlap = (ub.overlapMode === 'watermark' || ub.overlapMode === 'reserved') ? ub.overlapMode : 'fade';
    const idleOp = Math.min(0.85, Math.max(0.2, Number(ub.idleOpacity) || 0.45));
    const idlePct = Math.round(idleOp * 100);
    const overlapMeta = [
      { key: 'fade', label: '正文渐隐', note: '状态条不占正文高度；底部重叠区正文平滑渐隐退作背景，状态条保持清晰、不生硬截断。' },
      { key: 'watermark', label: '水印背景', note: '正文与代码 100% 清晰穿透到底部；状态条平时淡化退作背景，悬停瞬间恢复清晰并转为磨砂玻璃。' },
      { key: 'reserved', label: '独立占位', note: '状态条单独占一行，与正文彻底错开互不叠加，平时全透明融入壁纸与落雪。' },
    ];
    const activeOverlapInfo = overlapMeta.find((m) => m.key === curOverlap) || overlapMeta[0];
    styleCard.innerHTML = `
      <div class="row-between">
        <span>启用输入框上方状态条</span>
        <button class="switch ${ub.enabled ? 'on' : ''}" id="ubMasterSwitch" type="button" role="switch" aria-checked="${ub.enabled ? 'true' : 'false'}" aria-label="启用或关闭状态条"></button>
      </div>
      <div class="row-between">
        <span>隐藏右下角悬浮壁纸按钮（由浮窗进入面板）</span>
        <button class="switch ${ub.hideFloatingButton ? 'on' : ''}" id="ubHideTriggerSwitch" type="button" role="switch" aria-checked="${ub.hideFloatingButton ? 'true' : 'false'}" aria-label="隐藏或显示右下角悬浮壁纸按钮"></button>
      </div>
      <div class="row-between">
        <span>与正文重叠方式</span>
        <div class="pill-group" id="ubOverlapPills">
          ${overlapMeta.map((m) => `
            <button class="pill-btn ${curOverlap === m.key ? 'active' : ''}" data-overlap="${m.key}" type="button">${m.label}</button>
          `).join('')}
        </div>
      </div>
      ${curOverlap === 'watermark' ? `
      <div class="slider-item">
        <div class="slider-label"><span>状态条静止浓度（悬停自动恢复清晰）</span><span id="ubIdleOpVal">${idlePct}%</span></div>
        <input id="ubRngIdleOp" type="range" min="0.2" max="0.85" step="0.05" value="${idleOp}" />
      </div>` : ''}
      <div class="sub-note">
        ${activeOverlapInfo.note} 关闭状态条或离开对话页时右下角按钮会自动恢复。
      </div>
    `;
    box.appendChild(styleCard);

    // Card 2: Customizable content toggles
    const contentCard = document.createElement('div');
    contentCard.className = 'splash-card';
    const contextChips = [
      { key: 'showContext', label: '对话上下文余量' },
      { key: 'showContextTokens', label: '已用 Token 数值' },
      { key: 'showCacheHit', label: '缓存命中率' },
      { key: 'showContextWarning', label: '超线建议提醒' },
      { key: 'showModelName', label: '当前模型名称' },
    ];
    const quotaChips = [
      { key: 'showGemini', label: 'Gemini 额度' },
      { key: 'showClaude', label: 'Claude 额度' },
      { key: 'showFiveHour', label: '5h 滚动限额' },
      { key: 'showWeekly', label: '周限额' },
      { key: 'showCountdown', label: '重置倒计时' },
    ];
    contentCard.innerHTML = `
      <div class="row-between">
        <span>状态条显示内容</span>
        <span class="sub-note">自动跟随当前对话模型</span>
      </div>
      <div class="ub-group-label">上下文与会话信息（纯本地实时解析，无需外部依赖）</div>
      <div class="ub-chip-grid" id="ubCtxChips">
        ${contextChips.map((c) => `
          <button class="ub-chip ${ub[c.key] ? 'on' : ''}" data-ubkey="${c.key}" type="button" aria-pressed="${ub[c.key] ? 'true' : 'false'}">
            <span class="ub-chip-dot"></span><span>${c.label}</span>
          </button>
        `).join('')}
      </div>
      <div class="ub-group-label">官方账号额度（支持按个人常用模型自由开关）</div>
      <div class="ub-chip-grid" id="ubQuotaChips">
        ${quotaChips.map((c) => `
          <button class="ub-chip ${ub[c.key] ? 'on' : ''}" data-ubkey="${c.key}" type="button" aria-pressed="${ub[c.key] ? 'true' : 'false'}">
            <span class="ub-chip-dot"></span><span>${c.label}</span>
          </button>
        `).join('')}
      </div>
    `;
    box.appendChild(contentCard);

    // Card 2b: Custom Context Window Total & Warning Threshold
    const ctxCfgCard = document.createElement('div');
    ctxCfgCard.className = 'splash-card';
    const limitK = Number(ub.contextLimitK || 0);
    const warnAtK = Number(ub.contextWarnAtK || 300);
    const effectiveLimitLabel = limitK === 0 ? '自动（Gemini 512K / Claude 200K）' : (limitK >= 1000 ? `${(limitK / 1000).toFixed(limitK % 1000 === 0 ? 0 : 2)}M` : `${limitK}K`);
    const sliderLimitVal = limitK > 0 ? limitK : 512;
    const limitPresets = [
      { val: 0, label: '自动' },
      { val: 200, label: '200K' },
      { val: 512, label: '512K' },
      { val: 1000, label: '1M' },
    ];
    ctxCfgCard.innerHTML = `
      <div class="row-between">
        <span>上下文总量上限</span>
        <div class="pill-group" id="ubLimitPills">
          ${limitPresets.map((p) => `
            <button class="pill-btn ${limitK === p.val ? 'active' : ''}" data-limitk="${p.val}" type="button">${p.label}</button>
          `).join('')}
        </div>
      </div>
      <div class="slider-item">
        <div class="slider-label"><span>自定义总量（拖动即设为固定值）</span><span id="ubLimitVal">${escapeHtml(effectiveLimitLabel)}</span></div>
        <input id="ubRngLimit" type="range" min="128" max="1024" step="32" value="${Math.min(1024, Math.max(128, sliderLimitVal))}" />
      </div>
      <div class="slider-item" style="opacity: ${ub.showContextWarning ? '1' : '0.5'}; transition: opacity 0.15s ease;">
        <div class="slider-label"><span>超线提醒阈值（${ub.showContextWarning ? '已开启提醒' : '已在上方关闭提醒'}）</span><span id="ubWarnVal">${warnAtK}K</span></div>
        <input id="ubRngWarn" type="range" min="50" max="900" step="10" value="${Math.min(900, Math.max(50, warnAtK))}" />
      </div>
    `;
    box.appendChild(ctxCfgCard);

    // Card 3: agy CLI Dependency & Auth Guidance
    const depCard = document.createElement('div');
    depCard.className = 'splash-card';
    let pillHtml = '<span class="ub-status-pill info">正在检测…</span>';
    let descHtml = '正在检查本机 Antigravity CLI (<code>agy</code>) 依赖与授权状态…';
    let actionsHtml = '';

    if (depStatus === 'installing') {
      pillHtml = '<span class="ub-status-pill info">正在安装…</span>';
      descHtml = '正在从 <code>antigravity.google</code> 下载安装官方 <code>agy</code> CLI（免管理员，约 20~60 秒），完成后将自动启用额度检测…';
    } else if (depStatus === 'missing' || depStatus === 'install_failed') {
      pillHtml = `<span class="ub-status-pill warn">${depStatus === 'install_failed' ? '安装未完成' : '未安装 agy'}</span>`;
      const errExtra = depStatus === 'install_failed' && quota?.depError ? `（原因：${escapeHtml(quota.depError)}）` : '';
      descHtml = `官方账号额度检测需要安装官方 <strong>Antigravity CLI (<code>agy</code>)</strong>${errExtra}。未安装时「对话上下文」仍可正常使用；点击下方可一键自动安装到当前用户目录，或复制命令到 PowerShell 运行。`;
      actionsHtml = `
        <div class="btn-row">
          <button class="primary-btn" id="ubInstallAgyBtn" type="button">${depStatus === 'install_failed' ? '重试一键安装 agy' : '一键安装 agy CLI'}</button>
          <button class="icon-btn" id="ubCopyCmdBtn" type="button">${state.usageStatus.copied ? '已复制命令' : '复制安装命令'}</button>
          <button class="icon-btn" id="ubRecheckBtn" type="button">重新检测</button>
        </div>
      `;
    } else if (depStatus === 'installed') {
      if (authStatus === 'waiting') {
        pillHtml = '<span class="ub-status-pill info">等待授权 / 填码</span>';
        descHtml = `已安装 <code>agy ${escapeHtml(depVer)}</code>。请在弹出的浏览器完成 Google 授权；若页面显示<strong>授权码（剪切码）</strong>，直接粘贴到下方提交即可：`;
        actionsHtml = `
          <div class="btn-row" style="align-items:center;">
            <input id="ubPanelAuthCodeInput" type="text" autocomplete="off" spellcheck="false" placeholder="粘贴浏览器提供的授权码…" style="flex:1;min-width:0;height:28px;padding:0 9px;border-radius:8px;border:1px solid rgba(148,163,184,0.35);background:rgba(255,255,255,0.22);color:inherit;font-size:11.5px;outline:none;" />
            <button class="primary-btn" id="ubPanelSubmitCodeBtn" type="button">提交授权码</button>
            <button class="icon-btn" id="ubCancelAuthBtn" type="button">取消</button>
          </div>
        `;
      } else if (authStatus === 'syncing') {
        pillHtml = '<span class="ub-status-pill info">正在同步额度…</span>';
        descHtml = `已收到授权信息，正在验证并同步 Gemini / Claude 官方限额…`;
        actionsHtml = '';
      } else if (authStatus === 'required') {
        pillHtml = '<span class="ub-status-pill warn">需登录授权</span>';
        const reasonTip = quota?.authReason === 'invalid_code'
          ? '（上次授权码无效或已超 60s，重新点击会秒出新码）'
          : (quota?.authReason === 'timeout' ? '（60s 窗口已到期，若浏览器刚已登录 Google，重新点击即可秒出新码）' : '');
        descHtml = `已检测到 <code>agy ${escapeHtml(depVer)}</code>，但尚未登录或授权已过期${reasonTip}。点击下方在浏览器完成一次授权（若页面给出授权码可直接在下方粘贴提交）。`;
        actionsHtml = `
          <div class="btn-row">
            <button class="primary-btn" id="ubLoginAgyBtn" type="button">一键拉起浏览器授权</button>
            <button class="icon-btn" id="ubRecheckBtn" type="button">重新检测</button>
          </div>
        `;
      } else {
        pillHtml = `<span class="ub-status-pill">已就绪 ${escapeHtml(depVer)}</span>`;
        descHtml = `官方 <code>agy</code> CLI 依赖与账号授权正常，后台仅在需要时按对话轮次轻量同步额度。`;
        actionsHtml = `
          <div class="btn-row">
            <button class="icon-btn" id="ubRefreshQuotaBtn" type="button" ${state.usageStatus.loading ? 'disabled' : ''}>${state.usageStatus.loading ? '同步中…' : '立即同步额度'}</button>
          </div>
        `;
      }
    }

    depCard.innerHTML = `
      <div class="row-between">
        <span>额度检测依赖（agy CLI）</span>
        ${pillHtml}
      </div>
      <div class="sub-note">${descHtml}</div>
      ${actionsHtml}
    `;
    box.appendChild(depCard);

    // Card 4: Switch to Usage-Bar-Only Minimal Mode
    const modeCard = document.createElement('div');
    modeCard.className = 'splash-card';
    modeCard.innerHTML = `
      <div class="row-between">
        <span>纯状态条模式（极简原生）</span>
        <button class="icon-btn" id="ubSwitchUsageOnlyBtn" type="button">切换为仅状态条</button>
      </div>
      <div class="sub-note">关闭并卸载动态壁纸与控制面板，只保留原生界面与顶部状态条；随时可在状态条「显示设置」中一键切回完整壁纸模式。</div>
    `;
    box.appendChild(modeCard);

    refs.bodyArea.replaceChildren(box);

    shadow.getElementById('ubMasterSwitch')?.addEventListener('click', () => {
      saveUsageBarPatch({ enabled: !ub.enabled }, true);
    });
    shadow.getElementById('ubHideTriggerSwitch')?.addEventListener('click', () => {
      saveUsageBarPatch({ hideFloatingButton: !ub.hideFloatingButton }, true);
    });
    shadow.getElementById('ubOverlapPills')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-overlap]');
      if (!btn) return;
      saveUsageBarPatch({ overlapMode: btn.dataset.overlap }, true);
    });
    const rngIdleOp = shadow.getElementById('ubRngIdleOp');
    const lblIdleOp = shadow.getElementById('ubIdleOpVal');
    if (rngIdleOp) {
      rngIdleOp.addEventListener('input', () => {
        const v = Math.round(Math.min(0.85, Math.max(0.2, Number(rngIdleOp.value) || 0.45)) * 100) / 100;
        if (lblIdleOp) lblIdleOp.textContent = `${Math.round(v * 100)}%`;
        const cur = { ...DEFAULT_USAGE_BAR, ...(state.config.usageBar || {}), idleOpacity: v };
        state.config = { ...state.config, usageBar: cur };
        try { window.__AGY_USAGE_BAR_APPLY__?.(state.config); } catch {}
      });
      rngIdleOp.addEventListener('change', () => {
        const v = Math.round(Math.min(0.85, Math.max(0.2, Number(rngIdleOp.value) || 0.45)) * 100) / 100;
        saveUsageBarPatch({ idleOpacity: v }, true);
      });
    }
    const onChipClick = (e) => {
      const btn = e.target.closest('[data-ubkey]');
      if (!btn) return;
      const k = btn.dataset.ubkey;
      saveUsageBarPatch({ [k]: !ub[k] }, true);
    };
    shadow.getElementById('ubCtxChips')?.addEventListener('click', onChipClick);
    shadow.getElementById('ubQuotaChips')?.addEventListener('click', onChipClick);
    shadow.getElementById('ubLimitPills')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-limitk]');
      if (!btn) return;
      saveUsageBarPatch({ contextLimitK: Number(btn.dataset.limitk) || 0 }, true);
    });
    const rngLimit = shadow.getElementById('ubRngLimit');
    const lblLimit = shadow.getElementById('ubLimitVal');
    if (rngLimit) {
      rngLimit.addEventListener('input', () => {
        const v = Number(rngLimit.value) || 512;
        if (lblLimit) lblLimit.textContent = v >= 1000 ? `${(v / 1000).toFixed(v % 1000 === 0 ? 0 : 2)}M` : `${v}K`;
        const cur = { ...DEFAULT_USAGE_BAR, ...(state.config.usageBar || {}), contextLimitK: v };
        state.config = { ...state.config, usageBar: cur };
        try { window.__AGY_USAGE_BAR_APPLY__?.(state.config); } catch {}
      });
      rngLimit.addEventListener('change', () => {
        saveUsageBarPatch({ contextLimitK: Number(rngLimit.value) || 512 }, true);
      });
    }
    const rngWarn = shadow.getElementById('ubRngWarn');
    const lblWarn = shadow.getElementById('ubWarnVal');
    if (rngWarn) {
      rngWarn.addEventListener('input', () => {
        const v = Number(rngWarn.value) || 300;
        if (lblWarn) lblWarn.textContent = `${v}K`;
        const cur = { ...DEFAULT_USAGE_BAR, ...(state.config.usageBar || {}), contextWarnAtK: v };
        state.config = { ...state.config, usageBar: cur };
        try { window.__AGY_USAGE_BAR_APPLY__?.(state.config); } catch {}
      });
      rngWarn.addEventListener('change', () => {
        saveUsageBarPatch({ contextWarnAtK: Number(rngWarn.value) || 300 }, true);
      });
    }

    shadow.getElementById('ubInstallAgyBtn')?.addEventListener('click', () => {
      invokeUsagePanelAction('/api/usage/install-agy');
    });
    shadow.getElementById('ubLoginAgyBtn')?.addEventListener('click', () => {
      invokeUsagePanelAction('/api/usage/login');
    });
    shadow.getElementById('ubCancelAuthBtn')?.addEventListener('click', () => {
      invokeUsagePanelAction('/api/usage/cancel-login');
    });
    const panelCodeInp = shadow.getElementById('ubPanelAuthCodeInput');
    const submitPanelCode = () => {
      const code = String(panelCodeInp?.value || '').trim();
      if (!code) {
        panelCodeInp?.focus();
        return;
      }
      if (panelCodeInp) panelCodeInp.value = '';
      invokeUsagePanelAction('/api/usage/submit-code', { code });
    };
    shadow.getElementById('ubPanelSubmitCodeBtn')?.addEventListener('click', submitPanelCode);
    panelCodeInp?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        submitPanelCode();
      }
    });
    shadow.getElementById('ubSwitchUsageOnlyBtn')?.addEventListener('click', () => {
      savePatch({ appMode: 'usage-only' }, true);
    });
    shadow.getElementById('ubRecheckBtn')?.addEventListener('click', () => {
      loadUsageStatus(true);
    });
    shadow.getElementById('ubRefreshQuotaBtn')?.addEventListener('click', () => {
      loadUsageStatus(true);
    });
    shadow.getElementById('ubCopyCmdBtn')?.addEventListener('click', async () => {
      const ok = await copyUpdatePrompt(installCmd);
      if (ok) {
        state.usageStatus = { ...state.usageStatus, copied: true };
        renderUsageTab();
        setTimeout(() => {
          if (!disposed) {
            state.usageStatus = { ...state.usageStatus, copied: false };
            if (state.activeTab === 'usage') renderUsageTab();
          }
        }, 2000);
      }
    });
  }

  function renderSplashTab() {
    if (!refs.bodyArea || state.activeTab !== 'splash') return;
    const sp = state.splash || { enabled: state.config.splashEnabled, muted: state.config.splashMuted, volume: state.config.splashVolume, activeFile: '', files: [] };
    const vol = typeof state.config.splashVolume === 'number' ? state.config.splashVolume : 0.6;
    const muted = Boolean(state.config.splashMuted);
    const volText = `${Math.round(vol * 100)}%${muted ? '（已静音）' : ''}`;

    const box = document.createElement('div');
    box.className = 'splash-box';

    const g = state.guard || { loaded: false, busy: false, enabled: false, running: false, error: '' };
    const guardStatusText = g.busy
      ? '正在切换状态...'
      : (g.error
        ? `操作失败：${g.error}`
        : (!g.loaded
          ? '正在检测状态...'
          : (g.enabled ? (g.running ? '已开启 · 后台待命中' : '已开启（下次开机自动生效）') : '未开启')));
    const guardCard = document.createElement('div');
    guardCard.className = 'splash-card';
    guardCard.innerHTML = `
      <div class="row-between">
        <span>任意方式启动守护（推荐）</span>
        <button class="switch ${g.enabled ? 'on' : ''}" id="guardEnable" type="button" role="switch" aria-checked="${g.enabled ? 'true' : 'false'}" ${g.busy ? 'disabled' : ''}></button>
      </div>
      <div class="sub-note">
        当前状态：<strong>${escapeHtml(guardStatusText)}</strong><br/>
        开启后会随系统轻量待机（免管理员、不改本体）。即使由汉化脚本、自动更新或命令行直接拉起原版 Antigravity，也会弹出提醒让你点一下切回壁纸模式；也可点「本次先不用」，下次正常打开即自动恢复壁纸。
      </div>
    `;
    box.appendChild(guardCard);

    const card = document.createElement('div');
    card.className = 'splash-card';
    card.innerHTML = `
      <div class="row-between">
        <span>启动时并行播放开机动画</span>
        <button class="switch ${state.config.splashEnabled ? 'on' : ''}" id="spEnable"></button>
      </div>
      <div class="row-between">
        <span>开机动画静音播放</span>
        <button class="switch ${muted ? 'on' : ''}" id="spMute"></button>
      </div>
      <div class="slider-item" id="spVolRow" style="opacity: ${muted ? '0.55' : '1'}; transition: opacity 0.15s ease;">
        <div class="slider-label"><span>开机动画音量</span><span id="spVolumeVal">${volText}</span></div>
        <input id="spVolume" type="range" min="0" max="1" step="0.05" value="${vol}" />
      </div>
      <div class="sub-note">
        当前动画：<strong>${sp.activeFile ? escapeHtml(sp.activeFile) : '内置极简浅色星芒'}</strong><br/>
        将任意自定义开机视频（<code>.mp4</code> / <code>.wmv</code> / <code>.mov</code>，建议 16:9 横屏、3～5 秒）放进开机动画文件夹，开启上方开关即可在冷启动加载期间并行播放；文件夹为空时默认展示内置星芒动画。
      </div>
      <div class="btn-row">
        <button class="primary-btn" id="spPreview">立即预览</button>
        <button class="icon-btn" id="spOpenDir">打开开机动画文件夹</button>
        <button class="icon-btn" id="spRefresh">刷新</button>
      </div>
    `;
    box.appendChild(card);

    if (sp.files && sp.files.length > 0) {
      const listCard = document.createElement('div');
      listCard.className = 'splash-card';
      const head = document.createElement('div');
      head.className = 'sub-note';
      head.textContent = '选择默认播放的动画文件：';
      listCard.appendChild(head);

      for (const f of sp.files) {
        const row = document.createElement('div');
        row.className = `splash-file-item${sp.activeFile === f ? ' active' : ''}`;
        row.textContent = f;
        row.addEventListener('click', async () => {
          await savePatch({ splashFile: f }, true);
          loadSplash();
        });
        listCard.appendChild(row);
      }
      box.appendChild(listCard);
    }

    refs.bodyArea.innerHTML = '';
    refs.bodyArea.appendChild(box);

    const spMuteBtn = shadow.getElementById('spMute');
    const spVolRow = shadow.getElementById('spVolRow');
    const spVolInput = shadow.getElementById('spVolume');
    const spVolVal = shadow.getElementById('spVolumeVal');

    const guardEnableBtn = shadow.getElementById('guardEnable');
    if (guardEnableBtn) {
      guardEnableBtn.addEventListener('click', () => {
        toggleGuard(!state.guard.enabled);
      });
    }

    shadow.getElementById('spEnable').addEventListener('click', () => {
      savePatch({ splashEnabled: !state.config.splashEnabled }, true).then(loadSplash);
    });
    spMuteBtn.addEventListener('click', () => {
      savePatch({ splashMuted: !state.config.splashMuted }, true).then(loadSplash);
    });
    const updateVol = (immediate) => {
      const v = Number(spVolInput.value);
      const nextMuted = v === 0;
      spVolVal.textContent = `${Math.round(v * 100)}%${nextMuted ? '（已静音）' : ''}`;
      spVolRow.style.opacity = nextMuted ? '0.55' : '1';
      spMuteBtn.classList.toggle('on', nextMuted);
      savePatch({ splashVolume: v, splashMuted: nextMuted }, immediate);
    };
    spVolInput.addEventListener('input', () => updateVol(false));
    spVolInput.addEventListener('change', () => updateVol(true));
    shadow.getElementById('spPreview').addEventListener('click', () => {
      fetch(`${SERVER_URL}/api/splash/preview`, {
        method: 'POST',
        headers: apiHeaders(),
      }).catch(() => {});
    });
    shadow.getElementById('spOpenDir').addEventListener('click', () => {
      fetch(`${SERVER_URL}/api/open-folder`, {
        method: 'POST',
        headers: apiHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ target: 'splash' }),
      }).catch(() => {});
    });
    shadow.getElementById('spRefresh').addEventListener('click', loadSplash);
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[c]));
  }

  // ============================================================================
  // Init
  // ============================================================================
  function init() {
    ensureGlobalStyle();
    applyCssVars(state.config);
    ensureBgLayer();
    buildUi();
    startObserver();
    syncCurrentConfig();
    loadWallpapers(false);
    checkAppUpdate();
    scheduleZoneTagging();
    if (!timevarClockTimer) {
      timevarClockTimer = setInterval(onTimevarClockTick, 60000);
      document.addEventListener('visibilitychange', onTimevarClockTick);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
