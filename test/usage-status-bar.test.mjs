import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, copyFile, writeFile, appendFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import {
  DEFAULT_USAGE_BAR_CONFIG,
  sanitizeUsageBarConfig,
  parseQuotaTsv,
  formatModelShort,
  detectModelFamily,
  createUsageStatusBarService,
} from '../lib/usage-status-bar.mjs';

const chromium = [
  process.env.CHROME_BIN,
  process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'Google/Chrome/Application/chrome.exe'),
  process.env['ProgramFiles(x86)'] && path.join(process.env['ProgramFiles(x86)'], 'Microsoft/Edge/Application/msedge.exe'),
  '/usr/bin/chromium',
  '/usr/bin/google-chrome',
].find((exe) => exe && existsSync(exe));

test('sanitizeUsageBarConfig, parseQuotaTsv and model helpers handle edge cases cleanly', () => {
  const cfg = sanitizeUsageBarConfig({
    enabled: 0,
    style: 'invalid-style',
    showClaude: false,
    showContextWarning: false,
    contextLimitK: 512,
    contextWarnAtK: 400,
  });
  assert.equal(cfg.enabled, false);
  assert.equal(cfg.showClaude, false);
  assert.equal(cfg.showContextWarning, false);
  assert.equal(cfg.contextLimitK, 512);
  assert.equal(cfg.contextWarnAtK, 400);
  assert.equal(sanitizeUsageBarConfig({ contextLimitK: 99999 }).contextLimitK, 2048);
  assert.equal(sanitizeUsageBarConfig({ contextWarnAtK: 10 }).contextWarnAtK, 50);
  assert.equal(cfg.showGemini, DEFAULT_USAGE_BAR_CONFIG.showGemini);
  assert.equal('style' in cfg, false);
  assert.equal(cfg.overlapMode, 'fade');
  assert.equal(cfg.idleOpacity, 0.45);
  assert.equal(sanitizeUsageBarConfig({ overlapMode: 'watermark', idleOpacity: 0.35 }).overlapMode, 'watermark');
  assert.equal(sanitizeUsageBarConfig({ overlapMode: 'watermark', idleOpacity: 0.35 }).idleOpacity, 0.35);
  assert.equal(sanitizeUsageBarConfig({ overlapMode: 'reserved', idleOpacity: 5 }).idleOpacity, 0.85);
  assert.equal(sanitizeUsageBarConfig({ overlapMode: 'bad', idleOpacity: 0.01 }).overlapMode, 'fade');
  assert.equal(sanitizeUsageBarConfig({ overlapMode: 'bad', idleOpacity: 0.01 }).idleOpacity, 0.2);

  const tsv = [
    'Gemini Models\tWeekly Limit Remaining\t89%\t2026-12-27T08:23:40Z',
    'Gemini Models\tFive Hour Limit Remaining\t59%\t2026-12-25T09:56:58Z',
    'Claude and GPT models\tWeekly Limit Remaining\t100%\t1970-01-01T00:00:00Z',
    'Claude and GPT models\tFive Hour Limit Remaining\t82%\t2026-12-25T11:00:00Z',
  ].join('\r\n');
  const parsed = parseQuotaTsv(tsv);
  assert.ok(parsed);
  assert.equal(parsed.gemini.fiveH.remainingPct, 59);
  assert.equal(parsed.gemini.weekly.remainingPct, 89);
  assert.equal(parsed.claude_gpt.fiveH.remainingPct, 82);
  assert.equal(parsed.claude_gpt.weekly.remainingPct, 100);
  assert.equal(parsed.claude_gpt.weekly.resetMs, null);
  assert.equal(parsed.claude, null);
  assert.equal(parsed.gpt, null);

  const splitTsv = [
    'Claude Models\tFive Hour Limit Remaining\t75%\t2026-12-25T11:00:00Z',
    'GPT Models\tFive Hour Limit Remaining\t90%\t2026-12-25T11:00:00Z',
  ].join('\n');
  const splitParsed = parseQuotaTsv(splitTsv);
  assert.equal(splitParsed.claude.fiveH.remainingPct, 75);
  assert.equal(splitParsed.gpt.fiveH.remainingPct, 90);
  assert.equal(splitParsed.claude_gpt, null);

  const ttyTable = [
    'Quota:',
    'Gemini Models          Weekly Limit Remaining     91%   2027-01-03 16:23 CST',
    'Gemini Models          Five Hour Limit Remaining  68%   2026-12-29 01:36 CST',
    'Claude and GPT models  Weekly Limit Remaining     100%  1970-01-01 08:00 CST',
    'Claude and GPT models  Five Hour Limit Remaining  100%  1970-01-01 08:00 CST',
  ].join('\r\n');
  const ttyParsed = parseQuotaTsv(ttyTable);
  assert.ok(ttyParsed);
  assert.equal(ttyParsed.gemini.weekly.remainingPct, 91);
  assert.equal(ttyParsed.gemini.fiveH.remainingPct, 68);
  assert.equal(ttyParsed.gemini.fiveH.resetMs, new Date(2026, 11, 29, 1, 36, 0).getTime());
  assert.equal(ttyParsed.claude_gpt.weekly.remainingPct, 100);
  assert.equal(ttyParsed.claude_gpt.weekly.resetMs, null);

  assert.equal(formatModelShort('gemini-4-carbon-high'), 'Gemini 4 Carbon');
  assert.equal(formatModelShort('claude-sonnet-4-5'), 'Claude Sonnet');
  assert.equal(detectModelFamily('claude-sonnet-4'), 'claude');
  assert.equal(detectModelFamily('gpt-oss-120b'), 'gpt');
  assert.equal(detectModelFamily('gemini-4-neon-high'), 'gemini');
});

test('usage service supports Chinese/space paths, incremental JSONL appending, traversal guard and agy auto-install', async (t) => {
  const baseTmp = await mkdtemp(path.join(os.tmpdir(), 'agy-状态条 边界-'));
  t.after(() => rm(baseTmp, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 }));

  const brainRoot = path.join(baseTmp, 'brain 目录');
  const convId = '11111111-2222-3333-4444-555555555555';
  const logDir = path.join(brainRoot, convId, '.system_generated', 'logs');
  await mkdir(logDir, { recursive: true });
  const txPath = path.join(logDir, 'transcript.jsonl');

  await writeFile(
    txPath,
    JSON.stringify({
      step_index: 1,
      model: 'gemini-4-carbon-high',
      input_tokens: 10000,
      cache_read_tokens: 90000,
      output_tokens: 800,
      created_at: '2026-12-25T06:00:00Z',
    }) + '\n',
    'utf8'
  );

  let binaryInstalled = false;
  let usageCallCount = 0;
  let currentCfg = { ...DEFAULT_USAGE_BAR_CONFIG };

  const svc = createUsageStatusBarService({
    installRoot: baseTmp,
    brainRoot,
    getUsageBarConfig: () => currentCfg,
    resolveBinaryOverride: () => (
      binaryInstalled
        ? { found: true, exePath: 'C:\\fake\\agy.exe', version: '1.5.19', mtimeMs: 1 }
        : { found: false, exePath: '', version: '', mtimeMs: 0 }
    ),
    execUsageOverride: async () => {
      usageCallCount++;
      return [
        'Gemini Models\tFive Hour Limit Remaining\t64%\t2026-12-25T10:00:00Z',
        'Claude and GPT models\tFive Hour Limit Remaining\t95%\t2026-12-25T10:00:00Z',
      ].join('\n');
    },
    runInstallOverride: async () => {
      await new Promise((r) => setTimeout(r, 40));
      binaryInstalled = true;
    },
  });
  t.after(() => svc.dispose());

  // 1. Missing agy binary: context works locally, quota reports depStatus='missing', zero agy invocations
  const snap1 = await svc.collectSnapshot({ conversationId: convId });
  assert.equal(snap1.quota.depStatus, 'missing');
  assert.equal(usageCallCount, 0);
  assert.equal(snap1.context.contextTokens, 100000);
  assert.equal(snap1.context.cacheHitRate, 90);
  assert.equal(snap1.context.modelLabel, 'Gemini 4 Carbon');

  // 2. Path traversal attempt in conversationId is rejected safely
  const traversalSnap = await svc.collectSnapshot({ conversationId: '../../Windows/System32', isNewChat: true });
  assert.equal(traversalSnap.context.conversationId, '');
  assert.equal(traversalSnap.context.isNewChat, true);

  // 3. Incremental append with a trailing incomplete JSON line (streaming safety)
  await appendFile(
    txPath,
    JSON.stringify({
      step_index: 2,
      model: 'claude-sonnet-4',
      input_tokens: 25000,
      cache_read_tokens: 150000,
      output_tokens: 1200,
      created_at: '2026-12-25T06:02:00Z',
    }) + '\n{"step_index":3,"model":"claude-sonnet-4","input_tok',
    'utf8'
  );

  const snap2 = await svc.collectSnapshot({ conversationId: convId });
  assert.equal(snap2.context.turnCount, 2);
  assert.equal(snap2.context.contextTokens, 175000);
  assert.equal(snap2.context.overRecommended, true); // 175K >= 170K (85% of 200K Claude window)
  assert.equal(snap2.context.modelFamily, 'claude');

  // Complete the trailing line 3
  await appendFile(
    txPath,
    'ens":10000,"cache_read_tokens":170000,"output_tokens":500,"created_at":"2026-12-25T06:03:00Z"}\n',
    'utf8'
  );
  const snap3 = await svc.collectSnapshot({ conversationId: convId });
  assert.equal(snap3.context.turnCount, 3);
  assert.equal(snap3.context.contextTokens, 180000);

  // 4. One-click install transitions missing -> installing -> installed + auto quota refresh
  const installingSnap = await svc.startInstallAgy({ conversationId: convId });
  assert.equal(installingSnap.quota.depStatus, 'installing');
  await new Promise((r) => setTimeout(r, 90));

  const readySnap = await svc.collectSnapshot({ conversationId: convId });
  assert.equal(readySnap.quota.depStatus, 'installed');
  assert.equal(readySnap.quota.depVersion, '1.5.19');
  assert.equal(readySnap.quota.groups.gemini.fiveH.remainingPct, 64);
  assert.equal(readySnap.quota.groups.claude_gpt.fiveH.remainingPct, 95);
  assert.equal(usageCallCount, 1);

  // 5. Turning all quota toggles off skips background agy calls
  currentCfg = { ...DEFAULT_USAGE_BAR_CONFIG, showGemini: false, showClaude: false };
  await svc.collectSnapshot({ conversationId: convId });
  assert.equal(usageCallCount, 1);
});

async function exerciseUsageBarAndPanel() {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const check = (ok, label) => { if (!ok) throw new Error(label); };
  try {
    await wait(350);
    const wpShadow = document.querySelector('#agy-wp-host')?.shadowRoot;
    const ubHost = document.querySelector('#agy-usage-status-bar');
    check(Boolean(wpShadow && ubHost && ubHost.shadowRoot), 'both wallpaper host and usage status bar mounted');
    // Verify default 'fade' mode: zero flow height, 25px bar, 1px gap, bottom fade mask applied to chat scroller
    check(ubHost.parentElement?.id === 'composerWrap' && ubHost.nextElementSibling?.id === 'composerOuter', 'status bar mounted cleanly outside above .surface-composer');
    const barEl = ubHost.shadowRoot.querySelector('.bar');
    const barCs = getComputedStyle(barEl);
    const barRect = barEl.getBoundingClientRect();
    const hostRect = ubHost.getBoundingClientRect();
    const compRect = document.getElementById('composerOuter').getBoundingClientRect();
    const scrollerEl = document.getElementById('chatScroller');
    check(ubHost.getAttribute('data-overlap') === 'fade', 'default overlap mode is fade');
    check(Math.round(hostRect.height) === 0, 'status bar host takes 0px flow height in fade mode');
    check(Math.round(barRect.height) === 25, 'status bar height is 25px');
    check(Math.round(compRect.top - barRect.bottom) === 1, 'status bar gap above composer is 1px');
    check(barCs.backgroundColor === 'rgba(0, 0, 0, 0)', 'status bar is transparent at rest');
    check(Math.abs(parseFloat(barCs.opacity) - 1) < 0.05, 'status bar stays crisp in fade mode while bottom chat fades');
    check(scrollerEl.getAttribute('data-agy-ub-fade') === '1', 'chat scroller receives smooth bottom fade mask in fade mode');
    check(barCs.pointerEvents === 'none', 'empty bar space passes clicks/selection through to chat/code underneath');
    check(getComputedStyle(ubHost.shadowRoot.querySelector('.items')).pointerEvents === 'auto', 'left metrics remain interactive for hover/click');
    check(ubHost.getAttribute('data-wp-active') === '1', 'status bar detects active wallpaper frosted-glass mode');
    check(wpShadow.getElementById('triggerBtn').style.display === 'none', 'redundant bottom-right trigger auto-hidden while status bar is mounted');

    // Initially fixture simulates missing agy CLI: bar shows context (180K/512K -> 65%) + install pill, no redundant right-end wallpaper icon
    const ubShadow = ubHost.shadowRoot;
    check(ubShadow.textContent.includes('上下文') && ubShadow.textContent.includes('65%'), 'context metric rendered without agy CLI');
    check(ubShadow.textContent.includes('安装 agy 检测额度'), 'missing agy dependency badge shown on bar');
    check(!ubShadow.getElementById('ubWallpaperBtn'), 'no redundant wallpaper icon inside status pill');

    // Verify no redundant wallpaper button in bar or popover footer
    check(!ubShadow.getElementById('ubOpenWallpaperBtn'), 'no redundant wallpaper button in popover footer');

    // Click "显示设置" inside status bar popover to jump straight to panel's 状态条 tab
    const setBtn = ubShadow.getElementById('ubOpenSettingsBtn');
    check(Boolean(setBtn), 'settings jump button rendered in popover');
    setBtn.click();
    await wait(80);
    check(wpShadow.getElementById('panel').classList.contains('open'), 'popover settings button opened wallpaper panel');
    check(wpShadow.querySelector('.tab[data-tab="usage"]').classList.contains('active'), 'panel jumped directly to usage tab');
    check(!wpShadow.querySelector('[data-ubkey="showGpt"]'), 'GPT toggle removed cleanly');

    // Trigger 1-click agy install from panel
    const installBtn = wpShadow.getElementById('ubInstallAgyBtn');
    check(Boolean(installBtn), '1-click install agy button shown in panel');
    installBtn.click();
    await wait(80);
    check(wpShadow.getElementById('bodyArea').textContent.includes('已就绪 v1.5.19'), 'panel reflects installed agy CLI version');

    // Confirm removed style switcher & multi-pool side-by-side toggle stay gone; enable context token count
    check(!wpShadow.getElementById('ubStyleGrid'), 'permanent glass style switcher removed cleanly');
    check(!wpShadow.getElementById('ubScopePills'), 'side-by-side quota scope toggle removed cleanly');

    wpShadow.querySelector('[data-ubkey="showContextTokens"]').click();
    await wait(120);

    // Force bar refresh after agy install: left has metrics only (no redundant Gemini label), right has official brand icon + model name
    window.__AGY_USAGE_BAR_INST__.onReconnect();
    await wait(120);
    const barText = ubShadow.querySelector('.bar').textContent;
    const itemsEl = ubShadow.querySelector('.items');
    const modelTxtEl = ubShadow.querySelector('.right .model-txt');
    const popText = ubShadow.querySelector('.popover').textContent;
    check(!itemsEl.querySelector('.pool-label'), 'left side has no redundant brand icon+label');
    check(Boolean(modelTxtEl && modelTxtEl.querySelector('.brand-ico')), 'right side model label prepends official brand icon');
    check(barText.includes('61%') && barText.includes('Gemini 4 Carbon'), 'active quota percentage and model name rendered on bar');
    check(!barText.includes('Claude'), 'bar stays single-line following active Gemini model');
    check(popText.includes('Claude') && !popText.includes('GPT') && popText.includes('92%'), 'popover displays Claude quota cleanly without GPT');
    check(barText.includes('180.0K'), 'optional context token count chip rendered on bar');

    // Switch theme to dark -> status bar updates data-theme="dark" immediately
    wpShadow.querySelector('#themePills [data-theme="dark"]').click();
    await wait(50);
    check(ubHost.getAttribute('data-theme') === 'dark', 'status bar syncs dark theme live');

    // Verify custom context limit preset (1M) and warning switch live update
    wpShadow.querySelector('[data-limitk="1000"]').click();
    await wait(50);
    check(ubShadow.querySelector('.bar').textContent.includes('82%'), 'switching context limit to 1M recalculates remaining percentage live (180K/1M -> 82%)');
    wpShadow.querySelector('[data-ubkey="showContextWarning"]').click();
    await wait(40);
    check(wpShadow.querySelector('[data-ubkey="showContextWarning"]').getAttribute('aria-pressed') === 'false', 'context warning toggle persists');

    // Toggle hideFloatingButton off -> corner button reappears; toggle back on -> hides again
    wpShadow.getElementById('ubHideTriggerSwitch').click();
    await wait(40);
    check(wpShadow.getElementById('triggerBtn').style.display === 'flex', 'corner trigger restores when hideFloatingButton turned off');
    wpShadow.getElementById('ubHideTriggerSwitch').click();
    await wait(40);
    check(wpShadow.getElementById('triggerBtn').style.display === 'none', 'corner trigger hides again when hideFloatingButton turned on');

    // Switch overlapMode across watermark (with live opacity slider), reserved (26px row), and back to fade
    barEl.style.transition = 'none';
    wpShadow.querySelector('#ubOverlapPills [data-overlap="watermark"]').click();
    await wait(60);
    check(ubHost.getAttribute('data-overlap') === 'watermark', 'live switch to watermark mode');
    check(scrollerEl.getAttribute('data-agy-ub-fade') !== '1', 'watermark mode removes bottom fade mask so chat/code stay 100% sharp');
    check(parseFloat(getComputedStyle(barEl).opacity) < 0.6, 'watermark mode dims status bar into ambient background');
    check(Boolean(wpShadow.getElementById('ubRngIdleOp')), 'idle opacity slider appears in watermark mode');
    barEl.style.transition = '';

    wpShadow.querySelector('#ubOverlapPills [data-overlap="reserved"]').click();
    await wait(60);
    check(ubHost.getAttribute('data-overlap') === 'reserved', 'live switch to reserved mode');
    check(Math.round(ubHost.getBoundingClientRect().height) === 26, 'reserved mode claims its own 26px row');
    check(!wpShadow.getElementById('ubRngIdleOp'), 'idle opacity slider hides outside watermark mode');

    wpShadow.querySelector('#ubOverlapPills [data-overlap="fade"]').click();
    await wait(60);
    check(ubHost.getAttribute('data-overlap') === 'fade' && scrollerEl.getAttribute('data-agy-ub-fade') === '1', 'switching back to fade restores bottom fade mask');

    // Toggle master switch off -> unmounts status bar AND removes scroller fade mask AND restores corner trigger
    wpShadow.getElementById('ubMasterSwitch').click();
    await wait(50);
    check(!document.querySelector('#agy-usage-status-bar'), 'master switch off unmounts status bar');
    check(scrollerEl.getAttribute('data-agy-ub-fade') !== '1', 'disabling status bar cleans up scroller fade mask');
    check(wpShadow.getElementById('triggerBtn').style.display === 'flex', 'corner trigger auto-restores as safety fallback when status bar disabled');
    wpShadow.getElementById('ubMasterSwitch').click();
    await wait(80);
    check(Boolean(document.querySelector('#agy-usage-status-bar')), 'master switch on remounts status bar');
    check(wpShadow.getElementById('triggerBtn').style.display === 'none', 'corner trigger auto-hides again when status bar remounted');

    document.getElementById('result').textContent = 'passed';
  } catch (err) {
    document.getElementById('result').textContent = String(err.stack || err);
  }
}

test('status bar and wallpaper panel usage tab sync styles, toggles, theme and agy dependency in headless Chromium', { skip: !chromium }, async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'agy-ub-e2e-'));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 }));
  await copyFile(new URL('../client-inject.js', import.meta.url), path.join(root, 'client-inject.js'));
  await copyFile(new URL('../usage-bar-inject.js', import.meta.url), path.join(root, 'usage-bar-inject.js'));
  await writeFile(path.join(root, 'photo.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>');

  const page = path.join(root, 'ub-panel.html');
  await writeFile(
    page,
    [
      '<!doctype html><meta charset="utf-8"><title>UsageBar E2E</title><body style="margin:0;height:720px;display:flex;flex-direction:column;justify-content:flex-end;">',
      '<main id="root" style="padding:24px;display:flex;flex-direction:column;height:680px;">',
      '  <div id="chatScroller" class="overflow-y-auto overscroll-y-none" style="flex:1;overflow-y:auto;min-height:0;"><div data-testid="user-message-content" style="height:900px;">Hello</div></div>',
      '  <div id="composerWrap" style="max-width:720px;flex-shrink:0;">',
      '    <div id="composerOuter" class="surface-composer" style="position:relative;">',
      '      <div class="pointer-events-none" style="position:absolute;inset:0;z-index:2;pointer-events:none;"><canvas width="640" height="120" style="position:absolute;top:-100px;left:0;width:640px;height:120px;"></canvas></div>',
      '      <div id="composerCard" class="surface-composer-card" style="border-radius:18px;border:1px solid rgba(0,0,0,0.12);background:rgb(250,250,250);padding:12px;height:84px;">',
      '        <div data-lexical-editor="true" contenteditable="true" role="textbox" style="width:640px;height:36px;">Prompt</div>',
      '      </div>',
      '    </div>',
      '  </div>',
      '</main><output id="result">pending</output>',
      '<script>',
      'window.fixtureAgyInstalled = false;',
      'window.fixtureCfg = { selectedId: "photo", enabled: true, themeMode: "light" };',
      'window.__AGY_WP_BOOTSTRAP__ = { serverUrl: location.href.replace(/\\/[^/]*$/, ""), session: "ub-sess", apiToken: "tok-1", config: window.fixtureCfg };',
      'function makeSnap() {',
      '  return {',
      '    generatedAt: Date.now(),',
      '    context: {',
      '      conversationId: "11111111-2222-3333-4444-555555555555",',
      '      model: "gemini-4-carbon-high",',
      '      modelLabel: "Gemini 4 Carbon",',
      '      modelFamily: "gemini",',
      '      isNewChat: false,',
      '      contextTokens: 180000,',
      '      contextLimit: 1000000,',
      '      recommendedLimit: 300000,',
      '      overRecommended: false,',
      '      usedPct: 18,',
      '      remainingPct: 82,',
      '      cacheHitRate: 94,',
      '      lastCacheHitRate: 94,',
      '      convCacheHitRate: 92,',
      '      turnCount: 6,',
      '      outputTokens: 920,',
      '    },',
      '    quota: window.fixtureAgyInstalled ? {',
      '      depStatus: "installed",',
      '      depVersion: "1.5.19",',
      '      fetchedAt: Date.now(),',
      '      loading: false,',
      '      authStatus: "ok",',
      '      groups: {',
      '        gemini: { key: "gemini", name: "Gemini", fiveH: { remainingPct: 61, resetMs: Date.now() + 7200000 }, weekly: { remainingPct: 88, resetMs: Date.now() + 172800000 } },',
      '        claude_gpt: { key: "claude_gpt", name: "Claude·GPT", shared: true, fiveH: { remainingPct: 92, resetMs: Date.now() + 7200000 }, weekly: { remainingPct: 100, resetMs: null } },',
      '      }',
      '    } : {',
      '      depStatus: "missing",',
      '      depVersion: "",',
      '      installCmd: "irm https://antigravity.google/cli/install.ps1 | iex",',
      '      fetchedAt: 0,',
      '      loading: false,',
      '      authStatus: "ok",',
      '      groups: null,',
      '    }',
      '  };',
      '}',
      'window.fetch = async (url, init = {}) => {',
      '  const ep = new URL(url).pathname;',
      '  if (ep.endsWith("/api/config")) {',
      '    if (init.method === "POST" && init.body) {',
      '      const p = JSON.parse(init.body);',
      '      window.fixtureCfg = { ...window.fixtureCfg, ...p, usageBar: { ...(window.fixtureCfg.usageBar || {}), ...(p.usageBar || {}) } };',
      '    }',
      '    return new Response(JSON.stringify(window.fixtureCfg));',
      '  }',
      '  if (ep.endsWith("/api/wallpapers")) return new Response(JSON.stringify({ items: [{ id: "photo", title: "Lake", kind: "image", source: "custom", ext: ".png", mediaUrl: "/photo.svg" }], hiddenItems: [], counts: { total: 1 } }));',
      '  if (ep.endsWith("/api/update")) return new Response(JSON.stringify({ ok: true, hasUpdate: false }));',
      '  if (ep.endsWith("/api/usage/install-agy")) { window.fixtureAgyInstalled = true; return new Response(JSON.stringify({ ok: true, snapshot: makeSnap() })); }',
      '  if (ep.endsWith("/api/usage/snapshot")) return new Response(JSON.stringify({ ok: true, snapshot: makeSnap() }));',
      '  return new Response(JSON.stringify({ ok: true }));',
      '};',
      '</script>',
      '<script src="client-inject.js"></script>',
      '<script src="usage-bar-inject.js"></script>',
      '<script>window.addEventListener("load", (' + exerciseUsageBarAndPanel.toString() + '));</script>',
    ].join('\n'),
    'utf8'
  );

  const { stdout } = await promisify(execFile)(
    chromium,
    [
      '--headless=new',
      '--disable-gpu',
      '--disable-extensions',
      '--disable-background-networking',
      '--no-first-run',
      '--no-default-browser-check',
      '--user-data-dir=' + path.join(root, 'profile'),
      '--window-size=1100,820',
      '--virtual-time-budget=5000',
      '--dump-dom',
      pathToFileURL(page).href,
    ],
    { windowsHide: true, timeout: 30000, maxBuffer: 2 * 1024 * 1024 }
  );
  const result = /<output id="result">([\s\S]*?)<\/output>/.exec(stdout)?.[1];
  assert.equal(result, 'passed');
});

async function exerciseStandaloneUsageBar() {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const check = (ok, msg) => {
    if (!ok) throw new Error(msg);
  };
  try {
    await wait(500);
    check(!document.getElementById('agy-wp-host'), 'wallpaper panel should not exist in standalone mode');
    const ubHost = document.getElementById('agy-usage-status-bar');
    check(Boolean(ubHost && ubHost.shadowRoot), 'standalone status bar host mounted');
    check(ubHost.getAttribute('data-wp-active') === '0', 'vanilla no-wallpaper theme active');
    check(ubHost.getAttribute('data-theme') === 'light', 'initial vanilla light theme detected');
    const sh = ubHost.shadowRoot;

    // Click bar to pin popover, then open built-in Display Settings
    sh.querySelector('.bar').click();
    await wait(120);
    const setBtn = sh.getElementById('ubOpenSettingsBtn');
    check(Boolean(setBtn && setBtn.textContent.includes('显示设置')), 'Display Settings button visible without wallpaper panel');
    setBtn.click();
    await wait(100);
    const popover = sh.querySelector('.popover');
    check(popover.classList.contains('is-settings'), 'popover switched into built-in settings view');

    // Toggle overlap mode to reserved
    const reservedBtn = sh.querySelector('.set-pill[data-overlap="reserved"]');
    check(Boolean(reservedBtn), 'overlap mode pill rendered');
    reservedBtn.click();
    await wait(120);
    check(ubHost.getAttribute('data-overlap') === 'reserved', 'overlap mode updated immediately');
    check(window.fixtureCfg.usageBar.overlapMode === 'reserved', 'overlap mode persisted via /api/config');

    // Toggle theme to dark
    const darkBtn = sh.querySelector('.set-pill[data-thememode="dark"]');
    check(Boolean(darkBtn), 'theme mode pill rendered');
    darkBtn.click();
    await wait(120);
    check(ubHost.getAttribute('data-theme') === 'dark', 'vanilla dark theme applied immediately');
    check(window.fixtureCfg.themeMode === 'dark', 'themeMode persisted via /api/config');

    // Toggle Claude metric chip off
    const claudeChip = sh.querySelector('.set-chip[data-ubkey="showClaude"]');
    check(Boolean(claudeChip && claudeChip.classList.contains('on')), 'Claude chip initially on');
    claudeChip.click();
    await wait(120);
    check(window.fixtureCfg.usageBar.showClaude === false, 'showClaude toggle persisted');

    // Toggle standalone master switch OFF -> collapses bar into bottom-right mini trigger icon
    const enableSw = sh.getElementById('ubStandaloneEnableSwitch');
    check(Boolean(enableSw && enableSw.getAttribute('aria-checked') === 'true'), 'standalone master switch initially on');
    enableSw.click();
    await wait(140);
    check(!document.getElementById('agy-usage-status-bar')?.isConnected, 'status bar hidden after toggling off');
    const miniHost = document.getElementById('agy-ub-mini-trigger');
    check(Boolean(miniHost && miniHost.shadowRoot && miniHost.shadowRoot.getElementById('ubMiniTriggerBtn')), 'bottom-right mini trigger shown when bar is off');
    check(window.fixtureCfg.usageBar.enabled === false, 'usageBar.enabled=false persisted');

    // Click mini trigger -> reopens status bar and hides mini trigger
    miniHost.shadowRoot.getElementById('ubMiniTriggerBtn').click();
    await wait(160);
    check(Boolean(document.getElementById('agy-usage-status-bar')?.isConnected), 'status bar reopened via mini trigger');
    check(!document.getElementById('agy-ub-mini-trigger'), 'mini trigger hidden once status bar is back');
    check(window.fixtureCfg.usageBar.enabled === true, 'usageBar.enabled=true persisted');

    // Reopen settings and click Enable Full Wallpaper Mode button
    const sh2 = document.getElementById('agy-usage-status-bar').shadowRoot;
    sh2.querySelector('.bar').click();
    await wait(100);
    sh2.getElementById('ubOpenSettingsBtn').click();
    await wait(100);
    const enableFullBtn = sh2.getElementById('ubEnableFullModeBtn');
    check(Boolean(enableFullBtn), 'Enable Full Wallpaper Mode button present');
    enableFullBtn.click();
    await wait(120);
    check(window.fixtureCfg.appMode === 'full' && window.fixtureCfg.enabled === true, 'full mode upgrade persisted');
    check(!sh2.querySelector('.popover').classList.contains('is-settings'), 'settings view closed after switching to full mode');

    document.getElementById('result').textContent = 'passed';
  } catch (err) {
    document.getElementById('result').textContent = String(err.stack || err);
  }
}

test('standalone usage-only status bar works without wallpaper panel and provides built-in settings & mode switch', { skip: !chromium }, async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'agy-ub-standalone-'));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 }));
  await copyFile(new URL('../usage-bar-inject.js', import.meta.url), path.join(root, 'usage-bar-inject.js'));

  const page = path.join(root, 'standalone.html');
  await writeFile(
    page,
    [
      '<!doctype html><meta charset="utf-8"><title>Standalone Usage Bar</title>',
      '<body style="margin:0;padding:24px;background:#ffffff;color:#111827">',
      '<div id="root" style="width:860px;height:680px;display:flex;flex-direction:column;justify-content:flex-end;color:#111827">',
      '  <div class="overflow-y-auto" style="flex:1;overflow:auto"><div data-testid="user-message-content">Hello</div></div>',
      '  <div class="composer-shell"><div class="surface-composer" style="border:1px solid #d1d5db;border-radius:16px;padding:12px;width:680px;min-height:60px"><div data-lexical-editor="true" contenteditable="true"></div></div></div>',
      '</div>',
      '<output id="result">pending</output>',
      '<script>',
      'window.fixtureCfg = { appMode: "usage-only", enabled: false, themeMode: "auto", usageBar: { enabled: true, overlapMode: "fade", showGemini: true, showClaude: true, showFiveHour: true, showWeekly: true, showContext: true, showModelName: true } };',
      'window.__AGY_WP_BOOTSTRAP__ = { serverUrl: "http://127.0.0.1:17823", session: "standalone-sess", apiToken: "tok", version: "1.3.2", config: window.fixtureCfg };',
      'const snap = {',
      '  generatedAt: Date.now(),',
      '  context: { model: "gemini-4-neon-high", modelLabel: "Gemini 4 Neon", modelFamily: "gemini", isNewChat: false, contextTokens: 120000, defaultContextLimit: 512000, contextLimit: 512000, recommendedLimit: 300000, overRecommended: false, usedPct: 23.4, remainingPct: 76.6, cacheHitRate: 90, lastCacheHitRate: 90, convCacheHitRate: 88, turnCount: 4, outputTokens: 500 },',
      '  quota: { depStatus: "installed", depVersion: "1.5.19", fetchedAt: Date.now(), loading: false, authStatus: "ok", groups: { gemini: { key: "gemini", name: "Gemini", fiveH: { remainingPct: 72, resetMs: Date.now() + 7200000 }, weekly: { remainingPct: 91, resetMs: Date.now() + 172800000 } } } }',
      '};',
      'window.fetch = async (url, init = {}) => {',
      '  const ep = new URL(url).pathname;',
      '  if (ep.endsWith("/api/config")) {',
      '    if (init.method === "POST" && init.body) {',
      '      const p = JSON.parse(init.body);',
      '      window.fixtureCfg = { ...window.fixtureCfg, ...p, usageBar: { ...(window.fixtureCfg.usageBar || {}), ...(p.usageBar || {}) } };',
      '    }',
      '    return new Response(JSON.stringify(window.fixtureCfg));',
      '  }',
      '  if (ep.endsWith("/api/usage/snapshot")) return new Response(JSON.stringify({ ok: true, snapshot: snap }));',
      '  return new Response(JSON.stringify({ ok: true }));',
      '};',
      '</script>',
      '<script src="usage-bar-inject.js"></script>',
      '<script>window.addEventListener("load", (' + exerciseStandaloneUsageBar.toString() + '));</script>',
    ].join('\n'),
    'utf8'
  );

  const { stdout } = await promisify(execFile)(
    chromium,
    [
      '--headless=new',
      '--disable-gpu',
      '--disable-extensions',
      '--disable-background-networking',
      '--no-first-run',
      '--no-default-browser-check',
      '--user-data-dir=' + path.join(root, 'profile'),
      '--window-size=1100,820',
      '--virtual-time-budget=5000',
      '--dump-dom',
      pathToFileURL(page).href,
    ],
    { windowsHide: true, timeout: 30000, maxBuffer: 2 * 1024 * 1024 }
  );
  const result = /<output id="result">([\s\S]*?)<\/output>/.exec(stdout)?.[1];
  assert.equal(result, 'passed');
});

test('interactive login supports pasting authorization code via submitAuthCode and recovers on invalid code', async (t) => {
  const baseTmp = await mkdtemp(path.join(os.tmpdir(), 'agy-auth-code-'));
  t.after(() => rm(baseTmp, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 }));

  let submittedCodes = [];
  let rejectInvalid = false;

  const svc = createUsageStatusBarService({
    installRoot: baseTmp,
    brainRoot: path.join(baseTmp, 'brain'),
    getUsageBarConfig: () => ({ ...DEFAULT_USAGE_BAR_CONFIG }),
    resolveBinaryOverride: () => ({ found: true, exePath: 'C:\\fake\\agy.exe', version: '1.5.19', mtimeMs: 1 }),
    execUsageOverride: (_exe, opts) =>
      new Promise((resolve, reject) => {
        if (!opts.interactive) {
          const e = new Error('not logged in');
          e.code = 'AUTH_REQUIRED';
          return reject(e);
        }
        opts.onOAuthStarted?.();
        opts.onCodePrompt?.();
        const submitFn = (rawCode) => {
          const clean = String(rawCode || '').trim();
          if (!clean) return false;
          submittedCodes.push(clean);
          opts.onAuthCompleted?.();
          setTimeout(() => {
            if (rejectInvalid) {
              const e = new Error('invalid code');
              e.code = 'AUTH_CODE_INVALID';
              reject(e);
            } else {
              resolve('Gemini Models\tFive Hour Limit Remaining\t84%\t2026-12-28T16:00:00Z\nGemini Models\tWeekly Limit Remaining\t95%\t2027-01-03T16:00:00Z\n');
            }
          }, 40);
          return true;
        };
        opts.onSubmitCodeRegister?.(submitFn, submitFn);
      }),
  });
  t.after(() => svc.dispose());

  // 1. Start interactive login -> waiting & canSubmitCode=true
  const waitingSnap = await svc.startInteractiveLogin({});
  assert.equal(waitingSnap.quota.authStatus, 'waiting');
  assert.equal(waitingSnap.quota.canSubmitCode, true);

  // 2. Submit valid authorization code -> syncing -> ok with real quota
  const subRes = await svc.submitAuthCode({ code: '  4/0A-fake-auth-code  \r\n' });
  assert.equal(subRes.submitted, true);
  assert.deepEqual(submittedCodes, ['4/0A-fake-auth-code']);
  assert.equal(subRes.quota.authStatus, 'ok');
  assert.equal(subRes.quota.groups.gemini.fiveH.remainingPct, 84);

  // 3. Invalid code transitions gracefully to required / invalid_code
  rejectInvalid = true;
  await svc.startInteractiveLogin({});
  const badRes = await svc.submitAuthCode({ code: 'expired-code' });
  assert.equal(badRes.submitted, true);
  assert.equal(badRes.quota.authStatus, 'required');
  assert.equal(badRes.quota.authReason, 'invalid_code');
});

async function exerciseAuthCodePopover() {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const check = (ok, msg) => {
    if (!ok) throw new Error(msg);
  };
  try {
    await wait(400);
    const host = document.getElementById('agy-usage-status-bar');
    check(Boolean(host && host.shadowRoot), 'host mounted');
    const sh = host.shadowRoot;
    const loginPill = sh.querySelector('.pill-action');
    check(Boolean(loginPill && loginPill.textContent.includes('更新登录状态')), 'login pill shown when auth required');
    loginPill.click();
    await wait(140);

    const inp = sh.getElementById('ubAuthCodeInput');
    check(Boolean(inp), 'auth code input shown in pinned popover');
    check(sh.querySelector('.popover').classList.contains('is-visible'), 'popover auto-pinned for pasting auth code');

    // Type partial code and trigger background snapshot refresh: input value must survive
    inp.value = '4/0A-test-paste-code';
    window.__AGY_USAGE_BAR_INST__.onReconnect();
    await wait(140);
    check(sh.getElementById('ubAuthCodeInput') === inp && inp.value === '4/0A-test-paste-code', 'polling preserves auth code input DOM and value');

    // Press Enter to submit code
    inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await wait(180);
    check(window.fixtureSubmittedCode === '4/0A-test-paste-code', 'submitted code sent to /api/usage/submit-code');
    check(sh.textContent.includes('77%'), 'quota rendered after auth code accepted');

    document.getElementById('result').textContent = 'passed';
  } catch (err) {
    document.getElementById('result').textContent = String(err.stack || err);
  }
}

test('status bar popover lets user paste and submit agy authorization code without polling clobbering input', { skip: !chromium }, async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'agy-ub-code-'));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 }));
  await copyFile(new URL('../usage-bar-inject.js', import.meta.url), path.join(root, 'usage-bar-inject.js'));

  const page = path.join(root, 'auth-code.html');
  await writeFile(
    page,
    [
      '<!doctype html><meta charset="utf-8"><title>Auth Code Flow</title>',
      '<body style="margin:0;padding:24px;background:#ffffff;color:#111827">',
      '<div id="root" style="width:860px;height:680px;display:flex;flex-direction:column;justify-content:flex-end;color:#111827">',
      '  <div class="overflow-y-auto" style="flex:1;overflow:auto"><div data-testid="user-message-content">Hi</div></div>',
      '  <div class="composer-shell"><div class="surface-composer" style="border:1px solid #d1d5db;border-radius:16px;padding:12px;width:680px;min-height:60px"><div data-lexical-editor="true" contenteditable="true"></div></div></div>',
      '</div>',
      '<output id="result">pending</output>',
      '<script>',
      'window.fixtureAuthStatus = "required";',
      'window.fixtureSubmittedCode = "";',
      'window.__AGY_WP_BOOTSTRAP__ = { serverUrl: "http://127.0.0.1:17823", session: "code-sess", apiToken: "tok", version: "1.4.0", config: { appMode: "usage-only", usageBar: { enabled: true, showContext: true, showGemini: true, showFiveHour: true, showWeekly: true, showModelName: true } } };',
      'function makeSnap() {',
      '  return {',
      '    generatedAt: Date.now(),',
      '    context: { model: "gemini-4-neon-high", modelLabel: "Gemini 4 Neon", modelFamily: "gemini", isNewChat: false, contextTokens: 40000, defaultContextLimit: 512000, contextLimit: 512000, recommendedLimit: 300000, overRecommended: false, usedPct: 7.8, remainingPct: 92.2, cacheHitRate: 85, lastCacheHitRate: 85, convCacheHitRate: 85, turnCount: 2, outputTokens: 200 },',
      '    quota: window.fixtureAuthStatus === "ok"',
      '      ? { depStatus: "installed", depVersion: "1.5.19", fetchedAt: Date.now(), loading: false, authStatus: "ok", authReason: "", canSubmitCode: false, groups: { gemini: { key: "gemini", name: "Gemini", fiveH: { remainingPct: 77, resetMs: Date.now() + 7200000 }, weekly: { remainingPct: 93, resetMs: Date.now() + 172800000 } } } }',
      '      : { depStatus: "installed", depVersion: "1.5.19", fetchedAt: 0, loading: false, authStatus: window.fixtureAuthStatus, authReason: "", canSubmitCode: window.fixtureAuthStatus === "waiting", groups: null }',
      '  };',
      '}',
      'window.fetch = async (url, init = {}) => {',
      '  const ep = new URL(url).pathname;',
      '  if (ep.endsWith("/api/usage/login")) { window.fixtureAuthStatus = "waiting"; return new Response(JSON.stringify({ ok: true, snapshot: makeSnap() })); }',
      '  if (ep.endsWith("/api/usage/submit-code")) { const b = JSON.parse(init.body || "{}"); window.fixtureSubmittedCode = b.code || ""; window.fixtureAuthStatus = "ok"; return new Response(JSON.stringify({ ok: true, submitted: true, snapshot: makeSnap() })); }',
      '  if (ep.endsWith("/api/usage/snapshot")) return new Response(JSON.stringify({ ok: true, snapshot: makeSnap() }));',
      '  return new Response(JSON.stringify({ ok: true }));',
      '};',
      '</script>',
      '<script src="usage-bar-inject.js"></script>',
      '<script>window.addEventListener("load", (' + exerciseAuthCodePopover.toString() + '));</script>',
    ].join('\n'),
    'utf8'
  );

  const { stdout } = await promisify(execFile)(
    chromium,
    [
      '--headless=new',
      '--disable-gpu',
      '--disable-extensions',
      '--disable-background-networking',
      '--no-first-run',
      '--no-default-browser-check',
      '--user-data-dir=' + path.join(root, 'profile'),
      '--window-size=1100,820',
      '--virtual-time-budget=5000',
      '--dump-dom',
      pathToFileURL(page).href,
    ],
    { windowsHide: true, timeout: 30000, maxBuffer: 2 * 1024 * 1024 }
  );
  const result = /<output id="result">([\s\S]*?)<\/output>/.exec(stdout)?.[1];
  assert.equal(result, 'passed');
});
