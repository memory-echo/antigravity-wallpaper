(() => {
  const boot = window.__AGY_WP_BOOTSTRAP__ || {};
  const SERVER_URL = boot.serverUrl || 'http://127.0.0.1:17823';
  const API_TOKEN = boot.apiToken || '';
  const INJECT_VERSION = 8;

  function apiHeaders(extra = {}) {
    return API_TOKEN ? { 'X-Agy-Token': API_TOKEN, ...extra } : { ...extra };
  }

  if (window.__AGY_WP_LOADED__ && window.__AGY_WP_VERSION__ === INJECT_VERSION) {
    if (boot.config && typeof window.__AGY_WP_APPLY__ === 'function') {
      window.__AGY_WP_APPLY__(boot.config);
    }
    return;
  }
  if (typeof window.__AGY_WP_TEARDOWN__ === 'function') {
    try { window.__AGY_WP_TEARDOWN__(); } catch {}
  }
  window.__AGY_WP_LOADED__ = true;
  window.__AGY_WP_VERSION__ = INJECT_VERSION;

  const DEFAULT_UI = {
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
  };

  let state = {
    config: { ...DEFAULT_UI, ...(boot.config || {}) },
    wallpapers: [],
    counts: { total: 0, video: 0, web: 0, custom: 0, scene: 0, hiddenAdult: 0, hideAdult: true },
    splash: { enabled: true, muted: true, activeFile: '', files: [] },
    panelOpen: false,
    activeTab: 'all', // 'all' | 'video' | 'scene' | 'custom' | 'splash'
    search: '',
    slidersOpen: true,
    pendingSceneId: '',
    sceneDuration: 14,
    sceneCleanHud: true,
    sceneRecordTimeSlots: true,
    sceneStatus: { active: false, id: '', title: '', stage: 'idle', progress: 0, message: '', error: '', resultId: '' },
    dismissedBannerKey: '',
  };

  // ============================================================================
  // Global Light-Glass Theme Styles
  // ============================================================================
  const STYLE_ID = 'agy-wp-global-style';
  function ensureGlobalStyle() {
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
        --agy-brightness: 1.04;
        --agy-saturation: 1.05;
      }

      #agy-wp-bg-layer {
        position: fixed;
        inset: 0;
        z-index: 0;
        pointer-events: none;
        overflow: hidden;
        background: #f8fafc;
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
        filter: brightness(var(--agy-brightness)) saturate(var(--agy-saturation));
        transform: translateZ(0);
      }
      #agy-wp-veil {
        position: absolute;
        inset: 0;
        background: rgba(255, 255, 255, var(--agy-veil-alpha));
        transition: background 0.18s ease;
      }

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
        background: rgba(255, 255, 255, 0.36) !important;
        background-color: rgba(255, 255, 255, 0.36) !important;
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
        background: rgba(255, 255, 255, var(--agy-sidebar-alpha)) !important;
        background-color: rgba(255, 255, 255, var(--agy-sidebar-alpha)) !important;
        backdrop-filter: blur(var(--agy-blur)) saturate(1.25) !important;
        -webkit-backdrop-filter: blur(var(--agy-blur)) saturate(1.25) !important;
        border-right: 1px solid rgba(255, 255, 255, 0.35) !important;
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
        background: rgba(255, 255, 255, 0.38) !important;
        background-color: rgba(255, 255, 255, 0.38) !important;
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
        background: rgba(255, 255, 255, var(--agy-input-alpha)) !important;
        background-color: rgba(255, 255, 255, var(--agy-input-alpha)) !important;
        backdrop-filter: blur(var(--agy-blur)) saturate(1.3) !important;
        -webkit-backdrop-filter: blur(var(--agy-blur)) saturate(1.3) !important;
        border: 1px solid rgba(255, 255, 255, 0.72) !important;
        border-radius: 18px !important;
        box-shadow: 0 8px 30px rgba(15, 23, 42, 0.06) !important;
      }

      html.agy-wp-active .agy-inset-shell button.agy-button-custom,
      html.agy-wp-active .agy-inset-shell .agy-button-icon-lg,
      html.agy-wp-active .agy-aux-tab {
        background: transparent !important;
        background-color: transparent !important;
        border-color: transparent !important;
        box-shadow: none !important;
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
      }
      html.agy-wp-active .agy-inset-shell button.agy-button-custom:hover,
      html.agy-wp-active .agy-inset-shell .agy-button-icon-lg:hover,
      html.agy-wp-active .agy-aux-tab:hover {
        background: rgba(255, 255, 255, 0.48) !important;
        background-color: rgba(255, 255, 255, 0.48) !important;
        backdrop-filter: blur(12px) !important;
        -webkit-backdrop-filter: blur(12px) !important;
      }

      html.agy-wp-active .agy-user-bubble {
        background: rgba(255, 255, 255, 0.56) !important;
        background-color: rgba(255, 255, 255, 0.56) !important;
        backdrop-filter: blur(14px) saturate(1.2) !important;
        -webkit-backdrop-filter: blur(14px) saturate(1.2) !important;
        border: 1px solid rgba(255, 255, 255, 0.68) !important;
        box-shadow: 0 4px 20px rgba(15, 23, 42, 0.04) !important;
      }

      html.agy-wp-active [role="dialog"],
      html.agy-wp-active [role="menu"],
      html.agy-wp-active [role="listbox"],
      html.agy-wp-active [data-radix-popper-content-wrapper] > *,
      html.agy-wp-active .animate-overview-panel {
        --background: rgba(255, 255, 255, 0.92);
        background: rgba(255, 255, 255, 0.86) !important;
        background-color: rgba(255, 255, 255, 0.86) !important;
        backdrop-filter: blur(22px) saturate(1.3) !important;
        -webkit-backdrop-filter: blur(22px) saturate(1.3) !important;
        border: 1px solid rgba(15, 23, 42, 0.08) !important;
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
        background: rgba(255, 255, 255, 0.42) !important;
        border: 1px solid rgba(255, 255, 255, 0.45) !important;
        border-radius: 6px !important;
      }

      html.agy-wp-active pre {
        background: rgba(255, 255, 255, 0.78) !important;
        backdrop-filter: blur(12px) !important;
        -webkit-backdrop-filter: blur(12px) !important;
        border: 1px solid rgba(255, 255, 255, 0.72) !important;
        border-radius: 12px !important;
      }

      html.agy-wp-active .agy-inset-shell .bg-muted {
        background: rgba(255, 255, 255, 0.40) !important;
        backdrop-filter: blur(10px) !important;
        -webkit-backdrop-filter: blur(10px) !important;
        border-color: rgba(255, 255, 255, 0.48) !important;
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

  function resolveSelectedWallpaper() {
    const id = state.config.selectedId;
    if (!id) return null;
    return state.wallpapers.find((w) => w.id === id && w.kind !== 'scene') || null;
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

  function updateBackgroundMedia() {
    const layer = ensureBgLayer();
    if (!layer) return;
    const slot = layer.querySelector('#agy-wp-media-slot');
    if (!slot) return;

    const item = resolveSelectedWallpaper();
    const isActive = Boolean(state.config.enabled && state.config.selectedId && item);

    document.documentElement.classList.toggle('agy-wp-active', isActive);
    if (!isActive) {
      if (currentMediaKey) {
        slot.innerHTML = '';
        currentMediaKey = '';
      }
      clearZones();
      return;
    }

    const activeTimeSlot = item.kind === 'timevar' ? resolveActiveTimeSlot(item) : null;
    const effectiveMediaUrl = activeTimeSlot ? activeTimeSlot.mediaUrl : item.mediaUrl;
    const effectiveKind = item.kind === 'timevar' ? 'video' : item.kind;
    const nextKey = `${item.id}|${effectiveKind}|${effectiveMediaUrl}`;
    const prevItemId = currentMediaKey ? currentMediaKey.split('|')[0] : '';
    const isSameTimevarCrossfade = Boolean(item.kind === 'timevar' && prevItemId === item.id && currentMediaKey !== nextKey);

    if (currentMediaKey !== nextKey) {
      currentMediaKey = nextKey;
      const fullUrl = `${SERVER_URL}${effectiveMediaUrl}`;
      if (effectiveKind === 'video') {
        const video = document.createElement('video');
        video.className = 'agy-wp-media';
        video.autoplay = true;
        video.loop = true;
        video.muted = true;
        video.playsInline = true;
        video.src = fullUrl;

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
        img.src = fullUrl;
        img.alt = '';
        slot.appendChild(img);
      } else if (effectiveKind === 'web') {
        slot.innerHTML = '';
        const iframe = document.createElement('iframe');
        iframe.className = 'agy-wp-media';
        iframe.src = fullUrl;
        iframe.sandbox = 'allow-scripts allow-same-origin';
        slot.appendChild(iframe);
      }
    } else {
      const vids = slot.querySelectorAll('video');
      for (const vid of vids) {
        if (state.config.paused && !vid.paused) vid.pause();
        if (!state.config.paused && vid.paused) vid.play().catch(() => {});
      }
    }
    scheduleZoneTagging();
  }

  // ============================================================================
  // Smart Light-Glass DOM Zone Tagger
  // ============================================================================
  let zoneTimer = null;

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

  function isLightSolidColor(c) {
    if (!c || c.a < 0.72) return false;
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

    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 800;
    const root = document.querySelector('#root') || document.body;
    if (!root) return;

    const nextZones = new Map();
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
      if (ir.top < vh * 0.35) continue; // focus on bottom chat composer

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
          const bg = parseRgba(getComputedStyle(inner).backgroundColor);
          if (isLightSolidColor(bg)) {
            setZone(inner, 'composer-inner');
          }
        }
      }
    }

    // 2. Scan structural containers incrementally (zero flicker during drag/resize)
    const allEls = root.querySelectorAll('aside, header, main, section, div');
    for (const el of allEls) {
      if (isSkippedSubtree(el)) continue;
      if (nextZones.has(el)) continue;

      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;

      const st = getComputedStyle(el);
      if (st.position === 'fixed' && Number(st.zIndex) >= 40) continue;

      // White linear-gradient fade masks above composer
      if (
        st.pointerEvents === 'none' &&
        st.backgroundImage &&
        st.backgroundImage.includes('linear-gradient') &&
        st.backgroundImage.includes('255, 255, 255')
      ) {
        setZone(el, 'fade-mask');
        continue;
      }

      // Active sidebar conversation row with solid highlight
      if (el.classList.contains('agy-sidebar-row')) {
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

      // Left-docked true sidebar (never tag <nav> breadcrumbs or scrollbar rail)
      const isTrueSidebar =
        (el.classList.contains('bg-sidebar') || el.tagName === 'ASIDE') &&
        r.left <= 16 &&
        r.width >= 180 &&
        r.width <= Math.min(480, vw * 0.45) &&
        r.height >= vh * 0.55;

      if (isTrueSidebar && !(el.parentElement && el.parentElement.closest('[data-agy-zone="sidebar"]'))) {
        setZone(el, 'sidebar');
        const innerEls = el.querySelectorAll('div, ul');
        for (const inner of innerEls) {
          const ir = inner.getBoundingClientRect();
          if (ir.width > 120 && ir.height > 120) {
            const ibg = parseRgba(getComputedStyle(inner).backgroundColor);
            if (isLightSolidColor(ibg)) {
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
        if (isLightSolidColor(bg)) {
          setZone(el, 'aux-pane');
          continue;
        }
      }

      // Large opaque light shell blocking the wallpaper (tolerant width threshold for split panes)
      if (r.width >= Math.min(220, vw * 0.18) && r.height >= vh * 0.40) {
        const bg = parseRgba(st.backgroundColor);
        if (isLightSolidColor(bg)) {
          setZone(el, 'shell');
        }
      }
    }

    // Apply incremental diff to DOM so elements never flicker back to opaque white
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

  function scheduleZoneTagging() {
    if (zoneTimer) clearTimeout(zoneTimer);
    zoneTimer = setTimeout(tagZones, 120);
  }

  let observerStarted = false;
  let activeObserver = null;
  function startObserver() {
    if (observerStarted || !document.body) return;
    observerStarted = true;
    activeObserver = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.target && (m.target.id === 'agy-wp-host' || m.target.id === 'agy-wp-bg-layer')) continue;
        if (m.attributeName === 'data-agy-zone' || m.attributeName === 'class') continue;
        scheduleZoneTagging();
        break;
      }
    });
    activeObserver.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('resize', scheduleZoneTagging, { passive: true });
    window.addEventListener('pointerup', scheduleZoneTagging, { passive: true });
  }

  let scenePollTimer = null;
  let timevarClockTimer = null;

  function onTimevarClockTick() {
    const item = resolveSelectedWallpaper();
    if (item && item.kind === 'timevar') {
      updateBackgroundMedia();
      renderTimevarBar();
    }
  }

  window.__AGY_WP_TEARDOWN__ = () => {
    if (zoneTimer) clearTimeout(zoneTimer);
    if (scenePollTimer) clearInterval(scenePollTimer);
    if (timevarClockTimer) clearInterval(timevarClockTimer);
    document.removeEventListener('visibilitychange', onTimevarClockTick);
    if (activeObserver) {
      try { activeObserver.disconnect(); } catch {}
      activeObserver = null;
    }
    window.removeEventListener('resize', scheduleZoneTagging);
    window.removeEventListener('pointerup', scheduleZoneTagging);
    const oldStyle = document.getElementById(STYLE_ID);
    if (oldStyle) oldStyle.remove();
    const oldHost = document.getElementById('agy-wp-host');
    if (oldHost) oldHost.remove();
  };

  // ============================================================================
  // Config Application & Server Sync
  // ============================================================================
  function applyCssVars(cfg) {
    const rootStyle = document.documentElement.style;
    rootStyle.setProperty('--agy-veil-alpha', String(cfg.veilOpacity ?? 0.36));
    rootStyle.setProperty('--agy-sidebar-alpha', String(cfg.sidebarOpacity ?? 0));
    rootStyle.setProperty('--agy-input-alpha', String(cfg.inputOpacity ?? 0.56));
    rootStyle.setProperty('--agy-content-alpha', String(cfg.contentOpacity ?? 0.86));
    rootStyle.setProperty('--agy-blur', `${cfg.blurPx ?? 14}px`);
    rootStyle.setProperty('--agy-brightness', String(cfg.brightness ?? 1.04));
    rootStyle.setProperty('--agy-saturation', String(cfg.saturation ?? 1.05));
    document.documentElement.classList.toggle('agy-wp-sidebar-tinted', Number(cfg.sidebarOpacity ?? 0) > 0.01);
  }

  window.__AGY_WP_APPLY__ = (nextCfg) => {
    const prevHideAdult = Boolean(state.config.hideAdult);
    state.config = { ...state.config, ...(nextCfg || {}) };
    const nextHideAdult = Boolean(state.config.hideAdult);
    const missingSelected = Boolean(
      state.config.selectedId && !state.wallpapers.some((w) => w.id === state.config.selectedId)
    );
    ensureGlobalStyle();
    applyCssVars(state.config);
    updateBackgroundMedia();
    syncUiControls();
    if (prevHideAdult !== nextHideAdult || missingSelected) {
      loadWallpapers(false);
    }
  };

  let saveDebounce = null;
  async function savePatch(patch, immediate = false) {
    state.config = { ...state.config, ...patch };
    applyCssVars(state.config);
    updateBackgroundMedia();
    syncUiControls();

    const doPost = async () => {
      try {
        await fetch(`${SERVER_URL}/api/config`, {
          method: 'POST',
          headers: apiHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify(patch),
        });
      } catch {
        // ignore transient errors
      }
    };
    if (immediate) {
      if (saveDebounce) clearTimeout(saveDebounce);
      await doPost();
    } else {
      if (saveDebounce) clearTimeout(saveDebounce);
      saveDebounce = setTimeout(doPost, 160);
    }
  }

  async function loadWallpapers(refresh = false) {
    try {
      const res = await fetch(`${SERVER_URL}/api/wallpapers${refresh ? '?refresh=1' : ''}`);
      if (!res.ok) return;
      const data = await res.json();
      state.wallpapers = Array.isArray(data.items) ? data.items : [];
      state.counts = data.counts || state.counts;
      updateBackgroundMedia();
      renderGrid();
      renderMetaLine();
      renderTimevarBar();
    } catch {
      // ignore
    }
  }

  async function loadSplash() {
    try {
      const res = await fetch(`${SERVER_URL}/api/splash`);
      if (!res.ok) return;
      state.splash = await res.json();
      renderSplashTab();
    } catch {
      // ignore
    }
  }

  async function pollSceneStatus() {
    try {
      const res = await fetch(`${SERVER_URL}/api/scene/status`);
      if (!res.ok) return;
      const prevActive = Boolean(state.sceneStatus.active);
      const data = await res.json();
      state.sceneStatus = { ...state.sceneStatus, ...data };
      if (!data.active && scenePollTimer) {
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
    try {
      await fetch(`${SERVER_URL}/api/scene/cancel`, {
        method: 'POST',
        headers: apiHeaders(),
      });
    } catch {}
    if (scenePollTimer) {
      clearInterval(scenePollTimer);
      scenePollTimer = null;
    }
    state.sceneStatus = {
      active: false,
      id: '',
      title: '',
      stage: 'idle',
      progress: 0,
      message: '',
      error: '',
      resultId: '',
    };
    renderSceneBanner();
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
          font-family: "Segoe UI", "PingFang SC", "Microsoft YaHei UI", system-ui, sans-serif;
          color: #1e293b;
        }
        * { box-sizing: border-box; }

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

        .panel {
          pointer-events: auto;
          position: fixed;
          width: 426px;
          max-width: calc(100vw - 28px);
          max-height: min(76vh, 660px);
          display: none;
          flex-direction: column;
          background: rgba(255, 255, 255, 0.88);
          backdrop-filter: blur(28px) saturate(1.35);
          -webkit-backdrop-filter: blur(28px) saturate(1.35);
          border: 1px solid rgba(15, 23, 42, 0.08);
          border-radius: 18px;
          box-shadow: 0 22px 54px rgba(15, 23, 42, 0.14);
          overflow: hidden;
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
          padding: 10px 16px 8px;
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
        .tabs {
          display: grid;
          grid-template-columns: repeat(5, 1fr);
          background: rgba(241, 245, 249, 0.85);
          padding: 3px;
          border-radius: 10px;
          gap: 2px;
        }
        .tab {
          border: none;
          background: transparent;
          color: #64748b;
          font-size: 11.5px;
          font-weight: 500;
          padding: 5px 2px;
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
          min-height: 180px;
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
      </style>

      <button class="trigger" id="triggerBtn" title="壁纸与浅色外观">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
          <rect x="3" y="4" width="18" height="16" rx="3.5"></rect>
          <circle cx="8.5" cy="9.5" r="1.4"></circle>
          <path d="M21 15l-4.5-4.5a1.5 1.5 0 0 0-2.1 0L6 19"></path>
        </svg>
      </button>

      <div class="panel" id="panel">
        <div class="head">
          <div class="title-wrap">
            <span class="title">壁纸与浅色玻璃</span>
            <span class="meta" id="metaLine"></span>
          </div>
          <div class="head-actions">
            <button class="icon-btn" id="pauseBtn" title="暂停/播放动态背景">暂停</button>
            <button class="switch" id="enableSwitch" title="启用/关闭壁纸"></button>
            <button class="icon-btn round" id="closeBtn" title="收起">×</button>
          </div>
        </div>

        <div class="toolbar">
          <div class="tabs" id="tabs">
            <button class="tab active" data-tab="all">全部</button>
            <button class="tab" data-tab="video">视频</button>
            <button class="tab" data-tab="scene">场景</button>
            <button class="tab" data-tab="custom">自定义</button>
            <button class="tab" data-tab="splash">开机</button>
          </div>
          <div class="search-row" id="searchRow">
            <input class="search" id="searchInput" type="text" placeholder="搜索壁纸名称..." />
            <button class="icon-btn" id="openCustomBtn" title="打开自定义壁纸目录">目录</button>
            <button class="icon-btn" id="refreshBtn" title="重新扫描壁纸">刷新</button>
          </div>
          <div class="filter-row" id="filterRow">
            <div class="filter-left">
              <span>隐藏成人/敏感内容</span>
              <span class="filter-badge" id="adultBadge">安全过滤</span>
            </div>
            <button class="switch" id="hideAdultSwitch" title="切换是否隐藏 Mature / Questionable 内容"></button>
          </div>
          <div class="rec-banner" id="recBanner"></div>
          <div class="timevar-bar" id="timevarBar"></div>
        </div>

        <div class="body" id="bodyArea"></div>

        <div class="footer" id="footerArea">
          <div class="slider-head" id="slidersToggle">
            <span>浅色玻璃微调</span>
            <button class="icon-btn" id="resetLookBtn" type="button">恢复默认</button>
          </div>
          <div class="sliders-grid" id="slidersGrid">
            <div class="slider-item">
              <div class="slider-label"><span>浅白柔光</span><span id="valVeil">36%</span></div>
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
      searchRow: shadow.getElementById('searchRow'),
      filterRow: shadow.getElementById('filterRow'),
      adultBadge: shadow.getElementById('adultBadge'),
      hideAdultSwitch: shadow.getElementById('hideAdultSwitch'),
      recBanner: shadow.getElementById('recBanner'),
      timevarBar: shadow.getElementById('timevarBar'),
      searchInput: shadow.getElementById('searchInput'),
      openCustomBtn: shadow.getElementById('openCustomBtn'),
      refreshBtn: shadow.getElementById('refreshBtn'),
      bodyArea: shadow.getElementById('bodyArea'),
      footerArea: shadow.getElementById('footerArea'),
      resetLookBtn: shadow.getElementById('resetLookBtn'),
      rngVeil: shadow.getElementById('rngVeil'),
      rngSidebar: shadow.getElementById('rngSidebar'),
      rngInput: shadow.getElementById('rngInput'),
      rngBlur: shadow.getElementById('rngBlur'),
      valVeil: shadow.getElementById('valVeil'),
      valSidebar: shadow.getElementById('valSidebar'),
      valInput: shadow.getElementById('valInput'),
      valBlur: shadow.getElementById('valBlur'),
    };

    positionTriggerAndPanel();
    bindUiEvents();
    syncUiControls();
    renderMetaLine();
    renderGrid();
  }

  function positionTriggerAndPanel() {
    if (!refs.triggerBtn || !refs.panel) return;
    const pos = state.config.buttonPos || { right: 18, bottom: 18 };
    const right = Math.max(8, Math.min(window.innerWidth - 52, Number(pos.right) || 18));
    const bottom = Math.max(8, Math.min(window.innerHeight - 52, Number(pos.bottom) || 18));

    refs.triggerBtn.style.right = `${right}px`;
    refs.triggerBtn.style.bottom = `${bottom}px`;

    const panelRight = Math.max(12, Math.min(window.innerWidth - 438, right));
    const spaceAbove = window.innerHeight - bottom - 46;
    if (spaceAbove >= 320 || bottom < window.innerHeight * 0.5) {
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
      } else {
        togglePanel();
      }
    });

    refs.closeBtn.addEventListener('click', () => togglePanel(false));

    refs.enableSwitch.addEventListener('click', () => {
      savePatch({ enabled: !state.config.enabled }, true);
    });

    refs.hideAdultSwitch.addEventListener('click', async () => {
      await savePatch({ hideAdult: !state.config.hideAdult }, true);
      await loadWallpapers(false);
    });

    refs.pauseBtn.addEventListener('click', () => {
      savePatch({ paused: !state.config.paused }, true);
    });

    refs.tabs.addEventListener('click', (e) => {
      const btn = e.target.closest('.tab');
      if (!btn) return;
      state.activeTab = btn.dataset.tab;
      for (const t of refs.tabs.querySelectorAll('.tab')) {
        t.classList.toggle('active', t === btn);
      }
      const isSplash = state.activeTab === 'splash';
      refs.searchRow.style.display = isSplash ? 'none' : 'flex';
      refs.filterRow.style.display = isSplash ? 'none' : 'flex';
      refs.footerArea.style.display = isSplash ? 'none' : 'flex';
      if (isSplash) {
        loadSplash();
      } else {
        renderGrid();
      }
    });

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
        veilOpacity: DEFAULT_UI.veilOpacity,
        sidebarOpacity: DEFAULT_UI.sidebarOpacity,
        inputOpacity: DEFAULT_UI.inputOpacity,
        blurPx: DEFAULT_UI.blurPx,
      }, true);
    });

    const bindSlider = (el, key) => {
      el.addEventListener('input', () => {
        savePatch({ [key]: Number(el.value) }, false);
      });
      el.addEventListener('change', () => {
        savePatch({ [key]: Number(el.value) }, true);
      });
    };
    bindSlider(refs.rngVeil, 'veilOpacity');
    bindSlider(refs.rngSidebar, 'sidebarOpacity');
    bindSlider(refs.rngInput, 'inputOpacity');
    bindSlider(refs.rngBlur, 'blurPx');

    window.addEventListener('resize', positionTriggerAndPanel, { passive: true });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && state.panelOpen) {
        togglePanel(false);
      }
    });
  }

  function togglePanel(force) {
    state.panelOpen = typeof force === 'boolean' ? force : !state.panelOpen;
    refs.panel.classList.toggle('open', state.panelOpen);
    refs.triggerBtn.classList.toggle('active', state.panelOpen);
    if (state.panelOpen) {
      positionTriggerAndPanel();
      loadWallpapers(false);
      if (state.activeTab === 'splash') loadSplash();
      pollSceneStatus();
    }
  }

  function syncUiControls() {
    if (!refs.enableSwitch) return;
    const c = state.config;
    refs.enableSwitch.classList.toggle('on', Boolean(c.enabled));
    if (refs.hideAdultSwitch) {
      refs.hideAdultSwitch.classList.toggle('on', Boolean(c.hideAdult));
    }
    refs.pauseBtn.textContent = c.paused ? '播放' : '暂停';
    refs.rngVeil.value = String(c.veilOpacity);
    refs.rngSidebar.value = String(c.sidebarOpacity);
    refs.rngInput.value = String(c.inputOpacity);
    refs.rngBlur.value = String(c.blurPx);
    refs.valVeil.textContent = `${Math.round(c.veilOpacity * 100)}%`;
    refs.valSidebar.textContent = `${Math.round(c.sidebarOpacity * 100)}%`;
    refs.valInput.textContent = `${Math.round(c.inputOpacity * 100)}%`;
    refs.valBlur.textContent = `${Math.round(c.blurPx)}px`;

    // Update active ring in grid
    const cards = refs.bodyArea ? refs.bodyArea.querySelectorAll('.card[data-id]') : [];
    for (const card of cards) {
      const targetId = card.dataset.applyId || card.dataset.id;
      card.classList.toggle('active', targetId === (c.selectedId || ''));
    }
    renderTimevarBar();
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
    const total = state.counts.total || 0;
    const scene = state.counts.scene || 0;
    const parts = [];
    if (total > 0) parts.push(`可用 ${total}`);
    if (scene > 0) parts.push(`场景 ${scene}`);
    refs.metaLine.textContent = parts.join(' · ');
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
    const bannerKey = `${st.stage}|${st.id}|${st.resultId}|${st.error}`;
    const shouldShow =
      st.active ||
      ((st.stage === 'done' || st.stage === 'error') && bannerKey !== state.dismissedBannerKey);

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
      : (st.stage === 'done' ? `录制完成：${escapeHtml(st.title || '')}` : `录制失败`);
    const msgText = st.stage === 'error' && st.error ? st.error : (st.message || '');

    refs.recBanner.innerHTML = `
      <div class="rec-top">
        <strong>${titleText}</strong>
        <button class="icon-btn" id="recBannerBtn" type="button">${st.active ? '取消' : '关闭'}</button>
      </div>
      <div class="rec-msg">${escapeHtml(msgText)}</div>
      ${st.active ? `<div class="rec-bar-bg"><div class="rec-bar-fill" style="width:${Math.max(5, Math.min(100, Number(st.progress) || 5))}%"></div></div>` : ''}
    `;

    const btn = shadow.getElementById('recBannerBtn');
    if (btn) {
      btn.addEventListener('click', () => {
        if (st.active) {
          cancelSceneRecording();
        } else {
          state.dismissedBannerKey = bannerKey;
          renderSceneBanner();
        }
      });
    }
  }

  function renderGrid() {
    if (!refs.bodyArea || state.activeTab === 'splash') return;
    const isSceneTab = state.activeTab === 'scene';
    let items = state.wallpapers;
    if (state.activeTab === 'all') {
      items = items.filter((w) => w.kind !== 'scene');
    } else if (state.activeTab === 'video') {
      items = items.filter((w) => w.source === 'workshop' && (w.kind === 'video' || w.kind === 'web'));
    } else if (isSceneTab) {
      items = items.filter((w) => w.kind === 'scene');
    } else if (state.activeTab === 'custom') {
      items = items.filter((w) => w.source === 'custom');
    }
    if (state.search) {
      items = items.filter((w) => w.title.toLowerCase().includes(state.search));
    }

    const frag = document.createDocumentFragment();

    // Scene tab header: either guide text or inline record action bar
    if (isSceneTab) {
      const pendingItem = state.pendingSceneId
        ? items.find((w) => w.id === state.pendingSceneId) || state.wallpapers.find((w) => w.id === state.pendingSceneId)
        : null;

      if (pendingItem && !state.sceneStatus.active) {
        const actionBox = document.createElement('div');
        actionBox.className = 'scene-action';
        const hasTv = Boolean(pendingItem.hasTimeSlots);
        actionBox.innerHTML = `
          <div class="scene-action-title">场景：${escapeHtml(pendingItem.title)}</div>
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
          <label class="row-between" style="font-size:11.5px; cursor:pointer; user-select:none; color:#3730a3;">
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
      } else {
        const guide = document.createElement('div');
        guide.className = 'scene-guide';
        guide.textContent = `共 ${items.length} 个场景壁纸 · 支持自动拉起 WE 一键转无缝循环 MP4（绝不改桌面壁纸，录完自动关窗）；标有「已入库」的可直接点击使用。`;
        frag.appendChild(guide);
      }
    }

    const grid = document.createElement('div');
    grid.className = 'grid';

    // Always provide a quick "纯白原版" card at the start of "all" when not searching
    if (state.activeTab === 'all' && !state.search) {
      const vanilla = document.createElement('div');
      vanilla.className = `card vanilla${!state.config.selectedId ? ' active' : ''}`;
      vanilla.dataset.id = '';
      vanilla.textContent = '纯白原版';
      vanilla.addEventListener('click', () => {
        savePatch({ selectedId: '' }, true);
      });
      grid.appendChild(vanilla);
    }

    for (const item of items) {
      const isScene = item.kind === 'scene';
      const applyId = isScene ? (item.recordedId || '') : item.id;
      const isActive = Boolean(applyId && state.config.selectedId === applyId);
      const isPending = Boolean(isScene && state.pendingSceneId === item.id);

      const card = document.createElement('div');
      card.className = `card${isActive ? ' active' : ''}${isPending ? ' pending-rec' : ''}`;
      card.dataset.id = item.id;
      if (applyId) card.dataset.applyId = applyId;
      card.title = item.title;

      if (item.hasThumb && item.thumbUrl) {
        const img = document.createElement('img');
        img.loading = 'lazy';
        img.src = `${SERVER_URL}${item.thumbUrl}`;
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

      if (item.kind === 'timevar') {
        const tvBadge = document.createElement('div');
        tvBadge.className = 'card-badge timevar';
        tvBadge.textContent = `全天候 ${Array.isArray(item.slots) ? item.slots.length : ''}时段`;
        card.appendChild(tvBadge);
      } else if (isScene) {
        const badge = document.createElement('div');
        badge.className = `card-badge${item.recordedId ? ' recorded' : (item.hasTimeSlots ? ' timevar' : '')}`;
        badge.textContent = item.recordedId
          ? '已入库'
          : (item.hasTimeSlots ? `${item.timeSlotCount}时段` : '录制');
        card.appendChild(badge);

        if (item.recordedId) {
          const reBtn = document.createElement('button');
          reBtn.className = 'card-rerecord';
          reBtn.type = 'button';
          reBtn.textContent = '重录';
          reBtn.title = '重新录制该场景壁纸';
          reBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            state.pendingSceneId = item.id;
            renderGrid();
            if (refs.bodyArea) refs.bodyArea.scrollTop = 0;
          });
          card.appendChild(reBtn);
        }
      }

      const cap = document.createElement('div');
      cap.className = 'card-caption';
      cap.textContent = item.title;
      card.appendChild(cap);

      card.addEventListener('click', () => {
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

    refs.bodyArea.innerHTML = '';
    if (grid.children.length === 0) {
      refs.bodyArea.appendChild(frag);
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.innerHTML = state.activeTab === 'custom'
        ? '自定义文件夹暂无壁纸<br/>可在「场景」页录制入库，或点右上「目录」放入 .mp4 / .gif / 图片再点「刷新」。'
        : '没有找到匹配的壁纸。';
      refs.bodyArea.appendChild(empty);
    } else {
      frag.appendChild(grid);
      refs.bodyArea.appendChild(frag);
    }
  }

  function renderSplashTab() {
    if (!refs.bodyArea || state.activeTab !== 'splash') return;
    const sp = state.splash || { enabled: state.config.splashEnabled, muted: state.config.splashMuted, volume: state.config.splashVolume, activeFile: '', files: [] };
    const vol = typeof state.config.splashVolume === 'number' ? state.config.splashVolume : 0.6;
    const muted = Boolean(state.config.splashMuted);
    const volText = `${Math.round(vol * 100)}%${muted ? '（已静音）' : ''}`;

    const box = document.createElement('div');
    box.className = 'splash-box';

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
    loadWallpapers(false);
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
