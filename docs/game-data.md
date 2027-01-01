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
