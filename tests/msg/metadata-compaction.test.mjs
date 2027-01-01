import assert from 'node:assert/strict';
import test from 'node:test';
import metadataPkg from '../../src/js/msg/MetadataService.js';
import storePkg from '../../src/js/state/MetadataStore.js';
import { AllyDefs, CastleDefs } from '../../src/js/state/state.mjs';

const { processMetadataEntry } = metadataPkg;
const { metadataStore } = storePkg;

function resetMetadataState() {
  CastleDefs.length = 0;
  for (const k of Object.keys(AllyDefs)) delete AllyDefs[k];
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
