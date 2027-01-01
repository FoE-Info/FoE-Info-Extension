import assert from 'node:assert/strict';
import test from 'node:test';
import { DomUtils, parseDocument } from 'htmlparser2';
import { processCityMapEntities } from '../../src/js/calc/CityMapEntityProcessor.js';
import metadata from '../../src/js/msg/MetadataService.js';
import services from '../../src/js/msg/registerServices.js';
import research from '../../src/js/msg/ResearchService.js';
import { MessageDispatcher } from '../../src/js/protocol/MessageDispatcher.js';
import { City } from '../../src/js/state/CityDomainState.js';
import { investedState } from '../../src/js/state/GreatBuildingDomainState.js';
import donors from '../../src/js/ui/greatBuildingsPanel.js';
import investments from '../../src/js/ui/investedPanel.js';
import baseline from '../fixtures/rpc/ResearchService.getProgress.json' with { type: 'json' };

// Only the baseline progress is captured. All SAD rewards, IDs and investments
// below are synthetic and do not assert real game balance values.
const arc = {
  cityentity_id: 'X_FutureEra_Landmark1',
  bonuses: [
    { type: 'contribution_boost', value: 98 },
    { type: 'contribution_boost_gold', value: 18 },
  ],
};
const nodes = [
  ['sim-a', 3],
  ['sim-b', 4],
  ['sim-locked', 8],
].map(([id, amount]) => ({
  __class__: 'ResearchTechnology',
  id,
  rewards: [{ type: 'boost', subType: 'contribution_boost_gold', amount }],
}));
const contributions = ['gold', 'copper'].map((value, index) => ({
  player: { player_id: 2 },
  entity_id: 10 + index,
  currentTier: { value },
  forge_points: 100,
  reward: { strategy_points: 101 },
}));

function firstReward(player, value) {
  const Reward = [];
  donors.renderGbDonorsCard({
    GBselected: { player, currentTier: { value } },
    City,
    MyInfo: { id: 1 },
    rankings: [{ rank: 1, reward: { strategy_point_amount: 101 } }],
    Reward,
  });
  return Reward[0];
}

test('offline Prestige replay updates mixed investments and isolates foreign Gold bonuses', async (t) => {
  const previous = globalThis.document;
  const target = { innerHTML: '', style: {} };
  globalThis.document = {
    getElementById: (id) => (id === 'invested' ? target : null),
  };
  t.after(() => {
    globalThis.document = previous;
  });
  t.mock.method(research.researchService, 'resolveMetadata', async () => false);
  const dispatcher = new MessageDispatcher();
  services.registerAllServices(dispatcher, { startupService: () => undefined });
  t.after(investments.bindInvestedPanel(investedState));
  const rpc = (requestClass, requestMethod, responseData) =>
    dispatcher.dispatchSingle({ requestClass, requestMethod, responseData });
  const startup = (player_id) =>
    rpc('StartupService', 'getData', { user_data: { player_id } });
  await startup(1);
  processCityMapEntities([arc], { City });
  await rpc('GreatBuildingsService', 'getContributions', { contributions });
  function checkSummary(gold, total, profit) {
    const text = DomUtils.textContent(parseDocument(target.innerHTML));
    assert.ok(text.includes('FP Invested: 200 FP'), text);
    assert.ok(text.includes('Rewards: ' + total + ' FP'), text);
    assert.ok(text.includes('Copper +98%, Gold +' + gold + '%'), text);
    assert.ok(text.includes('+' + profit + ' FP'), text);
  }
  // Copper returns 200 FP. Gold returns 119 before research and 126 after.
  checkSummary(18, 319, 119);
  const progress = {
    ...baseline,
    unlockedNodes: [...baseline.unlockedNodes, 'sim-a', 'sim-a', 'sim-b'],
    inProgressTechnologies: [{ tech_id: 'sim-locked' }],
  };
  await rpc('ResearchService', 'getProgress', progress);
  checkSummary(18, 319, 119);
  metadata.processMetadataData(
    {
      nodes: [
        ...nodes,
        { __class__: 'ResearchTechnology', id: 'root', rewards: [] },
      ],
    },
    { metaId: 'research', immediate: true },
  );
  assert.equal(City.ResearchGoldBonus, 7);
  checkSummary(25, 326, 126);
  assert.equal(firstReward(1, 'gold'), 119);
  assert.equal(firstReward({ player_id: '1' }, 'gold'), 119);
  assert.equal(firstReward(2, 'gold'), 126);
  assert.equal(firstReward(2, 'copper'), 200);
  await rpc('ResearchService', 'getProgress', progress);
  checkSummary(25, 326, 126);
  await rpc('ResearchService', 'getProgress', baseline);
  checkSummary(18, 319, 119);
  await rpc('ResearchService', 'getProgress', progress);
  checkSummary(25, 326, 126);
  await startup(3);
  assert.equal(City.ResearchGoldBonus, 0);
  assert.equal(firstReward(2, 'gold'), 119);
});
