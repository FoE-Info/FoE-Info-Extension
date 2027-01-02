import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const {
  HiddenRewardService,
  handleCollectReward,
} = require('../../src/js/msg/HiddenRewardService.js');

const capture = () => {
  const entries = [];
  return { entries, state: { setReward: (entry) => entries.push(entry) } };
};

test('collectReward routes incident loot to the incident section', () => {
  const { entries, state } = capture();
  const res = handleCollectReward(
    {
      responseData: {
        rewards: [
          { type: 'resource', subType: 'coins', name: '60 Coins', amount: 60 },
          { type: 'resource', subType: 'supplies', amount: 1500 },
        ],
      },
    },
    { state, options: { showRewards: true } },
  );
  assert.equal(res.success, true);
  assert.equal(res.routed, 2);
  assert.deepEqual(
    entries.map((e) => [e.source, e.payload.subType]),
    [
      ['incident', 'coins'],
      ['incident', 'supplies'],
    ],
  );
});

test('collectReward honors the shards context and the showRewards gate', () => {
  const { entries, state } = capture();
  handleCollectReward(
    {
      responseData: {
        context: 'shards',
        reward: {
          rewards: [{ type: 'good', subType: 'shard_fragment', amount: 2 }],
        },
      },
    },
    { state, options: { showRewards: true } },
  );
  assert.equal(entries.at(-1).source, 'shards');

  const suppressed = [];
  const res = handleCollectReward(
    {
      responseData: {
        rewards: [{ type: 'resource', subType: 'coins', amount: 5 }],
      },
    },
    {
      state: { setReward: (e) => suppressed.push(e) },
      options: { showRewards: false },
    },
  );
  assert.equal(res.routed, 0);
  assert.equal(res.suppressed, true);
  assert.deepEqual(suppressed, []);
});

test('bare HiddenReward state records are echoes, not loot (type field trap)', () => {
  const { entries, state } = capture();
  const res = handleCollectReward(
    {
      responseData: {
        hiddenRewardId: 101,
        type: 'incident_beehive',
        startTime: 1789200000,
        expireTime: 1789203600,
        rarity: 'common',
      },
    },
    { state, options: { showRewards: true } },
  );
  assert.equal(res.success, true);
  assert.equal(res.routed, 0);
  assert.deepEqual(entries, [], 'incident record echo must not fabricate loot');
});

test('collectReward is registered alongside getOverview', () => {
  const routes = [];
  const service = new HiddenRewardService();
  service.register({ register: (...args) => routes.push(args) });
  assert.deepEqual(
    routes.map(([cls, method]) => `${cls}.${method}`),
    ['HiddenRewardService.getOverview', 'HiddenRewardService.collectReward'],
  );
});
