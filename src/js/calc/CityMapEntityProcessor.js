/**
 * CityMapEntityProcessor.js
 *
 * Lean orchestration engine for the Forge of Empires city map. Iterates city
 * entities, delegates per-entity harvest evaluation to
 * CityEntityHarvestCalculator, and applies metadata abilities and Great
 * Building bonuses. Decoupled from StartupService.js orchestrator.
 */

let logger = null;
try {
  const { createLogger } = require('../utils/logger.js');
  logger = createLogger('CityMapEntityProcessor');
} catch {
  logger = {
    debug: () => {},
    info: () => {},
    warn: () => {},
    error: () => {},
  };
}

const {
  createHarvestAccumulator,
  evaluateEntityHarvest,
  SPECIAL_GOODS,
} = require('./entities/CityEntityHarvestCalculator.js');
const {
  calculateDailyProductionAid,
} = require('./prod/DailyProductionAidCalculator.js');
const { addResourceTotal, chanceAmount } = require('./utils/bignumberUtils.js');

function buildResult(accum, timing, aidStats = null) {
  return {
    buildingsReady: accum.buildingsReady,
    fpBuildings: accum.fpBuildings,
    goodsBuildings: accum.goodsBuildings,
    clanGoodsBuildings: accum.clanGoodsBuildings,
    goodsList: accum.goodsList,
    diamonds: accum.diamonds,
    clanPower: accum.clanPower,
    clanGoods: accum.clanGoods,
    totalGoods: accum.totalGoods,
    unknownBonusTypes: accum.unknownBonusTypes,
    timing,
    aidStats,
  };
}

/**
 * Processes city_map entities from StartupService payload.
 *
 * @param {Array} mapEntities - Array of city map entity objects.
 * @param {Object} options - Configuration and dependency providers.
 * @returns {Object} Extracted production totals, ready buildings, and diagnostics.
 */
function processCityMapEntities(mapEntities, options = {}) {
  const City = options.City || {};
  const CityEntityDefs = options.CityEntityDefs || {};
  const metadataStore = options.metadataStore || null;
  const user = options.user || {};
  const MyInfo = options.MyInfo || {};
  const ResourceDefs = options.ResourceDefs || [];
  const blueGalaxyState = options.blueGalaxyState || null;
  const Galaxy = options.Galaxy || { bonus: [] };
  const helper = options.helper || {
    fEntityNameTrim: (id) => id,
    fGVGagesname: (era) => era,
  };
  const formatLiveName = options.formatLiveName || ((id, fallback) => fallback);
  const debugEnabled = options.debugEnabled ?? false;

  const accum = createHarvestAccumulator();
  accum.unknownBonusTypes = new Map();

  let galaxyEntityMs = 0;
  let entityProductionMs = 0;
  let entityAbilityMs = 0;

  if (!Array.isArray(mapEntities) || mapEntities.length === 0) {
    logger.debug('No map entities to process');
    return buildResult(accum, {
      galaxyEntityMs: 0,
      entityProductionMs: 0,
      entityAbilityMs: 0,
    });
  }

  logger.debug('Processing city map entities', { count: mapEntities.length });

  const harvestContext = {
    City,
    CityEntityDefs,
    metadataStore,
    user,
    MyInfo,
    ResourceDefs,
    blueGalaxyState,
    Galaxy,
    helper,
    formatLiveName,
    checkDebug: options.checkDebug,
    debugEnabled,
    DEV: options.DEV,
    accum,
  };

  for (let id = 0; id < mapEntities.length; id++) {
    const mapID = mapEntities[id];
    if (!mapID || !mapID.cityentity_id) continue;

    const cid = mapID.cityentity_id;

    const harvest = evaluateEntityHarvest(mapID, id, harvestContext);
    galaxyEntityMs += harvest.galaxyEntityMs;
    entityProductionMs += harvest.entityProductionMs;

    // 6. Metadata abilities & components parsing
    const entityAbilityStart = debugEnabled ? performance.now() : 0;
    const entityMeta =
      CityEntityDefs[cid] || (metadataStore && metadataStore.getEntity(cid));
    if (entityMeta) {
      const eraComp =
        entityMeta.components?.[user.era] || entityMeta.components?.AllAge;
      const allAgeComp = entityMeta.components?.AllAge;
      const compProd = eraComp?.production || allAgeComp?.production;
      if (compProd && Array.isArray(compProd.options)) {
        compProd.options.forEach((opt) => {
          const products = opt.products || opt.array || [];
          products.forEach((product) => {
            if (product.type === 'unit') {
              City.TrazUnits = addResourceTotal(City.TrazUnits, product.amount);
            } else if (product.type === 'genericReward') {
              const rId = product.reward?.id || '';
              const lookup =
                eraComp?.lookup?.rewards?.[rId] ||
                allAgeComp?.lookup?.rewards?.[rId];
              const isChestUnit =
                lookup?.type === 'chest' &&
                lookup.id?.includes('genb_random_') &&
                !lookup.id?.includes('fragment');
              const isUnit =
                rId.includes('unit') ||
                lookup?.type === 'unit' ||
                lookup?.icon === 'military' ||
                isChestUnit;
              if (isUnit) {
                const amount =
                  product.reward?.amount ||
                  product.reward?.totalAmount ||
                  lookup?.amount ||
                  1;
                City.TrazUnits = addResourceTotal(City.TrazUnits, amount);
              }
            } else if (product.type === 'random') {
              const randProducts = product.products || [];
              randProducts.forEach((rp) => {
                const dropChance = rp.dropChance || 1;
                const inner = rp.product || rp;
                if (inner.type === 'unit') {
                  City.TrazUnits = addResourceTotal(
                    City.TrazUnits,
                    chanceAmount(inner.amount, dropChance),
                  );
                } else if (inner.type === 'genericReward') {
                  const rId = inner.reward?.id || '';
                  const lookup =
                    eraComp?.lookup?.rewards?.[rId] ||
                    allAgeComp?.lookup?.rewards?.[rId];
                  if (
                    rId.includes('unit') ||
                    lookup?.type === 'unit' ||
                    lookup?.icon === 'military'
                  ) {
                    const amount =
                      inner.reward?.amount ||
                      inner.reward?.totalAmount ||
                      lookup?.amount ||
                      1;
                    City.TrazUnits = addResourceTotal(
                      City.TrazUnits,
                      chanceAmount(amount, dropChance),
                    );
                  }
                }
              });
            }
          });
        });
      }
    }

    if (debugEnabled) entityAbilityMs += performance.now() - entityAbilityStart;

    // 7. Great Building bonuses
    const bonuses = Array.isArray(mapID.bonuses) ? mapID.bonuses : [];
    const legacyBonus = mapID.bonus;
    let includeLegacyBonus = !!legacyBonus;
    for (const bonus of bonuses) {
      if (bonus?.type === legacyBonus?.type) {
        includeLegacyBonus = false;
        break;
      }
    }
    const entityBonuses =
      includeLegacyBonus ? [legacyBonus, ...bonuses] : bonuses;
    for (const bonus of entityBonuses) {
      if (!bonus) continue;
      const bType = bonus.type;
      const bVal = bonus.value || 0;
      if (bType === 'contribution_boost') {
        City.ArcBonus = bVal;
      } else if (bType === 'contribution_boost_gold') {
        City.ArcBonusGold = bVal;
      } else if (bType === 'money_boost') {
        City.CoinBoost = (City.CoinBoost || 0) + bVal;
      } else if (bType === 'military_boost') {
        City.gbAttack = (City.gbAttack || 0) + bVal;
        City.gbDefense = (City.gbDefense || 0) + bVal;
      } else if (bType === 'advanced_tactics') {
        City.gbAttack = (City.gbAttack || 0) + bVal;
        City.gbDefense = (City.gbDefense || 0) + bVal;
        City.gbCityAttack = (City.gbCityAttack || 0) + bVal;
        City.gbCityDefense = (City.gbCityDefense || 0) + bVal;
      } else if (bType === 'fierce_resistance') {
        City.gbCityAttack = (City.gbCityAttack || 0) + bVal;
        City.gbCityDefense = (City.gbCityDefense || 0) + bVal;
      } else if (bType === 'quest_boost') {
        City.ChatBonus = bVal;
      } else if (bType === 'critical_hit_chance' || bType === 'critical_hit') {
        if (mapID.cityentity_id === 'X_SpaceAgeSpaceHub_Landmark2') {
          City.CCCriticalStrike = bVal;
        } else {
          City.AOCriticalStrike = bVal;
        }
        City.CriticalStrike =
          (City.AOCriticalStrike || 0) + (City.CCCriticalStrike || 0);
      } else if (
        bType === 'helping_hands' ||
        bType === 'helping_hands_boosted' ||
        bType === 'plunder_and_pillage' ||
        bType === 'mysterious_shards' ||
        bType === 'totem_drop'
      ) {
        const passiveVal =
          bType === 'mysterious_shards' && Number(bonus.amount) > 0 ?
            Number(bonus.amount)
          : Number(bVal);
        if (Number.isFinite(passiveVal) && passiveVal > 0) {
          if (!City.PassiveBonuses || typeof City.PassiveBonuses !== 'object') {
            City.PassiveBonuses = {};
          }
          City.PassiveBonuses[bType] = passiveVal;
        }
      } else if (debugEnabled) {
        accum.unknownBonusTypes.set(
          bType,
          (accum.unknownBonusTypes.get(bType) || 0) + 1,
        );
      }
    }

    if (
      mapID.cityentity_id === 'X_ArcticFuture_Landmark2' &&
      !City.AOCriticalStrike
    ) {
      const bVal =
        mapID.bonus?.value ??
        (Array.isArray(mapID.bonuses) ?
          mapID.bonuses.find(
            (b) =>
              b.type === 'critical_hit_chance' || b.type === 'critical_hit',
          )?.value
        : null);
      if (bVal != null) {
        City.AOCriticalStrike = bVal;
        City.CriticalStrike =
          (City.AOCriticalStrike || 0) + (City.CCCriticalStrike || 0);
      }
    } else if (
      mapID.cityentity_id === 'X_SpaceAgeSpaceHub_Landmark2' &&
      !City.CCCriticalStrike
    ) {
      const bVal =
        mapID.bonus?.value ??
        (Array.isArray(mapID.bonuses) ?
          mapID.bonuses.find(
            (b) =>
              b.type === 'critical_hit_chance' || b.type === 'critical_hit',
          )?.value
        : null);
      if (bVal != null) {
        City.CCCriticalStrike = bVal;
        City.CriticalStrike =
          (City.AOCriticalStrike || 0) + (City.CCCriticalStrike || 0);
      }
    }

    if (!harvest.found) {
      accum.uncountedEntitiesCount = (accum.uncountedEntitiesCount || 0) + 1;
    }
  }

  let aidStats = null;
  try {
    aidStats = calculateDailyProductionAid({
      entities: mapEntities,
      metadataStore,
      CityEntityDefs,
      playerEra: user?.era || MyInfo?.era || 'SpaceAgeTitan',
      boosts: {
        fp: City.fpProductionBoost || 0,
        goods: City.goodsProductionBoost || 0,
        guildGoods: City.guildGoodsProductionBoost || 0,
        coin: City.CoinBoost || 0,
        supply: City.SupplyBoost || 0,
      },
      helper,
      ResourceDefs,
    });
    if (aidStats) {
      City.aidStats = aidStats;
      if (aidStats.max?.units && aidStats.max.units.gt(0)) {
        City.TrazUnits = aidStats.max.units.toNumber();
      }
      if (aidStats.max?.coins && aidStats.max.coins.gt(0)) {
        City.Coins = aidStats.max.coins.toNumber();
      }
      if (aidStats.max?.supplies && aidStats.max.supplies.gt(0)) {
        City.Supplies = aidStats.max.supplies.toNumber();
      }
    }
  } catch (err) {
    logger?.warn('calculateDailyProductionAid failed', err);
  }

  logger.debug('City map entities processed successfully', {
    readyCount: accum.buildingsReady.length,
    fpBuildingsCount: accum.fpBuildings.length,
    goodsBuildingsCount: accum.goodsBuildings.length,
    clanGoodsBuildingsCount: accum.clanGoodsBuildings.length,
    clanGoods: accum.clanGoods,
    clanPower: accum.clanPower,
    diamonds: accum.diamonds,
    uncountedEntitiesCount: accum.uncountedEntitiesCount,
  });

  return buildResult(
    accum,
    {
      galaxyEntityMs,
      entityProductionMs,
      entityAbilityMs,
    },
    aidStats,
  );
}

module.exports = {
  processCityMapEntities,
  SPECIAL_GOODS,
};
