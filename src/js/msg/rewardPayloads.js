/**
 * rewardPayloads.js
 *
 * Shared reward-shape, envelope-normalization, and reason-routing
 * vocabulary for the passive reward intake (RewardService, rewardIntake
 * class fallbacks). Extraction is strict: only objects that read like
 * `GenericReward` payloads (or the game's explicit `rewardResources` /
 * `product.resources` loot maps) count, and the unresolved `Random Reward`
 * placeholder never does — so intake can accept many response envelopes
 * without opening floodgates. Routing is table-driven: unknown
 * reasons/contexts return null and stay unrouted until individually
 * triaged.
 */

const GUILD_RAIDS_MARKER = 'guild_raids';
const RANDOM_PLACEHOLDER_NAME = /^random reward$/i;
/** Envelope keys the game uses for explicit resource-map loot pools. */
const RESOURCE_MAP_KEYS = ['rewardResources', 'product'];

function isRewardShape(item) {
  if (!item || typeof item !== 'object') return false;
  if (Array.isArray(item.flags) && item.flags.includes('random')) return false;
  if (typeof item.type === 'string' && item.type.length > 0) return true;
  if (typeof item.subType === 'string' && item.subType.length > 0) return true;
  return (
    typeof item.name === 'string' &&
    item.name.trim() &&
    !RANDOM_PLACEHOLDER_NAME.test(item.name.trim()) &&
    item.amount !== undefined
  );
}

/**
 * Fold explicit loot maps ({rewardResources|product: {resources:
 * {subType: amount}}}) into synthetic resource rewards. Bounded to those
 * named keys — generic city/stockpile resource maps never match.
 * (FH parity: tavern satDown rewardResources, plunder product.resources.)
 */
function rewardsFromResourceMaps(node) {
  const out = [];
  const visit = (entry) => {
    if (!entry || typeof entry !== 'object') return;
    for (const key of RESOURCE_MAP_KEYS) {
      const map = entry[key]?.resources;
      if (!map || typeof map !== 'object' || Array.isArray(map)) continue;
      for (const [subType, raw] of Object.entries(map)) {
        const amount = Number(raw);
        if (Number.isFinite(amount) && amount > 0)
          out.push({ type: 'resource', subType, amount });
      }
    }
  };
  if (Array.isArray(node)) node.forEach(visit);
  else visit(node);
  return out;
}

/**
 * Loot claim container: either an actual GenericReward payload or a chest/
 * bundle nesting its contents under `rewards` (castle_system daily chests,
 * league sets). FH parity: the first element of a collectReward pair is NOT
 * always a bare reward list — containers must survive extraction so
 * publishRewards can expand their nested contents without counting the
 * chest itself.
 */
function isLootContainer(item) {
  return (
    !!item &&
    typeof item === 'object' &&
    !Array.isArray(item) &&
    Array.isArray(item.rewards)
  );
}

/**
 * Domain state echoes: inventory item records (InventoryService getItem/
 * useItem — FH `_main.js` routes these to Main.UpdateInventoryItem, never to
 * loot accounting) and incident state records (HiddenRewardService
 * collectReward may answer with the HiddenReward entity itself —
 * hiddenRewardId/startTime/expireTime, the fields FH hidden-rewards.js
 * parses on getOverview). Such records carry state markers instead of
 * GenericReward fields — incident records notably carry a non-empty `type`
 * (e.g. 'incident_beehive') that would otherwise pass isRewardShape and
 * fabricate a loot line. Actual loot in these responses arrives as a
 * `rewards` list (which extraction reaches before this fallback), so
 * excluding echoes never hides real loot and stops double-counting the
 * entity that the co-occurring collectReward envelope already surfaces.
 */
function isDomainStateEcho(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  return (
    'inStock' in data ||
    'hiddenRewardId' in data ||
    ('startTime' in data && 'expireTime' in data) ||
    !!data.payloadClass ||
    (!!data.item && typeof data.item === 'object' && !Array.isArray(data.item))
  );
}

/** A bare payload counts as loot only when it is not a state echo. */
function isLootPayload(item) {
  return isRewardShape(item) && !isDomainStateEcho(item);
}

/**
 * Extract reward payloads from the response shapes observed across claim/read
 * responses: a bare reward object, a reward array, `{ rewards: [...] }`, the
 * collectRewardSet-style `{ reward: { rewards: [...] } }`, or the calendar
 * completion-style `{ item: { reward: { rewards: [...] } } }`. Chest
 * containers that lack reward fields themselves are retained; publishRewards
 * expands them.
 */
function extractRewardPayloads(responseData) {
  if (!responseData) return [];
  const lists = [];
  if (Array.isArray(responseData)) lists.push(responseData);
  if (Array.isArray(responseData.rewards)) lists.push(responseData.rewards);
  if (Array.isArray(responseData.reward?.rewards))
    lists.push(responseData.reward.rewards);
  if (Array.isArray(responseData.item?.reward?.rewards))
    lists.push(responseData.item.reward.rewards);
  const items = lists.flat();
  if (items.length)
    return items.filter((item) => isLootPayload(item) || isLootContainer(item));
  // A bare response counts only when it also carries an amount. Every captured
  // GenericReward, chest and folded resource-map entry has one, while domain
  // action records pass isRewardShape on their `type` alone:
  // PVPArenaService.addLog answers with {time, otherPlayer,
  // rankingPointsChange, type: 'attack', __class__: 'PVPArenaAction'} — reading
  // that as loot would fabricate a line for every recorded arena fight.
  if (isLootPayload(responseData) && responseData.amount !== undefined)
    return [responseData];
  return isLootContainer(responseData) ? [responseData] : [];
}

/**
 * Store purchase gains: `{ gains: { resources: {subType: amount|payload},
 * rewards: [...] } }` on ResourceShopService.buyOffer (2026-10-05 decision:
 * store offers are logged). Evidence: FH strategy-points reads
 * `gains.resources.strategy_points` and FH popgame reads
 * `gains.resources['<event>_pop_moves']` — the resource entries are plain
 * amounts, the same convention as rewardResources.resources, and popgame
 * walks an ARRAY of offers while strategy-points reads a bare object, so
 * both envelopes fold. Nested `gains.rewards` lists reuse the payload
 * extractor so fragment/chest grants count once, never as the container.
 */
function gainsFromEnvelope(node) {
  const out = [];
  const visit = (entry) => {
    const gains = entry?.gains;
    if (!gains || typeof gains !== 'object' || Array.isArray(gains)) return;
    const map = gains.resources;
    if (map && typeof map === 'object' && !Array.isArray(map)) {
      for (const [subType, raw] of Object.entries(map)) {
        // An object that already reads like a GenericReward passes through
        // intact; every other entry must be a positive number (or an
        // {amount} record) to count.
        if (raw && typeof raw === 'object') {
          if (isLootPayload(raw)) out.push(raw);
          else {
            const amount = Number(raw.amount);
            if (Number.isFinite(amount) && amount > 0)
              out.push({ type: 'resource', subType, amount });
          }
          continue;
        }
        const amount = Number(raw);
        if (Number.isFinite(amount) && amount > 0)
          out.push({ type: 'resource', subType, amount });
      }
    }
    if (Array.isArray(gains.rewards)) out.push(...extractRewardPayloads(gains));
  };
  if (Array.isArray(node)) node.forEach(visit);
  else visit(node);
  return out;
}

/**
 * Normalize any reward envelope into `{ reason, rewards }`:
 * - legacy `collectReward` pair: `[rewards, reason]` (bare arrays fold to
 *   rewards with no reason);
 * - set-style: `{ context, reward: { rewards } }` or `{ context, rewards }`;
 * - calendar completions: `{ itemAssetName: '*calendar_completion*', item }`
 *   takes the synthetic `calendar_completion` reason (FH fp-collector);
 * - loot maps: `rewardResources.resources` / `product.resources` folds
 *   (tavern satDown, plunder) only when no GenericReward items matched;
 * - store purchase gains: `gains.resources` / `gains.rewards`
 *   (ResourceShopService.buyOffer) as the last fold;
 * - any other claim-shaped response via `extractRewardPayloads`.
 */
function normalizeRewardEnvelope(msg) {
  const data = msg?.responseData;
  if (!data) return { reason: null, rewards: [] };
  if (Array.isArray(data)) {
    if (
      data.length >= 2 &&
      typeof data[1] === 'string' &&
      (Array.isArray(data[0]) ||
        isLootContainer(data[0]) ||
        isRewardShape(data[0]))
    )
      // Pair form: the first element may be a bare reward list, a chest
      // container nesting `rewards`, or a single reward payload (compare-lane
      // caveat: castle chests send containers, not lists).
      return { reason: data[1], rewards: extractRewardPayloads(data[0]) };
    let rewards = extractRewardPayloads(data);
    if (!rewards.length) rewards = rewardsFromResourceMaps(data);
    if (!rewards.length) rewards = gainsFromEnvelope(data);
    return { reason: null, rewards };
  }
  if (typeof data !== 'object') return { reason: null, rewards: [] };
  const reason =
    (
      typeof data.itemAssetName === 'string' &&
      data.itemAssetName.toLowerCase().includes('calendar_completion')
    ) ?
      'calendar_completion'
    : typeof data.context === 'string' && data.context ? data.context
    : typeof data.reason === 'string' && data.reason ? data.reason
    : null;
  let rewards = extractRewardPayloads(data);
  if (!rewards.length) rewards = rewardsFromResourceMaps(data);
  if (!rewards.length) rewards = gainsFromEnvelope(data);
  return { reason, rewards };
}

function mentionsGuildRaids(candidate) {
  try {
    return JSON.stringify(candidate).includes(GUILD_RAIDS_MARKER);
  } catch {
    return false;
  }
}

/**
 * One reason/context vocabulary, several envelopes — legacy
 * `RewardService.collectReward` `[rewards, reason]` pairs, modern
 * `collectRewardSet` `{ context, reward: { rewards } }` sets (and set-style
 * payloads arriving on the legacy class), and unhandled methods on intake
 * classes routed through ./rewardIntake.js. EN16/FH-compare evidence: QI node
 * chests, event passes, antiques dealer claims, hidden rewards/incidents,
 * living-city pickups, reward calendar, task rewards, and event minigame
 * contexts all land here; the dealer uses `item_shop`/`item_exchange` in
 * both forms.
 */
const ROUTES_BY_REASON = new Map(
  Object.entries({
    spoilsOfWar: { source: 'himejiCastle', option: 'showGBRewards' },
    diplomaticGifts: { source: 'spaceCarrier', option: 'showGBRewards' },
    battlegrounds_conquest: {
      source: 'battleground',
      option: 'showGBGrewards',
    },
    guildExpedition: { source: 'expedition', option: 'showGErewards' },
    guild_expedition_reward_notification: {
      source: 'expedition',
      option: 'showGErewards',
    },
    item_exchange: { source: 'antiquesSales', option: 'showGBRewards' },
    item_shop: { source: 'antiquesShop', option: 'showGBRewards' },
    pvp_arena: { source: 'pvpArena', option: 'showGBRewards' },
    castle_system: { source: 'castleSystem', option: 'showRewards' },
    hidden_reward: { source: 'incident', option: 'showRewards' },
    living_city: { source: 'incident', option: 'showRewards' },
    default: { source: 'incident', option: 'showRewards' },
    shards: { source: 'shards', option: 'showRewards' },
    reward_calendar: { source: 'calendar', option: 'showRewards' },
    calendar_completion: { source: 'calendar', option: 'showRewards' },
    task_reward: { source: 'event', option: 'showRewards' },
    aid_all: { source: 'aid', option: 'showRewards' },
  }).map(([reason, route]) => [reason.toLowerCase(), route]),
);

/**
 * Resolve the reward section for a claim reason/context. The ordering is
 * load-bearing: QI markers win over the event wildcard (a
 * 'guild_raids_event_pass' context stays in the QI section), the event-pass
 * branch precedes the table, and the `event` wildcard only fires for
 * contexts that carry the token (FH: any context containing 'event').
 * Unknown reasons (main-city "collect all" aggregates, minigame contexts
 * without the event token) return null and stay unrouted until individually
 * triaged — no floodgates.
 */
function resolveRoute(reason, rewards, options, requestData) {
  if (typeof reason !== 'string' || !reason) return null;
  const lowered = reason.toLowerCase();
  // QI announces as exactly 'guild_raids' (node chests) or a variant
  // containing it (pass tiers, e.g. 'guild_raidsP'); keep them in one
  // section (forge-hammer fp-collector/stats second opinion).
  if (lowered.includes(GUILD_RAIDS_MARKER))
    return { source: 'qi', enabled: options.showRewards };
  if (lowered === 'event_pass') {
    // Pass claims carry their loot; route to QI when the payload is
    // guild_raids-marked, otherwise to the generic pass section.
    const source =
      mentionsGuildRaids([rewards, requestData]) ? 'qi' : 'eventPass';
    return { source, enabled: options.showRewards };
  }
  const route = ROUTES_BY_REASON.get(lowered);
  if (route) return { source: route.source, enabled: options[route.option] };
  if (lowered.includes('event'))
    return { source: 'event', enabled: options.showRewards };
  return null;
}

/**
 * Map the FH 'default' reason to its section. FH remaps the generic
 * 'default' claim reason by ORIGIN and MAP context
 * (js/web/fp-collector/js/fp-collector.js):
 * - advanceQuest origin: never reaches the mapper — RewardService hands the
 *   envelope to the quest collect ledger first; the null stays as the
 *   defensive gate so a stray generic remap can never claim quest loot;
 * - useItem origin: a chest opened from inventory (FH notes it as league
 *   reward) → the inventory section;
 * - cultural-outpost map (panel SETTLEMENT view, mirroring FH
 *   ActiveMap === 'cultural_outpost') → flying-island shards;
 * - otherwise hidden-reward/incident pickups → the incident section.
 */
function resolveDefaultSource({ originMethod, view } = {}) {
  if (originMethod === 'advanceQuest') return null;
  if (originMethod === 'useItem') return 'inventory';
  if (view === 'SETTLEMENT') return 'shards';
  return 'incident';
}

/**
 * Resolve the request method that produced a response, mirroring FH's
 * `postData[0].requestMethod` check, using the dispatcher context's
 * correlated requestPayload items (same convention as
 * GuildBattlegroundService.resolveRequestPayloadItems).
 */
function resolveOriginRequestMethod(msg, context) {
  return resolveCorrelatedRequest(msg, context)?.requestMethod || null;
}

/**
 * The batch's request entries, normalized (array, single object, or none).
 * Same convention as GuildBattlegroundService.resolveRequestPayloadItems;
 * exported so claim-shaped methods can be scanned across the WHOLE batch,
 * not only the correlated entry (live 2026-10-05 01:14:14: an event quest
 * pickup batched `advanceQuest` behind other requests while the post-claim
 * `getUpdates` push carried its own unmatched requestId).
 */
function requestPayloadItems(context) {
  if (Array.isArray(context?.requestPayload)) return context.requestPayload;
  if (context?.requestPayload && typeof context.requestPayload === 'object') {
    return [context.requestPayload];
  }
  return [];
}

/**
 * The correlated request entry (requestId match, batch head fallback).
 * FH event_pass QI attribution trusts REQUEST args over the reward payload;
 * expose the entry so callers can feed `request.requestData` into
 * mentionsGuildRaids alongside (or ahead of) payload markers.
 */
function resolveCorrelatedRequest(msg, context) {
  const items = requestPayloadItems(context);
  return (
    (msg?.requestId !== undefined ?
      items.find((r) => r && r.requestId === msg.requestId)
    : null) ||
    items[0] ||
    null
  );
}

/**
 * Publish rewards under one section, expanding chest/set payloads into
 * their contents (live pvp chests use `type: 'set'`; castle system daily
 * chests carry a plain rewards array) so containers never count twice.
 */
function publishRewards(list, state, source) {
  const publish = (payload) => {
    if (!payload || typeof payload !== 'object') return;
    if (Array.isArray(payload.rewards)) {
      for (const reward of payload.rewards) publish(reward);
      return;
    }
    state.setReward({ source, payload });
  };
  for (const payload of list) publish(payload);
}

module.exports = {
  GUILD_RAIDS_MARKER,
  RESOURCE_MAP_KEYS,
  isRewardShape,
  isLootContainer,
  isDomainStateEcho,
  isLootPayload,
  extractRewardPayloads,
  rewardsFromResourceMaps,
  gainsFromEnvelope,
  normalizeRewardEnvelope,
  mentionsGuildRaids,
  resolveRoute,
  resolveDefaultSource,
  resolveOriginRequestMethod,
  requestPayloadItems,
  resolveCorrelatedRequest,
  publishRewards,
};
module.exports.default = module.exports;
