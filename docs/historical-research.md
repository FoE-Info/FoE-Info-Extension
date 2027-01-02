# Historical research reconciled with development

Reviewed 2027-01-02 against development at `0b7c6c0`. The September–October
2026 devbuild notes describe several different builds. The main sources were
the archived debugging observations and task history (especially T401.4),
FoE domain references, decisions ledger, runtime evidence design, agent
instructions and investigation plans T201–204, T302–303 and T409–414.

**Client evidence** below means the January observations already recorded in
[game data](game-data.md) and [maintenance](maintenance.md). **Historical**
means a report from the older notes whose original session was not rechecked.
**Fixture** and **source** describe what this branch can demonstrate offline.
An absent capture leaves a method unconfirmed. A dispatcher registration alone
cannot establish that the game sends it.

## Finding a service from a feature

These are exact keys in the current [RPC fixture catalog](../tests/fixtures/rpc/captured-rpcs.json).
Use them to locate examples. The catalog spans sessions and does not establish
which messages arrive together.

| Feature                      | Fixture keys                                                                                | Interpretation                                                                                                                                                            |
| ---------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Incidents                    | `HiddenRewardService.getOverview`                                                           | Start with the overview for incident types, even when the reward appears on a road.                                                                                       |
| Settlement                   | `OutpostService.getAll`, `OutpostService.startEraOutpost`, `EmissaryService.getAssigned`    | Keep emissaries distinct from `AllyService.getAssignedAllies` and QI's `GuildRaidsOutpostService.getOutpost`.                                                             |
| Antiques Dealer              | `ItemExchangeService.getConfig`, `InventoryService.getItems`                                | Configuration describes offers. Confirm actual grants from collection context.                                                                                            |
| Great Building contributions | `GreatBuildingsService.getConstructionRanking`                                              | [GreatBuildingsService](../src/js/msg/GreatBuildingsService.js) also registers `getContributions` and delegates it to InvestedService. The catalog lacks that second key. |
| GBG signals                  | `GuildBattlegroundSignalsService.setSignal`, `GuildBattlegroundSignalsService.removeSignal` | [GuildBattlegroundService](../src/js/msg/GuildBattlegroundService.js) accepts both methods under both service names. Preserve the observed class in reproductions.        |
| Treasury                     | `ClanService.getTreasuryBag`, `ClanService.getTreasuryLogs`                                 | [TreasuryService](../src/js/msg/TreasuryService.js) additionally accepts `ClanService.getTreasury` and `ResourceService.getTreasuryBag`.                                  |
| Boosts                       | `BoostService.getAllBoosts`, `BoostService.getTimerBoost`                                   | A bonus definition, a timed effect and a remaining-use counter answer different questions.                                                                                |

## Reading snapshots and events

- **Startup and metadata · client evidence.** The old description of a single
  Startup object applies to `responseData` inside one response in a batch.
  The sibling metadata response lists descriptors. Follow
  `building_entity_lookup` to per-entity URLs before looking for building
  statistics. January samples contained `building_upgrade_paths`. The older
  `building_upgrades` name is unconfirmed for this client. Avoid aliasing them
  or treating descriptor arrival as definition readiness.
- **Bonuses · historical and source.** The September audit covered 49 Great
  Buildings. An October Blue Galaxy snapshot had `double_collection.value`
  of 71 with no `amount`. This illustrates why strength cannot supply a use
  count. [BonusService](../src/js/msg/BonusService.mjs) gives Galaxy zero
  usable charges when inactive or missing an amount. That fallback does not
  prove the player used all charges. Keep chance effects such as Helping Hands
  and Relic Hunt separate from limited uses. Recheck tier variants against
  incoming records before extending the classification.
- **Rewards · source.** [RewardService](../src/js/msg/RewardService.js) reads
  `collectReward.responseData` as `[rewards, context, …]` and expands nested
  sets. `spoilsOfWar` identifies Himeji Castle even during GBG.
  `diplomaticGifts` identifies Space Carrier. The January GE session showed
  both `openChest` and a `guildExpedition` collection for chest loot. Adding
  both events to totals risks double counting. The October proposals for
  quest readiness, assemblies and shop offers are accounting choices. Before
  adding a route, establish which event grants the reward and test a repeated
  notification alongside two legitimate identical grants.
- **Treasury · fixture and historical.** The [pagination test](../tests/msg/har-treasury-pagination.test.mjs)
  uses `requestData[1]` as offset and distinguishes `responseData.count`
  from the current `logs` page. The old session visited offsets 0, 10, 20,
  then 10. The rendered count stayed at 30. The earlier sum was missing, so
  that check could not exclude duplicate donations in totals. Compare both
  rows and signed totals on revisit, then repeat with a changed first page.

## Diagnosing a missed or misleading transition

The older Inventory investigation found `getItems` and `getGreatBuildings`
during startup. A first open could load a `shop_inventory` atlas without
another Inventory RPC. A cached reopen could lack even that signal. Historical
tracing also found URL-only observations lost at a body check.

January client evidence adds the opposite failure. A lazy atlas preload
followed `OtherPlayerService.visitPlayer` by about 1.7 seconds. Treating it as
a Market opening hid the visited city. [ResourceService](../src/js/msg/ResourceService.js)
now guards the asset hint by view and keeps explicit Trade RPCs separate.
Check startup, first open, cached reopen and unrelated preload independently.

A historical cached return from GBG had no fresh CityMap response.
[CityMapService](../src/js/msg/CityMapService.js) restores Own City on
`AnnouncementsService.fetchAllAnnouncements` with an `announcements` array.
Whether that shape also occurs away from the main HUD remains a useful
negative case to observe before extending the heuristic.

For an authorized [passive investigation](browser-debugging.md):

1. Match the world, panel and DevTools host. Compare loaded bundle fingerprints
   with the intended build for each involved context. Record actual debug
   state separately from any scenario name.
2. Compare the same bounded interval at the network, bridge, dispatcher,
   state and rendered panel. Record method, shape, order and counts only.
   A matching bundle proves identity. Confirm callback execution separately.
3. Check the [delivery rules](architecture.md) before diagnosing a missing
   handler. Hidden or unready panels and expired reads can lose entries by
   design. The older WebSocket intake and replay assumptions are obsolete.
   Live `/socket/` frames are excluded. Do not add a replay queue to fill gaps.
4. Check collapsed and expanded states separately. Compare child scroll
   height with viewport height and overflow. Historical Army rows existed
   below a clipped viewport, while a GBG table retained space when collapsed.
   A DOM row count alone misses both failures.

## Investigations worth continuing

1. **Explicit zero probability · fixed, live occurrence open (T302).**
   Across historical metadata-store building files, 15,903 random product
   entries under component production options had wrapped products and
   chances strictly between zero and one. These included 8,699 generic
   rewards, 7,066 resources and 138 guild resources. Counts include repeated
   options across eras. No zero or omitted chance appeared in this sample.
   [Regression tests](../tests/calc/random-production-chance.test.mjs) use
   synthetic resource and unit reward variants of those wrappers. Before
   the fix, map unit totals and both production calculators counted all
   eight units or Forge Points at zero chance, even after compaction.
   All three now preserve zero and default only null or missing chances to
   one. The missing-value default preserves existing behavior. Confirm its
   meaning if such an option appears during passive client observation.
2. **Metadata and storage lifecycle (T201–204) · offline suite complete.**
   Expired/incompatible cache hydration, post-world-reset render invalidation,
   alias eviction/cleanup (`GreatBuildingRegistry`, `entityResolver`,
   `legacyEntityProxy`), `MetadataStore.reset()` subscriber ownership (T203),
   and cross-context storage write concurrency (`worldStorage.js` Web Locks +
   bounded verify-and-replay, plus routing `options.js` through
   `updateGlobalSettings`, T204) are all covered by regression tests and
   verified fixes (synthetic evidence; live multi-panel confirmation remains
   open).
3. **Mechanics requiring observation (T303 and domain notes).** Compare
   own-city and aided production with matching options, adjacency and era
   before attributing differences to rounding. The old GE difficulty-five
   defense-stat rule and Critical Hit target restrictions remain hypotheses.
   Seek battle-specific inputs and outcomes. January GE section data alone
   establishes neither. For PvP, GE and QI use the January RPC tables in
   [game data](game-data.md) in place of older claims of missing captures.

Keep these as regression scenarios and research questions. Historical task
statuses, verification totals, generated dependency graphs and proposed
service-worker or storage redesigns carry no acceptance authority here.
