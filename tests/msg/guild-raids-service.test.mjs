import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import statePkg from '../../src/js/state/GuildDomainState.js';

const { quantumState } = statePkg;

const memberContributionsFixture = JSON.parse(
  fs.readFileSync(
    new URL(
      '../fixtures/rpc/har/qi/member_contributions.json',
      import.meta.url,
    ),
    'utf8',
  ),
);

const rankingsFixture = JSON.parse(
  fs.readFileSync(
    new URL('../fixtures/rpc/har/qi/rankings.json', import.meta.url),
    'utf8',
  ),
);

test('GuildRaidsService Suite', async (t) => {
  const { GuildRaidsService } =
    await import('../../src/js/msg/GuildRaidsService.js');

  await t.test('initializes with empty activity and leaderboard state', () => {
    const service = new GuildRaidsService();
    assert.deepEqual(service.getMemberActivity(), []);
    assert.deepEqual(service.getLeaderboard(), []);
    assert.equal(service.getLastSaved(), null);
  });

  await t.test(
    'parses real getMemberActivityOverview capture from InnoGames',
    () => {
      const service = new GuildRaidsService();
      const mockStorage = new Map();
      const storageAdapter = {
        get: (key) => mockStorage.get(key),
        set: (key, val) => mockStorage.set(key, val),
      };

      const msg = memberContributionsFixture.captures[0];
      const result = service.handleMemberActivityOverview(msg, storageAdapter);

      assert.equal(result.success, true);
      assert.equal(result.totalMembers, 72);
      assert.equal(result.members.length, 72);

      const top = result.members[0];
      assert.equal(top.name, 'SyntheticPlayer0269');
      assert.equal(top.playerId, 1000269);
      assert.equal(top.progressContribution, 13120);
      assert.equal(top.actionPoints, 4602900);
      assert.equal(top.progressDiff, 0);
      assert.equal(top.actionPointsDiff, 0);

      // Verify stored in adapter; first save has no previous timestamp
      assert.equal(service.getLastSaved(), null);
      assert.ok(mockStorage.has('qiPerformance'));
      assert.ok(mockStorage.has('qiTime'));
    },
  );

  await t.test(
    'computes member progress and action point diffs on subsequent updates',
    () => {
      const service = new GuildRaidsService();
      const mockStorage = new Map();
      const prevTimestamp = 1798853799585;
      mockStorage.set('qiTime', prevTimestamp);
      mockStorage.set('qiPerformance', [
        {
          playerId: 1000269,
          name: 'SyntheticPlayer0269',
          progressContribution: 13000,
          actionPoints: 4600000,
        },
        {
          playerId: 1000122,
          name: 'OldNameBeforeRename',
          progressContribution: 11840,
          actionPoints: 4149900,
        },
      ]);

      const storageAdapter = {
        get: (key) => mockStorage.get(key),
        set: (key, val) => mockStorage.set(key, val),
      };

      const msg = memberContributionsFixture.captures[0];
      const result = service.handleMemberActivityOverview(msg, storageAdapter);

      // Displays the previous save timestamp while writing a fresh one to storage
      assert.equal(service.getLastSaved(), prevTimestamp);
      assert.equal(quantumState.getLastSaved(), prevTimestamp);
      assert.ok(mockStorage.get('qiTime') > prevTimestamp);

      const topMember = result.members.find(
        (m) => m.name === 'SyntheticPlayer0269',
      );
      assert.ok(topMember);
      assert.equal(topMember.progressDiff, 120); // 13120 - 13000
      assert.equal(topMember.actionPointsDiff, 2900); // 4602900 - 4600000

      // Matches by playerId even after a player rename
      const unchangedMember = result.members.find(
        (m) => m.playerId === 1000122,
      );
      assert.ok(unchangedMember);
      assert.equal(unchangedMember.progressDiff, 0);
      assert.equal(unchangedMember.actionPointsDiff, 0);

      // Filtering changes only
      const changed = service.filterChangesOnly(result.members);
      assert.ok(changed.length >= 1);
      assert.ok(changed.some((m) => m.name === 'SyntheticPlayer0269'));
      assert.ok(!changed.some((m) => m.playerId === 1000122));
    },
  );

  await t.test(
    'reads saved QI snapshot asynchronously from browser.storage.local when no adapter is passed',
    async () => {
      const storageMod = await import('../../src/js/utils/storage.js');
      const stateMod = await import('../../src/js/vars/state.mjs');
      const storage = storageMod.default || storageMod;
      const origin = stateMod.GameOrigin || 'default';
      const perfKey = `${origin}_qiPerformance`;
      const timeKey = `${origin}_qiTime`;
      const prevTimestamp = 1798853799585;

      const backing = {
        [perfKey]: [
          {
            playerId: 1000269,
            name: 'SyntheticPlayer0269',
            progressContribution: 13080,
            actionPoints: 4578200,
          },
        ],
        [timeKey]: prevTimestamp,
      };
      const origBrowser = globalThis.browser;
      globalThis.browser = {
        storage: {
          local: {
            async get(keys) {
              if (typeof keys === 'string') return { [keys]: backing[keys] };
              const out = {};
              for (const k of keys) out[k] = backing[k];
              return out;
            },
            async set(obj) {
              Object.assign(backing, obj);
            },
          },
        },
      };

      try {
        storage._clearMemoryCacheForTesting();
        const service = new GuildRaidsService();
        const msg = memberContributionsFixture.captures[0];
        const result = await service.handleMemberActivityOverview(msg);

        assert.equal(result.success, true);
        assert.equal(service.getLastSaved(), prevTimestamp);
        assert.equal(quantumState.getLastSaved(), prevTimestamp);
        const top = result.members.find(
          (m) => m.name === 'SyntheticPlayer0269',
        );
        assert.equal(top.progressDiff, 40);
        assert.equal(top.actionPointsDiff, 24700);
        assert.ok(backing[timeKey] > prevTimestamp);
      } finally {
        globalThis.browser = origBrowser;
        storage._clearMemoryCacheForTesting();
      }
    },
  );

  await t.test(
    'parses real searchRanking guild_raids championship capture',
    () => {
      const service = new GuildRaidsService();
      const msg = rankingsFixture.captures[0];
      const result = service.handleSearchRanking(msg);

      assert.equal(result.success, true);
      assert.ok(result.rankings.length >= 10);

      const first = result.rankings[0];
      assert.equal(first.rank, 1);
      assert.equal(first.clanName, 'Synthetic Guild 089');
      assert.equal(first.points, 400410);
      assert.equal(first.championshipsWon, 11);
    },
  );

  await t.test(
    'ignores searchRanking messages for non-guild_raids categories',
    () => {
      const service = new GuildRaidsService();
      const msg = {
        requestData: [
          { __enum__: 'RankingCategory', value: 'great_buildings' },
        ],
        responseData: { rankings: [] },
      };
      const result = service.handleSearchRanking(msg);
      assert.equal(result.ignored, true);
      assert.deepEqual(service.getLeaderboard(), []);
    },
  );

  await t.test(
    'publishes parsed data to the reactive QuantumState store',
    () => {
      const service = new GuildRaidsService();
      const storageAdapter = { get: () => [], set: () => {} };
      const seen = [];
      const off = quantumState.subscribe((snap, changed) => {
        seen.push(changed);
      });

      try {
        service.handleMemberActivityOverview(
          memberContributionsFixture.captures[0],
          storageAdapter,
        );
        service.handleSearchRanking(rankingsFixture.captures[0]);
      } finally {
        off();
      }

      assert.deepEqual(seen, ['members', 'leaderboard']);
      assert.equal(quantumState.getMemberActivity().length, 72);
      assert.ok(quantumState.getLeaderboard().length >= 10);
    },
  );
});
