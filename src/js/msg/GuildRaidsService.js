/**
 * GuildRaidsService.js
 *
 * Dedicated domain service for Forge of Empires Quantum Incursions (QI).
 * Handles GuildRaidsService.getMemberActivityOverview and RankingService.searchRanking (category: guild_raids),
 * tracking guild member progress diffs, action points spent, and championship rankings.
 *
 * Also owns the QI context map: entry routes across GuildRaidsService (season
 * state, member activity), GuildRaidsMapService (map overview), and
 * GuildRaidsOutpostService (settlement shortcut, chaining into rewardIntake).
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
const { handleIntakeMessage } = require('./rewardIntake.js');

const QI_BASELINE_KEY = 'qiPerformance';
const QI_BASELINE_TIME_KEY = 'qiTime';

function qiIdIndexKey(playerId) {
  if (playerId === undefined || playerId === null || playerId === '') {
    return null;
  }
  const asString = String(playerId);
  return asString === '0' ? null : `id:${asString}`;
}

function indexQiBaseline(entries) {
  const index = new Map();
  if (!Array.isArray(entries)) return index;
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    const idKey = qiIdIndexKey(entry.playerId);
    if (idKey) index.set(idKey, entry);
    if (typeof entry.name === 'string' && entry.name) {
      index.set(`name:${entry.name}`, entry);
    }
  }
  return index;
}

function findQiBaselineEntry(index, playerId, name) {
  const idKey = qiIdIndexKey(playerId);
  if (idKey) {
    const byId = index.get(idKey);
    if (byId) return byId;
  }
  return typeof name === 'string' && name ?
      index.get(`name:${name}`)
    : undefined;
}

function qiSnapshotEntry(member) {
  return {
    playerId: member.playerId,
    name: member.name,
    progressContribution: member.progressContribution,
    actionPoints: member.actionPoints,
  };
}

function qiTimestamp(value) {
  const asNumber = Number(value);
  return Number.isFinite(asNumber) && asNumber > 0 ? asNumber : null;
}

function qiEntryDecreased(saved, member) {
  const savedProgress = Number(saved?.progressContribution) || 0;
  const savedActions = Number(saved?.actionPoints) || 0;
  return (
    member.progressContribution < savedProgress ||
    member.actionPoints < savedActions
  );
}

/**
 * Advances the retained baseline only where needed: newly seen members are
 * seeded at their current value and members whose cumulative counter fell
 * backwards (round/season reset) are re-seeded. Existing rows stay intact so
 * repeated overview polls accumulate changes instead of collapsing to zero.
 */
function mergeQiBaseline(entries, currentMembers) {
  const index = indexQiBaseline(entries);
  const merged = (Array.isArray(entries) ? entries : []).filter(
    (entry) => entry && typeof entry === 'object',
  );
  for (const member of currentMembers) {
    const saved = findQiBaselineEntry(index, member.playerId, member.name);
    if (!saved) merged.push(qiSnapshotEntry(member));
    else if (qiEntryDecreased(saved, member)) {
      const position = merged.indexOf(saved);
      if (position >= 0) merged[position] = qiSnapshotEntry(member);
    }
  }
  return merged;
}

class GuildRaidsService {
  constructor() {
    this.memberActivity = [];
    this.leaderboard = [];
    this.lastSaved = null;
    this.qiBaseline = { entries: [], savedAt: null };
    this.baselinePersisted = false;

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

    dispatcher.register('RankingService', 'searchRanking', (msg, ...rest) =>
      this.handleSearchRanking(msg, ...rest),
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

    // Settlement shortcut + intake hand-off: flip context to QI, then run
    // the same intake handler the class fallback would run.
    dispatcher.register(
      'GuildRaidsOutpostService',
      'getOutpost',
      (msg, context) => {
        try {
          setCurrentView('QI');
        } catch {}
        return handleIntakeMessage(msg, { context });
      },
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
   * Compares incoming progress and action points against the retained world
   * snapshot, keeping that baseline intact across repeated polls.
   * @param {Object} msg JSON-RPC envelope
   * @param {Object} [storageAdapter] Storage interface with get/set methods
   */
  handleMemberActivityOverview(msg, storageAdapter) {
    const rawRows =
      Array.isArray(msg?.responseData?.rows) ? msg.responseData.rows
      : Array.isArray(msg?.responseData) ? msg.responseData
      : [];

    const persistBaseline = (entries, savedAt) => {
      try {
        if (storageAdapter && typeof storageAdapter.set === 'function') {
          const r1 = storageAdapter.set(QI_BASELINE_KEY, entries);
          const r2 = storageAdapter.set(QI_BASELINE_TIME_KEY, savedAt);
          if (
            typeof r1?.then === 'function' ||
            typeof r2?.then === 'function'
          ) {
            return Promise.all([r1, r2]).then(
              () => true,
              (err) => {
                logger?.error('Failed to persist QI baseline', {
                  error: err?.message || String(err),
                  members: entries.length,
                });
                return false;
              },
            );
          }
          return true;
        }
        const storage = require('../utils/storage.js');
        const defaultState = require('../state/state.mjs');
        const prefix = `${defaultState?.GameOrigin || 'default'}_`;
        const r1 = storage.set(prefix + QI_BASELINE_KEY, entries);
        const r2 = storage.set(prefix + QI_BASELINE_TIME_KEY, savedAt);
        if (typeof r1?.then === 'function' || typeof r2?.then === 'function') {
          return Promise.all([r1, r2]).then(
            () => true,
            (err) => {
              logger?.error('Failed to persist QI baseline', {
                error: err?.message || String(err),
                members: entries.length,
              });
              return false;
            },
          );
        }
        return true;
      } catch (err) {
        logger?.error('Failed to persist QI baseline', {
          error: err?.message || String(err),
          members: entries.length,
        });
        return false;
      }
    };

    const applyOverview = (savedList, previousSavedTime) => {
      const storedEntries = Array.isArray(savedList) ? savedList : [];
      const baseline =
        storedEntries.length > 0 ?
          { entries: storedEntries, savedAt: qiTimestamp(previousSavedTime) }
        : this.qiBaseline || { entries: [], savedAt: null };
      const savedMap = indexQiBaseline(baseline.entries);

      const currentMembers = [];
      let matchedCount = 0;
      let resetCount = 0;
      let unseenCount = 0;
      for (const row of rawRows) {
        const player = row?.player || {};
        const name = player.name || 'Unknown';
        const playerId = player.player_id ?? player.id ?? 0;
        const avatar = player.avatar || '';
        const era = player.era || '';
        const progressContribution = Number(row?.progressContribution) || 0;
        const actionPoints = Number(row?.actionPoints) || 0;

        const saved = findQiBaselineEntry(savedMap, playerId, name);
        const savedProgress = Number(saved?.progressContribution) || 0;
        const savedAP = Number(saved?.actionPoints) || 0;

        const progressDiff =
          saved ? Math.max(0, progressContribution - savedProgress) : 0;
        const actionPointsDiff =
          saved ? Math.max(0, actionPoints - savedAP) : 0;

        const member = {
          playerId,
          name,
          avatar,
          era,
          progressContribution,
          actionPoints,
          progressDiff,
          actionPointsDiff,
        };
        if (!saved) unseenCount++;
        else {
          matchedCount++;
          if (qiEntryDecreased(saved, member)) resetCount++;
        }
        currentMembers.push(member);
      }

      const observedAt = Date.now();
      this.memberActivity = currentMembers;

      const hasBaseline = baseline.entries.length > 0;
      const nextEntries = mergeQiBaseline(baseline.entries, currentMembers);
      const globalReset = matchedCount > 0 && resetCount >= matchedCount;
      const retainedSavedAt = qiTimestamp(baseline.savedAt);
      const savedAt =
        !hasBaseline || globalReset || !retainedSavedAt ?
          observedAt
        : retainedSavedAt;
      const referenceChanged =
        !hasBaseline ||
        resetCount > 0 ||
        unseenCount > 0 ||
        !this.baselinePersisted;

      this.qiBaseline = { entries: nextEntries, savedAt };
      this.lastSaved = savedAt;

      quantumState.setMemberActivity(currentMembers, savedAt);

      const finish = (persisted) => {
        if (referenceChanged) this.baselinePersisted = persisted;
        logger?.debug('Processed QI member activity overview', {
          count: currentMembers.length,
          hasChanges: currentMembers.some(
            (m) => m.progressDiff > 0 || m.actionPointsDiff > 0,
          ),
          baselineMembers: baseline.entries.length,
          seededMembers: unseenCount,
          resetMembers: resetCount,
          rebaselined: !hasBaseline || globalReset,
          baselineRetained: !referenceChanged,
          baselinePersisted: this.baselinePersisted,
          savedAt,
        });
        return {
          success: true,
          totalMembers: currentMembers.length,
          members: currentMembers,
          lastSaved: savedAt,
        };
      };

      if (referenceChanged) {
        const persisted = persistBaseline(nextEntries, savedAt);
        if (typeof persisted?.then === 'function') {
          return persisted.then(finish);
        }
        return finish(persisted);
      }
      return finish(this.baselinePersisted);
    };

    if (storageAdapter && typeof storageAdapter.get === 'function') {
      let savedListRes;
      let savedTimeRes;
      try {
        savedListRes = storageAdapter.get(QI_BASELINE_KEY);
      } catch {
        savedListRes = null;
      }
      try {
        savedTimeRes = storageAdapter.get(QI_BASELINE_TIME_KEY);
      } catch {
        savedTimeRes = null;
      }
      if (
        typeof savedListRes?.then === 'function' ||
        typeof savedTimeRes?.then === 'function'
      ) {
        return Promise.all([
          Promise.resolve(savedListRes).catch(() => null),
          Promise.resolve(savedTimeRes).catch(() => null),
        ]).then(([savedList, savedTime]) =>
          applyOverview(savedList || [], savedTime ?? null),
        );
      }
      return applyOverview(savedListRes || [], savedTimeRes ?? null);
    }

    try {
      const storage = require('../utils/storage.js');
      const worldStorage = require('../utils/worldStorage.js');
      const defaultState = require('../state/state.mjs');
      const prefix = `${defaultState?.GameOrigin || 'default'}_`;
      const key = prefix + QI_BASELINE_KEY;
      const timeKey = prefix + QI_BASELINE_TIME_KEY;

      const hasBrowserLocal =
        typeof worldStorage.getStorageLocal === 'function' &&
        Boolean(worldStorage.getStorageLocal());

      if (hasBrowserLocal && typeof storage.get === 'function') {
        return Promise.all([
          storage.get(key).catch(() => null),
          storage.get(timeKey).catch(() => null),
        ])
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
