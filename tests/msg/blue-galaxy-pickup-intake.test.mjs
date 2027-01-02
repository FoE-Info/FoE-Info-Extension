import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const { rewardState } = require('../../src/js/state/RewardState.js');
const { showOptions } = require('../../src/js/state/showOptions.mjs');
const {
  pickupProduction,
} = require('../../src/js/msg/CityProductionService.js');

function blueGalaxyEntity(overrides = {}) {
  return {
    id: 34862,
    cityentity_id: 'X_OceanicFuture_Landmark3',
    type: 'greatbuilding',
    level: 95,
    state: {
      __class__: 'ProducingState',
      next_state_transition_at: 1789292100,
      current_product: {
        name: 'medals',
        asset_name: 'medals',
        product: { resources: { medals: 2529 } },
        __class__: 'CityEntityProductionProduct',
      },
    },
    bonus: {
      value: 71,
      type: 'double_collection',
      amount: 15,
      __class__: 'GreatBuildingCityMapBonus',
    },
    bonuses: [],
    ...overrides,
  };
}

function capturePickup(msg) {
  const seen = [];
  const off = rewardState.subscribe((snap) => {
    const entry = snap.getReward();
    if (entry) seen.push(entry);
  });
  try {
    pickupProduction(msg);
  } finally {
    off();
    rewardState.clear();
  }
  return seen;
}

test('Blue Galaxy doubled FP from pickupProduction renders under the galaxy source', async (t) => {
  const previousShowRewards = showOptions.showRewards;
  showOptions.showRewards = true;
  t.after(() => {
    showOptions.showRewards = previousShowRewards;
  });

  await t.test('medal base row plus galaxy FP bonus', () => {
    const seen = capturePickup({
      responseData: { updatedEntities: [blueGalaxyEntity()] },
    });
    const medals = seen.filter((e) => e.payload.subType === 'medals');
    const galaxy = seen.filter((e) => e.source === 'cityProductionGalaxy');
    assert.equal(medals.length, 1);
    assert.equal(medals[0].source, 'cityProductionCity');
    assert.equal(medals[0].payload.amount, 2529);
    assert.equal(galaxy.length, 1, 'the doubled FP entry is no longer dropped');
    assert.deepEqual(galaxy[0].payload, {
      type: 'resource',
      subType: 'strategy_points',
      amount: 71,
    });
  });

  await t.test(
    'explicit reward envelopes on the bonus carrier win over the descriptor value',
    () => {
      const seen = capturePickup({
        responseData: {
          updatedEntities: [
            blueGalaxyEntity({
              bonus: {
                type: 'double_collection',
                amount: 14,
                rewards: [
                  {
                    type: 'resource',
                    subType: 'strategy_points',
                    amount: 142,
                    name: '142 Forge Points',
                  },
                ],
              },
            }),
          ],
        },
      });
      const galaxy = seen.filter((e) => e.source === 'cityProductionGalaxy');
      assert.equal(galaxy.length, 1);
      assert.equal(galaxy[0].payload.amount, 142);
    },
  );

  await t.test(
    'double-flagged GenericReward products route as galaxy copies',
    () => {
      const seen = capturePickup({
        responseData: {
          updatedEntities: [
            {
              id: 808,
              cityentity_id: 'W_MultiAge_ANNI25C2',
              type: 'generic_building',
              state: {
                __class__: 'ProducingState',
                productionOption: {
                  products: [
                    {
                      type: 'resources',
                      flags: [],
                      playerResources: {
                        resources: { strategy_points: 35 },
                      },
                    },
                    {
                      type: 'genericReward',
                      flags: ['double_collection'],
                      reward: {
                        type: 'resource',
                        subType: 'strategy_points',
                        amount: 35,
                      },
                    },
                  ],
                },
              },
            },
          ],
        },
      });
      assert.deepEqual(
        seen.map((e) => [e.source, e.payload.subType, e.payload.amount]),
        [
          ['cityProductionCity', 'strategy_points', 35],
          ['cityProductionGalaxy', 'strategy_points', 35],
        ],
        'base and bonus copy render as separate rows',
      );
    },
  );

  await t.test(
    'unflagged GenericReward products keep the city production source',
    () => {
      const seen = capturePickup({
        responseData: {
          updatedEntities: [
            {
              id: 809,
              cityentity_id: 'W_MultiAge_CUP22A11',
              state: {
                productionOption: {
                  products: [
                    {
                      type: 'genericReward',
                      flags: [],
                      reward: {
                        type: 'resource',
                        subType: 'strategy_points',
                        amount: 18,
                      },
                    },
                  ],
                },
              },
            },
          ],
        },
      });
      assert.deepEqual(
        seen.map((e) => [e.source, e.payload.amount]),
        [['cityProductionCity', 18]],
      );
    },
  );

  await t.test('non-galaxy bonuses and placeholder rewards stay out', () => {
    const seen = capturePickup({
      responseData: {
        updatedEntities: [
          blueGalaxyEntity({
            bonus: {
              value: 90,
              type: 'contribution_boost',
              amount: 3,
              __class__: 'GreatBuildingCityMapBonus',
            },
          }),
          {
            id: 810,
            state: {
              productionOption: {
                products: [
                  {
                    type: 'genericReward',
                    flags: [],
                    reward: {
                      type: '',
                      name: 'Random Reward',
                      flags: ['random'],
                      amount: 1,
                    },
                  },
                ],
              },
            },
          },
        ],
      },
    });
    assert.deepEqual(
      seen.map((e) => e.source),
      ['cityProductionCity'],
    );
    assert.equal(seen[0].payload.subType, 'medals');
  });

  await t.test(
    'descriptor without a usable value publishes nothing extra',
    () => {
      const seen = capturePickup({
        responseData: {
          updatedEntities: [
            blueGalaxyEntity({
              bonus: { type: 'double_collection', value: 0 },
            }),
          ],
        },
      });
      assert.deepEqual(
        seen.map((e) => e.source),
        ['cityProductionCity'],
      );
    },
  );

  await t.test('galaxy bonuses never render while rewards are hidden', () => {
    showOptions.showRewards = false;
    try {
      const seen = capturePickup({
        responseData: { updatedEntities: [blueGalaxyEntity()] },
      });
      assert.deepEqual(seen, []);
    } finally {
      showOptions.showRewards = true;
    }
  });
});
