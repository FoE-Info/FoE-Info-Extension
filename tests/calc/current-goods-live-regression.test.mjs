import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateDailyProductionAid } from '../../src/js/calc/prod/DailyProductionAidCalculator.js';
import { extractEntityProductionData } from '../../src/js/calc/prod/entityProductionParser.js';
import { getBuildingEra } from '../../src/js/calc/utils/eraUtils.js';

test('current live - generic productionOption at face value, no dropChance, abstract random 0', async (t) => {
  await t.test(
    'generic live concrete resources count full, previous_age suffix era bucket',
    () => {
      const playerEra = 'SpaceAgeTitan';
      const entity = {
        cityentity_id: 'W_MultiAge_GenericLive',
        state: {
          is_motivated: true,
          productionOption: {
            products: [
              {
                type: 'resources',
                playerResources: {
                  resources: {
                    all_goods_of_age: 20,
                    all_goods_of_previous_age: 10,
                  },
                },
              },
              {
                type: 'random',
                products: [
                  {
                    product: {
                      type: 'resources',
                      playerResources: { resources: { all_goods_of_age: 100 } },
                    },
                    dropChance: 0.5,
                  },
                ],
              },
            ],
          },
        },
      };
      const meta = {
        __class__: 'GenericCityEntity',
        components: { AllAge: { socialInteraction: {} } },
      };
      const cur = extractEntityProductionData(entity, meta, playerEra, {
        forceAided: false,
      });
      // Guaranteed pickers at full: 20 + 10 = 30, random abstract contributes 0 (not 50)
      assert.equal(cur.goods.toString(), '30');
      assert.equal(cur.source, 'live-productionOption');
      // Era bucket: all_goods_of_age -> bEra (player-era resolved MultiAge -> SpaceAgeTitan)
      // all_goods_of_previous_age -> prevEra (SpaceAgeJupiterMoon)
      const bEra = getBuildingEra(entity, playerEra);
      assert.equal(bEra, 'SpaceAgeTitan');
      assert.equal(cur.goodsByEra.SpaceAgeTitan?.toString(), '20');
      assert.equal(cur.goodsByEra.SpaceAgeJupiterMoon?.toString(), '10');
      assert.equal(cur.goodsByEra.SpaceAgeTitan?.isInteger(), true);
    },
  );

  await t.test('generic live unaided gated to 0 when motivatable', () => {
    const playerEra = 'FutureEra';
    const entity = {
      cityentity_id: 'W_MultiAge_GatedLive',
      state: {
        is_motivated: false,
        productionOption: {
          products: [
            {
              type: 'resources',
              playerResources: { resources: { all_goods_of_age: 40 } },
            },
          ],
        },
      },
    };
    const meta = {
      __class__: 'GenericCityEntity',
      components: { AllAge: { socialInteraction: {} } },
    };
    const cur = extractEntityProductionData(entity, meta, playerEra, {
      forceAided: false,
    });
    // Motivatable but not aided -> current goods 0 (definition fallback would also be 0, but live should gate)
    assert.equal(cur.goods.toString(), '0');
  });
});

test('current live - special current_product concrete resources, per-good era via resource defs', async (t) => {
  await t.test(
    'special live concrete resources with resource-def era and next_age suffix',
    () => {
      const playerEra = 'SpaceAgeTitan';
      const entity = {
        cityentity_id: 'W_SpaceAgeTitan_SpecialLive',
        state: {
          is_motivated: true,
          current_product: {
            product: {
              resources: { superconductors: 25, all_goods_of_next_age: 12 },
            },
          },
        },
      };
      const meta = { __class__: 'SpecialBuilding' }; // non-Generic triggers special branch
      const ResourceDefs = [
        { id: 'superconductors', era: 'FutureEra' },
        { id: 'all_goods_of_next_age', era: undefined },
      ];
      const cur = extractEntityProductionData(entity, meta, playerEra, {
        forceAided: false,
        ResourceDefs,
      });
      assert.equal(cur.goods.toString(), '37');
      // superconductors via resource def -> FutureEra, not building era
      assert.equal(cur.goodsByEra.FutureEra?.toString(), '25');
      // all_goods_of_next_age suffix -> nextEra (SpaceAgeSpaceHub)
      assert.equal(cur.goodsByEra.SpaceAgeSpaceHub?.toString(), '12');
      // Should not have leaked to building era
      assert.equal(cur.goodsByEra.SpaceAgeTitan, undefined);
      assert.equal(cur.source, 'live-current_product');
    },
  );

  await t.test(
    'special live rolled chance already concrete, no dropChance re-application',
    () => {
      // Hammer special live for random: after roll, product.resources already concrete (e.g., crystal: 15)
      // Our live path must not multiply by dropChance again.
      const entity = {
        cityentity_id: 'W_FutureEra_SpecialRandomRolled',
        state: {
          is_motivated: true,
          current_product: { product: { resources: { crystal: 15 } } },
        },
      };
      const meta = { __class__: 'SpecialBuilding' };
      const ResourceDefs = [{ id: 'crystal', era: 'FutureEra' }];
      const cur = extractEntityProductionData(entity, meta, 'FutureEra', {
        forceAided: false,
        ResourceDefs,
      });
      assert.equal(cur.goods.toString(), '15');
      assert.equal(cur.goodsByEra.FutureEra?.toString(), '15');
    },
  );
});

test('current live - GB rolls and boost-set split per Hammer', async (t) => {
  await t.test('GB regular goods boostable, guild goods not boostable', () => {
    const playerEra = 'SpaceAgeTitan';
    const gbEntity = {
      cityentity_id: 'X_FutureEra_GBTest',
      type: 'greatbuilding',
      state: {
        current_product: {
          product: { resources: { all_goods_of_age: 100 } },
          goods: [
            { good_id: 'a', value: 50 },
            { good_id: 'b', value: 50 },
          ],
          name: 'clan_goods',
        },
      },
    };
    const entities = [
      gbEntity,
      {
        cityentity_id: 'W_MultiAge_EventForGoodsBoost',
        state: {
          is_motivated: true,
          productionOption: {
            products: [
              {
                type: 'resources',
                playerResources: { resources: { all_goods_of_age: 100 } },
              },
            ],
          },
        },
      },
    ];
    const CityEntityDefs = {
      W_MultiAge_EventForGoodsBoost: {
        __class__: 'GenericCityEntity',
        components: { AllAge: { socialInteraction: {} } },
      },
      X_FutureEra_GBTest: { type: 'greatbuilding' },
    };
    // Provide definitions for max path event building (needs components)
    CityEntityDefs.W_MultiAge_EventForGoodsBoost.components = {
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
      AllAge: { socialInteraction: {} },
    };
    const result = calculateDailyProductionAid({
      entities,
      CityEntityDefs,
      playerEra,
      boosts: { goods: 10, guildGoods: 10 },
    });
    // GB regular goods 100 + event 100 = 200 base goods. Goods boost 10% with NO GB exclusion => boost on 200 => 20 => total 220
    // For max path, both are boostable goods. For current live, same (event live 100 + GB 100)
    // So total goods should be 220. If GB were incorrectly excluded, it would be 210 (100 + 110).
    // We assert goods boost includes GB.
    // Check baseBoostableGoods includes both
    assert.equal(result.max.baseBoostableGoods.toString(), '200');
    assert.equal(result.max.baseUnboostableGoods.toString(), '0');
    assert.equal(result.max.goods.toString(), '220');

    // Clan: GB 100 + event? event has no clan, so 100 base. Guild boost 10% should NOT apply to GB => clan remains 100
    // But event has no clan, so baseBoostableClanGoods should be 0, baseUnboostable 100
    assert.equal(result.max.baseBoostableClanGoods.toString(), '0');
    assert.equal(result.max.baseUnboostableClanGoods.toString(), '100');
    assert.equal(result.max.clanGoods.toString(), '100');

    // Also check per-building boostSet via extract directly
    const gbMax = extractEntityProductionData(
      gbEntity,
      CityEntityDefs.X_FutureEra_GBTest,
      playerEra,
      { forceAided: true },
    );
    assert.equal(gbMax.boostSet.goodsBoostable, true);
    assert.equal(gbMax.boostSet.clanBoostable, false);
    const eventMax = extractEntityProductionData(
      entities[1],
      CityEntityDefs.W_MultiAge_EventForGoodsBoost,
      playerEra,
      { forceAided: true },
    );
    assert.equal(eventMax.boostSet.goodsBoostable, true);
    assert.equal(eventMax.boostSet.clanBoostable, true);
  });
});

test('definition max - guild treasury ability NoAge probe widened', async (t) => {
  await t.test(
    'NoAge ability additionalResources now counted for max (target 34305 scenario)',
    () => {
      const playerEra = 'SpaceAgeTitan';
      const meta = {
        __class__: 'GenericCityEntity',
        abilities: [
          {
            __class__: 'AddResourcesToGuildTreasuryAbility',
            additionalResources: {
              AllAge: { resources: { all_goods_of_age: 10 } },
              NoAge: { resources: { all_goods_of_age: 50 } },
              SpaceAgeTitan: { resources: { all_goods_of_age: 30 } },
            },
          },
        ],
      };
      const entity = {
        cityentity_id: 'W_NoAge_TreasuryProbe',
        state: { is_motivated: true },
      };
      const prodMax = extractEntityProductionData(entity, meta, playerEra, {
        forceAided: true,
      });
      // Widened scan includes AllAge + NoAge + bEra (SpaceAgeTitan) = 10+50+30=90
      // Old scan would have been AllAge + bEra = 40
      assert.equal(prodMax.clanGoods.toString(), '90');
      assert.equal(prodMax.source, 'definition-max');
      // Ensure live current for same entity with no live payload falls back to definition but still includes NoAge for max vs current?
      // Current fallback also uses same scan, so also 90 when aided
      const prodCur = extractEntityProductionData(entity, meta, playerEra, {
        forceAided: false,
      });
      assert.equal(prodCur.clanGoods.toString(), '90');
    },
  );

  await t.test('NoAge probe does not double count AllAge when same', () => {
    const meta = {
      abilities: [
        {
          __class__: 'AddResourcesToGuildTreasuryAbility',
          additionalResources: {
            AllAge: { resources: { a: 5 } },
          },
        },
      ],
    };
    const entity = { cityentity_id: 'W_NoAge_Simple', state: {} };
    const prod = extractEntityProductionData(entity, meta, 'FutureEra', {
      forceAided: true,
    });
    assert.equal(prod.clanGoods.toString(), '5');
  });
});

test('era bucket - building era via player-era MultiAge/NoAge resolution', async (t) => {
  await t.test(
    'MultiAge building era resolves to player era for goods bucket',
    () => {
      const playerEra = 'SpaceAgeTitan';
      const entity = {
        cityentity_id: 'W_MultiAge_EraBucket',
        level: 3, // EarlyMiddleAge via level — HAR ground truth
        state: {
          is_motivated: true,
          productionOption: {
            products: [
              {
                type: 'resources',
                playerResources: { resources: { all_goods_of_age: 77 } },
              },
            ],
          },
        },
      };
      const meta = {
        __class__: 'GenericCityEntity',
        components: { AllAge: { socialInteraction: {} } },
      };
      const cur = extractEntityProductionData(entity, meta, playerEra, {
        forceAided: false,
      });
      assert.equal(getBuildingEra(entity, playerEra), 'EarlyMiddleAge');
      assert.equal(cur.goodsByEra.EarlyMiddleAge?.toString(), '77');
      assert.equal(cur.goodsByEra.SpaceAgeTitan, undefined);
    },
  );
});
