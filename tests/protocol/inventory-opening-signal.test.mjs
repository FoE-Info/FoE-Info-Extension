import assert from 'node:assert/strict';
import test from 'node:test';
import resources from '../../src/js/msg/ResourceService.js';
import { handleRawNetworkEntry } from '../../src/js/protocol/networkListener.js';
import { isInventoryAsset } from '../../src/js/utils/inventorySignal.js';

test('Inventory atlas signals are specific to trusted CDN assets, not generic goods metadata', () => {
  const url =
    'https://foeen.innogamescdn.com/assets/shared/gui/shop_inventory/shop_inventory_0-822fc9d8d.json';
  assert.equal(isInventoryAsset(url), true);
  for (const invalid of [
    undefined,
    url.replace('https:', 'http:'),
    url.replace(
      'foeen.innogamescdn.com',
      'foeen.innogamescdn.com.attacker.test',
    ),
    'https://foeen.innogamescdn.com/start/metadata',
    url.replace('shop_inventory_0', 'trade_0'),
  ])
    assert.equal(isInventoryAsset(invalid), false);
  let opened = 0;
  handleRawNetworkEntry(url, [], null, '', null, {
    onInventoryOpened: () => opened++,
  });
  assert.equal(opened, 1);
});

test('new startup session relocks a previously opened Goods Inventory panel', () => {
  resources.unlockGoodsPanel();
  assert.equal(resources.isGoodsPanelUnlocked(), true);
  resources.resetGoodsPanelSession();
  assert.equal(resources.isGoodsPanelUnlocked(), false);
});

test('shop_inventory CDN preload does not flip OTHER_PLAYER or other non-city views back to OWN_CITY', () => {
  const url =
    'https://foeen.innogamescdn.com/assets/shared/gui/shop_inventory/shop_inventory_0-822fc9d8d.json';
  const viewTransitions = [];
  let activeView = 'OTHER_PLAYER';

  resources.configurePresentation({
    getCurrentView: () => activeView,
    setCurrentView: (next) => {
      activeView = next;
      viewTransitions.push(next);
    },
  });
  resources.resetGoodsPanelSession();
  viewTransitions.length = 0;
  activeView = 'OTHER_PLAYER';

  // Background preload while visiting another player's city must be ignored
  handleRawNetworkEntry(url, [], null, '', null, {});
  assert.equal(activeView, 'OTHER_PLAYER');
  assert.deepEqual(viewTransitions, []);
  assert.equal(resources.isGoodsPanelUnlocked(), false);

  // Same for GBG, GE, QI, SETTLEMENT
  for (const nonCityView of ['GBG', 'GE', 'QI', 'SETTLEMENT']) {
    activeView = nonCityView;
    const result = resources.onInventoryAssetObserved();
    assert.equal(result.reason, 'non_city_context');
    assert.equal(activeView, nonCityView);
    assert.equal(resources.isGoodsPanelUnlocked(), false);
  }

  // Opening Inventory in OWN_CITY still unlocks Goods without mutating view
  activeView = 'OWN_CITY';
  resources.onInventoryAssetObserved();
  assert.equal(resources.isGoodsPanelUnlocked(), true);
  assert.deepEqual(viewTransitions, []);

  // Explicit Market RPC (TradeService) still switches to OWN_CITY
  activeView = 'OTHER_PLAYER';
  resources.onMarketOpened();
  assert.equal(activeView, 'OWN_CITY');
  assert.deepEqual(viewTransitions, ['OWN_CITY']);

  resources.configurePresentation({
    getCurrentView: () => null,
    setCurrentView: () => {},
  });
});
