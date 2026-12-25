import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync } from 'node:fs';
import { mkdtemp, copyFile, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { pathToFileURL } from 'node:url';

const chromium = [
  process.env.CHROME_BIN,
  process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'Google/Chrome/Application/chrome.exe'),
  process.env['ProgramFiles(x86)'] && path.join(process.env['ProgramFiles(x86)'], 'Microsoft/Edge/Application/msedge.exe'),
  '/usr/bin/chromium', '/usr/bin/google-chrome',
].find(exe => exe && existsSync(exe));

// This runs as a normal page in a disposable headless browser. All API calls are fixture responses.
async function exercisePanel() {
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const check = (ok, label) => { if (!ok) throw new Error(label); };
  try {
    const shadow = document.querySelector('#agy-wp-host').shadowRoot;
    const button = id => shadow.getElementById(id);
    const surface = document.getElementById('surface');
    await wait(400);
    check(document.documentElement.classList.contains('agy-wp-active'), 'current saved selection on load');
    for (let index = 0; index < 3; index++) {
      window.dispatchEvent(new Event('resize'));
      await wait(250);
      check(surface.dataset.agyZone === 'shell' && getComputedStyle(surface).backgroundColor === 'rgba(0, 0, 0, 0)', 'stable transparent panel');
    }
    surface.style.backgroundColor = 'rgb(120, 20, 70)';
    await wait(400);
    check(!surface.hasAttribute('data-agy-zone'), 'host color change is respected');
    button('triggerBtn').click();
    check(button('triggerBtn').getAttribute('aria-expanded') === 'true', 'keyboard-compatible panel activation');
    check(button('triggerBtn').classList.contains('has-update'), 'update dot shown when newer release exists');
    check(button('updateBanner').classList.contains('show') && button('updateBanner').textContent.includes('v1.3.0'), 'update banner shows newer version');
    button('dismissUpdateBtn').click();
    await wait(60);
    check(!button('updateBanner').classList.contains('show') && !button('triggerBtn').classList.contains('has-update'), 'dismissing update clears banner and dot');
    check(window.fixtureLastConfigPatch?.dismissedUpdateVersion === '1.3.0', 'dismissed version persisted');
    check(button('enableSwitch').getAttribute('role') === 'switch' && button('enableSwitch').getAttribute('aria-checked') === 'true', 'enable switch aria-checked');
    check(button('hideAdultSwitch').getAttribute('role') === 'switch', 'hideAdult switch role');
    check(shadow.querySelector('.card-select')?.tagName === 'BUTTON', 'keyboard-compatible card');
    check(button('pauseBtn').disabled, 'image pause unavailable');

    window.fixtureFailConfigPost = true;
    button('enableSwitch').click();
    await wait(60);
    check(button('metaLine').textContent.includes('设置尚未保存'), 'save failure surfaces error banner');
    window.fixtureFailConfigPost = false;
    button('enableSwitch').click();
    await wait(60);
    check(!button('metaLine').textContent.includes('设置尚未保存'), 'subsequent save clears error banner');

    button('searchInput').value = 'no-such-wallpaper';
    button('searchInput').dispatchEvent(new Event('input'));
    const clear = shadow.querySelector('.empty button');
    check(clear?.textContent === '清除搜索', 'search empty state');
    clear.click();
    check(button('searchInput').value === '', 'clear search action');

    window.fixtureItems.push({ id: 'rated', title: 'Rated recording', source: 'custom', kind: 'image', mediaUrl: '/photo.svg', isAdult: true });
    window.__AGY_WP_APPLY__({ hideAdult: false, selectedId: 'rated' });
    await wait(100);
    check(shadow.querySelector('.card[data-id="rated"]') && document.documentElement.classList.contains('agy-wp-active'), 'rated item available with filter off');
    button('hideAdultSwitch').click();
    check(!shadow.querySelector('.card[data-id="rated"]') && !document.documentElement.classList.contains('agy-wp-active'), 'filter clears cached thumbnail and background immediately');

    window.fixtureItems = [];
    button('refreshBtn').click();
    await wait(80);
    const add = shadow.querySelector('.empty button');
    check(add?.textContent === '添加第一张壁纸' && shadow.querySelector('.card.vanilla'), 'empty library alongside vanilla');
    add.click();
    await wait(50);
    check(window.fixtureOpenedFolder === 'custom', 'first wallpaper opens the custom folder');

    shadow.querySelector('.tab[data-tab="splash"]').click();
    await wait(60);
    const guardSwitch = shadow.getElementById('guardEnable');
    check(guardSwitch?.getAttribute('role') === 'switch' && guardSwitch.getAttribute('aria-checked') === 'false', 'guard switch initial off state');
    guardSwitch.click();
    await wait(60);
    check(shadow.getElementById('guardEnable')?.getAttribute('aria-checked') === 'true' && window.fixtureGuardEnabled === true, 'guard switch enables via /api/guard');

    surface.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));
    await wait(40);
    check(!shadow.getElementById('panel').classList.contains('open'), 'clicking outside panel dismisses panel automatically');

    window.__AGY_WP_BOOTSTRAP__ = { ...window.__AGY_WP_BOOTSTRAP__, apiToken: 'fixture-b', session: 'session-b' };
    const script = document.createElement('script');
    script.src = 'client-inject.js';
    await new Promise((resolve, reject) => { script.onload = resolve; script.onerror = reject; document.body.append(script); });
    await wait(100);
    check(document.querySelectorAll('#agy-wp-host').length === 1 && window.fixtureTokens.at(-1) === 'fixture-b', 'fresh helper session');
    document.getElementById('result').textContent = 'passed';
  } catch (error) {
    document.getElementById('result').textContent = String(error.stack || error);
  }
}

test('wallpaper panel uses current settings, stable surfaces and actionable empty states', { skip: !chromium }, async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'agy-panel-'));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 }));
  await copyFile(new URL('../client-inject.js', import.meta.url), path.join(root, 'client-inject.js'));
  await writeFile(path.join(root, 'photo.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>');
  const page = path.join(root, 'panel.html');
  await writeFile(page, [
    '<!doctype html><meta charset="utf-8"><title>Fixture</title><body><main id="root"><div id="surface" style="width:600px;height:440px;background:rgb(250,250,250)">Host panel</div></main><output id="result">pending</output>',
    '<script>',
    "window.fixtureItems = [{id:'photo',title:'Lake',kind:'image',source:'custom',ext:'.png',mediaUrl:'/photo.svg'}];",
    "window.fixtureTokens = [];",
    "window.__AGY_WP_BOOTSTRAP__ = { serverUrl: location.href.replace(/\\/[^/]*$/, ''), session: 'session-a', apiToken: 'fixture-a', config: {selectedId:''} };",
    "window.fetch = async (url, init = {}) => {",
    "  const endpoint = new URL(url).pathname;",
    "  window.fixtureTokens.push(init.headers?.['X-Agy-Token']);",
    "  let body = {};",
    "  if (endpoint.endsWith('/api/config')) {",
    "    if (init.method === 'POST' && window.fixtureFailConfigPost) return new Response('fail', { status: 500 });",
    "    if (init.method === 'POST' && init.body) window.fixtureLastConfigPatch = JSON.parse(init.body);",
    "    body = {selectedId:'photo', enabled:true, themeMode:'light'};",
    "  }",
    "  if (endpoint.endsWith('/api/update')) body = {ok:true, currentVersion:'1.2.0', latestVersion:'1.3.0', hasUpdate:true, releaseUrl:'https://github.com/memory-echo/antigravity-wallpaper/releases/tag/v1.3.0'};",
    "  if (endpoint.endsWith('/api/splash')) body = {enabled:false, muted:true, volume:0.6, activeFile:'', files:[]};",
    "  if (endpoint.endsWith('/api/guard')) {",
    "    if (init.method === 'POST' && init.body) window.fixtureGuardEnabled = JSON.parse(init.body).enabled;",
    "    body = {ok:true, enabled:Boolean(window.fixtureGuardEnabled), running:Boolean(window.fixtureGuardEnabled)};",
    "  }",
    "  if (endpoint.endsWith('/api/wallpapers')) body = {items:window.fixtureItems, hiddenItems:[], counts:{}};",
    "  if (endpoint.endsWith('/api/open-folder')) window.fixtureOpenedFolder = JSON.parse(init.body).target;",
    "  return new Response(JSON.stringify(body));",
    "};",
    '</script><script src="client-inject.js"></script>',
    '<script>window.addEventListener("load", (' + exercisePanel.toString() + '));</script>',
  ].join('\n'));
  const { stdout } = await promisify(execFile)(chromium, [
    '--headless=new', '--disable-gpu', '--disable-extensions', '--disable-background-networking',
    '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + path.join(root, 'profile'),
    '--window-size=1000,750', '--virtual-time-budget=5000', '--dump-dom', pathToFileURL(page).href,
  ], { windowsHide: true, timeout: 30000, maxBuffer: 2 * 1024 * 1024 });
  const result = /<output id="result">([\s\S]*?)<\/output>/.exec(stdout)?.[1];
  assert.equal(result, 'passed');
});
