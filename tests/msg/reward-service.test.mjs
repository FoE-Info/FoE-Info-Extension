import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'webextension-polyfill')
      return {
        url: 'data:text/javascript,export default {}',
        shortCircuit: true,
      };
    return nextResolve(specifier, context);
  },
});
const { collectReward, collectRewardSet, rewardService } =
  await import('../../src/js/msg/RewardService.js');
const packet = JSON.parse(
  fs.readFileSync(
    new URL('../fixtures/rpc/live/gbg-collected-reward.json', import.meta.url),
    'utf8',
  ),
);
test('captured GBG collectReward envelope publishes its actual reward through shared state', () => {
  const entries = [];
  collectReward(packet, {
    state: { setReward: (entry) => entries.push(entry) },
    options: { showGBGrewards: true },
  });
  assert.deepEqual(entries, [
    { source: 'battleground', payload: packet.responseData[0][0] },
  ]);
});
test('GBG reward toggle suppresses publication; unrelated sources and malformed envelopes are ignored', () => {
  const entries = [],
    state = { setReward: (entry) => entries.push(entry) };
  collectReward(packet, { state, options: { showGBGrewards: false } });
  for (const responseData of [
    undefined,
    [],
    [[], 'quest'],
    [null, 'battlegrounds_conquest'],
  ])
    collectReward({ responseData }, { state, options: {} });
  assert.deepEqual(entries, []);
});
test('reward service registers the collected reward routes centrally', () => {
  const routes = [];
  rewardService.register({ register: (...args) => routes.push(args) });
  assert.equal(routes[0][0], 'RewardService');
  assert.equal(routes[0][1], 'collectReward');
  assert.equal(typeof routes[0][2], 'function');
  assert.equal(routes[1][0], 'RewardService');
  assert.equal(routes[1][1], 'collectRewardSet');
  assert.equal(typeof routes[1][2], 'function');
});

test('captured GE source routes through its own toggle and reward bucket', () => {
  const payload = {
    type: 'consumable',
    subType: 'fragment',
    amount: 4,
    name: '4 Fragments of Ancient Temple - Active',
  };
  const entries = [];
  const state = { setReward: (entry) => entries.push(entry) };
  const msg = { responseData: [[payload], 'guildExpedition'] };
  collectReward(msg, {
    state,
    options: { showGErewards: true, showGBGrewards: false },
  });
  assert.deepEqual(entries, [{ source: 'expedition', payload }]);
  collectReward(msg, { state, options: { showGErewards: false } });
  assert.equal(entries.length, 1);
});

test('GE notification rewards use the same GE route', () => {
  const payload = { type: 'resource', subType: 'gex_coyote', amount: 900 };
  const entries = [];
  collectReward(
    { responseData: [[payload], 'guild_expedition_reward_notification'] },
    {
      state: { setReward: (entry) => entries.push(entry) },
      options: { showGErewards: true },
    },
  );
  assert.deepEqual(entries, [{ source: 'expedition', payload }]);
});

test('captured PvP rewards publish goods and chest contents without counting the chest twice', () => {
  const packets = JSON.parse(
    fs.readFileSync(
      new URL(
        '../fixtures/rpc/live/pvp-collected-rewards.json',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  const entries = [];
  for (const packet of packets)
    collectReward(packet, {
      state: { setReward: (entry) => entries.push(entry) },
      options: { showGBRewards: true },
    });
  assert.deepEqual(
    entries.map(({ source, payload }) => [
      source,
      payload.subType,
      payload.amount,
    ]),
    [
      ['pvpArena', 'deep_space_data', 20],
      ['pvpArena', 'pvp_arena_attempt', 5],
      ['pvpArena', 'money', 710000],
      ['pvpArena', 'supplies', 1330000],
      ['pvpArena', 'pvp_arena_attempt', 2],
    ],
  );
  const disabled = [];
  collectReward(packets[0], {
    state: { setReward: (entry) => disabled.push(entry) },
    options: { showGBRewards: false },
  });
  assert.deepEqual(disabled, []);
});

test('six captured Antiques Dealer purchases publish exactly six purchased rewards', () => {
  const packets = JSON.parse(
    fs.readFileSync(
      new URL(
        '../fixtures/rpc/live/antiques-shop-rewards.json',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  assert.equal(packets.length, 6);
  const entries = [];
  for (const packet of packets)
    collectReward(packet, {
      state: { setReward: (entry) => entries.push(entry) },
      options: { showGBRewards: true },
    });
  assert.equal(entries.length, 6);
  assert.ok(
    entries.every(
      (entry) => entry.source === 'antiquesShop' && entry.payload.amount === 1,
    ),
  );
  assert.deepEqual(
    entries.map((entry) => entry.payload.name),
    [
      'Gift Tower',
      'Victory Tower Upgrade Kit',
      'Hanami Bridge Selection Kit',
      'Fragment of Wishing Well',
      'Gate Statue East',
      '8h Mass Coin Rush',
    ],
  );
});

test('collected exchange publishes actual Trade Coins and Gemstones, including bonuses', () => {
  const packet = JSON.parse(
    fs.readFileSync(
      new URL(
        '../fixtures/rpc/live/antiques-exchange-rewards.json',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  const entries = [];
  collectReward(packet, {
    state: { setReward: (entry) => entries.push(entry) },
    options: { showGBRewards: true },
  });
  assert.deepEqual(
    entries.map(({ source, payload }) => [
      source,
      payload.subType,
      payload.amount,
    ]),
    [
      ['antiquesSales', 'trade_coins', 21384],
      ['antiquesSales', 'gemstones', 32],
    ],
  );
});

test('Himeji rewards retain their building source regardless of combat context', () => {
  const packet = JSON.parse(
    fs.readFileSync(
      new URL('../fixtures/rpc/live/gbg-spoils-reward.json', import.meta.url),
      'utf8',
    ),
  );
  for (const view of ['GBG', 'GE', 'OWN_CITY', null]) {
    const entries = [];
    collectReward(packet, {
      state: { setReward: (entry) => entries.push(entry) },
      options: {
        showGBRewards: true,
        showGBGrewards: false,
        showGErewards: false,
      },
      getCurrentView: () => view,
    });
    assert.equal(entries[0].source, 'himejiCastle');
  }
  const disabled = [];
  collectReward(packet, {
    state: { setReward: (entry) => disabled.push(entry) },
    options: { showGBRewards: false },
  });
  assert.deepEqual(disabled, []);
});

test('Space Carrier rewards use their building source', () => {
  const entries = [];
  collectReward(
    {
      responseData: [
        [{ type: 'resource', subType: 'strategy_points', amount: 10 }],
        'diplomaticGifts',
      ],
    },
    {
      state: { setReward: (entry) => entries.push(entry) },
      options: { showGBRewards: true },
    },
  );
  assert.equal(entries[0].source, 'spaceCarrier');
});

test('collectRewardSet routes QI node-chest and event-pass contexts to the qi source', () => {
  const entries = [];
  const state = { setReward: (entry) => entries.push(entry) };
  collectRewardSet(
    {
      responseData: {
        context: 'guild_raids',
        reward: {
          rewards: [
            {
              type: 'resource',
              subType: 'guild_raids_money',
              amount: 28000,
              name: '28k Quantum Coins',
            },
            {
              type: 'resource',
              subType: 'strategy_points',
              amount: 26000,
              name: '26k Quantum Coins',
            },
          ],
        },
      },
    },
    { state, options: { showRewards: true } },
  );
  assert.deepEqual(
    entries.map(({ source, payload }) => [
      source,
      payload.subType,
      payload.amount,
    ]),
    [
      ['qi', 'guild_raids_money', 28000],
      ['qi', 'strategy_points', 26000],
    ],
  );

  entries.length = 0;
  collectRewardSet(
    {
      responseData: {
        context: 'guild_raidsP',
        reward: {
          rewards: [
            {
              type: 'set',
              rewards: [
                {
                  type: 'good',
                  subType: 'guild_raids_chrono_alloy',
                  amount: 5,
                },
              ],
            },
          ],
        },
      },
    },
    { state, options: {} },
  );
  assert.deepEqual(
    entries.map(({ source, payload }) => [
      source,
      payload.subType,
      payload.amount,
    ]),
    [['qi', 'guild_raids_chrono_alloy', 5]],
    'pass context and nested sets route like node chests',
  );
});

test('collectRewardSet ignores unrouted contexts, malformed payloads, and the disabled toggle', () => {
  const entries = [];
  const state = { setReward: (entry) => entries.push(entry) };
  for (const msg of [
    undefined,
    { responseData: null },
    {
      responseData: {
        context: 'collectAll',
        reward: { rewards: [{ type: 'good', amount: 1 }] },
      },
    },
    { responseData: { context: 'guild_raids' } },
    { responseData: { context: 'guild_raids', reward: { rewards: 'nope' } } },
  ])
    collectRewardSet(msg, { state, options: { showRewards: true } });
  assert.deepEqual(entries, [], 'main-city aggregates stay unrouted');

  collectRewardSet(
    {
      responseData: {
        context: 'birthday_event',
        reward: { rewards: [{ type: 'good', subType: 'cake', amount: 2 }] },
      },
    },
    { state, options: { showRewards: true } },
  );
  assert.deepEqual(
    entries.map(({ source, payload }) => [source, payload.subType]),
    [['event', 'cake']],
  );

  collectRewardSet(
    {
      responseData: {
        context: 'guild_raids',
        reward: {
          rewards: [
            { type: 'resource', subType: 'guild_raids_money', amount: 1 },
          ],
        },
      },
    },
    { state, options: { showRewards: false } },
  );
  assert.equal(
    entries.length,
    1,
    'showRewards=false suppresses QI loot (not showGBRewards)',
  );
});

test('legacy collectReward routes guild_raids and QI-marked event_pass to the qi source', () => {
  const entries = [];
  const state = { setReward: (entry) => entries.push(entry) };
  collectReward(
    {
      responseData: [
        [{ type: 'resource', subType: 'guild_raids_currency', amount: 120 }],
        'guild_raids',
      ],
    },
    { state, options: { showRewards: true } },
  );
  assert.equal(entries[0].source, 'qi');

  entries.length = 0;
  collectReward(
    {
      responseData: [
        [{ type: 'good', subType: 'guild_raids_chrono_alloy', amount: 2 }],
        'event_pass',
      ],
    },
    { state, options: { showRewards: true } },
  );
  assert.equal(entries.length, 1);
  assert.equal(entries[0].source, 'qi');

  entries.length = 0;
  collectReward(
    {
      responseData: [
        [{ type: 'good', subType: 'event_token', amount: 2 }],
        'event_pass',
      ],
    },
    { state, options: { showRewards: true } },
  );
  assert.equal(entries.length, 1);
  assert.equal(entries[0].source, 'eventPass');

  entries.length = 0;
  collectReward(
    {
      responseData: [
        [{ type: 'resource', subType: 'guild_raids_money', amount: 5 }],
        'guild_raids',
      ],
    },
    { state, options: { showRewards: false, showGBRewards: true } },
  );
  assert.deepEqual(
    entries,
    [],
    'QI loot gates on showRewards, not showGBRewards',
  );
});

test('collectRewardSet routes antiques dealer claims by context', () => {
  const entries = [];
  const state = { setReward: (entry) => entries.push(entry) };
  collectRewardSet(
    {
      responseData: {
        context: 'item_shop',
        reward: {
          rewards: [{ type: 'building', subType: 'Gift Tower', amount: 1 }],
        },
      },
    },
    { state, options: { showGBRewards: true } },
  );
  collectRewardSet(
    {
      responseData: {
        context: 'item_exchange',
        reward: {
          rewards: [{ type: 'resource', subType: 'trade_coins', amount: 30 }],
        },
      },
    },
    { state, options: { showGBRewards: true } },
  );
  assert.deepEqual(
    entries.map(({ source, payload }) => [source, payload.subType]),
    [
      ['antiquesShop', 'Gift Tower'],
      ['antiquesSales', 'trade_coins'],
    ],
  );

  entries.length = 0;
  collectRewardSet(
    {
      responseData: {
        context: 'item_shop',
        reward: { rewards: [{ type: 'building', amount: 1 }] },
      },
    },
    { state, options: { showGBRewards: false } },
  );
  assert.deepEqual(entries, []);

  entries.length = 0;
  for (const context of ['collectAll', 'castle_daily']) {
    collectRewardSet(
      {
        responseData: {
          context,
          reward: { rewards: [{ type: 'good', amount: 1 }] },
        },
      },
      { state, options: {} },
    );
  }
  assert.deepEqual(entries, []);

  for (const context of ['history_event', 'hidden_reward']) {
    collectRewardSet(
      {
        responseData: {
          context,
          reward: {
            rewards: [{ type: 'good', subType: `token_${context}`, amount: 1 }],
          },
        },
      },
      { state, options: {} },
    );
  }
  assert.deepEqual(
    entries.map((e) => e.source),
    ['event', 'incident'],
  );
});

test('set-style envelopes arriving on the legacy collectReward class delegate to the set router', () => {
  const entries = [];
  const state = { setReward: (entry) => entries.push(entry) };
  collectReward(
    {
      responseData: {
        context: 'item_shop',
        reward: {
          rewards: [{ type: 'resource', subType: 'antiques', amount: 7 }],
        },
      },
    },
    { state, options: { showGBRewards: true } },
  );
  assert.equal(entries.length, 1);
  assert.equal(entries[0].source, 'antiquesShop');
});

test('castle_system daily chests expand into their contents under the castle section', () => {
  const entries = [];
  const state = { setReward: (entry) => entries.push(entry) };
  collectReward(
    {
      responseData: [
        [
          {
            type: 'chest',
            subType: 'castle_daily_chest',
            name: 'Daily Reward Chest',
            amount: 1,
            rewards: [
              {
                type: 'resource',
                subType: 'strategy_points',
                name: '25 Forge Points',
                amount: 25,
              },
              {
                type: 'resource',
                subType: 'supplies',
                name: '25000 Supplies',
                amount: 25000,
              },
            ],
          },
        ],
        'castle_system',
      ],
    },
    { state, options: { showRewards: true } },
  );
  assert.deepEqual(
    entries.map(({ source, payload }) => [
      source,
      payload.subType,
      payload.amount,
    ]),
    [
      ['castleSystem', 'strategy_points', 25],
      ['castleSystem', 'supplies', 25000],
    ],
  );

  const suppressed = [];
  collectReward(
    {
      responseData: [
        [{ rewards: [{ type: 'resource', subType: 'coins', amount: 5 }] }],
        'castle_system',
      ],
    },
    {
      state: { setReward: (e) => suppressed.push(e) },
      options: { showRewards: false },
    },
  );
  assert.deepEqual(suppressed, []);
});

test('reason vocabulary folds: hidden_reward/living_city/shards/reward_calendar/task_reward', () => {
  const entries = [];
  const state = { setReward: (entry) => entries.push(entry) };
  const cases = [
    ['hidden_reward', 'incident'],
    ['living_city', 'incident'],
    ['shards', 'shards'],
    ['reward_calendar', 'calendar'],
    ['task_reward', 'event'],
  ];
  for (const [reason] of cases) {
    collectReward(
      {
        responseData: [
          [{ type: 'resource', subType: `t_${reason}`, amount: 1 }],
          reason,
        ],
      },
      { state, options: { showRewards: true } },
    );
  }
  assert.deepEqual(
    entries.map((e) => [e.source, e.payload.subType]),
    cases.map(([reason, source]) => [source, `t_${reason}`]),
  );

  const loud = {
    setReward: () => {
      throw new Error('showRewards=false must suppress incident loot');
    },
  };
  collectReward(
    {
      responseData: [
        [{ type: 'good', subType: 'g', amount: 1 }],
        'hidden_reward',
      ],
    },
    { state: loud, options: { showRewards: false } },
  );
});

test("'default' claim reason remaps by origin and view", () => {
  const entries = [];
  const state = { setReward: (entry) => entries.push(entry) };
  const msg = {
    responseData: [
      [{ type: 'resource', subType: 'supplies', amount: 9 }],
      'default',
    ],
  };

  collectReward(msg, { state, options: { showRewards: true } });
  assert.equal(entries.at(-1).source, 'incident');

  collectReward(msg, {
    state,
    options: {},
    context: {
      requestPayload: [{ requestMethod: 'advanceQuest', requestData: [7777] }],
    },
  });
  assert.equal(entries.at(-1).source, 'quest');

  const beforeReclaim = entries.length;
  collectReward(msg, {
    state,
    options: {},
    context: {
      requestPayload: [{ requestMethod: 'advanceQuest', requestData: [7777] }],
    },
  });
  assert.equal(entries.length, beforeReclaim);

  collectReward(msg, {
    state,
    options: {},
    context: { requestPayload: [{ requestMethod: 'useItem' }] },
  });
  assert.equal(entries.at(-1).source, 'inventory');

  collectReward(msg, {
    state,
    options: {},
    getCurrentView: () => 'SETTLEMENT',
  });
  assert.equal(entries.at(-1).source, 'shards');

  collectReward(
    { ...msg, requestId: 42 },
    {
      state,
      options: {},
      context: {
        requestPayload: [
          { requestMethod: 'advanceQuest' },
          { requestId: 42, requestMethod: 'collectAll' },
        ],
      },
    },
  );
  assert.equal(entries.at(-1).source, 'incident');
});

test('named claim reasons keep their own section regardless of the active view', () => {
  const entries = [];
  const state = { setReward: (entry) => entries.push(entry) };
  const options = {
    showRewards: true,
    showGErewards: true,
    showGBGrewards: true,
  };
  const reward = (subType) => ({ type: 'resource', subType, amount: 1 });

  for (const view of ['OWN_CITY', 'GBG', 'GE', 'SETTLEMENT']) {
    for (const [reason, source] of [
      ['battlegrounds_conquest', 'battleground'],
      ['guildExpedition', 'expedition'],
    ]) {
      collectReward(
        { responseData: [[reward(reason)], reason] },
        { state, options, getCurrentView: () => view },
      );
      assert.equal(entries.at(-1).source, source);

      collectRewardSet(
        {
          responseData: {
            context: reason,
            reward: { rewards: [reward(reason)] },
          },
        },
        { state, options },
      );
      assert.equal(entries.at(-1).source, source);
    }
  }

  collectReward(
    { responseData: [[reward('flying_island_shard')], 'default'] },
    { state, options, getCurrentView: () => 'SETTLEMENT' },
  );
  assert.equal(entries.at(-1).source, 'shards');
  collectReward(
    { responseData: [[reward('supplies')], 'default'] },
    { state, options, getCurrentView: () => 'GBG' },
  );
  assert.equal(entries.at(-1).source, 'incident');
});

test('collectReward pair first element may be a chest container', () => {
  const entries = [];
  const state = { setReward: (entry) => entries.push(entry) };
  const chest = {
    name: 'Daily Reward Chest',
    rewards: [
      { type: 'resource', subType: 'strategy_points', amount: 25 },
      { type: 'resource', subType: 'supplies', amount: 5000 },
    ],
  };

  collectReward(
    { responseData: [chest, 'castle_system'] },
    { state, options: { showRewards: true } },
  );
  collectReward(
    { responseData: [[chest], 'castle_system'] },
    { state, options: { showRewards: true } },
  );
  collectRewardSet(
    {
      responseData: {
        context: 'castle_system',
        reward: { rewards: [chest] },
      },
    },
    { state, options: { showRewards: true } },
  );

  assert.deepEqual(
    entries.map(({ source, payload }) => [
      source,
      payload.subType,
      payload.amount,
    ]),
    [
      ['castleSystem', 'strategy_points', 25],
      ['castleSystem', 'supplies', 5000],
      ['castleSystem', 'strategy_points', 25],
      ['castleSystem', 'supplies', 5000],
      ['castleSystem', 'strategy_points', 25],
      ['castleSystem', 'supplies', 5000],
    ],
  );
});

test('bulk vs per-node QI claims land identical totals', () => {
  const perNode = [];
  const bulk = [];
  const nodeReward = (amount) => ({
    type: 'resource',
    subType: 'guild_raids_money',
    amount,
  });
  collectRewardSet(
    {
      responseData: {
        context: 'guild_raids',
        reward: { rewards: [nodeReward(28000), nodeReward(26000)] },
      },
    },
    {
      state: { setReward: (e) => perNode.push(e) },
      options: { showRewards: true },
    },
  );
  collectRewardSet(
    {
      responseData: {
        context: 'guild_raids',
        reward: { rewards: [nodeReward(54000)] },
      },
    },
    {
      state: { setReward: (e) => bulk.push(e) },
      options: { showRewards: true },
    },
  );
  const sum = (list) => list.reduce((t, e) => t + e.payload.amount, 0);
  assert.equal(sum(bulk), sum(perNode));
  assert.deepEqual(
    [...new Set([...bulk, ...perNode].map((e) => e.source))],
    ['qi'],
  );
});

test('event_pass QI test trusts REQUEST args over payload', () => {
  const entries = [];
  const state = { setReward: (entry) => entries.push(entry) };
  const cleanReward = { type: 'good', subType: 'event_token', amount: 1 };

  collectReward(
    {
      requestId: 77,
      responseData: [[cleanReward], 'event_pass'],
    },
    {
      state,
      options: { showRewards: true },
      context: {
        requestPayload: [
          { requestId: 5, requestMethod: 'advanceQuest' },
          {
            requestId: 77,
            requestMethod: 'claim',
            requestData: ['guild_raids_pass', 3],
          },
        ],
      },
    },
  );
  assert.equal(entries.at(-1).source, 'qi');

  entries.length = 0;
  collectReward(
    {
      requestId: 9,
      responseData: [[cleanReward], 'event_pass'],
    },
    {
      state,
      options: { showRewards: true },
      context: {
        requestPayload: [
          {
            requestId: 1,
            requestMethod: 'claim',
            requestData: ['guild_raids_pass'],
          },
          {
            requestId: 9,
            requestMethod: 'claim',
            requestData: ['history_event_pass'],
          },
        ],
      },
    },
  );
  assert.equal(entries.at(-1).source, 'eventPass');

  entries.length = 0;
  collectReward(
    {
      responseData: [
        [{ type: 'resource', subType: 'guild_raids_chrono_alloy', amount: 5 }],
        'event_pass',
      ],
    },
    { state, options: { showRewards: true } },
  );
  assert.equal(entries.at(-1).source, 'qi');
});

test('aid_all collectRewardSet context routes loot to the aid section', () => {
  const entries = [];
  const state = { setReward: (entry) => entries.push(entry) };
  collectRewardSet(
    {
      responseData: {
        context: 'aid_all',
        reward: {
          rewards: [
            {
              type: 'resource',
              subType: 'coins',
              name: '120 Coins',
              amount: 120,
            },
            { type: 'good', subType: 'supply_box', amount: 1 },
          ],
        },
      },
    },
    { state, options: { showRewards: true } },
  );
  assert.deepEqual(
    entries.map(({ source, payload }) => [
      source,
      payload.subType,
      payload.amount,
    ]),
    [
      ['aid', 'coins', 120],
      ['aid', 'supply_box', 1],
    ],
  );

  const suppressed = [];
  collectRewardSet(
    {
      responseData: {
        context: 'aid_all',
        reward: {
          rewards: [{ type: 'resource', subType: 'coins', amount: 5 }],
        },
      },
    },
    {
      state: { setReward: (e) => suppressed.push(e) },
      options: { showRewards: false },
    },
  );
  assert.deepEqual(suppressed, []);
});
