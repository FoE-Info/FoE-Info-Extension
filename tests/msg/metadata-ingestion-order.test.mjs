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

test('a lookup revision alone leaves startup on the previous definition until direct ingestion', async (t) => {
  const f = fixture(t, 'synthetic_direct');
  await f.lookup('a');
  await f.deliver('a');
  await f.lookup('b');
  const renders = [];
  f.startup(() => {
    f.check('a');
    renders.push('a');
  }, assert.fail);
  await f.deliver('b');
  f.startup(() => {
    f.check('b');
    renders.push('b');
  }, assert.fail);
  assert.deepEqual(renders, ['a', 'b']);
});

// Characterization only. A late response currently supersedes newer data.
test('a pending resolver download can overwrite a newer direct definition before startup renders', async (t) => {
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
  f.check('a');
  assert.equal(
    disk['metadata:cityEntities'].entries[id].data.entity_levels[0].name,
    'a',
  );
  assert.deepEqual(renders, ['a']);
});

test('a late direct body can replace a newer definition despite the current lookup', async (t) => {
  const id = 'synthetic_reordered';
  const f = fixture(t, id);
  await f.lookup('a');
  const current = await f.lookup('b');
  await f.deliver('b');
  f.check('b');
  await f.deliver('a');
  assert.equal(metadataStore.getLookupUrl(id), current);
  f.check('a');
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
    test(`${source} hydration accepts an ${invalid} cache entry over a direct definition`, async (t) => {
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
      f.check('a');
      const rendered = [];
      f.startup(
        () => rendered.push(getCityEntityDef(id)?.entity_levels[0].name),
        assert.fail,
      );
      assert.deepEqual(rendered, ['a']);
    });
  }
}
