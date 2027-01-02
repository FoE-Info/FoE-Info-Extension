import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateDailyProductionAid } from '../../src/js/calc/prod/DailyProductionAidCalculator.js';
import { extractEntityProductionData } from '../../src/js/calc/prod/entityProductionParser.js';
import { setDebugEnabled } from '../../src/js/utils/logger.js';

function makeRoadRequiringMeta() {
  return {
    __class__: 'GenericCityEntity',
    name: 'Valiant Knights Pavilion',
    components: {
      AllAge: {
        streetConnectionRequirement: {
          requiredLevel: 1,
          __class__: 'StreetConnectionRequirementComponent',
        },
        socialInteraction: {},
      },
      SpaceAgeTitan: {
        production: {
          options: [
            {
              products: [
                {
                  type: 'resources',
                  playerResources: { resources: { all_goods_of_age: 30 } },
                },
                { type: 'unit', amount: 5 },
              ],
            },
          ],
        },
      },
    },
  };
}

function makeRoadlessMeta() {
  // Like CupBonus1 – no streetConnectionRequirement anywhere
  return {
    __class__: 'GenericCityEntity',
    name: 'Roadless Deco',
    components: {
      AllAge: {
        socialInteraction: {},
        // No streetConnectionRequirement
      },
      SpaceAgeTitan: {
        production: {
          options: [
            {
              products: [
                {
                  type: 'resources',
                  playerResources: { resources: { all_goods_of_age: 12 } },
                },
              ],
            },
          ],
        },
      },
    },
  };
}

test('disconnected road-requiring entity contributes zero and excluded from unaided', async () => {
  const meta = makeRoadRequiringMeta();
  const playerEra = 'SpaceAgeTitan';

  const disconnected = {
    id: 1,
    cityentity_id: 'W_MultiAge_FELL22B2', // Valiant Knights
    connected: 0,
    state: {
      __class__: 'UnconnectedState',
      paused_state: { __class__: 'ProducingState' },
    },
  };
  const connected = {
    id: 2,
    cityentity_id: 'W_MultiAge_FELL22B2',
    connected: 1,
    state: {
      is_motivated: true,
      current_product: { product: { resources: { all_goods_of_age: 30 } } },
      __class__: 'ProducingState',
    },
  };

  // Direct extract should be zero for disconnected road-requiring
  const discMax = extractEntityProductionData(disconnected, meta, playerEra, {
    forceAided: true,
  });
  const discCur = extractEntityProductionData(disconnected, meta, playerEra, {
    forceAided: false,
  });
  assert.equal(discMax.goods.toString(), '0');
  assert.equal(discCur.goods.toString(), '0');
  assert.equal(discMax.fp.toString(), '0');
  assert.equal(discMax.clanGoods.toString(), '0');
  assert.equal(discCur.units.toString(), '0');

  // Connected should count
  const connMax = extractEntityProductionData(connected, meta, playerEra, {
    forceAided: true,
  });
  assert.equal(connMax.goods.toString(), '30');

  // Via pipeline, disconnected max and current are zero and unaided empty
  const result = calculateDailyProductionAid({
    entities: [disconnected],
    CityEntityDefs: { W_MultiAge_FELL22B2: meta },
    playerEra,
    boosts: {},
  });
  assert.equal(result.max.goods.toString(), '0');
  assert.equal(result.current.goods.toString(), '0');
  assert.equal(result.max.baseGoods.toString(), '0');
  assert.equal(result.current.baseGoods.toString(), '0');
  assert.equal(
    result.unaided.goods.length,
    0,
    'disconnected should not appear in unaided',
  );
  assert.equal(result.unaided.fp.length, 0);

  // Mixed: one disconnected, one connected – only connected counts
  const mixed = calculateDailyProductionAid({
    entities: [disconnected, connected],
    CityEntityDefs: { W_MultiAge_FELL22B2: meta },
    playerEra,
    boosts: {},
  });
  assert.equal(mixed.max.goods.toString(), '30');
  assert.equal(mixed.current.goods.toString(), '30');
});

test('roadless disconnected still counts (no street requirement)', async () => {
  const metaRoadless = makeRoadlessMeta();
  const playerEra = 'SpaceAgeTitan';
  const roadlessDisconnected = {
    id: 10,
    cityentity_id: 'W_AllAge_CupBonus1',
    connected: 0,
    state: {
      __class__: 'UnconnectedState',
      paused_state: { __class__: 'IdleState' },
    },
  };
  // Should still produce because roadless
  const max = extractEntityProductionData(
    roadlessDisconnected,
    metaRoadless,
    playerEra,
    { forceAided: true },
  );
  assert.equal(
    max.goods.toString(),
    '12',
    'roadless disconnected should still produce',
  );

  const result = calculateDailyProductionAid({
    entities: [roadlessDisconnected],
    CityEntityDefs: { W_AllAge_CupBonus1: metaRoadless },
    playerEra,
    boosts: {},
  });
  assert.equal(result.max.goods.toString(), '12');
  assert.equal(result.current.goods.toString(), '12');
});

test('connected entities unaffected', async () => {
  const meta = makeRoadRequiringMeta();
  const playerEra = 'SpaceAgeTitan';
  const connectedViaState = {
    id: 20,
    cityentity_id: 'W_MultiAge_FELL22B2',
    state: {
      is_motivated: true,
      connected: true,
      __class__: 'ProducingState',
      current_product: { product: { resources: { all_goods_of_age: 30 } } },
    },
    connected: 1,
  };
  const result = calculateDailyProductionAid({
    entities: [connectedViaState],
    CityEntityDefs: { W_MultiAge_FELL22B2: meta },
    playerEra,
    boosts: {},
  });
  assert.equal(result.max.goods.toString(), '30');
});

test('Great Buildings are not skipped even if flagged disconnected - decision report', async () => {
  // No fixture shows GB with UnconnectedState or connected:0 with same meaning, so keep current behavior
  const gbMeta = { type: 'greatbuilding', name: 'Arc' };
  const gbEntity = {
    cityentity_id: 'X_FutureEra_Landmark1',
    type: 'greatbuilding',
    connected: 0,
    state: {
      current_product: {
        product: { resources: { all_goods_of_age: 100 } },
        goods: [{ good_id: 'a', value: 50 }],
      },
      __class__: 'ProducingState',
    },
  };
  const prod = extractEntityProductionData(gbEntity, gbMeta, 'FutureEra', {
    forceAided: true,
  });
  // GB should still produce despite disconnected flag – decision: keep current behavior
  assert.equal(prod.goods.toString(), '100');
});

test('per-building diff log emits primitives only (CDP safe)', async (t) => {
  setDebugEnabled(true);
  t.after(() => setDebugEnabled(false));

  const captured = [];
  const originalDebug = console.debug;
  console.debug = (...args) => captured.push(args);
  t.after(() => {
    console.debug = originalDebug;
  });

  const meta = makeRoadRequiringMeta();
  const playerEra = 'SpaceAgeTitan';
  const entity = {
    id: 99,
    cityentity_id: 'W_MultiAge_FELL22B2',
    connected: 1,
    state: {
      is_motivated: true,
      current_product: { product: { resources: { superconductors: 10 } } },
      productionOption: {
        products: [
          {
            type: 'resources',
            playerResources: { resources: { all_goods_of_age: 20 } },
          },
        ],
      },
      __class__: 'ProducingState',
    },
  };
  const ResourceDefs = [{ id: 'superconductors', era: 'FutureEra' }];

  // Need to trigger per-building diff via pipeline (uses current goodsByEra string)
  calculateDailyProductionAid({
    entities: [entity],
    CityEntityDefs: { W_MultiAge_FELL22B2: meta },
    playerEra,
    boosts: {},
    ResourceDefs,
  });

  // Find per-building diff log line
  const diffLogs = captured.filter((args) =>
    args.some((a) => typeof a === 'string' && a.includes('per-building diff')),
  );
  assert.ok(
    diffLogs.length >= 1,
    'should have at least one per-building diff log',
  );
  for (const logArgs of diffLogs) {
    for (const arg of logArgs) {
      const type = typeof arg;
      assert.ok(
        type === 'string' || type === 'number',
        `log arg must be primitive, got ${type}: ${String(arg).slice(0, 100)}`,
      );
      // Ensure no object stringified as "[object Object]" or actual object
      assert.notEqual(arg, '[object Object]');
      if (type === 'object') {
        assert.fail(`log arg is object: ${JSON.stringify(arg).slice(0, 200)}`);
      }
    }
    // Check content contains expected primitives
    const joined = logArgs.join(' ');
    assert.match(joined, /W_MultiAge_FELL22B2/);
    // Should contain goods per era string like SAT: or FE:
    assert.match(joined, /per-building diff/);
  }

  // Also test disconnected log is primitives
  captured.length = 0;
  const discEntity = {
    id: 100,
    cityentity_id: 'W_MultiAge_FELL22B2',
    connected: 0,
    state: { __class__: 'UnconnectedState' },
  };
  calculateDailyProductionAid({
    entities: [discEntity],
    CityEntityDefs: { W_MultiAge_FELL22B2: meta },
    playerEra,
    boosts: {},
  });
  const discLogs = captured.filter((args) =>
    args.some((a) => typeof a === 'string' && a.includes('per-building diff')),
  );
  assert.ok(discLogs.length >= 1);
  for (const logArgs of discLogs) {
    for (const arg of logArgs) {
      assert.ok(typeof arg === 'string' || typeof arg === 'number');
    }
    assert.match(logArgs.join(' '), /disconnected/);
  }
});
