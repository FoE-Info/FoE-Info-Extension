import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const { addToBucket, resolveBucketKey, SOURCE_BUCKETS } =
  await import('../../src/js/ui/rewardCategories.js');
const questPkg = await import('../../src/js/msg/QuestService.js');
const { QuestService } = questPkg.default || questPkg;

const rewardCategoriesSrc = readFileSync(
  fileURLToPath(
    new URL('../../src/js/ui/rewardCategories.js', import.meta.url),
  ),
  'utf8',
);
const rewardRendererSrc = readFileSync(
  fileURLToPath(new URL('../../src/js/ui/RewardRenderer.mjs', import.meta.url)),
  'utf8',
);
const cityProductionSrc = readFileSync(
  fileURLToPath(
    new URL('../../src/js/msg/CityProductionService.js', import.meta.url),
  ),
  'utf8',
);

function makeBuckets() {
  return { rewardsGeneric: {}, rewardsCity: {}, rewardsArmy: {} };
}

test('Reward routing — single-source category map', async (t) => {
  await t.test('maps only the explicit sources to their categories', () => {
    assert.deepEqual(SOURCE_BUCKETS, {
      greatBuilding: 'rewardsGeneric',
      battleground: 'rewardsGeneric',
      expedition: 'rewardsGeneric',
      qi: 'rewardsGeneric',
      eventPass: 'rewardsGeneric',
      inventory: 'rewardsGeneric',
      castleSystem: 'rewardsGeneric',
      outpost: 'rewardsGeneric',
      resourceShop: 'rewardsGeneric',
      timedReward: 'rewardsGeneric',
      incident: 'rewardsGeneric',
      shards: 'rewardsGeneric',
      calendar: 'rewardsGeneric',
      event: 'rewardsGeneric',
      tavern: 'rewardsGeneric',
      plunder: 'rewardsGeneric',
      aid: 'rewardsGeneric',
      pvpArena: 'rewardsGeneric',
      antiquesShop: 'rewardsGeneric',
      antiquesSales: 'rewardsGeneric',
      himejiCastle: 'rewardsGeneric',
      spaceCarrier: 'rewardsGeneric',
      quest: 'rewardsCity',
      cityProductionArmy: 'rewardsArmy',
      cityProductionCity: 'rewardsCity',
      cityProductionQI: 'rewardsCity',
      cityProductionGalaxy: 'rewardsCity',
    });
  });

  await t.test('resolves known sources and rejects unknown ones', () => {
    assert.equal(resolveBucketKey('greatBuilding'), 'rewardsGeneric');
    assert.equal(resolveBucketKey('quest'), 'rewardsCity');
    assert.equal(resolveBucketKey('expedition'), 'rewardsGeneric');
    assert.equal(resolveBucketKey('qi'), 'rewardsGeneric');
    assert.equal(resolveBucketKey('eventPass'), 'rewardsGeneric');
    assert.equal(resolveBucketKey('inventory'), 'rewardsGeneric');
    assert.equal(resolveBucketKey('castleSystem'), 'rewardsGeneric');
    assert.equal(resolveBucketKey('outpost'), 'rewardsGeneric');
    assert.equal(resolveBucketKey('resourceShop'), 'rewardsGeneric');
    assert.equal(resolveBucketKey('timedReward'), 'rewardsGeneric');
    assert.equal(resolveBucketKey('incident'), 'rewardsGeneric');
    assert.equal(resolveBucketKey('shards'), 'rewardsGeneric');
    assert.equal(resolveBucketKey('calendar'), 'rewardsGeneric');
    assert.equal(resolveBucketKey('event'), 'rewardsGeneric');
    assert.equal(resolveBucketKey('tavern'), 'rewardsGeneric');
    assert.equal(resolveBucketKey('plunder'), 'rewardsGeneric');
    assert.equal(resolveBucketKey('aid'), 'rewardsGeneric');
    assert.equal(resolveBucketKey('cityProductionArmy'), 'rewardsArmy');
    assert.equal(resolveBucketKey('cityProductionCity'), 'rewardsCity');
    assert.equal(resolveBucketKey('cityProductionQI'), 'rewardsCity');
    assert.equal(resolveBucketKey('cityProductionGalaxy'), 'rewardsCity');
    assert.equal(resolveBucketKey('guildExpedition'), null);
    assert.equal(resolveBucketKey('battlegrounds_conquest'), null);
    assert.equal(resolveBucketKey('otherPlayer'), null);
  });

  await t.test('isolates each source to exactly one bucket', () => {
    const buckets = makeBuckets();

    assert.equal(
      addToBucket(buckets, 'greatBuilding', 'Arc BP', 2),
      'rewardsGeneric',
    );
    assert.equal(buckets.rewardsGeneric['Arc BP'], 2);
    assert.deepEqual(buckets.rewardsCity, {});
    assert.deepEqual(buckets.rewardsArmy, {});

    assert.equal(addToBucket(buckets, 'quest', 'Wood', 5), 'rewardsCity');
    assert.equal(buckets.rewardsCity.Wood, 5);
    assert.deepEqual(buckets.rewardsArmy, {});

    assert.equal(
      addToBucket(buckets, 'cityProductionArmy', 'Spearfighter', 1),
      'rewardsArmy',
    );
    assert.equal(buckets.rewardsArmy.Spearfighter, 1);

    assert.equal(
      addToBucket(buckets, 'cityProductionCity', 'Iron', 3),
      'rewardsCity',
    );
    assert.equal(buckets.rewardsCity.Iron, 3);
    assert.equal(buckets.rewardsGeneric['Arc BP'], 2);
  });

  await t.test('accumulates repeat rewards in the same bucket', () => {
    const buckets = makeBuckets();
    addToBucket(buckets, 'quest', 'Coins', 10);
    addToBucket(buckets, 'quest', 'Coins', 4);
    assert.equal(buckets.rewardsCity.Coins, 14);
  });

  await t.test('ignores unknown sources without mutating buckets', () => {
    const buckets = makeBuckets();
    assert.equal(addToBucket(buckets, 'guildExpedition', 'Relic', 1), null);
    assert.deepEqual(buckets, makeBuckets());
  });

  await t.test('RewardRenderer delegates bucketing to the shared map', () => {
    assert.match(rewardRendererSrc, /import \{ addToBucket \}/);
    assert.match(
      rewardRendererSrc,
      /export function showReward\(source, payload\)/,
    );
    assert.match(rewardRendererSrc, /createLogger\('RewardRenderer'\)/);
    assert.doesNotMatch(rewardRendererSrc, /guildExpedition/);
    assert.doesNotMatch(rewardRendererSrc, /battlegrounds_conquest/);
  });

  await t.test('category map owns the only reward bucket definitions', () => {
    assert.match(rewardCategoriesSrc, /greatBuilding: 'rewardsGeneric'/);
    assert.match(rewardCategoriesSrc, /quest: 'rewardsCity'/);
    assert.match(rewardCategoriesSrc, /cityProductionArmy: 'rewardsArmy'/);
    assert.match(rewardCategoriesSrc, /cityProductionCity: 'rewardsCity'/);
    assert.match(rewardCategoriesSrc, /cityProductionQI: 'rewardsCity'/);
    assert.match(rewardCategoriesSrc, /\bqi: 'rewardsGeneric'/);
    assert.match(rewardCategoriesSrc, /\beventPass: 'rewardsGeneric'/);
  });
});

function claimQuest(service, questId, responseData = []) {
  const requestId = 9000 + questId;
  return service.getUpdates(
    {
      requestClass: 'QuestService',
      requestMethod: 'getUpdates',
      requestId,
      responseData,
    },
    {
      requestPayload: [
        {
          requestId,
          requestClass: 'QuestService',
          requestMethod: 'advanceQuest',
          requestData: [questId],
        },
      ],
    },
  );
}

test('QuestService counts quest rewards at collect time only', async (t) => {
  await t.test('closed rows never count; a claim settles the loot once', () => {
    const calls = [];
    const service = new QuestService({
      rewardState: { setReward: (entry) => calls.push(entry) },
    });

    const completedReward = {
      type: 'resource',
      subType: 'coins',
      name: 'Coins',
      amount: 500,
    };
    const activeReward = {
      type: 'resource',
      subType: 'supplies',
      name: 'Supplies',
      amount: 100,
    };

    service.getUpdates({
      responseData: [
        {
          id: 101,
          title: 'Done',
          state: 'closed',
          genericRewards: [completedReward],
        },
        {
          id: 102,
          title: 'Pending',
          state: 'accepted',
          genericRewards: [activeReward],
        },
      ],
    });
    assert.equal(calls.length, 0);

    service.getUpdates({
      responseData: [
        { id: 102, state: 'collectReward', genericRewards: [activeReward] },
      ],
    });
    assert.equal(calls.length, 0);
    claimQuest(service, 102);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].source, 'quest');
    assert.equal(calls[0].payload, activeReward);
  });

  await t.test('re-delivered rows and re-claims stay at one entry', () => {
    const calls = [];
    const service = new QuestService({
      rewardState: { setReward: (entry) => calls.push(entry) },
    });

    const closed = {
      responseData: [
        {
          id: 201,
          title: 'Done',
          state: 'closed',
          genericRewards: [{ type: 'resource', subType: 'coins', amount: 5 }],
        },
      ],
    };
    service.getUpdates(closed);
    service.getUpdates(closed);
    assert.equal(calls.length, 0);

    service.getUpdates({
      responseData: [
        {
          id: 201,
          state: 'collectReward',
          genericRewards: [{ type: 'resource', subType: 'coins', amount: 5 }],
        },
      ],
    });
    claimQuest(service, 201);
    assert.equal(calls.length, 1);
    claimQuest(service, 201);
    assert.equal(calls.length, 1);
  });

  await t.test(
    'a closed transition never counts; the same row under a claim does',
    () => {
      const calls = [];
      const service = new QuestService({
        rewardState: { setReward: (entry) => calls.push(entry) },
      });

      const reward = { type: 'resource', subType: 'coins', amount: 5 };
      service.getUpdates({
        responseData: [
          { id: 301, state: 'accepted', genericRewards: [reward] },
        ],
      });
      service.getUpdates({
        responseData: [{ id: 301, state: 'closed', genericRewards: [reward] }],
      });
      assert.equal(calls.length, 0);

      service.getUpdates(
        {
          requestClass: 'QuestService',
          requestMethod: 'getUpdates',
          requestId: 31,
          responseData: [
            { id: 301, state: 'closed', genericRewards: [reward] },
          ],
        },
        {
          requestPayload: [
            {
              requestId: 31,
              requestClass: 'QuestService',
              requestMethod: 'advanceQuest',
              requestData: [301],
            },
          ],
        },
      );
      assert.equal(calls.length, 1);
      assert.equal(calls[0].source, 'quest');
    },
  );

  await t.test(
    'season backlog never floods the tally, in any batch; only collects do',
    () => {
      const calls = [];
      const service = new QuestService({
        rewardState: { setReward: (entry) => calls.push(entry) },
      });

      const startupReward = { type: 'item', subType: 'upgrade_kit', amount: 1 };
      const subsequentReward = {
        type: 'resource',
        subType: 'coins',
        amount: 50,
      };

      service.getUpdates({
        responseData: [
          { id: 401, state: 'closed', genericRewards: [startupReward] },
          { id: 402, state: 'accepted', genericRewards: [subsequentReward] },
        ],
      });
      assert.equal(calls.length, 0);

      service.getUpdates({
        responseData: [
          { id: 401, state: 'closed', genericRewards: [startupReward] },
          { id: 402, state: 'closed', genericRewards: [subsequentReward] },
        ],
      });
      assert.equal(calls.length, 0);

      service.getUpdates(
        {
          requestClass: 'QuestService',
          requestMethod: 'getUpdates',
          requestId: 41,
          responseData: [
            { id: 401, state: 'closed', genericRewards: [startupReward] },
          ],
        },
        {
          requestPayload: [
            {
              requestId: 41,
              requestClass: 'QuestService',
              requestMethod: 'advanceQuest',
              requestData: [401],
            },
          ],
        },
      );
      assert.equal(calls.length, 1);
      assert.equal(calls[0].payload, startupReward);
    },
  );

  await t.test(
    'stays silent while reward routing is disabled, counts after',
    () => {
      const calls = [];
      const service = new QuestService({
        rewardState: { setReward: (entry) => calls.push(entry) },
      });
      service.resolveShowRewards = () => false;

      service.getUpdates({
        responseData: [
          {
            id: 401,
            state: 'collectReward',
            genericRewards: [{ type: 'resource', subType: 'coins', amount: 5 }],
          },
        ],
      });
      claimQuest(service, 401);
      assert.equal(calls.length, 0);

      service.resolveShowRewards = () => true;
      claimQuest(service, 401);
      assert.equal(calls.length, 1);
    },
  );

  await t.test('accepts dict and nested quest envelopes', () => {
    const calls = [];
    const service = new QuestService({
      rewardState: { setReward: (entry) => calls.push(entry) },
    });

    service.getUpdates({
      responseData: {
        quests: {
          701: { id: 701, state: 'accepted', genericRewards: [] },
        },
      },
    });
    assert.equal(calls.length, 0);

    service.getUpdates({
      responseData: {
        quests: {
          701: {
            id: 701,
            state: 'closed',
            genericRewards: [
              { type: 'resource', subType: 'coins', amount: 250 },
            ],
          },
        },
      },
    });
    assert.equal(calls.length, 0);

    service.getUpdates({
      responseData: {
        quests: {
          701: {
            id: 701,
            state: 'collectReward',
            genericRewards: [
              { type: 'resource', subType: 'coins', amount: 250 },
            ],
          },
        },
      },
    });
    claimQuest(service, 701);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].source, 'quest');

    service.getUpdates({
      responseData: {
        702: {
          id: 702,
          state: 'collectReward',
          genericRewards: [{ type: 'good', subType: 'gear', amount: 1 }],
        },
      },
    });
    assert.equal(calls.length, 1);

    claimQuest(service, 702);
    assert.equal(calls.length, 2);
    assert.equal(calls[1].payload.subType, 'gear');

    service.getUpdates({ responseData: { success: true, count: 3 } });
    assert.equal(calls.length, 2);
  });

  await t.test(
    'routes concretely named rewards without a type but never the Random Reward placeholder',
    () => {
      const calls = [];
      const service = new QuestService({
        rewardState: { setReward: (entry) => calls.push(entry) },
      });

      service.getUpdates({
        responseData: [
          {
            id: 801,
            state: 'collectReward',
            genericRewards: [
              { name: '5 Silver Crystals', amount: 5 },
              { name: 'Random Reward', amount: 1 },
              { name: 'Mystery Box', amount: 1, flags: ['random'] },
            ],
          },
        ],
      });
      claimQuest(service, 801);
      assert.equal(calls.length, 1);
      assert.equal(calls[0].payload.name, '5 Silver Crystals');

      const later = [];
      const service2 = new QuestService({
        rewardState: { setReward: (entry) => later.push(entry) },
      });
      service2.getUpdates({
        responseData: [
          {
            id: 802,
            state: 'collectReward',
            genericRewards: [{ name: '', amount: 1 }],
          },
        ],
      });
      claimQuest(service2, 802);
      assert.equal(later.length, 0);
      service2.getUpdates({
        responseData: [
          {
            id: 802,
            state: 'collectReward',
            genericRewards: [{ name: '30 Forge Points', amount: 30 }],
          },
        ],
      });
      claimQuest(service2, 802);
      assert.equal(later.length, 1);
    },
  );

  await t.test(
    'empty first packet and backlog closes never count; post-backlog collects do',
    () => {
      const calls = [];
      const service = new QuestService({
        rewardState: { setReward: (entry) => calls.push(entry) },
      });

      service.getUpdates({ responseData: [] });
      service.getUpdates({
        responseData: [
          {
            id: 901,
            state: 'closed',
            genericRewards: [
              { type: 'resource', subType: 'coins', amount: 1000 },
            ],
          },
        ],
      });
      assert.equal(calls.length, 0);

      service.getUpdates({
        responseData: [
          { id: 901, state: 'closed', genericRewards: [] },
          {
            id: 902,
            state: 'collectReward',
            genericRewards: [
              { type: 'resource', subType: 'supplies', amount: 300 },
            ],
          },
        ],
      });
      assert.equal(calls.length, 0);

      claimQuest(service, 902);
      assert.equal(calls.length, 1);
      assert.equal(calls[0].payload.subType, 'supplies');
    },
  );
});

test('CityProductionService publishes rewards to the shared RewardState', () => {
  assert.match(cityProductionSrc, /rewardState\.setReward\(\{/);
  assert.match(cityProductionSrc, /source: 'cityProductionArmy'/);
  assert.match(cityProductionSrc, /cityProductionSource\(reward, resource\)/);
  assert.match(cityProductionSrc, /'cityProductionQI'/);
  assert.match(cityProductionSrc, /'cityProductionCity'/);
  assert.match(cityProductionSrc, /'cityProductionGalaxy'/);
  assert.doesNotMatch(cityProductionSrc, /showReward\(/);
  assert.doesNotMatch(cityProductionSrc, /rewardsArmy\[/);
  assert.doesNotMatch(cityProductionSrc, /rewardsCity\[/);
});

test('isQiProduction recognizes QI entities by id, asset, and resource key', async () => {
  const { isQiProduction, cityProductionSource, pickupProduction } =
    await import('../../src/js/msg/CityProductionService.js');
  assert.equal(
    isQiProduction({ cityentity_id: 'W_GuildRaidsLateMiddleAge_Residential1' }),
    true,
  );
  assert.equal(
    isQiProduction({
      cityentity_id: 'B_BronzeAge_House1',
      state: {
        productionOption: {
          asset: 'production_icon_guild_raids_residential_1_money',
        },
      },
    }),
    true,
  );
  assert.equal(
    isQiProduction(
      { cityentity_id: 'B_BronzeAge_House1' },
      'guild_raids_money',
    ),
    true,
  );
  assert.equal(
    isQiProduction({ cityentity_id: 'B_BronzeAge_House1' }, 'money'),
    false,
  );
  assert.equal(
    cityProductionSource({
      cityentity_id: 'H_GuildRaidsEarlyMiddleAge_Townhall',
    }),
    'cityProductionQI',
  );
  assert.equal(
    cityProductionSource({ cityentity_id: 'B_BronzeAge_House1' }, 'supplies'),
    'cityProductionCity',
  );

  const packet = JSON.parse(
    readFileSync(
      new URL('../fixtures/rpc/har/qi/production_pickup.json', import.meta.url),
      'utf8',
    ),
  );
  const { rewardState } = await import('../../src/js/state/RewardState.js');
  const seen = [];
  const off = rewardState.subscribe((snap) => {
    const entry = snap.getReward();
    if (entry) seen.push(entry);
  });
  try {
    for (const capture of packet.captures) pickupProduction(capture);
  } finally {
    off();
    rewardState.clear();
  }
  assert.ok(seen.length > 0);
  assert.deepEqual(
    [...new Set(seen.map((entry) => entry.source))],
    ['cityProductionQI'],
  );
  assert.ok(
    seen.every((entry) => entry.payload.subType.startsWith('guild_raids_')),
  );

  const plain = [];
  const offPlain = rewardState.subscribe((snap) => {
    const entry = snap.getReward();
    if (entry) plain.push(entry);
  });
  try {
    pickupProduction({
      responseData: {
        updatedEntities: [
          {
            id: 1,
            cityentity_id: 'B_BronzeAge_House1',
            state: {
              current_product: { product: { resources: { money: 100 } } },
            },
          },
        ],
      },
    });
  } finally {
    offPlain();
    rewardState.clear();
  }
  assert.equal(plain.length, 1);
  assert.equal(plain[0].source, 'cityProductionCity');
});

test('recurring quests count each collected cycle but never duplicate its claim', () => {
  const entries = [];
  const service = new QuestService({
    rewardState: { setReward: (entry) => entries.push(entry) },
  });
  const random = { type: '', name: 'Random Reward', flags: ['random'] };
  const good = {
    type: 'good',
    subType: 'dark_energy_battery',
    amount: 5,
    name: '5 Dark Energy Batteries',
  };
  const update = (state, rewards) =>
    service.getUpdates({
      responseData: [
        { id: 1, type: 'generic', state, genericRewards: rewards },
      ],
    });
  update('accepted', [random]);
  update('collectReward', [good]);
  update('collectReward', [good]);
  assert.equal(entries.length, 0);

  claimQuest(service, 1);
  assert.equal(entries.length, 1);
  claimQuest(service, 1);
  assert.equal(entries.length, 1);

  update('accepted', [random]);
  const fp = {
    type: 'resource',
    subType: 'strategy_points',
    amount: 10,
    name: '10 Forge Points',
  };
  update('collectReward', [fp]);
  assert.equal(entries.length, 1);
  claimQuest(service, 1);
  assert.equal(entries.length, 2);
  assert.deepEqual(
    entries.map((entry) => entry.payload),
    [good, fp],
  );
  assert.deepEqual(
    entries.map((x) => x.source),
    ['quest', 'quest'],
  );
});

test('unresolved ready rewards settle nothing and do not block a later resolved payout', () => {
  const entries = [];
  const service = new QuestService({
    rewardState: { setReward: (entry) => entries.push(entry) },
  });
  const ready = (genericRewards) =>
    service.getUpdates({
      responseData: [{ id: 1, state: 'collectReward', genericRewards }],
    });

  ready([]);
  assert.equal(claimQuest(service, 1).claimedRewards, 0);

  ready([{ type: '', name: 'Random Reward' }]);
  assert.equal(claimQuest(service, 1).claimedRewards, 0);

  ready([{ type: 'resource', subType: 'supplies', amount: 500 }]);
  assert.equal(entries.length, 0);
  claimQuest(service, 1);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].payload.subType, 'supplies');
});

test('captured ready goods count nothing until each quest is collected', () => {
  const packet = JSON.parse(
    readFileSync(
      new URL(
        '../fixtures/rpc/live/recurring-quest-rewards.json',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  const calls = [];
  const service = new QuestService({
    rewardState: { setReward: (entry) => calls.push(entry) },
  });
  service.getUpdates(packet);
  service.getUpdates(packet);
  assert.equal(calls.length, 0);

  claimQuest(service, 700016);
  claimQuest(service, 700021);
  assert.deepEqual(
    calls.map((entry) => [
      entry.source,
      entry.payload.subType,
      entry.payload.amount,
    ]),
    [
      ['quest', 'dark_energy_battery', 5],
      ['quest', 'deep_space_data', 5],
    ],
  );

  service.getUpdates(packet);
  claimQuest(service, 700016);
  claimQuest(service, 700021);
  assert.equal(calls.length, 2);
});

test('captured repeated quest IDs award different loot on successive cycles', () => {
  const sequence = JSON.parse(
    readFileSync(
      new URL(
        '../fixtures/rpc/live/recurring-quest-cycles.json',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  const entries = [];
  const service = new QuestService({
    rewardState: { setReward: (entry) => entries.push(entry) },
  });
  const collectedAfterPacket = {
    4: [700016],
    5: [700021],
    11: [700017],
    22: [700016],
    23: [700021],
  };
  sequence.forEach((packet, index) => {
    service.getUpdates(packet);
    for (const questId of collectedAfterPacket[index] || [])
      claimQuest(service, questId);
  });
  assert.deepEqual(
    entries.map((entry) => [entry.payload.name, entry.payload.amount]),
    [
      ['5 Dark Energy Batteries', 5],
      ['5 Deep Space Data', 5],
      ['177,300 Coins', 177300],
      ['5 Silver Crystals', 5],
      ['560,400 Coins', 560400],
    ],
  );
});
