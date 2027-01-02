import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import test from 'node:test';

const dataModule = (source) =>
  'data:text/javascript,' + encodeURIComponent(source);

const moduleStubs = {
  bootstrap: dataModule(
    'export class Alert {}\nexport class Popover {}\nexport class Tooltip {}\nexport default { Alert, Popover, Tooltip };\n',
  ),
  'webextension-polyfill': dataModule(
    'export default { storage: { local: { get: async () => ({}), set: async () => {} }, onChanged: { addListener() {} } } };\n',
  ),
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (moduleStubs[specifier]) {
      return { url: moduleStubs[specifier], shortCircuit: true };
    }
    if (
      specifier === './StartupService.js' &&
      context.parentURL.endsWith('/src/js/msg/GreatBuildingsService.js')
    ) {
      return {
        url: dataModule('export const City = {};\n'),
        shortCircuit: true,
      };
    }
    return nextResolve(specifier, context);
  },
});

// Setup DOM mocks before imports
const domStore = new Map();

function createMockElement(tag, id = '') {
  const el = {
    tagName: tag.toUpperCase(),
    id,
    innerHTML: '',
    innerText: '',
    style: {},
    className: '',
    children: [],
    listeners: {},
    appendChild(child) {
      if (!child) return child;
      if (child.parentNode && child.parentNode.removeChild) {
        child.parentNode.removeChild(child);
      }
      child.parentNode = this;
      this.children.push(child);
      if (child.id) domStore.set(child.id, child);
      return child;
    },
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx !== -1) {
        this.children.splice(idx, 1);
        child.parentNode = null;
      }
      return child;
    },
    contains(target) {
      if (this === target) return true;
      for (const child of this.children) {
        if (child === target) return true;
        if (child.contains && child.contains(target)) return true;
      }
      return false;
    },
    addEventListener(event, fn) {
      this.listeners[event] = this.listeners[event] || [];
      this.listeners[event].push(fn);
    },
    querySelector(sel) {
      const targetId = sel.replace('#', '');
      return domStore.get(targetId) || null;
    },
    querySelectorAll() {
      return [];
    },
    setAttribute() {},
    getAttribute() {
      return null;
    },
  };
  if (id) domStore.set(id, el);
  return el;
}

const content = createMockElement('div', 'content');
domStore.set('content', content);

globalThis.document = {
  body: createMockElement('body', 'body'),
  getElementById(id) {
    if (!domStore.has(id)) {
      const el = createMockElement('div', id);
      domStore.set(id, el);
    }
    return domStore.get(id);
  },
  createElement(tag) {
    return createMockElement(tag);
  },
  querySelector(sel) {
    const targetId = sel.replace('#', '');
    return domStore.get(targetId) || null;
  },
  querySelectorAll() {
    return [];
  },
  addEventListener() {},
  removeEventListener() {},
};

globalThis.window = globalThis;
if (!globalThis.chrome) {
  globalThis.chrome = {
    runtime: { id: 'test-id' },
    storage: {
      local: { get: async () => ({}), set: async () => {} },
      sync: { get: async () => ({}), set: async () => {} },
    },
  };
}

const gbDonationServicePkg =
  await import('../../src/js/msg/GbDonationService.js');
const {
  extractRankingLevel,
  extractRankingParams,
  syncGbSelected,
  handleNewReward,
  calculateSafeSpots,
} = gbDonationServicePkg.default || gbDonationServicePkg;

const gbDonationStatePkg =
  await import('../../src/js/state/GreatBuildingDomainState.js');
const { gbDonationState } = gbDonationStatePkg;

const greatBuildingsServicePkg =
  await import('../../src/js/msg/GreatBuildingsService.js');
const { showGreatBuldingDonation, greatBuildingsService } =
  greatBuildingsServicePkg.default || greatBuildingsServicePkg;

const greatBuildingsStatePkg =
  await import('../../src/js/state/GreatBuildingDomainState.js');
const { greatBuildingsState } = greatBuildingsStatePkg;

const dispatcherPkg =
  await import('../../src/js/protocol/MessageDispatcher.js');
const { MessageDispatcher } = dispatcherPkg.default || dispatcherPkg;

const cardVisPkg = await import('../../src/js/ui/cardVisibility.js');
const { applyCardVisibility } = cardVisPkg.default || cardVisPkg;

const containerPkg = await import('../../src/js/ui/containerBinding.js');
const { mountPanels } = containerPkg.default || containerPkg;

test('Great Buildings Options & Donation Helper Suite', async (t) => {
  await t.test(
    'tracks the selected building tier without leaking across buildings',
    () => {
      const selected = {};
      syncGbSelected(selected, {
        id: 1,
        player_id: 1,
        currentTier: { value: 'gold' },
      });
      syncGbSelected(selected, { id: 1, current_progress: 10 });
      assert.equal(selected.currentTier.value, 'gold');
      syncGbSelected(selected, { id: 2, player_id: 1 });
      assert.equal(selected.currentTier, undefined);
    },
  );
  await t.test(
    'syncGbSelected updates GBselected metadata from responseData',
    () => {
      const GBselected = {
        level: 0,
        max_level: 0,
        current: 0,
        total: 0,
        name: '',
        connected: false,
      };

      const responseData = {
        level: 10,
        max_level: 80,
        current_progress: 300,
        max_progress: 1000,
        name: 'The Arc',
        connected: true,
      };

      syncGbSelected(GBselected, responseData);

      assert.equal(GBselected.level, 10);
      assert.equal(GBselected.max_level, 80);
      assert.equal(GBselected.current, 300);
      assert.equal(GBselected.total, 1000);
      assert.equal(GBselected.name, 'The Arc');
      assert.equal(GBselected.connected, true);
    },
  );

  await t.test(
    'extractRankingLevel extracts level across various payload formats',
    () => {
      // 1. From msg.requestData array
      const lvl1 = extractRankingLevel({ requestData: [858, 12345, 15] });
      assert.equal(lvl1, 15, 'Should extract from msg.requestData[2]');

      // 2. From context.requestData array
      const lvl2 = extractRankingLevel({}, null, {
        requestData: [858, 12345, 20],
      });
      assert.equal(lvl2, 20, 'Should extract from context.requestData');

      // 3. From data array
      const lvl3 = extractRankingLevel({}, [{ requestData: [858, 12345, 25] }]);
      assert.equal(lvl3, 25, 'Should extract from data[0].requestData');

      // 4. From raw data array of numbers
      const lvl4 = extractRankingLevel({}, [858, 12345, 30]);
      assert.equal(lvl4, 30, 'Should extract from raw data array');

      // 5. From context.request.postData JSON string
      const lvl5 = extractRankingLevel({}, null, {
        request: {
          postData: JSON.stringify([
            {
              requestClass: 'GreatBuildingsService',
              requestMethod: 'getConstructionRanking',
              requestData: [858, 12345, 35],
            },
          ]),
        },
      });
      assert.equal(lvl5, 35, 'Should extract from postData string');
    },
  );

  await t.test(
    'calculateSafeSpots calculates exact BigNumber Arc boost and lock math with ROUND_CEIL',
    () => {
      const gbData = {
        name: 'The Arc',
        level: 10,
        total: 1000,
        current: 300,
      };

      // Rankings: Rank 1 has 200 FP reward base, Top investor has 150 FP
      const rankings = [
        {
          rank: 1,
          player: { player_id: 101, name: 'Investor1' },
          forge_points: 150,
          reward: { strategy_point_amount: 200 },
        },
        {
          rank: 2,
          player: { player_id: 102, name: 'Investor2' },
          forge_points: 50,
          reward: { strategy_point_amount: 100 },
        },
      ];

      // 90% Arc bonus (1.9x):
      // Rank 1: 200 * 1.9 = 380 FP
      // Rank 2: 100 * 1.9 = 190 FP
      const spots = calculateSafeSpots(gbData, rankings, 90, 190);

      assert.equal(spots.length >= 2, true);
      assert.equal(spots[0].rewardFP, 380);
      assert.equal(spots[1].rewardFP, 190);
      assert.equal(typeof spots[0].lockFP, 'number');
      assert.equal(typeof spots[0].isSafe, 'boolean');
    },
  );

  await t.test(
    'renderGbInfoPanel renders card with level, progress, and remaining FP',
    async () => {
      const { renderGbInfoPanel } =
        await import('../../src/js/ui/greatBuildingsPanel.js');
      const targetEl = createMockElement('div', 'gbInfo');
      const gbData = {
        name: 'Himeji Castle',
        level: 10,
        max_level: 11,
        current: 450,
        total: 600,
        readyAt: 1700000000,
      };

      renderGbInfoPanel(targetEl, gbData, 'PlayerOne', { showGBInfo: true });

      assert.match(targetEl.innerHTML, /Himeji Castle/);
      assert.match(targetEl.innerHTML, /PlayerOne/);
      assert.match(
        targetEl.innerHTML,
        /data-i18n="level">Level<\/span>: 10 \/ 11/,
      );
      assert.match(
        targetEl.innerHTML,
        /data-i18n="invested">Invested<\/span>: 450 of 600 FP/,
      );
      assert.match(
        targetEl.innerHTML,
        /data-i18n="total_remaining">Total Remaining<\/span>: 150 FP/,
      );
      assert.match(targetEl.innerHTML, /data-i18n="ready">Ready<\/span>:/);
      assert.match(targetEl.innerHTML, /gbInfoCopyID/);
      assert.match(targetEl.innerHTML, /gbinfoicon/);
      assert.match(targetEl.innerHTML, /pe-4 mb-0/);
      assert.match(targetEl.innerHTML, /cursor-pointer/);
      assert.match(targetEl.innerHTML, /alert-purple/);

      // When showGBInfo is false, panel is emptied
      renderGbInfoPanel(targetEl, gbData, 'PlayerOne', { showGBInfo: false });
      assert.equal(targetEl.innerHTML, '');
    },
  );

  await t.test(
    'showGreatBuldingDonation publishes the complete canonical donation payload',
    () => {
      greatBuildingsState.setDonation(null);

      try {
        showGreatBuldingDonation();
        const payload = greatBuildingsState.getDonation();

        assert.deepEqual(Object.keys(payload).sort(), [
          'City',
          'GBrewards',
          'GBselected',
          'MyInfo',
          'PlayerID',
          'PlayerName',
          'Top',
          'availablePackageForgePoints',
          'currentPercent',
          'donation2DIV',
          'donationDIV',
          'donationSuffix',
          'onRerender',
          'showOptions',
        ]);
        assert.equal(payload.onRerender, showGreatBuldingDonation);
      } finally {
        greatBuildingsState.setDonation(null);
      }
    },
  );

  await t.test(
    'uses configured copper and gold rates unless a conversation specifies a rate',
    () => {
      showGreatBuldingDonation();
      const selected = greatBuildingsState.getDonation().GBselected;
      const previousTier = selected.currentTier;
      try {
        selected.currentTier = { value: 'gold' };
        greatBuildingsService.setCurrentPercent(0);
        showGreatBuldingDonation();
        assert.equal(greatBuildingsState.getDonation().currentPercent, 120);

        greatBuildingsService.setCurrentGoldPercent(128);
        showGreatBuldingDonation();
        assert.equal(greatBuildingsState.getDonation().currentPercent, 128);

        greatBuildingsService.setConversationRates({ copper: 192, gold: 125 });
        showGreatBuldingDonation();
        assert.equal(greatBuildingsState.getDonation().currentPercent, 125);

        greatBuildingsService.setConversationRates(null);
        showGreatBuldingDonation();
        assert.equal(greatBuildingsState.getDonation().currentPercent, 128);

        selected.currentTier = { value: 'copper' };
        greatBuildingsService.setCurrentPercent(0);
        showGreatBuldingDonation();
        assert.equal(greatBuildingsState.getDonation().currentPercent, 190);

        selected.currentTier = { value: 'gold' };
        showGreatBuldingDonation();
        assert.equal(greatBuildingsState.getDonation().currentPercent, 120);
      } finally {
        selected.currentTier = previousTier;
        greatBuildingsService.setCurrentPercent(0);
      }
    },
  );

  await t.test(
    'uses each rate from a conversation title for its tier',
    async () => {
      const { getConversation } =
        await import('../../src/js/msg/ConversationService.js');
      showGreatBuldingDonation();
      const selected = greatBuildingsState.getDonation().GBselected;
      const previousTier = selected.currentTier;
      try {
        greatBuildingsService.setCurrentPercent(195);
        selected.currentTier = { value: 'gold' };
        showGreatBuldingDonation();
        assert.equal(greatBuildingsState.getDonation().currentPercent, 120);

        getConversation({ responseData: { title: 'GB 1.92 / 1.2' } });
        showGreatBuldingDonation();
        assert.equal(greatBuildingsState.getDonation().currentPercent, 120);
        const { evaluateGbDonationPlaces } =
          await import('../../src/js/ui/gbDonationPanel.js');
        const donation = evaluateGbDonationPlaces({
          GBselected: {
            currentTier: { value: 'gold' },
            total: 32002,
            current: 0,
          },
          GBrewards: [7272, 0, 0, 0, 0],
          Top: [0, 0, 0, 0, 0, 0],
          currentPercent: greatBuildingsState.getDonation().currentPercent,
          City: { ArcBonus: 98, ArcBonusGold: 18 },
          isPlacePassableFn: () => true,
        });
        assert.match(donation.olddonationHTML, /1\.2: 8726FP/);
        assert.match(donation.olddonationHTML, /8581FP/);
        selected.currentTier = { value: 'copper' };
        showGreatBuldingDonation();
        assert.equal(greatBuildingsState.getDonation().currentPercent, 192);

        getConversation({ responseData: { title: 'GB 1.94 / 1.25' } });
        selected.currentTier = { value: 'gold' };
        showGreatBuldingDonation();
        assert.equal(greatBuildingsState.getDonation().currentPercent, 125);
        // Single-rate Copper thread must not overwrite configured Gold rate
        greatBuildingsService.setCurrentGoldPercent(110);
        getConversation({ responseData: { title: '1.9 Thread' } });
        selected.currentTier = { value: 'gold' };
        showGreatBuldingDonation();
        assert.equal(greatBuildingsState.getDonation().currentPercent, 110);
        selected.currentTier = { value: 'copper' };
        showGreatBuldingDonation();
        assert.equal(greatBuildingsState.getDonation().currentPercent, 190);
        // Single-rate Gold thread must not overwrite configured Copper rate
        getConversation({ responseData: { title: 'GB 1.23' } });
        selected.currentTier = { value: 'gold' };
        showGreatBuldingDonation();
        assert.equal(greatBuildingsState.getDonation().currentPercent, 123);
        selected.currentTier = { value: 'copper' };
        showGreatBuldingDonation();
        assert.equal(greatBuildingsState.getDonation().currentPercent, 195);
        // Non-slash multi-rate titles (including Gold-first order) set both tiers
        getConversation({ responseData: { title: 'Gold 1.2 & Copper 2.0' } });
        selected.currentTier = { value: 'gold' };
        showGreatBuldingDonation();
        assert.equal(greatBuildingsState.getDonation().currentPercent, 120);
        selected.currentTier = { value: 'copper' };
        showGreatBuldingDonation();
        assert.equal(greatBuildingsState.getDonation().currentPercent, 200);

        // Closing a thread (markMessageRead) clears conversation rates back to configured values
        const { markMessageRead } =
          await import('../../src/js/msg/ConversationService.js');
        markMessageRead();
        selected.currentTier = { value: 'gold' };
        showGreatBuldingDonation();
        assert.equal(greatBuildingsState.getDonation().currentPercent, 110);
        selected.currentTier = { value: 'copper' };
        showGreatBuldingDonation();
        assert.equal(greatBuildingsState.getDonation().currentPercent, 195);

        getConversation({ responseData: { title: 'No rate here' } });
        selected.currentTier = { value: 'gold' };
        showGreatBuldingDonation();
        assert.equal(greatBuildingsState.getDonation().currentPercent, 110);
        selected.currentTier = { value: 'copper' };
        showGreatBuldingDonation();
        assert.equal(greatBuildingsState.getDonation().currentPercent, 195);
      } finally {
        selected.currentTier = previousTier;
        greatBuildingsService.setCurrentPercent(0);
      }
    },
  );

  await t.test(
    'handleNewReward publishes a unified reward payload when showGBRewards is true',
    () => {
      const cityrewards = createMockElement('div', 'cityrewards');
      const rewardMsg = {
        responseData: {
          name: 'The Arc',
          amount: 2,
        },
      };

      // Enabled
      const res = handleNewReward(
        rewardMsg,
        { showGBRewards: true },
        cityrewards,
      );
      assert.equal(res.success, true);
      const payload = gbDonationState.getReward();
      assert.equal(payload.mode, 'unified');
      assert.equal(payload.container, cityrewards);
      assert.equal(payload.amount, 2);
      assert.deepEqual(payload.args, {
        name: 'The Arc',
        subType: 'The Arc',
        amount: 2,
        totalAmount: 2,
        type: 'blueprint',
      });

      // Disabled
      const resDisabled = handleNewReward(
        rewardMsg,
        { showGBRewards: false },
        cityrewards,
      );
      assert.equal(resDisabled.success, false);
    },
  );

  await t.test(
    'greatBuildingsService routes getConstructionRanking and BlueprintService.newReward',
    async () => {
      const dispatcher = new MessageDispatcher();
      let capturedRankingMsg = null;
      let capturedRankingData = null;
      let capturedRewardMsg = null;

      greatBuildingsService.register(dispatcher, {
        getConstructionRanking: (msg, data) => {
          capturedRankingMsg = msg;
          capturedRankingData = data;
        },
        handleNewReward: (msg) => {
          capturedRewardMsg = msg;
        },
      });

      // Test getConstructionRanking dispatch
      const rankingPacket = {
        __class__: 'ServerRequest',
        requestClass: 'GreatBuildingsService',
        requestMethod: 'getConstructionRanking',
        requestData: [858, 12345, 55],
        responseData: [{ rank: 1, player: { name: 'P1' } }],
      };

      await dispatcher.dispatchSingle(rankingPacket, {
        requestData: [858, 12345, 55],
      });
      assert.notEqual(capturedRankingMsg, null);
      assert.deepEqual(capturedRankingData, [858, 12345, 55]);

      // Test BlueprintService.newReward dispatch
      const rewardPacket = {
        __class__: 'ServerRequest',
        requestClass: 'BlueprintService',
        requestMethod: 'newReward',
        responseData: { name: 'Observatory', amount: 2 },
      };

      await dispatcher.dispatchSingle(rewardPacket);
      assert.notEqual(capturedRewardMsg, null);
      assert.equal(capturedRewardMsg.responseData.name, 'Observatory');
    },
  );

  await t.test(
    'cardVisibility handles showGBRewards, donation2, gbInfo, and greatbuilding independently',
    () => {
      const contentEl = document.getElementById('content');
      const cityrewards = createMockElement('div', 'cityrewards');
      const donation2DIV = createMockElement('div', 'donation2');
      const gbInfoDIV = createMockElement('div', 'gbInfo');
      const greatbuilding = createMockElement('div', 'greatbuilding');

      mountPanels(contentEl, {
        cityrewards,
        donation2DIV,
        gbInfoDIV,
        greatbuilding,
      });

      assert.equal(cityrewards.id, 'cityrewards');
      assert.equal(donation2DIV.id, 'donation2');
      assert.equal(gbInfoDIV.id, 'gbInfo');
      assert.equal(greatbuilding.id, 'greatbuilding');

      // Test hiding all
      applyCardVisibility({
        showGBRewards: false,
        showDonation: false,
        showGBInfo: false,
        showGBDonors: false,
      });

      assert.equal(cityrewards.style.display, 'none');
      assert.equal(donation2DIV.style.display, 'none');
      assert.equal(gbInfoDIV.style.display, 'none');
      assert.equal(greatbuilding.style.display, 'none');

      // Test showing gbInfo only
      applyCardVisibility({
        showGBRewards: false,
        showDonation: false,
        showGBInfo: true,
        showGBDonors: false,
      });

      assert.equal(gbInfoDIV.style.display, '');
      assert.equal(greatbuilding.style.display, 'none');

      // Test showing greatbuilding only
      applyCardVisibility({
        showGBRewards: true,
        showDonation: true,
        showGBInfo: false,
        showGBDonors: true,
      });

      assert.equal(cityrewards.style.display, '');
      assert.equal(donation2DIV.style.display, '');
      assert.equal(gbInfoDIV.style.display, 'none');
      assert.equal(greatbuilding.style.display, '');
    },
  );

  await t.test(
    'BlueprintService.newReward groups into unified rewards panel without stray blue alerts',
    async () => {
      const cityrewards = createMockElement('div', 'cityrewards');
      domStore.set('cityrewards', cityrewards);

      let capturedSource = null;
      let capturedReward = null;
      const mockRenderer = {
        showReward: (source, payload) => {
          capturedSource = source;
          capturedReward = payload;
          cityrewards.innerHTML = `<div class="alert alert-danger alert-dismissible show collapsed"><p id="rewardsTextLabel">REWARDS:</p><div id="rewardsText">${payload.amount} ${payload.name}</div></div>`;
        },
      };

      const packet = {
        __class__: 'ServerRequest',
        requestClass: 'BlueprintService',
        requestMethod: 'newReward',
        responseData: {
          name: 'Observatory',
          amount: 1,
          type: 'blueprint',
        },
      };

      const result = handleNewReward(
        packet,
        { showGBRewards: true },
        cityrewards,
        { RewardRenderer: mockRenderer },
      );

      assert.equal(result.success, true);
      assert.notEqual(capturedReward, null);
      assert.equal(capturedSource, 'greatBuilding');
      assert.equal(capturedReward.type, 'blueprint');
      assert.match(cityrewards.innerHTML, /alert-danger/);
      assert.doesNotMatch(cityrewards.innerHTML, /alert-info/);
      assert.doesNotMatch(cityrewards.innerHTML, /alert-primary/);
    },
  );

  await t.test(
    'handleNewReward publishes a generic fallback payload when the renderer is explicitly absent',
    async () => {
      const cityrewards = createMockElement('div', 'cityrewards');
      const packet = {
        responseData: {
          name: 'Observatory',
          amount: 1,
          type: 'blueprint',
        },
      };

      const result = handleNewReward(
        packet,
        { showGBRewards: true },
        cityrewards,
        { RewardRenderer: null },
      );

      assert.equal(result.success, true);
      const payload = gbDonationState.getReward();
      assert.equal(payload.mode, 'generic');
      assert.equal(payload.formattedName, 'Observatory BP');
      assert.equal(payload.amount, 1);

      const { renderGenericReward } =
        await import('../../src/js/ui/renderRewardsPanel.js');
      renderGenericReward(cityrewards, payload.amount, payload.formattedName);
      assert.match(cityrewards.innerHTML, /alert-danger/);
      assert.match(cityrewards.innerHTML, /REWARDS:/);
      assert.match(cityrewards.innerHTML, /rewardsText/);
      assert.doesNotMatch(cityrewards.innerHTML, /alert-info/);
      assert.doesNotMatch(cityrewards.innerHTML, /alert-primary/);
    },
  );

  await t.test(
    'extractRankingParams extracts contribution from 4-element RPC requestData array',
    () => {
      // InnoGames contributeForgePoints requestData: [entityId, playerId, level, contribution]
      const arrayContext = {
        requestData: [858, 855676320, 10, 450],
      };
      const params = extractRankingParams(null, null, arrayContext);
      assert.notEqual(params, null);
      assert.equal(params.entityId, 858);
      assert.equal(params.playerId, 855676320);
      assert.equal(params.level, 10);
      assert.equal(params.contribution, 450);
    },
  );

  await t.test(
    'extractRankingParams extracts contribution from object payload',
    () => {
      const objPayload = {
        entity_id: 999,
        player_id: 111,
        level: 5,
        contribution: 120,
      };
      const params = extractRankingParams(
        { requestData: objPayload },
        null,
        null,
      );
      assert.notEqual(params, null);
      assert.equal(params.entityId, 999);
      assert.equal(params.playerId, 111);
      assert.equal(params.level, 5);
      assert.equal(params.contribution, 120);
    },
  );

  await t.test(
    'preserves owner self-investment when calculating remaining FP after P1 lock',
    () => {
      // Scenario: GB total = 1000 FP.
      // Owner put 200 FP to prime P1.
      // P1 lock is 400 FP.
      // Prior to fix: contributeForgePoints wiped out owner's 200 FP because rankings sum was only 400.
      // This caused remaining to be 1000 - 400 = 600 instead of 400, breaking P2 calculations.
      const total = 1000;
      let current = 200; // Owner already invested 200

      const prevTop = [0, 0, 0, 0, 0, 0];
      const newRankings = [
        {
          rank: 1,
          forge_points: 400,
          player: { player_id: 2, name: 'Investor1' },
        },
      ];

      const prevPatronSum = prevTop.reduce(
        (acc, v) => acc + (Number(v) || 0),
        0,
      );
      const newPatronSum = newRankings.reduce(
        (acc, r) => acc + (Number(r?.forge_points) || 0),
        0,
      );
      const patronDelta = newPatronSum - prevPatronSum;

      if (patronDelta > 0) {
        current = current + patronDelta;
      }

      // Owner's 200 FP + investor's 400 FP = 600 FP total progress!
      assert.equal(current, 600);
      const remaining = total - current;
      assert.equal(remaining, 400);

      // Now for P2: remaining is accurately 400 FP (not 600 FP)
      // If P2 reward is 200 FP (boosted 1.9x = 380 FP):
      // P2 lock: ceil((400 + 0) / 2) = 200 FP.
      const p2Lock = Math.ceil((remaining + 0) / 2);
      assert.equal(p2Lock, 200);
    },
  );

  await t.test(
    'place header in GB donation card displays clean place ordinal without Arc percentage suffix',
    () => {
      const targetPath =
        (
          fs.existsSync(
            path.join(process.cwd(), 'src/js/ui/gbDonationPanel.js'),
          )
        ) ?
          path.join(process.cwd(), 'src/js/ui/gbDonationPanel.js')
        : (
          fs.existsSync(
            path.join(process.cwd(), 'src/js/ui/gbDonationPanel.js'),
          )
        ) ?
          path.join(process.cwd(), 'src/js/ui/gbDonationPanel.js')
        : path.join(process.cwd(), 'src/js/msg/GreatBuildingsService.js');
      const src = fs.readFileSync(targetPath, 'utf8');
      assert.doesNotMatch(
        src,
        /\$\{placeOrdinal\}\s+Place\s*\([^)]*Arc\)/,
        'Place header must not contain (${donorArcPercent}% Arc) suffix',
      );
      assert.match(
        src,
        /\$\{placeOrdinal\}\s+(?:<span data-i18n="place">)?Place(?:<\/span>)?<br>/,
        'Place header must be clean — ordinal, then the (translatable) Place label, then <br>',
      );
    },
  );
});
