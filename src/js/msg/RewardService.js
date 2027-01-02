/**
 * Routes collected GBG, GE, PvP, event-pass, castle, incident, and QI
 * rewards through the shared reward state. Shape, routing vocabulary, and
 * envelope normalization live in ./rewardPayloads.js (shared with the
 * rewardIntake class fallbacks).
 */
const {
  normalizeRewardEnvelope,
  resolveRoute,
  resolveDefaultSource,
  resolveOriginRequestMethod,
  resolveCorrelatedRequest,
  publishRewards,
} = require('./rewardPayloads.js');
const { rewardState } = require('../state/RewardState.js');
const { showOptions } = require('../state/showOptions.mjs');
const { questService, extractClaimedQuestId } = require('./QuestService.js');
const { createLogger } = require('../utils/logger.js');
const logger = createLogger('RewardService');

// Cultural-outpost shard remap needs the panel's active game view; wired
// through the sanctioned configurePresentation seam (indexBridgeSetup).
let resolveRewardsView = () => null;
function configurePresentation(callbacks = {}) {
  if (typeof callbacks.getCurrentView === 'function')
    resolveRewardsView = callbacks.getCurrentView;
}

/**
 * Quest grant envelope: a `default`-reason claim correlated with a
 * QuestService.advanceQuest request carries the loot a quest collect
 * actually granted. Hand off to the quest collect-slot ledger, which
 * dedupes against the claim-correlated getUpdates settle (either arrival
 * order) and publishes under the quest source through the caller's state.
 */
function routeQuestGrant(
  correlated,
  rewards,
  state,
  questLedger = questService,
) {
  const questId = extractClaimedQuestId(correlated?.requestData);
  const counted = questLedger.countGrantEnvelope(questId, rewards, state);
  logger.debug(
    counted ? 'Quest grant envelope routed' : 'Quest grant envelope deduped',
    { questId, count: rewards.length },
  );
}

function collectReward(
  msg,
  {
    state = rewardState,
    options = showOptions,
    context,
    getCurrentView,
    questLedger = questService,
  } = {},
) {
  const data = msg?.responseData;
  if (!data) return;
  // Shape adaptation: the set-style envelope ({ context, reward }) can
  // arrive on the legacy class name.
  if (!Array.isArray(data) && typeof data === 'object') {
    collectRewardSet(msg, { state, options, context, questLedger });
    return;
  }
  const { reason, rewards } = normalizeRewardEnvelope(msg);
  if (!rewards.length) return;
  // FH event_pass attribution trusts the correlated REQUEST args over the
  // reward payload; forward them (plus any msg.requestData) to the router.
  const correlated = resolveCorrelatedRequest(msg, context);
  const originData = [msg?.requestData, correlated?.requestData];
  if (reason === 'default') {
    const originMethod = resolveOriginRequestMethod(msg, context);
    if (originMethod === 'advanceQuest') {
      if (options?.showRewards === false) return;
      routeQuestGrant(correlated, rewards, state, questLedger);
      return;
    }
    // FH fp-collector remaps the generic 'default' claim reason by ORIGIN
    // and MAP: useItem opened a chest from the inventory; the
    // cultural-outpost view collects flying-island shards; anything else
    // is a hidden-reward/incident pickup.
    const source = resolveDefaultSource({
      originMethod,
      view:
        typeof getCurrentView === 'function' ? getCurrentView() : (
          resolveRewardsView()
        ),
    });
    if (!source) {
      logger.debug('Default pickup skipped (unrouted origin)', {
        originMethod,
      });
      return;
    }
    publishRewards(rewards, state, source);
    logger.debug('Default pickup routed', { source, count: rewards.length });
    return;
  }
  const route = resolveRoute(reason, rewards, options, originData);
  if (!route) {
    // Silent drops hide intake gaps; the watcher sweep needs this line to
    // triage new claim reasons with live evidence.
    if (reason) logger.debug('Unrouted collectReward reason', reason);
    return;
  }
  if (route.enabled === false) return;
  publishRewards(rewards, state, route.source);
  logger.debug('Collected rewards routed', { count: rewards.length });
}

/**
 * Handles RewardService.collectRewardSet: `{ context, reward: { rewards } }`
 * (and any claim-shaped envelope normalizing to the same form). Event
 * contexts (history_event and friends) route through the shared wildcard.
 */
function collectRewardSet(
  msg,
  {
    state = rewardState,
    options = showOptions,
    context,
    questLedger = questService,
  } = {},
) {
  const { reason, rewards } = normalizeRewardEnvelope(msg);
  if (!rewards.length) return;
  const correlated = resolveCorrelatedRequest(msg, context);
  // Set-form quest grants: same intercept as collectReward — a
  // `default`/`quest` context correlated with an advanceQuest request is
  // the quest ledger's evidence, never a generic incident/event line.
  if (
    (reason === 'default' || reason === 'quest') &&
    resolveOriginRequestMethod(msg, context) === 'advanceQuest'
  ) {
    if (options?.showRewards === false) return;
    routeQuestGrant(correlated, rewards, state, questLedger);
    return;
  }
  const route = resolveRoute(reason, rewards, options, [
    msg?.requestData,
    correlated?.requestData,
  ]);
  if (!route) {
    if (reason) logger.debug('Unrouted collectRewardSet context', reason);
    return;
  }
  if (route.enabled === false) return;
  publishRewards(rewards, state, route.source);
  logger.debug('Reward set routed', {
    context: reason,
    source: route.source,
    count: rewards.length,
  });
}

const rewardService = {
  register(dispatcher) {
    dispatcher.register('RewardService', 'collectReward', (msg, context) =>
      collectReward(msg, { context }),
    );
    dispatcher.register('RewardService', 'collectRewardSet', (msg, context) =>
      collectRewardSet(msg, { context }),
    );
    return this;
  },
};
module.exports = { collectReward, collectRewardSet, rewardService };
module.exports.configurePresentation = configurePresentation;
