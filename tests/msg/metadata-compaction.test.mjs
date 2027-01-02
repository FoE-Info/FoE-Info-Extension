import assert from 'node:assert/strict';
import test from 'node:test';
import blueGalaxyPkg from '../../src/js/calc/BlueGalaxyCalculator.js';
import cityStatsPkg from '../../src/js/calc/CityStatsCalculator.js';
import gbCalcPkg from '../../src/js/calc/GreatBuildingCalculator.js';
import aidCalcPkg from '../../src/js/calc/prod/DailyProductionAidCalculator.js';
import spatialPkg from '../../src/js/calc/utils/spatialUtils.js';
import visitedStatsPkg from '../../src/js/calc/VisitedCityStatsCalculator.js';
import resolverPkg from '../../src/js/msg/MetadataResolver.js';
import metadataPkg from '../../src/js/msg/MetadataService.js';
import compactorPkg from '../../src/js/state/cityEntityCompactor.js';
import entityResolverPkg from '../../src/js/state/entityResolver.js';
import gbRegistryPkg from '../../src/js/state/GreatBuildingRegistry.js';
import storePkg from '../../src/js/state/MetadataStore.js';
import {
  AllyDefs,
  BuildingEntityLookup,
  CastleDefs,
} from '../../src/js/state/state.mjs';

const { processMetadataEntry } = metadataPkg;
const { MetadataStore, metadataStore } = storePkg;
const { compactCityEntityMetadata } = compactorPkg;
const { indexEntityAliases, peekEntity } = entityResolverPkg;
const { CityStatsCalculator } = cityStatsPkg;
const { VisitedCityStatsCalculator } = visitedStatsPkg;
const { calculateDailyProductionAid } = aidCalcPkg;
const { extractEntityFp } = blueGalaxyPkg;
const { resolveGreatBuildingTier } = gbCalcPkg;
const { calculateLevelCost } = gbRegistryPkg;
const { computeSetAdjacencies, computeChainLinkAdjacencies } = spatialPkg;

function resetMetadataState() {
  CastleDefs.length = 0;
  for (const k of Object.keys(AllyDefs)) delete AllyDefs[k];
  for (const k of Object.keys(BuildingEntityLookup))
    delete BuildingEntityLookup[k];
  metadataStore.reset();
}

test('CastleSystemLevelMetadata compacts multi-era rewards down to level boosts only', () => {
  resetMetadataState();
  try {
    const rawLevel = {
      __class__: 'CastleSystemLevelMetadata',
      level: 15,
      requiredPoints: 1000000,
      dailyReward: {
        BronzeAge: [{ id: 'daily_chest', description: 'x'.repeat(2000) }],
        IronAge: [{ id: 'daily_chest', description: 'y'.repeat(2000) }],
      },
      oneTimeRewards: {
        BronzeAge: [{ id: 'one_time', description: 'z'.repeat(2000) }],
      },
      permanentRewards: {
        BronzeAge: [
          {
            __class__: 'TimedReward',
            type: 'boost',
            subType: 'att_def_boost_attacker',
            amount: 45,
            name: 'Attacker Boost',
            description: 'Verbose localized copy',
            iconAssetName: 'icon_att',
          },
          {
            __class__: 'TimedReward',
            type: 'boost',
            subType: 'coin_production',
            amount: 100,
          },
          {
            __class__: 'TimedReward',
            type: 'resource',
            subType: 'money',
            amount: 500,
          },
        ],
        IronAge: [
          {
            __class__: 'TimedReward',
            type: 'boost',
            subType: 'att_def_boost_attacker',
            amount: 45,
          },
        ],
      },
    };

    processMetadataEntry(rawLevel);

    assert.equal(CastleDefs.length, 1);
    const stored = CastleDefs[0];
    assert.equal(stored.level, 15);
    assert.equal('dailyReward' in stored, false);
    assert.equal('oneTimeRewards' in stored, false);
    assert.equal('permanentRewards' in stored, false);
    assert.deepEqual(stored.boosts, [
      { subType: 'att_def_boost_attacker', amount: 45 },
      { subType: 'coin_production', amount: 100 },
    ]);

    // Re-ingesting the same level updates in place rather than duplicating.
    processMetadataEntry({
      ...rawLevel,
      permanentRewards: {
        BronzeAge: [
          { type: 'boost', subType: 'att_def_boost_attacker', amount: 48 },
        ],
      },
    });
    assert.equal(CastleDefs.length, 1);
    assert.deepEqual(CastleDefs[0].boosts, [
      { subType: 'att_def_boost_attacker', amount: 48 },
    ]);
  } finally {
    resetMetadataState();
  }
});

test('AllyMetadata compacts rarityInfo and drops lore/cost/reward bloat', () => {
  resetMetadataState();
  try {
    const rawAlly = {
      __class__: 'AllyMetadata',
      id: 'spartan_soldier',
      name: 'Spartan Soldier',
      description: 'Long historical lore text',
      allyType: 'military',
      levelUpCosts: { 1: { scrolls: 10 }, 2: { scrolls: 20 } },
      rarityInfo: [
        {
          __class__: 'AllyRarityInfoMetadata',
          rarity: { __enum__: 'AllyRarity', value: 'common' },
          evolutionCost: { resources: { shards: 1000 } },
          disbandReward: { resources: { scrolls: 50 } },
          limitedBonuses: [{ huge: 'x'.repeat(1000) }],
          productionRewardData: { huge: 'y'.repeat(1000) },
          rarityBoosts: [
            {
              __class__: 'AllyRarityBoostsMetadata',
              boost: {
                1: {
                  type: 'att_boost_attacker',
                  value: 35,
                  targetedFeature: 'all',
                  __class__: 'BoostHint',
                },
                2: {
                  type: 'att_boost_attacker',
                  value: 36,
                  targetedFeature: 'all',
                  __class__: 'BoostHint',
                },
                3: {
                  type: 'att_boost_attacker',
                  value: 37,
                  targetedFeature: 'all',
                  __class__: 'BoostHint',
                },
              },
            },
          ],
        },
        {
          rarity: { value: 'rare' },
          rarityBoosts: [
            {
              boost: {
                1: {
                  type: 'def_boost_attacker',
                  value: 40,
                  targetedFeature: 'battleground',
                },
                5: {
                  type: 'att_def_boost_attacker',
                  value: 60,
                  targetedFeature: 'guild_expedition',
                },
              },
            },
          ],
        },
      ],
    };

    processMetadataEntry(rawAlly);

    const stored = AllyDefs.spartan_soldier;
    assert.ok(stored);
    assert.strictEqual(metadataStore.getAlly('spartan_soldier'), stored);
    assert.equal(stored.id, 'spartan_soldier');
    assert.equal(stored.name, 'Spartan Soldier');
    assert.equal(stored.allyType, 'military');
    assert.equal('description' in stored, false);
    assert.equal('levelUpCosts' in stored, false);
    assert.equal('rarityInfo' in stored, false);
    assert.deepEqual(stored.rarities.common, [
      {
        type: 'att_boost_attacker',
        feature: 'all',
        minLevel: 1,
        values: [35, 36, 37],
      },
    ]);
    assert.deepEqual(stored.rarities.rare, [
      {
        byLevel: {
          1: {
            type: 'def_boost_attacker',
            feature: 'battleground',
            value: 40,
          },
          5: {
            type: 'att_def_boost_attacker',
            feature: 'guild_expedition',
            value: 60,
          },
        },
      },
    ]);
  } finally {
    resetMetadataState();
  }
});

function buildRichTestEntities() {
  const genericEventBldg = {
    __class__: 'GenericCityEntity',
    id: 'W_MultiAge_TestCitadel10',
    asset_id: 'citadel_10_asset',
    name: 'Test Citadel - Lv. 10',
    type: 'residential',
    width: 4,
    length: 4,
    description: 'Verbose unused flavor text ' + 'x'.repeat(2000),
    requirements: { street_connection_level: 1, resources: { money: 100 } },
    construction_time: 60,
    resale_resources: { resources: { money: 50 } },
    abilities: [
      { __class__: 'BuildingPlacementAbility', placementType: 'normal' },
      { __class__: 'DoubleProductionWhenMotivatedAbility' },
      { __class__: 'MotivatableAbility', icon: 'motivate_unused' },
    ],
    components: {
      AllAge: {
        placement: { size: { x: 4, y: 4 }, roadRequired: true },
        appearance: { asset: 'citadel_huge_sprite', frames: 32 },
        socialInteraction: {
          __class__: 'CityEntitySocialInteractionComponent',
          interactionType: 'motivate',
          extraBloat: 'y'.repeat(500),
        },
        lookup: {
          rewards: {
            avatar_unused: {
              id: 'avatar_unused',
              type: 'avatar',
              name: 'Unused Portrait',
              description: 'z'.repeat(1000),
            },
            unit_chest_3: {
              id: 'unit_chest_3',
              type: 'chest',
              name: 'Age Unit Chest',
              description: 'Unused chest text',
            },
          },
        },
        production: {
          options: [
            {
              time: 86400,
              products: [
                {
                  type: 'genericReward',
                  onlyWhenMotivated: true,
                  reward: { id: 'cross_era_goods_reward' },
                },
              ],
            },
          ],
        },
      },
      SpaceAgeTitan: {
        placement: { size: { x: 4, y: 4 } },
        appearance: { asset: 'citadel_sat' },
        staticResources: { resources: { population: 5000 } },
        streetConnection: { level: 1 },
        boosts: {
          __class__: 'CityEntityBoostsComponent',
          boosts: [
            {
              __class__: 'Boost',
              type: 'att_def_boost_attacker',
              value: 42,
              targetedFeature: 'all',
              description: 'Unused boost text',
            },
            {
              __class__: 'Boost',
              type: 'att_boost_defender',
              value: 30,
              targetedFeature: 'battleground',
            },
            {
              __class__: 'Boost',
              type: 'forge_points_production',
              value: 15,
              targetedFeature: 'all',
            },
          ],
        },
        lookup: {
          rewards: {
            fragment_junk: {
              id: 'fragment_junk',
              type: 'fragment',
              name: 'Unused Fragment',
              description: 'q'.repeat(1500),
            },
            cross_era_goods_reward: {
              id: 'cross_era_goods_reward',
              type: 'goods',
              amount: 25,
              description: 'Unused goods description',
            },
            mixed_chest: {
              id: 'mixed_chest',
              type: 'chest',
              name: 'Mixed Chest',
              possible_rewards: [
                { reward: { id: 'coin_junk', type: 'resource', amount: 1000 } },
                { reward: { id: 'next_age_goods', type: 'goods', amount: 20 } },
                { reward: { id: 'junk_bp', type: 'blueprint', amount: 1 } },
                { reward: { id: 'junk_medals', type: 'resource', amount: 50 } },
              ],
            },
            sp_reward: {
              id: 'sp_reward',
              type: 'resource',
              subType: 'strategy_points',
              amount: 12,
              description: 'Unused SP copy',
            },
          },
        },
        production: {
          __class__: 'CityEntityProductionComponent',
          options: [
            {
              time: 86400,
              name: 'Unused Option Name',
              products: [
                {
                  type: 'resources',
                  onlyWhenMotivated: false,
                  playerResources: {
                    resources: {
                      money: 100000,
                      supplies: 50000,
                      strategy_points: 20,
                    },
                  },
                },
                {
                  type: 'guildResources',
                  onlyWhenMotivated: true,
                  guildResources: {
                    resources: { all_goods_of_age: 40, clan_power: 150 },
                  },
                },
                {
                  type: 'genericReward',
                  onlyWhenMotivated: false,
                  reward: { id: 'fragment_junk', amount: 5 },
                },
                {
                  type: 'genericReward',
                  onlyWhenMotivated: true,
                  reward: { id: 'unit_chest_3' },
                },
                {
                  type: 'genericReward',
                  onlyWhenMotivated: true,
                  reward: { id: 'mixed_chest' },
                },
                {
                  type: 'random',
                  onlyWhenMotivated: false,
                  products: [
                    {
                      dropChance: 0.5,
                      product: {
                        type: 'genericReward',
                        reward: { id: 'sp_reward' },
                      },
                    },
                    {
                      dropChance: 0.5,
                      product: {
                        type: 'genericReward',
                        reward: { id: 'fragment_junk' },
                      },
                    },
                  ],
                },
              ],
            },
          ],
        },
      },
      BronzeAge: {
        placement: { size: { x: 4, y: 4 } },
        boosts: {
          boosts: [
            { type: 'att_boost_attacker', value: 5, targetedFeature: 'all' },
          ],
        },
      },
    },
  };

  const setPieceA = {
    __class__: 'CityEntityResidentialBuilding',
    id: 'W_MultiAge_TestSetA',
    name: 'Test Set Piece A',
    width: 2,
    length: 2,
    abilities: [
      {
        __class__: 'BonusOnSetAdjacencyAbility',
        setId: 'test_set',
        unusedMeta: 'drop me',
        bonuses: [
          {
            revenue: {
              SpaceAgeTitan: { resources: { strategy_points: 5 } },
            },
            boost: {
              SpaceAgeTitan: {
                type: 'att_boost_attacker',
                value: 10,
                targetedFeature: 'all',
              },
            },
          },
        ],
      },
    ],
    components: {
      SpaceAgeTitan: {
        set_bonuses: [
          {
            boosts: {
              boosts: [
                {
                  type: 'def_boost_attacker',
                  value: 12,
                  targetedFeature: 'guild_expedition',
                },
              ],
            },
          },
        ],
      },
    },
  };

  const setPieceB = {
    __class__: 'CityEntityResidentialBuilding',
    id: 'W_MultiAge_TestSetB',
    name: 'Test Set Piece B',
    width: 2,
    length: 2,
    abilities: [
      {
        __class__: 'BonusOnSetAdjacencyAbility',
        setId: 'test_set',
        bonuses: [],
      },
    ],
  };

  const chainStart = {
    __class__: 'CityEntityResidentialBuilding',
    id: 'W_MultiAge_TestChainStart',
    name: 'Test Chain Start',
    width: 3,
    length: 2,
    abilities: [{ __class__: 'ChainStartAbility', chainId: 'test_chain' }],
  };

  const chainLink = {
    __class__: 'CityEntityResidentialBuilding',
    id: 'W_MultiAge_TestChainLink',
    name: 'Test Chain Link',
    width: 2,
    length: 2,
    abilities: [
      {
        __class__: 'ChainLinkAbility',
        chainId: 'test_chain',
        bonuses: [
          {
            revenue: { AllAge: { resources: { strategy_points: 4 } } },
            boost: {
              SpaceAgeTitan: {
                type: 'att_boost_defender',
                value: 8,
                targetedFeature: 'all',
              },
            },
          },
        ],
      },
    ],
  };

  const classicUnitBuilding = {
    __class__: 'CityEntityProductionBuilding',
    id: 'R_MultiAge_SummerBonus20Test',
    name: 'Classic Villa',
    width: 3,
    length: 3,
    abilities: [
      { __class__: 'RandomUnitOfAgeWhenMotivatedAbility', amount: 4 },
      {
        __class__: 'AddResourcesToGuildTreasuryAbility',
        additionalResources: {
          SpaceAgeTitan: { resources: { all_goods_of_age: 30 } },
        },
      },
      {
        __class__: 'BoostHintAbility',
        boostHints: [
          {
            boostHintEraMap: {
              SpaceAgeTitan: {
                type: 'att_boost_attacker',
                value: 18,
                targetedFeature: 'all',
              },
            },
          },
        ],
      },
    ],
  };

  const greatBuilding = {
    __class__: 'CityEntityGreatBuilding',
    id: 'X_FutureEra_Landmark1',
    name: 'The Arc',
    type: 'greatbuilding',
    width: 7,
    length: 5,
    maxTier: { value: 'gold' },
    passive_bonus: { type: 'contribution_boost', description: 'Unused' },
    bonuses: [
      { type: 'contribution_boost', tier: 'copper', extra: 'drop' },
      { type: 'contribution_boost_gold', tier: 'gold', extra: 'drop' },
    ],
    strategy_points_for_upgrade: [
      70, 90, 180, 290, 420, 560, 710, 870, 1040, 1220,
    ],
    entity_levels: [
      { id: 'arc_l0', bonuses: [{ value: 10 }], unused: 'drop' },
      { id: 'arc_l1', bonuses: [{ value: 90 }], unused: 'drop' },
    ],
  };

  return {
    genericEventBldg,
    setPieceA,
    setPieceB,
    chainStart,
    chainLink,
    classicUnitBuilding,
    greatBuilding,
  };
}

test('compactCityEntityMetadata strips unused metadata bloat, preserves all eras, and is idempotent', () => {
  const { genericEventBldg, greatBuilding } = buildRichTestEntities();
  const compacted = compactCityEntityMetadata(genericEventBldg);

  assert.equal('description' in compacted, false);
  assert.deepEqual(compacted.requirements, { street_connection_level: 1 });
  assert.equal('resources' in compacted.requirements, false);
  assert.equal('construction_time' in compacted, false);
  assert.equal('placement' in compacted.components.AllAge, false);
  assert.equal('appearance' in compacted.components.AllAge, false);
  assert.equal('placement' in compacted.components.SpaceAgeTitan, false);
  assert.equal('staticResources' in compacted.components.SpaceAgeTitan, false);
  assert.equal('streetConnection' in compacted.components.SpaceAgeTitan, false);
  assert.deepEqual(compacted.components.AllAge.socialInteraction, {
    interactionType: 'motivate',
  });
  assert.equal(compacted.components.BronzeAge.boosts.boosts[0].value, 5);
  assert.equal(
    'targetedFeature' in compacted.components.BronzeAge.boosts.boosts[0],
    false,
  );
  // Unused rewards and abilities are dropped while useful ones remain.
  assert.equal(
    'avatar_unused' in compacted.components.AllAge.lookup.rewards,
    false,
  );
  assert.ok(compacted.components.AllAge.lookup.rewards.unit_chest_3);
  assert.equal(
    'fragment_junk' in compacted.components.SpaceAgeTitan.lookup.rewards,
    false,
  );
  // Cross-era AllAge.production reference to SpaceAgeTitan lookup reward is preserved.
  assert.equal(
    compacted.components.AllAge.production.options[0].products[0].reward.id,
    'cross_era_goods_reward',
  );
  // Chest possible_rewards preserves 1 / origLen dropChance before dropping non-unit/goods entries.
  assert.deepEqual(
    compacted.components.SpaceAgeTitan.lookup.rewards.mixed_chest
      .possible_rewards,
    [
      {
        dropChance: 0.25,
        reward: { id: 'next_age_goods', type: 'goods', amount: 20 },
      },
    ],
  );
  assert.deepEqual(
    compacted.abilities.map((a) => a.__class__),
    ['MotivatableAbility'],
  );

  // Idempotent on second pass.
  assert.deepEqual(compactCityEntityMetadata(compacted), compacted);

  // Untyped entity_levels bonus values and GB tier/upgrade metadata remain intact.
  const compactedGb = compactCityEntityMetadata(greatBuilding);
  assert.equal(compactedGb.entity_levels[1].bonuses[0].value, 90);
  assert.deepEqual(compactedGb.maxTier, { value: 'gold' });
  assert.deepEqual(compactedGb.passive_bonus, { type: 'contribution_boost' });
  assert.deepEqual(compactCityEntityMetadata(compactedGb), compactedGb);
});

test('raw vs compacted CityEntity metadata produces identical calculator and registry outputs', () => {
  const defs = buildRichTestEntities();
  const rawStore = new MetadataStore();
  const compactStore = new MetadataStore();
  for (const def of Object.values(defs)) {
    rawStore.registerEntity(def, false);
    compactStore.registerEntity(compactCityEntityMetadata(def), false);
  }

  const cityEntities = [
    {
      id: 1,
      cityentity_id: defs.genericEventBldg.id,
      x: 0,
      y: 0,
      level: 10,
      state: { __class__: 'ProducingState', is_motivated: false },
    },
    {
      id: 2,
      cityentity_id: defs.setPieceA.id,
      x: 10,
      y: 10,
      state: { __class__: 'ProducingState', is_motivated: true },
    },
    {
      id: 3,
      cityentity_id: defs.setPieceB.id,
      x: 12,
      y: 10,
      state: { __class__: 'ProducingState', is_motivated: true },
    },
    {
      id: 4,
      cityentity_id: defs.chainStart.id,
      x: 20,
      y: 20,
      state: { __class__: 'ProducingState', is_motivated: true },
    },
    {
      id: 5,
      cityentity_id: defs.chainLink.id,
      x: 23,
      y: 20,
      state: { __class__: 'ProducingState', is_motivated: true },
    },
    {
      id: 6,
      cityentity_id: defs.classicUnitBuilding.id,
      x: 30,
      y: 30,
      state: { __class__: 'ProducingState', is_motivated: true },
    },
    {
      id: 7,
      cityentity_id: defs.greatBuilding.id,
      type: 'greatbuilding',
      level: 1,
      x: 40,
      y: 40,
      state: { __class__: 'ProducingState' },
    },
  ];

  const rawCity = new CityStatsCalculator(rawStore).calculateCityStats({
    entities: cityEntities,
    playerEra: 'SpaceAgeTitan',
  });
  const compactCity = new CityStatsCalculator(compactStore).calculateCityStats({
    entities: cityEntities,
    playerEra: 'SpaceAgeTitan',
  });
  assert.equal(JSON.stringify(compactCity), JSON.stringify(rawCity));

  const rawVisited = new VisitedCityStatsCalculator(
    rawStore,
  ).calculateVisitedCityStats({
    entities: cityEntities,
    playerEra: 'SpaceAgeTitan',
  });
  const compactVisited = new VisitedCityStatsCalculator(
    compactStore,
  ).calculateVisitedCityStats({
    entities: cityEntities,
    playerEra: 'SpaceAgeTitan',
  });
  assert.equal(JSON.stringify(compactVisited), JSON.stringify(rawVisited));

  const rawAid = calculateDailyProductionAid({
    entities: cityEntities,
    metadataStore: rawStore,
    playerEra: 'SpaceAgeTitan',
  });
  const compactAid = calculateDailyProductionAid({
    entities: cityEntities,
    metadataStore: compactStore,
    playerEra: 'SpaceAgeTitan',
  });
  assert.equal(JSON.stringify(compactAid), JSON.stringify(rawAid));

  assert.equal(
    extractEntityFp(cityEntities[0], compactStore, 'SpaceAgeTitan'),
    extractEntityFp(cityEntities[0], rawStore, 'SpaceAgeTitan'),
  );
  assert.equal(
    calculateLevelCost(compactStore.getEntity(defs.greatBuilding.id), 15),
    calculateLevelCost(rawStore.getEntity(defs.greatBuilding.id), 15),
  );
  assert.equal(
    resolveGreatBuildingTier(
      { level: 120 },
      compactStore.getEntity(defs.greatBuilding.id),
    ),
    resolveGreatBuildingTier(
      { level: 120 },
      rawStore.getEntity(defs.greatBuilding.id),
    ),
  );
  assert.deepEqual(
    [...computeSetAdjacencies(cityEntities, compactStore).entries()],
    [...computeSetAdjacencies(cityEntities, rawStore).entries()],
  );
  assert.deepEqual(
    [...computeChainLinkAdjacencies(cityEntities, compactStore)],
    [...computeChainLinkAdjacencies(cityEntities, rawStore)],
  );
});

test('non-city metadata classes do not leak into metadataStore.entities', () => {
  resetMetadataState();
  try {
    processMetadataEntry({
      __class__: 'PVPArenaLeagueMetadata',
      id: 'league_crystal',
      name: 'Crystal League',
      rewards: [{ huge: 'x'.repeat(1000) }],
    });
    processMetadataEntry({
      __class__: 'AllyRarityMetadata',
      id: 'epic',
      name: 'Epic',
    });
    processMetadataEntry({
      __class__: 'AllyTypeMetadata',
      id: 'military',
      name: 'Military',
    });

    assert.equal(metadataStore.peekEntity('league_crystal'), null);
    assert.equal(metadataStore.peekEntity('epic'), null);
    assert.equal(metadataStore.peekEntity('military'), null);
    assert.equal(metadataStore.entities.size, 0);
  } finally {
    resetMetadataState();
  }
});

test('persistMetadataBatch compacts both legacy and newly fetched city entities on disk', async (t) => {
  const { genericEventBldg } = buildRichTestEntities();
  const now = Date.now();
  let disk = {
    'metadata:cityEntities': {
      version: 1,
      entries: {
        legacy_bloat: {
          fetchedAt: now,
          data: { ...genericEventBldg, id: 'legacy_bloat' },
        },
      },
    },
  };
  const previous = globalThis.chrome;
  globalThis.chrome = {
    storage: {
      local: {
        get: async () => structuredClone(disk),
        set: async (patch) => {
          Object.assign(disk, structuredClone(patch));
        },
      },
    },
  };
  t.after(() => {
    if (previous === undefined) delete globalThis.chrome;
    else globalThis.chrome = previous;
  });

  await resolverPkg.persistMetadataBatch({
    [genericEventBldg.id]: {
      fetchedAt: now,
      data: genericEventBldg,
    },
  });

  const savedEntries = disk['metadata:cityEntities'].entries;
  assert.equal('description' in savedEntries.legacy_bloat.data, false);
  assert.equal(
    'placement' in savedEntries.legacy_bloat.data.components.AllAge,
    false,
  );
  assert.equal('description' in savedEntries[genericEventBldg.id].data, false);
  assert.equal(
    'appearance' in savedEntries[genericEventBldg.id].data.components.AllAge,
    false,
  );
});

test('BuildingEntityLookup persists one canonical key and prunes duplicate building_entity_ disk keys', async (t) => {
  resetMetadataState();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const entityUrl =
    'https://example.invalid/metadata?id=building_entity_W_MultiAge_Test1-' +
    'a'.repeat(40);
  const lookupListUrl =
    'https://example.invalid/metadata?id=building_entity_lookup-' +
    'b'.repeat(40);

  let disk = {
    BuildingEntityLookup: {
      building_entity_W_MultiAge_Test1: entityUrl,
      W_MultiAge_Test1: entityUrl,
    },
  };
  const previous = globalThis.chrome;
  const written = Promise.withResolvers();
  globalThis.chrome = {
    storage: {
      local: {
        get: async () => structuredClone(disk),
        set: async (patch) => {
          Object.assign(disk, structuredClone(patch));
          written.resolve(disk.BuildingEntityLookup);
        },
      },
    },
  };
  t.after(() => {
    if (previous === undefined) delete globalThis.chrome;
    else globalThis.chrome = previous;
    resetMetadataState();
  });

  processMetadataEntry([
    { identifier: 'building_entity_lookup', url: lookupListUrl },
    { identifier: 'building_entity_W_MultiAge_Test1', url: entityUrl },
  ]);

  // Both memory lookup forms remain available.
  assert.equal(metadataStore.getLookupUrl('W_MultiAge_Test1'), entityUrl);
  assert.equal(
    metadataStore.getLookupUrl('building_entity_W_MultiAge_Test1'),
    entityUrl,
  );
  assert.equal(
    metadataStore.getLookupUrl('building_entity_lookup'),
    lookupListUrl,
  );

  t.mock.timers.tick(2000);
  const persisted = await written.promise;
  assert.equal(persisted.W_MultiAge_Test1, entityUrl);
  assert.equal('building_entity_W_MultiAge_Test1' in persisted, false);
  assert.equal(persisted.building_entity_lookup, lookupListUrl);
});

test('indexEntityAliases avoids redundant prefix keys and parent cloning onto entity_levels', () => {
  const map = new Map();
  const entity = {
    id: 'W_MultiAge_CompactTower',
    asset_id: 'compact_tower_asset',
    name: 'Compact Tower',
    components: {
      AllAge: { socialInteraction: { interactionType: 'motivate' } },
    },
    entity_levels: [{ id: 'compact_tower_l1', name: 'Compact Tower L1' }],
  };

  indexEntityAliases(map, entity);

  // Only canonical id, asset_id, cleanId, and level id are stored (not 6 synthetic prefix keys).
  assert.equal(map.has('R_MultiAge_CompactTower'), false);
  assert.equal(map.has('M_MultiAge_CompactTower'), false);
  assert.equal(map.has('M_AllAge_CompactTower'), false);
  assert.equal(map.has('building_entity_CompactTower'), false);

  // peekEntity still resolves all prefix variants via cleanId normalization.
  assert.equal(
    peekEntity(map, 'R_MultiAge_CompactTower')?.name,
    'Compact Tower',
  );
  assert.equal(peekEntity(map, 'M_AllAge_CompactTower')?.name, 'Compact Tower');
  assert.equal(
    peekEntity(map, 'building_entity_W_MultiAge_CompactTower')?.name,
    'Compact Tower',
  );

  // Sub-level entry does not clone parent entity components.
  const lvlEntry = peekEntity(map, 'compact_tower_l1');
  assert.equal(lvlEntry?.name, 'Compact Tower L1');
  assert.equal('components' in lvlEntry, false);
});
