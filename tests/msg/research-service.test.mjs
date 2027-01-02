import assert from 'node:assert/strict';
import test from 'node:test';
import calculator from '../../src/js/calc/GreatBuildingCalculator.js';
import investedPkg from '../../src/js/msg/InvestedService.js';
import resolver from '../../src/js/msg/MetadataResolver.js';
import metadataService from '../../src/js/msg/MetadataService.js';
import registryPkg from '../../src/js/msg/registerServices.js';
import researchPkg from '../../src/js/msg/ResearchService.js';
import dispatcherPkg from '../../src/js/protocol/MessageDispatcher.js';
import cityStatePkg from '../../src/js/state/CityDomainState.js';
import gbStatePkg from '../../src/js/state/GreatBuildingDomainState.js';
import metadataPkg from '../../src/js/state/MetadataStore.js';
import startupStatePkg from '../../src/js/state/StartupRenderState.js';
import panel from '../../src/js/ui/gbDonationPanel.js';
import overview from '../../src/js/ui/greatBuildingsPanel.js';
import { calculateLiveCityStats } from '../../src/js/ui/liveCityStatsCalculator.js';

const { ResearchService, researchService } = researchPkg;
const { metadataStore } = metadataPkg;
const { MessageDispatcher } = dispatcherPkg;

function technology(id, amount) {
  return {
    __class__: 'ResearchTechnology',
    id,
    rewards: [{ type: 'boost', subType: 'contribution_boost_gold', amount }],
  };
}

test('research rewards follow unlocked technologies and refresh gold calculations', async () => {
  metadataStore.reset();
  const city = { ArcBonus: 98, ArcBonusGold: 18, ResearchGoldBonus: 0 };
  let changes = 0;
  const service = new ResearchService({
    city,
    onChange: () => changes++,
    resolveMetadata: async () => false,
  });
  const dispatcher = new MessageDispatcher();
  service.register(dispatcher);
  service.onStartup({
    responseData: { user_data: { player_id: 1 } },
  });
  await dispatcher.dispatchSingle({
    requestClass: 'ResearchService',
    requestMethod: 'getProgress',
    responseData: {
      unlockedNodes: ['space_hub_goods_synthesizing1_a'],
      inProgressTechnologies: [{ tech_id: 'the_secure_containment_directive' }],
    },
  });
  assert.equal(city.ResearchGoldBonus, 0);

  metadataService.processMetadataData(
    {
      id: 'research',
      nodes: [
        {
          __class__: 'BranchChoiceCompositeNode',
          branches: [
            {
              __class__: 'ResearchBranch',
              nodes: [technology('space_hub_goods_synthesizing1_a', 3)],
            },
            {
              __class__: 'ResearchBranch',
              nodes: [technology('space_hub_goods_synthesizing1_b', 3)],
            },
          ],
        },
        technology('coordinated_reconnaissance_framework_a', 3),
        technology('the_secure_containment_directive', 4),
      ],
    },
    { metaId: 'research', immediate: true },
  );
  assert.equal(city.ResearchGoldBonus, 3);
  assert.equal(changes, 1);
  metadataService.processMetadataData(
    {
      __class__: 'BranchChoiceCompositeNode',
      branches: [
        {
          __class__: 'ResearchBranch',
          nodes: [technology('unlocked_later', 4)],
        },
      ],
    },
    { immediate: true },
  );
  assert.equal(
    metadataStore.getTechnology('unlocked_later').rewards[0].amount,
    4,
  );
  assert.equal(city.ResearchGoldBonus, 3);
  const gold = { currentTier: { value: 'gold' }, player: 2, total: 32002 };
  assert.equal(calculator.getGreatBuildingArcBonus(gold, city, 1), 21);
  assert.equal(calculator.getGreatBuildingArcBonus(gold, city, 2), 18);
  assert.equal(calculator.getGreatBuildingArcBonus(gold, city), 18);
  assert.equal(
    calculator.getGreatBuildingArcBonus(
      { currentTier: { value: 'copper' }, player: 2 },
      city,
      1,
    ),
    98,
  );
  const result = panel.evaluateGbDonationPlaces({
    GBselected: gold,
    City: city,
    MyInfo: { id: 1 },
    GBrewards: [7272],
    Top: [0, 0],
    currentPercent: 120,
    isPlacePassableFn: () => true,
  });
  assert.match(result.olddonationHTML, /8799FP/);
  assert.match(result.olddonationHTML, /1\.2: 8726FP/);
  const rewards = [];
  overview.renderGbDonorsCard({
    GBselected: gold,
    City: city,
    MyInfo: { id: 1 },
    rankings: [{ rank: 1, reward: { strategy_point_amount: 7272 } }],
    Reward: rewards,
  });
  assert.equal(rewards[0], 8799);

  await dispatcher.dispatchSingle({
    requestClass: 'ResearchService',
    requestMethod: 'getProgress',
    responseData: {
      unlockedNodes: [
        'space_hub_goods_synthesizing1_a',
        'coordinated_reconnaissance_framework_a',
        'the_secure_containment_directive',
      ],
    },
  });
  assert.equal(city.ResearchGoldBonus, 10);
  service.onStartup({
    responseData: { user_data: { player_id: 3 } },
  });
  assert.equal(city.ResearchGoldBonus, 0);
});

test('research changes refresh city, donation and invested panels', () => {
  const { City } = cityStatePkg;
  const { greatBuildingsState, investedState } = gbStatePkg;
  const { startupRenderState } = startupStatePkg;
  const originalCity = {
    arc: City.ArcBonusGold,
    research: City.ResearchGoldBonus,
  };
  const originalDonation = greatBuildingsState.getDonation();
  const originalContributions = investedState.getContributions();
  const originalContext = startupRenderState.getCityStatsContext();
  let renders = 0;
  const cityGoldBonuses = [];
  startupRenderState.setCityStatsContext({});
  const unsubscribe = startupRenderState.subscribe((_state, channel) => {
    if (channel === 'city-stats') {
      cityGoldBonuses.push(
        calculateLiveCityStats({
          city: City,
        }).special.arcGoldPercent.toNumber(),
      );
    }
  });
  try {
    City.ArcBonusGold = 18;
    City.ResearchGoldBonus = 0;
    greatBuildingsState.setDonation({ onRerender: () => renders++ });
    investedPkg.getContributions([
      { currentTier: { value: 'gold' }, reward: { strategy_points: 7272 } },
    ]);
    const service = new ResearchService({
      metadata: {
        getTechnology: (id) => (id === 'gold' ? technology(id, 3) : null),
      },
      resolveMetadata: async () => false,
    });
    service.getProgress({ unlockedNodes: ['gold'] });
    assert.equal(renders, 1);
    assert.deepEqual(cityGoldBonuses, [21]);
    assert.equal(investedState.getContributions().arcBonusGoldPercent, 21);
  } finally {
    City.ArcBonusGold = originalCity.arc;
    City.ResearchGoldBonus = originalCity.research;
    unsubscribe();
    startupRenderState.setCityStatsContext(originalContext);
    greatBuildingsState.setDonation(originalDonation);
    investedState.setContributions(originalContributions);
  }
});

test(
  'registered services load research metadata and apply unlocked rewards',
  { timeout: 5000 },
  async (t) => {
    const { City } = cityStatePkg;
    const previous = City.ResearchGoldBonus;
    const previousPlayerId = researchService.playerId;
    metadataStore.reset();
    City.ResearchGoldBonus = 0;
    t.after(() => {
      City.ResearchGoldBonus = previous;
      researchService.playerId = previousPlayerId;
    });
    let fetches = 0;
    t.mock.method(globalThis, 'fetch', async () => {
      fetches++;
      return {
        ok: true,
        json: async () => ({
          nodes: [
            {
              __class__: 'BranchChoiceCompositeNode',
              branches: [
                {
                  __class__: 'ResearchBranch',
                  nodes: [technology('space_hub_goods_synthesizing1_a', 3)],
                },
              ],
            },
          ],
        }),
      };
    });
    const dispatcher = new MessageDispatcher();
    let startupRegistrations = 0;
    const register = dispatcher.register.bind(dispatcher);
    dispatcher.register = (requestClass, requestMethod, handler) => {
      if (requestClass === 'StartupService' && requestMethod === 'getData') {
        startupRegistrations++;
      }
      return register(requestClass, requestMethod, handler);
    };
    registryPkg.registerAllServices(dispatcher, {
      startupService: () => undefined,
    });
    assert.equal(startupRegistrations, 1);
    await dispatcher.dispatchSingle({
      requestClass: 'StartupService',
      requestMethod: 'getData',
      responseData: { user_data: { player_id: 'research-test-player' } },
    });
    assert.equal(researchService.playerId, 'research-test-player');
    const updated = new Promise((resolve) => {
      const unsubscribe = metadataService.onMetadataUpdated(() => {
        if (City.ResearchGoldBonus === 3) {
          unsubscribe();
          resolve();
        }
      });
      t.after(unsubscribe);
    });
    await dispatcher.dispatchSingle({
      requestClass: 'ResearchService',
      requestMethod: 'getProgress',
      responseData: { unlockedNodes: ['space_hub_goods_synthesizing1_a'] },
    });
    await dispatcher.dispatchSingle({
      requestClass: 'StaticDataService',
      requestMethod: 'getMetadata',
      responseData: {
        identifier: 'research',
        url: 'https://example.invalid/research-e2e',
      },
    });
    await updated;
    assert.equal(fetches, 1);
    assert.equal(City.ResearchGoldBonus, 3);
  },
);

test('research metadata download retries failures and identifies its payload', async (t) => {
  let attempts = 0;
  const received = [];
  t.mock.method(globalThis, 'fetch', async () => {
    attempts++;
    return attempts === 1 ?
        { ok: false, status: 503 }
      : { ok: true, json: async () => ({ nodes: [] }) };
  });
  const load = () =>
    resolver.resolveResearchMetadata(
      'https://example.invalid/research-test',
      (...args) => received.push(args),
    );
  assert.equal(await load(), false);
  assert.equal(await load(), true);
  assert.deepEqual(received, [[{ nodes: [] }, { metaId: 'research' }]]);
});

test('ResearchService does not warn before or during normal lazy metadata resolution', async (t) => {
  const warnings = [];
  t.mock.method(console, 'warn', (...args) => warnings.push(args.join(' ')));

  let loaded = false;
  const city = { ArcBonus: 90, ArcBonusGold: 18, ResearchGoldBonus: 0 };
  const service = new ResearchService({
    city,
    metadata: {
      getTechnology: (id) =>
        loaded && id === 'future_era_tech' ?
          { __class__: 'ResearchTechnology', id, rewards: [] }
        : null,
    },
    onChange: () => {},
    resolveMetadata: async () => {
      loaded = true;
      service.onMetadata();
      return true;
    },
  });

  service.getProgress({ unlockedNodes: ['future_era_tech'] });
  await Promise.resolve();
  await Promise.resolve();

  assert.equal(city.ResearchGoldBonus, 0);
  assert.equal(warnings.length, 0);
});
