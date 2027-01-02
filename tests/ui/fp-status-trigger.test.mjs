import assert from 'node:assert/strict';
import test from 'node:test';
import investedServicePkg from '../../src/js/msg/InvestedService.js';
import domainStatePkg from '../../src/js/state/GreatBuildingDomainState.js';
import visibility from '../../src/js/ui/cardVisibility.js';
import investedPanel from '../../src/js/ui/investedPanel.js';

const { investedState } = domainStatePkg;
const { getContributions } = investedServicePkg.default || investedServicePkg;

const CONTRIBUTIONS = [
  {
    player_id: 7,
    city_entity_id: 'X_LateMiddleAge_Landmark3',
    player: { player_id: 7, name: 'PlayerAlpha' },
    forge_points: 100,
    reward: { strategy_points: 60 },
  },
  {
    player_id: 8,
    city_entity_id: 'X_Future_Landmark1',
    player: { player_id: 8, name: 'PlayerBeta' },
    forge_points: 50,
    reward: { strategy_points: 30 },
  },
];

test('FP Status trigger renders aggregate totals with no per-investment rows', (t) => {
  const previousDocument = globalThis.document;
  const previousView = visibility.getCurrentView();
  visibility.setCurrentView(null);
  const target = { innerHTML: '', style: { display: 'none' } };
  globalThis.document = {
    getElementById: (id) => (id === 'invested' ? target : null),
  };

  const off = investedPanel.bindInvestedPanel(investedState);
  t.after(() => {
    off();
    globalThis.document = previousDocument;
    visibility.setCurrentView(previousView);
  });

  getContributions({ responseData: { contributions: CONTRIBUTIONS } }, 100);

  const html = target.innerHTML;
  assert.match(html, /<strong><span data-i18n="fp_status">FP Status<\/span>:/);
  assert.match(html, /150 FP/);
  assert.match(html, /180 FP/);
  assert.match(html, /\(2 <span data-i18n="gb">GB<\/span>\)/);
  assert.ok(!html.includes('PlayerAlpha') && !html.includes('PlayerBeta'));
  assert.equal(target.style.display, '');
});
