/**
 * QuestService.js
 *
 * Decoupled domain service for Forge of Empires Quest progression.
 * Handles QuestService.getUpdates, QuestService.advanceQuest,
 * QuestService.getQuestPeriods, and QuestService.getQuestCategoryTimes RPC
 * payloads, tracking active, completed, and recurring quests along with
 * reset countdowns.
 *
 * Reward policy: quest loot is counted at COLLECT time only, and only
 * ACTIONS prove a collect — list STATE never does. Two actions count,
 * deduped through one per-quest slot ledger (`rewardedQuestIds`):
 * 1. The claim — `QuestService.advanceQuest` correlated across the full
 *    batch request payload (`resolveClaimedQuestIds`), settling from the
 *    pre-claim ready cache or the claim batch's own delta.
 * 2. The grant envelope — `RewardService.collectReward` / `collectRewardSet`
 *    correlated with `advanceQuest`, handed to `countGrantEnvelope`.
 * Collected-state transitions publish nothing on their own.
 */

const { messageDispatcher } = require('../protocol/MessageDispatcher.js');
const { requestPayloadItems } = require('./rewardPayloads.js');
const { rewardState } = require('../state/RewardState.js');

// Ready-to-collect: reward visible, payout NOT yet taken by the player.
const READY_QUEST_STATES = new Set(['fulfilled', 'collect', 'collectReward']);

// Past-the-ready states, tracked for cycle bookkeeping only (never a publish trigger).
const POST_READY_QUEST_STATES = new Set(['closed', 'completed']);

const CLAIM_REQUEST_METHOD = 'advanceQuest';
const CLAIM_REQUEST_CLASS = 'QuestService';

/**
 * Extract one claimed quest id from claim request args.
 */
function extractClaimedQuestId(requestData) {
  const raw =
    Array.isArray(requestData) ? requestData[0]
    : requestData && typeof requestData === 'object' ?
      (requestData.questId ?? requestData.id)
    : requestData;
  const questId = Number(raw);
  return Number.isFinite(questId) && questId > 0 ? questId : null;
}

/**
 * Every quest id claimed by a batch. Scans the whole request payload rather
 * than only the correlated entry.
 */
function resolveClaimedQuestIds(msg, context) {
  let items = requestPayloadItems(context);
  if (
    msg?.requestMethod === CLAIM_REQUEST_METHOD &&
    (msg?.requestClass === undefined ||
      msg.requestClass === CLAIM_REQUEST_CLASS)
  ) {
    items = [
      {
        requestMethod: CLAIM_REQUEST_METHOD,
        requestClass: CLAIM_REQUEST_CLASS,
        requestData: msg.requestData,
      },
      ...items,
    ];
  }
  const ids = [];
  for (const item of items) {
    if (!item || item.requestMethod !== CLAIM_REQUEST_METHOD) continue;
    if (
      item.requestClass !== undefined &&
      item.requestClass !== CLAIM_REQUEST_CLASS
    )
      continue;
    const questId = extractClaimedQuestId(item.requestData);
    if (questId !== null && !ids.includes(questId)) ids.push(questId);
  }
  return ids;
}

const RANDOM_PLACEHOLDER_NAME = /^random reward$/i;

function isQuestShape(entry) {
  return (
    !!entry &&
    typeof entry === 'object' &&
    (typeof entry.state === 'string' || Array.isArray(entry.genericRewards))
  );
}

function extractQuestList(responseData) {
  if (Array.isArray(responseData)) return responseData;
  const quests = responseData?.quests;
  if (Array.isArray(quests)) return quests;
  const source =
    quests && typeof quests === 'object' ? quests
    : responseData && typeof responseData === 'object' ? responseData
    : null;
  if (!source) return [];
  return Object.values(source).filter(isQuestShape);
}

function isRoutableReward(reward) {
  if (!reward || typeof reward !== 'object') return false;
  if (typeof reward.type === 'string' && reward.type.length > 0) return true;
  const name = typeof reward.name === 'string' ? reward.name.trim() : '';
  if (!name) return false;
  if (Array.isArray(reward.flags) && reward.flags.includes('random'))
    return false;
  return !RANDOM_PLACEHOLDER_NAME.test(name);
}

class Quest {
  constructor(raw = {}) {
    this.id = raw.id || 0;
    this.title = raw.title || '';
    this.windowTitle = raw.windowTitle || '';
    this.type = raw.type || 'side';
    this.state = raw.state || 'accepted';
    this.priority = raw.priority || 0;
    this.questGiver = raw.questGiver || null;
    this.successConditions = raw.successConditions || [];
    this.raw = raw;
  }

  isFulfilled() {
    return READY_QUEST_STATES.has(this.state);
  }

  isActive() {
    return this.state === 'accepted' || this.state === 'fulfilled';
  }

  isPostReady() {
    return POST_READY_QUEST_STATES.has(this.state);
  }

  getRewards() {
    const rewards = this.raw?.genericRewards;
    return Array.isArray(rewards) ? rewards : [];
  }
}

class QuestService {
  constructor(deps = {}) {
    this.quests = new Map();
    this.questPeriods = [];
    this.categoryTimes = null;
    this.lastUpdated = null;
    this.rewardState = deps.rewardState || rewardState;
    this.rewardedQuestIds = new Set();
    this.pendingCollectRewards = new Map();

    this.getUpdates = this.getUpdates.bind(this);
    this.advanceQuest = this.advanceQuest.bind(this);
    this.getQuestPeriods = this.getQuestPeriods.bind(this);
    this.getQuestCategoryTimes = this.getQuestCategoryTimes.bind(this);
  }

  register(dispatcher = messageDispatcher) {
    if (dispatcher && typeof dispatcher.register === 'function') {
      dispatcher.register('QuestService', 'getUpdates', this.getUpdates);
      dispatcher.register('QuestService', 'advanceQuest', this.advanceQuest);
      dispatcher.register(
        'QuestService',
        'getQuestPeriods',
        this.getQuestPeriods,
      );
      dispatcher.register(
        'QuestService',
        'getQuestCategoryTimes',
        this.getQuestCategoryTimes,
      );
    }
    return this;
  }

  resolveShowRewards() {
    if (typeof this.showRewards === 'boolean') return this.showRewards;
    if (typeof __webpack_require__ !== 'undefined') {
      try {
        const options = require('../state/showOptions.mjs');
        const value = options?.showOptions?.showRewards ?? options?.showRewards;
        if (typeof value === 'boolean') return value;
      } catch {
        // showOptions unavailable — default on below.
      }
    }
    return true;
  }

  claimCollectSlot(questId) {
    const id =
      Number.isFinite(questId) && questId > 0 && Number.isInteger(questId) ?
        questId
      : null;
    if (id === null) return true;
    if (this.rewardedQuestIds.has(id)) return false;
    this.rewardedQuestIds.add(id);
    this.pendingCollectRewards.delete(id);
    return true;
  }

  settleCollect(questId) {
    if (!questId || this.rewardedQuestIds.has(questId)) return 0;
    if (!this.resolveShowRewards()) return 0;
    if (!this.rewardState || typeof this.rewardState.setReward !== 'function')
      return 0;
    let rewards = this.pendingCollectRewards.get(questId);
    if (!rewards || !rewards.length) {
      const quest = this.quests.get(questId);
      if (quest && (quest.isFulfilled() || quest.isPostReady()))
        rewards = quest.getRewards().filter(isRoutableReward);
    }
    if (!rewards || !rewards.length) return 0;
    if (!this.claimCollectSlot(questId)) return 0;
    for (const reward of rewards) {
      this.rewardState.setReward({ source: 'quest', payload: reward });
    }
    return rewards.length;
  }

  countGrantEnvelope(questId, rewards, target = this.rewardState) {
    const list = Array.isArray(rewards) ? rewards.filter(isRoutableReward) : [];
    if (!list.length) return 0;
    if (!target || typeof target.setReward !== 'function') return 0;
    if (!this.claimCollectSlot(questId)) return 0;
    for (const reward of list) {
      target.setReward({ source: 'quest', payload: reward });
    }
    return list.length;
  }

  getUpdates(msg, context) {
    const claimedQuestIds = resolveClaimedQuestIds(msg, context);
    let claimedRewards = 0;
    for (const questId of claimedQuestIds)
      claimedRewards += this.settleCollect(questId);

    const rawList = extractQuestList(msg?.responseData);

    this.quests.clear();
    for (const q of rawList) {
      const quest = new Quest(q);
      this.quests.set(quest.id, quest);
      if (quest.isFulfilled()) {
        const ready = quest.getRewards().filter(isRoutableReward);
        if (ready.length) this.pendingCollectRewards.set(quest.id, ready);
      } else if (quest.isPostReady()) {
        // Post-ready rows are bookkeeping-neutral; only claims or grant
        // envelopes count.
      } else if (!claimedQuestIds.includes(quest.id)) {
        this.rewardedQuestIds.delete(quest.id);
        this.pendingCollectRewards.delete(quest.id);
      }
    }
    this.lastUpdated = Date.now();

    for (const questId of claimedQuestIds)
      claimedRewards += this.settleCollect(questId);

    return {
      success: true,
      total: this.quests.size,
      activeCount: this.getActiveQuests().length,
      claimedQuestIds,
      claimedRewards,
      quests: Array.from(this.quests.values()),
    };
  }

  advanceQuest(msg, context) {
    return this.getUpdates(msg, context);
  }

  getQuestPeriods(msg) {
    const rawList =
      Array.isArray(msg?.responseData) ? msg.responseData
      : Array.isArray(msg?.responseData?.periods) ? msg.responseData.periods
      : [];

    this.questPeriods = rawList;
    this.lastUpdated = Date.now();

    return {
      success: true,
      total: this.questPeriods.length,
      periods: this.questPeriods,
    };
  }

  getQuestCategoryTimes(msg) {
    this.categoryTimes = msg?.responseData || null;
    this.lastUpdated = Date.now();

    return {
      success: true,
      categoryTimes: this.categoryTimes,
    };
  }

  getAllQuests() {
    return Array.from(this.quests.values());
  }

  getActiveQuests() {
    return this.getAllQuests().filter((q) => q.isActive());
  }

  getFulfilledQuests() {
    return this.getAllQuests().filter((q) => q.isFulfilled());
  }

  getQuestsByType(type) {
    return this.getAllQuests().filter((q) => q.type === type);
  }

  getQuestById(id) {
    return this.quests.get(id) || null;
  }

  getPeriods() {
    return this.questPeriods;
  }

  getCategoryTimes() {
    return this.categoryTimes;
  }
}

const questService = new QuestService();

module.exports = {
  QuestService,
  Quest,
  questService,
  extractClaimedQuestId,
  getUpdates: questService.getUpdates,
  advanceQuest: questService.advanceQuest,
  getQuestPeriods: questService.getQuestPeriods,
  getQuestCategoryTimes: questService.getQuestCategoryTimes,
};
module.exports.default = questService;
