import assert from 'node:assert/strict';
import test from 'node:test';
import BigNumber from 'bignumber.js';
import { parseEntityMetadataProduction } from '../../src/js/calc/prod/entityMetadataProductionParser.js';
import { extractEntityProductionData } from '../../src/js/calc/prod/entityProductionParser.js';
import { getBuildingEra } from '../../src/js/calc/utils/eraUtils.js';

function createBlankResult() {
  return {
    fp: new BigNumber(0),
    goods: new BigNumber(0),
    clanGoods: new BigNumber(0),
    units: new BigNumber(0),
    coins: new BigNumber(0),
    supplies: new BigNumber(0),
    isBoostable: true,
    goodsMap: {},
    goodsByEra: {},
  };
}

// (a) NoAge building resolves to target-era production section, not a phantom era
test('era resolution - NoAge building resolves to target-era production section', () => {
  const playerEra = 'SpaceAgeTitan';
  const targetEra = 'SpaceAgeTitan';
  const bEra = getBuildingEra(
    { cityentity_id: 'W_NoAge_EggHuntPavilion' },
    playerEra,
  );
  // After fix, NoAge must resolve to player era, not remain NoAge
  assert.equal(bEra, playerEra, 'NoAge entity should resolve to player era');

  // Meta with both NoAge and player-era components: player-era must win
  const metaBoth = {
    components: {
      NoAge: {
        production: {
          options: [
            {
              products: [
                {
                  type: 'resources',
                  playerResources: { resources: { all_goods_of_age: 10 } },
                },
              ],
            },
          ],
        },
      },
      SpaceAgeTitan: {
        production: {
          options: [
            {
              products: [
                {
                  type: 'resources',
                  playerResources: { resources: { all_goods_of_age: 54 } },
                },
              ],
            },
          ],
        },
      },
    },
  };

  const resultBoth = createBlankResult();
  parseEntityMetadataProduction({
    entity: { cityentity_id: 'W_NoAge_EggHuntPavilion' },
    meta: metaBoth,
    result: resultBoth,
    bEra,
    targetEra,
    prevEra: 'SpaceAgeJupiterMoon',
    nextEra: 'SpaceAgeSpaceHub',
    effectiveAided: true,
    isMotivatable: false,
    rMap: null,
  });
  // Must have picked SpaceAgeTitan component (54), not NoAge (10)
  assert.equal(resultBoth.goods.toString(), '54');
  assert.equal(resultBoth.goodsByEra.SpaceAgeTitan?.toString(), '54');
  assert.equal(resultBoth.goodsByEra.NoAge, undefined);

  // Meta with only NoAge component: goods must still be attributed to player era
  const metaOnlyNoAge = {
    components: {
      NoAge: {
        production: {
          options: [
            {
              products: [
                {
                  type: 'resources',
                  playerResources: { resources: { all_goods_of_age: 25 } },
                },
              ],
            },
          ],
        },
      },
    },
  };
  const resultNoAgeOnly = createBlankResult();
  const bEra2 = getBuildingEra(
    { cityentity_id: 'W_NoAge_SpringSet' },
    'SpaceAgeTitan',
  );
  parseEntityMetadataProduction({
    entity: { cityentity_id: 'W_NoAge_SpringSet' },
    meta: metaOnlyNoAge,
    result: resultNoAgeOnly,
    bEra: bEra2,
    targetEra: 'SpaceAgeTitan',
    prevEra: 'SpaceAgeJupiterMoon',
    nextEra: 'SpaceAgeSpaceHub',
    effectiveAided: true,
    isMotivatable: false,
    rMap: null,
  });
  assert.equal(resultNoAgeOnly.goods.toString(), '25');
  // Attribution must be to player era, not to a phantom NoAge bucket
  assert.equal(resultNoAgeOnly.goodsByEra.SpaceAgeTitan?.toString(), '25');
  assert.equal(resultNoAgeOnly.goodsByEra.NoAge, undefined);
  // Must not create a phantom SAJM bucket
  assert.equal(resultNoAgeOnly.goodsByEra.SpaceAgeJupiterMoon, undefined);
});

// (b) MultiAge building at arbitrary level resolves via level, not player era
test('era resolution - MultiAge building at arbitrary level resolves to player era', () => {
  const playerEra = 'SpaceAgeTitan'; // index 21
  // level 3 maps to EarlyMiddleAge (ERAS[3] = EarlyMiddleAge) — HAR ground truth; level 21 W/MultiAge level->Titan is the only player-era coincidence
  const arbitraryLevel = 3;
  const entity = {
    cityentity_id: 'W_MultiAge_PremiumResidence',
    level: arbitraryLevel,
  };
  const bEra = getBuildingEra(entity, playerEra);
  assert.equal(
    bEra,
    'EarlyMiddleAge',
    `MultiAge level ${arbitraryLevel} must resolve to ERAS[${arbitraryLevel}] EarlyMiddleAge per HAR ground truth, not player era ${playerEra}`,
  );

  // Level 21 maps to SpaceAgeTitan — the only case where level-mapped era coincides with player era here
  const entity2 = { cityentity_id: 'W_MultiAge_EventDepot', level: 21 };
  const bEra2 = getBuildingEra(entity2, playerEra);
  assert.equal(bEra2, playerEra);

  // End-to-end: goods attributed to level-mapped era (EarlyMiddleAge), not player era
  const meta = {
    components: {
      SpaceAgeTitan: {
        production: {
          options: [
            {
              products: [
                {
                  type: 'resources',
                  playerResources: { resources: { all_goods_of_age: 100 } },
                },
              ],
            },
          ],
        },
      },
      EarlyMiddleAge: {
        production: {
          options: [
            {
              products: [
                {
                  type: 'resources',
                  playerResources: { resources: { all_goods_of_age: 1 } },
                },
              ],
            },
          ],
        },
      },
    },
  };

  const result = extractEntityProductionData(entity, meta, playerEra, {
    forceAided: true,
  });
  // Must use EarlyMiddleAge production (1) for level 3, not SpaceAgeTitan (100)
  assert.equal(result.goods.toString(), '1');
  assert.equal(result.goodsByEra.EarlyMiddleAge?.toString(), '1');
  assert.equal(result.goodsByEra.SpaceAgeTitan, undefined);
  // Ensure no phantom SAJM bucket from level mapping
  assert.equal(result.goodsByEra.SpaceAgeJupiterMoon, undefined);
});

test('era resolution - MultiAge with null level still resolves to player era', () => {
  const bEra = getBuildingEra(
    { cityentity_id: 'W_MultiAge_Tower' },
    'FutureEra',
  );
  assert.equal(bEra, 'FutureEra');
});
