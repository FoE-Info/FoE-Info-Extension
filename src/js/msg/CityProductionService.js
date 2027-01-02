/**
 * CityProductionService.js
 *
 * City production RPC service rendering harvest rewards and units.
 * Handles CityProductionService.pickupProduction.
 *
 * Resource carriers handled:
 * - `state.current_product.product.resources` — the finished daily product;
 * - `state.productionOption.products[].playerResources.resources` — the
 *   delivered roll (QI money, GB medals);
 * - `state.productionOption.products[].reward` / `.rewards` — GenericReward
 *   envelopes (event building FP and Blue Galaxy `double_collection` copies);
 * - entity-level `bonus` / `bonuses[]` `double_collection` objects carrying a
 *   payout envelope or FP descriptor value.
 * Bonus-carrier rewards publish under `cityProductionGalaxy` ("Blue Galaxy (x2)").
 */

const { isLootPayload, publishRewards } = require('./rewardPayloads.js');

const DOUBLE_COLLECTION = 'double_collection';

let logger = null;
try {
  const { createLogger } = require('../utils/logger.js');
  logger = createLogger('CityProductionService');
} catch {
  logger = {
    debug: () => {},
    info: () => {},
    warn: () => {},
    error: () => {},
  };
}

let blueGalaxyState = { updateEntity: () => {} };
try {
  ({ blueGalaxyState } = require('../state/CityDomainState.js'));
} catch {}

let rewardStatePkg = {};
try {
  rewardStatePkg = require('../state/RewardState.js');
} catch {}
const rewardState =
  rewardStatePkg.rewardState || rewardStatePkg.default || rewardStatePkg;

let fTitleCase = (val) => val;
try {
  ({ fTitleCase } = require('../utils/formatters.js'));
} catch {}

let showOptions = {};
try {
  const showOpt = require('../state/showOptions.mjs');
  showOptions = showOpt.showOptions || showOpt;
} catch {}

let MilitaryDefs = {};
try {
  const statePkg = require('../state/state.mjs');
  MilitaryDefs = statePkg.MilitaryDefs || {};
} catch {}

const { messageDispatcher } = require('../protocol/MessageDispatcher.js');

/**
 * Pure Quantum Incursions production detection (`W_GuildRaids*`/`H_GuildRaids*`
 * entities, `*_guild_raids*` production assets, and `guild_raids_*` resource keys).
 * @param {Object} entity updated city-map entity
 * @param {string} [resourceKey] resource subType being emitted
 * @returns {boolean}
 */
function isQiProduction(entity, resourceKey) {
  const cityentityId = entity?.cityentity_id;
  if (typeof cityentityId === 'string' && cityentityId.includes('GuildRaids'))
    return true;
  const asset = entity?.state?.productionOption?.asset;
  if (typeof asset === 'string' && asset.includes('guild_raids')) return true;
  if (typeof resourceKey === 'string' && resourceKey.startsWith('guild_raids_'))
    return true;
  return false;
}

function cityProductionSource(entity, resourceKey) {
  return isQiProduction(entity, resourceKey) ? 'cityProductionQI' : (
      'cityProductionCity'
    );
}

function isDoubleCollectionCarrier(entry) {
  if (!entry || typeof entry !== 'object') return false;
  if (entry.type === DOUBLE_COLLECTION) return true;
  return Array.isArray(entry.flags) && entry.flags.includes(DOUBLE_COLLECTION);
}

function rewardProductPayloads(element) {
  const out = [];
  const pushList = (list) => {
    for (const item of list) if (isLootPayload(item)) out.push(item);
  };
  const reward = element?.reward;
  if (Array.isArray(reward)) pushList(reward);
  else if (reward && typeof reward === 'object') {
    if (Array.isArray(reward.rewards)) pushList(reward.rewards);
    else if (isLootPayload(reward)) out.push(reward);
  }
  if (Array.isArray(element?.rewards)) pushList(element.rewards);
  return out;
}

function galaxyBonusRewards(entity) {
  const carriers = [
    entity?.bonus,
    ...(Array.isArray(entity?.bonuses) ? entity.bonuses : []),
  ].filter((entry) => entry && typeof entry === 'object');
  const out = [];
  for (const carrier of carriers) {
    if (carrier.type !== DOUBLE_COLLECTION) continue;
    const explicit = rewardProductPayloads(carrier);
    if (explicit.length) {
      out.push(...explicit);
      continue;
    }
    const fp = Number(carrier.value);
    if (Number.isFinite(fp) && fp > 0)
      out.push({ type: 'resource', subType: 'strategy_points', amount: fp });
  }
  return out;
}

function publishGalaxyBonusRewards(entity, rewardsEnabled) {
  if (!rewardsEnabled || typeof rewardState?.setReward !== 'function') return 0;
  const rewards = galaxyBonusRewards(entity);
  if (!rewards.length) return 0;
  publishRewards(rewards, rewardState, 'cityProductionGalaxy');
  return rewards.length;
}

function pickupProduction(msg) {
  const resp = msg?.responseData;
  if (!resp) return;

  const rewardsEnabled = showOptions.showRewards;

  if (Array.isArray(resp.militaryProducts) && resp.militaryProducts.length) {
    resp.militaryProducts.forEach((unit) => {
      if (!unit) return;
      const unitId = unit.unitTypeId;
      const name =
        (unitId && MilitaryDefs[unitId]?.name) ||
        (unitId ? fTitleCase(unitId) : '') ||
        'Unknown Unit';
      logger.debug('Military unit pickup:', unitId, name);
      if (rewardsEnabled && typeof rewardState?.setReward === 'function') {
        rewardState.setReward({
          source: 'cityProductionArmy',
          payload: { name, amount: 1, type: 'unit' },
        });
      }
    });
  }

  if (Array.isArray(resp.updatedEntities) && resp.updatedEntities.length) {
    let galaxyCopies = 0;
    resp.updatedEntities.forEach((reward) => {
      if (!reward) return;
      blueGalaxyState.updateEntity(reward);

      const resources = reward.state?.current_product?.product?.resources;
      if (resources && typeof resources === 'object') {
        Object.keys(resources).forEach((resource) => {
          const amt = Number(resources[resource]) || 0;
          if (
            amt &&
            rewardsEnabled &&
            typeof rewardState?.setReward === 'function'
          ) {
            rewardState.setReward({
              source: cityProductionSource(reward, resource),
              payload: { subType: resource, type: 'resource', amount: amt },
            });
          }
        });
      }

      if (reward.state?.productionOption?.products) {
        const prodList =
          Array.isArray(reward.state.productionOption.products) ?
            reward.state.productionOption.products
          : reward.state.productionOption.products.array || [];

        prodList.forEach((element) => {
          if (!element || typeof element !== 'object') return;
          const playerRes = element.playerResources?.resources;
          if (playerRes && typeof playerRes === 'object') {
            Object.keys(playerRes).forEach((resource) => {
              const resQty =
                playerRes[resource] ??
                reward.state?.current_product?.product?.resources?.[resource] ??
                0;
              if (
                resQty &&
                rewardsEnabled &&
                typeof rewardState?.setReward === 'function'
              ) {
                rewardState.setReward({
                  source: cityProductionSource(reward, resource),
                  payload: {
                    subType: resource,
                    type: 'resource',
                    amount: resQty,
                  },
                });
              }
            });
            return;
          }
          const rewards = rewardProductPayloads(element);
          if (!rewards.length || !rewardsEnabled) return;
          const source =
            isDoubleCollectionCarrier(element) ?
              'cityProductionGalaxy'
            : cityProductionSource(reward, rewards[0]?.subType);
          publishRewards(rewards, rewardState, source);
        });
      }

      galaxyCopies += publishGalaxyBonusRewards(reward, rewardsEnabled);
    });
    if (galaxyCopies)
      logger.debug('Galaxy double-collection copies routed:', galaxyCopies);
  }

  logger.debug('City production pickup routed through RewardState');
}

class CityProductionService {
  constructor() {
    this.pickupProduction = pickupProduction;
    this.register = this.register.bind(this);
  }

  register(dispatcher = messageDispatcher, options = {}) {
    if (!dispatcher || typeof dispatcher.register !== 'function') return this;
    const handler = options.pickupProduction || pickupProduction;
    dispatcher.register('CityProductionService', 'pickupProduction', handler);
    logger?.debug('CityProductionService registered pickupProduction');
    return this;
  }
}

const cityProductionService = new CityProductionService();

module.exports = {
  CityProductionService,
  cityProductionService,
  pickupProduction,
  isQiProduction,
  cityProductionSource,
  register: (dispatcher, options) =>
    cityProductionService.register(dispatcher, options),
};
module.exports.default = cityProductionService;
