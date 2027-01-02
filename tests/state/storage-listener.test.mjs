import assert from 'node:assert/strict';
import test from 'node:test';
import pkg from '../../src/js/state/storageListener.js';
import themeManager from '../../src/js/ui/themeManager.js';

const { handleStorageChange, handleReceiveStorage, initStorageListeners } = pkg;

test('initStorageListeners registers listener on browser.storage.onChanged', () => {
  let registeredListener = null;
  let removedListener = null;

  const mockBrowser = {
    storage: {
      onChanged: {
        addListener: (fn) => {
          registeredListener = fn;
        },
        removeListener: (fn) => {
          removedListener = fn;
        },
      },
    },
  };

  const listener = initStorageListeners({ browser: mockBrowser });
  assert.strictEqual(typeof registeredListener, 'function');
  assert.strictEqual(registeredListener, listener);

  // Calling initStorageListeners again replaces listener and cleans up previous
  const secondListener = initStorageListeners({ browser: mockBrowser });
  assert.strictEqual(removedListener, listener);
  assert.strictEqual(registeredListener, secondListener);
});

test('handleStorageChange applies world-scoped options for current world', () => {
  const calls = [];
  const deps = {
    storage: { getCurrentWorld: () => 'en1' },
    setOptions: (name, val) => calls.push(['setOptions', name, val]),
    applyCardVisibility: () => calls.push(['applyCardVisibility']),
    setDonationPercent: (val) => calls.push(['setDonationPercent', val]),
    setCurrentPercent: (val) => calls.push(['setCurrentPercent', val]),
    setDonationGoldPercent: (val) =>
      calls.push(['setDonationGoldPercent', val]),
    setCurrentGoldPercent: (val) => calls.push(['setCurrentGoldPercent', val]),
    setDonationSuffix: (val) => calls.push(['setDonationSuffix', val]),
    setTargetsTopic: (val) => calls.push(['setTargetsTopic', val]),
    setTargetText: (val) => calls.push(['setTargetText', val]),
    setUrl: (val) => calls.push(['setUrl', val]),
    setToolOptions: (val) => calls.push(['setToolOptions', val]),
    collapseOptions: (k, v) => calls.push(['collapseOptions', k, v]),
  };

  const changes = {
    'world:en1': {
      newValue: {
        showOptions: { showBonus: true },
        donation: {
          percent: 190,
          goldPercent: 125,
          suffix: 'arc',
          targets: 'p1',
          targetText: 'p1 target',
        },
        webhooks: { discord: 'https://discord.test' },
        toolOptions: { minSize: 100 },
        collapses: { collapseGBInfo: true },
      },
    },
  };

  handleStorageChange(changes, 'local', deps);

  assert.deepStrictEqual(calls, [
    ['setOptions', 'showOptions', { showBonus: true }],
    ['applyCardVisibility'],
    ['setDonationPercent', 190],
    ['setCurrentPercent', 190],
    ['setDonationGoldPercent', 125],
    ['setCurrentGoldPercent', 125],
    ['setDonationSuffix', 'arc'],
    ['setTargetsTopic', 'p1'],
    ['setTargetText', 'p1 target'],
    ['setUrl', { discord: 'https://discord.test' }],
    ['collapseOptions', 'collapseGBInfo', true],
  ]);
});

test('handleStorageChange ignores world-scoped changes for different worlds', () => {
  const calls = [];
  const deps = {
    storage: { getCurrentWorld: () => 'en1' },
    setOptions: (name, val) => calls.push(['setOptions', name, val]),
    applyCardVisibility: () => calls.push(['applyCardVisibility']),
  };

  const changes = {
    'world:de2': {
      newValue: {
        showOptions: { showBonus: true },
      },
    },
  };

  handleStorageChange(changes, 'local', deps);
  assert.strictEqual(calls.length, 0);
});

test('handleStorageChange handles legacy global settings', () => {
  const calls = [];
  const deps = {
    storage: { getCurrentWorld: () => 'en1' },
    setLanguage: (val) => calls.push(['setLanguage', val]),
    setTargetsTopic: (val) => calls.push(['setTargetsTopic', val]),
    setTargetText: (val) => calls.push(['setTargetText', val]),
    setToolOptions: (val) => calls.push(['setToolOptions', val]),
    setDonationPercent: (val) => calls.push(['setDonationPercent', val]),
    setCurrentPercent: (val) => calls.push(['setCurrentPercent', val]),
    setDonationGoldPercent: (val) =>
      calls.push(['setDonationGoldPercent', val]),
    setCurrentGoldPercent: (val) => calls.push(['setCurrentGoldPercent', val]),
    setDonationSuffix: (val) => calls.push(['setDonationSuffix', val]),
    setUrl: (val) => calls.push(['setUrl', val]),
  };

  const changes = {
    tool: { newValue: { language: 'fr' } },
    targets: { newValue: 'target_abc' },
    targetText: { newValue: 'text_xyz' },
    panelSizes: { newValue: { autoCollect: true } },
    donationPercent: { newValue: 195 },
    donationSuffix: { newValue: 'fp' },
    url: { newValue: 'https://hook.url' },
  };

  handleStorageChange(changes, 'local', deps);

  assert.deepStrictEqual(calls, [
    ['setLanguage', 'fr'],
    ['setTargetsTopic', 'target_abc'],
    ['setTargetText', 'text_xyz'],
    ['setToolOptions', { autoCollect: true }],
    ['setDonationPercent', 195],
    ['setCurrentPercent', 195],
    ['setDonationSuffix', 'fp'],
    ['setUrl', 'https://hook.url'],
  ]);
});

test('handleReceiveStorage updates storage cache and world configuration', () => {
  let cacheUpdated = null;
  const calls = [];

  const deps = {
    storage: {
      getCurrentWorld: () => 'en1',
      updateCache: (data) => {
        cacheUpdated = data;
      },
    },
    setOptions: (name, val) => calls.push(['setOptions', name, val]),
    applyCardVisibility: () => calls.push(['applyCardVisibility']),
    setDonationPercent: (val) => calls.push(['setDonationPercent', val]),
    setCurrentPercent: (val) => calls.push(['setCurrentPercent', val]),
  };

  const result = {
    'world:en1': {
      showOptions: { showBonus: true },
      donation: { percent: 185 },
    },
    // Top-level fallbacks should be skipped when world:en1 is present
    showOptions: { showBonus: false },
    donationPercent: 180,
  };

  handleReceiveStorage(result, deps);

  assert.deepStrictEqual(cacheUpdated, result);
  assert.deepStrictEqual(calls, [
    ['setOptions', 'showOptions', { showBonus: true }],
    ['applyCardVisibility'],
    ['setDonationPercent', 185],
    ['setCurrentPercent', 185],
  ]);
});

test('handleReceiveStorage applies legacy fallbacks when curWorldData is absent', () => {
  const calls = [];
  const deps = {
    storage: {
      getCurrentWorld: () => 'en1',
      updateCache: () => {},
    },
    setOptions: (name, val) => calls.push(['setOptions', name, val]),
    applyCardVisibility: () => calls.push(['applyCardVisibility']),
    setTargetsTopic: (val) => calls.push(['setTargetsTopic', val]),
    setTargetText: (val) => calls.push(['setTargetText', val]),
    setToolOptions: (val) => calls.push(['setToolOptions', val]),
    setDonationPercent: (val) => calls.push(['setDonationPercent', val]),
    setCurrentPercent: (val) => calls.push(['setCurrentPercent', val]),
    setDonationGoldPercent: (val) =>
      calls.push(['setDonationGoldPercent', val]),
    setCurrentGoldPercent: (val) => calls.push(['setCurrentGoldPercent', val]),
    setDonationSuffix: (val) => calls.push(['setDonationSuffix', val]),
    setUrl: (val) => calls.push(['setUrl', val]),
  };

  const result = {
    showOptions: { showBonus: true },
    targets: 'legacy_targets',
    targetText: 'legacy_text',
    panelSizes: { minSize: 80 },
    donationPercent: 192,
    donationSuffix: 'arc',
    url: 'https://legacy.url',
  };

  handleReceiveStorage(result, deps);

  assert.deepStrictEqual(calls, [
    ['setOptions', 'showOptions', { showBonus: true }],
    ['applyCardVisibility'],
    ['setTargetsTopic', 'legacy_targets'],
    ['setTargetText', 'legacy_text'],
    ['setToolOptions', { minSize: 80 }],
    ['setDonationPercent', 192],
    ['setCurrentPercent', 192],
    ['setDonationSuffix', 'arc'],
    ['setUrl', 'https://legacy.url'],
  ]);
});

test('handleReceiveStorage processes CityEntityDefs and resolves startup', () => {
  const calls = [];
  const initialPendingMsg = {
    responseData: { city_map: { entities: [{ id: 10 }] } },
  };
  let pendingMsg = initialPendingMsg;
  let lastMsg = null;

  const deps = {
    storage: { getCurrentWorld: () => 'en1', updateCache: () => {} },
    processMetadataData: (data) => calls.push(['processMetadataData', data]),
    setMetadataLoaded: (val) => calls.push(['setMetadataLoaded', val]),
    getPendingStartupMsg: () => pendingMsg,
    setPendingStartupMsg: (val) => {
      pendingMsg = val;
      calls.push(['setPendingStartupMsg', val]);
    },
    getLastStartupMsg: () => lastMsg,
    setLastStartupMsg: (val) => {
      lastMsg = val;
      calls.push(['setLastStartupMsg', val]);
    },
    startupService: (msg) => calls.push(['startupService', msg]),
    resolveMissingCityEntitiesFromMap: (entities) =>
      calls.push(['resolveMissingCityEntitiesFromMap', entities]),
    renderLiveCityStats: () => calls.push(['renderLiveCityStats']),
  };

  const result = {
    CityEntityDefs: { b_residential: { name: 'House' } },
  };

  handleReceiveStorage(result, deps);

  assert.deepStrictEqual(calls, [
    ['processMetadataData', { b_residential: { name: 'House' } }],
    ['setMetadataLoaded', true],
    ['setLastStartupMsg', initialPendingMsg],
    ['startupService', initialPendingMsg],
    ['setPendingStartupMsg', null],
    ['renderLiveCityStats'],
  ]);
});

test('handleReceiveStorage populates lookup caches and collapse options', () => {
  const buildingLookup = {};
  const allyDefs = {};
  const researchDefs = {};
  const militaryDefs = {};
  const metaIds = {};
  const playerNames = {};
  const collapseCalls = [];

  const deps = {
    storage: { getCurrentWorld: () => 'en1', updateCache: () => {} },
    BuildingEntityLookup: buildingLookup,
    AllyDefs: allyDefs,
    ResearchDefs: researchDefs,
    MilitaryDefs: militaryDefs,
    MetaIds: metaIds,
    playerNameCache: playerNames,
    collapseOptions: (k, v) => collapseCalls.push([k, v]),
  };

  const result = {
    'world:en1': {
      collapses: { collapse_card1: true },
    },
    BuildingEntityLookup: { B_1: 'Barracks' },
    AllyDefs: { A_1: 'Alexander' },
    ResearchDefs: { R_1: 'Wheel' },
    MilitaryDefs: { M_1: 'Spearman' },
    MetaIds: { ID_1: 'Metadata' },
    playerNameCache: { 101: 'PlayerOne' },
  };

  handleReceiveStorage(result, deps);

  assert.deepStrictEqual(collapseCalls, [['collapse_card1', true]]);
  assert.strictEqual(buildingLookup.B_1, 'Barracks');
  assert.strictEqual(allyDefs.A_1, 'Alexander');
  assert.strictEqual(researchDefs.R_1, 'Wheel');
  assert.strictEqual(militaryDefs.M_1, 'Spearman');
  assert.strictEqual(metaIds.ID_1, 'Metadata');
  assert.strictEqual(playerNames['101'], 'PlayerOne');
});

test('handleReceiveStorage re-processes lastStartupMsg when pendingStartupMsg is null', () => {
  const calls = [];
  const existingLastStartupMsg = {
    responseData: { city_map: { entities: [{ id: 42 }] } },
  };

  const deps = {
    storage: { getCurrentWorld: () => 'en1', updateCache: () => {} },
    processMetadataData: (data) => calls.push(['processMetadataData', data]),
    setMetadataLoaded: (val) => calls.push(['setMetadataLoaded', val]),
    getPendingStartupMsg: () => null,
    getLastStartupMsg: () => existingLastStartupMsg,
    setLastStartupMsg: (val) => calls.push(['setLastStartupMsg', val]),
    startupService: (msg) => calls.push(['startupService', msg]),
    resolveMissingCityEntitiesFromMap: (entities) =>
      calls.push(['resolveMissingCityEntitiesFromMap', entities]),
    renderLiveCityStats: () => calls.push(['renderLiveCityStats']),
  };

  const result = {
    CityEntityDefs: { b_blacksmith: { name: 'Blacksmith' } },
  };

  handleReceiveStorage(result, deps);

  assert.deepStrictEqual(calls, [
    ['processMetadataData', { b_blacksmith: { name: 'Blacksmith' } }],
    ['setMetadataLoaded', true],
    ['resolveMissingCityEntitiesFromMap', [{ id: 42 }]],
    ['setLastStartupMsg', existingLastStartupMsg],
    ['startupService', existingLastStartupMsg],
    ['renderLiveCityStats'],
  ]);
});

test('handleStorageChange processes CityEntityDefs and re-runs startupService', () => {
  const calls = [];
  const existingLastStartupMsg = {
    responseData: { city_map: { entities: [{ id: 99 }] } },
  };

  const deps = {
    processMetadataData: (data) => calls.push(['processMetadataData', data]),
    setMetadataLoaded: (val) => calls.push(['setMetadataLoaded', val]),
    getLastStartupMsg: () => existingLastStartupMsg,
    startupService: (msg) => calls.push(['startupService', msg]),
  };

  const changes = {
    CityEntityDefs: {
      newValue: { b_alchemist: { name: 'Alchemist' } },
    },
  };

  handleStorageChange(changes, 'local', deps);

  assert.deepStrictEqual(calls, [
    ['processMetadataData', { b_alchemist: { name: 'Alchemist' } }],
    ['setMetadataLoaded', true],
    ['startupService', existingLastStartupMsg],
  ]);
});

test('handleStorageChange and handleReceiveStorage handle invalid inputs without throwing', () => {
  assert.doesNotThrow(() => handleStorageChange(null, 'local'));
  assert.doesNotThrow(() => handleStorageChange(undefined, 'local'));
  assert.doesNotThrow(() => handleStorageChange({}, 'local'));
  assert.doesNotThrow(() => handleReceiveStorage(null));
  assert.doesNotThrow(() => handleReceiveStorage(undefined));
  assert.doesNotThrow(() => handleReceiveStorage({}));
});

test('handleReceiveStorage hydrates entities from metadata:cityEntities and re-processes startupService', () => {
  const calls = [];
  const initialPendingMsg = {
    responseData: { city_map: { entities: [{ id: 77 }] } },
  };

  const deps = {
    storage: { getCurrentWorld: () => 'en1', updateCache: () => {} },
    processMetadataData: (data) => calls.push(['processMetadataData', data]),
    setMetadataLoaded: (val) => calls.push(['setMetadataLoaded', val]),
    getPendingStartupMsg: () => initialPendingMsg,
    getLastStartupMsg: () => null,
    setLastStartupMsg: (msg) => calls.push(['setLastStartupMsg', msg]),
    setPendingStartupMsg: (msg) => calls.push(['setPendingStartupMsg', msg]),
    startupService: (msg) => calls.push(['startupService', msg]),
    renderLiveCityStats: () => calls.push(['renderLiveCityStats']),
  };

  const result = {
    'metadata:cityEntities': {
      version: 1,
      entries: {
        b_blacksmith: {
          fetchedAt: Date.now(),
          data: { id: 'b_blacksmith', name: 'Blacksmith' },
        },
      },
    },
  };

  handleReceiveStorage(result, deps);

  assert.deepStrictEqual(calls, [
    ['processMetadataData', [{ id: 'b_blacksmith', name: 'Blacksmith' }]],
    ['setMetadataLoaded', true],
    ['setLastStartupMsg', initialPendingMsg],
    ['startupService', initialPendingMsg],
    ['setPendingStartupMsg', null],
    ['renderLiveCityStats'],
  ]);
});

test('handleStorageChange processes metadata:cityEntities and re-runs startupService', () => {
  const calls = [];
  const existingLastStartupMsg = {
    responseData: { city_map: { entities: [{ id: 88 }] } },
  };

  const deps = {
    processMetadataData: (data) => calls.push(['processMetadataData', data]),
    setMetadataLoaded: (val) => calls.push(['setMetadataLoaded', val]),
    getLastStartupMsg: () => existingLastStartupMsg,
    startupService: (msg) => calls.push(['startupService', msg]),
  };

  const changes = {
    'metadata:cityEntities': {
      newValue: {
        version: 1,
        entries: {
          b_tannery: {
            fetchedAt: Date.now(),
            data: { id: 'b_tannery', name: 'Tannery' },
          },
        },
      },
    },
  };

  handleStorageChange(changes, 'local', deps);

  assert.deepStrictEqual(calls, [
    ['processMetadataData', [{ id: 'b_tannery', name: 'Tannery' }]],
    ['setMetadataLoaded', true],
    ['startupService', existingLastStartupMsg],
  ]);
});

test('handleStorageChange updates BuildingEntityLookup', () => {
  const lookup = {};
  const deps = {
    BuildingEntityLookup: lookup,
  };

  const changes = {
    BuildingEntityLookup: {
      newValue: {
        b_market: 'https://example.invalid/market.json',
      },
    },
  };

  handleStorageChange(changes, 'local', deps);

  assert.strictEqual(lookup.b_market, 'https://example.invalid/market.json');
});

test('handleReceiveStorage does not render citystats when no startup message is available', () => {
  const calls = [];
  const deps = {
    storage: { getCurrentWorld: () => 'en1', updateCache: () => {} },
    processMetadataData: (data) => calls.push(['processMetadataData', data]),
    setMetadataLoaded: (val) => calls.push(['setMetadataLoaded', val]),
    getPendingStartupMsg: () => null,
    getLastStartupMsg: () => null,
    renderLiveCityStats: () => calls.push(['renderLiveCityStats']),
  };

  const result = {
    'metadata:cityEntities': {
      version: 1,
      entries: {
        b_blacksmith: {
          fetchedAt: Date.now(),
          data: { id: 'b_blacksmith', name: 'Blacksmith' },
        },
      },
    },
  };

  handleReceiveStorage(result, deps);

  assert.deepStrictEqual(calls, [
    ['processMetadataData', [{ id: 'b_blacksmith', name: 'Blacksmith' }]],
    ['setMetadataLoaded', true],
  ]);
  assert.strictEqual(
    calls.some(([fn]) => fn === 'renderLiveCityStats'),
    false,
    'renderLiveCityStats should not be called when startup message is absent',
  );
});

test('handleStorageChange and handleReceiveStorage synchronize theme preference', () => {
  // Test handleReceiveStorage with theme: 'dark'
  handleReceiveStorage({
    'global:settings': { theme: 'dark' },
  });
  assert.strictEqual(themeManager.getTheme(), 'dark');
  assert.strictEqual(themeManager.isDarkMode(), true);

  // Test handleStorageChange with theme: 'light'
  handleStorageChange({
    'global:settings': {
      newValue: { theme: 'light' },
    },
  });
  assert.strictEqual(themeManager.getTheme(), 'light');
  assert.strictEqual(themeManager.isDarkMode(), false);

  // Reset to auto
  handleStorageChange({
    'global:settings': {
      newValue: { theme: 'auto' },
    },
  });
  assert.strictEqual(themeManager.getTheme(), 'auto');
});

test('initial settings hydration cannot restore debug mode or override an explicit toggle', async () => {
  const logger = await import('../../src/js/utils/logger.js');
  const deps = { storage: { updateCache() {}, getCurrentWorld: () => null } };
  logger.setDebugEnabled(false, { persist: false });
  handleReceiveStorage({ debugEnabled: true }, deps);
  assert.equal(logger.isDebugEnabled(), false);
  logger.setDebugEnabled(true, { persist: false });
  handleReceiveStorage({ debugEnabled: false }, deps);
  assert.equal(logger.isDebugEnabled(), true);
  logger.setDebugEnabled(false, { persist: false });
});

test('handleReceiveStorage debug log summarizes snapshot instead of retaining bulky metadata objects', async () => {
  const logger = await import('../../src/js/utils/logger.js');
  const origDebug = console.debug;
  const logged = [];
  console.debug = (...args) => logged.push(args);
  try {
    logger.setDebugEnabled(true, { persist: false });
    const bulkyEntities = {
      version: 1,
      entries: { b1: { data: { id: 'b1' } } },
    };
    const webhookToken = 'private-webhook-token-42';
    const bulkyLookup = { b1: 'https://example.invalid/b1' };
    handleReceiveStorage(
      {
        'world:en7': {
          webhooks: { discord: `https://secret.test/hook/${webhookToken}` },
        },
        'metadata:cityEntities:en7': bulkyEntities,
        'BuildingEntityLookup:en7': bulkyLookup,
      },
      { storage: { updateCache() {}, getCurrentWorld: () => 'en7' } },
    );

    assert.ok(
      logged.some((args) => args.includes('world:en7')),
      'expected a debug log for the redacted world',
    );
    for (const args of logged) {
      const serialized = JSON.stringify(args);
      assert.equal(
        serialized.includes(webhookToken),
        false,
        'webhook token must never appear in debug logs',
      );
      for (const arg of args) {
        if (arg && typeof arg === 'object') {
          assert.notEqual(arg['metadata:cityEntities:en7'], bulkyEntities);
          assert.notEqual(arg['BuildingEntityLookup:en7'], bulkyLookup);
        }
      }
    }
  } finally {
    console.debug = origDebug;
    logger.setDebugEnabled(false, { persist: false });
  }
});
