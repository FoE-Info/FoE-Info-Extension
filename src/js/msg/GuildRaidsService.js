/**
 * GuildRaidsService.js
 *
 * Dedicated domain service for Forge of Empires Quantum Incursions (QI).
 * Handles GuildRaidsService.getMemberActivityOverview and RankingService.searchRanking (category: guild_raids),
 * tracking guild member progress diffs, action points spent, and championship rankings.
 */

let logger = null;
try {
  const { createLogger } = require('../utils/logger.js');
  logger = createLogger('GuildRaidsService');
} catch {}

let setCurrentView = () => {};
function configurePresentation(callbacks = {}) {
  if (typeof callbacks.setCurrentView === 'function')
    setCurrentView = callbacks.setCurrentView;
}

const { messageDispatcher } = require('../protocol/MessageDispatcher.js');
const { quantumState } = require('../state/GuildDomainState.js');

class GuildRaidsService {
  constructor() {
    this.memberActivity = [];
    this.leaderboard = [];
    this.lastSaved = null;

    this.handleMemberActivityOverview =
      this.handleMemberActivityOverview.bind(this);
    this.handleSearchRanking = this.handleSearchRanking.bind(this);
    this.handleOverview = this.handleOverview.bind(this);
    this.handleState = this.handleState.bind(this);
    this.register = this.register.bind(this);
  }

  /**
   * Register RPC routes with a MessageDispatcher instance.
   * @param {Object} [dispatcher=messageDispatcher]
   * @returns {GuildRaidsService} this
   */
  register(dispatcher = messageDispatcher) {
    if (!dispatcher || typeof dispatcher.register !== 'function') return this;

    const withQiContext =
      (handler) =>
      (msg, ...rest) => {
        try {
          setCurrentView('QI');
        } catch {}
        if (typeof handler === 'function') return handler(msg, ...rest);
      };

    dispatcher.register(
      'GuildRaidsService',
      'getMemberActivityOverview',
      withQiContext((msg) => this.handleMemberActivityOverview(msg)),
    );

    dispatcher.register('RankingService', 'searchRanking', (msg) =>
      this.handleSearchRanking(msg),
    );

    dispatcher.register(
      'GuildRaidsMapService',
      'getOverview',
      withQiContext((msg) => this.handleOverview(msg)),
    );

    dispatcher.register(
      'GuildRaidsService',
      'getState',
      withQiContext((msg) => this.handleState(msg)),
    );

    logger?.debug('GuildRaidsService registered RPC handlers');
    return this;
  }

  handleOverview(msg) {
    logger?.debug('GuildRaidsMapService.getOverview received', {
      hasData: !!msg?.responseData,
    });
    return { success: true };
  }

  handleState(msg) {
    logger?.debug('GuildRaidsService.getState received', {
      hasData: !!msg?.responseData,
    });
    return { success: true };
  }

  getMemberActivity() {
    return this.memberActivity;
  }

  getLeaderboard() {
    return this.leaderboard;
  }

  getLastSaved() {
    return this.lastSaved;
  }

  /**
   * Filter members to only those with active changes since last saved snapshot.
   * @param {Array} members
   * @returns {Array} members with non-zero progressDiff or actionPointsDiff
   */
  filterChangesOnly(members) {
    if (!Array.isArray(members)) return [];
    return members.filter(
      (m) =>
        (m.progressDiff && m.progressDiff > 0) ||
        (m.actionPointsDiff && m.actionPointsDiff > 0),
    );
  }

  /**
   * Handles GuildRaidsService.getMemberActivityOverview RPC payload.
   * Compares incoming progress and action points against the stored world snapshot,
   * displays the previous save timestamp, and persists the new snapshot.
   * @param {Object} msg JSON-RPC envelope
   * @param {Object} [storageAdapter] Storage interface with get/set methods
   */
  handleMemberActivityOverview(msg, storageAdapter) {
    const rawRows =
      Array.isArray(msg?.responseData?.rows) ? msg.responseData.rows
      : Array.isArray(msg?.responseData) ? msg.responseData
      : [];

    const applyOverview = (savedList, previousSavedTime) => {
      const savedMap = new Map();
      if (Array.isArray(savedList)) {
        for (const item of savedList) {
          if (item?.playerId) savedMap.set(String(item.playerId), item);
          if (item?.name) savedMap.set(item.name, item);
        }
      }

      const currentMembers = [];
      for (const row of rawRows) {
        const player = row?.player || {};
        const name = player.name || 'Unknown';
        const playerId = player.player_id ?? player.id ?? 0;
        const avatar = player.avatar || '';
        const era = player.era || '';
        const progressContribution = Number(row?.progressContribution) || 0;
        const actionPoints = Number(row?.actionPoints) || 0;

        const saved =
          (playerId ? savedMap.get(String(playerId)) : null) ||
          savedMap.get(name);
        const savedProgress = Number(saved?.progressContribution) || 0;
        const savedAP = Number(saved?.actionPoints) || 0;

        const progressDiff =
          saved ? Math.max(0, progressContribution - savedProgress) : 0;
        const actionPointsDiff =
          saved ? Math.max(0, actionPoints - savedAP) : 0;

        currentMembers.push({
          playerId,
          name,
          avatar,
          era,
          progressContribution,
          actionPoints,
          progressDiff,
          actionPointsDiff,
        });
      }

      this.memberActivity = currentMembers;
      const now = Date.now();
      const displayLastSaved = previousSavedTime ?? null;
      this.lastSaved = displayLastSaved;

      // Snapshot current performance into storage for future diffs
      const snapshot = currentMembers.map((m) => ({
        playerId: m.playerId,
        name: m.name,
        progressContribution: m.progressContribution,
        actionPoints: m.actionPoints,
      }));

      if (storageAdapter && typeof storageAdapter.set === 'function') {
        storageAdapter.set('qiPerformance', snapshot);
        storageAdapter.set('qiTime', now);
      } else {
        try {
          const storage = require('../fn/storage.js');
          const defaultState = require('../vars/state.mjs');
          const key =
            (defaultState?.GameOrigin || 'default') + '_qiPerformance';
          const timeKey = (defaultState?.GameOrigin || 'default') + '_qiTime';
          storage.set(key, snapshot);
          storage.set(timeKey, now);
        } catch {}
      }

      logger?.debug('Processed QI member activity overview', {
        count: currentMembers.length,
        hasChanges: currentMembers.some(
          (m) => m.progressDiff > 0 || m.actionPointsDiff > 0,
        ),
      });

      quantumState.setMemberActivity(currentMembers, displayLastSaved);

      return {
        success: true,
        totalMembers: currentMembers.length,
        members: currentMembers,
      };
    };

    if (storageAdapter && typeof storageAdapter.get === 'function') {
      const savedListRes = storageAdapter.get('qiPerformance');
      const savedTimeRes = storageAdapter.get('qiTime');
      if (
        typeof savedListRes?.then === 'function' ||
        typeof savedTimeRes?.then === 'function'
      ) {
        return Promise.all([savedListRes, savedTimeRes]).then(
          ([savedList, savedTime]) =>
            applyOverview(savedList || [], savedTime ?? null),
        );
      }
      return applyOverview(savedListRes || [], savedTimeRes ?? null);
    }

    try {
      const storage = require('../fn/storage.js');
      const worldStorage = require('../utils/worldStorage.js');
      const defaultState = require('../vars/state.mjs');
      const key = (defaultState?.GameOrigin || 'default') + '_qiPerformance';
      const timeKey = (defaultState?.GameOrigin || 'default') + '_qiTime';

      const hasBrowserLocal =
        typeof worldStorage.getStorageLocal === 'function' &&
        Boolean(worldStorage.getStorageLocal());

      if (hasBrowserLocal && typeof storage.get === 'function') {
        return Promise.all([storage.get(key), storage.get(timeKey)])
          .then(([savedList, savedTime]) =>
            applyOverview(savedList || [], savedTime ?? null),
          )
          .catch(() =>
            applyOverview(
              storage.getSync?.(key) || [],
              storage.getSync?.(timeKey) ?? null,
            ),
          );
      }

      const savedList =
        typeof storage.getSync === 'function' ? storage.getSync(key) || [] : [];
      const savedTime =
        typeof storage.getSync === 'function' ?
          (storage.getSync(timeKey) ?? null)
        : null;
      return applyOverview(savedList, savedTime);
    } catch {
      return applyOverview([], null);
    }
  }

  /**
   * Handles RankingService.searchRanking for category 'guild_raids'.
   * @param {Object} msg JSON-RPC envelope
   */
  handleSearchRanking(msg) {
    const isQiRanking =
      msg?.requestData?.[0]?.value === 'guild_raids' ||
      msg?.requestData?.[0]?.category === 'guild_raids' ||
      msg?.responseData?.rankings?.[0]?.__class__ ===
        'GuildRaidsClanGlobalRanking';

    if (!isQiRanking) {
      return { ignored: true };
    }

    try {
      setCurrentView('QI');
    } catch {}

    const rawRankings =
      Array.isArray(msg?.responseData?.rankings) ?
        msg.responseData.rankings
      : [];

    const rankings = rawRankings.map((r) => ({
      rank: Number(r.rank) || 0,
      clanId: r.clan?.id || 0,
      clanName: r.clan?.name || '',
      membersNum: Number(r.clan?.membersNum) || 0,
      points: Number(r.points) || 0,
      championshipsWon: Number(r.championshipsWon) || 0,
    }));

    this.leaderboard = rankings;

    logger?.debug('Processed QI championship rankings', {
      count: rankings.length,
      topClan: rankings[0]?.clanName,
    });

    quantumState.setLeaderboard(rankings);

    return {
      success: true,
      rankings,
    };
  }
}

const guildRaidsService = new GuildRaidsService();

module.exports = {
  GuildRaidsService,
  guildRaidsService,
};
module.exports.default = module.exports;

module.exports.configurePresentation = configurePresentation;
