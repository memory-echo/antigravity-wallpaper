import test from 'node:test';
import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildWallpaperListing, isBlockedByContentFilter, saveSceneRating, scanWallpapersFromDisk } from '../lib/wallpaper-scanner.mjs';

async function writeFileEnsured(filePath, content) {
  await fsp.mkdir(path.dirname(filePath), { recursive: true });
  await fsp.writeFile(filePath, content);
}

test('scanWallpapersFromDisk scans multiple Steam libraries, filters other accounts/orphans/broken scenes, and rescues shared WE favorites', async () => {
  const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'agy_wp_test_'));
  try {
    const customDir = path.join(tmpRoot, 'custom-wallpapers');
    const customThumbsDir = path.join(customDir, '.thumbs');
    await writeFileEnsured(path.join(customDir, 'my-custom.mp4'), 'fake-mp4-data');

    // Steam Library 1: empty 431960 directory (simulates C:\Steam empty dir bug)
    const lib1Ws = path.join(tmpRoot, 'steam-c', 'steamapps', 'workshop', 'content', '431960');
    await fsp.mkdir(lib1Ws, { recursive: true });

    // Steam Library 2: real wallpapers from 2 accounts + 1 orphan + 1 broken scene + 1 shared popular scene
    const lib2Root = path.join(tmpRoot, 'steam-d', 'steamapps', 'workshop');
    const lib2Ws = path.join(lib2Root, 'content', '431960');

    // Item 1001: current account's video wallpaper
    await writeFileEnsured(
      path.join(lib2Ws, '1001', 'project.json'),
      JSON.stringify({ title: 'My Video Wallpaper', type: 'video', file: 'bg.mp4', contentrating: 'Everyone' })
    );
    await writeFileEnsured(path.join(lib2Ws, '1001', 'bg.mp4'), 'video-bytes');

    // Item 1002: friend's NSFW wallpaper (other account) -> must be filtered out in current-account mode
    await writeFileEnsured(
      path.join(lib2Ws, '1002', 'project.json'),
      JSON.stringify({ title: 'Friend Adult Wallpaper', type: 'video', file: 'bg.mp4', contentrating: 'Mature' })
    );
    await writeFileEnsured(path.join(lib2Ws, '1002', 'bg.mp4'), 'video-bytes');

    // Item 1003: popular shared scene (subscribedby=friend, but referenced in current user's WE config) -> rescued!
    await writeFileEnsured(
      path.join(lib2Ws, '1003', 'project.json'),
      JSON.stringify({ title: 'Popular Shared Scene', type: 'scene', file: 'scene.json', contentrating: 'Everyone' })
    );
    await writeFileEnsured(path.join(lib2Ws, '1003', 'scene.pkg'), 'pkg-binary-content');

    // Item 1004: broken scene folder (has project.json, NO scene.pkg and NO scene.json) -> filteredBroken
    await writeFileEnsured(
      path.join(lib2Ws, '1004', 'project.json'),
      JSON.stringify({ title: 'Broken Empty Scene', type: 'scene', file: 'scene.json', contentrating: 'Everyone' })
    );

    // Item 1005: unsubscribed orphan folder on disk (not in appworkshop_431960.acf) -> filteredOrphans
    await writeFileEnsured(
      path.join(lib2Ws, '1005', 'project.json'),
      JSON.stringify({ title: 'Unsubscribed Leftover', type: 'video', file: 'bg.mp4', contentrating: 'Everyone' })
    );
    await writeFileEnsured(path.join(lib2Ws, '1005', 'bg.mp4'), 'video-bytes');

    // Write appworkshop_431960.acf
    await writeFileEnsured(
      path.join(lib2Root, 'appworkshop_431960.acf'),
      `"AppWorkshop"
      {
        "appid" "431960"
        "WorkshopItemsInstalled"
        {
          "1001" { "size" "100" }
          "1002" { "size" "100" }
          "1003" { "size" "100" }
          "1004" { "size" "100" }
        }
        "WorkshopItemDetails"
        {
          "1001" { "subscribedby" "22222" }
          "1002" { "subscribedby" "11111" }
          "1003" { "subscribedby" "11111" }
          "1004" { "subscribedby" "22222" }
        }
      }`
    );

    // Write Wallpaper Engine config.json referencing shared popular scene 1003 for Windows user "Student"
    const weConfigPath = path.join(tmpRoot, 'we', 'config.json');
    await writeFileEnsured(
      weConfigPath,
      JSON.stringify({
        Student: {
          general: {
            user: {
              selectedwallpapers: {
                Monitor0: { file: 'D:/SteamLibrary/steamapps/workshop/content/431960/1003/project.json' },
              },
            },
          },
        },
      })
    );

    // Test default 'current-account' scope
    const resCurrent = await scanWallpapersFromDisk({
      customDir,
      customThumbsDir,
      workshopDirs: [lib1Ws, lib2Ws],
      workshopScope: 'current-account',
      activeSteamAccount: { accountId: '22222', personaName: 'Student' },
      wallpaperEngineConfigPath: weConfigPath,
      winUsername: 'student',
    });

    const idsCurrent = resCurrent.items.map((i) => i.id);
    assert.equal(idsCurrent.includes('we:1001'), true, 'should include current account wallpaper');
    assert.equal(idsCurrent.includes('we:1003'), true, 'should rescue popular shared wallpaper from WE config');
    assert.equal(idsCurrent.includes('we:1002'), false, 'should exclude friend account wallpaper');
    assert.equal(idsCurrent.includes('we:1004'), false, 'should exclude broken empty scene folder');
    assert.equal(idsCurrent.includes('we:1005'), false, 'should exclude unsubscribed orphan folder');
    assert.equal(resCurrent.items.some((i) => i.source === 'custom'), true, 'should include custom-wallpapers');

    assert.equal(resCurrent.scanInfo.filteredOtherAccounts, 1);
    assert.equal(resCurrent.scanInfo.filteredOrphans, 1);
    assert.equal(resCurrent.scanInfo.filteredBroken, 1);
    assert.equal(resCurrent.scanInfo.recoveredFromWeConfig, 1);
    assert.equal(resCurrent.scanInfo.effectiveScope, 'current-account');

    // Test 'installed' scope: includes installed 1002, STILL excludes orphan 1005 and broken 1004
    const resInstalled = await scanWallpapersFromDisk({
      customDir,
      customThumbsDir,
      workshopDirs: [lib1Ws, lib2Ws],
      workshopScope: 'installed',
      activeSteamAccount: { accountId: '22222', personaName: 'Student' },
      wallpaperEngineConfigPath: weConfigPath,
      winUsername: 'student',
    });
    const idsInstalled = resInstalled.items.map((i) => i.id);
    assert.equal(idsInstalled.includes('we:1002'), true);
    assert.equal(idsInstalled.includes('we:1004'), false);
    assert.equal(idsInstalled.includes('we:1005'), false);

    // Test 'custom-only' scope: excludes all workshop items
    const resCustomOnly = await scanWallpapersFromDisk({
      customDir,
      customThumbsDir,
      workshopDirs: [lib1Ws, lib2Ws],
      workshopScope: 'custom-only',
    });
    assert.equal(resCustomOnly.items.every((i) => i.source === 'custom'), true);
  } finally {
    await fsp.rm(tmpRoot, { recursive: true, force: true });
  }
});

test('converted Scenes inherit ratings in Custom Only and keep them when their source goes offline', async t => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'agy-recording-'));
  t.after(() => fsp.rm(root, { recursive: true, force: true }));
  const customDir = path.join(root, 'custom');
  const workshopDir = path.join(root, 'Workshop');
  const args = { customDir, customThumbsDir: path.join(customDir, '.thumbs'), workshopDirs: [workshopDir], workshopScope: 'custom-only' };
  await writeFileEnsured(path.join(customDir, 'family.jpg'), 'photo');
  await writeFileEnsured(path.join(customDir, 'Scene_1001_Lake.mp4'), 'video');
  await writeFileEnsured(path.join(customDir, 'Scene_1002_Mountains.mp4'), 'offline recording');
  const bundle = path.join(customDir, 'Lake.timevar');
  await writeFileEnsured(path.join(bundle, 'manifest.json'), JSON.stringify({ workshopId: '1001', slots: [{ key: 'day', file: 'day.mp4' }] }));
  await writeFileEnsured(path.join(bundle, 'day.mp4'), 'video');
  const localBundle = path.join(customDir, 'Local.timevar');
  await writeFileEnsured(path.join(localBundle, 'manifest.json'), JSON.stringify({ slots: [{ key: 'day', file: 'day.mp4' }] }));
  await writeFileEnsured(path.join(localBundle, 'day.mp4'), 'local video');
  await writeFileEnsured(path.join(workshopDir, '1001', 'project.json'), JSON.stringify({ type: 'scene', title: 'Lake', contentrating: 'Mature' }));

  const first = await scanWallpapersFromDisk(args);
  assert.equal(first.items.filter(i => i.workshopId === '1001' && i.isAdult).length, 2);
  await fsp.rm(workshopDir, { recursive: true });
  const { items, scanInfo } = await scanWallpapersFromDisk(args);
  const adult = items.find(i => i.kind === 'timevar' && i.workshopId === '1001');
  const hiddenIds = [adult.id];
  const filtered = buildWallpaperListing(items, { hideAdult: true, hiddenIds }, scanInfo);
  assert.deepEqual(filtered.items.map(i => i.fileName).sort(), ['Local.timevar', 'family.jpg']);
  assert.deepEqual(filtered.hiddenItems, []);
  assert.equal(filtered.counts.hiddenAdult, 3);
  const all = buildWallpaperListing(items, { hideAdult: false, hiddenIds }, scanInfo);
  assert.deepEqual(all.hiddenItems.map(i => i.id), hiddenIds);
  assert.equal(all.items.find(i => i.workshopId === '1002').rating, 'unverified');

  await saveSceneRating(customDir, '1002', { isAdult: false, rating: 'everyone' });
  const final = await scanWallpapersFromDisk(args);
  assert.equal(buildWallpaperListing(final.items, { hideAdult: true, hiddenIds }, final.scanInfo).items.length, 3);
});

test('isBlockedByContentFilter enforces adult and unverified blocking only when hideAdult is enabled', () => {
  assert.equal(isBlockedByContentFilter({ isAdult: true, rating: 'mature' }, true), true);
  assert.equal(isBlockedByContentFilter({ isAdult: false, rating: 'unverified' }, true), true);
  assert.equal(isBlockedByContentFilter({ isAdult: false, rating: 'everyone' }, true), false);
  assert.equal(isBlockedByContentFilter({ isAdult: true, rating: 'mature' }, false), false);
  assert.equal(isBlockedByContentFilter({ isAdult: false, rating: 'unverified' }, false), false);
});
