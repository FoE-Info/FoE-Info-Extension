import assert from 'node:assert/strict';
import test from 'node:test';
import {
  hydrateCityEntitiesFromChange,
  hydrateCityEntitiesFromSnapshot,
  hydrateLookupDefinitions,
} from '../../src/js/state/storageMetadataHydrator.js';

test('hydrateLookupDefinitions populates lookup maps and notifies stores', () => {
  assert.strictEqual(hydrateLookupDefinitions('Any', null), false);
  assert.strictEqual(hydrateLookupDefinitions('Any', undefined), false);
  assert.strictEqual(hydrateLookupDefinitions('unknownKey', {}), false);

  const registeredUrls = [];
  const mockMetadataStore = {
    registerLookupUrl: (id, url) => registeredUrls.push([id, url]),
  };

  const buildingLookup = {};
  const allyDefs = {};
  const researchDefs = {};
  const militaryDefs = {};
  const metaIds = {};
  const playerNames = {};
  let resourceDefsVal = null;

  const deps = {
    setResourceDefs: (v) => {
      resourceDefsVal = v;
    },
    BuildingEntityLookup: buildingLookup,
    AllyDefs: allyDefs,
    ResearchDefs: researchDefs,
    MilitaryDefs: militaryDefs,
    MetaIds: metaIds,
    playerNameCache: playerNames,
    deletedPlayerIds: {},
  };

  assert.strictEqual(
    hydrateLookupDefinitions(
      'ResourceDefs',
      { money: 'Coins' },
      deps,
      mockMetadataStore,
    ),
    true,
  );
  assert.deepStrictEqual(resourceDefsVal, { money: 'Coins' });

  assert.strictEqual(
    hydrateLookupDefinitions(
      'BuildingEntityLookup',
      { B1: 'https://cdn/b1.json' },
      deps,
      mockMetadataStore,
    ),
    true,
  );
  assert.strictEqual(buildingLookup.B1, 'https://cdn/b1.json');
  assert.deepStrictEqual(registeredUrls, [['B1', 'https://cdn/b1.json']]);

  assert.strictEqual(
    hydrateLookupDefinitions('AllyDefs', { A1: { name: 'Ally' } }, deps),
    true,
  );
  assert.deepStrictEqual(allyDefs.A1, { name: 'Ally' });

  assert.strictEqual(
    hydrateLookupDefinitions('ResearchDefs', { R1: { name: 'Tech' } }, deps),
    true,
  );
  assert.deepStrictEqual(researchDefs.R1, { name: 'Tech' });

  assert.strictEqual(
    hydrateLookupDefinitions('MilitaryDefs', { M1: { name: 'Unit' } }, deps),
    true,
  );
  assert.deepStrictEqual(militaryDefs.M1, { name: 'Unit' });

  assert.strictEqual(
    hydrateLookupDefinitions('MetaIds', { ID1: 123 }, deps),
    true,
  );
  assert.deepStrictEqual(metaIds.ID1, 123);

  assert.strictEqual(
    hydrateLookupDefinitions('playerNameCache', { 99: 'Player' }, deps),
    true,
  );
  assert.deepStrictEqual(playerNames['99'], 'Player');

  assert.strictEqual(
    hydrateLookupDefinitions(
      'deletedPlayerIds',
      { 100: 1_700_000_000_000 },
      deps,
    ),
    true,
  );
  assert.deepStrictEqual(deps.deletedPlayerIds, { 100: 1_700_000_000_000 });
});

test('hydrateCityEntitiesFromSnapshot safely handles empty or non-entity results', () => {
  const calls = [];
  const deps = {
    processMetadataData: () => calls.push('processMetadataData'),
    setMetadataLoaded: () => calls.push('setMetadataLoaded'),
  };

  hydrateCityEntitiesFromSnapshot(null, deps);
  hydrateCityEntitiesFromSnapshot(undefined, deps);
  hydrateCityEntitiesFromSnapshot({}, deps);
  hydrateCityEntitiesFromSnapshot({ unrelated: 123 }, deps);

  assert.strictEqual(calls.length, 0);
});

test('hydrateCityEntitiesFromSnapshot processes persistent entities and startup pipeline', () => {
  const calls = [];
  const initialPendingMsg = {
    responseData: { city_map: { entities: [{ id: 'm1' }] } },
  };
  let pendingMsg = initialPendingMsg;
  let lastMsg = null;

  const deps = {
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

  const snapshot = {
    CityEntityDefs: { b1: { id: 'b1', name: 'Tent' } },
    'metadata:cityEntities': {
      version: 1,
      entries: {
        b2: {
          fetchedAt: Date.now(),
          data: { id: 'b2', name: 'Hut' },
        },
      },
    },
  };

  hydrateCityEntitiesFromSnapshot(snapshot, deps);

  assert.deepStrictEqual(calls, [
    ['processMetadataData', { b1: { id: 'b1', name: 'Tent' } }],
    ['processMetadataData', [{ id: 'b2', name: 'Hut' }]],
    ['setMetadataLoaded', true],
    ['setLastStartupMsg', initialPendingMsg],
    ['startupService', initialPendingMsg],
    ['setPendingStartupMsg', null],
    ['renderLiveCityStats'],
  ]);
});

test('hydrateCityEntitiesFromChange handles CityEntityDefs and metadata:cityEntities', () => {
  const calls = [];
  const mockStartupMsg = { id: 'startup_1' };

  const deps = {
    processMetadataData: (data) => calls.push(['processMetadataData', data]),
    setMetadataLoaded: (val) => calls.push(['setMetadataLoaded', val]),
    getLastStartupMsg: () => mockStartupMsg,
    startupService: (msg) => calls.push(['startupService', msg]),
  };

  assert.strictEqual(
    hydrateCityEntitiesFromChange('unrelatedKey', {}, deps),
    false,
  );

  assert.strictEqual(
    hydrateCityEntitiesFromChange(
      'CityEntityDefs',
      { b_armory: { name: 'Armory' } },
      deps,
    ),
    true,
  );
  assert.deepStrictEqual(calls, [
    ['processMetadataData', { b_armory: { name: 'Armory' } }],
    ['setMetadataLoaded', true],
    ['startupService', mockStartupMsg],
  ]);

  calls.length = 0;

  assert.strictEqual(
    hydrateCityEntitiesFromChange(
      'metadata:cityEntities',
      {
        version: 1,
        entries: {
          b_stable: {
            fetchedAt: Date.now(),
            data: { id: 'b_stable', name: 'Stable' },
          },
        },
      },
      deps,
    ),
    true,
  );
  assert.deepStrictEqual(calls, [
    ['processMetadataData', [{ id: 'b_stable', name: 'Stable' }]],
    ['setMetadataLoaded', true],
    ['startupService', mockStartupMsg],
  ]);
});

test('snapshot and change hydration agree on mixed cache entries and the seven-day boundary', (t) => {
  const now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const limit = now - 7 * 86400000;
  const entries = Object.fromEntries(
    [limit, limit - 1, undefined, now + 1, String(now), now].map(
      (fetchedAt, id) => [id, { fetchedAt, data: { id } }],
    ),
  );
  const key = 'metadata:cityEntities';
  const cache = { version: 1, entries };
  const calls = [];
  const deps = { processMetadataData: (data) => calls.push(data) };
  hydrateCityEntitiesFromSnapshot({ [key]: cache }, deps);
  hydrateCityEntitiesFromChange(key, cache, deps);
  const valid = [{ id: 0 }, { id: 5 }];
  assert.deepEqual(calls, [valid, valid]);
});

test('an unusable cache releases pending startup without ingesting invalid data', () => {
  const msg = { requestId: 1 };
  const calls = [];
  hydrateCityEntitiesFromSnapshot(
    {
      'metadata:cityEntities': {
        version: 1,
        entries: { missing: { data: { id: 'missing' } } },
      },
    },
    {
      getPendingStartupMsg: () => msg,
      processMetadataData: assert.fail,
      startupService: (value) => calls.push(value),
      setPendingStartupMsg: (value) => calls.push(value),
    },
  );
  assert.deepEqual(calls, [msg, null]);
});

for (const [reason, version, age] of [
  ['expired', 1, 7 * 86400000 + 1],
  ['incompatible', 2, 0],
]) {
  test(`${reason} cache alone cannot signal readiness or replay startup`, () => {
    const key = 'metadata:cityEntities';
    const cache = {
      version,
      entries: {
        sample: { fetchedAt: Date.now() - age, data: { id: 'sample' } },
      },
    };
    const deps = {
      getLastStartupMsg: () => ({ requestId: 1 }),
      processMetadataData: assert.fail,
      setMetadataLoaded: assert.fail,
      startupService: assert.fail,
      renderLiveCityStats: assert.fail,
    };
    hydrateCityEntitiesFromSnapshot({ [key]: cache }, deps);
    assert.equal(hydrateCityEntitiesFromChange(key, cache, deps), true);
  });
}
