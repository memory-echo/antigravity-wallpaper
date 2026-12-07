import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compareSemver,
  createUpdateChecker,
  extractReleaseInfo,
  parseSemver,
} from '../lib/update-checker.mjs';

test('parseSemver and compareSemver handle standard versions, v-prefix and prereleases', () => {
  assert.deepEqual(parseSemver('v1.2.0'), {
    major: 1, minor: 2, patch: 0, prerelease: '', normalized: '1.2.0',
  });
  assert.equal(compareSemver('1.10.0', '1.2.0'), 1);
  assert.equal(compareSemver('v1.2.0', '1.2.0'), 0);
  assert.equal(compareSemver('1.2.0-beta.1', '1.2.0'), -1);
  assert.equal(compareSemver('1.2.0', '1.2.0-rc.1'), 1);
  assert.equal(compareSemver('not-a-version', '1.2.0'), null);
});

test('extractReleaseInfo ignores drafts/prereleases and rejects foreign release URLs', () => {
  assert.equal(extractReleaseInfo({ tag_name: 'v1.3.0', draft: true }), null);
  assert.equal(extractReleaseInfo({ tag_name: 'v1.3.0-rc.1', prerelease: true }), null);
  const safe = extractReleaseInfo({
    tag_name: 'v1.3.0',
    html_url: 'https://evil.example/download',
    published_at: '2026-12-08T00:00:00Z',
  }, 'memory-echo/antigravity-wallpaper');
  assert.equal(safe.latestVersion, '1.3.0');
  assert.equal(safe.releaseUrl, 'https://github.com/memory-echo/antigravity-wallpaper/releases/tag/v1.3.0');
});

test('createUpdateChecker detects newer releases, caches within TTL, and fails silently offline', async () => {
  let calls = 0;
  let clock = 1000;
  const checker = createUpdateChecker({
    currentVersion: '1.2.0',
    cacheTtlMs: 60_000,
    now: () => clock,
    fetchImpl: async () => {
      calls++;
      return {
        ok: true,
        json: async () => ({
          tag_name: 'v1.3.0',
          html_url: 'https://github.com/memory-echo/antigravity-wallpaper/releases/tag/v1.3.0',
          published_at: '2026-12-08T00:00:00Z',
        }),
      };
    },
  });

  const disabled = await checker.check({ enabled: false });
  assert.equal(disabled.hasUpdate, false);
  assert.equal(calls, 0);

  const first = await checker.check({ enabled: true });
  assert.equal(first.hasUpdate, true);
  assert.equal(first.latestVersion, '1.3.0');
  assert.equal(calls, 1);

  clock += 10_000;
  const second = await checker.check({ enabled: true });
  assert.equal(second.latestVersion, '1.3.0');
  assert.equal(calls, 1);

  const offlineChecker = createUpdateChecker({
    currentVersion: '1.2.0',
    fetchImpl: async () => { throw new Error('network down'); },
  });
  const offline = await offlineChecker.check({ enabled: true });
  assert.equal(offline.hasUpdate, false);
  assert.equal(offline.currentVersion, '1.2.0');
});
