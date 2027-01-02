/**
 * GbDonationService.js
 *
 * Domain engine for Great Buildings donation helper, safe spot math,
 * options filtering (showGBInfo, showGBDonors, showDonation, showGBRewards),
 * and dynamic level extraction across RPC payloads.
 */

const { calculateSafeSpots } = require('../calc/GreatBuildingCalculator.js');
const BigNumber = require('bignumber.js');
const { rewardState } = require('../state/RewardState.js');
const { parseGreatBuildingReward } = require('./gbRewardPayloads.js');
const { gbDonationState } = require('../state/GreatBuildingDomainState.js');
const serviceDom = {
  findCityRewardsContainer: () => null,
};

function configurePresentation(callbacks = {}) {
  for (const key of Object.keys(serviceDom)) {
    if (typeof callbacks[key] === 'function') serviceDom[key] = callbacks[key];
  }
}

let showOptions = {};
if (typeof __webpack_require__ !== 'undefined') {
  try {
    const showOpt = require('../state/showOptions.mjs');
    showOptions = showOpt.showOptions || showOpt;
  } catch {
    // showOptions not available in all build configurations; defaults apply.
  }
}

function extractRankingData(msg, context) {
  if (Array.isArray(msg?.requestData)) return msg.requestData;
  if (Array.isArray(context)) return context;
  if (Array.isArray(context?.requestData)) return context.requestData;
  if (Array.isArray(context?.request?.requestData)) {
    return context.request.requestData;
  }
  if (context?.request?.postData) {
    let post = context.request.postData;
    if (typeof post === 'string') {
      try {
        post = JSON.parse(post);
      } catch {
        // Malformed post data; falls through to the array check below.
      }
    }
    if (Array.isArray(post)) return post;
    if (Array.isArray(post?.requestData)) return post.requestData;
  }
  return [];
}

function extractRankingParams(msg, data, context) {
  const tryExtract = (target) => {
    if (!target) return null;
    if (Array.isArray(target)) {
      if (
        target.length > 0 &&
        typeof target[0] !== 'object' &&
        target[0] !== null &&
        target[0] !== undefined
      ) {
        if (target.length >= 3) {
          const res = {
            entityId: target[0],
            playerId: target[1],
            level:
              typeof target[2] === 'number' ? target[2] : Number(target[2]),
          };
          if (target.length >= 4 && target[3] !== undefined) {
            res.contribution =
              typeof target[3] === 'number' ?
                target[3]
              : Number(target[3]) || 0;
          }
          return res;
        }
        if (target.length === 2) {
          return { entityId: target[0], playerId: target[1], level: undefined };
        }
        if (target.length === 1) {
          return { entityId: target[0], playerId: undefined, level: undefined };
        }
      }
    } else if (typeof target === 'object') {
      const entityId = target.entity_id || target.entityId || target.id;
      const playerId = target.player_id ?? target.playerId;
      const level =
        target.level !== undefined ? Number(target.level) : undefined;
      const contribution =
        target.contribution !== undefined ?
          Number(target.contribution)
        : undefined;
      if (
        entityId !== undefined ||
        playerId !== undefined ||
        level !== undefined ||
        contribution !== undefined
      ) {
        const res = { entityId, playerId, level };
        if (contribution !== undefined) res.contribution = contribution;
        return res;
      }
    }
    return null;
  };

  const sources = [
    msg?.requestData,
    context?.requestData,
    data,
    context?.request?.requestData,
  ];

  for (const src of sources) {
    const res = tryExtract(src);
    if (res) return res;
    if (Array.isArray(src)) {
      for (const item of src) {
        const sub = tryExtract(item?.requestData || item);
        if (sub) return sub;
      }
    }
  }

  if (context?.request?.postData) {
    let post = context.request.postData;
    if (typeof post === 'string') {
      try {
        post = JSON.parse(post);
      } catch {
        post = null;
      }
    }
    if (Array.isArray(post)) {
      for (const item of post) {
        const res = tryExtract(item?.requestData || item);
        if (res) return res;
      }
    } else if (post && typeof post === 'object') {
      const res = tryExtract(post?.requestData || post);
      if (res) return res;
    }
  }

  if (msg?.responseData?.level !== undefined) {
    return { level: Number(msg.responseData.level) };
  }
  if (msg?.level !== undefined) {
    return { level: Number(msg.level) };
  }

  return null;
}

function extractRankingLevel(msg, data, context) {
  const params = extractRankingParams(msg, data, context);
  return params?.level;
}

function getSelfContribution(rankings = [], viewerId) {
  if (!Array.isArray(rankings) || rankings.length === 0) return 0;
  const selfRow = rankings.find(
    (r) =>
      r?.player?.is_self === true ||
      (viewerId !== undefined &&
        viewerId !== null &&
        r?.player?.player_id === viewerId),
  );
  const fp = Number(selfRow?.forge_points);
  return Number.isFinite(fp) && fp > 0 ? fp : 0;
}

function syncGbSelected(gbSelected, data) {
  if (!gbSelected || !data || typeof data !== 'object') return;
  const incomingId = data.id ?? data.entity_id;
  const selectedId = gbSelected.id ?? gbSelected.entity_id;
  const incomingPlayer =
    data.player_id ?? data.player?.player_id ?? data.player;
  const selectedPlayer = gbSelected.player?.player_id ?? gbSelected.player;
  if (
    (incomingId != null && selectedId && incomingId != selectedId) ||
    (incomingPlayer != null &&
      selectedPlayer != null &&
      incomingPlayer != selectedPlayer)
  ) {
    gbSelected.currentTier = undefined;
    gbSelected.currentTierDerived = undefined;
  }
  if (data.currentTier !== undefined) {
    gbSelected.currentTier = data.currentTier;
    gbSelected.currentTierDerived = data.currentTierDerived === true;
  }
  if (data.id !== undefined) gbSelected.id = data.id;
  if (data.entity_id !== undefined) gbSelected.entity_id = data.entity_id;
  if (data.cityentity_id !== undefined)
    gbSelected.cityentity_id = data.cityentity_id;
  if (data.player !== undefined && data.player !== null)
    gbSelected.player = data.player;
  else if (data.player_id !== undefined && data.player_id !== null)
    gbSelected.player = data.player_id;
  if (data.level !== undefined) gbSelected.level = Number(data.level);
  if (data.max_level !== undefined)
    gbSelected.max_level = Number(data.max_level);
  if (data.current_progress !== undefined)
    gbSelected.current = Number(data.current_progress);
  else if (data.current !== undefined)
    gbSelected.current = Number(data.current);
  else if (data.state?.invested_forge_points !== undefined)
    gbSelected.current = Number(data.state.invested_forge_points);
  if (data.max_progress !== undefined)
    gbSelected.total = Number(data.max_progress);
  else if (data.total !== undefined) gbSelected.total = Number(data.total);
  else if (data.state?.forge_points_for_level_up !== undefined)
    gbSelected.total = Number(data.state.forge_points_for_level_up);
  if (data.name) gbSelected.name = String(data.name);
  if (data.player_name) gbSelected.player_name = String(data.player_name);
  if (data.connected !== undefined)
    gbSelected.connected = Boolean(data.connected);
}

function updateContributionProgress(
  gbSelected,
  rankings = [],
  rankingParams = {},
  viewerPlayerId = 0,
) {
  if (!gbSelected || typeof gbSelected !== 'object') return 0;

  if (Array.isArray(rankings) && rankings.length > 0) {
    const rankingsSum = rankings
      .reduce((sum, r) => sum.plus(r?.forge_points || 0), new BigNumber(0))
      .integerValue(BigNumber.ROUND_FLOOR)
      .toNumber();

    // The owner's unranked row makes this a complete progress snapshot.
    // A ranked viewer row is only a donor and does not include owner FP.
    const ownerId = gbSelected.player || gbSelected.player_id;
    const hasOwnerRow = rankings.some(
      (r) =>
        !(r?.rank > 0) &&
        ((ownerId && r?.player?.player_id === ownerId) ||
          (r?.player?.is_self === true &&
            (!viewerPlayerId || viewerPlayerId === ownerId))),
    );

    if (rankingsSum > 0 && (hasOwnerRow || !gbSelected.current)) {
      gbSelected.current = rankingsSum;
    } else if (rankingParams?.contribution) {
      gbSelected.current =
        (gbSelected.current || 0) + Number(rankingParams.contribution);
    }
  } else if (rankingParams?.contribution) {
    gbSelected.current =
      (gbSelected.current || 0) + Number(rankingParams.contribution);
  }

  return gbSelected.current || 0;
}

function handleNewReward(msg, showOptions = {}, cityrewards = null, deps = {}) {
  if (showOptions && showOptions.showGBRewards === false) {
    return { success: false, reason: 'option_disabled' };
  }

  const payout = msg?.responseData || msg;
  if (
    payout?.__class__ === 'GreatBuildingReward' ||
    (payout?.strategy_point_amount !== undefined && payout?.blueprints)
  ) {
    const rewards = parseGreatBuildingReward(payout);
    for (const payload of rewards) {
      (deps.rewardState || rewardState).setReward({
        source: 'greatBuilding',
        payload,
      });
    }
    return { success: true, rewardCount: rewards.length };
  }

  let container = cityrewards;
  if (!container) {
    container = serviceDom.findCityRewardsContainer();
  }
  if (!container && typeof __webpack_require__ !== 'undefined') {
    try {
      const statePkg = require('../state/state.mjs');
      container = statePkg.cityrewards;
    } catch {
      // state.js unavailable in some build configurations; falls through
      // to the 'no_container' return path below.
    }
  }

  const data = msg?.responseData || msg;
  let rewardName;
  let subType = '';
  let rewardType = 'blueprint';
  let amount = 1;

  if (Array.isArray(data) && data.length > 0) {
    const first = data[0];
    subType =
      first.subType ||
      first.blueprint?.city_entity_id ||
      first.city_entity_id ||
      first.entity_id ||
      '';
    rewardName =
      first.name ||
      first.blueprint?.name ||
      subType ||
      first.type ||
      'Blueprint';
    amount = first.amount || first.totalAmount || 1;
    if (first.type) rewardType = first.type;
  } else if (data && typeof data === 'object') {
    subType =
      data.subType ||
      data.blueprint?.city_entity_id ||
      data.city_entity_id ||
      data.entity_id ||
      '';
    rewardName =
      data.name || data.blueprint?.name || subType || data.type || 'Blueprint';
    amount = data.amount || data.totalAmount || 1;
    if (data.type) rewardType = data.type;
  } else {
    rewardName = String(data);
  }

  const injected =
    deps.RewardRenderer || deps.rewardRenderer || deps.renderer || null;
  const injectedShowReward =
    (injected &&
      typeof injected.showReward === 'function' &&
      injected.showReward) ||
    (injected?.default &&
      typeof injected.default.showReward === 'function' &&
      injected.default.showReward) ||
    null;

  const unifiedArgs = {
    name: rewardName,
    subType: subType || rewardName,
    amount,
    totalAmount: amount,
    type: rewardType,
  };

  if (injectedShowReward) {
    injectedShowReward('greatBuilding', unifiedArgs);
    return { success: true, rewardName, amount };
  }

  if (!container) {
    return { success: false, reason: 'no_container' };
  }

  const forceGeneric = 'RewardRenderer' in deps && !injectedShowReward;

  if (forceGeneric) {
    let formattedName = rewardName;
    if (
      rewardType === 'blueprint' ||
      !formattedName.toLowerCase().includes('blueprint')
    ) {
      if (
        !formattedName.toLowerCase().includes('bp') &&
        !formattedName.toLowerCase().includes('blueprint')
      ) {
        formattedName = `${formattedName} BP`;
      }
    }

    if (deps.state && deps.state.rewardsGeneric) {
      deps.state.rewardsGeneric[formattedName] =
        (deps.state.rewardsGeneric[formattedName] || 0) + amount;
    } else if (typeof __webpack_require__ !== 'undefined') {
      try {
        const statePkg = require('../state/state.mjs');
        if (statePkg && statePkg.rewardsGeneric) {
          statePkg.rewardsGeneric[formattedName] =
            (statePkg.rewardsGeneric[formattedName] || 0) + amount;
        }
      } catch {
        // state.js unavailable; reward still published via gbDonationState.
      }
    }

    gbDonationState.setReward({
      mode: 'generic',
      container,
      amount,
      formattedName,
      args: unifiedArgs,
    });
  } else {
    gbDonationState.setReward({
      mode: 'unified',
      container,
      amount,
      formattedName: rewardName,
      args: unifiedArgs,
    });
  }

  return { success: true, rewardName, amount };
}

function register(dispatcher, options = {}) {
  if (!dispatcher || typeof dispatcher.register !== 'function') return this;

  const rewardHandler = options.handleNewReward || handleNewReward;
  const targetOptions = options.showOptions || showOptions;

  dispatcher.register('BlueprintService', 'newReward', (msg) => {
    let container = options.cityrewards || null;
    if (!container) {
      container = serviceDom.findCityRewardsContainer();
    }
    if (!container && typeof __webpack_require__ !== 'undefined') {
      try {
        const statePkg = require('../state/state.mjs');
        container = statePkg.cityrewards;
      } catch {
        // state.js unavailable in some build configurations; falls through
        // to the 'no_container' return path in rewardHandler.
      }
    }
    return rewardHandler(msg, targetOptions, container);
  });

  return this;
}

const gbDonationService = {
  calculateSafeSpots,
  extractRankingData,
  extractRankingLevel,
  extractRankingParams,
  getSelfContribution,
  handleNewReward,
  register,
  syncGbSelected,
  updateContributionProgress,
};

module.exports = {
  ...gbDonationService,
  gbDonationService,
  GbDonationService: gbDonationService,
};
module.exports.default = module.exports;

module.exports.configurePresentation = configurePresentation;
