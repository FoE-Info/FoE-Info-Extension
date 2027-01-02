# FoE-Info Extension — Software Architecture

FoE-Info is a Chrome Manifest V3 (MV3) extension for Forge of Empires. It observes the game's live InnoGames JSON-RPC traffic and parses it into economic, combat, guild, and city state views, with no game mutation, request injection, or botting.

Two read-only intake paths target the same dispatcher. The
[DevTools sibling bridge fix](maintenance.md#2027-01-01--phase-3-devtools-sibling-handshake-and-no-backlog-delivery)
repaired host/panel authentication when Chromium DevTools hosts `devtools.html`
and `panel.html` as siblings, updated `request.getContent()` handling for both
`webextension-polyfill`'s zero-argument Promise API and native Chromium's
`{ content, encoding }` result object, and removed the DevTools host backlog in
favor of a shared one-second delivery deadline.

1. The DevTools network listener (`src/js/devtools.mjs`) is the documented primary path. It consumes the inspected tab's network events while the panel is shown and ready, dropping pre-readiness, post-navigation, hidden-panel, and expired reads rather than buffering a replay backlog.
2. The MAIN-world content-script observer (`src/js/protocol/xhrInterceptor.js` + `src/js/protocol/contentBridge.mjs`) is injected at `document_start` into `https://*.forgeofempires.com/game/*` in every build target. It wraps the page's `XMLHttpRequest`/`fetch`/`WebSocket` interfaces to observe `/game/json` and metadata traffic the DevTools listener may miss, and forwards envelopes through the ISOLATED-world bridge. Live `/socket/` WebSocket endpoints are rejected by both `xhrInterceptor.js` and `utils/intakePolicy.js` and are not dispatched.

Neither path issues a game request or injects a DOM node. The [security architecture](security-architecture.md) describes what each path observes and authenticates.

## Core Data Pipeline

```text
InnoGames CDN & Game Client (RPC)
       │ (JSON-RPC network requests & responses)
       ├──────────────► DevTools Network Listener (`src/js/devtools.mjs`)
       │                        │
       └─ (page network APIs) ──► MAIN-world XHR Interceptor
                                    (`src/js/protocol/xhrInterceptor.js`)
                                    │ → ISOLATED-world Content Bridge
                                    │   (`src/js/protocol/contentBridge.mjs`)
                                    ▼
                         Network Listener (`src/js/protocol/networkListener.js`)
       │ (envelopes: requestData, responseData)
       ▼
Message Dispatcher (`src/js/protocol/MessageDispatcher.js`)
       │ (routes to registered services by serviceName.methodName)
       ├──► CityProductionService (`src/js/msg/CityProductionService.js`)
       ├──► GreatBuildingsService (`src/js/msg/GreatBuildingsService.js`)
       ├──► GuildBattlegroundService (`src/js/msg/GuildBattlegroundService.js`)
       ├──► GuildExpeditionService (`src/js/msg/GuildExpeditionService.js`)
       ├──► ArmyUnitManagementService (`src/js/msg/ArmyUnitManagementService.js`)
       ├──► HiddenRewardService (`src/js/msg/HiddenRewardService.js`)
       └──► Other Domain Services (`src/js/msg/`)
             │
             ├──► State Store (`src/js/state/`) — In-memory session state & live dynamic metadata
             │
             ├──► Pure Calculators (`src/js/calc/`) — Boosts, GB locks, era mappings, harvest yields
             │
             ▼
Modular UI Renderers (`src/js/ui/render*Panel.js`)
       │ (DOM generation, badge counts, tables, tooltips)
       ▼
DevTools Panel Viewport (`src/chrome/panel.html`)
```

## Packet Ordering and Replay Suppression

`protocol/networkListener.js` serializes calls to `MessageDispatcher.dispatchRaw`
through `enqueueOrderedDispatch`. Ordering follows entry into this promise chain;
sequence numbers do not drive a reorder buffer. Each call waits for the previous
dispatch to settle, including parsing and awaited service handlers. This prevents
a later small packet from overtaking an earlier packet that yields before parsing,
at the cost of delaying packets behind a slow dispatch. A rejected dispatch does
not poison the chain; `processContentDirect` logs dispatch exceptions.

`utils/intakePolicy.js` owns world/session generation tokens. The listener checks
tokens before enqueueing and again immediately before dispatch, rejecting queued
work from a superseded generation. These checks do not cancel a dispatch already
running, and calls without a token are accepted by the token policy. Direct calls
to the dispatcher bypass the listener's cross-packet sequencing.

Within a packet, `protocol/rawDispatchPipeline.js` decodes the body, checks the
dispatcher-owned dedup cache, parses JSON, correlates request data, and routes
direct metadata or an RPC batch. `protocol/batchExecutor.js` awaits messages in
priority-sorted order, isolates message failures, and yields periodically. Batch
priority is distinct from the listener's packet admission order.

`protocol/dedupCache.js` defaults to a one-second window and 500 entries. Its key
combines URL, decoded body length, a deterministic 64-bit (dual 32-bit) hash of
the full decoded body, and the length and hash of the normalized request payload.
DevTools GET/empty-body extraction (`devtools.mjs`) and `protocol/requestPayload.js`
normalize absent request bodies to `null` so MAIN-world and DevTools paths
produce identical keys for GET CDN metadata requests. Cache insertion precedes
JSON parsing, so even a parse failure can suppress an immediate matching replay.
A cache hit does not extend its timestamp, and capacity eviction removes the
first key in insertion order. Same-world page reloads via `devtools.network.onNavigated`
advance the dispatch generation, clear the dedup cache, clear session metadata
buffers/revisions, and invalidate in-flight resolver downloads while retaining
same-world fallback lookups and definitions.

## Startup Metadata and Render Coordination

The resolver and both storage hydration paths use the
[city cache policy](game-data.md#phase-3-cache-and-download-safeguards).
After asynchronous decoding, the resolver yields to an intervening definition
and discards results whose lookup URL changed. It checks the selected URL and
definition identity again before merging a batch into persistent storage.
These guards apply to resolver downloads. Direct CDN dispatch routes to `directMetadataHandler` first and falls back to a
synthetic `StaticDataService.getMetadata` message only when no direct handler
is registered or the direct handler throws. Direct CDN dispatch uses
[session lookup matching](game-data.md#direct-city-response-ordering) in
MetadataService. The direct and fallback routes share the same candidate
buffer. Storage hydration does not establish a live revision.

[Metadata persistence](game-data.md#lookup-lists-and-storage-races) uses a
Web Lock per storage key around read, merge and write. When a playable world
is active, `metadata:cityEntities` and `BuildingEntityLookup` persist to
`:<world>` keys while keeping legacy global keys intact as read-only
fallbacks; other worlds' scoped storage events are ignored, and world
switches clear prior-world lookup state, deferred buffers, pending lookup
patches and in-flight downloads. The resolver rereads disk instead of
retaining a private snapshot. Lookup debounce collects only locally ingested
keys and persists one canonical key per entry while pruning legacy
`building_entity_<id>` duplicates. Storage hydration cannot echo the entire
lookup back. Unavailable locks or failed reads skip persistence and leave
memory usable. An incompatible city cache version is left intact. Loaded
in-memory revision provenance lets startup, resolver, and post-startup
`metadataUpdated` handlers refresh stale definitions without removing fallback
entities on CDN failure.

To keep panel memory and `chrome.storage.local` footprint bounded,
`state/cityEntityCompactor.js` idempotently compacts `CityEntity` /
`GenericCityEntity` payloads on ingestion (`MetadataResolver.processCityEntity`)
and persistence (transparently compacting legacy version-1 disk entries on
write) to the fields consumed by calculators, registries, and UI across all
eras. `MetadataService` restricts its `(id && name)` fallback to classless
payloads so non-city metadata classes do not leak into `metadataStore.entities`,
and projects Castle System and Historical Ally metadata on ingestion.
`utils/storage.js` excludes bulky metadata keys (`CityEntityDefs`,
`metadata:cityEntities*`, `BuildingEntityLookup*`) from the in-memory
`storageCache` mirror.

`msg/StartupService.js` retains the latest startup payload and derived city
context. After processing city entities, `scheduleStartupRender` checks the
original city map for missing entity definitions. Missing definitions install a
loading placeholder through `state/StartupRenderState.js` and start resolution
through `msg/MetadataService.js` and `msg/MetadataResolver.js`. Successful
resolution releases the render barrier and reruns startup processing with the
saved payload, so aggregates incorporate the new metadata before rendering.

The default three-second timer only warns and retains the placeholder while
resolution is pending. A resolver failure, or a promise that settles without
calling the update callback, releases the barrier and renders the available
context. Each scheduled run has an identity guard: completion from a superseded
run cannot release the current run's barrier. `renderLiveCityStats` uses
`renderWhenStartupReady`, including when called by metadata subscriptions, to
avoid replacing the placeholder with intermediate aggregates.

`state/MetadataStore.js` owns entity aliases and metadata subscriptions.
`subscribeMetadataRenders` in the startup service coalesces notifications over
50 milliseconds, then refreshes collection times, notifies Blue Galaxy state,
and attempts the guarded city stats render, yielding between those steps, and
cancels any pending timer on unsubscribe. This subscription is installed against
the module's singleton store; the `createStartupService` factory passes injected
stores into entity processing but does not install a separate subscription for
them. `MetadataStore.reset()` clears cached data and readiness state while
preserving attached subscribers, and `subscribe()` is Set-idempotent on
reattachment.

## Architectural Layers

| Layer            | Path               | Responsibility                                                   | Invariants                                                              |
| :--------------- | :----------------- | :--------------------------------------------------------------- | :---------------------------------------------------------------------- |
| **Protocol**     | `src/js/protocol/` | Network interception, payload extraction, and route registration | Passive only; zero write-backs to game client                           |
| **Services**     | `src/js/msg/`      | InnoGames JSON-RPC service handlers (`*Service.js`)              | Single responsibility; decouples RPC from DOM                           |
| **Calculators**  | `src/js/calc/`     | Mathematical domain logic (boosts, GB investment, harvest yield) | Pure functions; zero DOM, zero jQuery, BigNumber precision for FP/locks |
| **State**        | `src/js/state/`    | Session state stores and dynamic metadata lookups                | 100% dynamic from live RPC; zero static game JSON                       |
| **UI Renderers** | `src/js/ui/`       | Modular DOM templates, card builders, event listeners            | Bootstrap 5.3, scoped CSS, accessibility, strict sanitization           |
| **Utilities**    | `src/js/utils/`    | Shared helpers: scoped logger, i18n dictionaries, storage        | Scoped loggers (`createLogger`) per module                              |
| **Parsers**      | `src/js/parsers/`  | Game-payload parsers feeding state and services                  | Pure transforms; no DOM, no network                                     |
| **Bindings**     | `src/js/fn/`       | Feature-scoped UI bindings and DOM helpers                       | Own their markup; reuse `utils/` helpers instead of duplicating them    |
| **View State**   | `src/js/vars/`     | Panel option and view state                                      | No business rules; no RPC knowledge                                     |

## Non-Negotiable Architectural Invariants

Module cohesion is a development boundary; the decision procedure and historical debt policy live in [repository contracts](repository-contracts.md).

- Game metadata streams strictly from the live InnoGames CDN and RPC responses. No entity dumps or static game JSON inside `src/`.
- No botting, automation, active clicking, or request injection into the game client. The MAIN-world interceptor observes the page's network interfaces; it never sends a request on the player's behalf.
- Forge points, Great Building locks, treasury deposits, and boost calculations must preserve exact arithmetic without floating-point drift.
- Every service, calculator, and renderer instantiates a scoped logger via `createLogger('ModuleName')`.

## Panel Bootstrap components

[panelBootstrap.mjs](../src/js/ui/panelBootstrap.mjs) is the shared entry for
the panel and its CommonJS UI helpers. It exposes Alert, Collapse, Popover
and Tooltip through `window.bootstrap`. Alert and Collapse register delegated
click handlers for markup, so a search for constructor calls alone misses
those dependencies. Import additional components here when required and
check both `data-bs-*` attributes and programmatic callers when removing one.
Importing the package root anywhere in the panel pulls the full distribution
back into `app.js`. CSS is bundled separately.

## Module Loading Policy

`package.json` sets `"type": "commonjs"`: native Node loads `.js` files as CommonJS and `.mjs` files as ESM. The extension is not loaded by native Node; webpack bundles six browser entry points in `webpack.common.js` and accepts both `import`/`export` and `require()`/`module.exports` in its module graph. UI and bridge entries use ESM syntax, while the standalone MAIN-world interceptor is a plain script. Many files within `src/js/` still use CommonJS, especially `calc/`. Neither syntax implies that a file is independently runnable in Node: browser globals, stylesheets, and transitive imports may require webpack.

Runtime JavaScript module behavior is summarized here. Native Node test conventions and migration procedures belong to [contribution guidance](../CONTRIBUTING.md#source-modules-and-tests).

Panel sizes are shared extension presentation preferences under `panelSizes`.
The compatibility `toolOptions` accessor reads/writes that shared key; legacy
world-specific size values are not applied. Without shared customization, every
world uses the same per-panel defaults. Game data, option toggles, donations and
collapse state retain their world scope. Only explicit resize-handle interactions
persist panel heights; content and collapse layout changes must not change size
preferences.

RewardService publishes received income through shared reward state, retaining
explicit producer sources independently of the current view. Collection payloads
feed income; purchase costs, auction bids, historical Event History entries and
cumulative inventory counts do not. Quest completion deduplication resets when a
quest returns to an active cycle, allowing recurring rewards to accumulate while
suppressing repeated completion snapshots. Great Building payouts use the supplied
final FP amount without applying Arc a second time.

InventoryService owns the available inventory-package FP total. Absolute
`updateItem` stock notifications and authoritative Great Building package totals
update that shared BigNumber state so FP Status and donation calculations use the
same balance.

Great Buildings construction/ranking responses reconcile complete rankings,
including the owner’s unranked FP, before publishing donors, information and
suggested donations. Explicit response progress overrides cached city metadata.
A ranked viewer’s self row alone does not establish complete owner progress.
Donation evaluation skips an occupied position when its investment is at least
the remaining level cost: a new donor cannot surpass it before the level closes.

`msg/BonusService.mjs` publishes only limited-use (`remaining`) Great Building
charges to the Bonus panel, skipping unchanged publishes on incremental or
per-fight `CityMapService` updates. Permanent passive Great Building percentage
bonuses (`helping_hands`, `helping_hands_boosted`, `plunder_and_pillage`,
`mysterious_shards`, `totem_drop`) are aggregated into city stats and rendered
in City Overview under Critical Strike.

`msg/ArmyUnitManagementService.js` captures an explicit session baseline on the
initial `getArmyInfo` snapshot, tracks net unit gains and losses (including
newly acquired and depleted unit types) in a top-level `Changes` summary, and
applies optimistic main-city battle losses from finished `BattlefieldService`
responses (excluding Quantum Incursions) that reconcile on the next
authoritative `getArmyInfo`.

`calc/prod/entityMetadataProductionParser.js` skips buildings in `IdleState` or
`UnconnectedState` and requires an active production option on multi-option
buildings so idle manual-production buildings are excluded from Daily
Production totals and Unaided warnings.
