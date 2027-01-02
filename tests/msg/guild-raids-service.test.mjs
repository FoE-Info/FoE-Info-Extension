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

      // First observation establishes and persists the retained baseline timestamp
      assert.ok(
        Number.isFinite(service.getLastSaved()) && service.getLastSaved() > 0,
      );
      assert.ok(mockStorage.has('qiPerformance'));
      assert.ok(mockStorage.has('qiTime'));
      assert.equal(mockStorage.get('qiTime'), service.getLastSaved());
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

      // Retains the baseline timestamp instead of overwriting it on re-polls
      assert.equal(service.getLastSaved(), prevTimestamp);
      assert.equal(quantumState.getLastSaved(), prevTimestamp);
      assert.equal(mockStorage.get('qiTime'), prevTimestamp);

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

      // Subsequent re-poll with identical values keeps diffs intact (no self-baseline collapse)
      const repoll = service.handleMemberActivityOverview(msg, storageAdapter);
      const topAfterRepoll = repoll.members.find(
        (m) => m.name === 'SyntheticPlayer0269',
      );
      assert.equal(topAfterRepoll.progressDiff, 120);
      assert.equal(topAfterRepoll.actionPointsDiff, 2900);
      assert.equal(service.getLastSaved(), prevTimestamp);
    },
  );

  await t.test(
    're-seeds baseline on a global round/season reset and survives failed writes',
    () => {
      const service = new GuildRaidsService();
      const store = new Map();
      const prevTs = 1798853799585;
      store.set('qiTime', prevTs);
      store.set('qiPerformance', [
        {
          playerId: 1001,
          name: 'Alpha',
          progressContribution: 500,
          actionPoints: 10000,
        },
        {
          playerId: 1002,
          name: 'Beta',
          progressContribution: 400,
          actionPoints: 8000,
        },
      ]);
      const adapter = {
        get: (k) => store.get(k),
        set: (k, v) => store.set(k, v),
      };

      // Global drop: new round started -> baseline re-seeds cleanly at new lower values
      const resetRes = service.handleMemberActivityOverview(
        {
          responseData: {
            rows: [
              {
                player: { player_id: 1001, name: 'Alpha' },
                progressContribution: 20,
                actionPoints: 500,
              },
              {
                player: { player_id: 1002, name: 'Beta' },
                progressContribution: 10,
                actionPoints: 250,
              },
            ],
          },
        },
        adapter,
      );
      assert.equal(resetRes.members[0].progressDiff, 0);
      assert.equal(store.get('qiPerformance')[0].progressContribution, 20);
      assert.ok(store.get('qiTime') !== prevTs);

      // Next poll grows above the re-seeded baseline and keeps accumulating
      const nextRes = service.handleMemberActivityOverview(
        {
          responseData: {
            rows: [
              {
                player: { player_id: 1001, name: 'Alpha' },
                progressContribution: 70,
                actionPoints: 1500,
              },
            ],
          },
        },
        adapter,
      );
      assert.equal(nextRes.members[0].progressDiff, 50);
      assert.equal(nextRes.members[0].actionPointsDiff, 1000);

      // Failed storage write retains in-memory baseline so next poll still diffs
      const flaky = new GuildRaidsService();
      const brokenAdapter = {
        get: () => null,
        set: () => {
          throw new Error('quota');
        },
      };
      flaky.handleMemberActivityOverview(
        {
          responseData: {
            rows: [
              {
                player: { player_id: 2001, name: 'Gamma' },
                progressContribution: 100,
                actionPoints: 1000,
              },
            ],
          },
        },
        brokenAdapter,
      );
      const flakyNext = flaky.handleMemberActivityOverview(
        {
          responseData: {
            rows: [
              {
                player: { player_id: 2001, name: 'Gamma' },
                progressContribution: 140,
                actionPoints: 1600,
              },
            ],
          },
        },
        brokenAdapter,
      );
      assert.equal(flakyNext.members[0].progressDiff, 40);
      assert.equal(flakyNext.members[0].actionPointsDiff, 600);
    },
  );

  await t.test(
    'reads saved QI snapshot asynchronously from browser.storage.local when no adapter is passed',
    async () => {
      const storageMod = await import('../../src/js/utils/storage.js');
      const stateMod = await import('../../src/js/state/state.mjs');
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
        // Retained baseline timestamp stays steady instead of advancing on poll
        assert.equal(backing[timeKey], prevTimestamp);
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
