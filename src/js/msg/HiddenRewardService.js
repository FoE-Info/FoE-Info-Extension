/**
 * HiddenRewardService.js
 *
 * Decoupled domain service for Forge of Empires incidents (hidden rewards).
 * Handles HiddenRewardService.getOverview RPC payloads, parsing road and wilderness
 * incidents, calculating duration/expiration, and providing rarity breakdowns.
 */

const { messageDispatcher } = require('../protocol/MessageDispatcher.js');
const {
  normalizeRewardEnvelope,
  resolveRoute,
  publishRewards,
} = require('./rewardPayloads.js');
const { rewardState } = require('../state/RewardState.js');
const { showOptions } = require('../state/showOptions.mjs');
let hrLogger = null;
try {
  const { createLogger } = require('../utils/logger.js');
  hrLogger = createLogger('HiddenRewardService');
} catch {}

class HiddenReward {
  constructor(raw = {}) {
    this.hiddenRewardId = raw.hiddenRewardId || 0;
    this.type = raw.type || '';
    this.startTime = raw.startTime || 0;
    this.expireTime = raw.expireTime || 0;
    this.durationSeconds =
      this.expireTime && this.startTime ? this.expireTime - this.startTime : 0;
    this.position = raw.position || null;
    this.positionContext = raw.position?.context || '';
    this.rarity = raw.rarity || 'common';
    this.formattedRarity =
      this.rarity ?
        this.rarity.charAt(0).toUpperCase() + this.rarity.slice(1)
      : 'Common';
  }

  isExpired(nowSeconds = Date.now() / 1000) {
    return nowSeconds >= this.expireTime;
  }

  remainingSeconds(nowSeconds = Date.now() / 1000) {
    return Math.max(0, Math.floor(this.expireTime - nowSeconds));
  }
}

let defaultState = null;
let defaultHelper = null;
let incidentState = null;
try {
  ({ incidentState } = require('../state/CityDomainState.js'));
} catch {}
if (typeof __webpack_require__ !== 'undefined') {
  try {
    defaultState = require('../state/state.mjs');
  } catch {}
}

function isIncidentDict(candidate) {
  if (
    !candidate ||
    typeof candidate !== 'object' ||
    Array.isArray(candidate) ||
    !Object.keys(candidate).length
  ) {
    return false;
  }
  const values = Object.values(candidate);
  return (
    values.length > 0 &&
    values.every(
      (entry) =>
        !!entry &&
        typeof entry === 'object' &&
        (typeof entry.hiddenRewardId !== 'undefined' ||
          !!entry.position ||
          (typeof entry.type === 'string' &&
            ('startTime' in entry || 'expireTime' in entry))),
    )
  );
}

/**
 * Overview payloads arrive as `hiddenRewards` arrays, bare arrays, `incidents`
 * arrays, id-keyed dicts of either, or a top-level id-keyed record dict.
 * Returns null when no recognizable incident list is present so getOverview
 * can retain prior state instead of blanking the panel.
 */
function extractIncidentPayload(responseData) {
  if (Array.isArray(responseData)) return responseData;
  if (!responseData || typeof responseData !== 'object') return null;
  for (const key of ['hiddenRewards', 'incidents']) {
    const list = responseData[key];
    if (Array.isArray(list)) return list;
    if (isIncidentDict(list)) return Object.values(list);
  }
  if (isIncidentDict(responseData)) return Object.values(responseData);
  return null;
}

class HiddenRewardService {
  constructor(options = {}) {
    this.incidents = [];
    this.lastUpdated = null;
    this.onOverviewCallbacks = [];
    this.state = options.state || null;
    this.helper = options.helper || null;

    this.getOverview = this.getOverview.bind(this);
    this.handleCollectReward = this.handleCollectReward.bind(this);
    this.onOverview = this.onOverview.bind(this);
    this.setState = this.setState.bind(this);
    this.setHelper = this.setHelper.bind(this);
  }

  onOverview(callback) {
    if (typeof callback === 'function') {
      this.onOverviewCallbacks.push(callback);
    }
    return this;
  }

  setState(state) {
    this.state = state;
    return this;
  }

  setHelper(helper) {
    this.helper = helper;
    return this;
  }

  /**
   * Register with a MessageDispatcher instance.
   * @param {Object} [dispatcher=messageDispatcher]
   * @returns {HiddenRewardService} this
   */
  register(dispatcher = messageDispatcher) {
    if (dispatcher && typeof dispatcher.register === 'function') {
      dispatcher.register(
        'HiddenRewardService',
        'getOverview',
        this.getOverview,
      );
      dispatcher.register('HiddenRewardService', 'collectReward', (msg) =>
        this.handleCollectReward(msg),
      );
    }
    return this;
  }

  /**
   * Handles HiddenRewardService.collectReward responses. Reward-shaped loot
   * routes through the shared reason table with an 'incident' section default;
   * bare HiddenReward state records publish nothing.
   */
  handleCollectReward(
    msg,
    { state = rewardState, options = showOptions } = {},
  ) {
    const { reason, rewards } = normalizeRewardEnvelope(msg);
    if (!rewards.length) {
      hrLogger?.debug('HiddenRewardService.collectReward without loot', {
        hasData: !!msg?.responseData,
      });
      return { success: true, routed: 0 };
    }
    const route = (reason ?
      resolveRoute(reason, rewards, options, msg?.requestData)
    : null) || { source: 'incident', enabled: options.showRewards };
    if (route.enabled === false)
      return { success: true, routed: 0, suppressed: true };
    publishRewards(rewards, state, route.source);
    hrLogger?.debug('Incident loot routed', {
      source: route.source,
      count: rewards.length,
    });
    return { success: true, routed: rewards.length };
  }

  /**
   * Handle HiddenRewardService.getOverview RPC messages.
   * @param {Object} msg
   * @returns {Object} parsing summary
   */
  getOverview(msg) {
    const rawRewards = extractIncidentPayload(msg?.responseData);
    if (rawRewards === null) {
      hrLogger?.debug(
        'HiddenRewardService.getOverview without recognizable incident payload — retaining current incidents',
        { hasData: !!msg?.responseData },
      );
      return {
        success: true,
        retained: true,
        total: this.incidents.length,
        incidents: this.incidents,
        breakdown: this.getRarityBreakdown(),
      };
    }

    this.incidents = rawRewards.map((item) => new HiddenReward(item));
    this.lastUpdated = Date.now();

    const targetState = this.state || defaultState;
    if (targetState && typeof targetState.setHiddenRewards === 'function') {
      targetState.setHiddenRewards(rawRewards);
    }

    incidentState?.setIncidents?.(this.incidents);

    const targetHelper = this.helper || defaultHelper;
    if (targetHelper && typeof targetHelper.fShowIncidents === 'function') {
      targetHelper.fShowIncidents();
    }

    for (const cb of this.onOverviewCallbacks) {
      try {
        cb(rawRewards, this.incidents);
      } catch (err) {
        if (typeof console !== 'undefined' && console.error) {
          console.error(
            '[HiddenRewardService] onOverview callback error:',
            err,
          );
        }
      }
    }

    return {
      success: true,
      total: this.incidents.length,
      incidents: this.incidents,
      breakdown: this.getRarityBreakdown(),
    };
  }

  getIncidents() {
    return this.incidents;
  }

  getActiveIncidents(nowSeconds = Date.now() / 1000) {
    return this.incidents.filter(
      (inc) => inc.startTime <= nowSeconds && !inc.isExpired(nowSeconds),
    );
  }

  getRarityBreakdown() {
    const breakdown = { common: 0, uncommon: 0, rare: 0 };
    for (const inc of this.incidents) {
      const r = inc.rarity || 'common';
      breakdown[r] = (breakdown[r] || 0) + 1;
    }
    return breakdown;
  }

  getContextBreakdown() {
    const breakdown = {};
    for (const inc of this.incidents) {
      const ctx = inc.positionContext || 'unknown';
      breakdown[ctx] = (breakdown[ctx] || 0) + 1;
    }
    return breakdown;
  }
}

const hiddenRewardService = new HiddenRewardService();

module.exports = {
  HiddenRewardService,
  HiddenReward,
  hiddenRewardService,
  getOverview: hiddenRewardService.getOverview,
  handleCollectReward: hiddenRewardService.handleCollectReward,
};
module.exports.default = hiddenRewardService;
