import assert from 'node:assert/strict';
import test from 'node:test';
import resourcePkg from '../../src/js/msg/ResourceService.js';
import dispatcherPkg from '../../src/js/protocol/MessageDispatcher.js';
import {
  getCurrentView,
  setCurrentView,
} from '../../src/js/ui/cardVisibility.js';
import { bindResourcePanel } from '../../src/js/ui/resourcePanel.js';
import loggerPkg from '../../src/js/utils/logger.js';

const { MessageDispatcher } = dispatcherPkg;
const { setDebugEnabled } = loggerPkg;

function createElement(id) {
  const closeButton = {
    handlers: {},
    addEventListener(type, fn) {
      this.handlers[type] = fn;
    },
  };
  return {
    id,
    innerHTML: '',
    innerText: '',
    style: {},
    className: '',
    classList: {
      classes: new Set(),
      add(c) {
        this.classes.add(c);
      },
      remove(c) {
        this.classes.delete(c);
      },
      contains(c) {
        return this.classes.has(c);
      },
    },
    offsetHeight: 100,
    addEventListener: () => {},
    querySelector: (sel) => (sel === '.btn-close' ? closeButton : null),
    closeButton,
  };
}

test('ResourceService Market & Trade Interaction Suite', async (t) => {
  // Setup minimal DOM mock
  const domElements = new Map();
  global.document = {
    getElementById: (id) => {
      if (!domElements.has(id)) domElements.set(id, createElement(id));
      return domElements.get(id);
    },
    createElement: (tag) => createElement(tag),
  };

  const goodsDiv = global.document.getElementById('goods');
  resourcePkg.configurePresentation({ setCurrentView });
  t.after(() =>
    resourcePkg.configurePresentation({ setCurrentView: () => {} }),
  );
  bindResourcePanel();

  const openMarket = async (method = 'getTradeList') => {
    const dispatcher = new MessageDispatcher();
    resourcePkg.register(dispatcher);
    return dispatcher.dispatchBatch([
      {
        __class__: 'ServerRequest',
        requestClass: 'TradeService',
        requestMethod: method,
        responseData: [],
      },
    ]);
  };

  const harvest = (resources) =>
    resourcePkg.getPlayerResources({
      __class__: 'ServerRequest',
      requestClass: 'ResourceService',
      requestMethod: 'getPlayerResources',
      responseData: { resources },
    });

  await t.test(
    '1. Initial getPlayerResources caches goods and does not render #goods on login (showGoods: false)',
    () => {
      resourcePkg.getPlayerResources({
        __class__: 'ServerRequest',
        requestClass: 'ResourceService',
        requestMethod: 'getPlayerResources',
        responseData: {
          resources: {
            wine: 150,
            stone: 200,
            dye: 80,
            strategy_points: 12,
          },
        },
      });

      // Verify cached inventory
      assert.equal(resourcePkg.goods.wine, 150);
      assert.equal(resourcePkg.goods.stone, 200);
      assert.ok(resourcePkg.lastGoodsPayload);
      assert.equal(resourcePkg.availableFP, 12);

      // Login never unlocks the panel.
      assert.equal(resourcePkg.isGoodsPanelUnlocked(), false);

      // Verify DOM not rendered on login because showGoods is false
      assert.equal(goodsDiv.style.display, 'none');
    },
  );

  await t.test(
    '2. Enabled goods remain hidden at login until a Market trigger',
    async () => {
      resourcePkg.setShowOptions({ showGoods: true });
      goodsDiv.innerHTML = '';
      goodsDiv.style.display = 'none';
      goodsDiv.classList.add('d-none');

      const loginPayload = {
        __class__: 'ServerRequest',
        requestClass: 'ResourceService',
        requestMethod: 'getPlayerResources',
        responseData: {
          resources: { wine: 50, stone: 60, strategy_points: 5 },
        },
      };
      resourcePkg.getPlayerResources(loginPayload);

      assert.equal(goodsDiv.style.display, 'none');
      assert.equal(goodsDiv.innerHTML, '');

      // Opening the market or inventory also triggers/refreshes it
      const res = await openMarket();
      assert.equal(res.succeeded, 1);
      assert.equal(resourcePkg.isGoodsPanelUnlocked(), true);
      assert.equal(goodsDiv.style.display, '');
      assert.ok(goodsDiv.innerHTML.includes('goodstable'));
    },
  );

  await t.test(
    '3. Clicking the #goods .btn-close dismiss relocks the panel and clears its content',
    () => {
      assert.ok(goodsDiv.closeButton.handlers.click, 'dismiss handler bound');
      goodsDiv.closeButton.handlers.click();

      assert.equal(resourcePkg.isGoodsPanelUnlocked(), false);
      assert.equal(goodsDiv.innerHTML, '');
      assert.equal(goodsDiv.style.display, 'none');
      assert.ok(goodsDiv.classList.contains('d-none'));
    },
  );

  await t.test(
    '4. Routine OWN_CITY harvest / background entity sync does not respawn #goods after dismissal',
    () => {
      resourcePkg.setShowOptions({ showGoods: true });
      harvest({ wine: 900, stone: 800, marble: 700 });
      assert.equal(goodsDiv.innerHTML, '');
      assert.equal(goodsDiv.style.display, 'none');
      assert.equal(resourcePkg.isGoodsPanelUnlocked(), false);
    },
  );

  await t.test(
    '5. Reopening the market after dismissal unlocks and renders again',
    async () => {
      setCurrentView('GBG');
      const res = await openMarket('getOpenOffers');
      assert.equal(res.succeeded, 1);
      assert.equal(resourcePkg.isGoodsPanelUnlocked(), true);
      assert.equal(getCurrentView(), 'OWN_CITY');
      assert.equal(goodsDiv.style.display, '');
      assert.ok(goodsDiv.innerHTML.includes('goodstable'));
    },
  );

  await t.test(
    '6. Debug mode respects the unlock guard for locked harvests',
    () => {
      resourcePkg.lockGoodsPanel();
      goodsDiv.innerHTML = '';
      goodsDiv.style.display = 'none';
      assert.equal(resourcePkg.isGoodsPanelUnlocked(), false);

      setDebugEnabled(true);
      try {
        harvest({ wine: 111, stone: 222 });
        assert.equal(goodsDiv.style.display, 'none');
        assert.equal(goodsDiv.innerHTML, '');
      } finally {
        setDebugEnabled(false);
      }

      resourcePkg.setShowOptions({ showGoods: false });
    },
  );

  await t.test(
    '7. goodsSize defaults to 290px if stored value is collapsed/corrupted (< 80px)',
    () => {
      // Simulate stored size corrupted by collapse (e.g. 35px)
      resourcePkg.setGlobals({
        toolOptions: { goodsSize: 35 },
        setGoodsSize: () => {},
      });

      resourcePkg.renderGoodsPanel(undefined, true);
      assert.ok(goodsDiv.innerHTML.includes('height: 290px'));

      // Valid custom size >= 80px is respected
      resourcePkg.setGlobals({
        toolOptions: { goodsSize: 350 },
        setGoodsSize: () => {},
      });
      resourcePkg.renderGoodsPanel(undefined, true);
      assert.ok(goodsDiv.innerHTML.includes('height: 350px'));
    },
  );

  await t.test(
    '8. Special goods and non-produceable resources are excluded from Goods Inventory',
    () => {
      resourcePkg.setResourceDefs([
        {
          id: 'wine',
          name: 'Wine',
          era: 'BronzeAge',
          abilities: { goodsProduceable: {} },
        },
        {
          id: 'promethium',
          name: 'Promethium',
          era: 'ArcticFuture',
          abilities: { specialResource: {} },
        },
        {
          id: 'stel_void_shard',
          name: 'Void Shard',
          era: 'StellarAgeDiscovery',
          abilities: { specialResource: {} },
        },
        {
          id: 'stel_crew',
          name: 'Crew',
          era: 'StellarAgeDiscovery',
          abilities: { reward: {} },
        },
      ]);
      resourcePkg.getPlayerResources({
        responseData: {
          resources: {
            wine: 120,
            promethium: 500,
            stel_void_shard: 80,
            stel_crew: 20,
          },
        },
      });
      resourcePkg.renderGoodsPanel(undefined, true);
      assert.ok(goodsDiv.innerHTML.includes('Wine'));
      assert.equal(
        goodsDiv.innerHTML.includes('data-i18n="special_goods"'),
        false,
        'Goods Inventory must not render a Special Goods header',
      );
      assert.equal(goodsDiv.innerHTML.includes('Promethium'), false);
      assert.equal(goodsDiv.innerHTML.includes('Void Shard'), false);
      assert.equal(goodsDiv.innerHTML.includes('Crew'), false);

      // Also verify fallback path without resourceDefs excludes special goods
      resourcePkg.setResourceDefs([]);
      resourcePkg.renderGoodsPanel({ wine: 50, promethium: 260 }, true);
      assert.ok(goodsDiv.innerHTML.includes('Wine'));
      assert.equal(goodsDiv.innerHTML.includes('Promethium'), false);
      assert.equal(goodsDiv.innerHTML.includes('promethium'), false);
      assert.equal(
        goodsDiv.innerHTML.includes('data-i18n="special_goods"'),
        false,
      );
    },
  );

  await t.test(
    'fight resource updates keep goods hidden in GBG and allow them again in Main City',
    () => {
      const previousView = getCurrentView();
      try {
        resourcePkg.setShowOptions({ showGoods: true });
        resourcePkg.unlockGoodsPanel();
        setCurrentView('GBG');
        harvest({ wine: 80, stone: 90 });
        assert.ok(goodsDiv.innerHTML.includes('goodstable'));
        assert.equal(goodsDiv.style.display, 'none');
        setCurrentView('OWN_CITY');
        harvest({ wine: 85, stone: 95 });
        assert.equal(goodsDiv.style.display, '');
      } finally {
        setCurrentView(previousView);
      }
    },
  );
});
