import assert from 'node:assert/strict';
import test from 'node:test';
import BigNumber from 'bignumber.js';
import { calculateLiveCityStats } from '../../src/js/ui/liveCityStatsCalculator.js';
import { buildOwnCityCard } from '../../src/js/ui/templates/ownCityCard.js';
import { buildVisitedCityCard } from '../../src/js/ui/templates/visitedCityCard.js';

function createMockMilitary() {
  const zeroPair = { att: new BigNumber(0), def: new BigNumber(0) };
  return {
    red: { base: zeroPair, gbg: zeroPair, ge: zeroPair, qi: zeroPair },
    blue: { base: zeroPair, gbg: zeroPair, ge: zeroPair, qi: zeroPair },
  };
}

const DAILY_PRODUCTION_HEADER =
  '<div class="foe-section-header"><span data-i18n="daily_production">Daily Production</span></div>';
const COMBAT_BOOSTS_HEADER =
  '<div class="foe-section-header"><span data-i18n="combat_boosts">Combat Boosts</span></div>';

test('City Card Bonus Lines Suite', async (t) => {
  const baseOwnParams = {
    prefix: 'citystats',
    playerName: 'Player1',
    playerInfo: { guild: 'Test Guild', era: 'SpaceAgeTitan' },
    stats: {},
    isCollapsed: false,
    fpHTML: '<div>FP: 100</div>',
    coins: { total: new BigNumber(0), boostPercent: 0 },
    supplies: { total: new BigNumber(0), boostPercent: 0 },
    goodsDisplay: '100',
    goodsBoostText: '',
    goodsHTML: '',
    clanGoodsHTML: '',
    spec: {
      arcPercent: new BigNumber(90),
      chatBonus: new BigNumber(300),
      goodsPerQuest: new BigNumber(25),
    },
    units: { daily: 0, traz: 0 },
    mil: createMockMilitary(),
    exact: false,
  };

  const baseVisitedParams = {
    prefix: 'visit',
    playerName: 'VisitedPlayer',
    playerEra: 'SpaceAgeTitan',
    playerScore: '1,000,000',
    playerInfo: { guild: 'Visited Guild' },
    fpTooltipEscaped: '',
    fp: { total: new BigNumber(100) },
    exact: false,
    goodsDisplay: '50',
    goodsBoostText: '',
    goodsHTML: '',
    clanGoodsHTML: '',
    spec: {
      arcPercent: new BigNumber(90),
      chatBonus: new BigNumber(300),
      goodsPerQuest: new BigNumber(25),
    },
    units: { total: new BigNumber(0), daily: 0, traz: 0 },
    mil: createMockMilitary(),
  };

  await t.test('buildOwnCityCard labels copper and gold Arc bonuses', () => {
    const html = buildOwnCityCard({
      ...baseOwnParams,
      spec: { ...baseOwnParams.spec, arcGoldPercent: new BigNumber(18) },
    });
    assert.match(html, /data-i18n="gb_tier_copper">Copper<\/span>\): 90%/);
    assert.match(html, /data-i18n="gb_tier_gold">Gold<\/span>\): 18%/);
  });

  await t.test('shows the combined Gold building and research boosts', () => {
    for (const [arcBonusGold, expected] of [
      [18, 21],
      [0, 3],
    ]) {
      const { special } = calculateLiveCityStats({
        city: {
          ArcBonus: 90,
          ArcBonusGold: arcBonusGold,
          ResearchGoldBonus: 3,
        },
      });
      const html = buildOwnCityCard({ ...baseOwnParams, spec: special });
      assert.match(
        html,
        new RegExp(`data-i18n="gb_tier_gold">Gold<\\/span>\\): ${expected}%`),
      );
      assert.match(html, /data-i18n="gb_tier_copper">Copper<\/span>\): 90%/);
    }
  });

  await t.test('both city cards escape unrecognized era markup', () => {
    const era = '<img src=x onerror=evil>';
    const own = buildOwnCityCard({
      ...baseOwnParams,
      playerInfo: { ...baseOwnParams.playerInfo, era },
    });
    const visited = buildVisitedCityCard({
      ...baseVisitedParams,
      playerEra: era,
    });
    for (const markup of [own, visited]) {
      assert.doesNotMatch(markup, /<img src=x/);
      assert.match(markup, /&lt;img src=x onerror=evil&gt;/);
    }
  });

  await t.test(
    'buildOwnCityCard: renders Arc and CF Bonus in separate consecutive divs',
    () => {
      const html = buildOwnCityCard(baseOwnParams);
      assert.doesNotMatch(
        html,
        /Arc.*?,.*CF/,
        'Arc and CF bonus should not be combined on the same line with a comma',
      );
      assert.match(
        html,
        /<div>Arc <span data-i18n="bonus">Bonus<\/span>: 90%<\/div>\s*<div>CF <span data-i18n="bonus">Bonus<\/span>: 300% \(25 <span data-i18n="goods">Goods<\/span>\)<\/div>/,
      );
    },
  );

  await t.test(
    'buildOwnCityCard: renders only Arc Bonus when chatBonus is 0',
    () => {
      const html = buildOwnCityCard({
        ...baseOwnParams,
        spec: {
          arcPercent: new BigNumber(90),
          chatBonus: new BigNumber(0),
          goodsPerQuest: new BigNumber(5),
        },
      });
      assert.match(
        html,
        /<div>Arc <span data-i18n="bonus">Bonus<\/span>: 90%<\/div>/,
      );
      assert.doesNotMatch(html, /CF <span data-i18n="bonus">Bonus<\/span>/);
    },
  );

  await t.test(
    'buildOwnCityCard: renders only CF Bonus when arcPercent is 0',
    () => {
      const html = buildOwnCityCard({
        ...baseOwnParams,
        spec: {
          arcPercent: new BigNumber(0),
          chatBonus: new BigNumber(300),
          goodsPerQuest: new BigNumber(25),
        },
      });
      assert.doesNotMatch(html, /Arc <span data-i18n="bonus">Bonus<\/span>/);
      assert.match(
        html,
        /<div>CF <span data-i18n="bonus">Bonus<\/span>: 300% \(25 <span data-i18n="goods">Goods<\/span>\)<\/div>/,
      );
    },
  );

  await t.test(
    'buildVisitedCityCard: renders Arc and CF Bonus in separate consecutive divs',
    () => {
      const html = buildVisitedCityCard(baseVisitedParams);
      assert.doesNotMatch(html, /Arc.*?,.*CF/);
      assert.match(
        html,
        /<div>Arc <span data-i18n="bonus">Bonus<\/span>: 90%<\/div>\s*<div>CF <span data-i18n="bonus">Bonus<\/span>: 300% \(25 <span data-i18n="goods">Goods<\/span>\)<\/div>/,
      );
    },
  );

  await t.test(
    'buildVisitedCityCard: renders only Arc Bonus when chatBonus is missing or zero',
    () => {
      const html = buildVisitedCityCard({
        ...baseVisitedParams,
        spec: {
          arcPercent: new BigNumber(90),
          chatBonus: new BigNumber(0),
          goodsPerQuest: new BigNumber(5),
        },
      });
      assert.match(
        html,
        /<div>Arc <span data-i18n="bonus">Bonus<\/span>: 90%<\/div>/,
      );
      assert.doesNotMatch(html, /CF <span data-i18n="bonus">Bonus<\/span>/);
    },
  );

  await t.test(
    'buildOwnCityCard: renders both section headers in order',
    () => {
      const html = buildOwnCityCard(baseOwnParams);
      assert.ok(html.includes(DAILY_PRODUCTION_HEADER));
      assert.ok(html.includes(COMBAT_BOOSTS_HEADER));
      assert.ok(
        html.indexOf(DAILY_PRODUCTION_HEADER) <
          html.indexOf(COMBAT_BOOSTS_HEADER),
        'Daily Production section must precede Combat Boosts',
      );
    },
  );

  await t.test(
    'buildOwnCityCard: renders inline coin and supply boosts',
    () => {
      const html = buildOwnCityCard({
        ...baseOwnParams,
        exact: true,
        coins: { total: new BigNumber(25000000), boostPercent: 120 },
        supplies: { total: new BigNumber(14200000), boostPercent: 85 },
      });
      assert.match(html, /stat_coins">Coins<\/span>: 25,000,000 \(\+120%\)/);
      assert.match(
        html,
        /stat_supplies">Supplies<\/span>: 14,200,000 \(\+85%\)/,
      );
    },
  );

  await t.test('buildOwnCityCard: renders Guild before Score', () => {
    const html = buildOwnCityCard({
      ...baseOwnParams,
      playerInfo: {
        guild: 'Test Guild',
        era: 'SpaceAgeTitan',
        score: 1234567890,
      },
    });
    const guildIdx = html.indexOf('Guild</span>: Test Guild');
    const scoreIdx = html.indexOf('Score</span>:');
    assert.ok(guildIdx !== -1, 'Guild line must render');
    assert.ok(scoreIdx !== -1, 'Score line must render');
    assert.ok(guildIdx < scoreIdx, 'Guild must appear before Score');
  });

  await t.test(
    'buildOwnCityCard: renders crit strike when AO and CC are present',
    () => {
      const html = buildOwnCityCard({
        ...baseOwnParams,
        spec: {
          arcPercent: new BigNumber(90),
          chatBonus: new BigNumber(300),
          goodsPerQuest: new BigNumber(25),
          aoCriticalStrike: new BigNumber(33),
          ccCriticalStrike: new BigNumber(25),
        },
      });
      assert.match(html, /Critical Hit<\/span>: 58%/);
      assert.doesNotMatch(html, /\(AO\)/);
      assert.doesNotMatch(html, /\(CC\)/);
    },
  );

  await t.test(
    'buildOwnCityCard: renders crit strike directly under Arc bonus when only AO is present',
    () => {
      const html = buildOwnCityCard({
        ...baseOwnParams,
        spec: {
          arcPercent: new BigNumber(100),
          chatBonus: new BigNumber(0),
          goodsPerQuest: new BigNumber(5),
          aoCriticalStrike: new BigNumber(69.76),
          ccCriticalStrike: new BigNumber(0),
        },
      });
      assert.match(
        html,
        /<div>Arc <span data-i18n="bonus">Bonus<\/span>: 100%<\/div>\s*<div><span data-i18n="crit_strike">Critical Hit<\/span>: 69\.76%<\/div>/,
        'Critical Hit must render directly under Arc Bonus when chatBonus is 0',
      );
    },
  );

  await t.test(
    'buildOwnCityCard: renders crit strike when only CC is present',
    () => {
      const html = buildOwnCityCard({
        ...baseOwnParams,
        spec: {
          arcPercent: new BigNumber(90),
          chatBonus: new BigNumber(0),
          goodsPerQuest: new BigNumber(5),
          aoCriticalStrike: new BigNumber(0),
          ccCriticalStrike: new BigNumber(25),
        },
      });
      assert.match(
        html,
        /<div><span data-i18n="crit_strike">Critical Hit<\/span>: 25%<\/div>/,
      );
    },
  );

  await t.test(
    'buildOwnCityCard & buildVisitedCityCard: render passive GB bonuses directly under Crit Strike',
    () => {
      const spec = {
        arcPercent: new BigNumber(96),
        chatBonus: new BigNumber(749),
        goodsPerQuest: new BigNumber(42),
        aoCriticalStrike: new BigNumber(45),
        ccCriticalStrike: new BigNumber(0),
        passiveBonuses: {
          helping_hands: 21,
          helping_hands_boosted: 5,
          mysterious_shards: 19,
        },
      };
      const ownHtml = buildOwnCityCard({ ...baseOwnParams, spec });
      const visitedHtml = buildVisitedCityCard({ ...baseVisitedParams, spec });

      for (const html of [ownHtml, visitedHtml]) {
        const critIdx = html.indexOf('Critical Hit</span>: 45%');
        const hhIdx = html.indexOf(
          'data-i18n="limited_bonus_helping_hands">Helping Hands</span>: 21%',
        );
        const ehhIdx = html.indexOf(
          'data-i18n="limited_bonus_helping_hands_boosted">Enhanced Helping Hands</span>: 5%',
        );
        const msIdx = html.indexOf(
          'data-i18n="limited_bonus_mysterious_shards">Mysterious Shards</span>: 19%',
        );
        const prodIdx = html.indexOf('Daily Production');
        assert.ok(critIdx > -1, 'Crit Strike must render');
        assert.ok(hhIdx > critIdx && hhIdx < ehhIdx);
        assert.ok(ehhIdx > hhIdx && ehhIdx < msIdx);
        assert.ok(msIdx > ehhIdx && msIdx < prodIdx);
      }
    },
  );

  await t.test(
    'buildVisitedCityCard: is symmetrical with headers, inline boosts, and crit strike',
    () => {
      const html = buildVisitedCityCard({
        ...baseVisitedParams,
        exact: true,
        coins: { total: new BigNumber(25000000), boostPercent: 120 },
        supplies: { total: new BigNumber(14200000), boostPercent: 85 },
        spec: {
          arcPercent: new BigNumber(90),
          chatBonus: new BigNumber(300),
          goodsPerQuest: new BigNumber(25),
          aoCriticalStrike: new BigNumber(33),
          ccCriticalStrike: new BigNumber(25),
        },
      });
      assert.ok(html.includes(DAILY_PRODUCTION_HEADER));
      assert.ok(html.includes(COMBAT_BOOSTS_HEADER));
      assert.match(html, /stat_coins">Coins<\/span>: 25,000,000 \(\+120%\)/);
      assert.match(
        html,
        /stat_supplies">Supplies<\/span>: 14,200,000 \(\+85%\)/,
      );
      assert.match(html, /Critical Hit<\/span>: 58%/);
      assert.doesNotMatch(html, /\(AO\)/);
      assert.doesNotMatch(html, /\(CC\)/);
    },
  );

  await t.test(
    'buildVisitedCityCard: header shows City Overview title and buttons; player name in body',
    () => {
      const html = buildVisitedCityCard({
        ...baseVisitedParams,
        isCollapsed: false,
      });
      assert.match(html, /id="visiticon"[^>]*data-bs-toggle="collapse"/);
      assert.match(html, /id="visit-copy-btn"/);
      assert.match(html, /id="visit-close-btn"/);
      assert.doesNotMatch(html, /data-bs-toggle="popover"/);
      assert.doesNotMatch(html, /data-bs-toggle="tooltip"/);

      const parts = html.split('id="visitText"');
      assert.equal(parts.length, 2);
      assert.match(parts[0], /foe-title-expanded/);
      assert.match(
        parts[0],
        /data-i18n="city_overview"/,
        'Header bar must carry the City Overview title',
      );
      assert.match(parts[0], /foe-title-collapsed/);
      assert.match(
        parts[1],
        /VisitedPlayer/,
        'Body must contain the player name',
      );
    },
  );

  await t.test(
    'buildOwnCityCard: has clickable title to collapse and collapse icon, but no close button',
    () => {
      const html = buildOwnCityCard(baseOwnParams);
      assert.match(html, /<strong[^>]*data-bs-toggle="collapse"/);
      assert.match(html, /<strong[^>]*role="button"/);
      assert.match(html, /id="citystatsicon"[^>]*data-bs-toggle="collapse"/);
      assert.doesNotMatch(
        html,
        /id="citystats-close-btn"/,
        'Own city card must not have a close button',
      );
    },
  );

  await t.test(
    'buildOwnCityCard: header toggles between title and player name',
    () => {
      const html = buildOwnCityCard(baseOwnParams);
      const [header, body] = html.split('id="citystatsText"');
      assert.match(header, /foe-title-expanded/);
      assert.match(header, /foe-title-collapsed">Player1/);
      assert.match(header, /foe-header-info/);
      assert.match(body, /id="infoIcon"/);
    },
  );

  await t.test(
    'buildVisitedCityCard: header toggles between title and player name',
    () => {
      const html = buildVisitedCityCard(baseVisitedParams);
      const header = html.split('id="visitText"')[0];
      assert.match(header, /foe-title-expanded/);
      assert.match(header, /foe-title-collapsed">VisitedPlayer/);
      assert.doesNotMatch(header, /data-bs-toggle="popover"/);
    },
  );
});
