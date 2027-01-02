# FoE-Info Application Guide

FoE-Info is a passive Chrome Manifest V3 extension for [Forge of Empires](https://en.forgeofempires.com) players. It reads live network traffic to show information the base game does not provide, without game mutation, botting, or automation. Traffic reaches the extension over two read-only intake paths. The [security architecture](security-architecture.md) describes their trust boundaries.

- Great Building investment, tier-aware suggested donations, and snipe math
- City production, collection times, harvest yields, and active-building unaided warnings
- Blue Galaxy harvest assistant and high-value production ranking
- Military, attack, and city boost totals across all combat arenas (GBG, GE, QI, PvP), including dynamic Castle and Historical Ally boosts and passive Great Building bonuses
- Limited-use Great Building charge counters (Bonus panel)
- Guild Battlegrounds (attrition, province lock timers, target generator copy/post workflow)
- Guild Expedition progress, encounters, and guild contribution rankings
- Goods Inventory, Treasury stock, and resource flows
- Incidents, cultural settlement outposts, and historical allies
- Resizable army inventory with session unit-change tracking and player social rosters (Friends, Neighbors, Guild)

- Source code: <https://github.com/FoE-Info/FoE-Info-Extension>
- Issues and support: <https://github.com/FoE-Info/FoE-Info-Extension/issues>
- Architecture: [architecture.md](architecture.md)
- Debugging and diagnostics: [debugging.md](debugging.md)
- Web Store and compliance: [chrome-web-store.md](chrome-web-store.md)

## Installing the Extension

1. Open `chrome://extensions`
2. Enable **Developer mode** (top-right toggle)
3. Click **Load unpacked**
4. Select the generated folder, e.g. `build/FoE-Info-DEV` for a development build

## Using the Extension

1. Open your game world, e.g. `https://en0.forgeofempires.com` (any language works)
2. Press `Ctrl+Shift+I` to open DevTools
3. Click `>>` in the DevTools tab bar and select **FoE-Info (DEV)**
4. Load/enter the game to start FoE-Info
5. Click the tools icon in the panel header to change options

Great Building cards show Copper or Gold and apply the corresponding Arc bonus
to rewards. Copper buildings have five reward places and Gold buildings have seven.
When the tier is missing, a reward at rank six or seven identifies Gold.
Rewards at all five ranks from one through five, with no higher rewarded rank,
identify Copper. Extra contributors without rewards do not count. Incomplete
rankings without a known tier show Copper (assumed).
Donation copy text omits positions once the full suggested
amount would exceed the FP remaining for the level.
For other players' Gold buildings, unlocked research contribution boosts are
added to the Gold Arc bonus when research progress and metadata are available.
The City Overview displays this combined Gold bonus.
Copper (default 190%) and Gold (default 120%) donation rates are both
configurable per world in Options; a rate specified in a conversation title
still takes precedence.
Titles with two rates (such as `1.92 / 1.2`, `1.9 - 1.2`, or `1.2 & 2.0`) set
both Copper (`180%–200%`) and Gold (`110%–179%`); single-rate titles override
only their matching tier, and closing a thread or visiting another player's
city restores the configured Options rates.

### Panel Notes

- **City Overview & Bonus:** Permanent passive Great Building percentage bonuses
  (such as Helping Hands, Plunder and Pillage, Mysterious Shards, and Relic Hunt)
  appear in City Overview under Critical Strike; the Bonus panel shows
  limited-use charges (`Remaining`) only. Idle or unconnected manual-production
  buildings are excluded from Daily Production totals and Unaided warnings.
- **Army:** Tracks net session unit changes in a compact `Changes` summary under
  the `Total` header (with Rogues delta on the `Rogues` line), keeping the era
  inventory table and Copy output focused on current counts. Main-city battle
  losses update optimistically from `BattlefieldService` and reconcile on the
  next `ArmyUnitManagementService.getArmyInfo`.
- **GBG Target Generator:** Clicking **Copy** copies the callout and stays in
  copy mode; the action switches to **Post** only when the in-game Message
  Center target thread is opened.
- **Goods Inventory & Treasury Stock:** Goods Inventory filters out Special
  Goods; Treasury Stock filters out Guild Expedition trophies and expedition
  points, recognizes `NoAge`, and groups Medals under `AA`.

## Debugging

- Right-click the FoE-Info panel and choose **Inspect**, then open the **Console** tab.
- Click the FoE-Info logo in the panel header to toggle **debug mode** (switches to a bug icon), activating module-scoped diagnostics (`[FoE-Info:<Module>]`).
- See [debugging](debugging.md) for runtime diagnostic tags and RPC filtering; [browser debugging](browser-debugging.md) owns browser investigation procedures.

## Project Structure & Architecture

```text
src/
  chrome/     MV3 manifests, panel.html, options.html
  css/        Bootstrap 5.3 theme and component stylesheets
  i18n/       7-language localization dictionaries (de, el, en, es, fr, gr, it)
  types/      TypeScript declarations
  js/
    calc/       Pure calculation engines (boosts, production, goods, units)
    fn/         Feature-scoped UI bindings and DOM helpers
    msg/        InnoGames JSON-RPC service handlers
    parsers/    Game-payload parsers
    protocol/   Network routing, message dispatching, packet interception
    state/      In-memory reactive state & metadata stores
    ui/         DOM rendering, cards, popover components
    utils/      Storage, copy, i18n, and logging utilities
    vars/       Panel option and view state
tests/        Native Node.js test suites (node:test)
```

See [architecture](architecture.md) for data pipeline flow, RPC dispatching, and layer invariants. See the [Chrome Web Store guide](chrome-web-store.md) for store and compliance details.

## Application boundaries

FoE-Info observes game traffic without sending game requests or automating gameplay. The [security architecture](security-architecture.md) owns the intake and trust boundaries. [Architecture](architecture.md) owns application layers, dynamic metadata, and calculation invariants.
