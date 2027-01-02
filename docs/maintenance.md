# FoE-Info maintenance record

## Current work

Last reconciled 2027-01-02. Update this section when priorities or evidence
change. Dated entries below describe what was known at the time. Give reproduced
data loss or incorrect totals priority over the investigations below.

1. **Check storage and world changes across panels.** During normal use, confirm
   that independent settings changes survive and that a world switch leaves no
   stale city data or late renders. [Storage concurrency tests](#2027-01-02--cross-context-storage-write-concurrency-worldstoragejs-optionsjs)
   cover cooperating writers and bounded retries. The [Brave lock probe](game-data.md#two-panel-web-lock-validation-and-live-websocket-socket-intake--2027-01-01)
   established shared locks. End-to-end behavior with the latest fixes still
   needs live confirmation. Unlocked writes can still lose updates.
2. **Identify the transport for GBG targets.** When a target update occurs,
   check whether `ConversationService.getNewMessage` arrives over HTTP or
   `/socket/` and whether the panel updates. [Socket intake is disabled](#2027-01-01--phase-3-disable-socket-websocket-intake-and-retire-friendstavernservice).
   Keep both HTTP paths per the [overlap measurement](#2027-01-01--live-dual-capture-verification-and-native-getcontent-object-fix).
3. **Validate Windows browser tooling.** Confirm discovery and attachment in
   Chrome and Edge. [Cross-platform tooling checks](#2027-01-01--cross-platform-chromium-cdp-tooling-and-docs-cleanup)
   have not established live compatibility there.

Follow the [passive browser procedure](browser-debugging.md) for each check.
Record the build, observations and limitations in a dated entry. For production
and combat hypotheses, see [investigations worth continuing](historical-research.md#investigations-worth-continuing).

## 2027-01-02 · CI verification artifacts

- **Revision / build** — Based on `0881bca` with local CI, test and guide changes.
- **Evidence source** — Workflow configuration tests, a failing npm fixture
  and a Linux verification run, followed by hosted job logs and downloaded
  GitHub Actions artifacts.
- **Observation** — CI previously left stage results in logs alone. Verify now
  uploads the [JSON summary](../CONTRIBUTING.md#verification) after success or
  failure, keeping the gate mandatory and naming artifacts by run attempt.
- **Verification** — 2,320 tests passed with one skip. All 13 verification
  stages passed. The failing fixture preserved exit code 7 in the summary
  and process status.
- **Hosted success** — [CI run 53298863271](https://github.com/FoE-Info/FoE-Info-Extension/actions/runs/53298863271)
  passed Verify and Windows tooling on `development` at `1520098`. The report
  recorded a clean checkout, 13 passing stages, `failedStage: null` and exit code 0.
- **Hosted failure** — [CI run 53300841785](https://github.com/FoE-Info/FoE-Info-Extension/actions/runs/53300841785)
  at `64df012` injected a missing link into AGENTS.md on the Linux runner.
  After `version:check` passed, `audit:refs:published` reported the missing
  path and stopped the gate. Verify failed and the upload succeeded. The
  report matched the log, with `dirty: true` and exit code 1. The temporary
  branch was deleted with `development` unchanged.
- **Artifact integrity** — Both downloaded `verification-1` archives matched
  GitHub's SHA-256 digests. Each contained only `verify.json` with the correct
  revision.
- **Limitations** — Setup failures and cancellations may produce no artifact.

## 2027-01-02 · Verification working-tree status

- **Revision / build** — Based on `6c8639e` with local verification changes.
- **Evidence source** — Temporary Git fixtures and a Linux verification run.
- **Observation** — HEAD alone could identify both clean and modified builds.
  The [optional summary](../CONTRIBUTING.md#verification) now records `dirty`
  before the first stage. An unavailable Git status yields null.
- **Verification** — All 13 stages passed and the local report showed `dirty: true`.
  Fixtures covered clean, ignored, untracked, staged and unstaged files and
  a directory outside Git.
- **Limitations** — The flag does not identify edits or detect changes made
  during verification. Continue describing local edits separately.

## 2027-01-02 · Required navigation, verification reports and Windows CI

- **Revision / build** — Based on `4314b22` with local tooling and documentation changes.
- **Evidence source** — Linux verification, synthetic Markdown and an isolated npm fixture.
- **Observation** — Removing a required destination previously passed link validation.
  The checker now requires the seven entrypoint destinations regardless of label.
  [Verification](../CONTRIBUTING.md#verification) documents optional JSON reports
  and the focused Windows job.
- **Verification** — All 13 local gate stages passed with a JSON report. The
  failing CLI fixture separately confirmed exit code 7 in the process and report.
- **Remaining work** — Confirm the Windows CI run. Live Chrome and Edge discovery
  and attachment remain separate checks requiring passive observation.

## 2027-01-02 · Documentation navigation checks

- **Revision / build** — Based on `9b6eff4` with local documentation and gate changes.
- **Evidence source** — Working tree and synthetic Markdown fixtures.
- **Observation** — The entrypoint now names the test and verification commands.
  The shared gate checks navigation links before formatting. See the
  [maintenance entry guide](../CONTRIBUTING.md#significant-maintenance-entries).
- **Verification** — `npm run check:docs` resolved all 26 navigation links.
  All three navigation regression tests and the full `npm run verify` gate passed.
- **Limitations** — The check covers relative inline links and conventional
  Markdown headings. Historical entries can be targets but are not scanned for links.
- **Remaining work** — Use the entry format for future significant findings.

## 2027-01-02 · Maintenance cleanup: async error handling, dead hiddenInvestments, shim/legacyBridge retirement, and release changelog promotion

Ported and reconciled the remaining maintenance and tooling improvements from
the historical devbuild onto `development`:

- **Non-blocking async error handling (`src/js/devtools.mjs`,
  `src/js/popup.mjs`, `src/js/protocol/contentBridge.mjs`,
  `src/js/protocol/xhrInterceptor.js`, `src/js/protocol/rpcRouter.js`,
  `src/js/ui/containerBinding.js`, `src/js/ui/storageBootstrap.js`,
  `src/js/ui/playerTooltip.js`, `src/js/ui/runtimeLifecycle.js`,
  `src/js/options.js`, `src/js/msg/GuildBattlegroundService.js`,
  `src/js/msg/StartupService.js`, `src/js/utils/i18n.js`,
  `src/js/utils/logger.js`, `src/js/utils/storage.js`,
  `src/js/utils/storageMigration.js`):**
  - Replaced raw promise chains with explicit `async/await` + `try/catch`
    error boundaries while preserving `development`'s sibling DevTools bridge,
    native Chromium `{ content, encoding }` unpacking, and `worldStorage.js`
    Web Locks. Added regression coverage in
    `tests/protocol/devtools-inventory-forwarding.test.mjs` and
    `tests/protocol/interceptor-catches.test.mjs`.
- **Drop unreachable `hiddenInvestments` settings
  (`src/js/ui/investedPanel.js`, `src/js/state/factoryDefaults.js`,
  `src/js/utils/storage.js`, `src/js/utils/storageMigration.js`,
  `src/i18n/*.json`):**
  - Removed unreachable `hiddenInvestments`/`investSettings` storage branches,
    world-cache slot, migration keys, and 3 orphaned locale labels (`hide_gb`,
    `show_hidden_gb`, `unhide_gb`; `350` keys in parity across all 7 locales),
    preserving Copper/Gold Arc bonus support (`arcBonusGold`). Added
    `tests/ui/fp-status-trigger.test.mjs`.
- **Retire compatibility shims, placeholder bridge, and duplicate loaders
  (`src/js/utils/safeRequire.js`, `src/js/ui/liveCityGoodsAggregator.js`,
  `src/js/ui/renderLiveCityStats.js`, `src/js/ui/greatBuildingsPanel.js`,
  `src/js/protocol/indexBridgeSetup.mjs`, `scripts/rpc-contract.mjs`,
  `src/js/msg/GreatBuildingsService.js`, `src/js/msg/StartupService.js`,
  `src/js/msg/OtherPlayerService.js`, `docs/architecture.md`):**
  - Deleted the deprecated `legacyBridge.js` placeholder, the retired `vars/`
    directory (`state.mjs`, `showOptions.mjs`), and 7 retired `fn/` shims
    (`AddElement.mjs`, `RewardRenderer.mjs`, `VisitedCityStatsCalculator.js`,
    `copy.mjs`, `i18n.js`, `renderCityStats.js`, `storage.js`), repointing all
    consumers to canonical `state/`, `utils/`, `ui/`, and `calc/` paths and
    injecting `element` via `configurePresentation` to eliminate `msg/ -> ui/`
    imports.
- **Release changelog promotion (`scripts/release.mjs`,
  `tests/scripts/release-promotion.test.mjs`):**
  - Promoted `## [Unreleased]` entries in Keep-a-Changelog order (`Added`,
    `Changed`, `Fixed`) into `## [<version>] - <date>` even when the version
    heading does not yet exist, cleared the Unreleased scaffold, and fed the
    promoted section to `--notes-file`.
- **Verification:**
  - Full `npm run verify` passed (`2311/2312` tests passing, `0` failed;
    `contracts:audit`: `0` regressions across `206` files; `i18n:check`: `350`
    keys at `100%` parity; `build:dev` and `build:prod` within bundle budgets —
    `app.js` `732.7 KB`, `xhrInterceptor.js` `3.7 KB`), alongside
    `npm run audit:refs` (`0` findings across `770` files) and
    `npm run audit:callsites` (`0` surviving references).

## 2027-01-02 · QI & GBG baseline retention, context map, target webhook gate, and unified viewports

Ported and reconciled the QI & GBG panel and baseline improvements from the
historical devbuild onto `development` while preserving `development`'s QI
`AP Spent | Progress | Diff` table, red diff annotations, async storage read
path, and Copy-only GBG Target Generator:

- **QI baseline retention & settlement context route (`src/js/msg/GuildRaidsService.js`,
  `scripts/rpc-contract.config.json`):**
  - Retained the stored QI baseline snapshot and timestamp across repeated
    `getMemberActivityOverview` polls (`indexQiBaseline`, `mergeQiBaseline`,
    `qiEntryDecreased`, in-memory `qiBaseline` fallback on write failure, and
    global reset detection on new rounds/seasons).
  - Registered `GuildRaidsOutpostService.getOutpost` to flip view context to
    `QI` and chain into `rewardIntake.handleIntakeMessage` (removed from
    `deferred` in `scripts/rpc-contract.config.json`).
- **GBG leaderboard compare-before-rebaseline & Message Center webhook gate
  (`src/js/msg/GuildBattlegroundService.js`, `src/js/ui/renderGbgTargets.js`):**
  - Notified GBG performance diffs before persisting the new snapshot and
    `BGtime`, and preserved the stored baseline across `stateId: 'subscribed'`
    re-subscriptions.
  - Gated the Message Center GBG Target `Post` button and handler on
    `Boolean(url?.discordTargetURL)` alongside guild permission.
- **Unified viewport clamps (`src/js/fn/globals.mjs`,
  `src/js/state/factoryDefaults.js`, `src/js/ui/panelResizeRegistry.js`,
  `src/js/ui/quantumPanel.js`, `src/js/ui/gbgPanel.js`, `src/css/custom.scss`):**
  - Shared one `480px` default viewport cap (overridable via
    `qiContributionsSize` / `battlegroundsSize` above the `250px` floor) with
    inner scroll across both roster and changes-only views for QI Contributions
    and GBG, and skipped raw `panelHeights` restoration on named-key panels.
  - Added `tests/ui/qi-contributions-viewport.test.mjs`,
    `tests/ui/gbg-result-viewport.test.mjs`, and expanded
    `tests/msg/guild-raids-service.test.mjs`,
    `tests/msg/guild-raids-service-registration.test.mjs`,
    `tests/msg/gbg-leaderboard-handler.test.mjs`,
    `tests/ui/render-gbg-targets.test.mjs`,
    `tests/ui/panel-resize-registry.test.mjs`, and
    `tests/ui/context-view-filtering.test.mjs`.

## 2027-01-02 · Unified rewards intake, quest collect ledger, Blue Galaxy pickups, and loot-log lifecycle

Ported and reconciled the Rewards Pipeline & Loot Log feature set from the
historical devbuild onto `development` while preserving `development`'s
`ResearchService`, retired `FriendsTavernService`, `BattlefieldService`
optimistic army-loss tracking, `ChatService`/`SocketAuthenticationService`
ignore rules, Copper/Gold GB settings, and metadata/world-reset lifecycle:

- **Unified reward intake & normalization (`src/js/msg/rewardPayloads.js`,
  `src/js/msg/rewardIntake.js`, `src/js/msg/RewardService.js`,
  `src/js/msg/HiddenRewardService.js`, `src/js/msg/registerServices.js`,
  `src/js/protocol/rpcRouter.js`, `scripts/rpc-contract.config.json`):**
  - Shared `normalizeRewardEnvelope`, `resolveRoute`, `resolveDefaultSource`,
    `gainsFromEnvelope` (store purchase gains), and `isDomainStateEcho`
    filtering across `RewardService.collectReward`, `collectRewardSet`,
    `HiddenRewardService.collectReward`, and class-level fallbacks.
  - Admitted `PVPArenaService` and `ResourceShopService` (removed from
    `IGNORED_RPC_CLASSES` / `ignoredCaptures`), retained prior incidents on
    unrecognizable `HiddenRewardService.getOverview` payloads, and added
    ungated mismatch warnings when QI-marked loot arrives on a non-QI class.
- **Quest collect-time ledger (`src/js/msg/QuestService.js`,
  `src/js/msg/RewardService.js`):**
  - Counts quest rewards only from collect actions (`advanceQuest` claim
    settle across the full request batch + grant-envelope handoff via
    `countGrantEnvelope`), deduped through one per-quest slot ledger so
    uncollected ready/closed rows never pre-count.
- **Blue Galaxy & QI city production pickups (`src/js/msg/CityProductionService.js`,
  `src/js/ui/rewardCategories.js`, `src/js/ui/RewardRenderer.mjs`,
  `src/i18n/*.json`):**
  - Routed QI production to `cityProductionQI`, GenericReward product entries,
    and `double_collection` bonus copies to `cityProductionGalaxy` ("Blue
    Galaxy (x2)"). Added 16 `reward_source_*` keys in full parity across all
    7 locales (`353` keys each).
- **Session reset, content-sized loot log, and QI mount visibility
  (`src/js/state/RewardState.js`, `src/js/state/GreatBuildingDomainState.js`,
  `src/js/state/state.mjs`, `src/js/ui/RewardRenderer.mjs`,
  `src/js/ui/panelResize.js`, `src/js/ui/panelResizeRegistry.js`,
  `src/js/ui/cardVisibilityConfig.js`, `src/js/ui/serviceDomBridge.js`,
  `src/js/msg/StartupService.js`, `src/js/ui/networkBridge.js`,
  `src/css/custom.scss`):**
  - Identity-aware session reset on login and world switch (`resetRewardsSession`)
    preserving `#cityrewards` nested inside `#rewards`, content-hugging
    auto-size capped at `min(380px, 60vh)`, and `#cityrewards` visibility in
    `QI`. Re-baselined `app.js` in `scripts/quality/bundle-budget.mjs` to
    measured `754,918 B` (`737.2 KB`).
  - Added regression suites `tests/msg/reward-intake.test.mjs` (anonymized
    payloads), `tests/msg/hidden-reward-collect.test.mjs`,
    `tests/msg/quest-collect-intake.test.mjs`,
    `tests/msg/blue-galaxy-pickup-intake.test.mjs`, and
    `tests/ui/rewards-session-reset.test.mjs`.

## 2027-01-02 · Port production/era calculation fixes and panel/manifest fixes

Ported and reconciled two groups of verified fixes from the historical devbuild
onto `development` while preserving newer `development` behavior (zero-chance
`dropChance ?? 1`, idle multi-option production exclusion, `NoAge` era mapping,
`Critical Hit` + passive GB bonuses, Gold Arc bonus, and `cityEntityCompactor`):

- **Production & era calculations (`src/js/calc/prod/DailyProductionAidCalculator.js`,
  `src/js/calc/prod/aidStatsBoostCalculator.js`,
  `src/js/calc/prod/entityMetadataProductionParser.js`,
  `src/js/calc/prod/entityProductionParser.js`,
  `src/js/calc/utils/eraUtils.js`,
  `src/js/ui/components/statFormatters.js`,
  `src/js/state/cityEntityCompactor.js`):**
  - Resolved `NoAge` building prefixes to `playerEra`, stripped `NoAge_` in
    `cleanBaseEntityId`, and added `NoAge` component and ability fallbacks.
  - Added `isStreetDisconnected()` and `requiresRoad()` so disconnected
    road-requiring buildings contribute 0 and stay out of Unaided while
    roadless buildings remain counted; preserved `streetConnectionRequirement`
    and `requirements.street_connection_level` in `cityEntityCompactor.js`.
  - Added live `current` payload extraction (`productionOption.products` /
    `current_product` at face value without re-applying `dropChance`, skipping
    abstract `random`) and split `boostSet` so regular goods include Great
    Buildings while guild goods and FP still exclude Great Buildings.
  - Rounded `goodsByEra` and goods display totals half-up (`ROUND_HALF_UP`)
    maintaining the era-row sum invariant across `aidStatsBoostCalculator.js`
    and `statFormatters.js`.
  - Added regression suites `tests/calc/disconnected-entities.test.mjs`,
    `tests/calc/goods-half-up-display-regression.test.mjs`,
    `tests/calc/daily-goods-era-resolution.test.mjs`, and
    `tests/calc/current-goods-live-regression.test.mjs`.
- **Panel, manifest, Arc default, and purity fixes:**
  - Normalized region-tagged game locales (e.g. `en-US` → `en`) before calling
    `jq-i18n` in `src/js/ui/serviceDomBridge.js`
    (`tests/ui/service-dom-bridge-locale.test.mjs`).
  - Added `https://script.googleusercontent.com/*` host permission and
    `connect-src` entry in `src/chrome/manifest.json` for Google Apps Script
    export redirects while keeping it rejected as a configured destination
    (`tests/security/sheets-manifest.test.mjs`, updated
    `docs/security-architecture.md` and `docs/chrome-web-store.md`).
  - Restored configured `toolOptions.arcBonus` / shared `DEFAULT_ARC_BONUS`
    (90) across `resetCityStartupState` instead of zeroing `City.ArcBonus`
    (`src/js/state/CityDomainState.js`, `src/js/fn/globals.mjs`,
    `src/js/protocol/indexBridgeSetup.mjs`, `src/js/msg/StartupService.js`,
    `tests/msg/startup-state-initializer.test.mjs`).
  - Removed the `../vars/state.mjs` import from `src/js/calc/gbNaming.js` to
    keep `calc/` pure.

## 2027-01-02 · Cross-context storage write concurrency (`worldStorage.js`, `options.js`)

Reproduced cross-context lost updates across two independent `worldStorage.js`
instances sharing simulated `browser.storage.local` with overlapping held
writes (`heldPeak >= 2`): concurrent `registerKnownWorld('en8')` /
`registerKnownWorld('en9')` dropped `'en8'`, and concurrent same-field
`webhooks` saves (`discordTargetURL` vs `sheetGuildURL`) clobbered the earlier
sub-key. Disjoint per-field saves (`showOptions` vs `collapses`) already
survived.

Fixes:

- **Origin-scoped Web Locks + bounded verify-and-replay
  (`src/js/utils/worldStorage.js`):** Wrapped `updateGlobalSettings`,
  `persistWorldSettings`, and `resetWorldSettings` in origin-scoped exclusive
  Web Locks (`worldStorage:global` and `worldStorage:world:<id>`, never nested)
  when `navigator.locks` is available, serializing cross-panel read-modify-write
  cycles end-to-end. Added a bounded verify-and-replay fallback
  (`CROSS_CONTEXT_WRITE_ATTEMPTS = 3`, depth-bounded value equality) so
  unlocked or non-cooperating concurrent writes still detect collisions and
  replay without unbounded ping-pong, while preserving write-failure
  propagation and disjoint per-field keys. Under unlocked concurrent writes the
  fallback narrows but does not eliminate the lost-update window (not
  linearizable without compare-and-swap).
- **Route Options page through `updateGlobalSettings` (`src/js/options.js`):**
  Replaced direct `b.storage.local.set({ 'global:settings': ... })` writes in
  `saveCurrentSettings()` and `onWorldChange()` with `updateGlobalSettings(...)`
  so Options page saves cannot overwrite `knownWorlds` written by an open
  DevTools panel.
- **Tests:** Added independent two-context unlocked collision reproducers,
  disjoint-field checks, real `worker_threads` Web Lock serialization tests for
  both `worldStorage:global` and `worldStorage:world:en7`, and a bounded retry
  cap test in `tests/utils/worldStorage.test.mjs`. All 21 targeted tests and
  full `npm run verify` passed.

## 2027-01-02 · Keep `MetadataStore` subscribers alive across `reset()`

Reproduced and fixed subscriber loss across `MetadataStore.reset()`
(`src/js/state/MetadataStore.js`) and dangling coalescing timers on
`subscribeMetadataRenders` cleanup (`src/js/msg/StartupService.js`). Both new
synthetic tests failed before the fix:

- `MetadataStore.reset()` previously replaced `this._subscribers` with a fresh
  `Set`, silently dropping attached listeners (such as `StartupService`'s
  module-level render subscription). `_subscribers` is now initialized once in
  the constructor so `reset()` is data-only and reattachment stays Set-idempotent.
- `subscribeMetadataRenders()` now clears any pending 50 ms coalescing timer
  and halts post-yield steps when unsubscribed.

Updated [architecture](architecture.md#startup-metadata-and-render-coordination)
and [historical research](historical-research.md). All 72 targeted tests and
full `npm run verify` passed. Evidence is synthetic; `reset()` remains unwired
from world switches, and cross-context storage write concurrency (T204) remains
open.

## 2027-01-02 · Alias eviction and stale entity references

Reproduced and fixed stale alias retention in both
`GreatBuildingRegistry` (`src/js/state/GreatBuildingRegistry.js`) and
metadata entity indexing (`src/js/state/entityResolver.js`,
`src/js/state/legacyEntityProxy.js`). Five synthetic reproducers failed
before the fix:

- Evicted `GreatBuildingRegistry` entries left `entity_id` alias buckets in
  `byEid` that resurrected when the same canonical key was re-registered under
  a new alias, and underscore-containing primary `eId` buckets leaked on
  eviction. Alias-changing re-registration also left superseded buckets active.
- Replacing a `MetadataStore` entity left stale `asset_id`, `entity_levels`,
  and `building_entity_` keys in `metadataStore.entities`, failed to refresh
  `cleanId` on unprefixed-to-prefixed replacement, and aliased writes through
  `legacyEntityProxy` skipped updating an existing canonical entry.

Fixes are documented in [game data](game-data.md#alias-eviction-and-replacement-cleanup).
All 81 targeted state and metadata tests passed along with full `npm run verify`.
Evidence is synthetic; `MetadataStore.reset()` subscriber ownership and
cross-context storage write concurrency remain open.

## 2027-01-02 · Startup render after a world reset

Reproduced an old resolver's fallback render after a world switch and a
same-world reload before the new map arrived. Both tests failed before the
[render reset fix](game-data.md#pending-renders-during-world-changes).
Expired and incompatible cache tests passed without changing hydration.
All 33 targeted tests passed. Evidence is synthetic. Live transition
behavior and alias eviction remain to be checked.

## 2027-01-02 · Random production probability

Reproduced and fixed the [zero-chance discrepancy](historical-research.md)
in map units, city statistics and production parsing. Both synthetic zero
cases failed before the fix. Fractional and omitted chances passed with
raw and compacted metadata. All 210 calculator tests passed afterward,
along with changed-file ESLint and contract checks. Historical building
metadata contained no zero in the sampled options. Live impact remains
unknown. No new client capture was taken.

## 2027-01-02 · Historical knowledge recovery

[Historical research](historical-research.md) reconciles the older devbuild
notes with development at `0b7c6c0`, current fixtures and January client
observations. No new browser capture was taken. The Inventory preload case
supersedes the old opening heuristic. Explicit zero probability still falls
through to one in three production paths. Reproduce the effect with matched
option shapes before changing calculations.

All 47 tests passed across bonus-service, reward-service, guild-battleground-signals,
har-treasury-pagination, metadata-freshness and production-resource-accumulator.
These checks do not establish live zero-probability behavior. Documentation only.

## 2027-01-02 · CodeQL alert 42 in storage logging test

The flagged URL substring check searched serialized debug output. The test
now requires a world log and checks every entry for a synthetic webhook
token. All 18 storage listener tests passed. In a temporary copy, logging
the raw world object made the new assertion fail. Runtime code is unchanged.

## 2027-01-02 · Bootstrap with Sass 2

The Sass upgrade failed in Bootstrap 5 luminance calculations. Both style
entries now import a shared partial that restores rounded RGB channels.
The production build passed locally. Remove the helpers when Bootstrap
no longer calls the legacy channel functions.

## 2027-01-02 · Keep temporary verification clones out of the home directory

Earlier clean-clone verification runs created throwaway `mktemp -d` clones
directly under `$HOME` (`foecheck*`, `foephase*`, `foe-cache-*`,
`foe-ingestion-*`, `foe-order-*`, `.foe-handshake.*`) and never removed them.
The original `/tmp` coverage failure was fixed in
`scripts/quality/coverage-thresholds.mjs` (see the path-exclusion entry below),
so home-directory clones are no longer needed. `AGENTS.md` and
`CONTRIBUTING.md` now require temporary clones and logs to live under the OS
temp directory and to be removed when the run ends.

## 2027-01-02 · Align visited city era name, `Critical Hit` label, and close button layout

- **`Critical Hit` label (`src/i18n/en.json`, `src/js/ui/components/statFormatters.js`):**
  Renamed English `crit_strike` from `"Crit Strike"` to FoE's official passive
  bonus name `"Critical Hit"` (matching the other passive bonus labels and the
  existing non-English locales).
- **Full era name in visited city card (`src/js/msg/OtherPlayerService.js`):**
  Stopped pre-abbreviating `playerEra` via `helper.fGVGagesname(playerEra)`
  before passing `context.era` to `visitedCityState.setVisit(...)`, so
  `visitedCityCard.js`'s `formatEraName(playerEra)` renders `"Stellar Age Discovery"`
  instead of `"SAD"`, matching `ownCityCard.js`.
- **Copy / Close button overlap (`src/css/custom.scss`):** Set
  `.foe-original-card .btn-close { position: static; margin: 0; flex-shrink: 0; }`
  so `#visit-close-btn` stays in the header flex row instead of being
  absolutely positioned over the `Copy` pill by `.alert-dismissible .btn-close`.
- **Tests:** Updated `tests/ui/city-card-bonuses.test.mjs`,
  `tests/ui/stat-formatters-sections.test.mjs`, and
  `tests/msg/other-player-service.test.mjs`.

## 2027-01-02 · Stop `shop_inventory` CDN preload from flipping `OTHER_PLAYER` back to `OWN_CITY`

Live passive CDP capture on `en7` reproduced the exact sequence when visiting
another player's city (`OtherPlayerService.visitPlayer`):

- `05:04:57.014Z`: `OtherPlayerService.visitPlayer` switched `currentView` to
  `OTHER_PLAYER` (`visitLen: 3668`, `goodsLen: 0`).
- `05:04:58.736Z` (+1.72s, while still in the visited city): FoE lazily
  preloaded `/assets/shared/gui/shop_inventory/shop_inventory_0-822fc9d8d.json`
  and `.png` (cached on subsequent visits).
- `05:04:59.037Z`: `networkListener.js` matched `isInventoryAsset(reqUrl)` and
  routed it directly into `ResourceService.onMarketOpened()`, which unlocked
  `#goods` (`goodsLen: 11587`) and called `setCurrentView('OWN_CITY')` — hiding
  the `visit` card and revealing `OWN_CITY` panels while still visiting another
  city.

Fixes:

- **`src/js/msg/ResourceService.js` & `src/js/protocol/networkListener.js`:**
  Added `onInventoryAssetObserved()` for passive CDN `shop_inventory_*` asset
  signals, wired `getCurrentView` via `configurePresentation`, and ignored the
  preload hint whenever `currentView` is a non-city context (`OTHER_PLAYER`,
  `GBG`, `GE`, `QI`, `SETTLEMENT`) without calling `setCurrentView('OWN_CITY')`.
  Explicit `TradeService.*` market RPCs continue to use `onMarketOpened()`.
- **`src/js/ui/cardVisibility.js`:** Also gated `#goodsInventory` (not only
  `#goods`) on `hasGoodsContent && opts.showGoods !== false` inside
  `applyContextVisibility()` so startup `OWN_CITY` no longer leaves an empty
  `#goodsInventory` wrapper visible before Goods Inventory is opened.
- **Regression tests:** Updated `tests/protocol/inventory-opening-signal.test.mjs`
  and `tests/ui/card-visibility.test.mjs`.

## 2027-01-02 · Restore Lists panel (Friends / Guild / Hood)

Passive live CDP inspection of `panel.html` on `en7` confirmed `#friends` was
mounted and visible (`hasFriendsEl: true`, `display: block`) with `0` bytes of
`innerHTML`, while `#friendsDiv` did not exist (`hasFriendsDivEl: false`).
Root causes and fixes:

- **Wrong container lookup (`src/js/ui/socialPanel.js`):** Commit `973ecc7`
  extracted `renderSocialListsPanel` and changed `getElementById('friends')`
  (matching `createPanel('friends')` in `panelContainerFactory.js`) to
  `getElementById('friendsDiv')`, causing every render without an explicit
  container override to bail out. Restored `#friends` lookup (with `#friendsDiv`
  as fallback), added `translateContainer(currentContainer)`, bound click
  handlers on the section `<p>` headers alongside the collapse icons, used
  `setCollapse(...)` for `autoExpandGuild` instead of mutating read-only ESM
  exports, disconnected prior `ResizeObserver` instances on re-render, and
  subscribed `bindSocialLists` to `foe_options_updated`.
- **GB overview array clobbering `guildMembers`
  (`src/js/msg/OtherPlayerService.js`):** `otherPlayerServiceUpdateActions`
  accepted any top-level array as `guildList`, so
  `GreatBuildingsService.getOtherPlayerOverview` (`GreatBuildingContributionRow[]`)
  overwrote `guildMembers`. Added `classifySocialArray` to classify member
  arrays by entry class/flags and forwarded the `options` parameter into
  `socialState.setLists`.
- **Shared Lists visibility (`src/js/ui/cardVisibility.js`):** Gated `#friends`
  on `showFriends || showGuild || showHood` in both context-constrained and
  unconstrained modes so unchecking Friends alone no longer hides Guild or Hood.
- **Regression tests:** Updated `tests/ui/render-social-lists-panel.test.mjs`,
  `tests/ui/social-render-binding.test.mjs`, `tests/msg/other-player-service.test.mjs`,
  and `tests/ui/card-visibility.test.mjs`.

## 2027-01-02 · Downgrade normal pre-`onShown` DevTools READY race to debug

In Chromium DevTools, `panel.html` (`installPanelBridge`) sends a proactive
`READY` handshake as soon as the panel bundle executes, which frequently
arrives in `devtools.html` before `panel.onShown` populates `panelWindow` (or
while hidden). `createHostMessageHandler` in
`src/js/protocol/devtoolsBridge.js` logged this expected fail-closed race with
`logger.warn('ignoring READY from an unknown window', { known, matches })`,
producing a noisy `[object Object]` error entry in `chrome://extensions`.
Split the check so `!panelWindow` still fails closed while logging at `debug`
level (and `panel.onShown` immediately recovers via `HOST_PING`), whereas a
mismatched sender when `panelWindow` IS known continues to emit `logger.warn`
with a plain message. Updated `tests/protocol/devtools-bridge.test.mjs`.

## 2027-01-02 · Silence premature `ResearchService` missing-metadata warning

`ResearchService.onMetadata` (`src/js/msg/ResearchService.js`) checked
`!foundTechnology` and emitted `logger.warn('Research metadata is unavailable;
Gold rewards may be incomplete')` synchronously **before** invoking lazy
`resolveResearchMetadata()`, causing a false-positive warning on every session
(including pre-SAD players such as Future Era who have no Gold research boosts).
Reordered `onMetadata()` to return early once technologies are resolved, run
`resolveMetadata()` before reporting absence, and log deferred/uncached
research lookup state at `debug` level while keeping real CDN fetch errors at
`warn` level inside `MetadataResolver`. Added a regression test in
`tests/msg/research-service.test.mjs`.

## 2027-01-02 · Fix Copper chat rate leaking into Gold GBs and visited players

Live passive CDP inspection of `OtherPlayerService.visitPlayer` viewing a Gold
Arc (`The Arc 170 [Gold]`) with `world:en7:donation.goldPercent = 110` showed
the GB Donation card displaying `1.9: 18025FP` instead of `1.1` while `BE`
correctly used the Gold Arc bonus (`11574FP`). Root causes:

- **Single-rate thread titles (`src/js/fn/rateParser.js`):**
  `extractRatesFromTitle` returned `{ copper: rate, gold: rate }` for any
  single-rate thread title (such as `"1.9 Thread"`), applying `190%` to Gold
  Great Buildings. Scoped single-rate matches by tier (`rate >= 150` sets
  `{ copper: rate }`; `rate < 150` sets `{ gold: rate }`) so the other tier
  falls back to the user's configured per-world rate. Slash-separated pairs
  (`1.92 / 1.2`) continue to set both tiers explicitly.
- **Stale chat rates persisting into other-player views
  (`src/js/msg/OtherPlayerService.js`):** `OtherPlayerService.visitPlayer` and
  `GreatBuildingsService.getOtherPlayerOverview` did not clear
  `conversationRates`, so the last opened Message Center thread's rate leaked
  into visited cities and social-bar GB overviews. Both handlers now call
  `setConversationRates(null)` so non-chat GB views always use the configured
  Copper and Gold rates.
- **Live multi-view GB sweep (2027-01-02):** Passive CDP observation across
  25+ Copper and Gold GBs (own city, social-bar overviews, multiple guild
  threads, and visited cities) verified zero console errors and accurate Copper
  vs. Gold tiering (including level 101–152 Space-Age Copper GBs) and exposed
  two live protocol behaviors:
  1. Clicking a GB attachment inside Message Center fires
     `GreatBuildingsService.getOtherPlayerOverview` before
     `OtherPlayerService.getOtherPlayerCityMapEntity` + `getConstruction`, so
     clearing `conversationRates` in `getOtherPlayerOverview` wiped out active
     thread rates (`1.92 / 1.2`). Meanwhile, closing/leaving a thread always
     fires `ConversationService.markMessageRead`. Moved the clear from
     `getOtherPlayerOverview` to `ConversationService.markMessageRead` (keeping
     `OtherPlayerService.visitPlayer` and Message Center overview resets as
     well) and promoted `ConversationService.markMessageRead` out of `deferred`
     in `scripts/rpc-contract.config.json`.
  2. Real guild threads also list two rates without a `/` separator and in
     either order (observed `["1.2", "2.0"]` and `["1.9", "1.2"]`). Updated
     `extractRatesFromTitle` in `src/js/fn/rateParser.js` to extract all rate
     tokens and map `180%–200%` (`1.80–2.00`) to Copper and `110%–179%`
     (`1.10–1.79`) to Gold regardless of separator or order (ignoring `< 110%`
     noise such as `"100% Fair Trade"` and `> 200%`).
- **Regression tests:** Updated `tests/msg/conversation-service.test.mjs`,
  `tests/msg/great-buildings-options.test.mjs`, and
  `tests/msg/social-services-registration.test.mjs`.

## 2027-01-02 · Configurable Copper & Gold GB donation percentages

Added per-world configuration for both Copper and Gold Great Building donation
percentages and fixed missing runtime state mutator wiring:

- **Options UI & storage (`src/chrome/options.html`, `src/css/options.scss`,
  `src/js/ui/optionsForm.js`, `src/js/state/factoryDefaults.js`):** Replaced
  the single `Donation %` input with `Donation % (Copper)` (`donationPercent`,
  default `190`) and `Donation % (Gold)` (`donationGoldPercent`, default
  `120`), both persisted per world under `world:<id>.donation.{percent,goldPercent}`
  with `0–250` bounds matching `rateParser.js` and automatic `120` fallback for
  existing stored worlds.
- **Runtime wiring & state mutators (`src/js/state/state.mjs`,
  `src/types/state.d.ts`, `src/js/msg/GreatBuildingsService.js`,
  `src/js/state/storageWorldSettings.js`, `src/js/ui/indexUiBindings.js`,
  `src/js/ui/networkBridge.js`, `src/js/index.mjs`):** Added
  `currentGoldPercent` / `setCurrentGoldPercent` in `GreatBuildingsService`
  (replacing the hardcoded `120` fallback while preserving conversation title
  overrides), and wired `setDonationPercent`, `setDonationGoldPercent`, and
  `setDonationSuffix` in `state.mjs`, `indexUiBindings.js`, and
  `networkBridge.js` so `ConversationService.getTeasers` (`setCurrentPercent(0)`)
  and `donationSuffix` preserve user-configured per-world settings instead of
  falling back to `190` / `''`.
- **Regression tests:** Updated `tests/ui/options-form.test.mjs`,
  `tests/state/factory-defaults.test.mjs`,
  `tests/state/storage-world-settings.test.mjs`,
  `tests/state/storage-listener.test.mjs`,
  `tests/ui/index-ui-bindings.test.mjs`, and
  `tests/msg/great-buildings-options.test.mjs`.

## 2027-01-02 · Live QI sweep: fix QI change diffs, ranking view leak, and QI army isolation

Passive live CDP inspection of an active Quantum Incursions session on `en7`
(`GuildRaidsService`, `GuildRaidsMapService`, `GuildRaidsOutpostService`,
`RankingService.searchRanking`, and 7 live QI battles; wire shapes recorded in
[game-data.md](game-data.md#live-quantum-incursions-qi-rpc-shapes--2027-01-02))
reproduced the reported **Show QI Changes** failure and exposed three
additional bugs:

- **QI diffs always `0` and `Last Saved` overwritten with `Date.now()`
  (`src/js/msg/GuildRaidsService.js`):** `handleMemberActivityOverview` called
  async `storage.get(key)` synchronously (`savedList = storage.get(key) || []`),
  receiving a `Promise` instead of the persisted snapshot array so
  `Array.isArray(savedList)` was always `false` and every member's
  `progressDiff` and `actionPointsDiff` evaluated to `0` (even immediately
  after live QI fights raising guild totals by `+40` progress and `+24,700`
  AP). It also wrote `Date.now()` as `this.lastSaved` instead of displaying the
  previous `_qiTime` timestamp. Fixed to read both `<GameOrigin>_qiPerformance`
  and `<GameOrigin>_qiTime` asynchronously from `browser.storage.local` when
  available (falling back to synchronous `storage.getSync` in non-browser unit
  tests), index saved rows by both `playerId` and `name`, display the previous
  snapshot timestamp as `Last Saved` (matching GBG `BGtime` semantics), and
  persist the fresh snapshot + timestamp for the next comparison.
- **QI "show changes only" collapse height (`src/js/ui/quantumPanel.js`):**
  Added `.gbg-changes-full` to `#qiContributionsCollapse` when `showQIChanges`
  is checked (matching `gbgPanel.js`) so `panelResizeRegistry`'s
  `foe-resizable-body` wrapper collapses cleanly to content height without a
  stray scrollbar, and switched `getWorldLabel()` to read `stateVars.GameOrigin`
  dynamically instead of a load-time primitive copy.
- **Non-QI `RankingService.searchRanking` view leak
  (`src/js/msg/GuildRaidsService.js`):** Removed the outer `withQiContext`
  wrapper from `RankingService.searchRanking` and moved `setCurrentView('QI')`
  inside `handleSearchRanking` after the `isQiRanking` check so non-QI global
  ranking queries leave the active city view intact.
- **QI `getArmyInfo` / `guild_raids_*` isolation
  (`src/js/msg/ArmyUnitManagementService.js`):** Live QI battles send
  `ArmyUnitManagementService.getArmyInfo` with
  `ArmyContext { battleType: "guild_raids" }` and `guild_raids_*` units
  (not `quantum_*`). Without a guard, QI fights overwrote `currentArmyCounts`
  with QI units, breaking an active main-city army baseline.
  `armyUnitManagementService` now ignores non-main-city `ArmyContext` and
  all-raid-unit `counts` payloads, and `applyBattlefieldLosses` now excludes
  both `guild_raids_*` and `quantum_*` unit IDs.
- **Regression tests:** Added coverage in
  `tests/msg/guild-raids-service.test.mjs`,
  `tests/msg/guild-raids-service-registration.test.mjs`,
  `tests/ui/render-quantum-panels.test.mjs`, and
  `tests/protocol/domain-services.test.mjs`.

## 2027-01-02 · Fix coverage-threshold path exclusion inside `test/` directories

Investigated the Phase 1 failure where `npm run test:coverage` reported all 9
monitored modules missing in a clone under `/tmp`:

- **Root cause:** The failure was not `/tmp` vs `$HOME` — the Phase 1 clone was
  named `/tmp/tmp.<id>/test` (and renamed to `.../repo` when moved under
  `$HOME`). Without an explicit `--test-coverage-exclude`, Node's built-in
  `--experimental-test-coverage` applies its default test-file detector against
  full paths, silently excluding every `src/js/**` file whenever any parent
  directory is named `test`.
- **Fix (`scripts/quality/coverage-thresholds.mjs`):** Added explicit
  `--test-coverage-exclude=tests/**` alongside
  `--test-coverage-include=src/js/**` (evaluated relative to `cwd`), exported
  `buildCoverageArgs` and `parseCoverageReport` with CRLF-safe line splitting
  for Windows, and added a real temp-dir `<tmp>/test/` regression test in
  `tests/scripts/coverage-thresholds.test.mjs`.

## 2027-01-02 · Deep fixture privacy sweep (`tests/fixtures/` + guard expansion)

Audited every tracked JSON fixture under `tests/fixtures/` (`rpc/`, `forced/`,
and `visits/`) plus `tests/` for unmasked player IDs, invitation/session URLs,
emails, and webhook credentials:

- **Sanitized four remaining RPC fixture leaks:**
  - `tests/fixtures/rpc/FriendService.getInvitationLink.json`: replaced the
    live invitation referral URL with a synthetic `https://example.invalid/`
    invitation URL.
  - `tests/fixtures/rpc/IgnorePlayerService.getIgnoreList.json`: replaced four
    non-synthetic `IgnoreList.ignoredPlayerIds` entries with synthetic IDs
    (`1000901..1000905`).
  - `tests/fixtures/rpc/har/greatbuildings/other_player_overview.json`:
    replaced 17 unmapped real player IDs in `requestData[0]` with the matching
    synthetic player ID (`1000109`).
  - `tests/fixtures/rpc/har/greatbuildings/other_player_city_map_entity.json`:
    replaced 6 unmapped real player IDs in `requestData[1]` with the matching
    synthetic player ID (`1000109`) and aligned `requestData[0]` with
    `responseData.id`.
- **Verified clean:** `tests/fixtures/forced/` (`panels.json`, `rewards.json`)
  and `tests/fixtures/visits/` (already guarded in
  `tests/fn/har-visited-cities.test.mjs`); zero emails or Discord webhooks
  found anywhere under `tests/fixtures/`.
- **Strengthened `tests/security/fixture-privacy.test.mjs`:** Added guards for
  `IgnoreList.ignoredPlayerIds`, `requestData` player ID slots across Great
  Building / OtherPlayer captures, `forced/` fixtures, emails, Discord
  webhooks, and live invitation/session/token URLs.

## 2027-01-02 · Eliminate per-fight `CityMapService.getEntities` bonus DOM & GB registry churn

Audited the hot path triggered by per-fight `CityMapService.getEntities`
broadcasts (`32×` in 4 min during PvP Arena / Heroic Endeavor fights, plus
frequent incremental `CityMapService.updateEntity` / `reset` updates):

- **Unconditional Bonus panel rebuilds (`src/js/msg/BonusService.mjs`):**
  `CityMapService.handleGetEntities`, `handleUpdateEntity`, and `handleReset`
  all invoked `updateOwnCityBonuses()`, which unconditionally called
  `bonusState.setSummary()` -> `notify('bonus')` -> `#bonusText.innerHTML`
  rebuild + `translateContainer(bonus)` + `#fp.innerHTML` rewrite even when
  nothing changed or an incremental update contained zero Great Buildings.
  `updateOwnCityBonuses()` now short-circuits incremental (`replace: false`)
  batches containing no own Great Buildings and diffs the resulting
  `limitedBonuses` list (`entityId`, `type`, `kind`, `remaining`, `origin`,
  `buildingName`) before publishing to `bonusState`.
- **Great Building registry churn and dead `.raw` retention
  (`src/js/state/GreatBuildingRegistry.js`):** `registerCityEntities()` calls
  `registerGreatBuilding()` twice per Great Building (`0` and `myId`) on every
  `getEntities` snapshot. `registerGreatBuilding()` now returns the existing
  canonical record unchanged when all normalized fields (and `entity_id` index)
  match, avoiding object allocation and Map delete/re-insert churn, and drops
  the unread `raw: entity` reference (0 readers across `src/` and `tests/`).
- **View switching retained:** `setCurrentView('OWN_CITY')` in
  `CityMapService.handleGetEntities` is already an O(1) no-op when
  `currentView === 'OWN_CITY'` and remains required by existing tests to
  restore `OWN_CITY` when leaving GBG. `QuestService.getUpdates` was also
  checked and performs no DOM work for already-rewarded quests.
- **Regression tests:** Added churn tests in `tests/msg/bonus-service.test.mjs`
  and `tests/state/greatbuilding-registry-lifecycle.test.mjs`.

## 2027-01-02 · Compact `CityEntity` metadata in RAM and disk, tighten intake, and deduplicate lookup/alias indexes

Completed a static consumer audit across `src/` plus read-only live CDP
measurements on an active `en7` `FoE-Info (DEV)` panel (`41.49 MB` JS heap
after 23 `OtherPlayerService.visitPlayer` city visits): `metadataStore.entities`
held `7,227` Map keys pointing to `1,007` unique objects (`7.18×` alias ratio,
`25,238.5 KB` raw JSON, with `495` `GenericCityEntity` objects accounting for
`23,989.1 KB` / `95.1%`, plus `18` leaked non-city objects including `6`
`PVPArenaLeagueMetadata` at `339.2 KB`), while `chrome.storage.local` held
`11,907.1 KB` across `metadata:cityEntities:en16` (`176` entries) and
`metadata:cityEntities:en7` (`150` entries) plus `1,884.4 KB` of duplicated
`building_entity_<id>` / `<id>` keys in `BuildingEntityLookup:*`.

Simulated compaction against all `1,007` live RAM entities and `326` disk
entries cut raw JSON by **−76.4% in RAM** (`25,238.5 KB` -> `5,947.4 KB`,
saving `19.3 MB`) and **−77.9% on disk** (`11,907.1 KB` -> `2,633.9 KB`,
saving `9.3 MB`) while retaining all 24 eras:

- **Idempotent `CityEntity` compaction (`src/js/state/cityEntityCompactor.js`,
  `src/js/msg/MetadataResolver.js`):** Projects `CityEntity` /
  `GenericCityEntity` payloads on ingestion (`processCityEntity`) and
  persistence (`resolveMissingCityEntities` and `persistMetadataBatch`,
  transparently compacting existing version-1 disk entries on write without
  breaking schema compatibility) down to the verified consumed fields across
  calculators, registries, and UI: top-level identity/size/GB fields,
  `entity_levels` (preserving untyped bonus values), relevant `abilities`, and
  five `components[era]` sub-keys (`socialInteraction` on `AllAge`, `boosts`,
  `set_bonuses`, `production.options`, and useful unit/goods/FP/chest
  `lookup.rewards` with cross-era reference preservation and `1 / origLen`
  fallback dropChance preservation).
- **Tightened non-city metadata intake (`src/js/msg/MetadataService.js`):**
  Restricted fallback `(id && name)` ingestion in `processMetadataEntry` to
  entries without `__class__`, preventing non-city metadata classes
  (`PVPArenaLeagueMetadata`, `AllyRarityMetadata`, `AllyTypeMetadata`) from
  leaking into `metadataStore.entities` while preserving `CityEntity*`,
  `GenericCityEntity`, and classless synthetic fixtures.
- **Deduplicated `BuildingEntityLookup` disk persistence
  (`src/js/msg/MetadataService.js`, `src/js/msg/MetadataResolver.js`):**
  Persists one canonical key (`rawId`, keeping `building_entity_lookup`
  verbatim) instead of writing both `building_entity_<id>` and `<id>`, and
  prunes legacy `building_entity_<id>` duplicates during storage merges (~50%
  disk reduction on `BuildingEntityLookup:*`).
- **Reduced alias/level duplication and fixed Bonus panel fallback
  (`src/js/state/entityResolver.js`, `src/js/msg/MetadataResolver.js`,
  `src/js/ui/bonusPanel.js`):** Removed redundant synthetic prefix keys
  (`W_MultiAge_`/`R_MultiAge_`/`M_MultiAge_`/`M_AllAge_`/`building_entity_`)
  that `peekEntity` already resolves via `cleanId`, stopped cloning full parent
  entities onto `entity_levels` sub-entries, eliminated duplicate `CityEntityDefs`
  registration in `processCityEntity`, and deduplicated `store.entities.values()`
  with `new Set()` in `formatLimitedBonuses`.
- **Regression & calculator-parity tests:** Expanded
  `tests/msg/metadata-compaction.test.mjs` and
  `tests/ui/bonus-render-binding.test.mjs` to assert idempotency, raw vs.
  compacted parity across `CityStatsCalculator`, `VisitedCityStatsCalculator`,
  `DailyProductionAidCalculator`, `BlueGalaxyCalculator`,
  `GreatBuildingRegistry`, `GreatBuildingCalculator`, and `spatialUtils`,
  non-city class isolation, legacy disk compaction, lookup deduplication, alias
  reduction, and Bonus panel GB name deduplication.
- **Post-fix live two-panel verification (`13fefa1`, Chromium 159 / Brave
  Origin Flatpak, both `en16` and `en7` panels open after multi-city visits):**
  - RAM `metadataStore.entities`: Panel 0 held `704` unique entities (`413`
    `GenericCityEntity`, `12.04 KB`/Generic, `1.89×` alias ratio, `5,092.1 KB`,
    `0` bloated, `0` non-city); Panel 1 held `761` unique entities (`509`
    `GenericCityEntity`, `11.78 KB`/Generic vs `48.46 KB` before, `−75.7%`,
    `1.97×` alias ratio, `6,172.3 KB`, `0` bloated, `0` non-city).
  - Disk `chrome.storage.local`: `metadata:cityEntities:en16` auto-compacted to
    `2,140.9 KB` (`286` entries, `7.49 KB`/entry vs `38.19 KB` before, `−80.4%`,
    `0` bloated); `metadata:cityEntities:en7` auto-compacted to `1,954.7 KB`
    (`271` entries, `7.21 KB`/entry vs `34.57 KB` before, `−79.1%`, `0`
    bloated); `BuildingEntityLookup:en16` and `en7` dropped to `451.0 KB` each
    (`2,935` keys, `0` prefixed duplicates, `−52.1%`). Total extension storage
    dropped from `~14.2 MB` (`326` entities) to `5.15 MB` (`557` entities).
  - Shared two-panel post-GC renderer heap measured `38.73 MB` total
    (`~25.6 MB` / `~12.8 MB` per panel excluding `13.15 MB` of DEV-only
    `window.foeRpcLog`; `2,452` DOM nodes, `287` listeners, `0` leaked
    popovers/tooltips) vs `~103.4 MB` on the earlier two-panel `37b5620`
    baseline.

## 2027-01-02 · Optimistic `BattlefieldService` losses and PvP/shop RPC scope

Applied two follow-ups from passive live PvP Arena observation (10 fights, 0
console errors):

- **Optimistic battle losses (`src/js/msg/ArmyUnitManagementService.js`):**
  Registered `BattlefieldService.startByBattleType`, `submitMove`, `surrender`,
  and `autoFinish` on `applyBattlefieldLosses` so dead friendly units
  (`teamFlag === 1`, `currentHitpoints <= 0`) update the Army panel
  immediately on finished battles (`winnerBit === 1 || 2`), including the final
  fight when Army Management is not reopened. Guards exclude Quantum
  Incursions / Guild Raids (`guild_raid`/`quantum` battle types and `quantum_*`
  unit IDs), deduplicate by battle key and `unitId`, require an existing
  `getArmyInfo` baseline, and reconcile cleanly to authoritative server counts
  on the next `getArmyInfo` (e.g., after diamond revives or unit rewards).
- **PvP Arena & Resource Shop ignore scope (`src/js/protocol/rpcRouter.js`,
  `scripts/rpc-contract.config.json`, `docs/game-data.md`):** Recorded verified
  PvP Arena / Battlefield / Resource Shop wire shapes in
  [game-data.md](game-data.md#live-pvp-arena--battlefield-rpc-shapes--2027-01-02).
  Added `PVPArenaService` and `ResourceShopService` to `IGNORED_RPC_CLASSES`
  and `ignoredCaptures` (no UI consumers; PvP rewards arrive through
  `RewardService.collectReward`), and `ArmyUnitManagementService.saveTemplate`
  to `deferred`.

## 2027-01-02 · Redesign Army panel changes summary and fix session baseline tracking

Investigated the Army panel during live GBG fighting and redesigned how unit
gains and losses are tracked and displayed:

- **Top-level `Changes` summary and clean era inventory
  (`src/js/msg/ArmyUnitManagementService.js`, `src/js/ui/armyPanel.js`,
  `src/js/ui/armyCopy.js`, `src/i18n/*.json`):** Added `unitsDiff`
  (`allUnits - baselineAllUnits`) next to `Units:` alongside `Rogues:` in the
  `Total` header. Moved per-unit signed changes out of the era inventory rows
  into a compact `Changes` table (`#armyChanges`, localized via `army_changes`
  across all 7 locales) directly under `Rogues:`, hidden when no non-rogue
  units have changed. Each row shows `<Unit Name> (<ERA>)` and its net session
  delta (including units depleted to `0`), keeping `Rogues` on the `Total`
  line without a duplicate row. The era inventory table (`#armyInventoryTable`)
  now displays clean current counts only, and `formatArmyCopy` copies `Total`
  plus `#armyInventoryTable` without `#armyChanges`.
- **Session baseline bug for newly acquired and depleted unit types
  (`src/js/msg/ArmyUnitManagementService.js`):** Previously `ArmyUnits[id]`
  initialized lazily whenever `ArmyUnits[id] == null`, so any unit type
  (including Rogues) acquired after the initial snapshot showed `0` change
  instead of `+N`, and depleted unit types omitted from `counts` disappeared
  without affecting a total diff. Added explicit `hasArmyBaseline`,
  `baselineAllUnits`, and `ArmyUnitMeta` tracking (reset by `clearArmyUnits()`
  and synced when `ArmyUnits` is assigned).
- **Protocol note:** Server unit count updates arrive via
  `ArmyUnitManagementService.getArmyInfo` whenever Army Management is opened
  or units are replaced; `BattlefieldService.startByBattleType` does not push a
  follow-up `getArmyInfo` on its own if the player does not reopen Army
  Management after a fight.
- **Regression tests:** Expanded `tests/protocol/domain-services.test.mjs`,
  `tests/ui/army-render-binding.test.mjs`, and `tests/ui/army-copy.test.mjs`.

## 2027-01-02 · Move passive GB percentage bonuses to City Overview; keep Bonus panel for remaining-use charges

Separated permanent passive GB percentage bonuses (`helping_hands`,
`helping_hands_boosted`, `plunder_and_pillage`, `mysterious_shards`,
`totem_drop`) from remaining-use limited bonuses:

- **Bonus panel (`src/js/msg/BonusService.mjs`, `src/js/ui/bonusPanel.js`):**
  Restricted `updateOwnCityBonuses`, `getLimitedBonuses`, and
  `formatLimitedBonuses`/`renderBonusSummary` to limited-use bonuses (`XX
Remaining`) only, excluding passive percentage GB bonuses.
- **City Overview (`src/js/state/CityDomainState.js`,
  `src/js/msg/StartupService.js`, `src/js/calc/CityMapEntityProcessor.js`,
  `src/js/calc/units/UnitCalculator.js`, `src/js/calc/CityStatsCalculator.js`,
  `src/js/calc/VisitedCityStatsCalculator.js`,
  `src/js/ui/liveCityStatsCalculator.js`,
  `src/js/ui/components/statFormatters.js`,
  `src/js/ui/templates/ownCityCard.js`,
  `src/js/ui/templates/visitedCityCard.js`):**
  Collected passive GB bonuses into `special.passiveBonuses` and rendered them
  directly under `Crit Strike` using existing `limited_bonus_*` i18n keys in
  both own and visited City Overview cards.

## 2027-01-02 · Exclude idle/unconnected production buildings from Daily Production & Unaided warnings

Live city inspection confirmed that `12` idle `Neo Checkmate Square - Lv. 2`
(`W_MultiAge_GR25A2`, 6 manual production options `300s..86400s`,
`state.__class__ === "IdleState"`, `current_product: null`) were being counted
at their 5-minute option (`660` supplies × 12 = `7,920` base / `12,672` boosted)
and flagged as Unaided even though idle production buildings produce nothing
and cannot be aided:

- **Production parser (`src/js/calc/prod/entityMetadataProductionParser.js`):**
  Skip entities in `IdleState` or `UnconnectedState` (applies to coins,
  supplies, and all other production outputs). For multi-option buildings
  (`options.length > 1`), require an active production and match the selected
  option by `production_time` instead of always taking `options[0]`.
- **Motivation eligibility (`src/js/calc/entities/entityMotivation.js`):**
  Return `false` for `UnconnectedState` and for non-polishable buildings in
  `IdleState`.
- **Regression tests:** Added coverage in
  `tests/calc/daily-production-aid.test.mjs` and
  `tests/calc/entity-motivation.test.mjs`.

## 2027-01-02 · Filter Special Goods and GE Trophies using live `ResourceDefs` abilities; recognize `NoAge`

Passive inspection of live `ResourceService.getResourceDefinitions` (`342`
entries) and `ClanService.getTreasuryBag` (`ClanMain`) confirmed that FoE
labels resource capabilities directly on `abilities` (with no `.type` field):

- **Goods Inventory (`src/js/ui/resourcePanel.js`):** All `115` standard
  tradeable goods (`23` eras × `5`) carry `abilities.goodsProduceable`, while
  all `9` special goods (`promethium`..`dark_matter`, `stel_void_shard`) carry
  `abilities.specialResource` and Stellar colony/crew resources lack
  `goodsProduceable`. Removed the `Special Goods` section from `buildGoodsRows`
  and gated standard goods on `abilities.goodsProduceable && !abilities.specialResource`
  when `abilities` is present (keeping `SPECIAL_GOODS`/`NON_GOODS` fallback).
- **Treasury Stock (`src/js/ui/treasuryPanel.js`):** All `110` guild-treasury
  goods (`IronAge`..`StellarAgeDiscovery`) plus `medals` (`AllAge`) carry
  `abilities.guildTreasuryAvailable`, while the `7` non-treasury counters in
  `ClanMain` (`gex_contribution_trophy_*`, `guild_championship_trophy_*`,
  `guild_expedition_point`, all `era: "NoAge"`) do not. Gated `Other` rows on
  `abilities.guildTreasuryAvailable` (with regex fallback for GE trophies and
  expedition points when `abilities` is absent), removing GE trophies and
  expedition points from Treasury Stock. Added an `AA` (`AllAge`) era section
  header above `Medals` so Medals no longer render (or copy via `TreasuryCopy`)
  under `IA`.
- **`NoAge` era recognition (`src/js/calc/eraMapping.js`,
  `src/js/calc/utils/eraUtils.js`):** Registered `NoAge` (alongside `AllAge`
  and `StoneAge`) as a valid non-progression era in `eraMapping.js` (suppressing
  unknown-era debug log spam while keeping `-1` return semantics for
  progression/trade distance checks) and added `NoAge` to `ERA_ABBREVIATIONS`
  and `ERA_ACRONYMS`.

## 2027-01-02 · Keep GBG Target Generator Copy-only; reserve Post button for Message Center

Fixed a regression introduced in `b2b1be7` where clicking `Copy`
(`#targetCopyID`) in the GBG Target Generator hid the Copy button and swapped
in a `Post` button (`#targetGenPostID`) directly on the generator card:

- **Target Generator (`src/js/ui/gbgTargetGenerator.js`,
  `src/js/fn/combatGbToggles.mjs`, `src/js/state/GuildDomainState.js`,
  `src/js/ui/gbgPanel.js`):** Removed `#targetGenPostID` rendering and the
  `Copy -> Post` swap (`targetCopied` state) from the GBG Target Generator.
  Clicking `Copy` now copies `#targetGenText` and keeps `Copy` visible;
  `fCollapseTargetGen` toggles `#targetCopyID` directly.
- **Message Center Targets (`src/js/ui/renderGbgTargets.js`,
  `src/js/ui/serviceDomBridge.js`):** The `Post` button (`#targetPostID`)
  remains exclusively on the Message Center **GBG Targets** card rendered via
  `ConversationService`. Also fixed a `timerId` mismatch between
  `renderTargetMessage` and `renderGbgTargetMessage` so closing the Message
  Center alert clears `targetMessageActive`.
- **Regression tests:** Updated `tests/ui/gbg-province-view.test.mjs`,
  `tests/state/guild-battleground-state.test.mjs`,
  `tests/ui/render-gbg-targets.test.mjs`, and
  `tests/fn/combat-gb-toggles.test.mjs`.

## 2027-01-02 · Fix Incidents panel rendering, collapse wiring, and countdown math

Live inspection of an active `FoE-Info (DEV)` panel confirmed
`HiddenRewardService.getOverview` was received and handled (`5` rewards, `3`
active, `showIncidents: true`) while `#incidents` remained completely empty.
Root causes fixed in `src/js/ui/incidentsPanel.js`:

- **Missing live `showOptions` & `collapse` defaults:** `index.mjs` invokes
  `initializeUIBindings()` with no arguments, leaving `showOptions`,
  `collapseIncidents`, and `fCollapseIncidents` as `null` in
  `bindIncidentPanels`. `fShowIncidents` only fell back to `window.showOptions`
  (never set), causing the `opts && opts.showIncidents` gate to fail on every
  update. `incidentsPanel.js` now resolves live `state/showOptions.mjs` and
  `fn/collapse.mjs` defaults when not injected, re-renders on
  `foe_options_updated`, wires `#incidentsTextLabel` alongside `#incidentsicon`,
  and translates rendered markup via `translateContainer`.
- **Inverted countdown & expired incidents:** Active incidents previously
  counted elapsed time since `startTime` instead of remaining time until
  `expireTime`, upcoming incidents counted to `expireTime` instead of
  `startTime`, and expired incidents (`expireTime <= now`) were never skipped.
  Expired entries are now filtered out and countdowns use `expireTime` (active)
  or `startTime` (upcoming) with `H:MM:SS` zero-padding and no 24-hour modulo
  wrap.
- **Stale cleanup:** `#incidents` now clears when `hiddenRewards` becomes empty
  or `showIncidents` is turned off.
- **Live verification (`4d140d0`, Chromium 159 / Brave Origin Flatpak):**
  Visible panel rendered `[-] Incidents: rrS` with 3 active incidents, 2
  upcoming incidents under `Coming Soon`, and `Legend`; all 5 timers ticked
  down by `-0:02:42` across two passive reads with 0 negative values. Hidden
  panel with 0 active / 12 upcoming incidents kept `#incidents` empty as
  intended.

## 2027-01-01 · Panel memory profile and `storageCache` metadata exclusion

Read-only V8 heap snapshot and storage profiling on an active `FoE-Info (DEV)`
panel (Chromium 159 / Brave Origin Flatpak, `65.2 MB` live post-GC heap; DOM is
lightweight at `152` elements, `355` Blink nodes, `118` JS event listeners)
separated DEV/debug retention from production panel heap usage:

- **DEV / debug-mode retention (~25–28 MB):** `DevTools console` Global Handles
  held `18.8 MB` across `147` bridge message objects plus `~2.4 MB` of logged
  arrays/startup payloads and `3.6 MB` in `DevTools debugger` script source;
  DEV-only `window.foeRpcLog` held `3.1 MB` JSON (`42` entries). With
  `debugEnabled` active, `storageListener.js` also passed the full `12.6 MB`
  `storage.local.get(null)` snapshot object to `console.debug`.
- **Production JS state (~28.5 MB live heap):**
  - `storageCache` (`src/js/utils/storage.js`): `12.8 MB` (`metadata:cityEntities:<world>`
    `7.8 MB` + `3.0 MB`, `BuildingEntityLookup:<world>` `1.0 MB` + `1.0 MB`
    across all worlds, duplicating disk storage with zero `storageCache` readers).
  - `AllyDefs` (`src/js/msg/MetadataService.js` + `metadataStore.allies`): `5.0 MB`
    (zero runtime readers in `src/js/`; `AllyService` reads boosts from RPC).
  - `metadataStore.entities`: `4.4 MB` (active world city entity definitions).
  - `CastleDefs` (`src/js/msg/MetadataService.js`): `4.0 MB` (zero runtime
    readers in `src/js/`; `CastleBoostCalculator` uses `STAGE_BOOST_MAP`).
  - `BuildingEntityLookup`: `0.8 MB`; `ResearchDefs`: `0.6 MB`.
- **P0 fix (`src/js/utils/storage.js`, `src/js/state/storageListener.js`):**
  Excluded `CityEntityDefs`, `metadata:cityEntities*`, and
  `BuildingEntityLookup*` from `storageCache` across `updateCache`,
  `setStorage`, and `getStorage` (preserving disk reads/writes unchanged), and
  replaced raw snapshot dumping in `handleReceiveStorage` debug logs with a
  key-count / world-key summary.
- **P1 fix (`src/js/msg/MetadataService.js`):** Verified across live
  `castle_system_levels` (`3,853 KB`, 20 levels × 23 eras, `variesByEra: false`),
  `allies` (`4,929 KB`, 45 allies, contiguous `1..N` level boosts), live
  `BoostService.getAllBoosts` (`origin: "castle_system"` and `origin: "ally"`
  already included for own city), and 9 live `OtherPlayerService.visitPlayer`
  cities (`4,181` entities: zero Ally RPCs/fields exposed on visited cities,
  Castle exposed only as visual stage `V_AllAge_CastleSystem<0..7>`). Projected
  `CastleSystemLevelMetadata` on ingestion to `{ level, boosts }` (`~4.2 KB`,
  saving `~4.0 MB`) and `AllyMetadata` to `{ id, name, allyType, rarities }`
  (`~81 KB`, saving `~4.9 MB`) with regression coverage in
  `tests/msg/metadata-compaction.test.mjs`.
- **Dynamic Castle boost resolution (`src/js/calc/boosts/CastleBoostCalculator.js`,
  `src/js/msg/CastleSystemService.js`, `src/js/calc/VisitedCityStatsCalculator.js`):**
  Added cumulative `getCastleBoostsForLevel()` folding sparse level updates
  from compacted `CastleDefs`, wired `CastleSystemService` stage/entity lookups
  to resolve military, `coin_production`, and `supply_production` boosts
  dynamically (keeping `STAGE_BOOST_MAP` as fallback before metadata arrives),
  and applied Castle coin/supply boosts in `VisitedCityStatsCalculator`.
- **Post-fix live heap re-profile (`c129f81`, Chromium 159 / Brave Origin
  Flatpak, `1,558` DOM elements, `85` DEV `foeRpcLog` entries):**
  `storageCache` dropped from `12.8 MB` to `22.7 KB` (−99.8%), `AllyDefs` from
  `5.0 MB` to `118.0 KB` (−97.7%), and `CastleDefs` from `4.0 MB` to `10.5 KB`
  (−99.7%) — a combined **−21.7 MB (−99.3%)** reduction across the three
  targeted retainers. Total live post-GC heap dropped from `65.2 MB` to
  `39.0 MB` (`~26.8 MB` excluding DEV-only `window.foeRpcLog` at `12.2 MB`;
  `DevTools console` retained `0.4 MB`). Remaining top production retainers:
  `metadataStore.entities` (`13.0 MB`, previously partially attributed to shared
  `storageCache` references), `BuildingEntityLookup` (`829 KB`), and
  `ResearchDefs` (`573 KB`).

## 2027-01-01 · Live dual-capture verification and native `getContent()` object fix

A 221-second passive dual-capture check across two reloaded `FoE-Info (DEV)`
panels (`dbdb165`, zero errors/rejections across panels and `devtools.html`
hosts, `window.bootstrap` exposing only `Alert`/`Collapse`/`Popover`/`Tooltip`,
`0` `wss:` deliveries, `0` `ChatService`/`SocketAuthenticationService` logs,
`0` handled tavern events, `1` `StaticDataService.getMetadata` per world)
confirmed 100% HTTP delivery count parity via the repaired sibling bridge
(`23`/`23` `/game/json` and `1,144`/`1,144` CDN metadata on one world;
`56`/`56` and `202`/`202` on the other; `0` expired; `100%` `siblingHost`),
while surfacing a real Chromium compatibility bug:

- **Native `globalThis.browser` `getContent()` shape (`src/js/devtools.mjs`,
  `src/js/protocol/networkListener.js`):** Modern Chromium natively exposes
  `globalThis.browser`, so `webextension-polyfill` passes it through unwrapped.
  Chromium's native `request.getContent()` Promise resolves to
  `{ content, encoding }` rather than `[content, encoding]`. Previously both
  `devtools.mjs` and `safeProcessContent` only unpacked arrays, forwarding the
  wrapper object as `body` (which `payloadCodec.js` stringified into broken
  JSON, bypassing `DedupCache` and leaving MAIN-world carrying all actual
  dispatches). Both now unpack `{ content, encoding }`, `[content, encoding]`,
  and single-string resolutions.
- **5-sample arrival timing (`dbdb165`):** `urlEqual` and `postData`
  nullability matched `5/5`; DevTools arrived `5–30 ms` before MAIN on all 3
  `/game/json` samples (up to 2.67 MB), while MAIN arrived `128–259 ms` earlier
  on the 2 large CDN metadata fetches.
- **Post-fix live verification (`8cf2114`):** A 308.9-second passive overlap
  check on a reloaded `FoE-Info (DEV)` panel and `devtools.html` host
  (Chromium 159 / Brave Origin Flatpak, `hasGlobalBrowser: true`, `0` errors,
  `0` rejections, `0` expired) confirmed `392` `string` bodies, `2` `null`
  inventory URL hints, and `0` wrapper objects. All `392/392` non-empty HTTP
  responses (`40` `/game/json`, `352` CDN metadata) paired with exact URL,
  full-body hash, and `postData` equality inside the `1,000 ms` dedup window
  (`0` unmatched on either path, `0` > `1,000 ms`; inventory hints `2` DevTools
  vs `1` MAIN). Arrival deltas (`DevTools − MAIN`): `/game/json` (`n = 40`)
  `17` DevTools earlier / `23` MAIN earlier (min `-339.0 ms`, median `+1.7 ms`,
  p95 `+95.3 ms`, max `+369.4 ms`); CDN metadata (`n = 352`) `16` DevTools
  earlier / `336` MAIN earlier (min `-49.0 ms`, median `+179.1 ms`, p95
  `+301.7 ms`, max `+442.3 ms`). **Decision:** Retain both HTTP capture paths
  for now — MAIN covers pre-panel-ready startup and arrives faster on CDN
  metadata, while DevTools wins ~43% of `/game/json` races, catches extra
  inventory hints, and provides fallback coverage.

## 2027-01-01 · Cross-platform Chromium CDP tooling and docs cleanup

Removed Linux Flatpak / Brave-only assumptions from shared developer tooling
and guides so contributors on Windows, macOS, and Linux (Chrome, Edge, Brave,
or Chromium) can use the same debugging workflow:

- **Cross-platform CDP discovery (`scripts/lib/cdp.mjs`):** Added loopback-only
  env overrides (`CDP_URL`, `CDP_ACTIVE_PORT_FILE`, `CDP_PORT`), `'auto'`
  default browser detection, and OS-aware `DevToolsActivePort` candidate paths
  for `win32` (`%LOCALAPPDATA%`), `darwin` (`~/Library/Application Support`),
  and `linux` (native `~/.config` plus Flatpak profiles, including
  `com.brave.Origin`).
- **Updated browser helper scripts (`scripts/check-browser-cdp.mjs`,
  `scripts/record-live-rpc.mjs`, `scripts/attach-devtools.mjs`):** Switched
  defaults from hardcoded `brave` to `auto`, unified `record-live-rpc.mjs` onto
  `scripts/lib/cdp.mjs` (with `realpathSync` CLI detection for Windows paths),
  and made `ydotool` in `attach-devtools.mjs` an optional Linux-only shortcut
  with manual `F12` / `Ctrl+Shift+I` / `Cmd+Option+I` wait fallback on Windows
  and macOS.
- **Browser-neutral docs & comments (`docs/browser-debugging.md`,
  `docs/architecture.md`, `docs/security-architecture.md`,
  `src/js/protocol/devtoolsBridge.js`):** Reframed the sibling DevTools iframe
  behavior as Chromium DevTools architecture (observed in Brave) and replaced
  Brave-Flatpak-specific setup steps with generic Chromium CDP guidance across
  Windows, macOS, and Linux. Historical observation logs continue recording the
  exact browser/OS where each live check was captured.

Added cross-platform unit tests (`tests/scripts/cdp.test.mjs`) and verified
read-only `npm run browser:check` live (`Chromium (auto)` passed via HTTP
discovery). Isolated full verification passed with 2,109 tests passing, 0
failed, and 1 optional corpus skip, including coverage, lint, Prettier,
typecheck, contracts, reference/callsite/default-arg audits, both builds, and
bundle budgets. Live verification on Windows/Chrome/Edge remains open until
tested on those platforms.

## 2027-01-01 · Phase 3 disable `/socket/` WebSocket intake and retire `FriendsTavernService`

Narrowed runtime intake and service registration to features with verified UI
or calculation consumers:

- **Disabled live `/socket/` WebSocket intake (`src/js/protocol/xhrInterceptor.js`,
  `src/js/utils/intakePolicy.js`):** Removed `/socket` and `/socket/` from both
  the MAIN-world WebSocket interceptor and the shared intake origin policy.
  Observed live `/socket/` traffic (`FriendsTavernService`, `ChatService`,
  `SocketAuthenticationService`, connection pool methods, and
  `ConversationService.getUpdatedMessage` / `getConversationUpdate`) had no
  demonstrated core feature dependency, while allowing private chat traffic
  into DEV `window.foeRpcLog` and debug logs. Passive structural WebSocket
  inspection remains available outside the shipped extension via CDP.
- **Added chat/socket-auth classes to ignore scope (`src/js/protocol/rpcRouter.js`,
  `scripts/rpc-contract.config.json`):** Added `ChatService` and
  `SocketAuthenticationService` to both `IGNORED_RPC_CLASSES` and
  `ignoredCaptures` as defense-in-depth so unhandled chat/auth payloads stay
  out of `window.foeRpcLog` by default.
- **Retired unused `FriendsTavernService` (`src/js/msg/registerServices.js`,
  `scripts/rpc-contract.config.json`):** Removed the standalone
  `FriendsTavernService` module and its dispatcher registration after
  confirming zero UI, state, calculator, or service consumers across `src/`.
  Moved `FriendsTavernService.getOtherTavernStates` and
  `FriendsTavernService.getSittingPlayersCount` to `deferred` in
  `scripts/rpc-contract.config.json`; protocol wire-shape observations remain
  preserved in [game-data.md](game-data.md#live-37b5620-reload-verification-and-friendstavernservice-protocol--2027-01-01).
- **Retained `ConversationService.getNewMessage`:** Left the `#targetsGBG`
  handler intact pending passive CDP verification of whether live target-thread
  pushes (or any GBG/GB/city updates) actually arrive over `/socket/` or HTTP
  `/game/json`.

Focused protocol, intake, and RPC contract tests (68/68) plus
`contracts:diff`, `audit:refs`, `audit:callsites`, and `audit:default-args`
passed. Isolated full verification passed with 2,104 tests passing, 0 failed,
and 1 optional corpus skip, including coverage, lint, Prettier, typecheck,
contracts, RPC/i18n checks, both builds, and bundle budgets (`app.js` 691.7 KB,
`xhrInterceptor.js` 3.8 KB, total 1,756.1 KB). Existing unpacked build,
sessions, and extension storage were left untouched.

## 2027-01-01 · Phase 3 DevTools sibling handshake and no-backlog delivery

Repaired the DevTools host/panel handshake, `request.getContent()` Promise API
handling, and stale replay exposure identified during the Brave overlap
investigation:

- **Sibling-frame host authentication (`src/js/protocol/devtoolsBridge.js`):**
  `installPanelBridge` now authenticates a host window via exact extension
  origin, exact `/devtools.html` URL, matching `devtools.inspectedWindow.tabId`,
  and either a parent or same-parent sibling frame relationship, then binds
  that verified window (supporting both late install via `parent.frames` scan
  and post-install `HOST_PING` re-handshakes while rejecting spoofs from wrong
  origin, wrong page, wrong tab, or inaccessible/unbound windows). The host
  continues to accept `READY` only from the `panels.onShown` window on the
  exact extension origin.
- **No replay backlog and shared 1-second freshness window (`src/js/devtools.mjs`,
  `src/js/protocol/devtoolsBridge.js`):** Removed `pendingEntries` buffering
  and `flushPending()`; DevTools now starts reading bodies only when the panel
  is shown and ready, advances a host `generation` counter on `onShown`,
  `onHidden`, `unload`, and `devtools.network.onNavigated` to discard stale
  in-flight reads, and stamps every envelope with a single `expiresAt` deadline
  (`Date.now() + 1000`) enforced both after body retrieval and on panel receipt.
  Pre-readiness DevTools-only responses are intentionally not replayed later,
  preventing duplicate additive events or stale overwrites past the 1-second
  dispatcher dedup window.
- **`webextension-polyfill` `getContent()` compatibility (`src/js/devtools.mjs`):**
  `webextension-polyfill` wraps `onRequestFinished` entries with `minArgs: 0,
maxArgs: 0` returning a Promise, so passing a callback synchronously threw
  before reading response bodies. `devtools.mjs` now calls `request.getContent()`
  with zero arguments first (handling `[content, encoding]` or single-value
  resolutions) and falls back to `request.getContent(handleContent)` for native
  callback-only bindings.

Focused protocol and intake tests (51/51) plus `contracts:diff`,
`audit:callsites`, and `audit:default-args` passed. Isolated full verification
passed with 2,105 tests passing, 0 failed, and 1 optional corpus skip,
including coverage, lint, Prettier, typecheck, contracts, RPC/i18n checks,
both builds, and bundle budgets. Live Brave overlap re-measurement after
reloading the updated DEV build remains open; existing unpacked build,
sessions, and extension storage were left untouched.

## 2027-01-01 · Phase 3 dual HTTP capture overlap

Two running FoE-Info DEV panels in Brave exposed a broken DevTools handshake.
During a 60-second passive window both panels changed visibility. Same-tab
MAIN runtime messages delivered 9 and 5 game JSON bodies plus 138 and 170 CDN
metadata bodies respectively. Neither panel received a parent-sourced raw
DevTools entry. A second, partially overlapping 70-second probe also counted
non-parent raw envelopes. It saw one MAIN game body and zero raw envelopes
from either source window. Do not sum the windows.

A separate three-minute retained HAR scan matched 14/14 non-empty game bodies
and 308/308 metadata bodies to distinct live dispatcher cache keys, including
the request component. One further game entry had no readable body. This
establishes overlapping available data in this sample. It cannot establish
arrival latency, actual duplicate suppression or coverage of other sessions.
Earlier zero duplicate dispatch counts do not prove two functioning paths.

Both panels had a devtools-scheme parent and a same-extension sibling
`devtools.html` with the same inspected tab ID. Both loaded message handlers
contained the parent check. An offline probe of the actual bridge sent a ping
and synthetic raw entry. A parent host got two READYs (initial and ping) and
one delivery. A sibling got neither READY nor delivery. All 30 existing bridge,
inventory forwarding, teardown and dedup tests passed despite that gap.

**Next fix** — test sibling handshake and spoof rejection together. Authenticate
the extension origin, exact host page and inspected tab, bind the verified
source and retain the host's onShown window check. Test late panel startup,
hide/show and navigation before enabling a flush. The host can buffer 500
entries, including bodies already processed via MAIN. Flushing after the
one-second dedup window could repeat additive events or restore stale state.
Actual queue occupancy was not measured. Keep both paths pending a safe replay
policy and repeat the [overlap check](browser-debugging.md#measuring-http-overlap)
after repair. No runtime or installed build changes in this investigation.

## 2027-01-01 · Phase 3 panel bundle headroom

The production artifact at `2757c74` measured 744,304 bytes against a
744,346-byte limit. Its source map included the entire Bootstrap JS distribution.
A review of panel markup, event names and UI imports found four components in
use. Routing all five imports through the [shared component entry](architecture.md#panel-bootstrap-components)
reduced `app.js` to 710,216 bytes, saving 34,088 bytes and leaving 34,130 bytes
under the unchanged limit. Both new source maps show the four components and
their helpers. This measures shipped bytes only. Panel heap use and dual HTTP
capture overlap remain open investigations.

Isolated `npm run verify` passed with 2,103 tests passing and one optional
corpus skip, including coverage, both builds and bundle checks. Reference,
call-site and default-argument audits passed. The new test checks delegated
alert and collapse selectors and the tooltip and popover APIs. On the next
DEV reload, check alert dismissal, panel expansion, tooltips and popovers
visually. The existing unpacked build was left in place.

## 2027-01-01 · Phase 3 live verification of `37b5620` and `FriendsTavernService` fix

[Live `37b5620` reload verification and FriendsTavernService protocol](game-data.md#live-37b5620-reload-verification-and-friendstavernservice-protocol--2027-01-01)
confirms all recent protocol and metadata fixes live across both reloaded worlds
(`en7` and `en16`) and both `FoE-Info (DEV)` `0.0.835` panels with `0` console
errors and `0` uncaught exceptions: `wss://.../socket/` intake populated
`DedupCache` (`11` WS keys on `en7`, `7` on `en16`) and dispatched live WS
services; direct CDN single-dispatch produced `staticDataCount: 1` despite
`138` (`en7`) and `171` (`en16`) direct CDN metadata responses; all non-empty
`/game/json` responses (`7/7`, `6/6`) dispatched with `0` duplicate `requestId`
entries; and `metadata:cityEntities:<world>` held `87/87` (`en7`) and `93/93`
(`en16`) versioned entries alongside `2,894`-entry `building_entity_lookup`
payloads.

Live panel inspection also exposed four concrete bugs in the now-retired
`FriendsTavernService` module: `getSittingPlayersCount` treated the
observed `[ownerId, unlockedChairCount, sittingPlayerCount]` tuple as a
3-element player list (`count: 3`) without updating matching friend tavern
counts; `OtherTavernState` defaulted omitted `state` (used for visitable
taverns, including empty taverns with omitted `sittingPlayerCount`) to
`'noChair'`; and `canSit()` checked `'satDown'` instead of `'isSitting'` while
omitting `'notFriend'`, inverting sit-ready counts on live worlds (`3` false
positives vs `35` real on `en7`; `16` false positives vs `0` real on `en16`).

Fixed `OtherTavernState` and `FriendsTavernService.getSittingPlayersCount` with
allowlist `canSit()` semantics, tuple parsing and matching `otherTavernStates`
count updates (leaving `state` untouched on WS count updates because `noChair`
recovery transitions are not yet observed live). A follow-up live observation
of clearing own taverns (`FriendsTavernService.collectReward` emitting
`[ownPlayerId, 16, 0]` on both `en7` and `en16`) and visiting all friends
(`VisitAllService.start` streaming `36/36` WebSocket `getSittingPlayersCount`
frames on `en7`, including all 3 empty taverns `0 -> 1`, plus a live WS
`isSitting` `15 -> 16` update on `en16`) confirmed that friend WS broadcasts
share `getSittingPlayersCount` with own-tavern updates; `FriendsTavernService`
now keeps own-tavern `sittingCount` isolated from friend broadcasts. Updated
regression coverage in `tests/protocol/domain-services-social.test.mjs`
(initially failing `2 !== 25` and `16 !== 2` before the fixes; 57/57 focused
tests passing after). Also recorded the shared two-panel heap baseline
(`~103.4 MB`, `~50 MB`/panel, including `3.03–3.25 MB` JSON chars per panel in
DEV debug `window.foeRpcLog`).

Remaining open: measure live dual HTTP capture overlap, profile non-debug panel
heap retention, verify `noChair` recovery semantics live, and check whether
partial `building_entity_lookup` payloads ever occur.

## 2027-01-01 · Phase 3 anonymize RPC test fixtures

Audited all 135 tracked JSON fixtures under `tests/fixtures/rpc/` (including
`tests/fixtures/rpc/har/`). Anonymized 35 files in place with deterministic
cross-file identity mappings across 292 unique players (`SyntheticPlayer0001`..
`SyntheticPlayer0292`, IDs `1000001..1000292`), 115 unique clans
(`Synthetic Guild 001`..`Synthetic Guild 115`, IDs `500001..500115`) and 10
message-center threads (`Synthetic Thread 01`..`10` with synthetic message
bodies in `har/economy/conversations.json`). Cleared all `profile_text`,
`Clan.description` and `ClanMember.title` fields and remapped `player_id`,
`ownerId` (`ArmyUnit`, `OtherTavernState`), `FriendsTavernService` owner
tuples and Great Building `requestData` player IDs while preserving all
numeric gameplay totals and cross-capture relationships.

Updated fixture assertions in `tests/msg/guild-raids-service.test.mjs`,
`tests/msg/trade-service.test.mjs` and
`tests/msg/har-treasury-pagination.test.mjs`, and added
`tests/security/fixture-privacy.test.mjs` enforcing synthetic player/clan
identities, empty profile/guild descriptions and synthetic message bodies
across every JSON file in `tests/fixtures/rpc/`. Focused tests passed (99
passing, zero failures). Isolated full verification passed with 2,102 passing,
zero failures and one optional skip; coverage, lint, Prettier, typecheck,
reference/callsite/default-arg audits, dev and prod builds and bundle budgets
passed.

## 2027-01-01 · Phase 3 anonymize visited-city test fixtures

Audited `tests/fixtures/visits/` (previously 47 tracked files, 13.9 MB,
containing real player/city/guild names, 37 non-empty `profile_text` strings,
46 non-empty `clan.description` strings and 25,775 entity `player_id` values).
Retired 25 unreferenced legacy captures (`hood_6..10`, `friends_1..10`,
`guild_1..10`) and replaced the 21 referenced captures plus `_summary.json`
with 22 anonymized files (`hood-01.json`..`hood-05.json`,
`visit-city-01.json`..`visit-city-16.json`, 6.1 MB) using synthetic player,
city and guild names, synthetic IDs across both player and entity records,
empty `profile_text` / `clan.description`, and sanitized
`foeInfoRendered.visitText` while preserving city building geometry and
offline-corpus benchmark parity (`visit-city-01`..`03`).

Updated `tests/fn/har-visited-cities.test.mjs`,
`tests/fn/VisitedCityStatsCalculator.test.mjs` and
`tests/msg/other-player-service.test.mjs`, and added a privacy regression
guard in `tests/fn/har-visited-cities.test.mjs` asserting synthetic naming,
synthetic ID ranges and empty profile/guild descriptions across every file in
`tests/fixtures/visits/`. Focused tests passed (24 passing, 1 optional
offline-corpus skip). Isolated full verification passed with 2,101 passing,
zero failures and one optional skip; coverage, lint, Prettier, typecheck,
reference/callsite/default-arg audits, dev and prod builds and bundle budgets
passed.

Remaining fixture hygiene scope: `tests/fixtures/rpc/` (including
`tests/fixtures/rpc/har/economy/conversations.json`, currently referenced only
by `scripts/ingest-hars-to-metadata.mjs` and no tests) still contains
identifying player and guild names and should be audited separately.

## 2027-01-01 · Phase 3 eliminate direct CDN metadata double-dispatch

`src/js/protocol/directMetadata.js` previously synthesized a
`StaticDataService.getMetadata` batch message after every direct CDN metadata
payload even when `directMetadataHandler` succeeded, causing all direct CDN
responses (including the 2,894-entry `building_entity_lookup` array) to be
ingested twice. `routeDirectMetadata` now falls back to
`StaticDataService.getMetadata` only when no direct handler is registered or
the direct handler throws (`!handledDirect`), and the `handledLookups`
`WeakSet` workaround was removed from `src/js/msg/MetadataService.js`.

Two initially failing tests reproduced the double-dispatch and now pass
(73 focused tests passed). Isolated full verification passed with 2,100
passing, zero failures and one optional skip. Coverage, lint, Prettier,
typecheck, reference/callsite/default-arg audits, dev and prod builds and
bundle budgets passed.

## 2027-01-01 · Phase 3 two-panel Brave validation and live `/socket/` WebSocket fix

[Two-panel Web Lock validation and live WebSocket `/socket/` intake](game-data.md#two-panel-web-lock-validation-and-live-websocket-socket-intake--2027-01-01)
closes the two-panel Web Lock and live build verification items in one Brave
profile with two simultaneous game tabs and DevTools windows (`FoE-Info (DEV)`
`0.0.835` on one shared `chrome-extension://` origin): Panel 0's ephemeral
lock (`709 ms`) blocked `{ ifAvailable: true }` (`heldMatches: 1`) and
serialized Panel 1 (`624 ms` wait). Both panels ran `aea423d` cleanly with 2
world-scoped entity/lookup keys, 156 versioned cached city entities, 0
`{"text":null}` keys, and 2,894 entries in retained `building_entity_lookup`.

Passive HAR and 20-second CDP frame observation established that FoE's live
WebSocket endpoint is `wss://<world>.forgeofempires.com/socket/` carrying
`PING`/`PONG` heartbeats plus inbound `ServerResponse` JSON arrays
(`FriendsTavernService.getSittingPlayersCount`, `SocketAuthenticationService.authWithToken`,
`ChatService.joinChat`, `ChatService.messages`) and single objects
(`ChatService.message`). Both `src/js/protocol/xhrInterceptor.js` and
`src/js/utils/intakePolicy.js` previously allowed only `/game/json` and
`/metadata`, silently dropping all live WebSocket frames (`wsKeys: 0`).
Both now accept `/socket` and `/socket/` strictly over `wss:` on trusted
`*.forgeofempires.com` game hosts; duplicated `postMessage` boilerplate in
`xhrInterceptor.js` was factored into a local helper to keep its bundle
below budget.

Two initially failing regression suites reproduced the rejection and now pass.
Isolated full verification passed with 2,099 passing, zero failures and one
optional skip. Coverage, lint, Prettier, typecheck, reference/callsite/default-arg
audits, dev and prod builds and bundle budgets passed (`xhrInterceptor.js` at
3.9 KB vs 4.1 KB allowed, `app.js` at 726.8 KB vs 726.9 KB allowed).

Remaining open: confirm `wss:` frames reach `DedupCache` after reloading the
updated dev build, measure dual HTTP capture overlap with the panel focused,
and check whether partial `building_entity_lookup` payloads ever occur.

## 2027-01-01 · Phase 3 reload reset, descriptor ordering and dedup hardening

[Reload reset, descriptor ordering and deduplication](game-data.md#reload-reset-descriptor-ordering-and-deduplication--2027-01-01)
records passive HAR evidence from the active Brave panel (8 readable
`/game/json` batches with strictly monotonic `requestId` progression `1..14`,
`StaticDataService.getMetadata` at `requestId: 2`, and 620 GET CDN metadata
requests) plus a read-only `DedupCache` snapshot (251 entries, 0 `wss:` keys).

Five initially failing regression cases reproduced and verified fixes for:
equal-length middle-diff body collisions and >120-char request-payload
collisions in `dedupCache.js` (replaced sampled slices with a 64-bit
dual-32-bit hash); GET CDN deduplication misses between DevTools
(`{ text: null }`) and MAIN-world (`null`) in `devtools.mjs` and
`requestPayload.js`; same-world `onNavigated` reloads failing to advance
dispatch generation, clear `DedupCache`, clear session metadata state, or
discard pre-reload in-flight resolver downloads; and out-of-order lower
`requestId` top-level `StaticDataService.getMetadata` batches rolling back
newer descriptors.

All 99 focused tests passed. Isolated full verification passed with 2,097
passing, zero failures and one optional skip. Coverage, lint, Prettier,
typecheck, reference/callsite/default-arg audits, dev and prod builds and
bundle budgets passed (`app.js` at 726.8 KB against 726.9 KB allowed).

Remaining open: confirm Web Lock sharing across two simultaneously open
`/panel.html` frames, measure dual capture overlap with the panel focused and
check why live WebSocket frames produced 0 `wss:` dedup entries, confirm
whether partial `building_entity_lookup` lists occur in live gameplay, and
verify the updated build on a natural startup after reloading the unpacked
extension. No browser reload, storage write or gameplay interaction was
performed.

## 2027-01-01 · Phase 3 Brave validation, cross-world isolation and stale memory

[Live Brave validation, cross-world isolation and stale memory](game-data.md#live-brave-validation-cross-world-isolation-and-stale-memory)
records passive CDP checks on the active Brave Origin Flatpak session
(one game tab, one DevTools window exposing `/devtools.html` and `/panel.html`
for `FoE-Info (DEV)` 0.0.835 on one `chrome-extension://` origin). An
ephemeral Web Lock probe confirmed shared lock scope between `/panel.html`
and `/devtools.html`. Retained panel HAR confirmed `building_entity_lookup`
uses the `<identifier>-<40 hex>` suffix (39/40 descriptors) and measured
647,639 JSON bytes for 2,894 entries (~971 KB UTF-16 strings; ~2–3 MB cap
for two retained lists in a 50.97 MB heap). Read-only storage inspection
found two known worlds, 5,829 lookup entries across one CDN host and 68
valid version-1 `metadata:cityEntities` entries, all 68 unversioned.

Four initially failing regression cases reproduced stale in-memory
definitions after unversioned storage hydration, stale-refresh fallback on
CDN failure, cross-world storage key collisions and world-switch races.
Loaded in-memory revision provenance now triggers startup, resolver,
same-world storage and post-startup `metadataUpdated` refreshes while
retaining prior definitions as offline fallbacks; `entityResolver.js`
updates replaced `cleanId` aliases. Active playable worlds isolate
`metadata:cityEntities:<world>` and `BuildingEntityLookup:<world>` while
keeping global keys intact as read fallbacks (no migration or reset), and
world switches clear prior-world lookup state, deferred buffers, pending
lookup patches and in-flight downloads. Repeated entity-ID, lookup,
hydrator and era-tally boilerplate and verbose `traceGate` debug strings
were simplified to stay within the unchanged `app.js` budget.

All 108 focused tests passed. Isolated full verification passed with 2,092
passing, zero failures and one optional skip. Coverage, reference/callsite/default-arg
audits, dev and prod builds and bundle budgets passed (`app.js` at 726.8 KB
against 726.9 KB allowed).

Remaining open: confirm Web Lock sharing across two simultaneously open
`/panel.html` frames, observe the updated build on a natural startup after
reload, and investigate reordered top-level descriptors, partial lookup
lists and dual capture path overlap. No browser reload, storage write or
gameplay interaction was performed.

## 2027-01-01 · Phase 3 lookup and storage ordering

[Lookup lists and storage races](game-data.md#lookup-lists-and-storage-races)
records four initially failing cases covering independent lookup rollback,
snapshot and change overwrites, and lost concurrent writes. Live descriptors
now select recognized lists. Storage fills gaps and resolver entries carry
revision evidence when available. Per-key Web Locks protect fresh merges.
The previous resolver snapshot cache and batch timing log were removed.
No migration, profile change or live gameplay was involved.

77 focused tests passed. An isolated full verification passed with 2,083
passing, zero failures and one optional skip. Both builds, coverage and
budgets passed. The app measured 726.7 KB against 726.9 KB allowed.

Next validate shared lock scope across Brave panels, confirm the top-level
lookup suffix format across natural startups and measure retained list memory.
Top-level descriptor order, same-key conflicts between worlds and definitions
already in memory before a lookup remain unresolved. Node worker tests verify
lock sequencing against simulated storage only.

## 2027-01-01 · Phase 3 direct CDN ordering

[Direct city response ordering](game-data.md#direct-city-response-ordering)
covers four reproduced synthetic failures involving late responses, early
responses with and without a live lookup, and synthetic lookup replay across
an await. Both delivery routes remain active. Lookup writes now share one
handler. Removed routine registration and listener-count logging to keep the
production bundle within budget.

All 47 focused tests passed including candidate eviction. Isolated verification
passed with 2,074 passing, zero failures and one offline corpus skip. Both
builds and coverage passed. The app is at 726.8 KB against a 726.9 KB limit.

No live revision conflict has been observed. Next check independent lookup
deliveries across captures and world changes, valid storage overwrites and
retained candidate memory during normal use. No profile or storage changes.

## 2027-01-01 · Phase 3 city metadata safeguards

[Cache and download policy](game-data.md#phase-3-cache-and-download-safeguards)
now covers snapshot, change, resolver and persistence paths. The valid schema
and inclusive seven-day lifetime are unchanged. Entries missing timestamps
are ignored. Legacy CityEntityDefs remains independent. No migration or reset.

Six regression cases failed before implementation. All 64 focused metadata
and storage tests passed after the change. The first production build exceeded
the app budget. Consolidating city download timing into a batch summary removed
per-request URLs and restored compliance without increasing the budget.
Clean-clone verification passed with 2,070 tests passing, zero failures and
one offline corpus skip. Coverage, both builds and bundle budgets passed.

Still open are out-of-order direct bodies, currently valid cache entries with
unknown upstream revisions and cross-context storage races. Verify startup in
a naturally occurring session running this build before claiming live results.

## 2027-01-01 · Phase 2 versioning and ingestion

[Metadata versioning and ingestion](game-data.md#metadata-versioning-and-ingestion--2027-01-01)
records the observed URL structure and eight passing characterization tests.
Neither panel provided competing revisions. Synthetic out-of-order delivery
replaced newer definitions through both direct and resolver paths. The delayed
resolver also persisted the older data and exposed it to startup.

Prioritize storage loading for the first fix. Both initial and change handlers
admitted expired or incompatible cache entries that resolver reads reject.
In all four cases startup then saw the older value. No runtime change or
storage migration was made.

Clean-clone verification passed with 2,066 tests passing, zero failures and
one offline corpus skip. Focused coverage, both builds and bundle budgets passed.

## 2027-01-01 · Phase 2 startup and freshness

[Game data](game-data.md) records two retained startup batches, a live 90-second
check confirming HTTP response-body access and five passing synthetic freshness
tests. The historic building_upgrades label needs revalidation. Both batches
used building_upgrade_paths. A changed lookup URL alone did not refresh a cached
definition in tests. No live stale display was established. Next compare revisions
and follow ingestion through render before changing runtime policy.

Clean-clone verification passed with 2,058 tests passing, zero failures and one
skip for the unavailable offline corpus. Focused coverage, both builds and
bundle budgets passed.

## 2027-01-01 · Phase 1 baseline

Development at `8d7cb85` (0.0.835) includes the Great Building tier and research
boost fixes. Check those tests before reopening older reports. The historical
checkout was read only. No runtime changes or extension reloads were made.

### Local verification

Bluefin Dakota, Node 26.15.1, npm 11.21.3, Git and uvx were available.
Use [Contributing](../CONTRIBUTING.md) in a clean Git clone under the home
directory when the existing unpacked build may be in use. For CI-style setup
run `HUSKY=0 npm ci` then `npm run verify`. A source archive lacks Git metadata
needed by reference checks. In this run all nine focused modules reported
missing coverage under a temporary directory in /tmp. Moving the same clone
under home restored coverage. Investigate path handling before changing thresholds.

- Clean dependency install, version, published references, formatting, lint,
  types, contracts, RPC and locales passed on the baseline.
- 2,053 passed, zero failed, one skipped (optional offline metadata corpus).
  All nine focused coverage checks passed under home. Development and production
  builds succeeded. Production excluding maps measured 1,791.6 KB within budget.
  This establishes buildability, not byte-for-byte reproducibility.

### Live observation

Brave Origin Flatpak 1.101.68 already exposed loopback CDP. Chrome DevTools MCP
and direct discovery each found two game pages. Direct CDP returned 36 performance
metrics per page. In 18 seconds the pages received nine WebSocket frames in total
and sent one. A separate 30-second check enabled Network, Runtime and Log on both
games and two panel frames identified by their FoE-Info manifests. No error events
or game JSON XHR/fetch responses were observed in that check. No payloads were
saved. HTTP body availability, startup contents, worker attribution, installed
build revision and panel pairing remain unverified. See [browser debugging](browser-debugging.md).

### Historical evidence reconciled with development

The old protocol reference, October debugging archive, RPC registration notes,
decision log and runtime evidence proposal are leads. The following distinctions
matter when interpreting future observations.

| Historical lead                                                                                                                    | Current assessment                                                                                                                                                                                                                                                                     |
| ---------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A response batch contains a StartupService.getData result with city_map, user_data and goodsList                                   | Distinguish the outer batch from the startup object. StartupService consumes city data. Verify field presence and WebSocket framing independently before generalizing.                                                                                                                 |
| StaticDataService.getMetadata lists identifiers including building_entity_lookup, building_upgrades, great_building_tiers and grid | MetadataService registers the method and handles identifier/URL lookups. Recheck category names, revisions and direct CDN variants. Historical counts of 40 records and 49 Great Buildings are snapshot details.                                                                       |
| Incidents, dealer configuration and settlements                                                                                    | Current handlers register HiddenRewardService.getOverview, ItemExchangeService.getConfig and OutpostService.getAll/startEraOutpost. Registration proves local support only. Check actual traffic before adding aliases.                                                                |
| Limited-use Great Building rewards                                                                                                 | Retain the distinction between remaining uses and continuous boosts. Verify counter resets and partial updates against streamed definitions. Discard fixed building lists as runtime rules.                                                                                            |
| Old validation plans and architecture                                                                                              | Keep central service registration, isolated fixtures and separate evidence for receipt, dispatch, state and render. Retire old task IDs as priorities, provider-specific instructions, proposed trace infrastructure and assumptions that a successful build proves panel correctness. |

The historical task archive describes stale startup completions, partial settings
saves overwriting newer fields and stale Great Building progress. Existing
regressions cover [startup identity](../tests/msg/startup-render-barrier.test.mjs),
[partial saves](../tests/utils/worldStorage.test.mjs) and
[ranking recalculation](../tests/msg/great-buildings-contributions.test.mjs).
Use those as starting points. They do not establish cross-context atomicity or
correct panel timing in a running browser.

### Investigation order

Before adding more fixtures, audit legacy visit samples for identifying player
and guild fields. Some tracked samples contain these fields. Use synthetic
replacements and check dependent assertions before retiring any sample.

1. During a naturally occurring startup, follow the [passive procedure](browser-debugging.md).
   Record transport, relative order, envelope shape, service/method and metadata
   categories only. Compare later incremental updates. Distinguish missing events
   from events that predate attachment. Build minimal synthetic fixtures.
2. Extend [cache recovery tests](../tests/msg/metadata-recovery.test.mjs). In MetadataResolver, in-memory definitions and
   then persistent entries keyed by entity ID can satisfy resolution before a
   lookup URL is considered. The seven-day age limit and local schema version
   do not establish upstream freshness. Test a changed URL for the same ID,
   including startup before and after metadata. Confirm whether the client
   actually changes revisions this way before changing invalidation policy.
3. Keep both intake paths while measuring overlap. The MAIN observer wraps
   WebSocket traffic. Frame counts alone cannot prove dispatch by either path.
   Compare unique and repeated deliveries, reversed arrival and late completion
   after a world change. Exercise equal-length bodies with different middles
   against the sampled replay key and check final state, not only dispatch count.
   See [ordering and startup](architecture.md#packet-ordering-and-replay-suppression).
4. Prioritize reproduced data loss or wrong totals over cleanup. Require a failing
   regression, a minimal fix and verification. Compare heap, task time and render
   latency over equivalent sessions before optimizing. A metric sample cannot
   establish a leak.
