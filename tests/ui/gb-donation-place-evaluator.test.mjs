import assert from 'node:assert/strict';
import test from 'node:test';
import BigNumber from 'bignumber.js';
import {
  evaluateGbDonationPlaces,
  getDonations,
  getDonations_new,
  getSafe,
} from '../../src/js/ui/gbDonationPanel.js';

test('gbDonationPlaceEvaluator Suite', async (t) => {
  const dummyTables = {
    calcPlaceValues: () => ({
      remaining: 1500,
      donation: new BigNumber(100),
      rewardFP: new BigNumber(120),
      profit: 20,
      percent: new BigNumber(20),
      donateCustom: new BigNumber(100),
      profitNum: 20,
      outcome: 'profit',
    }),
    gbTabSafe: () => '<tr class="tab-safe"></tr>',
    gbTabNotSafe: () => '<tr class="tab-notsafe"></tr>',
    gbTabEmpty: () => '<tr class="tab-empty"></tr>',
  };

  await t.test(
    'evaluates first passable place and generates outcome HTML',
    () => {
      const result = evaluateGbDonationPlaces({
        GBselected: {
          name: 'The Arc',
          total: 2000,
          current: 500,
          connected: true,
        },
        Top: [0, 0, 0, 0, 0, 0],
        GBrewards: [500, 250, 100, 50, 10],
        currentPercent: 190,
        City: { ArcBonus: 90 },
        PlayerName: 'Hero',
        MyInfo: { name: 'Hero' },
        isGbLocked: false,
        depTables: dummyTables,
        calcPlaceValues: dummyTables.calcPlaceValues,
        isPlacePassableFn: () => true,
        getSafe: () => ({
          safe: [true, false, false, false, false],
          donateSuggest: [new BigNumber(950), new BigNumber(475), 0, 0, 0],
        }),
        getFriendlyDonation: () => '<span class="friendly">Friendly</span>',
        getDonations: () => ' P1(950)',
        ownerSafeAddFn: () => 10,
        BN: BigNumber,
      });

      assert.equal(result.foundPlace, true);
      assert.ok(
        /1st\s+(?:<span data-i18n="place">)?Place/.test(result.olddonationHTML),
        'header must read "1st Place" (Place now wrapped in a data-i18n span)',
      );
      assert.ok(result.olddonationHTML.includes('Friendly'));
      assert.ok(result.olddonationHTML.includes('10FP'));
      assert.ok(result.newdonationHTML.includes('tab-safe'));
      assert.ok(result.copyText.includes('P1(950)'));
    },
  );

  await t.test('handles empty / no passable places', () => {
    const result = evaluateGbDonationPlaces({
      GBselected: {
        name: 'The Arc',
        total: 2000,
        current: 500,
        connected: true,
      },
      Top: [1000, 500, 300, 100, 50, 0],
      GBrewards: [500, 250, 100, 50, 10],
      currentPercent: 190,
      City: { ArcBonus: 90 },
      PlayerName: 'Hero',
      MyInfo: { name: 'Hero' },
      isGbLocked: false,
      depTables: dummyTables,
      calcPlaceValues: dummyTables.calcPlaceValues,
      isPlacePassableFn: () => false,
      getSafe: () => ({ safe: [], donateSuggest: [] }),
      getFriendlyDonation: () => '',
      getDonations: () => '',
      ownerSafeAddFn: () => 0,
      BN: BigNumber,
    });

    assert.equal(result.foundPlace, false);
    assert.equal(result.copyText, '');
    assert.ok(result.newdonationHTML.includes('tab-empty'));
  });

  await t.test('uses the gold boost for reward calculations', () => {
    let captured;
    evaluateGbDonationPlaces({
      GBselected: { currentTier: { value: 'gold' } },
      City: { ArcBonus: 98, ArcBonusGold: 18 },
      currentPercent: 120,
      evaluatePlaces: (options) => {
        captured = options;
        return { foundPlace: false, safe: [], donateSuggest: [] };
      },
      depTables: dummyTables,
    });
    assert.equal(captured.arcBonus, 18);
    assert.equal(captured.currentPercent, 120);
  });

  await t.test('evaluates and displays the seventh gold reward place', () => {
    const result = evaluateGbDonationPlaces({
      GBselected: { currentTier: { value: 'gold' }, total: 80, current: 0 },
      Top: [100, 100, 100, 100, 100, 100, 0, 0],
      GBrewards: [100, 90, 80, 70, 60, 50, 40],
      currentPercent: 120,
      City: { ArcBonusGold: 18 },
      isPlacePassableFn: (remaining, invested) => invested < remaining,
    });
    assert.equal(result.foundPlace, true);
    assert.match(result.olddonationHTML, /7th.*Place/);
    assert.match(result.olddonationHTML, /1\.2: 48FP/);
    assert.match(result.olddonationHTML, /47FP/);
    assert.match(result.copyText, /P7\(48\)/);
    assert.match(result.newdonationHTML, /7th/);
  });

  await t.test(
    'omits copy positions that exceed the remaining level cost',
    () => {
      const params = {
        GBrewards: [286, 143, 48, 12, 2],
        currentPercent: 190,
        remaining: 76,
      };
      const over = getSafe(params);
      assert.equal(getDonations(over), '');
      assert.equal(getDonations_new(1, over.safe, over.donateSuggest), '');
      const exact = getSafe({ ...params, remaining: 543 });
      assert.equal(
        getDonations_new(1, exact.safe, exact.donateSuggest).trim(),
        'P1(543)',
      );
      assert.doesNotMatch(getDonations(exact), /P2/);
    },
  );

  await t.test('evaluates the sixth gold reward place', () => {
    const result = evaluateGbDonationPlaces({
      GBselected: { currentTier: { value: 'gold' }, total: 108, current: 0 },
      Top: [110, 110, 110, 110, 110, 0, 0, 0],
      GBrewards: [100, 90, 80, 70, 60, 50, 40],
      currentPercent: 120,
      City: { ArcBonusGold: 18 },
      isPlacePassableFn: (remaining, invested) => invested < remaining,
    });
    assert.match(result.olddonationHTML, /6th.*Place/);
    assert.match(result.olddonationHTML, /1\.2: 60FP/);
    assert.match(result.olddonationHTML, /59FP/);
    assert.match(result.copyText, /P6\(60\)/);
    assert.match(result.copyText, /P7\(48\)/);
  });

  await t.test(
    'checks eighth-place competition when evaluating gold P7',
    () => {
      const params = {
        GBselected: { currentTier: { value: 'gold' } },
        place: 7,
        GBrewards: [100, 90, 80, 70, 60, 50, 40],
        currentPercent: 120,
        remaining: 80,
        Top: [100, 100, 100, 100, 100, 100, 0, 30],
      };
      const blocked = getSafe(params);
      assert.equal(blocked.donateSuggest[6].toNumber(), 48);
      assert.equal(blocked.safe[6], false);
      params.Top[7] = 10;
      assert.equal(getSafe(params).safe[6], true);
    },
  );

  await t.test('includes gold P6 and P7 in both copy formats', () => {
    const safe = [false, false, false, false, false, true, true];
    const donateSuggest = [120, 108, 96, 84, 72, 60, 48];
    const classic = getDonations({ place: 6, safe, donateSuggest });
    const table = getDonations_new(6, safe, donateSuggest);
    for (const text of [classic, table]) {
      assert.match(text, /P6\(60\)/);
      assert.match(text, /P7\(48\)/);
    }
  });
});
