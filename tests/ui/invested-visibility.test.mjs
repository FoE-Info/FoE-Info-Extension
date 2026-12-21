import assert from 'node:assert/strict';
import test from 'node:test';
import visibility from '../../src/js/ui/cardVisibility.js';
import investedModule from '../../src/js/ui/investedPanel.js';

test('opening GB Contributions restores a previously hidden investment summary', (t) => {
  const previousDocument = globalThis.document;
  const previousView = visibility.getCurrentView();
  visibility.setCurrentView(null);
  const target = { innerHTML: '', style: { display: 'none' } };
  globalThis.document = {
    getElementById: (id) => (id === 'invested' ? target : null),
  };
  t.after(() => {
    globalThis.document = previousDocument;
    visibility.setCurrentView(previousView);
  });

  investedModule.renderInvestedPanel(
    [
      {
        player_id: 1,
        city_entity_id: 2,
        forge_points: 100,
        reward: { strategy_points: 60 },
      },
    ],
    100,
  );
  assert.equal(target.style.display, '');
  assert.match(target.innerHTML, /FP Invested/);
  assert.match(target.innerHTML, /100 FP/);
  assert.match(target.innerHTML, /Copper \(assumed\)/);
});

test('investment summary shows mixed tier returns and both bonuses', (t) => {
  const previousDocument = globalThis.document;
  const target = { innerHTML: '', style: {} };
  globalThis.document = {
    getElementById: (id) => (id === 'invested' ? target : null),
  };
  t.after(() => {
    globalThis.document = previousDocument;
  });
  investedModule.renderInvestedPanel(
    [
      {
        currentTier: { value: 'copper' },
        forge_points: 100,
        reward: { strategy_points: 100 },
      },
      {
        currentTier: { value: 'gold' },
        forge_points: 100,
        reward: { strategy_points: 100 },
      },
    ],
    98,
    18,
  );
  assert.match(target.innerHTML, /316 FP/);
  assert.match(target.innerHTML, /Copper<\/span> \+98%/);
  assert.match(target.innerHTML, /Gold<\/span> \+18%/);
});
