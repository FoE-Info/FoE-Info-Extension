import assert from 'node:assert/strict';
import test from 'node:test';

test('Great Buildings Unified Panel & Registry Suite', async (t) => {
  const gbRegistryPkg =
    await import('../../src/js/state/GreatBuildingRegistry.js');
  const metadataStorePkg = await import('../../src/js/state/MetadataStore.js');
  const metadataStore = (metadataStorePkg.default || metadataStorePkg)
    .metadataStore;
  const { calculateLevelCost, registerGreatBuilding, getGreatBuilding, reset } =
    gbRegistryPkg.default || gbRegistryPkg;

  const gbDonationPkg = await import('../../src/js/msg/GbDonationService.js');
  const {
    extractRankingParams,
    getSelfContribution,
    syncGbSelected,
    calculateSafeSpots,
  } = gbDonationPkg.default || gbDonationPkg;

  const gbServicePkg =
    await import('../../src/js/msg/GreatBuildingsService.js');
  const { greatBuildingsService } = gbServicePkg.default || gbServicePkg;
  const cityMapPkg = await import('../../src/js/msg/CityMapService.js');
  const { cityMapService } = cityMapPkg.default || cityMapPkg;
  const otherPlayerPkg = await import('../../src/js/msg/OtherPlayerService.js');
  const { otherPlayerService } = otherPlayerPkg.default || otherPlayerPkg;

  t.beforeEach(() => {
    reset();
  });

  await t.test(
    'city level changes discard old donors before rankings refresh',
    () => {
      let card;
      const service = gbServicePkg.createGreatBuildingsService({
        greatBuildingsState: {
          setDonors(payload) {
            card = payload;
          },
          setInfo() {},
          setDonation() {},
        },
      });
      registerGreatBuilding(
        { id: 123, level: 12, current: 100, total: 999 },
        0,
      );
      const open = (level, fp) =>
        service.getConstruction({
          requestData: [123, 0, level],
          responseData: [{ rank: 1, forge_points: fp }],
        });
      open(12, 100);
      assert.equal(card.rankings.length, 1);
      card.Top[1] = 100;
      card.GBrewards[1] = 50;
      cityMapService.handleUpdateEntity(
        { responseData: { id: 123, type: 'greatbuilding', level: 13 } },
        {
          GBselected: card.GBselected,
          showGreatBuldingDonation: service.showGreatBuldingDonation,
        },
      );
      assert.equal(card.GBselected.level, 13);
      assert.equal(card.GBselected.current, 0);
      assert.deepEqual(card.rankings, []);
      assert.equal(card.Top[1], 0);
      assert.equal(card.GBrewards[1], 0);
      open(13, 25);
      assert.equal(card.rankings[0].forge_points, 25);
    },
  );

  await t.test(
    'contribution progress stays with its owner and resets on a new level',
    () => {
      const service = gbServicePkg.createGreatBuildingsService({
        state: { MyInfo: { id: 42 } },
      });
      for (const owner of [0, 42]) {
        registerGreatBuilding(
          { id: 123, level: 12, current: 100, total: 999, currentTier: 'gold' },
          owner,
        );
      }
      const contribute = (owner, progress) =>
        service.contributeForgePoints({
          requestData: [123, owner, 12, 20],
          responseData: [
            { player: { player_id: owner }, forge_points: progress },
          ],
        });
      contribute(42, 120);
      assert.equal(getGreatBuilding(42, 123).current, 120);
      assert.equal(getGreatBuilding(0, 123).current, 120);
      contribute(88, 333);
      assert.equal(getGreatBuilding(0, 123).current, 120);
      assert.equal(getGreatBuilding(42, 123).current, 120);
      registerGreatBuilding({ id: 123, level: 12 }, 0);
      assert.equal(getGreatBuilding(0, 123).current, 120);
      assert.equal(getGreatBuilding(0, 123).total, 999);
      registerGreatBuilding({ id: 123, level: 13 }, 0);
      assert.equal(getGreatBuilding(0, 123).current, 0);
      assert.equal(getGreatBuilding(0, 123).total, 0);
      registerGreatBuilding(
        { id: 123, level: 13, current_progress: 0, max_progress: 1111 },
        0,
      );
      const selected = {};
      service.syncRankingPayload(
        { responseData: [] },
        { playerId: 42, entityId: 123 },
        13,
        selected,
      );
      assert.equal(selected.current, 0);
      assert.equal(selected.total, 1111);
    },
  );

  await t.test(
    'own rankings keep the overview tier when city snapshots omit it',
    async () => {
      const { MessageDispatcher } =
        await import('../../src/js/protocol/MessageDispatcher.js');
      const dispatcher = new MessageDispatcher();
      const selected = {};
      const options = {
        MyInfo: { id: 42, name: 'owner' },
        GBselected: selected,
        otherPlayerServiceUpdateActions: () => {},
      };
      otherPlayerService.register(dispatcher, options);
      greatBuildingsService.register(dispatcher, options);
      const buildings = [
        {
          entity_id: 11,
          level: 36,
          city_entity_id: 'X_ProgressiveEra_Landmark2',
          currentTier: { value: 'copper' },
        },
        {
          entity_id: 12,
          level: 131,
          city_entity_id: 'X_FutureEra_Landmark1',
          currentTier: { value: 'gold' },
        },
      ].map((b) => ({ ...b, player: { player_id: 42 } }));
      for (const b of buildings) {
        registerGreatBuilding(
          {
            id: b.entity_id,
            level: b.level,
            state: {
              invested_forge_points: 415,
              forge_points_for_level_up: 1638,
            },
          },
          0,
        );
      }
      await dispatcher.dispatchSingle({
        requestClass: 'GreatBuildingsService',
        requestMethod: 'getOtherPlayerOverview',
        responseData: buildings,
      });
      for (const b of [buildings[0], buildings[1], buildings[0]]) {
        await dispatcher.dispatchSingle({
          requestClass: 'OtherPlayerService',
          requestMethod: 'getOtherPlayerCityMapEntity',
          responseData: {
            id: b.entity_id,
            player_id: 42,
            cityentity_id: b.city_entity_id,
            level: b.level,
            type: 'greatbuilding',
          },
        });
        await dispatcher.dispatchSingle({
          requestClass: 'GreatBuildingsService',
          requestMethod: 'getConstructionRanking',
          requestData: [b.entity_id, 0, b.level],
          responseData: [{ rank: 1, reward: { strategy_point_amount: 286 } }],
        });
        assert.deepEqual(selected.currentTier, b.currentTier);
        assert.equal(selected.current, 415);
        assert.equal(selected.player, 42);
      }
    },
  );

  await t.test(
    'identifies a locked own Arc from rewarded places, not contributor count',
    async () => {
      const { evaluateGbDonationPlaces } =
        await import('../../src/js/ui/gbDonationPanel.js');
      const { getGreatBuildingTier } =
        await import('../../src/js/calc/GreatBuildingCalculator.js');
      const selected = {};
      const rewards = [4700, 2350, 783, 196, 39, 7, 2];
      const rankings = rewards.map((strategy_point_amount, i) => ({
        rank: i + 1,
        reward: { strategy_point_amount },
      }));
      registerGreatBuilding(
        {
          id: 132,
          level: 131,
          max_level: 131,
          total: 53837,
          current: 0,
          name: 'The Arc',
        },
        0,
      );
      greatBuildingsService.syncRankingPayload(
        { responseData: rankings },
        { entityId: 132, playerId: 0 },
        131,
        selected,
      );
      assert.equal(getGreatBuildingTier(selected), 'gold');
      const result = evaluateGbDonationPlaces({
        GBselected: selected,
        GBrewards: rewards,
        Top: [],
        currentPercent: 120,
        PlayerName: 'owner',
        MyInfo: { name: 'owner', id: 1 },
        City: { ArcBonus: 92, ArcBonusGold: 20, ResearchGoldBonus: 7 },
        isGbLocked: true,
        isPlacePassableFn: () => true,
      });
      assert.match(result.olddonationHTML, /1\.2: 5640FP/);
      assert.match(result.olddonationHTML, /42557FP/);
      assert.match(result.olddonationHTML, /BE<\/span>: 5640FP/);
      const copperRows = rankings.map((row) =>
        row.rank <= 5 ? row : { rank: row.rank, forge_points: 1 },
      );
      greatBuildingsService.syncRankingPayload(
        { responseData: { rankings: copperRows } },
        { entityId: 133, playerId: 0 },
        10,
        selected,
      );
      assert.equal(selected.currentTier.value, 'copper');
    },
  );

  await t.test(
    'uses distinct rewarded ranks for tier badges when the overview is unavailable',
    async () => {
      const { gbTierBadge } = await import('../../src/js/ui/gbTierBadge.js');
      const rows = [286, 143, 48, 12, 2, 1].map((strategy_point_amount, i) => ({
        rank: i + 1,
        reward: { strategy_point_amount },
      }));
      function select(rankings, selected = { id: 37 }) {
        greatBuildingsService.syncRankingPayload(
          { responseData: rankings },
          { entityId: 37, playerId: 0 },
          36,
          selected,
        );
        return selected;
      }
      const five = rows.slice(0, 5);
      const copper = select(five);
      assert.match(gbTierBadge(copper), />Copper</);
      assert.match(
        gbTierBadge(
          select([
            { forge_points: 100 },
            ...five.toReversed(),
            { rank: 6, forge_points: 1 },
          ]),
        ),
        />Copper</,
      );
      assert.match(gbTierBadge(select(rows, copper)), />Gold</);
      assert.match(
        gbTierBadge(
          select(rows, {
            id: 37,
            currentTier: { value: 'copper' },
            currentTierDerived: true,
          }),
        ),
        />Gold</,
      );
      assert.match(
        gbTierBadge(
          select([...five, { rank: 6, reward: { blueprintRewards: [{}] } }]),
        ),
        />Gold</,
      );
      assert.match(
        gbTierBadge(select(five, { id: 37, currentTier: 'gold' })),
        />Gold</,
      );
      assert.match(
        gbTierBadge(select(rows, { id: 37, currentTier: 'copper' })),
        />Copper</,
      );
      for (const incomplete of [
        [],
        five.slice(0, 4),
        [...five.slice(0, 4), rows[0]],
        [...five.slice(0, 4), { rank: 5, forge_points: 10 }],
      ]) {
        assert.match(gbTierBadge(select(incomplete)), /Copper \(assumed\)/);
      }
    },
  );

  await t.test('keeps tiers separate across own and foreign city IDs', () => {
    for (const [id, from, to] of [
      [777, 0, 1001],
      [778, 1001, 0],
    ]) {
      registerGreatBuilding({ id, currentTier: 'gold' }, from);
      const selected = { id, player: from, currentTier: 'gold' };
      greatBuildingsService.syncRankingPayload(
        { responseData: { rankings: [] } },
        extractRankingParams({ requestData: { entity_id: id, player_id: to } }),
        undefined,
        selected,
      );
      assert.equal(selected.currentTier, undefined);
      assert.equal(registerGreatBuilding({ id }, to).currentTier, undefined);
    }
  });

  await t.test('compares owner IDs across partial player updates', () => {
    const selected = { id: 777, player: 1001, currentTier: 'gold' };
    syncGbSelected(selected, { id: 777, player: { player_id: '1001' } });
    assert.equal(selected.currentTier, 'gold');
    syncGbSelected(selected, { id: 777, player_id: 1001 });
    assert.equal(selected.currentTier, 'gold');
    syncGbSelected(selected, { id: 777, player: { player_id: 2002 } });
    assert.equal(selected.currentTier, undefined);
  });

  await t.test(
    'loads the selected tier from the city registry into ranking data',
    () => {
      registerGreatBuilding(
        {
          id: 777,
          player_id: 1001,
          cityentity_id: 'X_FutureEra_Landmark1',
          type: 'greatbuilding',
          currentTier: { value: 'gold' },
          level: 181,
        },
        1001,
      );
      const selected = { id: 0 };
      greatBuildingsService.syncRankingPayload(
        { responseData: { rankings: [] } },
        { entityId: 777, playerId: 1001 },
        undefined,
        selected,
      );
      assert.equal(selected.currentTier.value, 'gold');
    },
  );

  await t.test(
    'allows live gold rankings to correct a metadata-derived copper tier',
    (t) => {
      metadataStore.reset();
      t.after(() => metadataStore.reset());
      metadataStore.registerEntity({
        id: 'X_FutureEra_Landmark1',
        type: 'greatbuilding',
        maxTier: { value: 'gold' },
      });
      registerGreatBuilding(
        {
          id: 778,
          player_id: 1001,
          cityentity_id: 'X_FutureEra_Landmark1',
          type: 'greatbuilding',
          level: 99,
        },
        1001,
      );

      const selected = { id: 0 };
      greatBuildingsService.syncRankingPayload(
        {
          responseData: {
            rankings: [1, 2, 3, 4, 5, 6].map((rank) => ({
              rank,
              reward: { strategy_point_amount: 100 },
            })),
          },
        },
        { entityId: 778, playerId: 1001 },
        undefined,
        selected,
      );

      assert.equal(selected.currentTier.value, 'gold');
    },
  );

  await t.test(
    'does not reuse another owner’s tier for an uncached building',
    () => {
      registerGreatBuilding(
        {
          id: 777,
          player_id: 1001,
          cityentity_id: 'X_FutureEra_Landmark1',
          type: 'greatbuilding',
          currentTier: { value: 'gold' },
        },
        1001,
      );
      const selected = {
        id: 777,
        player: 1001,
        currentTier: { value: 'gold' },
      };
      greatBuildingsService.syncRankingPayload(
        { responseData: { rankings: [] } },
        { entityId: 777, playerId: 2002 },
        undefined,
        selected,
      );
      assert.equal(selected.currentTier, undefined);
      assert.equal(selected.player, 2002);
    },
  );

  await t.test(
    'registerGreatBuilding caches buildings and retrieves by player and entity id',
    () => {
      const entity = {
        id: 777,
        cityentity_id: 'X_SpaceAgeTitan_Landmark1',
        name: 'Saturn VI Gate',
        player_id: 1001,
        player_name: 'StellarCommander',
        level: 118,
        max_level: 119,
        state: {
          invested_forge_points: 2500,
          forge_points_for_level_up: 10469,
        },
      };

      const registered = registerGreatBuilding(entity, 1001);
      assert.ok(registered);
      assert.equal(registered.level, 118);
      assert.equal(registered.max_level, 119);
      assert.equal(registered.total, 10469);
      assert.equal(registered.current, 2500);

      const byComposite = getGreatBuilding(1001, 777);
      assert.equal(byComposite?.name, 'Saturn VI Gate');

      const byEntity = getGreatBuilding(null, 777);
      assert.equal(byEntity?.name, 'Saturn VI Gate');
    },
  );

  await t.test(
    'calculateLevelCost computes geometric progression for level > 10',
    () => {
      // Mock landmark with level 10 = 600 FP
      const mockMeta = {
        strategy_points_for_upgrade: [
          60, 100, 160, 240, 320, 420, 500, 560, 580, 600,
        ],
      };

      // Level 10 cost
      const cost10 = calculateLevelCost(mockMeta, 10);
      assert.equal(cost10, 600);

      // Level 11 cost: ROUND_CEIL(600 * 1.025^(11-9)) = ROUND_CEIL(630.375) = 631.
      // The fractional part is 0.375, so this value also distinguishes ROUND_CEIL
      // from ROUND_HALF_UP and ROUND_FLOOR (both would give 630) — the rounding
      // mode is pinned, not just the number.
      const cost11 = calculateLevelCost(mockMeta, 11);
      assert.equal(cost11, 631);

      // Level 12 cost: ROUND_CEIL(600 * 1.025^3) = ROUND_CEIL(646.134375) = 647
      const cost12 = calculateLevelCost(mockMeta, 12);
      assert.equal(cost12, 647);
    },
  );

  await t.test(
    'extractRankingParams extracts entityId, playerId, and level from various RPC payloads',
    () => {
      // Array payload [entityId, playerId, level]
      const p1 = extractRankingParams({ requestData: [777, 1001, 119] });
      assert.deepEqual(p1, { entityId: 777, playerId: 1001, level: 119 });

      // In context
      const p2 = extractRankingParams({}, null, {
        requestData: [888, 2002, 80],
      });
      assert.deepEqual(p2, { entityId: 888, playerId: 2002, level: 80 });

      // In postData JSON string
      const p3 = extractRankingParams({}, null, {
        request: {
          postData: JSON.stringify([
            {
              requestClass: 'GreatBuildingsService',
              requestMethod: 'getConstructionRanking',
              requestData: [999, 3003, 100],
            },
          ]),
        },
      });
      assert.deepEqual(p3, { entityId: 999, playerId: 3003, level: 100 });
    },
  );

  await t.test(
    'syncGbSelected updates GBselected without falsely locking level 118/119',
    () => {
      const GBselected = {
        id: 0,
        level: 0,
        max_level: 0,
        current: 0,
        total: 0,
        name: '',
      };

      const gbData = {
        id: 777,
        level: 118,
        max_level: 119,
        current: 2500,
        total: 10469,
        name: 'Stellar Warship',
      };

      syncGbSelected(GBselected, gbData);

      assert.equal(GBselected.level, 118);
      assert.equal(GBselected.max_level, 119);
      assert.equal(GBselected.total, 10469);
      assert.equal(GBselected.current, 2500);

      // Lock condition: max_level > 0 && level >= max_level
      const isLocked =
        GBselected.max_level > 0 && GBselected.level >= GBselected.max_level;
      assert.equal(isLocked, false, 'Level 118/119 must NOT be locked');
    },
  );

  await t.test(
    'getSelfContribution extracts the self investors cumulative forge_points only (not reward rows)',
    () => {
      // Statue of Zeus lvl 155 (total 18761), viewed by owner Overlord Negan:
      // rankings carry the self row (no rank) with cumulative invested FP and
      // reward rows for ranks 1-5 whose forge_points are base rewards, NOT invested.
      const rankings = [
        {
          player: { player_id: 7560963, is_self: true, name: 'Overlord Negan' },
          forge_points: 13176,
        },
        { rank: 1, player: { player_id: 7 }, forge_points: 1470 },
        { rank: 2, player: { player_id: 8 }, forge_points: 735 },
        { rank: 3, player: { player_id: 9 }, forge_points: 245 },
        { rank: 4, player: { player_id: 10 }, forge_points: 60 },
        { rank: 5, player: { player_id: 11 }, forge_points: 10 },
      ];

      const selfInvested = getSelfContribution(rankings, 7560963);
      assert.equal(selfInvested, 13176, 'must use self row forge_points');

      // Lock math must match verified reopen numbers:
      const total = 18761;
      const remaining = total - selfInvested;
      assert.equal(remaining, 5585);
      assert.equal(Math.ceil(remaining / 2), 2793);

      // First donation: self row cumulative 6839 -> remaining 11922 -> Lock 5961
      const afterFirstDonation = [
        {
          player: { player_id: 7560963, is_self: true },
          forge_points: 6839,
        },
      ];
      const firstInvested = getSelfContribution(afterFirstDonation, 7560963);
      assert.equal(Math.ceil((total - firstInvested) / 2), 5961);

      // Foreign GB viewed by a donor: self row is the viewers own contribution,
      // NOT the buildings current.
      const foreignRankings = [
        { rank: 1, player: { player_id: 42 }, forge_points: 9000 },
        {
          rank: 5,
          player: { player_id: 7560963, is_self: true },
          forge_points: 500,
        },
      ];
      const viewerSelf = getSelfContribution(foreignRankings, 7560963);
      assert.equal(viewerSelf, 500);
    },
  );

  await t.test(
    'calculateSafeSpots supports both own GB (deposit needed) and other player GB (investor lock)',
    () => {
      const gbData = {
        total: 1000,
        current: 200,
      };

      const rankings = [
        { rank: 1, forge_points: 100, reward: { strategy_point_amount: 200 } },
        { rank: 2, forge_points: 50, reward: { strategy_point_amount: 100 } },
      ];

      // 1.9x calculation with ROUND_CEIL
      const spots = calculateSafeSpots(gbData, rankings, 90, 190);
      assert.equal(spots.length >= 2, true);

      // Spot 1: base reward 200 * 1.9 = 380 FP
      assert.equal(spots[0].rewardFP, 380);
      assert.equal(typeof spots[0].lockFP, 'number');
      assert.equal(typeof spots[0].isSafe, 'boolean');

      // Spot 2: base reward 100 * 1.9 = 190 FP
      assert.equal(spots[1].rewardFP, 190);
      assert.equal(typeof spots[1].lockFP, 'number');
      assert.equal(typeof spots[1].isSafe, 'boolean');
    },
  );

  await t.test(
    'getConstruction reconstructs GBselected from GreatBuildingRegistry cache using request parameters',
    async () => {
      // 1. First, an entity is cached from getOtherPlayerCityMapEntity
      const rawEntity = {
        id: 999,
        player_id: 1001,
        cityentity_id: 'X_FutureEra_Landmark1',
        type: 'greatbuilding',
        level: 80,
        max_level: 85,
        connected: true,
        state: {
          invested_forge_points: 1500,
          forge_points_for_level_up: 5000,
        },
      };
      registerGreatBuilding(rawEntity, 1001);

      // Verify cached
      const cached = getGreatBuilding(1001, 999);
      assert.ok(cached, 'Building should be cached in registry');
      assert.equal(cached.level, 80);
      assert.equal(cached.total, 5000);
      assert.equal(cached.current, 1500);
      assert.equal(cached.name, 'The Arc');

      // 2. Now simulate legacyBridge routing with MessageDispatcher
      const bridgePkg = await import('../../src/js/protocol/legacyBridge.js');
      const { registerLegacyBridge } = bridgePkg.default || bridgePkg;
      const dispatcherPkg =
        await import('../../src/js/protocol/MessageDispatcher.js');
      const { MessageDispatcher } = dispatcherPkg.default || dispatcherPkg;
      const dispatcher = new MessageDispatcher();

      const mockGBselected = {
        id: 0,
        player: 0,
        name: '',
        level: 0,
        max_level: 0,
        total: 0,
        current: 0,
        connected: false,
      };

      let getConstructionCalled = false;
      const mockGetConstruction = (msg, data, context) => {
        getConstructionCalled = true;
        const params = extractRankingParams(msg, data, context);
        const cached = getGreatBuilding(params.playerId, params.entityId);
        if (cached) {
          syncGbSelected(mockGBselected, cached);
        }
      };

      registerLegacyBridge(dispatcher, {
        GBselected: mockGBselected,
        GreatBuildingRegistry: gbRegistryPkg.default || gbRegistryPkg,
        getConstruction: mockGetConstruction,
      });
      greatBuildingsService.register(dispatcher, {
        GBselected: mockGBselected,
        GreatBuildingRegistry: gbRegistryPkg.default || gbRegistryPkg,
        getConstruction: mockGetConstruction,
      });
      otherPlayerService.register(dispatcher, {
        GBselected: mockGBselected,
        GreatBuildingRegistry: gbRegistryPkg.default || gbRegistryPkg,
      });

      // 3. Dispatch OtherPlayerService.getOtherPlayerCityMapEntity
      await dispatcher.dispatchSingle({
        requestClass: 'OtherPlayerService',
        requestMethod: 'getOtherPlayerCityMapEntity',
        responseData: rawEntity,
      });

      assert.equal(mockGBselected.id, 999);
      assert.equal(mockGBselected.player, 1001);
      assert.equal(mockGBselected.name, 'The Arc');
      assert.equal(mockGBselected.level, 80);
      assert.equal(mockGBselected.total, 5000);
      assert.equal(mockGBselected.current, 1500);

      // 4. Dispatch GreatBuildingsService.getConstruction with requestData
      await dispatcher.dispatchSingle({
        requestClass: 'GreatBuildingsService',
        requestMethod: 'getConstruction',
        requestData: [999, 1001],
        responseData: {
          rankings: [
            {
              rank: 1,
              player: { player_id: 2002, name: 'TopDonor' },
              forge_points: 1900,
              reward: { strategy_point_amount: 1000 },
            },
          ],
        },
      });

      assert.equal(getConstructionCalled, true);
      assert.equal(mockGBselected.id, 999);
      assert.equal(mockGBselected.player, 1001);
      assert.equal(mockGBselected.name, 'The Arc');
      assert.equal(mockGBselected.level, 80);
      assert.equal(mockGBselected.total, 5000);
      assert.equal(mockGBselected.current, 1500);
    },
  );

  await t.test(
    'reopening own GB after visiting another player updates GBselected and does not stay stuck on foreign GB',
    async () => {
      const bridgePkg = await import('../../src/js/protocol/legacyBridge.js');
      const { registerLegacyBridge } = bridgePkg.default || bridgePkg;
      const dispatcherPkg =
        await import('../../src/js/protocol/MessageDispatcher.js');
      const { MessageDispatcher } = dispatcherPkg.default || dispatcherPkg;
      const dispatcher = new MessageDispatcher();

      const mockGBselected = {
        id: 0,
        player: 0,
        player_name: '',
        name: '',
        level: 0,
        max_level: 0,
        total: 0,
        current: 0,
        connected: false,
      };

      let currentPlayerName = '';
      const mockSetPlayerName = (name) => {
        currentPlayerName = name;
        mockGBselected.player_name = name;
      };

      const mockMyInfo = {
        id: 7560963,
        name: 'Overlord Negan',
        player_name: 'Overlord Negan',
      };

      const bridgeOptions = {
        GBselected: mockGBselected,
        GreatBuildingRegistry: gbRegistryPkg.default || gbRegistryPkg,
        setPlayerName: mockSetPlayerName,
        getPlayerName: (id) =>
          id === 7560963 ? 'Overlord Negan'
          : id === 777777 ? 'Bomberman'
          : '',
        MyInfo: mockMyInfo,
        startupService: () => {},
      };
      registerLegacyBridge(dispatcher, bridgeOptions);
      greatBuildingsService.register(dispatcher, bridgeOptions);
      cityMapService.register(dispatcher, bridgeOptions);
      otherPlayerService.register(dispatcher, bridgeOptions);

      // 1. Startup arrives with own city entities (Château Frontenac, id: 104, level: 180)
      await dispatcher.dispatchSingle({
        requestClass: 'StartupService',
        requestMethod: 'getData',
        responseData: {
          user_data: {
            player_id: 7560963,
            user_name: 'Overlord Negan',
          },
          city_map: {
            entities: [
              {
                id: 104,
                cityentity_id: 'X_ProgressiveEra_Landmark2',
                type: 'greatbuilding',
                level: 180,
                max_level: 181,
                connected: 1,
                state: {
                  invested_forge_points: 0,
                  forge_points_for_level_up: 25000,
                },
              },
            ],
          },
        },
      });

      // 2. Player visits Bomberman (777777)'s Horizontriss-Siphon (54321)
      await dispatcher.dispatchSingle({
        requestClass: 'OtherPlayerService',
        requestMethod: 'getOtherPlayerCityMapEntity',
        responseData: {
          id: 54321,
          player_id: 777777,
          player_name: 'Bomberman',
          cityentity_id: 'X_FutureEra_Landmark1',
          type: 'greatbuilding',
          level: 31,
          max_level: 34,
          connected: 1,
          state: {
            invested_forge_points: 500,
            forge_points_for_level_up: 5000,
          },
        },
      });

      assert.equal(mockGBselected.id, 54321);
      assert.equal(mockGBselected.player, 777777);
      assert.equal(currentPlayerName, 'Bomberman');

      // 3. Player reopens their own Château Frontenac (id: 104)
      // Game client sends getConstructionRanking with requestData: [ 104 ]
      await dispatcher.dispatchSingle({
        requestClass: 'GreatBuildingsService',
        requestMethod: 'getConstructionRanking',
        requestData: [104],
        responseData: [
          {
            rank: 1,
            player: { player_id: 2002, name: 'Donor1' },
            forge_points: 5750,
          },
        ],
      });

      // VERIFY: mockGBselected must be Château Frontenac, NOT Horizontriss-Siphon!
      assert.equal(mockGBselected.id, 104);
      assert.equal(mockGBselected.name, 'Château Frontenac');
      assert.equal(mockGBselected.level, 180);
      assert.equal(mockGBselected.player, 7560963);
      assert.equal(currentPlayerName, 'Overlord Negan');
    },
  );
});
