import assert from 'node:assert/strict';
import test from 'node:test';
import { getCityEntityDef } from '../../src/js/fn/helper.mjs';
import metadata from '../../src/js/msg/MetadataService.js';
import { scheduleStartupRender } from '../../src/js/msg/StartupService.js';
import { MessageDispatcher } from '../../src/js/protocol/MessageDispatcher.js';
import { metadataStore } from '../../src/js/state/MetadataStore.js';
import {
  handleReceiveStorage,
  handleStorageChange,
} from '../../src/js/state/storageListener.js';

function fixture(t, id) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const dispatcher = new MessageDispatcher();
  metadata.register(dispatcher);
  const identifier = 'building_entity_' + id;
  const url = (key, revision) =>
    'https://example.invalid/metadata?id=' + key + '-' + revision.repeat(40);
  const entity = (revision) => ({
    id,
    asset_id: id + '_asset',
    name: 'Synthetic',
    entity_levels: [{ id: id + '_level', name: revision }],
  });
  async function send(key, revision, body) {
    const result = await dispatcher.dispatchRaw(
      url(key, revision),
      JSON.stringify(body),
    );
    assert.equal(result.handled, true);
  }
  async function lookup(revision) {
    const next = url(identifier, revision);
    await send('building_entity_lookup', revision, [{ identifier, url: next }]);
    assert.equal(metadataStore.getLookupUrl(id), next);
    assert.equal(metadataStore.getLookupUrl(identifier), next);
    return next;
  }
  function check(revision) {
    for (const key of [id, identifier, id + '_asset']) {
      assert.equal(getCityEntityDef(key)?.entity_levels[0].name, revision);
      assert.equal(
        metadataStore.getEntity(key)?.entity_levels[0].name,
        revision,
      );
    }
    assert.equal(getCityEntityDef(id + '_level')?.name, revision);
  }
  function startup(render, resolveMissingCityEntities) {
    scheduleStartupRender({
      msg: {
        responseData: { city_map: { entities: [{ cityentity_id: id }] } },
      },
      getCityEntityDef,
      resolveMissingCityEntities,
      onResolved: render,
      renderLiveCityStats: render,
    });
  }
  return {
    lookup,
    entity,
    check,
    startup,
    deliver: (revision) => send(identifier, revision, entity(revision)),
  };
}

test('a newer lookup revision triggers startup resolution for a stale in-memory definition', async (t) => {
  const f = fixture(t, 'synthetic_direct');
  await f.lookup('a');
  await f.deliver('a');
  await f.lookup('b');
  const requested = [];
  const renders = [];
  f.startup(
    () => {
      renders.push(getCityEntityDef('synthetic_direct')?.entity_levels[0].name);
    },
    (ids, done) => {
      requested.push(ids);
      return f.deliver('b').then(done);
    },
  );
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(requested, [['synthetic_direct']]);
  f.check('b');
  assert.deepEqual(renders, ['b']);
});

test('a pending resolver download cannot overwrite a newer direct definition before startup renders', async (t) => {
  const id = 'synthetic_pending';
  const f = fixture(t, id);
  const previous = globalThis.chrome;
  const disk = {};
  globalThis.chrome = {
    storage: {
      local: {
        get: async () => ({}),
        set: async (value) => Object.assign(disk, structuredClone(value)),
      },
    },
  };
  t.after(() => {
    if (previous === undefined) delete globalThis.chrome;
    else globalThis.chrome = previous;
  });
  const oldUrl = await f.lookup('a');
  const started = Promise.withResolvers();
  const response = Promise.withResolvers();
  t.mock.method(globalThis, 'fetch', (url) => {
    started.resolve(url);
    return response.promise;
  });
  let pending;
  const renders = [];
  f.startup(
    () => renders.push(getCityEntityDef(id)?.entity_levels[0].name),
    (ids, done) => {
      pending = metadata.resolveMissingCityEntities(ids, done);
      return pending;
    },
  );
  assert.equal(await started.promise, oldUrl);
  const newUrl = await f.lookup('b');
  await f.deliver('b');
  f.check('b');
  assert.deepEqual(renders, []);
  response.resolve({ ok: true, json: async () => f.entity('a') });
  await pending;
  assert.equal(metadataStore.getLookupUrl(id), newUrl);
  f.check('b');
  assert.equal(disk['metadata:cityEntities'], undefined);
  assert.deepEqual(renders, ['b']);
});

test('a late direct body cannot replace the current definition', async (t) => {
  const id = 'synthetic_reordered';
  const f = fixture(t, id);
  await f.lookup('a');
  const current = await f.lookup('b');
  await f.deliver('b');
  f.check('b');
  await f.deliver('a');
  assert.equal(metadataStore.getLookupUrl(id), current);
  f.check('b');
  f.startup(() => f.check('b'), assert.fail);
});

test('a future body waits for its lookup even across a second mismatch', async (t) => {
  const f = fixture(t, 'synthetic_future');
  await f.lookup('a');
  await f.deliver('a');
  await f.deliver('b');
  f.check('a');
  await f.deliver('c');
  f.check('a');
  await f.lookup('b');
  f.check('b');
  await f.lookup('c');
  f.check('c');
});

test('the first live lookup reconciles competing bodies received before it', async (t) => {
  const f = fixture(t, 'synthetic_early');
  await f.deliver('b');
  f.check('b');
  await f.deliver('a');
  await f.lookup('b');
  f.check('b');
});

test('one direct definition reaches both registered handlers but publishes one entity change', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const dispatcher = new MessageDispatcher();
  const direct = t.mock.fn(metadata.processMetadataData);
  const entry = t.mock.fn(metadata.processMetadataEntry);
  metadata.register(dispatcher, {
    processMetadataData: direct,
    processMetadataEntry: entry,
  });
  const id = 'synthetic_routes';
  const changes = [];
  t.after(
    metadataStore.subscribe((event) => {
      if (event?.type === 'entity' && event.id === id) changes.push(event.id);
    }),
  );
  const suffix = 'a'.repeat(40);
  await dispatcher.dispatchRaw(
    'https://example.invalid/metadata?id=building_entity_' + id + '-' + suffix,
    JSON.stringify({ id, name: 'Synthetic' }),
  );
  assert.equal(direct.mock.callCount(), 1);
  assert.equal(entry.mock.callCount(), 1);
  assert.equal(direct.mock.calls[0].arguments[1].metaHash, suffix);
  assert.equal(entry.mock.calls[0].arguments[0].metaHash, suffix);
  assert.deepEqual(changes, [id]);
});

// Storage hydration is a separate entry point from resolver cache reads.
for (const source of ['snapshot', 'change']) {
  for (const invalid of ['expired', 'incompatible']) {
    test(`${source} hydration rejects an ${invalid} cache entry over a direct definition`, async (t) => {
      const id = 'synthetic_' + source + '_' + invalid;
      const f = fixture(t, id);
      await f.lookup('b');
      await f.deliver('b');
      f.check('b');
      const cache = {
        version: invalid === 'expired' ? 1 : 2,
        entries: {
          [id]: {
            fetchedAt:
              invalid === 'expired' ? Date.now() - 8 * 86400000 : Date.now(),
            data: f.entity('a'),
          },
        },
      };
      const deps = {
        processMetadataData: metadata.processMetadataData,
        storage: {},
      };
      const key = 'metadata:cityEntities';
      if (source === 'snapshot') handleReceiveStorage({ [key]: cache }, deps);
      else handleStorageChange({ [key]: { newValue: cache } }, 'local', deps);
      f.check('b');
      const rendered = [];
      f.startup(
        () => rendered.push(getCityEntityDef(id)?.entity_levels[0].name),
        assert.fail,
      );
      assert.deepEqual(rendered, ['b']);
    });
  }
}

test('a delayed synthetic lookup cannot replay over the next direct lookup', async (t) => {
  const id = 'synthetic_overlap';
  const f = fixture(t, id);
  const dispatcher = new MessageDispatcher();
  const release = Promise.withResolvers();
  const started = Promise.withResolvers();
  metadata.register(dispatcher, {
    async processMetadataData(data, context) {
      metadata.processMetadataData(data, context);
      started.resolve();
      await release.promise;
    },
  });
  const identifier = 'building_entity_' + id;
  const pending = dispatcher.dispatchRaw(
    'https://example.invalid/metadata?id=building_entity_lookup-' +
      'a'.repeat(40),
    JSON.stringify([
      {
        identifier,
        url:
          'https://example.invalid/metadata?id=' +
          identifier +
          '-' +
          'a'.repeat(40),
      },
    ]),
  );
  await started.promise;
  const current = await f.lookup('b');
  await f.deliver('b');
  release.resolve();
  await pending;
  assert.equal(metadataStore.getLookupUrl(id), current);
  await f.deliver('a');
  f.check('b');
});

test('eviction drops the oldest unmatched body without changing the current definition', async (t) => {
  const id = 'synthetic_eviction';
  const f = fixture(t, id);
  await f.lookup('a');
  await f.deliver('a');
  await f.deliver('b');
  for (let i = 0; i < 256; i++) {
    metadata.processMetadataData(f.entity('other'), {
      reqUrl:
        'https://example.invalid/metadata?id=building_entity_' +
        id +
        '-' +
        i.toString(16).padStart(40, '0'),
    });
  }
  const reqUrl = await f.lookup('b');
  f.check('a');
  metadata.processMetadataData(f.entity('b'), { reqUrl });
  f.check('b');
});

test('a live descriptor selects the matching lookup across independent deliveries', async (t) => {
  const id = 'independent';
  const f = fixture(t, id);
  const descriptor = (revision) =>
    metadata.processMetadataEntry({
      identifier: 'building_entity_lookup',
      url:
        'https://example.invalid/metadata?id=building_entity_lookup-' +
        revision.repeat(40),
    });
  t.after(() =>
    metadata.processMetadataEntry({
      identifier: 'building_entity_lookup',
      url: 'unknown',
    }),
  );
  descriptor('b');
  const current = await f.lookup('b');
  const dispatcher = new MessageDispatcher();
  metadata.register(dispatcher);
  await dispatcher.dispatchRaw(
    'https://example.invalid/metadata?id=building_entity_lookup-' +
      'a'.repeat(40),
    JSON.stringify([
      {
        identifier: 'building_entity_' + id,
        url: current.replace('b'.repeat(40), 'a'.repeat(40)),
      },
    ]),
  );
  assert.equal(metadataStore.getLookupUrl(id), current);
  descriptor('a');
  assert.equal(
    metadataStore.getLookupUrl(id),
    current.replace('b'.repeat(40), 'a'.repeat(40)),
  );
});

for (const source of ['snapshot', 'change'])
  test(
    source + ' cannot restore older lookup and fresh disk data over live data',
    async (t) => {
      const id = 'live_' + source;
      const f = fixture(t, id);
      const current = await f.lookup('b');
      await f.deliver('b');
      const snapshot = {
        BuildingEntityLookup: { [id]: 'old', ['building_entity_' + id]: 'old' },
        CityEntityDefs: { [id]: f.entity('legacy') },
        'metadata:cityEntities': {
          version: 1,
          entries: { [id]: { fetchedAt: Date.now(), data: f.entity('a') } },
        },
      };
      const deps = {
        processMetadataData: metadata.processMetadataData,
        storage: {},
      };
      if (source === 'snapshot') handleReceiveStorage(snapshot, deps);
      else
        handleStorageChange(
          Object.fromEntries(
            Object.entries(snapshot).map(([k, newValue]) => [k, { newValue }]),
          ),
          'local',
          deps,
        );
      f.check('b');
      assert.equal(metadataStore.getLookupUrl(id), current);
    },
  );

test('a known live revision excludes unversioned and conflicting storage before direct delivery', async (t) => {
  const id = 'revision_guard';
  const f = fixture(t, id);
  await f.lookup('b');
  const deps = {
    processMetadataData: metadata.processMetadataData,
    storage: {},
  };
  for (const revision of [undefined, 'a'.repeat(40), 'b'.repeat(40)]) {
    handleReceiveStorage(
      {
        CityEntityDefs: { [id]: f.entity('legacy') },
        'metadata:cityEntities': {
          version: 1,
          entries: {
            [id]: { fetchedAt: Date.now(), revision, data: f.entity('cached') },
          },
        },
      },
      deps,
    );
    if (revision === 'b'.repeat(40)) f.check('cached');
    else assert.equal(metadataStore.peekEntity(id), null);
  }
});
