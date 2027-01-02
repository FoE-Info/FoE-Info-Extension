import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import allyPkg from '../../src/js/msg/AllyService.js';
import armyPkg from '../../src/js/msg/ArmyUnitManagementService.js';
import autoAidPkg from '../../src/js/msg/AutoAidService.js';
import boostPkg from '../../src/js/msg/BoostService.js';
import castlePkg from '../../src/js/msg/CastleSystemService.js';
import hiddenPkg from '../../src/js/msg/HiddenRewardService.js';
import inventoryPkg from '../../src/js/msg/InventoryService.js';
import exchangePkg from '../../src/js/msg/ItemExchangeService.js';
import metadataPkg from '../../src/js/msg/MetadataService.js';
import outpostPkg from '../../src/js/msg/OutpostService.js';
import questPkg from '../../src/js/msg/QuestService.js';
import registryPkg from '../../src/js/msg/registerServices.js';
import resourcePkg from '../../src/js/msg/ResourceService.js';
import timePkg from '../../src/js/msg/TimeService.js';
import treasuryPkg from '../../src/js/msg/TreasuryService.js';
import dispatcherPkg from '../../src/js/protocol/MessageDispatcher.js';
import storePkg from '../../src/js/state/MetadataStore.js';

const { MessageDispatcher, messageDispatcher } = dispatcherPkg;
const { metadataStore } = storePkg;
const { armyUnitManagementService, applyBattlefieldLosses, clearArmyUnits } =
  armyPkg;
const { HiddenRewardService, hiddenRewardService } = hiddenPkg;
const { CastleSystemService, castleSystemService } = castlePkg;
const { BoostService, boostService } = boostPkg;
const { AllyService, allyService } = allyPkg;
const { InventoryService, inventoryService } = inventoryPkg;
const { OutpostService, outpostService } = outpostPkg;
const { AutoAidService, autoAidService } = autoAidPkg;
const { TreasuryService, treasuryService } = treasuryPkg;
const { QuestService, questService } = questPkg;
const { ItemExchangeService, itemExchangeService } = exchangePkg;
const { TimeService, timeService } = timePkg;

function loadFixture(filename) {
  const filePath = new URL(
    `../../tests/fixtures/rpc/${filename}`,
    import.meta.url,
  );
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

test('Domain Services Protocol & Registration Suite', async (t) => {
  // Test 1: Global singletons registered by the central registry
  await t.test(
    'Singletons are instantiated and registered on messageDispatcher',
    async () => {
      assert.ok(hiddenRewardService instanceof HiddenRewardService);
      assert.ok(castleSystemService instanceof CastleSystemService);
      assert.ok(boostService instanceof BoostService);
      assert.ok(allyService instanceof AllyService);
      assert.ok(inventoryService instanceof InventoryService);
      assert.ok(outpostService instanceof OutpostService);
      assert.ok(autoAidService instanceof AutoAidService);
      assert.ok(treasuryService instanceof TreasuryService);
      assert.ok(questService instanceof QuestService);
      assert.ok(itemExchangeService instanceof ItemExchangeService);
      assert.ok(timeService instanceof TimeService);

      // Test routing via default messageDispatcher singleton across services
      registryPkg.registerAllServices(messageDispatcher);
      const hiddenFixture = loadFixture('HiddenRewardService.getOverview.json');
      const timeFixture = loadFixture('TimeService.updateTime.json');
      const batchRes = await messageDispatcher.dispatchBatch([
        {
          __class__: 'ServerRequest',
          requestClass: 'HiddenRewardService',
          requestMethod: 'getOverview',
          responseData: hiddenFixture,
        },
        {
          __class__: 'ServerRequest',
          requestClass: 'TimeService',
          requestMethod: 'updateTime',
          responseData: timeFixture,
        },
      ]);
      assert.equal(batchRes.succeeded, 2);
      assert.deepEqual(
        batchRes.results.map(({ result }) => result.success),
        [true, true],
      );
    },
  );

  // Test 2: ResourceService (Player Resource Bag & Goods Inventory)
  await t.test(
    'ResourceService: parses playerResourceBag and extracts FP and goods',
    async () => {
      const { getPlayerResourceBag, getPlayerResources } = resourcePkg;
      const fixture = loadFixture('ResourceService.getPlayerResourceBag.json');

      const msg = {
        __class__: 'ServerRequest',
        requestClass: 'ResourceService',
        requestMethod: 'getPlayerResourceBag',
        responseData: fixture,
      };

      const res = getPlayerResourceBag(msg);
      assert.ok(res);
      assert.equal(res.strategy_points, 37732);
      assert.equal(res.advanced_dna_data, 49993);
      assert.equal(res.asteroid_ice, 27237);
      assert.equal(res.mars_ore, 23241);
      assert.equal(res.promethium, 70576);
      assert.equal(res.orichalcum, 67845);
      assert.equal(res.money, 52493792449);
      assert.equal(res.supplies, 22037079714);

      // Assert Resources export and availableFP updated
      assert.equal(resourcePkg.Resources.strategy_points, 37732);
      assert.equal(resourcePkg.availableFP, 37732);

      // Test direct payload format
      const directRes = getPlayerResources(fixture);
      assert.equal(directRes.strategy_points, 37732);
      assert.equal(directRes.mars_ore, 23241);

      // Dispatcher integration via ResourceService.register
      const dispatcher = new MessageDispatcher();
      if (resourcePkg.register) resourcePkg.register(dispatcher);
      const dispatchRes = await dispatcher.dispatchBatch([
        msg,
        {
          __class__: 'ServerRequest',
          requestClass: 'TradeService',
          requestMethod: 'getTradeOffers',
          responseData: [],
        },
        {
          __class__: 'ServerRequest',
          requestClass: 'InventoryService',
          requestMethod: 'getItems',
          responseData: [],
        },
      ]);
      assert.equal(dispatchRes.succeeded, 3);
    },
  );

  // Test 3: ArmyUnitManagementService (Unit Counts & Rogue Calculations)
  await t.test(
    'ArmyUnitManagementService: parses armyInfo, calculates rogues and unit breakdown',
    async () => {
      clearArmyUnits();
      const fixture = {
        counts: [
          { unitTypeId: 'rogue', unattached: 50, attached: 10 },
          { unitTypeId: 'champion', unattached: 20, attached: 5 },
        ],
      };

      const msg = {
        __class__: 'ServerRequest',
        requestClass: 'ArmyUnitManagementService',
        requestMethod: 'getArmyInfo',
        responseData: fixture,
      };

      const res = armyUnitManagementService(msg);
      assert.ok(res);
      assert.equal(res.success, true);
      assert.equal(res.rogues, 60);
      assert.equal(res.allUnits, 25);
      assert.equal(res.totalUnits, 85);
      assert.equal(res.armyUnits['rogue'], 60);
      assert.equal(res.armyUnits['champion'], 25);

      // Direct array payload format
      const directRes = armyUnitManagementService({
        responseData: fixture.counts,
      });
      assert.ok(directRes);
      assert.equal(directRes.rogues, 60);
      assert.equal(directRes.allUnits, 25);

      // Dispatcher integration via armyUnitManagementService.register
      const dispatcher = new MessageDispatcher();
      armyUnitManagementService.register(dispatcher);

      const dispatchInfoRes = await dispatcher.dispatchBatch([msg]);
      assert.equal(dispatchInfoRes.succeeded, 1);
      assert.equal(dispatchInfoRes.results[0].result.rogues, 60);

      const dispatchOverviewRes = await dispatcher.dispatchBatch([
        {
          __class__: 'ServerRequest',
          requestClass: 'ArmyUnitManagementService',
          requestMethod: 'getArmyOverview',
          responseData: fixture,
        },
      ]);
      assert.equal(dispatchOverviewRes.succeeded, 1);
      assert.equal(dispatchOverviewRes.results[0].result.rogues, 60);

      // Multi-era and Stellar Age Discovery (SAD) unit resolution
      metadataStore.registerUnits([
        {
          unitTypeId: 'StellarAgeDiscovery_heavy_melee',
          name: 'FGX-102 Anvil',
          era: 'StellarAgeDiscovery',
        },
        {
          unitTypeId: 'galactic_juggernaut',
          name: 'Galactic Juggernaut',
          era: 'SpaceAgeSpaceHub',
        },
        { unitTypeId: 'rifleman', name: 'Rifleman', era: 'IndustrialAge' },
      ]);

      const sadFixture = {
        counts: [
          { unitTypeId: 'StellarAgeDiscovery_heavy_melee', count: 500 },
          { unitTypeId: 'galactic_juggernaut', count: 141799 },
          { unitTypeId: 'rifleman', count: 674 },
        ],
      };
      const sadRes = armyUnitManagementService({
        responseData: sadFixture,
      });
      assert.ok(sadRes);
      assert.equal(sadRes.allUnits, 500 + 141799 + 674);
      assert.ok(
        sadRes.unitsPerEra.some((u) => u.text.startsWith('SAD: Anvil 500')),
        'Expected SAD unit Anvil with SAD prefix',
      );
      assert.ok(
        sadRes.unitsPerEra.some((u) =>
          u.text.startsWith('SASH: Galactic Juggernaut 141799'),
        ),
        'Expected SASH unit Galactic Juggernaut with SASH prefix',
      );
      assert.ok(
        sadRes.unitsPerEra.some((u) => u.text.startsWith('InA: Rifleman 674')),
        'Expected InA unit Rifleman with InA prefix',
      );
    },
  );

  await t.test(
    'ArmyUnitManagementService: tracks total unitsDiff, newly gained unit types, and depleted types',
    () => {
      clearArmyUnits();
      const defs = {
        hover_tank: { name: 'Hover Tank', era: 'FutureEra' },
        rail_gun: { name: 'Rail Gun', era: 'FutureEra' },
        drone_swarm: { name: 'Drone Swarm', era: 'FutureEra' },
      };

      // Initial snapshot establishes session baseline (0 rogues, 100 hover_tank, 3 rail_gun)
      const initial = armyUnitManagementService(
        {
          responseData: {
            counts: [
              { unitTypeId: 'hover_tank', unattached: 100 },
              { unitTypeId: 'rail_gun', unattached: 3 },
            ],
          },
        },
        { MilitaryDefs: defs },
      );
      assert.equal(initial.unitsDiff, 0);
      assert.equal(initial.diff, 0);
      assert.equal(initial.allUnits, 103);

      // Next snapshot: lose 2 hover_tank, deplete all 3 rail_gun (omitted), gain 5 new drone_swarm and 4 new rogues
      const updated = armyUnitManagementService(
        {
          responseData: {
            counts: [
              { unitTypeId: 'hover_tank', unattached: 98 },
              { unitTypeId: 'drone_swarm', unattached: 5 },
              { unitTypeId: 'rogue', unattached: 4 },
            ],
          },
        },
        { MilitaryDefs: defs },
      );
      assert.equal(updated.allUnits, 103);
      assert.equal(updated.unitsDiff, 0);
      assert.equal(updated.diff, 4);
      const hover = updated.unitsPerEra.find((u) => u.name === 'Hover Tank');
      const drone = updated.unitsPerEra.find((u) => u.name === 'Drone Swarm');
      assert.equal(hover?.change, -2);
      assert.equal(drone?.change, 5);
      assert.deepEqual(updated.unitChanges, [
        { era: 'FutureEra', name: 'Drone Swarm', change: 5 },
        { era: 'FutureEra', name: 'Hover Tank', change: -2 },
        { era: 'FutureEra', name: 'Rail Gun', change: -3 },
      ]);

      // Lose 1 more hover_tank -> net total unitsDiff is -1
      const afterLoss = armyUnitManagementService(
        {
          responseData: {
            counts: [
              { unitTypeId: 'hover_tank', unattached: 97 },
              { unitTypeId: 'drone_swarm', unattached: 5 },
              { unitTypeId: 'rogue', unattached: 4 },
            ],
          },
        },
        { MilitaryDefs: defs },
      );
      assert.equal(afterLoss.unitsDiff, -1);
      assert.equal(afterLoss.diff, 4);
    },
  );

  await t.test(
    'BattlefieldService optimistic losses update immediately, guard QI/duplicates, and reconcile on getArmyInfo',
    () => {
      clearArmyUnits();
      const defs = {
        hover_tank: { name: 'Hover Tank', era: 'FutureEra' },
        rail_gun: { name: 'Rail Gun', era: 'FutureEra' },
      };

      // Before baseline exists, battle losses are ignored
      const beforeBaseline = applyBattlefieldLosses({
        responseData: {
          battleId: 1,
          battleType: 'pvp_arena',
          state: {
            winnerBit: 1,
            unitsOrder: [{ unitId: 10, unitTypeId: 'rogue', teamFlag: 1 }],
          },
        },
      });
      assert.equal(beforeBaseline.applied, false);

      // Establish baseline: 10 hover_tank, 1 rail_gun, 50 rogues
      armyUnitManagementService(
        {
          responseData: {
            counts: [
              { unitTypeId: 'hover_tank', unattached: 10 },
              { unitTypeId: 'rail_gun', unattached: 1 },
              { unitTypeId: 'rogue', unattached: 50 },
            ],
          },
        },
        { MilitaryDefs: defs },
      );

      // Unfinished battle (winnerBit 0) is ignored
      const unfinished = applyBattlefieldLosses({
        responseData: {
          battleId: 2,
          battleType: 'pvp_arena',
          state: {
            winnerBit: 0,
            unitsOrder: [{ unitId: 20, unitTypeId: 'rogue', teamFlag: 1 }],
          },
        },
      });
      assert.equal(unfinished.applied, false);

      // Quantum Incursions (guild_raids) getArmyInfo must NOT clobber main-city army state
      const qiArmyByContext = armyUnitManagementService(
        {
          requestData: [
            { __class__: 'ArmyContext', battleType: 'guild_raids' },
          ],
          responseData: {
            counts: [
              { unitTypeId: 'guild_raids_spearman', unattached: 8 },
              { unitTypeId: 'guild_raids_catapult', unattached: 8 },
            ],
          },
        },
        { MilitaryDefs: defs },
      );
      assert.equal(qiArmyByContext.ignored, true);

      const qiArmyByUnits = armyUnitManagementService(
        {
          responseData: {
            counts: [{ unitTypeId: 'guild_raids_cataphract', unattached: 8 }],
          },
        },
        { MilitaryDefs: defs },
      );
      assert.equal(qiArmyByUnits.ignored, true);

      // Quantum Incursions (guild_raids) battle is ignored (both by battleType and guild_raids_ unit prefix)
      const qiBattle = applyBattlefieldLosses({
        responseData: {
          battleId: 3,
          battleType: { type: 'guild_raids' },
          state: {
            winnerBit: 1,
            unitsOrder: [
              { unitId: 30, unitTypeId: 'guild_raids_catapult', teamFlag: 1 },
              { unitId: 31, unitTypeId: 'hover_tank', teamFlag: 1 },
            ],
          },
        },
      });
      assert.equal(qiBattle.applied, false);

      const qiPrefixBattle = applyBattlefieldLosses({
        responseData: {
          battleId: 301,
          state: {
            winnerBit: 1,
            unitsOrder: [
              { unitId: 32, unitTypeId: 'guild_raids_spearman', teamFlag: 1 },
            ],
          },
        },
      });
      assert.equal(qiPrefixBattle.applied, false);

      // Finished PvP battle: 1 dead hover_tank, 1 dead rail_gun (depleted -> 0), 1 dead rogue
      // Duplicate unitId in retiredUnits and dead enemy (teamFlag 2) must not be counted
      const pvpBattle = {
        responseData: {
          battleId: 4,
          battleType: { type: 'pvp_arena' },
          state: {
            winnerBit: 1,
            unitsOrder: [
              {
                unitId: 40,
                unitTypeId: 'hover_tank',
                teamFlag: 1,
                currentHitpoints: 0,
              },
              {
                unitId: 41,
                unitTypeId: 'hover_tank',
                teamFlag: 1,
                currentHitpoints: 5,
              },
              { unitId: 42, unitTypeId: 'rail_gun', teamFlag: 1 },
              { unitId: 43, unitTypeId: 'rogue', teamFlag: 1 },
              { unitId: 44, unitTypeId: 'hover_tank', teamFlag: 2 },
            ],
            retiredUnits: [{ unitId: 42, unitTypeId: 'rail_gun', teamFlag: 1 }],
          },
        },
      };
      const applied = applyBattlefieldLosses(pvpBattle);
      assert.equal(applied.applied, true);
      assert.equal(applied.lost, 3);
      assert.equal(applied.rogues, 49);
      assert.equal(applied.diff, -1);
      assert.equal(applied.allUnits, 9);
      assert.equal(applied.unitsDiff, -2);
      assert.deepEqual(applied.unitChanges, [
        { era: 'FutureEra', name: 'Hover Tank', change: -1 },
        { era: 'FutureEra', name: 'Rail Gun', change: -1 },
      ]);

      // Duplicate delivery of the same battleId must not double-subtract
      const dup = applyBattlefieldLosses(pvpBattle);
      assert.equal(dup.applied, false);

      // Authoritative getArmyInfo reconciles cleanly (e.g. player diamond-revived rail_gun)
      const reconciled = armyUnitManagementService(
        {
          responseData: {
            counts: [
              { unitTypeId: 'hover_tank', unattached: 9 },
              { unitTypeId: 'rail_gun', unattached: 1 },
              { unitTypeId: 'rogue', unattached: 49 },
            ],
          },
        },
        { MilitaryDefs: defs },
      );
      assert.equal(reconciled.allUnits, 10);
      assert.equal(reconciled.unitsDiff, -1);
      assert.equal(reconciled.diff, -1);
      assert.deepEqual(reconciled.unitChanges, [
        { era: 'FutureEra', name: 'Hover Tank', change: -1 },
      ]);
    },
  );

  // Test 4: Shared RPC keys are owned by modern services with zero duplicates
  await t.test(
    'registerAllServices: registers BoostService.getAllBoosts exactly once with no duplicates',
    () => {
      const counts = new Map();
      const fakeDispatcher = {
        register(requestClass, requestMethod) {
          if (requestClass && requestMethod) {
            const key = `${requestClass}.${requestMethod}`;
            counts.set(key, (counts.get(key) || 0) + 1);
          }
          return fakeDispatcher;
        },
        registerFallback() {
          return fakeDispatcher;
        },
        registerGlobalFallback() {
          return fakeDispatcher;
        },
        registerDirectMetadata() {
          return fakeDispatcher;
        },
        setPriority() {
          return fakeDispatcher;
        },
      };
      registryPkg.registerAllServices(fakeDispatcher);
      assert.equal(counts.get('BoostService.getAllBoosts'), 1);
      const duplicates = [...counts.entries()].filter(([, count]) => count > 1);
      assert.equal(duplicates.length, 0);
    },
  );

  // Test 5: MetadataService: ResearchTechnology & AllyMetadata route to store without throwing
  await t.test(
    'MetadataService: ResearchTechnology & AllyMetadata route to store without throwing',
    async () => {
      metadataStore.reset();
      const processEntry = metadataPkg.processMetadataEntry;

      processEntry({
        __class__: 'ResearchTechnology',
        id: 'tech_arc_extended',
        name: 'Extended Tests of the Arc',
        era: 'ProgressiveEra',
      });
      processEntry({
        __class__: 'AllyMetadata',
        id: 'ally_greek_warrior',
        name: 'Greek Warrior',
        era: 'IronAge',
      });

      assert.equal(metadataStore.technologies.size, 1);
      assert.equal(
        metadataStore.technologies.get('tech_arc_extended').name,
        'Extended Tests of the Arc',
      );
      assert.equal(metadataStore.allies.size, 1);
      assert.equal(
        metadataStore.allies.get('ally_greek_warrior').name,
        'Greek Warrior',
      );
    },
  );

  // Test 6: ResourceService: singular getResourceDefinition merges without wiping catalogue
  await t.test(
    'ResourceService: singular getResourceDefinition merges without wiping catalogue',
    async () => {
      resourcePkg.getResourceDefinitions({
        responseData: [
          { id: 'strategy_points', name: 'Forge Points', era: 'NoAge' },
          { id: 'goods_0', name: 'Current Era Goods', era: 'ContemporaryEra' },
        ],
      });
      const before = resourcePkg.ResourceDefs.length;

      resourcePkg.getResourceDefinition({
        responseData: { id: 'guild_power', name: 'Guild Power', era: 'NoAge' },
      });
      assert.equal(resourcePkg.ResourceDefs.length, before + 1);
      assert.equal(resourcePkg.ResourceNames.guild_power, 'Guild Power');

      resourcePkg.getResourceDefinition({
        responseData: {
          id: 'strategy_points',
          name: 'Forge Points (updated)',
          era: 'NoAge',
        },
      });
      assert.equal(
        resourcePkg.ResourceDefs.length,
        before + 1,
        'updated entry must not duplicate',
      );
      assert.equal(
        resourcePkg.ResourceNames.strategy_points,
        'Forge Points (updated)',
      );
    },
  );
});
