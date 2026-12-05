import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateWorkshopInclusion,
  extractLibraryPathsFromVdf,
  extractWeUserReferencedWorkshopIds,
  parseAppWorkshopAcf,
  parseLoginUsersMostRecentAccount,
  parseVdf,
  steamId64ToAccountId,
} from '../lib/steam-vdf.mjs';

test('steamId64ToAccountId converts valid 64-bit SteamIDs accurately', () => {
  assert.equal(steamId64ToAccountId('76561198012345678'), '52079950');
  assert.equal(steamId64ToAccountId('76561197960265728'), '');
  assert.equal(steamId64ToAccountId('invalid'), '');
});

test('extractLibraryPathsFromVdf parses modern and legacy Steam VDF formats', () => {
  const modernVdf = `
    "libraryfolders"
    {
      "0"
      {
        "path"    "C:\\\\Program Files (x86)\\\\Steam"
        "label"   ""
      }
      "1"
      {
        "path"    "D:\\\\SteamLibrary"
      }
    }
  `;
  assert.deepEqual(extractLibraryPathsFromVdf(modernVdf), [
    'C:\\Program Files (x86)\\Steam',
    'D:\\SteamLibrary',
  ]);

  const legacyVdf = `
    // legacy format
    "LibraryFolders"
    {
      "TimeNextStatsReport" "1700000000"
      "1" "E:\\\\SteamLibrary"
      "2" "G:\\\\Games\\\\Steam"
    }
  `;
  assert.deepEqual(extractLibraryPathsFromVdf(legacyVdf), [
    'E:\\SteamLibrary',
    'G:\\Games\\Steam',
  ]);
});

test('parseLoginUsersMostRecentAccount picks MostRecent account and converts SteamID64', () => {
  const loginVdf = `
    "users"
    {
      "76561198000000100"
      {
        "AccountName"   "friend_a"
        "PersonaName"   "FriendA"
        "MostRecent"    "0"
        "Timestamp"     "1700000500"
      }
      "76561198000000200"
      {
        "AccountName"   "current_user"
        "PersonaName"   "Classmate"
        "MostRecent"    "1"
        "Timestamp"     "1700000100"
      }
    }
  `;
  const acct = parseLoginUsersMostRecentAccount(loginVdf);
  assert.ok(acct);
  assert.equal(acct.accountId, steamId64ToAccountId('76561198000000200'));
  assert.equal(acct.personaName, 'Classmate');
});

test('parseAppWorkshopAcf reads WorkshopItemsInstalled and WorkshopItemDetails.subscribedby', () => {
  const acf = `
    "AppWorkshop"
    {
      "appid" "431960"
      "WorkshopItemsInstalled"
      {
        "100001" { "size" "12345" "timeupdated" "1700000001" }
        "100002" { "size" "67890" "timeupdated" "1700000002" }
        "100003" { "size" "55555" "timeupdated" "1700000003" }
      }
      "WorkshopItemDetails"
      {
        "100001" { "manifest" "11" "subscribedby" "22222" }
        "100002" { "manifest" "22" "subscribedby" "11111" }
        "100003" { "manifest" "33" "subscribedby" "11111" }
      }
    }
  `;
  const parsed = parseAppWorkshopAcf(acf);
  assert.equal(parsed.hasAnySubscribedBy, true);
  assert.deepEqual([...parsed.installedIds].sort(), ['100001', '100002', '100003']);
  assert.equal(parsed.details.get('100001').subscribedBy, '22222');
  assert.equal(parsed.details.get('100002').subscribedBy, '11111');
});

test('extractWeUserReferencedWorkshopIds extracts only current Windows user referenced IDs', () => {
  const weCfg = {
    '?installdirectory': 'D:/SteamLibrary/steamapps/common/wallpaper_engine',
    alice: {
      general: {
        user: {
          selectedwallpapers: {
            Monitor0: { file: 'D:/SteamLibrary/steamapps/workshop/content/431960/100002/project.json' },
          },
          playlists: [
            { items: ['D:/SteamLibrary/steamapps/workshop/content/431960/100005/project.json'] },
          ],
        },
      },
      wproperties: {
        'D:/SteamLibrary/steamapps/workshop/content/431960/100006/project.json': { Monitor0: { volume: 0 } },
      },
    },
    bob: {
      general: {
        user: {
          selectedwallpapers: {
            Monitor0: { file: 'D:/SteamLibrary/steamapps/workshop/content/431960/999999/project.json' },
          },
        },
      },
    },
  };

  const aliceIds = extractWeUserReferencedWorkshopIds(weCfg, 'Alice');
  assert.deepEqual([...aliceIds].sort(), ['100002', '100005', '100006']);
  assert.equal(aliceIds.has('999999'), false);
});

test('evaluateWorkshopInclusion filters other accounts, orphans, and rescues shared WE favorites', () => {
  const acfInfo = {
    installedIds: new Set(['100001', '100002', '100003']),
    details: new Map([
      ['100001', { subscribedBy: '22222', manifest: '1', timeUpdated: 1 }],
      ['100002', { subscribedBy: '11111', manifest: '2', timeUpdated: 2 }],
      ['100003', { subscribedBy: '11111', manifest: '3', timeUpdated: 3 }],
    ]),
    hasAnySubscribedBy: true,
  };
  const weUserIds = new Set(['100002']);

  // Owned by current account (22222)
  assert.equal(
    evaluateWorkshopInclusion({ workshopId: '100001', acfInfo, activeAccountId: '22222', weUserIds }).include,
    true
  );
  // Owned by another account (11111), NOT in WE config -> excluded
  const other = evaluateWorkshopInclusion({ workshopId: '100003', acfInfo, activeAccountId: '22222', weUserIds });
  assert.equal(other.include, false);
  assert.equal(other.reason, 'other-account');

  // Shared popular wallpaper: subscribedby=11111, but actively used by current Windows user in WE config -> rescued!
  const rescued = evaluateWorkshopInclusion({ workshopId: '100002', acfInfo, activeAccountId: '22222', weUserIds });
  assert.equal(rescued.include, true);
  assert.equal(rescued.rescuedByWeConfig, true);

  // Unsubscribed orphan on disk (not in installedIds) -> excluded even in 'installed' mode
  const orphan = evaluateWorkshopInclusion({
    workshopId: '888888',
    acfInfo,
    activeAccountId: '22222',
    weUserIds: new Set(['888888']),
    workshopScope: 'installed',
  });
  assert.equal(orphan.include, false);
  assert.equal(orphan.reason, 'orphan');

  // parseVdf handles escaped quotes safely
  const vdf = '"root" { "title" "Hello \\"World\\"" }';
  assert.equal(parseVdf(vdf).root.title, 'Hello "World"');
});
