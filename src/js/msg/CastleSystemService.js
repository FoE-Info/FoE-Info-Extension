/**
 * CastleSystemService.js
 *
 * Decoupled domain service for Forge of Empires Castle System.
 * Handles CastleSystemService.getOverview and CastleSystemService.getCastleSystemPlayer
 * RPC payloads, tracking castle level, next point thresholds, and daily reward collection timestamps.
 */

const { messageDispatcher } = require('../protocol/MessageDispatcher.js');
const {
  getCastleBoostsForLevel,
  getCastleBoostsForStage,
  getCastleBoostsForEntity,
} = require('../calc/boosts/CastleBoostCalculator.js');

let defaultCastleDefs = [];
try {
  defaultCastleDefs = require('../state/state.mjs').CastleDefs || [];
} catch {}

let logger = null;
try {
  const { createLogger } = require('../utils/logger.js');
  logger = createLogger('CastleSystemService');
} catch {
  logger = {
    debug: () => {},
    info: () => {},
    warn: () => {},
    error: () => {},
  };
}

class CastleSystemService {
  constructor() {
    this.level = 0;
    this.nextCastlePoints = null;
    this.dailyPointsCollectionAvailableAt = 0;
    this.dailyBonusPointsCollectionAvailableAt = 0;
    this.dailyRewardCollectionAvailableAt = 0;
    this.lastUpdated = null;

    this.getOverview = this.getOverview.bind(this);
    this.getCastleSystemPlayer = this.getCastleSystemPlayer.bind(this);
  }

  /**
   * Register with a MessageDispatcher instance.
   * @param {Object} [dispatcher=messageDispatcher]
   * @returns {CastleSystemService} this
   */
  register(dispatcher = messageDispatcher) {
    if (dispatcher && typeof dispatcher.register === 'function') {
      dispatcher.register(
        'CastleSystemService',
        'getOverview',
        this.getOverview,
      );
      dispatcher.register(
        'CastleSystemService',
        'getCastleSystemPlayer',
        this.getCastleSystemPlayer,
      );
    }
    return this;
  }

  /**
   * Handle CastleSystemService.getOverview RPC messages.
   * @param {Object} msg
   * @returns {Object} parsing summary
   */
  getOverview(msg) {
    const data = msg?.responseData || {};
    this.dailyPointsCollectionAvailableAt =
      data.dailyPointsCollectionAvailableAt || 0;
    this.dailyBonusPointsCollectionAvailableAt =
      data.dailyBonusPointsCollectionAvailableAt || 0;
    this.dailyRewardCollectionAvailableAt =
      data.dailyRewardCollectionAvailableAt || 0;
    this.lastUpdated = Date.now();

    logger.debug('getOverview parsed', {
      dailyPointsCollectionAvailableAt: this.dailyPointsCollectionAvailableAt,
      dailyBonusPointsCollectionAvailableAt:
        this.dailyBonusPointsCollectionAvailableAt,
      dailyRewardCollectionAvailableAt: this.dailyRewardCollectionAvailableAt,
    });

    return {
      success: true,
      dailyPointsCollectionAvailableAt: this.dailyPointsCollectionAvailableAt,
      dailyBonusPointsCollectionAvailableAt:
        this.dailyBonusPointsCollectionAvailableAt,
      dailyRewardCollectionAvailableAt: this.dailyRewardCollectionAvailableAt,
    };
  }

  /**
   * Handle CastleSystemService.getCastleSystemPlayer RPC messages.
   * @param {Object} msg
   * @returns {Object} parsing summary
   */
  getCastleSystemPlayer(msg) {
    const data = msg?.responseData || {};
    this.level = typeof data.level === 'number' ? data.level : 0;
    this.nextCastlePoints = data.nextCastlePoints || null;
    this.lastUpdated = Date.now();

    logger.debug('getCastleSystemPlayer parsed', {
      level: this.level,
      nextCastlePoints: this.nextCastlePoints,
    });

    return {
      success: true,
      level: this.level,
      nextCastlePoints: this.nextCastlePoints,
    };
  }

  getLevel() {
    return this.level;
  }

  getNextCastlePoints() {
    return this.nextCastlePoints;
  }

  isDailyRewardAvailable(nowSeconds = Date.now() / 1000) {
    return (
      this.dailyRewardCollectionAvailableAt > 0 &&
      nowSeconds >= this.dailyRewardCollectionAvailableAt
    );
  }

  isDailyPointsAvailable(nowSeconds = Date.now() / 1000) {
    return (
      this.dailyPointsCollectionAvailableAt > 0 &&
      nowSeconds >= this.dailyPointsCollectionAvailableAt
    );
  }

  isDailyBonusPointsAvailable(nowSeconds = Date.now() / 1000) {
    return (
      this.dailyBonusPointsCollectionAvailableAt > 0 &&
      nowSeconds >= this.dailyBonusPointsCollectionAvailableAt
    );
  }

  getSummary() {
    return {
      level: this.level,
      nextCastlePoints: this.nextCastlePoints,
      dailyPointsCollectionAvailableAt: this.dailyPointsCollectionAvailableAt,
      dailyBonusPointsCollectionAvailableAt:
        this.dailyBonusPointsCollectionAvailableAt,
      dailyRewardCollectionAvailableAt: this.dailyRewardCollectionAvailableAt,
      lastUpdated: this.lastUpdated,
    };
  }

  /**
   * Resolve cumulative boosts for an exact Castle System level (0..N) from
   * compacted `CastleDefs` metadata.
   *
   * @param {number|string} level Castle level
   * @param {Array} [castleDefs] Optional metadata array (defaults to live CastleDefs)
   * @returns {Object|null}
   */
  getBoostsForLevel(level, castleDefs) {
    return getCastleBoostsForLevel(level, castleDefs || defaultCastleDefs);
  }

  /**
   * Get military (and, when metadata is loaded, coin/supply) boosts for a
   * Castle System visual stage (0-7). Used for visited players where exact
   * level is not exposed by InnoGames RPC.
   *
   * @param {number|string} stage Visual stage 0-7
   * @param {Array} [castleDefs] Optional metadata array (defaults to live CastleDefs)
   * @returns {Object|null}
   */
  getBoostsForStage(stage, castleDefs) {
    const s = parseInt(stage, 10);
    const boosts = getCastleBoostsForStage(s, castleDefs || defaultCastleDefs);
    if (!boosts) {
      logger.debug('getBoostsForStage unknown stage', { stage });
      return null;
    }
    logger.debug('getBoostsForStage resolved', {
      stage: s,
      boost: boosts.attackerAtt,
    });
    return boosts;
  }

  /**
   * Resolve Castle System boosts for an entity on a city map.
   *
   * @param {Object} entity CityMap entity
   * @param {Array} [castleDefs] Optional metadata array (defaults to live CastleDefs)
   * @returns {Object|null}
   */
  getBoostsForEntity(entity, castleDefs) {
    return getCastleBoostsForEntity(entity, castleDefs || defaultCastleDefs);
  }
}

const castleSystemService = new CastleSystemService();

module.exports = {
  CastleSystemService,
  castleSystemService,
  getOverview: castleSystemService.getOverview,
  getCastleSystemPlayer: castleSystemService.getCastleSystemPlayer,
  getBoostsForLevel:
    castleSystemService.getBoostsForLevel.bind(castleSystemService),
  getBoostsForStage:
    castleSystemService.getBoostsForStage.bind(castleSystemService),
  getBoostsForEntity:
    castleSystemService.getBoostsForEntity.bind(castleSystemService),
};
module.exports.default = castleSystemService;
