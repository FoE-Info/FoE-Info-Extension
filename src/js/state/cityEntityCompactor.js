/**
 * cityEntityCompactor.js
 *
 * Projects Forge of Empires CityEntity / GenericCityEntity metadata down to
 * the fields consumed by FoE-Info calculators, registries, and UI panels.
 * Preserves all eras and is idempotent so repeated registration remains stable.
 */

const TOP_LEVEL_FIELDS = [
  'id',
  '__class__',
  'name',
  'asset_id',
  'type',
  'width',
  'length',
  'strategy_points_for_upgrade',
  'maxTier',
  'tier',
  'street_connection_level',
];

const KEPT_ABILITIES = new Set([
  'PolishableAbility',
  'MotivatableAbility',
  'RandomUnitOfAgeWhenMotivatedAbility',
  'AddResourcesToGuildTreasuryAbility',
  'BonusOnSetAdjacencyAbility',
  'ChainStartAbility',
  'ChainLinkAbility',
]);

const REWARD_FIELDS = [
  'id',
  'type',
  'subType',
  'icon',
  'amount',
  'totalAmount',
];
const INNER_REWARD_FIELDS = ['id', 'type', 'subType', 'amount'];
const LEVEL_FIELDS = ['id', 'asset_id', 'name', 'produced_money'];

function projectBoost(boost, allowUntyped = false) {
  if (!boost || typeof boost !== 'object' || boost.value == null) return null;
  if (!allowUntyped && !boost.type) return null;
  const out = {};
  if (boost.type !== undefined) out.type = boost.type;
  out.value = boost.value;
  const feat = boost.targetedFeature || boost.feature;
  if (feat && feat !== 'all') out.targetedFeature = feat;
  return out;
}

function isUnitOrGoodsReward(reward) {
  if (!reward || typeof reward !== 'object') return false;
  return (
    reward.type === 'unit' ||
    reward.type === 'goods' ||
    reward.type === 'good' ||
    reward.subType === 'goods'
  );
}

function isUsefulReward(reward) {
  if (!reward || typeof reward !== 'object') return false;
  if (isUnitOrGoodsReward(reward)) return true;
  if (reward.subType === 'strategy_points') return true;
  if (reward.icon && /good|military/.test(reward.icon)) return true;
  if (reward.id && /unit/.test(reward.id)) return true;
  if (reward.type === 'chest') {
    if (
      reward.id?.includes('genb_random_') &&
      !reward.id?.includes('fragment')
    ) {
      return true;
    }
    if (
      reward.id?.includes('unit_chest') ||
      reward.name?.toLowerCase().includes('unit')
    ) {
      return true;
    }
    if (Array.isArray(reward.possible_rewards)) {
      return reward.possible_rewards.some((pr) =>
        isUnitOrGoodsReward(pr?.reward),
      );
    }
  }
  return false;
}

function projectReward(reward) {
  const out = {};
  for (const key of REWARD_FIELDS) {
    if (reward[key] !== undefined) out[key] = reward[key];
  }
  if (
    reward.type === 'chest' &&
    reward.name &&
    reward.name.toLowerCase().includes('unit')
  ) {
    out.name = reward.name;
  }
  if (Array.isArray(reward.possible_rewards)) {
    const origLen = reward.possible_rewards.length;
    const projected = [];
    for (const pr of reward.possible_rewards) {
      const inner = pr?.reward;
      if (!isUnitOrGoodsReward(inner)) continue;
      const po = {};
      if (pr.dropChance !== undefined) po.dropChance = pr.dropChance;
      else if (pr.drop_chance !== undefined) po.drop_chance = pr.drop_chance;
      else if (origLen > 0) po.dropChance = 1 / origLen;
      const ro = {};
      for (const key of INNER_REWARD_FIELDS) {
        if (inner[key] !== undefined) ro[key] = inner[key];
      }
      po.reward = ro;
      projected.push(po);
    }
    if (projected.length) out.possible_rewards = projected;
  }
  return out;
}

function projectProduct(product, usefulRewardIds) {
  if (!product || typeof product !== 'object') return null;

  if (product.type === 'genericReward') {
    const rewardId = product.reward?.id || '';
    if (!usefulRewardIds.has(rewardId) && !rewardId.includes('unit')) {
      return null;
    }
    const out = { type: 'genericReward' };
    if (product.onlyWhenMotivated === true) out.onlyWhenMotivated = true;
    const r = {};
    if (product.reward?.id !== undefined) r.id = product.reward.id;
    if (product.reward?.amount !== undefined) r.amount = product.reward.amount;
    if (product.reward?.totalAmount !== undefined) {
      r.totalAmount = product.reward.totalAmount;
    }
    out.reward = r;
    return out;
  }

  if (product.type === 'random') {
    const list = [];
    for (const rp of product.products || []) {
      const inner = rp?.product || rp;
      const projected = projectProduct(inner, usefulRewardIds);
      if (!projected) continue;
      const ro = {};
      if (rp?.dropChance !== undefined) ro.dropChance = rp.dropChance;
      ro.product = projected;
      list.push(ro);
    }
    if (!list.length) return null;
    const out = { type: 'random', products: list };
    if (product.onlyWhenMotivated === true) out.onlyWhenMotivated = true;
    return out;
  }

  const out = {};
  if (product.type !== undefined) out.type = product.type;
  if (product.onlyWhenMotivated === true) out.onlyWhenMotivated = true;
  if (product.playerResources?.resources) {
    out.playerResources = { resources: product.playerResources.resources };
  }
  if (product.guildResources?.resources) {
    out.guildResources = { resources: product.guildResources.resources };
  }
  if (product.guildProduct?.resources) {
    out.guildProduct = { resources: product.guildProduct.resources };
  }
  if (product.type === 'guildResources' && product.resources) {
    out.resources = product.resources;
  }
  if (product.amount !== undefined) out.amount = product.amount;
  if (product.unit?.amount !== undefined) {
    out.unit = { amount: product.unit.amount };
  }
  return Object.keys(out).length ? out : null;
}

function projectEraResourceMap(eraMap) {
  if (!eraMap || typeof eraMap !== 'object') return null;
  const out = {};
  for (const [era, val] of Object.entries(eraMap)) {
    if (val?.resources) out[era] = { resources: val.resources };
  }
  return Object.keys(out).length ? out : null;
}

function projectEraBoostMap(eraMap) {
  if (!eraMap || typeof eraMap !== 'object') return null;
  const out = {};
  for (const [era, val] of Object.entries(eraMap)) {
    const pb = projectBoost(val);
    if (pb) out[era] = pb;
  }
  return Object.keys(out).length ? out : null;
}

function compactAbilities(abilities) {
  const out = [];
  for (const ab of abilities) {
    if (!ab || typeof ab !== 'object') continue;
    if (
      !KEPT_ABILITIES.has(ab.__class__) &&
      !ab.additionalResources &&
      !Array.isArray(ab.boostHints) &&
      !ab.setId
    ) {
      continue;
    }
    const ao = {};
    if (ab.__class__ !== undefined) ao.__class__ = ab.__class__;
    if (ab.amount !== undefined) ao.amount = ab.amount;
    if (ab.setId !== undefined) ao.setId = ab.setId;
    if (ab.chainId !== undefined) ao.chainId = ab.chainId;

    const addRes = projectEraResourceMap(ab.additionalResources);
    if (addRes) ao.additionalResources = addRes;

    if (Array.isArray(ab.boostHints)) {
      const hints = [];
      for (const bh of ab.boostHints) {
        const eraMap = projectEraBoostMap(bh?.boostHintEraMap);
        if (eraMap) hints.push({ boostHintEraMap: eraMap });
      }
      if (hints.length) ao.boostHints = hints;
    }

    if (
      Array.isArray(ab.bonuses) &&
      (ab.__class__ === 'BonusOnSetAdjacencyAbility' ||
        ab.__class__ === 'ChainLinkAbility' ||
        ab.setId)
    ) {
      ao.bonuses = ab.bonuses.map((bonus) => {
        const bo = {};
        const rev = projectEraResourceMap(bonus?.revenue);
        if (rev) bo.revenue = rev;
        const boost = projectEraBoostMap(bonus?.boost);
        if (boost) bo.boost = boost;
        return bo;
      });
    }
    out.push(ao);
  }
  return out;
}

function compactComponents(components) {
  const anyEraUsefulIds = new Set();
  for (const comp of Object.values(components)) {
    const rewards = comp?.lookup?.rewards;
    if (!rewards || typeof rewards !== 'object') continue;
    for (const [rk, rv] of Object.entries(rewards)) {
      if (isUsefulReward(rv)) anyEraUsefulIds.add(rk);
    }
  }

  const out = {};
  for (const [era, comp] of Object.entries(components)) {
    if (!comp || typeof comp !== 'object') continue;
    const co = {};

    if (era === 'AllAge' && comp.socialInteraction !== undefined) {
      co.socialInteraction =
        comp.socialInteraction?.interactionType !== undefined ?
          { interactionType: comp.socialInteraction.interactionType }
        : {};
    }

    const streetReq =
      comp.streetConnectionRequirement || comp.street_connection_requirement;
    if (streetReq && typeof streetReq === 'object') {
      co.streetConnectionRequirement =
        streetReq.requiredLevel !== undefined ?
          { requiredLevel: streetReq.requiredLevel }
        : {};
    }

    if (Array.isArray(comp.boosts?.boosts) && comp.boosts.boosts.length) {
      const boosts = comp.boosts.boosts
        .map((b) => projectBoost(b))
        .filter(Boolean);
      if (boosts.length) co.boosts = { boosts };
    }

    if (Array.isArray(comp.set_bonuses) && comp.set_bonuses.length) {
      co.set_bonuses = comp.set_bonuses.map((sb) =>
        Array.isArray(sb?.boosts?.boosts) ?
          {
            boosts: {
              boosts: sb.boosts.boosts
                .map((b) => projectBoost(b))
                .filter(Boolean),
            },
          }
        : {},
      );
    }

    if (comp.lookup?.rewards && typeof comp.lookup.rewards === 'object') {
      const rewards = {};
      for (const [rk, rv] of Object.entries(comp.lookup.rewards)) {
        if (isUsefulReward(rv)) rewards[rk] = projectReward(rv);
      }
      if (Object.keys(rewards).length) co.lookup = { rewards };
    }

    if (
      Array.isArray(comp.production?.options) &&
      comp.production.options.length
    ) {
      co.production = {
        options: comp.production.options.map((opt) => {
          const oo = {};
          if (opt?.time !== undefined) oo.time = opt.time;
          const list = opt?.products || opt?.array;
          if (Array.isArray(list)) {
            oo.products = list
              .map((p) => projectProduct(p, anyEraUsefulIds))
              .filter(Boolean);
          }
          return oo;
        }),
      };
    }

    if (Object.keys(co).length) out[era] = co;
  }
  return out;
}

function compactCityEntityMetadata(entity) {
  if (!entity || typeof entity !== 'object') return entity;
  const out = {};

  for (const key of TOP_LEVEL_FIELDS) {
    if (entity[key] !== undefined) out[key] = entity[key];
  }

  if (entity.requirements?.street_connection_level !== undefined) {
    out.requirements = {
      street_connection_level: entity.requirements.street_connection_level,
    };
  }
  if (
    entity.streetConnectionRequirement &&
    typeof entity.streetConnectionRequirement === 'object'
  ) {
    out.streetConnectionRequirement =
      entity.streetConnectionRequirement.requiredLevel !== undefined ?
        { requiredLevel: entity.streetConnectionRequirement.requiredLevel }
      : {};
  }

  if (entity.passive_bonus?.type !== undefined) {
    out.passive_bonus = { type: entity.passive_bonus.type };
  }

  if (Array.isArray(entity.bonuses)) {
    const bonuses = entity.bonuses
      .map((b) => {
        const bo = {};
        if (b?.type !== undefined) bo.type = b.type;
        if (b?.tier !== undefined) bo.tier = b.tier;
        return bo;
      })
      .filter((b) => Object.keys(b).length > 0);
    if (bonuses.length) out.bonuses = bonuses;
  }

  if (Array.isArray(entity.entity_levels)) {
    out.entity_levels = entity.entity_levels.map((lvl) => {
      if (!lvl || typeof lvl !== 'object') return lvl;
      const lo = {};
      for (const key of LEVEL_FIELDS) {
        if (lvl[key] !== undefined) lo[key] = lvl[key];
      }
      if (Array.isArray(lvl.production_values)) {
        lo.production_values = lvl.production_values.map((pv) => ({
          type: pv?.type,
          value: pv?.value,
        }));
      }
      if (Array.isArray(lvl.bonuses)) {
        lo.bonuses = lvl.bonuses
          .map((b) => projectBoost(b, true))
          .filter(Boolean);
      }
      return lo;
    });
  }

  if (Array.isArray(entity.abilities)) {
    const abilities = compactAbilities(entity.abilities);
    if (abilities.length) out.abilities = abilities;
  }

  if (entity.components && typeof entity.components === 'object') {
    const components = compactComponents(entity.components);
    if (Object.keys(components).length) out.components = components;
  }

  return out;
}

module.exports = {
  compactCityEntityMetadata,
};
