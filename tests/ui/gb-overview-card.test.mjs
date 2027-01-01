import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateGbDonationPlaces } from '../../src/js/ui/gbDonationPanel.js';
import { createMockElement, setupMockDOM } from '../helpers/test-mocks.mjs';

// Setup DOM mocks via shared harness
const { domStore } = setupMockDOM();

test('gbOverviewCard UI Suite', async (t) => {
  const gbOverviewPkg = await import('../../src/js/ui/greatBuildingsPanel.js');
  const { renderGbDonorsCard, renderGbOverviewCard } =
    gbOverviewPkg.default || gbOverviewPkg;

  const mockHelper = {
    escapeHTML: (str) => `[ESCAPED]${str}`,
    translateContainer: (container) => {
      container.translated = true;
    },
  };

  const mockElement = {
    close: () => '<button class="btn-close"></button>',
    copy: (id, style, align) =>
      `<button id="${id}" class="${style} ${align}">Copy</button>`,
    icon: (name, target) => `<i class="${name}" data-target="${target}"></i>`,
  };

  const mockCollapse = {
    collapseGBDonors: false,
    fCollapseGBDonors: () => {},
  };

  const mockCopy = {
    DonorCopy: () => {},
  };

  await t.test(
    'exports both renderGbDonorsCard and renderGbOverviewCard',
    () => {
      assert.equal(typeof renderGbDonorsCard, 'function');
      assert.equal(typeof renderGbOverviewCard, 'function');
      assert.equal(renderGbDonorsCard, renderGbOverviewCard);
    },
  );

  await t.test('handles empty or missing rankings safely', () => {
    const greatbuilding = createMockElement('div', 'greatbuilding');
    greatbuilding.innerHTML = '<p>existing</p>';

    const res = renderGbDonorsCard({
      GBselected: { name: 'The Arc', level: 80 },
      rankings: null,
      showOptions: { showGBDonors: true },
      greatbuilding,
    });

    assert.equal(res.outputHTML, '');
    assert.equal(res.donorsHTML, '');
    assert.equal(greatbuilding.innerHTML, '');
  });

  await t.test(
    'mutates Top, GBrewards, and Reward arrays with Arc bonus for ranks 1-5',
    () => {
      const Top = [0, 0, 0, 0, 0, 0];
      const GBrewards = [0, 0, 0, 0, 0];
      const Reward = [0, 0, 0, 0, 0];

      const rankings = [
        {
          rank: 1,
          forge_points: 1000,
          player: { player_id: 101, name: 'Alice' },
          reward: { strategy_point_amount: 500 },
        },
        {
          rank: 2,
          forge_points: 500,
          player: { player_id: 102, name: 'Bob' },
          reward: { strategy_point_amount: 250 },
        },
        {
          rank: 3,
          forge_points: 200,
          player: { player_id: 103, name: 'Charlie' },
          reward: { strategy_point_amount: 100 },
        },
        {
          rank: 4,
          forge_points: 80,
          player: { player_id: 104, name: 'David' },
          reward: { strategy_point_amount: 40 },
        },
        {
          rank: 5,
          forge_points: 20,
          player: { player_id: 105, name: 'Eve' },
          reward: { strategy_point_amount: 10 },
        },
      ];

      const City = { ArcBonus: 90 };
      const greatbuilding = createMockElement('div', 'greatbuilding');

      renderGbDonorsCard({
        GBselected: {
          name: 'The Arc',
          level: 80,
          max_level: 81,
          current: 1800,
          total: 3200,
        },
        rankings,
        showOptions: { showGBDonors: true },
        greatbuilding,
        Top,
        GBrewards,
        Reward,
        City,
        helper: mockHelper,
        element: mockElement,
        collapse: mockCollapse,
        copy: mockCopy,
      });

      // Ranks 1-5 Top FP
      assert.deepEqual(Top.slice(0, 5), [1000, 500, 200, 80, 20]);
      // Ranks 1-5 Base Rewards
      assert.deepEqual(GBrewards, [500, 250, 100, 40, 10]);
      // Ranks 1-5 Boosted Rewards (1.9x with half-up rounding)
      assert.deepEqual(Reward, [950, 475, 190, 76, 19]);
      assert.match(greatbuilding.innerHTML, /Copper \(assumed\)/);
    },
  );

  await t.test('uses the gold boost and labels the selected building', () => {
    const Reward = [];
    const greatbuilding = createMockElement('div', 'greatbuilding');
    renderGbDonorsCard({
      GBselected: { name: 'The Arc', currentTier: { value: 'gold' } },
      rankings: [{ rank: 1, reward: { strategy_point_amount: 100 } }],
      Reward,
      City: { ArcBonus: 98, ArcBonusGold: 18 },
      greatbuilding,
    });
    assert.equal(Reward[0], 118);
    assert.match(greatbuilding.innerHTML, /data-i18n="gb_tier_gold">Gold/);
  });

  await t.test(
    'collects seven gold rewards and the eighth-place investor',
    () => {
      const Top = [0, 0, 0, 0, 0, 0];
      const GBrewards = [0, 0, 0, 0, 0];
      const Reward = [0, 0, 0, 0, 0];
      const rankings = Array.from({ length: 8 }, (_, index) => ({
        rank: index + 1,
        forge_points: 80 - index * 10,
        reward: { strategy_point_amount: 100 - index * 10 },
      }));
      const args = {
        Top,
        GBrewards,
        Reward,
        rankings,
        City: { ArcBonusGold: 18 },
      };
      renderGbDonorsCard({
        ...args,
        GBselected: { currentTier: { value: 'gold' } },
      });
      assert.deepEqual(Top, [80, 70, 60, 50, 40, 30, 20, 10]);
      assert.deepEqual(GBrewards, [100, 90, 80, 70, 60, 50, 40]);
      assert.equal(Reward[5], 59);
      assert.equal(Reward[6], 47);

      renderGbDonorsCard({
        ...args,
        GBselected: { currentTier: { value: 'copper' } },
      });
      assert.deepEqual(Top, [80, 70, 60, 50, 40, 30]);
      assert.deepEqual(GBrewards, [100, 90, 80, 70, 60]);
      assert.equal(Reward.length, 5);
    },
  );

  await t.test(
    'passes seventh-place ranking rewards into the donation card',
    () => {
      const GBselected = {
        currentTier: { value: 'gold' },
        total: 80,
        current: 0,
      };
      const Top = [];
      const GBrewards = [];
      const rankings = Array.from({ length: 8 }, (_, index) => ({
        rank: index + 1,
        forge_points: index < 6 ? 100 : 0,
        reward: { strategy_point_amount: index < 7 ? 100 - index * 10 : 0 },
      }));
      renderGbDonorsCard({ GBselected, rankings, Top, GBrewards });
      const result = evaluateGbDonationPlaces({
        GBselected,
        Top,
        GBrewards,
        currentPercent: 120,
        City: { ArcBonusGold: 18 },
        isPlacePassableFn: (remaining, invested) => invested < remaining,
      });
      assert.match(result.olddonationHTML, /7th.*Place/);
      assert.match(result.olddonationHTML, /1\.2: 48FP/);
      assert.match(result.copyText, /P7\(48\)/);
    },
  );

  await t.test(
    'renders donor badges for ranks 1-10 and ignores badges for rank > 10',
    () => {
      const rankings = [];
      for (let r = 1; r <= 12; r++) {
        rankings.push({
          rank: r,
          forge_points: 100 - r * 5,
          player: { player_id: 200 + r, name: `Player_${r}` },
          reward: r <= 5 ? { strategy_point_amount: 50 } : undefined,
        });
      }

      let capturedName = null;
      let capturedId = null;
      const setPlayerName = (name, id) => {
        capturedName = name;
        capturedId = id;
      };

      const greatbuilding = createMockElement('div', 'greatbuilding');

      const res = renderGbDonorsCard({
        GBselected: {
          name: 'Castel del Monte',
          level: 10,
          max_level: 11,
          current: 400,
          total: 600,
        },
        rankings,
        showOptions: { showGBDonors: true },
        greatbuilding,
        PlayerID: 211, // Player_11
        setPlayerName,
        helper: mockHelper,
        element: mockElement,
        collapse: mockCollapse,
        copy: mockCopy,
      });

      // Donor names pass through the escaper (mockHelper.escapeHTML marks its
      // output), so the marker is optional here: what this test asserts is
      // WHICH RANKS render, not how the name is encoded.
      for (let r = 1; r <= 10; r++) {
        assert.match(
          res.donorsHTML,
          new RegExp(`${r}\\. (\\[ESCAPED\\])?Player_${r}`),
        );
      }
      assert.doesNotMatch(res.donorsHTML, /11\. (\[ESCAPED\])?Player_11/);
      assert.doesNotMatch(res.donorsHTML, /12\. (\[ESCAPED\])?Player_12/);

      // PlayerID 211 (rank 11) should still trigger setPlayerName
      assert.equal(capturedName, 'Player_11');
      assert.equal(capturedId, 211);
    },
  );

  await t.test(
    'honors showOptions.showGBDonors toggle (clears markup when false, binds events when true)',
    () => {
      const rankings = [
        {
          rank: 1,
          forge_points: 100,
          player: { player_id: 301, name: 'Leader' },
          reward: { strategy_point_amount: 50 },
        },
      ];

      const greatbuilding = createMockElement('div', 'greatbuilding');

      // 1. showGBDonors = true
      renderGbDonorsCard({
        GBselected: {
          name: 'Alcatraz',
          level: 50,
          max_level: 51,
          current: 1000,
          total: 2000,
        },
        rankings,
        showOptions: { showGBDonors: true },
        greatbuilding,
        helper: mockHelper,
        element: mockElement,
        collapse: mockCollapse,
        copy: mockCopy,
      });

      assert.match(greatbuilding.innerHTML, /\[ESCAPED\]Alcatraz/);
      assert.match(greatbuilding.innerHTML, /Leader/);
      assert.match(greatbuilding.innerHTML, /100 FP/);
      assert.equal(greatbuilding.translated, true);

      // Event listeners registered
      const copyBtn = domStore.get('donorCopyID');
      assert.ok(copyBtn);
      assert.ok(copyBtn.listeners.click?.length > 0);

      const donorIcon = domStore.get('gbinvesticon');
      assert.ok(donorIcon);
      assert.ok(donorIcon.listeners.click?.length > 0);

      // 2. showGBDonors = false
      renderGbDonorsCard({
        GBselected: {
          name: 'Alcatraz',
          level: 50,
          max_level: 51,
          current: 1000,
          total: 2000,
        },
        rankings,
        showOptions: { showGBDonors: false },
        greatbuilding,
        helper: mockHelper,
        element: mockElement,
        collapse: mockCollapse,
        copy: mockCopy,
      });

      assert.equal(greatbuilding.innerHTML, '');
    },
  );

  await t.test(
    'displays fallback message when rankings array has no names',
    () => {
      const greatbuilding = createMockElement('div', 'greatbuilding');
      const rankings = [{ rank: 1, forge_points: 10, player: {} }];

      renderGbDonorsCard({
        GBselected: { name: 'Statue of Zeus' },
        rankings,
        showOptions: { showGBDonors: true },
        greatbuilding,
        helper: mockHelper,
        element: mockElement,
        collapse: mockCollapse,
        copy: mockCopy,
      });

      assert.match(greatbuilding.innerHTML, /data-i18n="no_contributors"/);
      assert.match(greatbuilding.innerHTML, /No contributors yet/);
    },
  );
});
