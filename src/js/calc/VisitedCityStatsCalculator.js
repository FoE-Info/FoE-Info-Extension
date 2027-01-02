/**
 * VisitedCityStatsCalculator.js
 *
 * Lean calculation orchestrator for visited player cities.
 * Assumes 100% aided daily yield (theoretical max layout potential)
 * with strict isolation from player's active city state.
 */

const BigNumber = require('bignumber.js');
const {
  getPreviousEra,
  getNextEra,
  getBuildingEra,
} = require('./utils/eraUtils.js');
const { toBigNumber } = require('./utils/bignumberUtils.js');
const {
  computeSetAdjacencies,
  computeChainLinkAdjacencies,
} = require('./utils/spatialUtils.js');
const {
  getCastleBoostsForEntity,
} = require('./boosts/CastleBoostCalculator.js');
const {
  createRawBoosts,
  createQiBoosts,
  createProdBoosts,
  extractEntityBoosts,
  formatMilitaryBoosts,
  tallySingleBoost,
} = require('./boosts/MilitaryBoostCalculator.js');
const {
  extractEntityProduction,
  applyProductionBoosts,
} = require('./prod/ProductionCalculator.js');
const {
  createGoodsAccumulator,
  processEntityGoods,
  finalizeGoods,
} = require('./goods/GoodsCalculator.js');
const {
  createUnitsAccumulator,
  processEntityUnits,
  extractSpecialBonuses,
  computeChateauGoods,
} = require('./units/UnitCalculator.js');

class VisitedCityStatsCalculator {
  // `store` is required and has no default. It used to fall back to a module
  // capture of `../state/MetadataStore.js`, which inverted the dependency
  // direction and made the module-level singleton below silently carry live
  // state. Callers inject it; see tests/calc/goods-boost-injection.test.mjs.
  constructor(store, castleBoostResolver = null) {
    this.metadataStore = store;
    this.castleBoostResolver = castleBoostResolver || getCastleBoostsForEntity;
  }

  calculateVisitedCityStats({
    entities = [],
    playerEra = 'SpaceAgeTitan',
    metadataStore = this.metadataStore,
    castleBoostResolver = this.castleBoostResolver,
  } = {}) {
    // Loud, not silent: without a store the entity classification below yields
    // quietly wrong totals (GB classification, chain-link filtering, Arc
    // bonus). An empty entity list needs no store, so that case still passes.
    if (entities.length > 0 && !metadataStore) {
      throw new Error(
        'VisitedCityStatsCalculator: metadataStore is required when entities are supplied',
      );
    }
    const store = metadataStore ?? null;
    const resolveCastleBoosts = castleBoostResolver || getCastleBoostsForEntity;
    const prevEra = getPreviousEra(playerEra);
    const nextEra = getNextEra(playerEra);

    let baseCoins = new BigNumber(0);
    let baseSupplies = new BigNumber(0);
    let baseBoostableFP = new BigNumber(0);
    let baseUnboostableFP = new BigNumber(0);

    let arcBonusPercent = new BigNumber(0);
    let chatBonusPercent = new BigNumber(0);
    let aoCritPercent = new BigNumber(0);
    let ccCritPercent = new BigNumber(0);
    const passiveBonuses = {};

    let clanPower = new BigNumber(0);
    let clanSOHcount = 0;
    let clanHOFcount = 0;

    const rawBoosts = createRawBoosts();
    const qiBoosts = createQiBoosts();
    const prodBoosts = createProdBoosts();
    const goodsAccum = createGoodsAccumulator();
    const unitsAccum = createUnitsAccumulator();

    const setAdjacencyCounts = computeSetAdjacencies(entities, store);
    const validLinkedChainIds = computeChainLinkAdjacencies(entities, store);

    for (const entity of entities) {
      if (!entity || !entity.cityentity_id) continue;
      // Skip road-disconnected buildings (e.g. UnconnectedState)
      if (entity.state?.__class__ === 'UnconnectedState') continue;

      const entityId = entity.cityentity_id;
      const meta = store.getEntity(entityId);

      // Validate chain link connectivity (if building is a chain link)
      const isChainLink = meta?.abilities?.some(
        (a) => a.__class__ === 'ChainLinkAbility',
      );
      if (isChainLink && !validLinkedChainIds.has(entity.id)) {
        continue;
      }

      const isGB =
        entity.type === 'greatbuilding' ||
        meta?.type === 'greatbuilding' ||
        entityId.startsWith('X_');
      const level = entity.level ?? 0;
      const bEra = getBuildingEra(entity, playerEra);
      const adjCount = setAdjacencyCounts.get(entity.id) || 0;

      if (entityId.startsWith('R_MultiAge_Battlegrounds')) {
        clanSOHcount++;
      } else if (entityId.startsWith('Z_MultiAge_CupBonus')) {
        clanHOFcount++;
      }

      // Castle System visual stage estimation
      if (entityId.startsWith('V_AllAge_CastleSystem')) {
        const castleBoosts = resolveCastleBoosts(entity);
        if (castleBoosts) {
          rawBoosts.att_attacker_all = rawBoosts.att_attacker_all.plus(
            castleBoosts.attackerAtt,
          );
          rawBoosts.def_attacker_all = rawBoosts.def_attacker_all.plus(
            castleBoosts.attackerDef,
          );
          rawBoosts.att_defender_all = rawBoosts.att_defender_all.plus(
            castleBoosts.defenderAtt,
          );
          rawBoosts.def_defender_all = rawBoosts.def_defender_all.plus(
            castleBoosts.defenderDef,
          );
          if (castleBoosts.coinBoost) {
            prodBoosts.coin = prodBoosts.coin.plus(castleBoosts.coinBoost);
          }
          if (castleBoosts.supplyBoost) {
            prodBoosts.supply = prodBoosts.supply.plus(
              castleBoosts.supplyBoost,
            );
          }
        }
      }

      if (isGB) {
        const special = extractSpecialBonuses({ entity, meta, level });
        if (special.arcBonusPercent) arcBonusPercent = special.arcBonusPercent;
        if (special.chatBonusPercent)
          chatBonusPercent = special.chatBonusPercent;
        if (special.aoCritPercent) aoCritPercent = special.aoCritPercent;
        if (special.ccCritPercent) ccCritPercent = special.ccCritPercent;
        if (special.passiveBonuses) {
          Object.assign(passiveBonuses, special.passiveBonuses);
        }

        if (entity.bonus?.type && entity.bonus.value != null) {
          tallySingleBoost(entity.bonus, rawBoosts, qiBoosts);
        }
      }

      const prodResources = extractEntityProduction(
        entity,
        meta,
        bEra,
        true,
        adjCount,
      );

      if (prodResources.money)
        baseCoins = baseCoins.plus(toBigNumber(prodResources.money));
      if (prodResources.supplies)
        baseSupplies = baseSupplies.plus(toBigNumber(prodResources.supplies));
      if (prodResources.strategy_points) {
        const fpAmount = toBigNumber(prodResources.strategy_points);
        if (isGB) baseUnboostableFP = baseUnboostableFP.plus(fpAmount);
        else baseBoostableFP = baseBoostableFP.plus(fpAmount);
      }
      if (prodResources.clan_power) {
        clanPower = clanPower.plus(toBigNumber(prodResources.clan_power));
      }

      processEntityGoods({
        prodResources,
        accum: goodsAccum,
        playerEra,
        buildingEra: bEra,
        prevEra,
        nextEra,
        store,
        isGB,
      });
      processEntityUnits({ entity, meta, prodResources, accum: unitsAccum });
      extractEntityBoosts(
        entity,
        meta,
        rawBoosts,
        qiBoosts,
        prodBoosts,
        bEra,
        adjCount,
      );
    }

    const prodResult = applyProductionBoosts({
      baseCoins,
      baseSupplies,
      baseBoostableFP,
      baseUnboostableFP,
      coinBoostPercent: prodBoosts.coin,
      supplyBoostPercent: prodBoosts.supply,
      fpBoostPercent: prodBoosts.fp,
    });

    const goodsResult = finalizeGoods({
      accum: goodsAccum,
      goodsBoostPercent: prodBoosts.goods,
      guildGoodsBoostPercent: prodBoosts.guildGoods,
    });

    const military = formatMilitaryBoosts(rawBoosts);
    const goodsPerQuest = computeChateauGoods(chatBonusPercent);
    const dailyRemainder = unitsAccum.dailyUnits.minus(unitsAccum.trazUnits);

    return Object.freeze({
      exactNumbers: true,
      coins: prodResult.coins,
      supplies: prodResult.supplies,
      fp: prodResult.fp,
      goods: goodsResult,
      units: {
        daily:
          dailyRemainder.isGreaterThan(0) ? dailyRemainder : new BigNumber(0),
        traz: unitsAccum.trazUnits,
        total: unitsAccum.dailyUnits,
        buildings: unitsAccum.buildings,
      },
      military,
      special: {
        arcPercent: arcBonusPercent,
        chatBonus: chatBonusPercent,
        goodsPerQuest,
        qiBoosts,
        aoCriticalStrike: aoCritPercent,
        ccCriticalStrike: ccCritPercent,
        criticalStrike: aoCritPercent.plus(ccCritPercent),
        passiveBonuses,
      },
      clanPower,
      sohCount: clanSOHcount,
      hofCount: clanHOFcount,
      clan: {
        power: clanPower,
        sohCount: clanSOHcount,
        hofCount: clanHOFcount,
      },
    });
  }
}

// No module-level singleton: building one here would mean capturing
// `../state/MetadataStore.js` at load time, which is exactly the calc -> state
// edge this module no longer has. The composition point in
// Callers (e.g. OtherPlayerService) construct an instance with an injected store.
module.exports = { VisitedCityStatsCalculator };
