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

- A fresh disk entry for the same ID wins even when a different URL is already
  available. The startup callback sees the old definition.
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
| Resolver starts A, lookup B, direct B, resolver finishes A | B is visible before completion. A then replaces it in memory and mock storage. Startup's completion callback sees A while the lookup still points to B.                     |
| Lookup A, lookup B, direct B, direct A                     | The late body replaces B in memory even though the lookup still points to B.                                                                                                |
| One direct body with both handlers registered              | Both handlers receive the parsed suffix. One entity change is published for this fixture. This does not measure renders or duplicate delivery across browser capture paths. |

The direct router passes metaHash to both the direct handler and a synthetic
StaticDataService.getMetadata message. MetadataService routes by data shape.
The city entity write does not check the suffix. MetadataResolver also processes
a successful download and queues its data for persistence without rechecking
the selected URL. A startup run guard protects render completion, not these
writes. The tests observe callbacks and in-memory aliases, not a real panel.
They document current behavior for a future fix, not desired stale-write policy.

### Storage loading bypasses resolver checks

The seven-day limit and version check above apply to resolver reads only.
The panel also loads a full local storage snapshot and subscribes to storage
changes. Both paths feed storageMetadataHydrator, which forwards every entry
containing data to processMetadataData without checking version or fetchedAt.
The resulting in-memory definition can satisfy startup before resolution runs.

Four synthetic cases sent an eight-day-old schema 1 entry or a current schema 2
entry through handleReceiveStorage and handleStorageChange. In each case the
entry replaced a directly ingested definition in helper and store lookups.
The next startup gate rendered the stored value without invoking resolution.
This reproduces inconsistent cache acceptance independently of CDN versioning.
It does not establish how often a live session encounters these inputs.

### Next validation

Prioritize consistent cache acceptance across the resolver, snapshot and
change handlers. Preserve legacy CityEntityDefs handling separately. Check
missing timestamps, mixed valid and expired entries, an empty accepted set,
offline fallback and pending startup completion. Existing
[storage tests](../tests/state/storage-metadata-hydrator.test.mjs) expect
entries without timestamps to load and one omits the schema version as well.
Decide how to handle those inputs explicitly. These fixtures alone do not prove
that a released version wrote that format. Do not delete stored data.

Then isolate the resolver race where the selected URL changes during an
outstanding download. Test both a successful replacement and an unavailable
replacement, retaining usable offline data. Check persistent writes as well
as render callbacks. For direct delivery, establish how to distinguish an
obsolete body from a new body arriving before its lookup. A simple mismatch
rejection could drop valid new data. Compare future naturally received lookup
revisions and corresponding definitions before adopting a CDN invalidation rule.
