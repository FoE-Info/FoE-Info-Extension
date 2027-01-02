/**
 * DailyProductionAidCalculator.js
 *
 * Evaluates city map entities for:
 * 1. Maximum potential production yields (assuming all motivatable buildings are aided).
 * 2. Current production yields (taking into account current motivation/polivation state).
 * 3. Detailed unaided building tallies per resource category (FP, goods, guild goods, units, coins, supplies)
 *    to remind players to Mass Self-Aid before collecting.
 *
 * Adheres strictly to:
 * - BigNumber precision rule (no native floats in arithmetic, half-up rounding for boosts).
 * - Modular architecture rule (< 600 lines, 0 DOM references).
 * - Debuggability by Design (createLogger).
 */

const BigNumber = require('bignumber.js');
const { toBigNumber } = require('../utils/bignumberUtils.js');
const { createLogger } = require('../../utils/logger.js');
const { getBuildingEra, getEraAcronym } = require('../utils/eraUtils.js');

const logger = createLogger('DailyProductionAidCalculator');

const {
  isEntityMotivatable,
  isEntityAided,
  extractEntityProductionData,
  requiresRoad,
  isStreetDisconnected,
} = require('./entityProductionParser.js');
const {
  recordUnaided,
  finalizeUnaidedList,
  recalculateAidStatsBoosts,
} = require('./aidStatsBoostCalculator.js');

function calculateDailyProductionAid({
  entities = [],
  metadataStore = null,
  CityEntityDefs = {},
  playerEra = 'SpaceAgeTitan',
  boosts = {},
  helper = null,
  ResourceDefs = [],
} = {}) {
  let maxBoostableFp = new BigNumber(0);
  let maxUnboostableFp = new BigNumber(0);
  let currentBoostableFp = new BigNumber(0);
  let currentUnboostableFp = new BigNumber(0);

  let maxBaseGoods = new BigNumber(0);
  let currentBaseGoods = new BigNumber(0);
  let maxBoostableGoods = new BigNumber(0);
  let maxUnboostableGoods = new BigNumber(0);
  let currentBoostableGoods = new BigNumber(0);
  let currentUnboostableGoods = new BigNumber(0);

  const maxBaseGoodsByEra = {};
  const maxBaseBoostableGoodsByEra = {};
  const currentBaseGoodsByEra = {};

  let maxBaseClanGoods = new BigNumber(0);
  let currentBaseClanGoods = new BigNumber(0);
  let maxBoostableClanGoods = new BigNumber(0);
  let currentBoostableClanGoods = new BigNumber(0);
  let maxUnboostableClanGoods = new BigNumber(0);
  let currentUnboostableClanGoods = new BigNumber(0);

  let maxUnits = new BigNumber(0);
  let currentUnits = new BigNumber(0);

  let maxCoins = new BigNumber(0);
  let currentCoins = new BigNumber(0);

  let maxSupplies = new BigNumber(0);
  let currentSupplies = new BigNumber(0);

  const maxFpBuildings = [];
  const maxGoodsList = {};
  const maxGoodsBuildings = [];
  const maxClanGoodsBuildings = [];

  const rawUnaidedMap = {
    fp: new Map(),
    goods: new Map(),
    clanGoods: new Map(),
    units: new Map(),
    coins: new Map(),
    supplies: new Map(),
  };

  const unaidedBuildingsList = [];

  const resourceDefMap = new Map();
  if (Array.isArray(ResourceDefs)) {
    for (const r of ResourceDefs) {
      if (r && r.id) resourceDefMap.set(r.id, r);
    }
  }

  for (const entity of entities) {
    if (!entity) continue;
    const eid = entity.cityentity_id || entity.id;
    if (!eid) continue;

    const meta =
      CityEntityDefs[eid] ||
      (metadataStore && typeof metadataStore.getEntity === 'function' ?
        metadataStore.getEntity(eid)
      : null);

    const bName =
      helper?.fEntityNameTrim ? helper.fEntityNameTrim(eid) : meta?.name || eid;

    const isGBForDisconnect =
      entity?.type === 'greatbuilding' ||
      meta?.type === 'greatbuilding' ||
      String(entity.cityentity_id || '').startsWith('X_');
    if (
      !isGBForDisconnect &&
      isStreetDisconnected(entity) &&
      requiresRoad(meta)
    ) {
      const bEraDisc = getBuildingEra(entity, playerEra);
      logger.debug(
        'per-building diff',
        String(eid),
        String(bEraDisc),
        'disconnected',
        'none',
        '0',
        'goods:1,clan:1,fp:1',
        '0',
        '0',
      );
      continue;
    }

    const isMotivatable = isEntityMotivatable(entity, meta);
    const isAided = isEntityAided(entity, meta);

    const maxProd = extractEntityProductionData(entity, meta, playerEra, {
      forceAided: true,
      helper,
      ResourceDefs,
      resourceDefMap,
    });

    const curProd = extractEntityProductionData(entity, meta, playerEra, {
      forceAided: false,
      helper,
      ResourceDefs,
      resourceDefMap,
    });

    const isFpBoostableMax =
      maxProd.boostSet ? maxProd.boostSet.fpBoostable : maxProd.isBoostable;
    const isGoodsBoostableMax =
      maxProd.boostSet ? maxProd.boostSet.goodsBoostable : true;
    const isClanBoostableMax =
      maxProd.boostSet ? maxProd.boostSet.clanBoostable : maxProd.isBoostable;

    if (isFpBoostableMax) {
      maxBoostableFp = maxBoostableFp.plus(maxProd.fp);
      currentBoostableFp = currentBoostableFp.plus(curProd.fp);
    } else {
      maxUnboostableFp = maxUnboostableFp.plus(maxProd.fp);
      currentUnboostableFp = currentUnboostableFp.plus(curProd.fp);
    }
    if (isGoodsBoostableMax) {
      maxBoostableGoods = maxBoostableGoods.plus(maxProd.goods);
      currentBoostableGoods = currentBoostableGoods.plus(curProd.goods);
    } else {
      maxUnboostableGoods = maxUnboostableGoods.plus(maxProd.goods);
      currentUnboostableGoods = currentUnboostableGoods.plus(curProd.goods);
    }
    if (isClanBoostableMax) {
      maxBoostableClanGoods = maxBoostableClanGoods.plus(maxProd.clanGoods);
      currentBoostableClanGoods = currentBoostableClanGoods.plus(
        curProd.clanGoods,
      );
    } else {
      maxUnboostableClanGoods = maxUnboostableClanGoods.plus(maxProd.clanGoods);
      currentUnboostableClanGoods = currentUnboostableClanGoods.plus(
        curProd.clanGoods,
      );
    }

    if (maxProd.goodsByEra) {
      for (const [eraKey, amtBn] of Object.entries(maxProd.goodsByEra)) {
        maxBaseGoodsByEra[eraKey] = (
          maxBaseGoodsByEra[eraKey] || new BigNumber(0)
        ).plus(amtBn);
        if (isGoodsBoostableMax) {
          maxBaseBoostableGoodsByEra[eraKey] = (
            maxBaseBoostableGoodsByEra[eraKey] || new BigNumber(0)
          ).plus(amtBn);
        }
      }
    }

    if (curProd.goodsByEra) {
      for (const [eraKey, amtBn] of Object.entries(curProd.goodsByEra)) {
        currentBaseGoodsByEra[eraKey] = (
          currentBaseGoodsByEra[eraKey] || new BigNumber(0)
        ).plus(amtBn);
      }
    }

    const bEraLog = getBuildingEra(entity, playerEra);
    const curSourceLog = String(curProd.source || maxProd.source || 'unknown');
    const curGoodsStr = (() => {
      const entries = Object.entries(curProd.goodsByEra || {});
      if (entries.length === 0) return 'none';
      return entries
        .map(([era, bn]) => {
          let acr = era;
          try {
            acr = getEraAcronym(era);
          } catch {}
          return `${acr}:${bn.toString()}`;
        })
        .join(', ');
    })();
    logger.debug(
      'per-building diff',
      String(eid),
      String(bEraLog),
      curSourceLog,
      curGoodsStr,
      curProd.clanGoods.toString(),
      `goods:${maxProd.boostSet?.goodsBoostable ? 1 : 0},clan:${maxProd.boostSet?.clanBoostable ? 1 : 0},fp:${maxProd.boostSet?.fpBoostable ? 1 : 0}`,
      maxProd.fp.toString(),
      curProd.fp.toString(),
    );

    if (maxProd.fp.gt(0)) {
      maxFpBuildings.push({
        id: eid,
        name: bName,
        fp: maxProd.fp.toNumber(),
        isBoostable: maxProd.isBoostable,
      });
    }

    maxBaseGoods = maxBaseGoods.plus(maxProd.goods);
    currentBaseGoods = currentBaseGoods.plus(curProd.goods);
    if (maxProd.goods.gt(0)) {
      maxGoodsBuildings.push({
        id: eid,
        name: bName,
        goods: maxProd.goods.toNumber(),
      });
      for (const [gKey, gAmt] of Object.entries(maxProd.goodsMap)) {
        maxGoodsList[gKey] = (
          maxGoodsList[gKey] instanceof BigNumber ?
            maxGoodsList[gKey]
          : toBigNumber(maxGoodsList[gKey] || 0)).plus(toBigNumber(gAmt));
      }
    }

    maxBaseClanGoods = maxBaseClanGoods.plus(maxProd.clanGoods);
    currentBaseClanGoods = currentBaseClanGoods.plus(curProd.clanGoods);
    if (maxProd.clanGoods.gt(0)) {
      maxClanGoodsBuildings.push({
        id: eid,
        name: bName,
        goods: maxProd.clanGoods.toNumber(),
        baseGoods: maxProd.clanGoods.toNumber(),
        isBoostable: maxProd.isBoostable,
      });
    }

    maxUnits = maxUnits.plus(maxProd.units);
    currentUnits = currentUnits.plus(curProd.units);

    maxCoins = maxCoins.plus(maxProd.coins);
    currentCoins = currentCoins.plus(curProd.coins);

    maxSupplies = maxSupplies.plus(maxProd.supplies);
    currentSupplies = currentSupplies.plus(curProd.supplies);

    if (isMotivatable && !isAided) {
      const diffs = {
        fp: maxProd.fp.minus(curProd.fp),
        goods: maxProd.goods.minus(curProd.goods),
        clanGoods: maxProd.clanGoods.minus(curProd.clanGoods),
        units: maxProd.units.minus(curProd.units),
        coins: maxProd.coins.minus(curProd.coins),
        supplies: maxProd.supplies.minus(curProd.supplies),
      };

      if (Object.values(diffs).some((d) => d.gt(0))) {
        unaidedBuildingsList.push({
          id: eid,
          name: bName,
          diffFp: diffs.fp.toNumber(),
          diffGoods: diffs.goods.toNumber(),
          diffClanGoods: diffs.clanGoods.toNumber(),
          diffUnits: diffs.units.toNumber(),
          diffCoins: diffs.coins.toNumber(),
          diffSupplies: diffs.supplies.toNumber(),
        });

        for (const [resKey, diffVal] of Object.entries(diffs)) {
          recordUnaided(rawUnaidedMap[resKey], bName, diffVal);
        }
      }
    }
  }

  const resKeys = ['fp', 'goods', 'clanGoods', 'units', 'coins', 'supplies'];
  const diff = {};
  const unaided = {};
  for (const k of resKeys) {
    diff[k] = new BigNumber(0);
    unaided[k] = finalizeUnaidedList(rawUnaidedMap[k]);
  }

  const aidStats = {
    max: {
      fp: new BigNumber(0),
      baseBoostableFp: maxBoostableFp,
      baseUnboostableFp: maxUnboostableFp,
      fpBoostAmount: new BigNumber(0),
      goods: new BigNumber(0),
      baseGoods: maxBaseGoods,
      baseBoostableGoods: maxBoostableGoods,
      baseUnboostableGoods: maxUnboostableGoods,
      goodsByEra: {},
      baseGoodsByEra: maxBaseGoodsByEra,
      baseBoostableGoodsByEra: maxBaseBoostableGoodsByEra,
      clanGoods: new BigNumber(0),
      baseClanGoods: maxBaseClanGoods,
      baseBoostableClanGoods: maxBoostableClanGoods,
      baseUnboostableClanGoods: maxUnboostableClanGoods,
      clanGoodsBoostAmount: new BigNumber(0),
      units: maxUnits,
      coins: new BigNumber(0),
      baseCoins: maxCoins,
      supplies: new BigNumber(0),
      baseSupplies: maxSupplies,
    },
    current: {
      fp: new BigNumber(0),
      baseBoostableFp: currentBoostableFp,
      baseUnboostableFp: currentUnboostableFp,
      fpBoostAmount: new BigNumber(0),
      goods: new BigNumber(0),
      baseGoods: currentBaseGoods,
      baseBoostableGoods: currentBoostableGoods,
      baseUnboostableGoods: currentUnboostableGoods,
      goodsByEra: {},
      baseGoodsByEra: currentBaseGoodsByEra,
      clanGoods: new BigNumber(0),
      baseClanGoods: currentBaseClanGoods,
      baseBoostableClanGoods: currentBoostableClanGoods,
      baseUnboostableClanGoods: currentUnboostableClanGoods,
      clanGoodsBoostAmount: new BigNumber(0),
      units: currentUnits,
      coins: new BigNumber(0),
      baseCoins: currentCoins,
      supplies: new BigNumber(0),
      baseSupplies: currentSupplies,
    },
    diff,
    unaided,
    unaidedBuildings: unaidedBuildingsList,
    maxFpBuildings,
    maxGoodsList,
    maxGoodsBuildings,
    maxClanGoodsBuildings,
  };

  return recalculateAidStatsBoosts(aidStats, boosts);
}

module.exports = {
  isEntityMotivatable,
  isEntityAided,
  extractEntityProductionData,
  calculateDailyProductionAid,
  recalculateAidStatsBoosts,
};
