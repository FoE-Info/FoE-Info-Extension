import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import BigNumber from 'bignumber.js';

const require = createRequire(import.meta.url);
const {
  recalculateAidStatsBoosts,
} = require('../../src/js/calc/prod/aidStatsBoostCalculator.js');
const {
  formatGoodsDisplay,
  formatGoodsHTML,
} = require('../../src/js/ui/components/statFormatters.js');

test('goods half-up regression: fractional era totals display rounded half-up (aidStatsBoostCalculator)', async (t) => {
  await t.test(
    '3735.5 and 9076.5 fractional era totals half-up to integers (ROUND_HALF_UP)',
    () => {
      const aidStats = {
        max: {
          baseGoodsByEra: {
            FutureEra: new BigNumber('3735.5'),
            TomorrowEra: new BigNumber('9076.5'),
          },
          baseGoods: new BigNumber('12812'),
          baseBoostableGoods: new BigNumber(0),
          baseUnboostableGoods: new BigNumber('12812'),
          baseBoostableGoodsByEra: {},
        },
        current: {
          baseGoodsByEra: {
            FutureEra: new BigNumber('100.1'),
            TomorrowEra: new BigNumber('200.01'),
          },
          baseBoostableGoodsByEra: {},
          baseGoods: new BigNumber('300.11'),
          baseBoostableGoods: new BigNumber(0),
          baseUnboostableGoods: new BigNumber('300.11'),
        },
        diff: {},
      };

      const result = recalculateAidStatsBoosts(aidStats, { goods: 0 });

      // .5 must half-up
      assert.equal(result.max.goodsByEra.FutureEra.toString(), '3736');
      assert.equal(result.max.goodsByEra.TomorrowEra.toString(), '9077');
      // below-half stays down
      assert.equal(result.current.goodsByEra.FutureEra.toString(), '100');
      assert.equal(result.current.goodsByEra.TomorrowEra.toString(), '200');
      for (const v of Object.values(result.max.goodsByEra)) {
        assert.ok(
          v.isInteger(),
          `max era value ${v.toString()} should be integer`,
        );
      }
      for (const v of Object.values(result.current.goodsByEra)) {
        assert.ok(
          v.isInteger(),
          `current era value ${v.toString()} should be integer`,
        );
      }
      assert.ok(!result.max.goodsByEra.FutureEra.toString().includes('.'));
      assert.ok(!result.max.goodsByEra.TomorrowEra.toString().includes('.'));
    },
  );

  await t.test(
    'tiny fractions 0.1 and 0.01 half-up to 0 and below-half 100.4 to 100',
    () => {
      const aidStats = {
        max: {
          baseGoodsByEra: {
            BronzeAge: new BigNumber('0.1'),
            IronAge: new BigNumber('0.01'),
            ModernEra: new BigNumber('100.4'),
          },
          baseBoostableGoodsByEra: {},
          baseGoods: new BigNumber('100.51'),
          baseBoostableGoods: new BigNumber(0),
          baseUnboostableGoods: new BigNumber('100.51'),
        },
        current: {
          baseGoodsByEra: {
            BronzeAge: new BigNumber('0.001'),
            ContemporaryEra: new BigNumber('0.49'),
          },
          baseBoostableGoodsByEra: {},
          baseGoods: new BigNumber('0.491'),
          baseBoostableGoods: new BigNumber(0),
          baseUnboostableGoods: new BigNumber('0.491'),
        },
        diff: {},
      };
      const result = recalculateAidStatsBoosts(aidStats, { goods: 0 });
      assert.equal(result.max.goodsByEra.BronzeAge.toString(), '0');
      assert.equal(result.max.goodsByEra.IronAge.toString(), '0');
      assert.equal(result.max.goodsByEra.ModernEra.toString(), '100');
      assert.equal(result.current.goodsByEra.BronzeAge.toString(), '0');
      assert.equal(result.current.goodsByEra.ContemporaryEra.toString(), '0');
    },
  );

  await t.test('total without era map fractional is half-up', () => {
    const aidStats = {
      max: {
        baseGoods: new BigNumber('9076.5'),
        baseBoostableGoods: new BigNumber('9076.5'),
        baseUnboostableGoods: new BigNumber(0),
      },
      current: {
        baseGoods: new BigNumber('3735.1'),
        baseBoostableGoods: new BigNumber('3735.1'),
        baseUnboostableGoods: new BigNumber(0),
      },
      diff: {},
    };
    const result = recalculateAidStatsBoosts(aidStats, { goods: 0 });
    assert.equal(result.max.goods.toString(), '9077');
    assert.equal(result.current.goods.toString(), '3735');
    assert.ok(result.max.goods.isInteger());
    assert.ok(result.current.goods.isInteger());
  });

  await t.test('100.4 below-half does not round up', () => {
    const aidStats = {
      max: {
        baseGoodsByEra: { FutureEra: new BigNumber('100.4') },
        baseBoostableGoodsByEra: {},
        baseGoods: new BigNumber('100.4'),
        baseBoostableGoods: new BigNumber(0),
        baseUnboostableGoods: new BigNumber('100.4'),
      },
      current: {
        baseGoodsByEra: { FutureEra: new BigNumber('100.5') },
        baseBoostableGoodsByEra: {},
        baseGoods: new BigNumber('100.5'),
        baseBoostableGoods: new BigNumber(0),
        baseUnboostableGoods: new BigNumber('100.5'),
      },
      diff: {},
    };
    const result = recalculateAidStatsBoosts(aidStats, { goods: 0 });
    assert.equal(result.max.goodsByEra.FutureEra.toString(), '100');
    assert.equal(result.current.goodsByEra.FutureEra.toString(), '101');
  });
});

test('goods half-up regression: displayed rows sum to displayed net (aggregation invariant)', async (t) => {
  await t.test('max goods equals sum of max goodsByEra after half-up', () => {
    const aidStats = {
      max: {
        baseGoodsByEra: {
          EraA: new BigNumber('100.5'),
          EraB: new BigNumber('200.5'),
          EraC: new BigNumber('0.1'),
        },
        baseBoostableGoodsByEra: {},
        baseGoods: new BigNumber('300'),
        baseBoostableGoods: new BigNumber(0),
        baseUnboostableGoods: new BigNumber('300'),
      },
      current: {
        baseGoodsByEra: {
          EraA: new BigNumber('50.2'),
          EraB: new BigNumber('75.9'),
        },
        baseBoostableGoodsByEra: {},
        baseGoods: new BigNumber('126.1'),
        baseBoostableGoods: new BigNumber(0),
        baseUnboostableGoods: new BigNumber('126.1'),
      },
      diff: {},
    };
    const result = recalculateAidStatsBoosts(aidStats, { goods: 0 });
    const maxSum = Object.values(result.max.goodsByEra).reduce(
      (a, v) => a.plus(v),
      new BigNumber(0),
    );
    const curSum = Object.values(result.current.goodsByEra).reduce(
      (a, v) => a.plus(v),
      new BigNumber(0),
    );
    assert.equal(result.max.goods.toString(), maxSum.toString());
    assert.equal(result.current.goods.toString(), curSum.toString());
    // 101 + 201 + 0 = 302
    assert.equal(result.max.goods.toString(), '302');
    // 50 + 76 = 126
    assert.equal(result.current.goods.toString(), '126');
    assert.equal(result.diff.goods.toString(), '176');
    assert.ok(result.diff.goods.isInteger());
  });

  await t.test('fractional boost still keeps invariant with half-up', () => {
    const aidStats = {
      max: {
        baseGoodsByEra: {
          FutureEra: new BigNumber('100.5'),
        },
        baseBoostableGoodsByEra: {
          FutureEra: new BigNumber('100.5'),
        },
        baseGoods: new BigNumber('100.5'),
        baseBoostableGoods: new BigNumber('100.5'),
        baseUnboostableGoods: new BigNumber(0),
      },
      current: {
        baseGoodsByEra: {
          FutureEra: new BigNumber('50.25'),
        },
        baseBoostableGoodsByEra: {
          FutureEra: new BigNumber('50.25'),
        },
        baseGoods: new BigNumber('50.25'),
        baseBoostableGoods: new BigNumber('50.25'),
        baseUnboostableGoods: new BigNumber(0),
      },
      diff: {},
    };
    const result = recalculateAidStatsBoosts(aidStats, { goods: 10 });
    // 100.5*10% =10.05 -> half-up 10 -> raw 110.5 -> half-up 111
    // 50.25*10% =5.025 -> half-up 5 -> raw 55.25 -> half-up 55
    assert.ok(result.max.goodsByEra.FutureEra.isInteger());
    assert.ok(result.current.goodsByEra.FutureEra.isInteger());
    const maxSum = Object.values(result.max.goodsByEra).reduce(
      (a, v) => a.plus(v),
      new BigNumber(0),
    );
    assert.equal(result.max.goods.toString(), maxSum.toString());
    assert.equal(
      result.current.goods.toString(),
      result.current.goodsByEra.FutureEra.toString(),
    );
  });
});

test('goods half-up regression: statFormatters whole-number half-up display', async (t) => {
  await t.test(
    'formatGoodsDisplay half-up fractional era amounts (3735.5 -> 3736)',
    () => {
      const html = formatGoodsDisplay(
        { goods: { byEra: { FutureEra: new BigNumber('3735.5') } } },
        {},
      );
      assert.ok(
        html.includes('3.7k') ||
          html.includes('3736') ||
          html.includes('3,736'),
        `got ${html}`,
      );
      assert.ok(
        !html.includes('3735.5'),
        `should not contain fractional, got ${html}`,
      );
      const exactHtml = formatGoodsHTML(
        { goods: { byEra: { FutureEra: new BigNumber('3735.5') } } },
        {},
        'test',
        true,
      );
      assert.ok(
        exactHtml.includes('3,736') || exactHtml.includes('3736'),
        `exact got ${exactHtml}`,
      );
      assert.ok(!exactHtml.includes('3735.5'));
    },
  );

  await t.test(
    'formatGoodsDisplay half-up below-half stays down (100.1 -> 100)',
    () => {
      const byEra = {
        FutureEra: new BigNumber('100.1'),
        TomorrowEra: new BigNumber('200.01'),
        ModernEra: new BigNumber('100.4'),
      };
      const display = formatGoodsDisplay({ goods: { byEra } }, {});
      // half-up: 100.1->100, 200.01->200, 100.4->100
      assert.ok(display.includes('100'), `expected 100 in ${display}`);
      assert.ok(display.includes('200'), `expected 200 in ${display}`);
      assert.ok(!display.includes('101'));
      assert.ok(!display.includes('100.1'));
      assert.ok(!display.includes('200.01'));
    },
  );

  await t.test(
    'formatGoodsHTML half-up fractional era amounts with exact formatting',
    () => {
      const stats = {
        goods: { byEra: { FutureEra: new BigNumber('9076.5') } },
      };
      const html = formatGoodsHTML(stats, {}, 'test', true);
      assert.ok(html.includes('9,077') || html.includes('9077'), `got ${html}`);
      assert.ok(!html.includes('9076.5'));
    },
  );

  await t.test(
    'formatGoodsHTML total fallback half-up fractional total',
    () => {
      const stats = { goods: { total: new BigNumber('9076.5') } };
      const html = formatGoodsHTML(stats, {}, 'test', true);
      assert.ok(html.includes('9,077') || html.includes('9077'), `got ${html}`);
      assert.ok(!html.includes('9076.5'));
    },
  );

  await t.test('formatGoodsHTML below-half does not round up', () => {
    const stats = { goods: { byEra: { FutureEra: new BigNumber('100.4') } } };
    const html = formatGoodsHTML(stats, {}, 'test', true);
    assert.ok(html.includes('100'), `got ${html}`);
    assert.ok(!html.includes('101'));
  });

  await t.test(
    'displayed rows logic: formatter half-up keeps sum invariant when fed half-up aidStats',
    () => {
      const aidStats = {
        max: {
          baseGoodsByEra: {
            FutureEra: new BigNumber('10.1'),
            TomorrowEra: new BigNumber('20.1'),
          },
          baseBoostableGoodsByEra: {},
          baseGoods: new BigNumber('30.2'),
          baseBoostableGoods: new BigNumber(0),
          baseUnboostableGoods: new BigNumber('30.2'),
        },
        current: {
          baseGoodsByEra: { FutureEra: new BigNumber('5.1') },
          baseBoostableGoodsByEra: {},
          baseGoods: new BigNumber('5.1'),
          baseBoostableGoods: new BigNumber(0),
          baseUnboostableGoods: new BigNumber('5.1'),
        },
        diff: {},
      };
      const result = recalculateAidStatsBoosts(aidStats, { goods: 0 });
      const maxDisplay = formatGoodsDisplay(
        { goods: { byEra: result.max.goodsByEra } },
        {},
      );
      // half-up: 10.1->10, 20.1->20
      assert.ok(maxDisplay.includes('10'));
      assert.ok(maxDisplay.includes('20'));
      const sum = Object.values(result.max.goodsByEra).reduce(
        (a, v) => a.plus(v),
        new BigNumber(0),
      );
      assert.equal(result.max.goods.toString(), sum.toString());
      assert.equal(result.max.goods.toString(), '30');
    },
  );
});
