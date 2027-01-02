# Startup and city metadata

## Client evidence · 2027-01-01

Two open FoE-Info panels exposed previously retained game JSON responses via
DevTools network history. In each panel one readable response array contained
the following messages, at zero-based positions within the same batch.

| Index | RPC                           | Observed responseData                              |
| ----- | ----------------------------- | -------------------------------------------------- |
| 46    | StaticDataService.getMetadata | Array of 40 descriptors                            |
| 49    | StartupService.getData        | Object including city_map, goodsList and user_data |

This is wire order in two retained batches. It does not establish an invariant,
the start time of either session, or when CDN definitions became usable.
MessagePriorityManager also gives metadata priority locally. Neither observation
proves the time of state commit or render.

All 40 descriptors in each sample had identifier, url and `__class__` fields.
None had an explicit hash, version, id or lastModified field. Each URL contained
a run of at least eight hexadecimal characters. That pattern alone does not
establish a revision scheme. Both lists contained the same identifiers.

```text
allies, ally_rarities, ally_types, battleground_buildings, battleground_colour,
battleground_leagues, battleground_trials, boost_metadata, buff_bar_groups,
building_categories, building_chains, building_entity_lookup, building_families,
building_sets, building_upgrade_paths, castle_system_levels, cop_cost_factors,
cop_tint_color, forge_plus, generic_building_states, great_building_tiers, grid,
guild_battleground_maps, idle_game, info_screens, life_support, limited_buildings,
mission_depths, mission_rarities, product_visualisations, province_rewards_lookup,
pvp_arena_leagues, pvp_arena_rewards, quest_tabs, research, research_eras,
selection_kits, translations, unit_types, unl_feature_teaser
```

The historical name building_upgrades was absent. Do not assume that
building_upgrade_paths has the same semantics. The building_entity_lookup URL
matched a retained request in each panel. One panel retained three matching requests,
two predating the sampled batch's completion. Selecting the first URL match
gave an unreadable body. In each panel exactly one matching request began after
the batch finished. Both later bodies decoded to arrays of 2,894 objects.
Every entry had a building_entity_ prefixed identifier and a URL containing
a run of at least eight hexadecimal characters. No entry had a hash or version
field. Timing does not identify the initiator or rule out earlier cached data.
Treat counts as observations only.

A separate 90-second live CDP window on two game tabs yielded four readable
game JSON responses and ten inbound WebSocket frames. Neither target RPC above
appeared in those HTTP responses. WebSocket payloads were not inspected.
No game navigation or replay was used.

## Local behavior and remaining question

[Freshness tests](../tests/msg/metadata-freshness.test.mjs) exercise the startup
render gate and real resolver with synthetic data, a mock clock, storage and fetch.
They supply the lookup and definition maps directly, bypassing transport and
MetadataService ingestion.

- For unrecognized URL formats a fresh disk entry can still win. For recognized
  city URLs, the resolver now records the suffix and rejects a known mismatch.
- With no initial URL, a disk hit can populate memory. A later resolver call
  with a new URL still uses that definition even after the disk age limit.
- Exactly seven days is accepted. One millisecond later, or with an incompatible
  storage schema, resolution uses the new URL when memory is empty.

The tests characterize the current policy. They do not endorse stale reads.
Before changing it, compare naturally observed lookup revisions for the same
entity across releases. Check whether changed URLs predict changed definition
fields and whether direct metadata ingestion replaces the old definition before
render. Use aggregate comparisons in memory and synthetic fixtures. Preserve
existing storage and test offline fallback before changing invalidation.

## Metadata versioning and ingestion · 2027-01-01

### Retained browser evidence

In each panel all 2,894 unique lookup entries had an id query parameter
matching the complete descriptor identifier, a hyphen and 40 hexadecimal
characters. Treat that suffix as opaque. Its length does not establish how
it was generated, what it covers or which revision is newer.

| Within-panel history | Lookup requests | Readable lookup bodies | Matching entity requests | Distinct entity identifiers | Conflicting suffixes |
| -------------------- | --------------- | ---------------------- | ------------------------ | --------------------------- | -------------------- |
| Sample 1             | 3               | 1                      | 353                      | 119                         | 0                    |
| Sample 2             | 1               | 1                      | 150                      | 150                         | 0                    |

Each history had one distinct lookup id parameter. Counts include repeated
requests and only entity ids matching the observed pattern and present in the
readable lookup. In each panel the last 20 exact URL matches returned readable
JSON containing asset_id, entity_levels and an id matching the identifier
without its building_entity_ prefix. These are request samples, not necessarily
distinct buildings. No cross-release comparison was possible. Repeated requests
alone cannot identify duplicated capture or determine the initiator.

### Synthetic ingestion experiments

[Ingestion order tests](../tests/msg/metadata-ingestion-order.test.mjs) use
the real raw dispatcher, metadata service, entity store, helper and startup
render gate. A and B are synthetic responses for one ID. B is current because
the test provides its lookup last. No suffix ordering is assumed.

| Arrival order                                              | Observed outcome                                                                                                                                                            |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lookup A, definition A, lookup B, startup                  | The gate finds A and renders without resolving. Delivering B updates the helper and store aliases. A subsequent startup sees B.                                             |
| Resolver starts A, lookup B, direct B, resolver finishes A | Before Phase 3, A replaced B in memory and mock storage. The regression now requires B at startup and no write of A.                                                        |
| Lookup A, lookup B, direct B, direct A                     | Before Phase 3 the late body replaced B. Both handlers now preserve B.                                                                                                      |
| One direct body with both handlers registered              | Both handlers receive the parsed suffix. One entity change is published for this fixture. This does not measure renders or duplicate delivery across browser capture paths. |

The direct router passes metaHash to both the direct handler and a synthetic
StaticDataService.getMetadata message. MetadataService routes by data shape.
Direct ingestion now checks recognized city revisions. Resolver downloads now
recheck their lookup before ingestion. These tests observe callbacks and
in-memory aliases, not a real panel.

### Phase 3 cache and download safeguards

Previously, initial storage and storage-change handlers forwarded every entry
with data. An eight-day-old version 1 entry and a fresh version 2 entry each
overwrote a direct definition in both paths. All four regression cases now
retain the direct definition through startup.

[Shared cache policy](../src/js/state/cityMetadataCache.js) applies to
metadata:cityEntities. Version 1 requires an entries object. Each accepted
entry needs an object payload and a finite positive numeric fetchedAt within
the last seven days, including the exact age boundary. Missing, future and
non-numeric timestamps are rejected. Legacy CityEntityDefs remains separate.
Reads do not rewrite storage. Normal batch writes prune invalid entries.
A pending startup can continue with an empty accepted set.

[Resolver tests](../tests/msg/metadata-recovery.test.mjs) cover a lookup
change during decode and a definition replacement while another download
holds up a batch. A discarded response does not trigger an automatic retry.
Startup can use an intervening definition or fall back to available data.
A subsequent resolution can request the current URL.

### Remaining validation

Older unexpired entries can lack revision provenance. A changed lookup alone does not invalidate existing definitions.
Compare future naturally received revisions before inferring release order.

### Direct city response ordering

For the observed building_entity_ identifier and 40 hex digit suffix,
MetadataService compares the exact suffix against the most recently ingested
live descriptor for that entity. This assumes lookup arrival order, without
ranking suffixes. A stored lookup cannot veto a live body. Both direct and
synthetic handlers check the URL against the body ID. Other shapes retain
the previous ingestion behavior.

Before a live lookup, bodies remain immediately usable. A mismatched body
after a live lookup waits. Both cases retain candidates by identifier and
suffix in memory so a later matching lookup can apply the body synchronously.
The 256 candidate FIFO limit is a conservative count limit, not a measured
memory budget. Eviction loses the chance to reconcile that candidate. A new
delivery can still apply once it passes dispatcher replay suppression.
Nothing here persists response candidates or initiates requests.

The synthetic callback skips a lookup array already processed directly by
object identity. This prevents replay across an await. Independent copies require a matching live descriptor to resolve conflicts.

In `directMetadata.js`, `routeDirectMetadata` now invokes the synthetic
`StaticDataService.getMetadata` fallback only when `directMetadataHandler` is
absent or throws (`!handledDirect`). Direct CDN metadata responses (including
the 2,894-entry `building_entity_lookup` list) are therefore processed once
instead of twice, removing the `handledLookups` `WeakSet` workaround from
`MetadataService.js`.

### Lookup lists and storage races

The same matching rule applies to a building_entity_lookup array when a
live StaticData descriptor supplies its recognized suffix. Up to two unmatched
lists are held separately from individual bodies. Before a descriptor, delivery
order still determines provisional results. A later matching descriptor can
select a retained list. Reordered top-level descriptors, partial lists and
world transitions remain open. The list limit is a count bound chosen to
allow two competing candidates. Profile actual memory before increasing it.

Snapshot and change hydration fill gaps in existing definitions and lookups.
New version 1 resolver entries include the recognized revision suffix only,
without adding a request URL to the entry. A known mismatch blocks reuse.
A recognized live lookup also excludes unversioned disk entries and legacy
definitions for that ID. Without live evidence, unversioned entries remain
available for offline startup. Data already in memory before a live lookup
can still be stale until a matching body arrives.

[Writer tests](../tests/msg/metadata-cache-pruning.test.mjs) exercise concurrent
merges, an independent Node worker holding a Web Lock, a failed read and
debounced lookup patches. A newer valid fetchedAt wins over an older write.
This timestamp measures local fetch time and cannot order CDN releases.
Same-key lookup conflicts still follow lock acquisition order. Cooperating
contexts must share a lock manager. Check that in real extension panels
before inferring browser-wide atomicity. No live conflict was observed.

### Live Brave validation, cross-world isolation and stale memory

Passive CDP inspection of the running Brave Origin Flatpak session verified
one active game tab and one DevTools window hosting `/devtools.html` and
`/panel.html` for `FoE-Info (DEV)` 0.0.835 on the same `chrome-extension://`
origin.

- **Web Locks scope:** Holding an ephemeral probe lock in `/panel.html`
  blocked `{ ifAvailable: true }` acquisition in `/devtools.html`
  (`heldMatches: 1`) and serialized a queued request until release
  (~419 ms wait against a ~459 ms hold). Only one `/panel.html` frame was
  open; two simultaneous `/panel.html` frames across separate DevTools
  windows remain to be re-confirmed when two game panels are open.
- **Top-level lookup format and list memory:** In retained panel HAR, 39 of
  40 `StaticDataService.getMetadata` descriptors matched
  `id=<identifier>-<40 hex>`, including `building_entity_lookup`. The
  retained `building_entity_lookup` body measured 647,639 JSON bytes for
  2,894 entries (485,574 string chars, ~971 KB UTF-16, one CDN host, all
  entries matching `cityRevision`) inside a 50.97 MB `JSHeapUsedSize` panel.
  Capping `earlyLists` at two unmatched lists keeps worst-case retained list
  memory to roughly 2–3 MB.
- **Existing storage shape:** Read-only inspection of `chrome.storage.local`
  found two known worlds, 5,829 `BuildingEntityLookup` entries across one
  CDN host, no legacy `CityEntityDefs` entries, and 68 valid version-1
  `metadata:cityEntities` entries, all 68 lacking a `revision` field.

Because real sessions hydrate unversioned disk entries before live lookups
arrive (and `building_entity_lookup` can download after `StartupService.getData`),
`cityMetadataCache.js` now tracks loaded in-memory revision provenance.
[Cross-world and stale-memory tests](../tests/msg/metadata-cross-world-and-stale.test.mjs)
reproduce and verify:

- Unversioned or older-revision in-memory entities are marked stale once a
  conflicting recognized live revision arrives (while offline startup without
  live evidence keeps unversioned entries usable).
- Startup detection, resolver reads, same-world storage changes and
  post-startup `metadataUpdated` events refresh stale in-memory definitions
  without deleting the previous entity, so CDN failure falls back once with
  the prior definition intact.
- `entityResolver.js` updates `cleanId` aliases pointing to a replaced
  entity without clobbering unrelated entities.
- Once a playable world is detected or switched, `metadata:cityEntities` and
  `BuildingEntityLookup` persist to `:<world>` keys while continuing to read
  legacy global keys as fallbacks without migration. Other worlds' scoped
  storage changes are ignored, and world transitions clear session lookups,
  deferred buffers, pending debounced patches and in-flight downloads from
  the prior world.

Reordered top-level descriptors, partial lookup lists, competing live
revisions across two simultaneously open worlds and live verification after
loading the updated build remain open.

### Pending renders during world changes

Discarding an old download still settles the resolver promise. Between a
world switch or reload and the next startup, that settlement could render
the old map through the fallback path. The session change now retires the
render run and timer immediately, clears startup and boost references and
prevents old refresh callbacks from recomputing a later map. Initial world
detection keeps its existing behavior. [Render barrier tests](../tests/msg/startup-render-barrier.test.mjs)
cover both transitions and a single completion of the next startup.

[Hydration tests](../tests/state/storage-metadata-hydrator.test.mjs) also
distinguish a handled storage key from usable data. With no pending startup,
expired or incompatible entries alone neither signal readiness nor replay
a previous startup. A pending startup can still proceed after the initial
snapshot with no usable entries, allowing resolution from other sources.

### Alias eviction and replacement cleanup

Two alias-index paths previously retained stale keys across eviction or
replacement:

- **`GreatBuildingRegistry` (`src/js/state/GreatBuildingRegistry.js`):**
  LRU eviction deleted the canonical entry before unindexing and fell back
  to `canonical.split('_')[1]`, leaving extra `entity_id` alias buckets and
  underscore-containing `eId` primary buckets orphaned in `byEid`. Alias-changing
  re-registrations also skipped retiring superseded buckets (including via the
  no-op early-return guard when only `entity_id` changed). A per-canonical
  filing ledger (`filedKeys`) now records every derived `byEid` key for each
  canonical entry, retires superseded buckets on re-registration, unindexes all
  filed buckets before deleting evicted entries, and clears on `reset()`.
  [Registry lifecycle tests](../tests/state/greatbuilding-registry-lifecycle.test.mjs)
  verify both lookup results and `getAliasIndex()` membership across eviction,
  underscore `eId` eviction, alias changes, world reset, and `0_` precedence.
- **Metadata entity aliases (`src/js/state/entityResolver.js`,
  `src/js/state/legacyEntityProxy.js`):** Replacing an entity in
  `metadataStore.entities` previously left old `asset_id`, removed
  `entity_levels` keys, and mismatched `building_entity_` keys pointing to
  stale objects, and switching from unprefixed to prefixed `id` skipped
  updating `cleanId`. `indexEntityAliases` now tracks indexed aliases per map
  and canonical `rawEntityId` in a `WeakMap` ledger, deleting only entries
  still pointing to the superseded object before re-indexing so unrelated
  entities are never clobbered. `legacyEntityProxy`'s `set` trap now delegates
  aliased updates through `store.registerEntity` and avoids writing redundant
  untracked keys when `peekEntity` already resolves the canonical entry.
  [Resolver tests](../tests/state/entity-resolver.test.mjs) and
  [store tests](../tests/state/metadata-store.test.mjs) verify index membership
  and lookup results.

### Reload reset, descriptor ordering and deduplication · 2027-01-01

A passive HAR scan of the active Brave FoE-Info panel (2,168 total entries;
66 `/game/json` requests, 8 with readable bodies; 620 GET CDN metadata
requests including 4 `building_entity_lookup` requests) established:

- Readable `/game/json` batches carried strictly monotonic `requestId` values
  (`1..2`, `3`, `5`, `6`, `7`, `11`, `12..13`, `14`; 0 regressions), with one
  `StaticDataService.getMetadata` batch at `requestId: 2` (synthetic direct CDN
  routing uses `requestId: 0`).
- Read-only inspection of the live `DedupCache` (251 entries: 60 `/game/json`,
  191 metadata, 0 `wss:` keys) showed zero `{"text":null}` keys while the panel
  was backgrounded (MAIN-world intake only) and highlighted that `wss:` frames
  were not entering `DedupCache`, warranting future passive inspection of the
  live WebSocket URL path against `isFoeWebSocketUrl`.

Five initially failing regression cases reproduced and verified fixes for:

- **Full-body and request-payload hashing (`dedupCache.js`):** Equal-length
  responses differing only in the middle and request payloads differing past
  120 characters no longer collide.
- **Dual-path GET deduplication (`devtools.mjs`, `requestPayload.js`):**
  DevTools previously wrapped empty GET bodies as `{ postData: { text: null } }`,
  causing `extractRequestPayload` to return `{ text: null }` while MAIN-world
  passed `null` and bypassing deduplication on GET CDN metadata fetches. Both
  paths now normalize empty GET payloads to `null`.
- **Same-world reload reset (`networkBridge.js`, `cityMetadataCache.js`,
  `MetadataService.js`, `MetadataResolver.js`):** `devtools.network.onNavigated`
  to the same world now advances dispatch generation, clears `DedupCache`,
  increments the metadata session generation, clears `liveRevisions`,
  `earlyBodies`, `earlyLists`, pending debounced lookup patches and stale-refresh
  tokens, and discards pre-reload in-flight resolver downloads while keeping
  same-world fallback lookups and entities intact.
- **Top-level descriptor ordering (`MetadataService.js`):** Within a session,
  an out-of-order `StaticDataService.getMetadata` RPC response with a lower
  positive `requestId` cannot overwrite a newer top-level descriptor batch; the
  watermark resets on reload and world switches.

Still open: confirm two-panel Web Lock sharing when two game panels are open,
measure live capture overlap with the FoE-Info panel focused (and inspect the
live WebSocket endpoint path), check whether FoE ever emits partial
`building_entity_lookup` payloads, and observe the updated build after
reloading the unpacked extension.

### Two-panel Web Lock validation and live WebSocket `/socket/` intake · 2027-01-01

Passive CDP inspection of two simultaneously open game tabs and DevTools
windows in the same Brave profile (both hosting `FoE-Info (DEV)` `0.0.835`
`/panel.html` on one shared `chrome-extension://` origin) verified:

- **Two-panel Web Locks sharing:** Holding an ephemeral probe lock in Panel 0
  (`709 ms`) blocked `{ ifAvailable: true }` in Panel 1 (`heldMatches: 1`,
  `immediateAcquired: false`) and serialized Panel 1's queued acquisition
  (`624 ms` wait). Separate browser profiles remain isolated by Brave with
  distinct `chrome.storage.local` databases.
- **Live verification of `aea423d`:** Both panels ran the updated build
  (`185/185` and `144/144` hash-formatted `DedupCache` keys, `0`
  `{"text":null}` keys), with 2 world-scoped `metadata:cityEntities:<world>`
  keys, 2 world-scoped `BuildingEntityLookup:<world>` keys, and **156** cached
  city entities carrying 40-hex `revision` fields. Retained
  `building_entity_lookup` again contained 2,894 entries.
- **Live WebSocket endpoint and frame shapes:** Retained HAR and a 20-second
  passive CDP observation across both game tabs established that FoE's live
  WebSocket connects to `wss://<world>.forgeofempires.com/socket/` (no query
  string, default port). Observed frames included `PING`/`PONG` heartbeats,
  inbound `ServerResponse` JSON arrays
  (`FriendsTavernService.getSittingPlayersCount`,
  `SocketAuthenticationService.authWithToken`, `ChatService.joinChat`,
  `ChatService.messages`) and inbound single `ServerResponse` JSON objects
  (`ChatService.message`).

Previously, both `xhrInterceptor.js` (`isFoeWebSocketUrl`) and
`intakePolicy.js` (`evaluateRequestOrigin`) allowed only `/game/json` and
`/metadata`, causing 100% of live `/socket/` WebSocket frames to be dropped
(`wsKeys: 0` in `DedupCache`). Both allowlists now accept `/socket` and
`/socket/` **strictly** for `wss:` on trusted `*.forgeofempires.com` game
hosts while continuing to reject `https:` `/socket/`, `ws:`, CDN `/socket/`,
lookalike `/socketish`, and untrusted hosts.

Remaining open: observe `wss:` entries populating `DedupCache` after reloading
the dev build with the `/socket/` fix, measure live HTTP capture overlap with
a panel focused, and check whether FoE ever sends partial
`building_entity_lookup` payloads.

### Live `37b5620` reload verification and FriendsTavernService protocol · 2027-01-01

After reloading `FoE-Info (DEV)` `0.0.835` (`37b5620`) and both game tabs
(`en7` and `en16`), passive CDP observation over a 20-second reload window plus
read-only panel snapshots verified:

- **Live WebSocket `/socket/` intake (`20d69a6`):** `wss:` entries populated
  `DedupCache` on both panels (`11` WS keys on `en7`, actively growing during
  observation; `7` on `en16`) and dispatched through `MessageDispatcher` into
  `window.foeRpcLog` (`FriendsTavernService.getSittingPlayersCount`,
  `SocketAuthenticationService.authWithToken`, `joinConnectionPool`,
  `leaveConnectionPool`, `ChatService.joinChat`, `ChatService.messages`,
  `ConversationService.getUpdatedMessage`,
  `ConversationService.getConversationUpdate`).
- **Direct CDN single-dispatch (`b2adc65`):** `138` direct CDN metadata
  responses on `en7` and `171` on `en16` each produced `staticDataCount: 1` in
  `window.foeRpcLog` (only the genuine startup RPC
  `StaticDataService.getMetadata`).
- **HTTP coverage, deduplication and versioned caches:** Every non-empty
  `/game/json` response (`7/7` on `en7`, `6/6` on `en16`; HAR entry `0` on each
  world was an empty `bodyLen: 0` POST) and every `/metadata` response reached
  `DedupCache`, with `0` duplicate HTTP `requestId` dispatches, `0`
  `{"text":null}` keys, `87/87` (`en7`) and `93/93` (`en16`) versioned
  `metadata:cityEntities:<world>` entries, `5,829` entries in each
  `BuildingEntityLookup:<world>`, and `2,894` entries in both retained
  `building_entity_lookup` HAR payloads. Both panels, both `devtools.html`
  frames and both game tabs recorded `0` console errors and `0` uncaught
  exceptions.
- **Verified `FriendsTavernService` wire shapes (live `en7` + `en16` + fixture):**
  - `FriendsTavernService.getOtherTavernStates` (`112` entries on `en7`, `117`
    on `en16`, `126` in fixture): `OtherTavernState.state` is **omitted** for
    visitable taverns (and `sittingPlayerCount` is omitted when `0`, i.e., an
    empty tavern). Observed explicit non-visitable states are `noChair`,
    `isSitting`, `alreadyVisited`, and `notFriend` (live on `en7` and `en16`).
    `OtherTavernState` now defaults omitted `state` to `'canSit'` only when
    `sittingPlayerCount < unlockedChairCount` (otherwise `'noChair'`) and uses
    an allowlist (`state === 'canSit' && sittingPlayerCount < unlockedChairCount`)
    in `canSit()`.
  - `FriendsTavernService.getSittingPlayersCount` (observed on `4+` live WS
    frames across `en7`/`en16` and in the fixture): `responseData` is a
    3-number tuple `[ownerId, unlockedChairCount, sittingPlayerCount]` emitted
    for both the player's own tavern (not in `otherTavernStates`) and friends'
    taverns (`6/7` live updates on `en7` matched an `otherTavernStates` owner).
    `FriendsTavernService.getSittingPlayersCount` now extracts `ownerId`,
    `unlockedChairCount` and `count` (`sittingPlayerCount`), updates the
    matching `otherTavernStates` entry's chair counts without mutating its
    `state` (whether FoE transitions `noChair` back to visitable via
    `getSittingPlayersCount` alone remains unverified), and preserves own-tavern
    `sittingCount` when friend WebSocket updates arrive.
- **Live tavern clear & Visit All sequence (observed across `en7` and `en16`):**
  - Startup (`requestId: 2`): `FriendsTavernService.getSittingPlayersCount`
    arrived 1 ms before `getOtherTavernStates` with `[ownPlayerId, 16, 16]`
    (`matchedOtherTavern: false`).
  - Opening own tavern: `FriendsTavernService.getConfig` (`TavernConfig`: 18
    customizations, 7 table unlock costs, 16 chair unlock costs) followed by
    `FriendsTavernService.getOwnTavern` (`OwnTavern` with `view: TavernView`,
    `unlockedChairs: 16`, `visitors: 16`).
  - Clearing own tavern (`FriendsTavernService.collectReward`): same HTTP
    response batch returned `FriendsTavernService.getSittingPlayersCount` with
    `[ownPlayerId, 16, 0]` (`matchedOtherTavern: false`) alongside
    `collectReward` (`Success`) and `ResourceService.getPlayerResourceBag`,
    followed by `FriendsTavernService.getOwnTavern` (`visitors: 0`). Observed
    identically on both `en7` and `en16`.
  - Visiting all friends (`VisitAllService.start` -> `VisitAllService.getState`
    returning `VisitAllOngoingState { totalFriends, queuedPlayerIds }` on
    `en7`): streamed **36 consecutive WebSocket
    `FriendsTavernService.getSittingPlayersCount`** frames (`requestId: null`),
    matching **36/36** friends with omitted `state` (`33` with prior
    `sittingPlayerCount > 0` plus all `3` empty taverns with omitted
    `sittingPlayerCount`, incrementing `0 -> 1`, as well as 13-chair and
    14-chair taverns). On `en16`, a live WS `getSittingPlayersCount` also
    arrived for an `isSitting` friend (`15 -> 16`) when another player took the
    last chair, confirming friend broadcasts must neither overwrite own-tavern
    `sittingCount` nor alter `isSitting` availability.
- **Memory baseline (shared extension renderer process):** `JSHeapUsedSize`
  moved from `26.4 MB` (before game reload) to `~103.4 MB` steady-state across
  two open panels (`~50 MB`/panel). In DEV debug mode, `window.foeRpcLog`
  retained `3.25 MB` JSON chars on `en7` (`55` entries) and `3.03 MB` on `en16`
  (`50` entries), led by `OutpostService.getAll` (`~1.49 MB`),
  `InventoryService.getItems` (`407–529 KB`), `StartupService.getData`
  (`373–385 KB`), `OtherPlayerService.getSocialList` (`245–333 KB`), and
  `ResourceService.getResourceDefinitions` (`222 KB`). Production mode stores
  only `"Class.method"` strings.

Remaining open: measure live dual HTTP capture overlap (`devtools.mjs` vs
MAIN-world `xhrInterceptor.js`), profile non-debug panel memory retention,
verify whether `noChair` flips to visitable on `getSittingPlayersCount` alone,
and check whether FoE ever sends partial `building_entity_lookup` payloads.

## Live PvP Arena & Battlefield RPC shapes · 2027-01-02

Passive CDP observation of 10 PvP Arena battles (HTTP `/game/json`, no raw
identities saved) verified the following wire shapes:

| RPC (`requestClass.requestMethod`)             | Observed `responseData` shape                                                                                   | Notes                                                                                                                                                             |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PVPArenaService.getOverview`                  | `PVPArenaOverview { currentPlayer, nextRefreshAt, opponents[3], actions[30] }`                                  | Opponents expose `opponentId`, `opposingPlayer`, `rewardPoints`, `difficulty`, `era`, `defenseArmyBoosts { attackBoost, defenseBoost }`.                          |
| `PVPArenaService.getRankingOverview`           | `PVPArenaRankingOverview { leagueLastSeasonPoints, globalPosition, agePosition, guildPosition, guildMembers }`  | Sent on overview open and after each battle.                                                                                                                      |
| `PVPArenaService.updatePlayer`                 | `PVPArenaPlayer { player, rankingPoints }`                                                                      | Sent after each battle.                                                                                                                                           |
| `PVPArenaService.addLog`                       | `PVPArenaAction { time, otherPlayer, rankingPointsChange, type }`                                               | Sent after each battle.                                                                                                                                           |
| `PVPArenaService.updateOpponents`              | `PVPArenaOpponent[3]`                                                                                           | Refreshed opponent choices after each battle.                                                                                                                     |
| `BattlefieldService.startByBattleType`         | `BattleRealm { battleId, battleType, attackerPlayerId, startTime, ais, isAutoBattle, state: BattleRealmState }` | `state` includes `winnerBit` (`1` attacker / `2` defender), `unitsOrder`, `retiredUnits`, `round`, `ranking_data { winner, mood_factor, pvpArenaRankingPoints }`. |
| `ArmyUnitManagementService.getArmyInfo`        | `ArmyInfo { units: ArmyUnitStack[], counts: UnitCount[], templates: ArmyPoolTemplate[] }`                       | Sent only when Army Management is opened or units are replaced — **not** pushed automatically after the final battle.                                             |
| `ArmyUnitManagementService.saveTemplate`       | `{ __class__: "Success" }`                                                                                      | Army template updates; deferred.                                                                                                                                  |
| `RewardService.collectReward`                  | `[GenericReward[], "pvp_arena"]`                                                                                | Observed `good` (`nanoparticles`), `resource` (`strategy_points`), and `unit` (`exo_soldier`).                                                                    |
| `ResourceShopService.getContexts` / `buyOffer` | `ResourceShopOfferContext[]` / `ResourceShopOffer[]`                                                            | Buying extra `pvp_arena_attempt` refills (tracked in `ResourceService.getPlayerAutoRefills`).                                                                     |

- **Dead transformed Rogues in `BattlefieldService`:** Across all 10 PvP Arena
  battles (including full defeats where Rogues transformed before dying),
  friendly units with `teamFlag === 1` and `currentHitpoints <= 0` in
  `state.unitsOrder` / `state.retiredUnits` still reported their original
  `unitTypeId` (`"rogue"`, `"hover_tank"`), matching the subsequent
  `ArmyUnitManagementService.getArmyInfo` deltas 100% (`-10` rogues, `-6` hover
  tanks across battles 1–9, plus `-1` rogue on battle 10 before Army Management
  was reopened).
- **Per-fight server broadcasts:** Each PvP Arena fight also triggered a full
  `CityMapService.getEntities` (`259` entities) and `QuestService.getUpdates`
  (`13` quests) response.

## Live GE & Heroic Endeavor RPC shapes · 2027-01-02

Passive CDP observation of Guild Expedition (including 2-wave encounters) and
Heroic Endeavor battles (HTTP `/game/json`, no raw identities saved) verified
the following additional wire shapes for future reference:

| RPC (`requestClass.requestMethod`)                         | Observed `responseData` shape                                                                                                                                                       | Notes                                                                                                                                           |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `ChampionshipService.getOverview`                          | `ChampionshipOverview { ranking[], rankingOverview { completionRanking[] }, participants[], rewards[], contributionRankingRewards[], completionRankingRewards[], refreshInterval }` | Handled by GE Championship panel.                                                                                                               |
| `GuildExpeditionService.getContributionList`               | `GuildExpeditionContribution[] { player, expeditionPoints, solvedEncounters, contributionDifficulty, currentTrial }`                                                                | Handled by GE Contribution panel; exposes each guild member's `currentTrial`.                                                                   |
| `GuildExpeditionService.getState`                          | `GuildExpeditionState[] { currentEntityId, difficulty }`                                                                                                                            | Unhandled; tracks current GE encounter position and difficulty.                                                                                 |
| `GuildExpeditionService.getSection`                        | `GuildExpeditionSection { rewards[], encounters[] { id, battleType, armyWaves[], placedBuildings[], buildingSlots, availableBuildings[], costs } }`                                 | Unhandled; GE map section layout, wave lists, and fortification slots.                                                                          |
| `GuildExpeditionService.getDifficulties`                   | `GuildExpeditionDifficulty[5] { description, unlocked }`                                                                                                                            | Unhandled; unlocked GE difficulty tiers.                                                                                                        |
| `GuildExpeditionService.openChest`                         | `GenericReward { type, subType, amount, id, name, description, iconAssetName, flags, boostValue }`                                                                                  | Unhandled directly; chest loot also arrives via `RewardService.collectReward` (`guildExpedition`).                                              |
| `GuildExpeditionService.markContributionNotificationsRead` | `{ __class__: "Success" }`                                                                                                                                                          | Unhandled notification ack.                                                                                                                     |
| `BattlefieldService.startByBattleType` (GE 2-wave)         | `BattleRealm { battleId, battleType: GuildExpeditionBattleType { era, type: "guild_expedition", currentWaveId?, totalWaves, encounterId }, state }`                                 | Each wave gets its own `battleId`; wave 1 omits `currentWaveId`, wave 2 sets `currentWaveId: 1`; dead friendly `unitId`s are distinct per wave. |
| `BattlefieldService.startByBattleType` (Heroic Endeavor)   | `BattleRealm { battleId, battleType: { type: "quest_battle", totalWaves }, state }`                                                                                                 | Standard main-city units; handled by optimistic `BattlefieldService` loss tracking.                                                             |
| `BattlefieldService.getArmyPreview`                        | `Army[] { id, units[], fightType }`                                                                                                                                                 | Unhandled enemy army preview shown before starting a fight.                                                                                     |
| `QuestService.getSeasonUpdate`                             | `QuestSeason { type: "ReplayableSeason_Allies_Fight_a", count, progress }`                                                                                                          | Unhandled Heroic Endeavor season task progress counter.                                                                                         |
| `ResourceService.getCappedResources`                       | `string[]`                                                                                                                                                                          | Unhandled list of capped resource identifiers.                                                                                                  |

## Live Quantum Incursions (QI) RPC shapes · 2027-01-02

Passive CDP observation of an active Quantum Incursions session on `en7` (QI
map, QI championship leaderboard, QI member activity overview, QI settlement
entry, and 7 QI 2-wave battles; HTTP `/game/json`, no raw identities saved)
verified the following live wire shapes:

| RPC (`requestClass.requestMethod`)                                 | Observed `responseData` shape                                                                                                                                                              | Notes                                                                                                                                                        |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GuildRaidsService.getState`                                       | `GuildRaidsRunningState { description, championship, endsAt, guildRaidsType, raidInstance }`                                                                                               | Switches view to `QI`.                                                                                                                                       |
| `GuildRaidsService.getInstance`                                    | `GuildRaidsInstance { difficultyLevel, raidName, assetContext, eraContext, outpostContent, poolId, rewardDeck, freeRewardDeckRewards, wasMapVisited, wasSettlementVisited, expiresAt }`    | Emitted after QI battle completion; unhandled.                                                                                                               |
| `GuildRaidsService.getMemberActivityOverview`                      | `GuildRaidsMemberActivityOverview { rows[] { player { player_id, name, avatar, era }, actionPoints, progressContribution } }`                                                              | Handled by `GuildRaidsService`; diffs against persisted `<GameOrigin>_qiPerformance` and displays previous `<GameOrigin>_qiTime`.                            |
| `GuildRaidsMapService.getOverview`                                 | `GuildRaidsMapOverview { currentNode, nodes, choiceNodeRoutes }`                                                                                                                           | Switches view to `QI`.                                                                                                                                       |
| `GuildRaidsMapService.getNodeExtendedInfo`                         | `GuildRaidsMapNodeExtendedFightInfo { actionProgress, reward, contributorsCount, preferredUnitIds, preferredUnitMultiplier, cost }`                                                        | Deferred.                                                                                                                                                    |
| `GuildRaidsMapService.move`                                        | `{ __class__: "Success" }`                                                                                                                                                                 | Unhandled node movement ack.                                                                                                                                 |
| `GuildRaidsOutpostService.getOutpost`                              | `GuildRaidsOutpost { id, content, name, gridId, populationResourceId, primaryResourceId, secondaryResourceId, goodsResourceIds, unlockedBuildings, moodLevels, buildingSelectionOptions }` | Deferred.                                                                                                                                                    |
| `GuildRaidsOutpostService.selectSlots` / `updateUnlockedBuildings` | `{ __class__: "Success" }` / `string[39]`                                                                                                                                                  | Unhandled QI settlement building slot picks.                                                                                                                 |
| `CityMapService.getCityMap` (`requestData: ["guild_raids"]`)       | `CityMap { gridId: "guild_raids", entities[] (`H_GuildRaids*`, `I_GuildRaids*`), unlocked_areas, blocked_areas, tilesets, timeReductionConfig }`                                           | Handled by `CityMapService.handleGetCityMap` (`gridId === "guild_raids"` -> `QI`).                                                                           |
| `RankingService.searchRanking` (`value: "guild_raids"`)            | `RankingList { length, rankings[50] (GuildRaidsClanGlobalRanking { rank, clan, points, championshipsWon, reward }), category, search_successful }`                                         | Handled by `GuildRaidsService`; switches view to `QI` only when `guild_raids` ranking is detected.                                                           |
| `ArmyUnitManagementService.getArmyInfo` (QI)                       | `ArmyInfo { units[], counts[] (`guild_raids_*`), templates[] }` with `requestData: [{ __class__: "ArmyContext", battleType: "guild_raids" }]`                                              | Live QI unit IDs use the **`guild_raids_`** prefix (`guild_raids_spearman`, `guild_raids_catapult`, etc.). Ignored by main-city `ArmyUnitManagementService`. |
| `BattlefieldService.startByBattleType` (QI)                        | `BattleRealm { battleId, battleType: GuildRaidsBattleType { type: "guild_raids", era: "StoneAge", totalWaves, nodeId }, state }`                                                           | Excluded from main-city optimistic battle loss tracking via both `battleType.type === "guild_raids"` and `guild_raids_*` unit prefix.                        |
| `RewardService.collectRewardSet` / `collectReward` (QI)            | `CollectedRewardSet { reward, context: "guild_raids" }` / `[GenericReward[], "guild_raids"]` (e.g., `guild_raids_currency`)                                                                | Not currently routed into `#rewards`.                                                                                                                        |
