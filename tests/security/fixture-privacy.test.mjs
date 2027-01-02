import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RPC_FIXTURES_DIR = path.resolve(__dirname, '../fixtures/rpc');

const PLAYER_CLASSES = new Set([
  'BasePlayer',
  'Player',
  'OtherPlayer',
  'Friend',
  'ClanMember',
]);
const CLAN_CLASSES = new Set(['Clan', 'BaseClan']);
const PLAYER_REQUEST_ID_INDEX = {
  'GreatBuildingsService.getOtherPlayerOverview': 0,
  'OtherPlayerService.getOtherPlayerCityMapEntity': 1,
  'GreatBuildingsService.getConstruction': 1,
  'GreatBuildingsService.getConstructionRanking': 1,
  'GreatBuildingsService.contributeForgePoints': 1,
};

function checkStringForSecrets(str, context) {
  assert.doesNotMatch(
    str,
    /discord(?:app)?\.com\/api\/webhooks/i,
    `${context}: must not contain Discord webhook URLs`,
  );
  assert.doesNotMatch(
    str,
    /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i,
    `${context}: must not contain email addresses`,
  );
  if (
    /^https?:\/\//i.test(str) &&
    /[?&](invitation|h|token|ref|sid|auth)=/i.test(str)
  ) {
    const host = new URL(str).host;
    assert.equal(
      host,
      'example.invalid',
      `${context}: token/invitation URL must use example.invalid host`,
    );
  }
}

function walkJsonFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkJsonFiles(full));
    else if (entry.name.endsWith('.json')) out.push(full);
  }
  return out.sort();
}

function assertSyntheticPlayerId(id, context) {
  assert.ok(
    typeof id === 'number' && id >= 1000001 && id <= 1999999,
    `${context}: player_id must be in synthetic range 1000001..1999999`,
  );
}

function assertSyntheticClanId(id, context) {
  assert.ok(
    typeof id === 'number' && id >= 500001 && id <= 599999,
    `${context}: clan id must be in synthetic range 500001..599999`,
  );
}

function checkNode(val, rel, depth = 0) {
  if (typeof val === 'string') {
    checkStringForSecrets(val, rel);
    return;
  }
  if (!val || typeof val !== 'object' || depth > 25) return;
  if (Array.isArray(val)) {
    for (const item of val) checkNode(item, rel, depth + 1);
    return;
  }

  const rpcKey =
    val.requestClass && val.requestMethod ?
      `${val.requestClass}.${val.requestMethod}`
    : null;
  if (
    rpcKey &&
    rpcKey in PLAYER_REQUEST_ID_INDEX &&
    Array.isArray(val.requestData)
  ) {
    const idx = PLAYER_REQUEST_ID_INDEX[rpcKey];
    if (typeof val.requestData[idx] === 'number') {
      assertSyntheticPlayerId(
        val.requestData[idx],
        `${rel} (${rpcKey}.requestData[${idx}])`,
      );
    }
  }

  const cls = val.__class__;
  if (PLAYER_CLASSES.has(cls)) {
    if (typeof val.player_id === 'number') {
      assertSyntheticPlayerId(val.player_id, `${rel} (${cls})`);
    }
    if (val.name) {
      assert.match(
        val.name,
        /^SyntheticPlayer\d{4}$/,
        `${rel} (${cls}): player name must be synthetic`,
      );
    }
    if (val.city_name) {
      assert.match(
        val.city_name,
        /^Synthetic City \d{4}$/,
        `${rel} (${cls}): city_name must be synthetic`,
      );
    }
    assert.equal(
      val.profile_text || '',
      '',
      `${rel} (${cls}): profile_text must be empty`,
    );
    if (cls === 'ClanMember') {
      assert.equal(
        val.title || '',
        '',
        `${rel} (${cls}): member title must be empty`,
      );
    }
    if (typeof val.clan_id === 'number') {
      assertSyntheticClanId(val.clan_id, `${rel} (${cls})`);
    }
  } else if (cls === 'CityUserData') {
    if (typeof val.player_id === 'number') {
      assertSyntheticPlayerId(val.player_id, `${rel} (${cls})`);
    }
    if (val.user_name) {
      assert.match(
        val.user_name,
        /^SyntheticPlayer\d{4}$/,
        `${rel} (${cls}): user_name must be synthetic`,
      );
    }
    if (val.city_name) {
      assert.match(
        val.city_name,
        /^Synthetic City \d{4}$/,
        `${rel} (${cls}): city_name must be synthetic`,
      );
    }
    if (val.clan_name) {
      assert.match(
        val.clan_name,
        /^Synthetic Guild \d{3}$/,
        `${rel} (${cls}): clan_name must be synthetic`,
      );
    }
    if (typeof val.clan_id === 'number') {
      assertSyntheticClanId(val.clan_id, `${rel} (${cls})`);
    }
    assert.equal(
      val.profile_text || '',
      '',
      `${rel} (${cls}): profile_text must be empty`,
    );
  } else if (CLAN_CLASSES.has(cls)) {
    if (typeof val.id === 'number') {
      assertSyntheticClanId(val.id, `${rel} (${cls})`);
    }
    if (val.name) {
      assert.match(
        val.name,
        /^Synthetic Guild \d{3}$/,
        `${rel} (${cls}): clan name must be synthetic`,
      );
    }
    assert.equal(
      val.description || '',
      '',
      `${rel} (${cls}): clan description must be empty`,
    );
  } else if (cls === 'CityMapEntity' || cls === 'CityMapMilitaryEntity') {
    if (typeof val.player_id === 'number') {
      assertSyntheticPlayerId(val.player_id, `${rel} (${cls})`);
    }
  } else if (cls === 'ArmyUnit' || cls === 'OtherTavernState') {
    if (typeof val.ownerId === 'number') {
      assertSyntheticPlayerId(val.ownerId, `${rel} (${cls})`);
    }
  } else if (cls === 'IgnoreList' && Array.isArray(val.ignoredPlayerIds)) {
    for (const id of val.ignoredPlayerIds) {
      if (typeof id === 'number') {
        assertSyntheticPlayerId(id, `${rel} (IgnoreList.ignoredPlayerIds)`);
      }
    }
  } else if (cls === 'ConversationTeaser') {
    assert.match(
      val.title || '',
      /^Synthetic Thread \d{2}$/,
      `${rel} (${cls}): conversation title must be synthetic`,
    );
  } else if (cls === 'ConversationPlayerMessage') {
    assert.equal(
      val.text,
      'Synthetic message body.',
      `${rel} (${cls}): private/guild message text must be synthetic`,
    );
  }

  for (const child of Object.values(val)) {
    checkNode(child, rel, depth + 1);
  }
}

test('RPC fixture privacy hygiene', () => {
  const files = walkJsonFiles(RPC_FIXTURES_DIR);
  assert.ok(files.length > 0, 'expected RPC fixture files');
  for (const full of files) {
    const rel = path.relative(RPC_FIXTURES_DIR, full);
    const data = JSON.parse(fs.readFileSync(full, 'utf8'));
    if (
      rel === 'FriendsTavernService.getSittingPlayersCount.json' &&
      Array.isArray(data) &&
      typeof data[0] === 'number'
    ) {
      assertSyntheticPlayerId(data[0], rel);
    }
    checkNode(data, rel);
  }
});

test('forced fixture privacy hygiene', () => {
  const forcedDir = path.resolve(__dirname, '../fixtures/forced');
  const files = walkJsonFiles(forcedDir);
  assert.ok(files.length > 0, 'expected forced fixture files');
  for (const full of files) {
    const rel = path.relative(forcedDir, full);
    const data = JSON.parse(fs.readFileSync(full, 'utf8'));
    checkNode(data, `forced/${rel}`);
  }
});
