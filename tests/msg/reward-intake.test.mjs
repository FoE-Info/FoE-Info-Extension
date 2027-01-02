import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const {
  CLASS_INTAKE,
  handleIntakeMessage,
  rewardIntakeService,
} = require('../../src/js/msg/rewardIntake.js');
const {
  normalizeRewardEnvelope,
  resolveRoute,
} = require('../../src/js/msg/rewardPayloads.js');
const { rewardState } = require('../../src/js/state/RewardState.js');
const {
  MessageDispatcher,
} = require('../../src/js/protocol/MessageDispatcher.js');
const { registerAllServices } = require('../../src/js/msg/registerServices.js');

const capture = () => {
  const entries = [];
  return { entries, state: { setReward: (entry) => entries.push(entry) } };
};

test('normalizeRewardEnvelope folds every observed claim shape', () => {
  const reward = { type: 'resource', subType: 'coins', amount: 5 };
  assert.deepEqual(
    normalizeRewardEnvelope({ responseData: [[reward], 'pvp_arena'] }),
    { reason: 'pvp_arena', rewards: [reward] },
  );
  assert.deepEqual(
    normalizeRewardEnvelope({
      responseData: { context: 'item_shop', reward: { rewards: [reward] } },
    }),
    { reason: 'item_shop', rewards: [reward] },
  );
  assert.deepEqual(
    normalizeRewardEnvelope({ responseData: { rewards: [reward] } }),
    { reason: null, rewards: [reward] },
  );
  assert.deepEqual(normalizeRewardEnvelope({ responseData: reward }), {
    reason: null,
    rewards: [reward],
  });
  assert.deepEqual(
    normalizeRewardEnvelope({
      responseData: { gains: { resources: { strategy_points: 10 } } },
    }),
    {
      reason: null,
      rewards: [{ type: 'resource', subType: 'strategy_points', amount: 10 }],
    },
  );
  assert.deepEqual(
    normalizeRewardEnvelope({
      responseData: { id: 9, name: 'FP Pack', inStock: 2 },
    }),
    { reason: null, rewards: [] },
  );
  assert.deepEqual(
    normalizeRewardEnvelope({
      responseData: {
        context: 'history_event',
        tiers: [{ rewards: [reward], claimed: false }],
      },
    }),
    { reason: 'history_event', rewards: [] },
  );
});

test('intake fallback routes by reason first, class default second', () => {
  const { entries, state } = capture();
  const deps = { state, options: { showRewards: true, showGBGrewards: true } };

  const res = handleIntakeMessage(
    {
      requestClass: 'InventoryService',
      requestMethod: 'getItem',
      responseData: { rewards: [{ type: 'good', subType: 'gear', amount: 3 }] },
    },
    deps,
  );
  assert.deepEqual(res, { observed: true, routed: 1 });
  assert.equal(entries[0].source, 'inventory');

  entries.length = 0;
  handleIntakeMessage(
    {
      requestClass: 'InventoryService',
      requestMethod: 'getItem',
      responseData: {
        context: 'pvp_arena',
        rewards: [{ type: 'resource', subType: 'medals', amount: 40 }],
      },
    },
    deps,
  );
  assert.equal(entries[0].source, 'pvpArena');

  entries.length = 0;
  handleIntakeMessage(
    {
      requestClass: 'GuildRaidsMapService',
      requestMethod: 'getNodeExtendedInfo',
      responseData: {
        rewards: [
          { type: 'resource', subType: 'guild_raids_money', amount: 28000 },
        ],
      },
    },
    deps,
  );
  assert.equal(entries[0].source, 'qi');

  entries.length = 0;
  handleIntakeMessage(
    {
      requestClass: 'EventPassService',
      requestMethod: 'claim',
      responseData: { rewards: [{ type: 'good', subType: 'kit', amount: 1 }] },
    },
    deps,
  );
  assert.equal(entries[0].source, 'eventPass');
});

test('intake fallback observes non-loot reads and honors toggles', () => {
  const { entries, state } = capture();
  const deps = { state, options: { showRewards: true, showGBGrewards: true } };

  for (const msg of [
    {
      requestClass: 'TimerService',
      requestMethod: 'getTimers',
      responseData: [{ id: 1, until: 99 }],
    },
    {
      requestClass: 'ResourceShopService',
      requestMethod: 'getContexts',
      responseData: { offers: [{ context: 'forgePoints', formula: 'x' }] },
    },
    {
      requestClass: 'EventPassService',
      requestMethod: 'getOverview',
      responseData: {
        context: 'history_event',
        tiers: [
          { tier: 1, rewards: [{ type: 'good', subType: 'x', amount: 1 }] },
        ],
      },
    },
    {
      requestClass: 'GuildBattlegroundService',
      requestMethod: 'getMatchInfo',
      responseData: { stateId: 'subscribed' },
    },
  ]) {
    const res = handleIntakeMessage(msg, deps);
    assert.equal(res.observed, true);
    assert.equal(res.routed, 0);
  }
  assert.deepEqual(entries, []);

  const stray = handleIntakeMessage(
    {
      requestClass: 'QuestService',
      requestMethod: 'getAnything',
      responseData: { rewards: [{ type: 'good', subType: 'x', amount: 1 }] },
    },
    deps,
  );
  assert.deepEqual(stray, { observed: false, routed: 0 });

  const off = handleIntakeMessage(
    {
      requestClass: 'GuildBattlegroundService',
      requestMethod: 'claimCup',
      responseData: {
        rewards: [{ type: 'resource', subType: 'medals', amount: 7 }],
      },
    },
    { state, options: { showRewards: true, showGBGrewards: false } },
  );
  assert.deepEqual(off, { observed: true, routed: 0, suppressed: true });
  assert.equal(entries.length, 0);

  const qiOff = handleIntakeMessage(
    {
      requestClass: 'OutpostService',
      requestMethod: 'collect',
      responseData: {
        rewards: [
          { type: 'resource', subType: 'guild_raids_chrono_alloy', amount: 2 },
        ],
      },
    },
    { state, options: { showRewards: false } },
  );
  assert.equal(qiOff.suppressed, true);
});

test('store purchase gains publish under the resourceShop section', () => {
  const { entries, state } = capture();
  const deps = { state, options: { showRewards: true } };

  const fp = handleIntakeMessage(
    {
      requestClass: 'ResourceShopService',
      requestMethod: 'buyOffer',
      responseData: { gains: { resources: { strategy_points: 10 } } },
    },
    deps,
  );
  assert.equal(fp.observed, true);
  assert.equal(fp.routed, 1);
  assert.equal(entries.at(-1).source, 'resourceShop');
  assert.equal(entries.at(-1).payload.subType, 'strategy_points');
  assert.equal(entries.at(-1).payload.amount, 10);

  handleIntakeMessage(
    {
      requestClass: 'ResourceShopService',
      requestMethod: 'buyOffer',
      responseData: [{ gains: { resources: { event_pop_moves: 3 } } }],
    },
    deps,
  );
  assert.equal(entries.at(-1).source, 'resourceShop');
  assert.equal(entries.at(-1).payload.subType, 'event_pop_moves');
  assert.equal(entries.at(-1).payload.amount, 3);

  const frags = handleIntakeMessage(
    {
      requestClass: 'ResourceShopService',
      requestMethod: 'buyOffer',
      responseData: {
        gains: {
          rewards: [
            {
              type: 'consumable',
              subType: 'fragment',
              name: 'Unit Fragment',
              amount: 3,
            },
          ],
        },
      },
    },
    deps,
  );
  assert.equal(frags.routed, 1);
  assert.equal(entries.at(-1).payload.subType, 'fragment');
  assert.equal(entries.at(-1).payload.amount, 3);

  const empty = handleIntakeMessage(
    {
      requestClass: 'ResourceShopService',
      requestMethod: 'buyOffer',
      responseData: { formula: 'nextCost' },
    },
    deps,
  );
  assert.equal(empty.observed, true);
  assert.equal(empty.routed, 0);

  const off = handleIntakeMessage(
    {
      requestClass: 'ResourceShopService',
      requestMethod: 'buyOffer',
      responseData: { gains: { resources: { strategy_points: 10 } } },
    },
    { state, options: { showRewards: false } },
  );
  assert.equal(off.suppressed, true);
});

test('QI-marked loot on a non-QI class lands in QI and reports the mismatch', (t) => {
  const warns = [];
  t.mock.method(console, 'warn', (...args) => warns.push(args));
  const { entries, state } = capture();
  const deps = { state, options: { showRewards: true } };

  const res = handleIntakeMessage(
    {
      requestClass: 'OutpostService',
      requestMethod: 'collect',
      responseData: {
        rewards: [
          { type: 'resource', subType: 'guild_raids_chrono_alloy', amount: 2 },
        ],
      },
    },
    deps,
  );
  assert.equal(res.observed, true);
  assert.equal(res.routed, 1);
  assert.equal(entries.at(-1).source, 'qi');
  assert.equal(warns.length, 1);
  assert.match(String(warns[0][1]), /QI-marked loot on a non-QI intake class/);
  assert.equal(warns[0][2].classSource, 'outpost');
  assert.equal(warns[0][2].source, 'qi');

  handleIntakeMessage(
    {
      requestClass: 'OutpostService',
      requestMethod: 'collect',
      responseData: {
        rewards: [{ type: 'resource', subType: 'supplies', amount: 5 }],
      },
    },
    deps,
  );
  assert.equal(entries.at(-1).source, 'outpost');
  assert.equal(warns.length, 1);
});

test('intake register owns every CLASS_INTAKE fallback without stealing', () => {
  const classFallbacks = new Map();
  const sentinel = () => 'mine';
  classFallbacks.set('InventoryService', sentinel);
  const dispatcher = {
    registerFallback: (cls, fn) => classFallbacks.set(cls, fn),
    classFallbacks,
  };

  rewardIntakeService.register(dispatcher);
  for (const cls of Object.keys(CLASS_INTAKE))
    assert.equal(
      typeof classFallbacks.get(cls),
      'function',
      `${cls} owns a fallback`,
    );
  assert.equal(classFallbacks.get('InventoryService'), sentinel);
});

test('unknown method on an intake class reaches the fallback via the real dispatcher', async () => {
  try {
    const dispatcher = new MessageDispatcher();
    rewardIntakeService.register(dispatcher);
    const result = await dispatcher.dispatchSingle({
      requestClass: 'EventPassService',
      requestMethod: 'claim',
      responseData: {
        rewards: [
          {
            type: 'resource',
            subType: 'coins',
            name: '900 Coins',
            amount: 900,
          },
        ],
      },
    });
    assert.equal(result.routed, 1);
    assert.equal(rewardState.getReward()?.source, 'eventPass');
  } finally {
    rewardState.clear();
  }
});

test('direct-compare streams fold through the class fallbacks', () => {
  const { entries, state } = capture();
  const deps = {
    state,
    options: { showRewards: true, showGErewards: true, showGBGrewards: true },
  };

  const gex = handleIntakeMessage(
    {
      requestClass: 'GuildExpeditionService',
      requestMethod: 'openChest',
      responseData: {
        type: 'resource',
        subType: 'strategy_points',
        amount: 15,
      },
    },
    deps,
  );
  assert.equal(gex.routed, 1);
  assert.equal(entries.at(-1).source, 'expedition');

  handleIntakeMessage(
    {
      requestClass: 'FriendsTavernService',
      requestMethod: 'getOtherTavern',
      responseData: { rewardResources: { resources: { strategy_points: 15 } } },
    },
    deps,
  );
  assert.equal(entries.at(-1).source, 'tavern');
  assert.equal(entries.at(-1).payload.amount, 15);

  const visit = handleIntakeMessage(
    {
      requestClass: 'OtherPlayerService',
      requestMethod: 'visitPlayer',
      responseData: { other_player: { stock: { coins: 999999 } } },
    },
    deps,
  );
  assert.equal(visit.observed, false);
  assert.equal(visit.unhandled, true);
  handleIntakeMessage(
    {
      requestClass: 'OtherPlayerService',
      requestMethod: 'rewardPlunder',
      responseData: [{ product: { resources: { strategy_points: 4 } } }],
    },
    deps,
  );
  assert.equal(entries.at(-1).source, 'plunder');
  assert.equal(entries.at(-1).payload.amount, 4);

  handleIntakeMessage(
    {
      requestClass: 'PopGameService',
      requestMethod: 'popTile',
      responseData: {
        rewards: [{ type: 'resource', subType: 'event_points', amount: 2 }],
      },
    },
    deps,
  );
  assert.equal(entries.at(-1).source, 'event');

  handleIntakeMessage(
    {
      requestClass: 'InventoryService',
      requestMethod: 'getItem',
      responseData: {
        itemAssetName: 'event_calendar_completion_box',
        item: {
          reward: {
            rewards: [
              { type: 'resource', subType: 'strategy_points', amount: 25 },
            ],
          },
        },
      },
    },
    deps,
  );
  assert.equal(entries.at(-1).source, 'calendar');
});

test('intake fallback trusts correlated REQUEST args for event_pass', () => {
  const { entries, state } = capture();
  const res = handleIntakeMessage(
    {
      requestClass: 'EventPassService',
      requestMethod: 'claim',
      requestId: 12,
      responseData: {
        context: 'event_pass',
        rewards: [{ type: 'good', subType: 'event_token', amount: 1 }],
      },
    },
    {
      state,
      options: { showRewards: true },
      context: {
        requestPayload: [
          {
            requestId: 12,
            requestMethod: 'claim',
            requestData: ['guild_raidsP', 5],
          },
        ],
      },
    },
  );
  assert.equal(res.routed, 1);
  assert.equal(entries[0].source, 'qi');
});

test('InventoryService.useItem routes reward envelopes and ignores stock echoes', () => {
  const { entries, state } = capture();
  const deps = { state, options: { showRewards: true } };

  const loot = handleIntakeMessage(
    {
      requestClass: 'InventoryService',
      requestMethod: 'useItem',
      responseData: {
        rewards: [
          {
            type: 'good',
            subType: 'self_aid_kit',
            name: 'Self-Aid Kit',
            amount: 1,
          },
        ],
      },
    },
    deps,
  );
  assert.equal(loot.observed, true);
  assert.equal(loot.routed, 1);
  assert.equal(entries.at(-1).source, 'inventory');

  const echo = handleIntakeMessage(
    {
      requestClass: 'InventoryService',
      requestMethod: 'useItem',
      responseData: {
        id: 88,
        name: 'Self-Aid Kit',
        amount: 3,
        item: { __class__: 'ConsumableItemPayload' },
      },
    },
    deps,
  );
  assert.equal(echo.observed, true);
  assert.equal(echo.routed, 0);
  assert.equal(entries.length, 1);

  handleIntakeMessage(
    {
      requestClass: 'InventoryService',
      requestMethod: 'useItem',
      responseData: {
        itemAssetName: 'league_reward_chest',
        rewards: [{ type: 'resource', subType: 'strategy_points', amount: 10 }],
      },
    },
    deps,
  );
  assert.equal(entries.at(-1).payload.subType, 'strategy_points');
  assert.equal(entries.at(-1).source, 'inventory');
});

test('AutoAidService.collect fallback routes reward envelopes, ignores counters', () => {
  const { entries, state } = capture();
  const deps = { state, options: { showRewards: true } };

  const loot = handleIntakeMessage(
    {
      requestClass: 'AutoAidService',
      requestMethod: 'collect',
      responseData: {
        rewards: [
          { type: 'resource', subType: 'coins', name: '80 Coins', amount: 80 },
        ],
      },
    },
    deps,
  );
  assert.equal(loot.observed, true);
  assert.equal(loot.routed, 1);
  assert.equal(entries.at(-1).source, 'aid');

  const echo = handleIntakeMessage(
    {
      requestClass: 'AutoAidService',
      requestMethod: 'collect',
      responseData: { collectedAids: 24, remaining: 0 },
    },
    deps,
  );
  assert.equal(echo.observed, true);
  assert.equal(echo.routed, 0);
  assert.equal(entries.length, 1);
});

test('QI battle realm + node preview carry no loot; sibling collectRewardSet lands one QI line', async () => {
  const nodePreview = {
    requestClass: 'GuildRaidsMapService',
    requestMethod: 'getNodeExtendedInfo',
    requestId: 31,
    responseData: {
      actionProgress: 10,
      reward: {
        reward: {
          type: 'chest',
          subType: '',
          amount: 1,
          name: 'Normal Node Reward',
          possible_rewards: [
            {
              drop_chance: 5,
              reward: {
                type: 'resource',
                subType: 'guild_raids_money',
                amount: 26000,
              },
            },
          ],
        },
      },
    },
  };
  const battlePreview = {
    requestClass: 'BattlefieldService',
    requestMethod: 'getArmyPreview',
    requestId: 32,
    responseData: {
      battleId: 5001,
      battleType: { type: 'guild_raids' },
      state: { unitsOrder: [{ unitId: 1, type: 'light_melee' }] },
    },
  };
  const battleRealm = {
    requestClass: 'BattlefieldService',
    requestMethod: 'startByBattleType',
    requestId: 33,
    responseData: {
      battleId: 5001,
      battleType: { type: 'guild_raids' },
      isAutoBattle: true,
      state: {
        winnerBit: 1,
        unitsOrder: [{ unitId: 1, type: 'light_melee' }],
        stepHistory: [{ type: 'move' }],
      },
    },
  };
  const siblingClaim = {
    requestClass: 'RewardService',
    requestMethod: 'collectRewardSet',
    requestId: 33,
    responseData: {
      context: 'guild_raids',
      reward: {
        rewards: [
          {
            type: 'resource',
            subType: 'guild_raids_money',
            amount: 26000,
            name: '26,000 Quantum Coins',
          },
        ],
      },
    },
  };

  assert.deepEqual(normalizeRewardEnvelope(battlePreview).rewards, []);
  assert.deepEqual(normalizeRewardEnvelope(battleRealm).rewards, []);

  const previewCapture = capture();
  const previewRes = handleIntakeMessage(nodePreview, {
    state: previewCapture.state,
    options: { showRewards: true },
  });
  assert.equal(previewRes.observed, true);
  assert.equal(previewRes.routed, 0);
  assert.equal(previewCapture.entries.length, 0);

  const dispatcher = new MessageDispatcher();
  registerAllServices(dispatcher);
  assert.equal(
    typeof dispatcher.classFallbacks.get('BattlefieldService'),
    'function',
  );

  const lines = [];
  const off = rewardState.subscribe((snap) => {
    const entry = snap.getReward();
    if (entry) lines.push(entry);
  });
  try {
    const batch = await dispatcher.dispatchBatch([
      battlePreview,
      battleRealm,
      siblingClaim,
    ]);
    assert.equal(batch.failed, 0);
    const previewItem = batch.results.find(
      (r) => r.message.requestMethod === 'getArmyPreview',
    );
    assert.notEqual(previewItem.result?.unhandled, true);
    assert.equal(previewItem.result.routed, 0);

    assert.equal(lines.length, 1);
    assert.equal(lines[0].source, 'qi');
    assert.equal(lines[0].payload.amount, 26000);
  } finally {
    off();
    rewardState.clear();
  }
});

test('PvP arena pushes carry score, never loot, and are admitted by intake', async () => {
  const arenaBatch = [
    {
      requestClass: 'PVPArenaService',
      requestMethod: 'updatePlayer',
      requestId: 69,
      responseData: {
        player: { player_id: 1001, name: 'Player A' },
        rankingPoints: 25298,
        __class__: 'PVPArenaPlayer',
      },
    },
    {
      requestClass: 'PVPArenaService',
      requestMethod: 'addLog',
      requestId: 69,
      responseData: {
        time: 1791162832,
        otherPlayer: { player: { player_id: 1002, name: 'Player B' } },
        rankingPointsChange: 320,
        type: 'attack',
        __class__: 'PVPArenaAction',
      },
    },
    {
      requestClass: 'PVPArenaService',
      requestMethod: 'updateOpponents',
      requestId: 69,
      responseData: [{ rewardPoints: 300, difficulty: 'hard', era: 'Space' }],
    },
  ];

  for (const entry of arenaBatch) {
    assert.deepEqual(normalizeRewardEnvelope(entry).rewards, []);
  }

  // Bare payload without an amount is not loot.
  assert.deepEqual(
    normalizeRewardEnvelope({
      responseData: { type: 'resource', subType: 'guild_raids_money' },
    }).rewards,
    [],
  );
  assert.equal(
    normalizeRewardEnvelope({
      responseData: {
        type: 'resource',
        subType: 'guild_raids_money',
        amount: 1,
      },
    }).rewards.length,
    1,
  );

  const dispatcher = new MessageDispatcher();
  registerAllServices(dispatcher);
  assert.equal(
    typeof dispatcher.classFallbacks.get('PVPArenaService'),
    'function',
  );
  const lines = [];
  const off = rewardState.subscribe((snap) => {
    const entry = snap.getReward();
    if (entry) lines.push(entry);
  });
  try {
    const batch = await dispatcher.dispatchBatch(arenaBatch);
    assert.equal(batch.failed, 0);
    for (const item of batch.results)
      assert.notEqual(item.result?.unhandled, true);
    assert.equal(lines.length, 0);
  } finally {
    off();
    rewardState.clear();
  }
});

test('GE, GBG, QI and arena fight results route through one pipeline', () => {
  const reward = { type: 'resource', subType: 'coins', amount: 5 };
  const domains = [
    ['guild_raids', 'qi', 'showRewards'],
    ['guildExpedition', 'expedition', 'showGErewards'],
    ['battlegrounds_conquest', 'battleground', 'showGBGrewards'],
    ['pvp_arena', 'pvpArena', 'showGBRewards'],
  ];
  for (const [reason, source, option] of domains) {
    const route = resolveRoute(reason, [reward], { [option]: true }, []);
    assert.equal(route?.source, source);
    assert.equal(route?.enabled, true);
  }
  assert.equal(CLASS_INTAKE.BattlefieldService.source, null);
  assert.equal(CLASS_INTAKE.PVPArenaService.source, null);
});

test('QI donate ack and EventPass preview publish no loot; sibling claim routes to qi', async () => {
  const dispatcher = new MessageDispatcher();
  registerAllServices(dispatcher);
  const lines = [];
  const off = rewardState.subscribe((snap) => {
    const entry = snap.getReward();
    if (entry) lines.push(entry);
  });
  try {
    const batch = await dispatcher.dispatchBatch([
      {
        requestClass: 'GuildRaidsMapService',
        requestMethod: 'donate',
        requestId: 81,
        responseData: { __class__: 'Success' },
      },
      {
        requestClass: 'EventPassService',
        requestMethod: 'getPreview',
        requestId: 81,
        responseData: {
          passId: 'guild_raids_2_pass',
          teaserPrizes: { grandPrizes: [{ id: 1 }, { id: 2 }, { id: 3 }] },
        },
      },
      {
        requestClass: 'RewardService',
        requestMethod: 'collectRewardSet',
        requestId: 81,
        responseData: {
          context: 'guild_raids',
          reward: {
            rewards: [
              {
                type: 'resource',
                subType: 'guild_raids_money',
                amount: 26000,
              },
            ],
          },
        },
      },
    ]);
    assert.equal(batch.failed, 0);
    const byMethod = (m) =>
      batch.results.find((r) => r.message.requestMethod === m);
    assert.equal(byMethod('donate').result.routed, 0);
    assert.notEqual(byMethod('donate').result?.unhandled, true);
    assert.equal(byMethod('getPreview').result.routed, 0);
    assert.equal(lines.length, 1);
    assert.equal(lines[0].source, 'qi');
    assert.equal(lines[0].payload.amount, 26000);
  } finally {
    off();
    rewardState.clear();
  }
});

test('settlement advancement definitions and Success unlocks publish no loot', async () => {
  const dispatcher = new MessageDispatcher();
  registerAllServices(dispatcher);
  assert.equal(
    typeof dispatcher.classFallbacks.get('AdvancementService'),
    'undefined',
  );
  assert.equal(
    typeof dispatcher.handlers.get('AdvancementService.unlock'),
    'function',
  );

  const lines = [];
  const off = rewardState.subscribe((snap) => {
    const entry = snap.getReward();
    if (entry) lines.push(entry);
  });
  try {
    const batch = await dispatcher.dispatchBatch([
      {
        requestClass: 'AdvancementService',
        requestMethod: 'getAll',
        responseData: [
          {
            id: 'adv_viking_axes',
            name: 'Axe Smith',
            isUnlocked: false,
            requirements: { resources: { axes: 55 } },
            rewards: ['building_viking_hall', { entityId: 'decoration_axe' }],
          },
        ],
      },
      {
        requestClass: 'AdvancementService',
        requestMethod: 'unlock',
        responseData: { __class__: 'Success' },
      },
    ]);
    assert.equal(batch.failed, 0);
    assert.equal(lines.length, 0);
  } finally {
    off();
    rewardState.clear();
  }
});
