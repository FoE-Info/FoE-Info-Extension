/**
 * entityProductionParser.js
 *
 * Extracts raw production data (FP, goods, clan goods, units, coins, supplies)
 * for a single city entity or Great Building under aided or unaided conditions.
 *
 * Adheres to:
 * - BigNumber precision rule (no native floats in arithmetic).
 * - Modular architecture rule (< 600 lines, 0 DOM references).
 */

const BigNumber = require('bignumber.js');
const { toBigNumber } = require('../utils/bignumberUtils.js');
const {
  getBuildingEra,
  getPreviousEra,
  getNextEra,
} = require('../utils/eraUtils.js');
const { createLogger } = require('../../utils/logger.js');
const {
  isEntityMotivatable,
  isEntityAided,
} = require('../entities/entityMotivation.js');
const {
  addPlayerResources,
  addGuildResources,
} = require('./productionResourceAccumulator.js');
const {
  parseEntityMetadataProduction,
} = require('./entityMetadataProductionParser.js');

const logger = createLogger('entityProductionParser');

function isStreetDisconnected(entity) {
  if (!entity) return false;
  if (entity.connected === 0 || entity.connected === false) return true;
  const st = entity.state;
  if (!st) return false;
  if (st.connected === 0 || st.connected === false) return true;
  if (st.__class__ === 'UnconnectedState') return true;
  return false;
}

function requiresRoad(meta) {
  if (!meta) return true;
  if (meta.components && typeof meta.components === 'object') {
    let hasAnyComponent = false;
    for (const comp of Object.values(meta.components)) {
      if (!comp || typeof comp !== 'object') continue;
      hasAnyComponent = true;
      const req =
        comp.streetConnectionRequirement || comp.street_connection_requirement;
      if (req) {
        if (typeof req.requiredLevel !== 'undefined')
          return req.requiredLevel > 0;
        return true;
      }
    }
    if (hasAnyComponent) {
      const legacyLevel =
        meta.requirements?.street_connection_level ??
        meta.street_connection_level;
      if (typeof legacyLevel !== 'undefined') return legacyLevel > 0;
      return false;
    }
  }
  if (
    meta.requirements &&
    typeof meta.requirements.street_connection_level !== 'undefined'
  ) {
    return meta.requirements.street_connection_level > 0;
  }
  if (typeof meta.street_connection_level !== 'undefined') {
    return meta.street_connection_level > 0;
  }
  if (meta.streetConnectionRequirement) {
    const req = meta.streetConnectionRequirement;
    if (typeof req.requiredLevel !== 'undefined') return req.requiredLevel > 0;
    return true;
  }
  return true;
}

function applyLiveGenericReward(
  p,
  lookup,
  result,
  bEra,
  prevEra,
  nextEra,
  rMap,
) {
  const rewardDef = lookup[p.reward.id] || p.reward;
  if (!rewardDef) return;
  if (
    rewardDef.type === 'goods' ||
    rewardDef.type === 'good' ||
    rewardDef.subType === 'goods' ||
    (rewardDef.icon && /good/.test(rewardDef.icon)) ||
    rewardDef.id?.includes('good')
  ) {
    const amt = toBigNumber(
      rewardDef.amount || rewardDef.totalAmount || p.reward.amount || 0,
    );
    let goodEra = bEra;
    const rId = rewardDef.id || p.reward.id || '';
    const resDef = rMap?.get(rId);
    if (resDef?.era) goodEra = resDef.era;
    else if (rId.includes('previous') || rewardDef.icon?.includes('previous'))
      goodEra = prevEra;
    else if (
      rId.includes('next') ||
      rewardDef.icon === 'next_age_goods' ||
      rewardDef.icon?.includes('next')
    )
      goodEra = nextEra;
    result.goods = result.goods.plus(amt);
    const gKey = rId || 'generic_good';
    result.goodsMap[gKey] = (
      result.goodsMap[gKey] ?
        toBigNumber(result.goodsMap[gKey])
      : new BigNumber(0)).plus(amt);
    if (goodEra && result.goodsByEra) {
      result.goodsByEra[goodEra] = (
        result.goodsByEra[goodEra] || new BigNumber(0)
      ).plus(amt);
    }
  } else if (rewardDef.subType === 'strategy_points') {
    result.fp = result.fp.plus(toBigNumber(rewardDef.amount || 0));
  } else if (rewardDef.type === 'unit') {
    result.units = result.units.plus(toBigNumber(rewardDef.amount || 1));
  }
}

function extractEntityProductionData(
  entity,
  meta,
  targetEra,
  { forceAided = false, ResourceDefs = [], resourceDefMap = null } = {},
) {
  const isGB =
    entity?.type === 'greatbuilding' ||
    meta?.type === 'greatbuilding' ||
    String(entity?.cityentity_id || '').startsWith('X_');

  let rMap = resourceDefMap;
  if (!rMap && Array.isArray(ResourceDefs) && ResourceDefs.length > 0) {
    rMap = new Map();
    for (const r of ResourceDefs) {
      if (r && r.id) rMap.set(r.id, r);
    }
  }

  const bEra = getBuildingEra(entity, targetEra);
  const prevEra = getPreviousEra(bEra) || getPreviousEra(targetEra);
  const nextEra = getNextEra(bEra) || getNextEra(targetEra);

  const result = {
    fp: new BigNumber(0),
    goods: new BigNumber(0),
    clanGoods: new BigNumber(0),
    units: new BigNumber(0),
    coins: new BigNumber(0),
    supplies: new BigNumber(0),
    isBoostable: !isGB,
    isGoodsBoostable: true,
    isClanBoostable: !isGB,
    boostSet: {
      goodsBoostable: true,
      clanBoostable: !isGB,
      fpBoostable: !isGB,
    },
    goodsMap: {},
    goodsByEra: {},
  };

  const isMotivatable = !isGB && isEntityMotivatable(entity, meta);
  const isAided = isGB || isEntityAided(entity, meta);
  const effectiveAided = forceAided || isAided;

  if (!isGB && isStreetDisconnected(entity) && requiresRoad(meta)) {
    result.source = 'disconnected';
    logger.debug(
      'per-building diff',
      String(entity.cityentity_id || entity.id || ''),
      String(bEra),
      'disconnected',
      'none',
      '0',
      'goods:1,clan:1,fp:1',
    );
    return result;
  }

  // 1. Great Buildings
  if (isGB) {
    const curProduct = entity?.state?.current_product;
    if (curProduct) {
      const res = curProduct.product?.resources;
      if (res) {
        addPlayerResources(
          res,
          result,
          1,
          effectiveAided,
          false,
          bEra,
          prevEra,
          nextEra,
          rMap,
        );
      }
      addGuildResources(curProduct.guildProduct?.resources, result);
      if (curProduct.name === 'clan_goods' || curProduct.goods) {
        const gList =
          Array.isArray(curProduct.goods) ? curProduct.goods
          : curProduct.goods ? [curProduct.goods]
          : [];
        for (const g of gList) {
          if (g?.value) {
            result.clanGoods = result.clanGoods.plus(toBigNumber(g.value));
          }
        }
        if (typeof curProduct.amount === 'number') {
          result.clanGoods = result.clanGoods.plus(
            toBigNumber(curProduct.amount),
          );
        }
      }
      if (
        curProduct.name === 'penal_unit' ||
        curProduct.asset_name === 'penal_unit'
      ) {
        result.units = result.units.plus(toBigNumber(curProduct.amount || 0));
      }
    }

    if (
      entity?.bonus?.type === 'strategy_points' &&
      entity.bonus.value != null
    ) {
      result.fp = result.fp.plus(toBigNumber(entity.bonus.value));
    }
    result.source = 'live-gb-current_product';
    return result;
  }

  // 2. CURRENT path – live collection payload at face value
  if (!forceAided) {
    const hasLiveGeneric =
      Array.isArray(entity?.state?.productionOption?.products) &&
      entity.state.productionOption.products.length > 0;
    const hasLiveSpecial = Boolean(
      entity?.state?.current_product?.product?.resources ||
      entity?.state?.current_product?.guildProduct?.resources ||
      entity?.state?.current_product?.guildProduct ||
      (entity?.state?.current_product?.name === 'penal_unit' &&
        entity?.state?.current_product?.amount != null),
    );

    if (hasLiveGeneric || hasLiveSpecial) {
      const source =
        hasLiveGeneric ? 'live-productionOption' : 'live-current_product';
      const shouldSkipGoodsLive = isMotivatable && !effectiveAided;

      if (hasLiveGeneric) {
        const pList = entity.state.productionOption.products;
        let lookup = {};
        if (meta) {
          const eraLookup =
            meta.components?.[bEra]?.lookup?.rewards ||
            meta.components?.[targetEra]?.lookup?.rewards ||
            {};
          const noAgeLookup = meta.components?.NoAge?.lookup?.rewards || {};
          const allAgeLookup = meta.components?.AllAge?.lookup?.rewards || {};
          lookup = { ...allAgeLookup, ...noAgeLookup, ...eraLookup };
        }
        for (const p of pList) {
          if (!p) continue;
          if (p.onlyWhenMotivated === true && !effectiveAided) continue;
          if (
            shouldSkipGoodsLive &&
            p.type === 'resources' &&
            p.playerResources?.resources
          ) {
            const hasGoods = Object.keys(p.playerResources.resources).some(
              (k) =>
                k !== 'money' &&
                k !== 'supplies' &&
                k !== 'strategy_points' &&
                k !== 'medals' &&
                !k.includes('clan_power'),
            );
            if (hasGoods) continue;
          }
          if (p.type === 'resources' && p.playerResources?.resources) {
            addPlayerResources(
              p.playerResources.resources,
              result,
              1,
              effectiveAided,
              isMotivatable,
              bEra,
              prevEra,
              nextEra,
              rMap,
            );
          } else if (
            p.type === 'guildResources' &&
            p.guildResources?.resources
          ) {
            addGuildResources(p.guildResources.resources, result);
          } else if (p.type === 'unit') {
            const amt = p.amount ?? p.unit?.amount ?? 1;
            result.units = result.units.plus(toBigNumber(amt));
          } else if (p.type === 'genericReward' && p.reward) {
            applyLiveGenericReward(
              p,
              lookup,
              result,
              bEra,
              prevEra,
              nextEra,
              rMap,
            );
          } else if (p.type === 'random') {
            continue;
          }
        }
      } else if (hasLiveSpecial) {
        const curProd = entity.state.current_product;
        if (curProd?.guildProduct?.resources) {
          addGuildResources(curProd.guildProduct.resources, result);
        }
        if (curProd?.clan_power) {
          addGuildResources({ clan_power: curProd.clan_power }, result);
        }
        if (curProd?.product?.resources && !shouldSkipGoodsLive) {
          addPlayerResources(
            curProd.product.resources,
            result,
            1,
            effectiveAided,
            isMotivatable,
            bEra,
            prevEra,
            nextEra,
            rMap,
          );
        }
        if (
          curProd?.name === 'penal_unit' ||
          curProd?.asset_name === 'penal_unit'
        ) {
          result.units = result.units.plus(toBigNumber(curProd.amount || 0));
        }
        if (effectiveAided && Array.isArray(meta?.abilities)) {
          for (const a of meta.abilities) {
            if (
              a.__class__ === 'RandomUnitOfAgeWhenMotivatedAbility' &&
              a.amount
            ) {
              result.units = result.units.plus(toBigNumber(a.amount));
            }
          }
        }
      }
      result.source = source;
      return result;
    }

    if (meta) {
      parseEntityMetadataProduction({
        entity,
        meta,
        result,
        bEra,
        targetEra,
        prevEra,
        nextEra,
        effectiveAided,
        isMotivatable,
        rMap,
      });
      result.source = 'definition-fallback-current';
      return result;
    }
  }

  // 3. Definition path (max or fallback) – uses entity metadata
  if (meta) {
    parseEntityMetadataProduction({
      entity,
      meta,
      result,
      bEra,
      targetEra,
      prevEra,
      nextEra,
      effectiveAided,
      isMotivatable,
      rMap,
    });
  } else {
    const curProduct = entity?.state?.current_product;
    const prodOption = entity?.state?.productionOption;
    if (curProduct?.product?.resources) {
      addPlayerResources(
        curProduct.product.resources,
        result,
        1,
        false,
        false,
        bEra,
        prevEra,
        nextEra,
        rMap,
      );
    }
    if (prodOption?.products) {
      const pList =
        Array.isArray(prodOption.products) ? prodOption.products : [];
      for (const p of pList) {
        if (p.playerResources?.resources) {
          addPlayerResources(
            p.playerResources.resources,
            result,
            1,
            false,
            false,
            bEra,
            prevEra,
            nextEra,
            rMap,
          );
        }
      }
    }
  }

  result.source = forceAided ? 'definition-max' : 'definition-current';
  logger.debug('extractEntityProductionData completed', {
    entityId: entity?.cityentity_id,
    isGB,
    effectiveAided,
    source: result.source,
    fp: result.fp.toString(),
    goods: result.goods.toString(),
    clanGoods: result.clanGoods.toString(),
    units: result.units.toString(),
  });

  return result;
}

module.exports = {
  isEntityMotivatable,
  isEntityAided,
  extractEntityProductionData,
  addPlayerResources,
  addGuildResources,
  requiresRoad,
  isStreetDisconnected,
};
