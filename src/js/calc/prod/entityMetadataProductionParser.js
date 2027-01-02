/**
 * entityMetadataProductionParser.js
 *
 * Extracts production values from entity metadata definitions:
 * - Production options and products (resources, generic rewards, units, drop chances)
 * - Entity level production values (coins, supplies, strategy points)
 * - Building abilities (treasury goods, random units, additional resources)
 *
 * Adheres strictly to:
 * - BigNumber precision rule (no native floats in arithmetic).
 * - Modular architecture rule (<= 250 lines, 0 DOM references).
 * - Debuggability by Design (createLogger).
 */

const { toBigNumber } = require('../utils/bignumberUtils.js');
const { createLogger } = require('../../utils/logger.js');
const {
  addPlayerResources,
  addGuildResources,
  applyGenericRewardToResult,
} = require('./productionResourceAccumulator.js');

const logger = createLogger('entityMetaProdParser');

function resolveProductionOption(prodComp, entity) {
  const options = prodComp?.options;
  if (!Array.isArray(options) || options.length === 0) return null;
  if (options.length === 1) return options[0];

  const stateClass = entity?.state?.__class__;
  const hasActiveProduction =
    stateClass === 'ProducingState' ||
    stateClass === 'ProductionFinishedState' ||
    Boolean(entity?.state?.current_product) ||
    Boolean(entity?.state?.productionOption);
  if (!hasActiveProduction) return null;

  const activeTime =
    entity?.state?.current_product?.production_time ??
    entity?.state?.productionOption?.time ??
    null;
  if (activeTime != null) {
    const matched = options.find((opt) => opt?.time === activeTime);
    if (matched) return matched;
  }
  return options[0];
}

function parseEntityMetadataProduction({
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
}) {
  if (!meta) return;

  const stateClass = entity?.state?.__class__;
  if (stateClass === 'IdleState') {
    return;
  }

  const noAgeComp = meta.components?.NoAge || null;
  const allAgeComp = meta.components?.AllAge || null;
  let eraComp = null;
  let selectedComponentKey = null;
  const candidates = [
    [bEra, meta.components?.[bEra]],
    [targetEra, meta.components?.[targetEra]],
    ['NoAge', noAgeComp],
    ['AllAge', allAgeComp],
  ];
  for (const [key, comp] of candidates) {
    if (comp) {
      eraComp = comp;
      selectedComponentKey = key;
      break;
    }
  }
  const prodComp =
    eraComp?.production ||
    noAgeComp?.production ||
    allAgeComp?.production ||
    null;
  const lookup =
    eraComp?.lookup?.rewards ||
    noAgeComp?.lookup?.rewards ||
    allAgeComp?.lookup?.rewards ||
    {};

  logger.debug('parseEntityMetadataProduction components resolved', {
    entityId: entity?.cityentity_id,
    bEra,
    targetEra,
    selectedComponentKey,
    prevEra,
    nextEra,
  });

  // 1. Production component options
  if (
    prodComp &&
    Array.isArray(prodComp.options) &&
    prodComp.options.length > 0
  ) {
    const activeOption = resolveProductionOption(prodComp, entity);
    if (!activeOption) return;
    const pList = activeOption.products || activeOption.array || [];
    for (const p of pList) {
      if (!p || (p.onlyWhenMotivated === true && !effectiveAided)) continue;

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
      } else if (p.type === 'guildResources') {
        addGuildResources(
          p.guildResources?.resources ||
            p.guildProduct?.resources ||
            p.resources,
          result,
        );
      } else if (p.type === 'unit') {
        result.units = result.units.plus(
          toBigNumber(p.amount || p.unit?.amount || 1),
        );
      } else if (p.type === 'genericReward') {
        applyGenericRewardToResult(
          lookup[p.reward?.id],
          result,
          1,
          bEra,
          prevEra,
          nextEra,
          rMap,
        );
      } else if (p.type === 'random') {
        for (const randP of p.products || []) {
          const chanceBn = toBigNumber(randP.dropChance ?? 1);
          const prod = randP.product || randP;
          if (prod?.type === 'genericReward') {
            applyGenericRewardToResult(
              lookup[prod.reward?.id],
              result,
              chanceBn,
              bEra,
              prevEra,
              nextEra,
              rMap,
            );
          } else if (
            prod?.type === 'resources' &&
            prod.playerResources?.resources
          ) {
            addPlayerResources(
              prod.playerResources.resources,
              result,
              chanceBn,
              effectiveAided,
              isMotivatable,
              bEra,
              prevEra,
              nextEra,
              rMap,
            );
          }
        }
      }
    }
  } else if (Array.isArray(meta.entity_levels)) {
    const lvl = meta.entity_levels[entity?.level ?? 0] || meta.entity_levels[0];
    for (const pv of lvl?.production_values || []) {
      if (!pv?.type || pv.value == null) continue;
      const val = toBigNumber(pv.value);
      if (pv.type === 'strategy_points') {
        result.fp = result.fp.plus(val);
      } else if (pv.type === 'money') {
        const doubled = effectiveAided && isMotivatable ? 2 : 1;
        result.coins = result.coins.plus(val.multipliedBy(doubled));
      } else if (pv.type === 'supplies') {
        const doubled = effectiveAided && isMotivatable ? 2 : 1;
        result.supplies = result.supplies.plus(val.multipliedBy(doubled));
      }
    }
    if (lvl?.produced_money) {
      const val = toBigNumber(lvl.produced_money);
      const doubled = effectiveAided && isMotivatable ? 2 : 1;
      result.coins = result.coins.plus(val.multipliedBy(doubled));
    }
  }

  // 2. Abilities (only when effectiveAided)
  if (effectiveAided && Array.isArray(meta.abilities)) {
    for (const a of meta.abilities) {
      if (!a) continue;
      if (a.__class__ === 'RandomUnitOfAgeWhenMotivatedAbility' && a.amount) {
        result.units = result.units.plus(toBigNumber(a.amount));
      }
      if (
        a.__class__ === 'AddResourcesToGuildTreasuryAbility' &&
        a.additionalResources
      ) {
        const erasToScan = [];
        const seen = new Set();
        for (const k of ['AllAge', 'NoAge', bEra, targetEra]) {
          if (k && !seen.has(k)) {
            erasToScan.push(k);
            seen.add(k);
          }
        }
        for (const k of erasToScan) {
          if (a.additionalResources[k]?.resources) {
            addGuildResources(a.additionalResources[k].resources, result);
          }
        }
      } else if (a.additionalResources) {
        const erasToScan = [];
        const seen = new Set();
        for (const k of ['AllAge', 'NoAge', bEra, targetEra]) {
          if (k && !seen.has(k)) {
            erasToScan.push(k);
            seen.add(k);
          }
        }
        for (const k of erasToScan) {
          if (a.additionalResources[k]?.resources) {
            addPlayerResources(
              a.additionalResources[k].resources,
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
        }
      }
    }
  }

  logger.debug('parseEntityMetadataProduction finished', {
    entityId: entity?.cityentity_id,
    fp: result.fp.toString(),
    goods: result.goods.toString(),
    clanGoods: result.clanGoods.toString(),
    units: result.units.toString(),
  });
}

module.exports = {
  parseEntityMetadataProduction,
};
