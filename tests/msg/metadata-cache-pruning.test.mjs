import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { Worker } from 'node:worker_threads';
import resolver from '../../src/js/msg/MetadataResolver.js';

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

test('persistMetadataBatch prunes expired metadata entries on the write path', async (t) => {
  const cacheKey = 'metadata:cityEntities';
  const expiredId = 'expired_metadata_entry';
  const freshId = 'fresh_metadata_entry';
  const newKey = 'newly_fetched_metadata_entry';
  const now = Date.now();

  let stored;
  const storage = {
    get: async (key) => ({
      [key]: {
        version: 1,
        entries: {
          [freshId]: {
            fetchedAt: now,
            data: { id: freshId, name: 'Fresh' },
          },
          [expiredId]: {
            fetchedAt: now - SEVEN_DAYS_MS - 1,
            data: { id: expiredId, name: 'Expired' },
          },
        },
      },
    }),
    set: async (value) => {
      stored = value;
    },
  };
  globalThis.chrome = { storage: { local: storage } };
  t.after(() => delete globalThis.chrome);

  await resolver.persistMetadataBatch({
    [newKey]: { fetchedAt: now, data: { id: newKey, name: 'New' } },
  });

  const entries = stored[cacheKey].entries;
  assert.ok(entries[newKey], 'newly persisted entry must be stored');
  assert.ok(entries[freshId], 'fresh entry must be preserved');
  assert.ok(
    !(expiredId in entries),
    'expired entry must be pruned before persist',
  );
  assert.equal(Object.keys(entries).length, 2);
});

test('concurrent metadata writers merge snapshots and keep newer timestamps', async (t) => {
  const key = 'metadata:cityEntities';
  let disk = {};
  globalThis.chrome = {
    storage: {
      local: {
        get: async () => structuredClone(disk),
        set: async (value) => {
          disk = structuredClone(value);
        },
      },
    },
  };
  t.after(() => delete globalThis.chrome);
  const entry = (id, age = 0) => ({
    data: { id },
    fetchedAt: Date.now() - age,
  });
  const first = entry('first');
  await Promise.all([
    resolver.persistMetadataBatch({ first }),
    resolver.persistMetadataBatch({ second: entry('second') }),
  ]);
  assert.deepEqual(Object.keys(disk[key].entries).sort(), ['first', 'second']);
  disk[key].entries.external = entry('external');
  await resolver.persistMetadataBatch({ first: entry('first', 10000) });
  assert.deepEqual(disk[key].entries.first, first);
  assert.ok(disk[key].entries.external);
});

test('storage read failure cannot replace unread metadata with a partial batch', async (t) => {
  const set = t.mock.fn();
  globalThis.chrome = {
    storage: {
      local: {
        get: async () => {
          throw Error('offline');
        },
        set,
      },
    },
  };
  t.after(() => delete globalThis.chrome);
  await resolver.persistMetadataBatch({
    test: { fetchedAt: Date.now(), data: { id: 'test' } },
  });
  assert.equal(set.mock.callCount(), 0);
});

test('debounced lookup persistence merges only local changes into the latest snapshot', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const written = Promise.withResolvers();
  const disk = { BuildingEntityLookup: { remote: 'new' } };
  globalThis.chrome = {
    storage: {
      local: {
        get: async () => structuredClone(disk),
        set: async (value) => written.resolve(value),
      },
    },
  };
  t.after(() => delete globalThis.chrome);
  resolver.persistBuildingEntityLookupDebounced('local', 'first');
  resolver.persistBuildingEntityLookupDebounced('local', 'second');
  t.mock.timers.tick(2000);
  assert.deepEqual((await written.promise).BuildingEntityLookup, {
    remote: 'new',
    local: 'second',
  });
});

test(
  'a separate worker holding the metadata lock delays the read until its write completes',
  { timeout: 5000 },
  async (t) => {
    const key = 'metadata:cityEntities';
    const worker = new Worker(
      `
 const {parentPort,workerData}=require('node:worker_threads');
 navigator.locks.request(workerData,()=>new Promise(resolve=>{
 parentPort.once('message',resolve);
 parentPort.postMessage('locked');
 }));
 `,
      { eval: true, workerData: key },
    );
    t.after(() => worker.terminate());
    await once(worker, 'message');
    let disk = {};
    const get = t.mock.fn(async () => structuredClone(disk));
    globalThis.chrome = {
      storage: {
        local: {
          get,
          set: async (value) => {
            disk = value;
          },
        },
      },
    };
    t.after(() => delete globalThis.chrome);
    const entry = (id) => ({ fetchedAt: Date.now(), data: { id } });
    const pending = resolver.persistMetadataBatch({ local: entry('local') });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(get.mock.callCount(), 0);
    disk[key] = { version: 1, entries: { remote: entry('remote') } };
    worker.postMessage('release');
    await pending;
    assert.deepEqual(Object.keys(disk[key].entries).sort(), [
      'local',
      'remote',
    ]);
  },
);
