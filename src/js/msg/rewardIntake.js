/**
 * rewardIntake.js
 *
 * Unified reward intake for every RPC class observed emitting claim-shaped
 * loot on methods that have no dedicated handler (EN16 sweeps: node
 * extended info reads, EventPass claim/overview, InventoryService.getItem,
 * ResourceShop offers, Outpost/GuildRaidsOutpost reads, timed specials,
 * GBG match reads, battle-engine and arena traffic). Registers one
 * class-level fallback
 * per class (rpcRouter classFallbacks): explicitly registered methods keep
 * their own paths — the fallback only sees still-unhandled traffic, so this
 * module replaces per-method bespoke handlers as the single growth surface
 * for the loot log.
 *
 * Policy: normalize the response envelope (rewardPayloads) and publish ONLY
 * reward-shaped payloads whose reason resolves to a section; responses
 * without claim shape (stock records, catalogs, timers) are observed and
 * published nowhere, keeping the incident/event/quest dedup boundaries.
 */
const {
  normalizeRewardEnvelope,
  resolveRoute,
  publishRewards,
  mentionsGuildRaids,
  resolveCorrelatedRequest,
} = require('./rewardPayloads.js');
const { rewardState } = require('../state/RewardState.js');
const { showOptions } = require('../state/showOptions.mjs');
const { createLogger } = require('../utils/logger.js');
const logger = createLogger('RewardIntake');

/**
 * Per-class fallback defaults, used when a reward-shaped response carries no
 * resolvable reason/context. `source: null` classes are observe-only (their
 * loot, if any, must name its own reason).
 */
const CLASS_INTAKE = {
  EventPassService: { source: 'eventPass', option: 'showRewards' },
  InventoryService: {
    source: 'inventory',
    option: 'showRewards',
    // Covers getItem/useItem/updateItem echoes: reward envelopes route to
    // 'inventory' (and 'calendar' via itemAssetName); stock echoes of the
    // item entity (assembly results!) are observed, never routed — FH
    // treats these as UpdateInventoryItem syncs and the kit itself arrives
    // via the collectReward envelope (reason 'default', useItem origin).
  },
  GuildRaidsMapService: { source: 'qi', option: 'showRewards' },
  GuildRaidsOutpostService: { source: 'qi', option: 'showRewards' },
  OutpostService: { source: 'outpost', option: 'showRewards' },
  ResourceShopService: { source: 'resourceShop', option: 'showRewards' },
  TimedSpecialRewardService: { source: 'timedReward', option: 'showRewards' },
  // Timer clocks never carry loot; observe without a default section.
  TimerService: { source: null, option: 'showRewards' },
  // The battle engine is registered as observe-only. Captured live QI fighting
  // carries no loot at all — a realm response is
  // {battleId, battleType, attackerPlayerId, startTime, ais, isAutoBattle, state},
  // and its state is stepHistory/unitsOrder, whose unit records each carry a
  // `type` string that would pass isRewardShape if the envelope were walked.
  // Fight-result loot arrives in the SAME batch as a sibling
  // RewardService.collectRewardSet claim (context 'guild_raids'), which the
  // registered RewardService handler already routes to the QI section. Explicitly
  // registered BattlefieldService handlers (e.g. ArmyUnitManagementService) take
  // precedence; this fallback only sees still-unhandled methods.
  BattlefieldService: { source: null, option: 'showRewards' },
  // Arena follows the same rule, and observe-only is what makes it safe: the
  // captured pushes after a victory carry score, not loot — updatePlayer is
  // {player, rankingPoints}, addLog is {time, otherPlayer,
  // rankingPointsChange, type: 'attack'} and updateOpponents lists
  // {rewardPoints, difficulty, era} per candidate. 'rewardPoints' is ranking
  // points you EARN for beating an opponent, not a claimed reward. A
  // null-source class publishes only what names its own reason. Arena chest
  // claims arrive as RewardService collectReward/collectRewardSet with reason
  // 'pvp_arena' and already route to the pvpArena section.
  PVPArenaService: { source: null, option: 'showGBRewards' },
  GuildBattlegroundService: {
    source: 'battleground',
    option: 'showGBGrewards',
  },
  // GEX championship chest (FH fp-collector openChest): bare resource
  // rewards default to the expedition section under its own toggle.
  GuildExpeditionService: { source: 'expedition', option: 'showGErewards' },
  // AutoAidService.collect (citizen aid-all): its batch companion
  // collectRewardSet carries the loot under the 'aid_all' context (routed via
  // the reason table). The collect response itself is observed shape-guarded:
  // reward envelopes route, aid counters/state echoes publish nothing.
  AutoAidService: { source: 'aid', option: 'showRewards' },
  // Tavern sat-down FP arrives as rewardResources.resources (synthesized by
  // the normalizer), not a GenericReward list.
  FriendsTavernService: { source: 'tavern', option: 'showRewards' },
  // Plunder loot arrives ONLY on rewardPlunder (product.resources maps);
  // every other OtherPlayerService read stays unobserved so visit payloads
  // (which embed the host's full stockpiles) can never flood the loot log.
  OtherPlayerService: {
    source: 'plunder',
    option: 'showRewards',
    methods: ['rewardPlunder'],
  },
  // Event minigames (FH popgame/cardgame/mergergame): loot surfaces through
  // their responses and event-context collectRewardSet envelopes.
  PopGameService: { source: 'event', option: 'showRewards' },
  CardGameService: { source: 'event', option: 'showRewards' },
  MergerGameService: { source: 'event', option: 'showRewards' },
};

/**
 * Handle one unhandled-method message on an intake class. Exported for
 * tests with injectable state/options (mirrors RewardService handlers).
 */
function handleIntakeMessage(
  msg,
  { state = rewardState, options = showOptions, context } = {},
) {
  const requestClass = msg?.requestClass;
  const spec = CLASS_INTAKE[requestClass];
  if (!spec) return { observed: false, routed: 0 };
  if (spec.methods && !spec.methods.includes(msg?.requestMethod))
    // Report itself as unhandled so the watcher sweep still sees the
    // stream (only rewardPlunder is consumed from OtherPlayerService).
    return { observed: false, routed: 0, unhandled: true };
  const key = `${requestClass}.${msg?.requestMethod}`;
  const { reason, rewards } = normalizeRewardEnvelope(msg);
  if (!rewards.length) {
    logger.debug('Intake observed non-reward payload', { key, reason });
    return { observed: true, routed: 0 };
  }
  let route =
    reason ?
      resolveRoute(reason, rewards, options, [
        msg?.requestData,
        resolveCorrelatedRequest(msg, context)?.requestData,
      ])
    : null;
  if (!route && spec.source) {
    // Same QI precedence as reason routing: guild_raids-marked loot
    // keeps the Quantum Incursions section regardless of host class.
    const source = mentionsGuildRaids(rewards) ? 'qi' : spec.source;
    if (source !== spec.source)
      // Class/section mismatch: a non-QI intake class delivered
      // guild_raids-marked loot with no reason of its own (observed on
      // OutpostService, the cultural outpost, which must never drop
      // Quantum loot). Warned ungated so standard mode shows it while
      // the section still follows the marker; debug mode keeps the
      // per-message routing trace below.
      logger.warn('QI-marked loot on a non-QI intake class', {
        key,
        classSource: spec.source,
        source,
        count: rewards.length,
      });
    route = { source, enabled: options[spec.option] };
  }
  if (!route) {
    logger.debug('Intake unrouted reward-shaped payload', { key, reason });
    return { observed: true, routed: 0 };
  }
  if (route.enabled === false)
    return { observed: true, routed: 0, suppressed: true };
  publishRewards(rewards, state, route.source);
  logger.debug('Intake fallback routed', {
    key,
    source: route.source,
    count: rewards.length,
  });
  return { observed: true, routed: rewards.length };
}

const rewardIntakeService = {
  register(dispatcher) {
    if (!dispatcher || typeof dispatcher.registerFallback !== 'function')
      return this;
    for (const requestClass of Object.keys(CLASS_INTAKE)) {
      // Never steal a fallback another module already owns.
      if (dispatcher.classFallbacks?.has?.(requestClass)) {
        logger.debug('Intake fallback skipped (already owned)', requestClass);
        continue;
      }
      dispatcher.registerFallback(requestClass, (msg, context) =>
        handleIntakeMessage(msg, { context }),
      );
    }
    return this;
  },
};

module.exports = { CLASS_INTAKE, handleIntakeMessage, rewardIntakeService };
module.exports.default = rewardIntakeService;
