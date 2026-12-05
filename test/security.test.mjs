import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isAntigravityCdpVersion,
  isAuthorizedRequest,
  isInsideDir,
  isMainAntigravityPage,
} from '../lib/security.mjs';

test('isInsideDir prevents path traversal and handles Windows case-insensitivity', () => {
  assert.equal(isInsideDir('C:\\Wallpapers\\sub\\video.mp4', 'c:\\wallpapers', 'win32'), true);
  assert.equal(isInsideDir('C:\\Wallpapers\\..hidden.mp4', 'C:\\Wallpapers', 'win32'), true);
  assert.equal(isInsideDir('C:\\Wallpapers\\..\\secret.txt', 'C:\\Wallpapers', 'win32'), false);
  assert.equal(isInsideDir('C:\\Wallpapers2\\video.mp4', 'C:\\Wallpapers', 'win32'), false);
  assert.equal(isInsideDir('D:\\Wallpapers\\video.mp4', 'C:\\Wallpapers', 'win32'), false);

  assert.equal(isInsideDir('/home/user/wp/a.mp4', '/home/user/wp', 'linux'), true);
  assert.equal(isInsideDir('/home/user/wp/../etc/passwd', '/home/user/wp', 'linux'), false);
  assert.equal(isInsideDir('/home/user/wp2/a.mp4', '/home/user/wp', 'linux'), false);
});

test('isAntigravityCdpVersion accepts Antigravity/Electron and rejects Chrome/Cursor/VSCode', () => {
  assert.equal(
    isAntigravityCdpVersion({
      Browser: 'Chrome/132.0.0.0',
      'User-Agent': 'Mozilla/5.0 AppleWebKit/537.36 Antigravity/1.2.3 Electron/33.0.0 Chrome/132.0.0.0',
    }),
    true
  );
  assert.equal(
    isAntigravityCdpVersion({
      Browser: 'Chrome/132.0.0.0',
      'User-Agent': 'Mozilla/5.0 AppleWebKit/537.36 Electron/33.0.0 Chrome/132.0.0.0',
    }),
    true
  );
  // Desktop Chrome sharing port 9222 must be rejected
  assert.equal(
    isAntigravityCdpVersion({
      Browser: 'Chrome/132.0.6834.111',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/132.0.6834.111 Safari/537.36',
    }),
    false
  );
  // Other Electron IDEs sharing port 9222 must be rejected
  assert.equal(
    isAntigravityCdpVersion({
      Browser: 'Chrome/130.0.0.0',
      'User-Agent': 'Mozilla/5.0 Cursor/0.45.0 Electron/32.0.0 Chrome/130.0.0.0',
    }),
    false
  );
});

test('isMainAntigravityPage excludes DevTools, extensions, chrome:// and other IDE pages', () => {
  assert.equal(
    isMainAntigravityPage({
      type: 'page',
      title: 'Antigravity',
      url: 'http://localhost:3000/',
      webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/1',
    }),
    true
  );
  assert.equal(
    isMainAntigravityPage({
      type: 'page',
      title: 'DevTools',
      url: 'devtools://devtools/bundled/inspector.html',
      webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/2',
    }),
    false
  );
  assert.equal(
    isMainAntigravityPage({
      type: 'page',
      title: 'Cursor - workspace',
      url: 'vscode-file://vscode-app/index.html',
      webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/3',
    }),
    false
  );
  // External webview / OAuth pages inside Antigravity must NOT receive injected script or API token
  assert.equal(
    isMainAntigravityPage({
      type: 'page',
      title: 'GitHub',
      url: 'https://github.com/login/device',
      webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/4',
    }),
    false
  );
  assert.equal(
    isMainAntigravityPage({
      type: 'page',
      title: 'Antigravity - Workspace',
      url: 'https://127.0.0.1:9369/c/demo',
      webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/5',
    }),
    true
  );
});

test('isAuthorizedRequest enforces header token on API calls and allows query token only when opted in', () => {
  const token = 'secret_token_123';
  const urlWithToken = new URL(`http://127.0.0.1:17823/media/1?t=${token}`);
  const urlNoToken = new URL('http://127.0.0.1:17823/api/wallpapers');

  assert.equal(isAuthorizedRequest({ headers: { 'x-agy-token': token } }, urlNoToken, token, false), true);
  assert.equal(isAuthorizedRequest({ headers: {} }, urlWithToken, token, false), false);
  assert.equal(isAuthorizedRequest({ headers: {} }, urlWithToken, token, true), true);
  assert.equal(isAuthorizedRequest({ headers: { 'x-agy-token': 'wrong' } }, urlNoToken, token, true), false);
});
