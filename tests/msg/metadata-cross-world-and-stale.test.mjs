import assert from 'node:assert/strict';
import test from 'node:test';
import { getCityEntityDef } from '../../src/js/fn/helper.mjs';
import resolver from '../../src/js/msg/MetadataResolver.js';
import metadata from '../../src/js/msg/MetadataService.js';
import {
  scheduleStartupRender,
  startupService,
} from '../../src/js/msg/StartupService.js';
import {
  MessageDispatcher,
  messageDispatcher,
} from '../../src/js/protocol/MessageDispatcher.js';
import {
  detectAndSyncWorldOrigin,
  processContentDirect,
  resetDispatchOrdering,
  stampNextDispatchToken,
} from '../../src/js/protocol/networkListener.js';
import * as cityCache from '../../src/js/state/cityMetadataCache.js';
import { metadataStore } from '../../src/js/state/MetadataStore.js';
import {
  handleReceiveStorage,
  handleStorageChange,
} from '../../src/js/state/storageListener.js';
import {
  bindNetworkBridge,
  createWorldSwitcher,
} from '../../src/js/ui/networkBridge.js';
import intakePolicy from '../../src/js/utils/intakePolicy.js';

const revUrl = (key, ch) =>
  'https://example.invalid/metadata?id=' + key + '-' + ch.repeat(40);

function makeDiskStorage(initial = {}) {
  let disk = structuredClone(initial);
  return {
    get disk() {
      return disk;
    },
    api: {
      get: async (keys) => {
        if (keys == null) return structuredClone(disk);
        if (typeof keys === 'string') {
          return keys in disk ? { [keys]: structuredClone(disk[keys]) } : {};
        }
        const out = {};
        for (const k of Array.isArray(keys) ? keys : Object.keys(keys)) {
          if (k in disk) out[k] = structuredClone(disk[k]);
        }
        return out;
      },
      set: async (patch) => {
        Object.assign(disk, structuredClone(patch));
      },
    },
  };
}

function installMockChrome(t, initial = {}) {
  const store = makeDiskStorage(initial);
  const previous = globalThis.chrome;
  globalThis.chrome = { storage: { local: store.api } };
  t.after(() => {
    if (previous === undefined) delete globalThis.chrome;
    else globalThis.chrome = previous;
    cityCache.setWorld?.(null);
  });
  return store;
}

test('unversioned storage entity hydrated before live lookup is refreshed on startup', async (t) => {
  const id = 'W_MultiAge_StaleStorage1';
  const identifier = 'building_entity_' + id;
  const store = installMockChrome(t, {
    'metadata:cityEntities': {
      version: 1,
      entries: {
        [id]: {
          fetchedAt: Date.now(),
          data: { id, name: 'StaleCached' },
        },
      },
    },
  });

  // 1. Storage hydrates unversioned entry before live lookup arrives (live Brave startup flow).
  handleReceiveStorage(store.disk, {
    processMetadataData: metadata.processMetadataData,
    storage: {},
  });
  assert.equal(getCityEntityDef(id)?.name, 'StaleCached');

  // 2. Live lookup arrives with a recognized revision.
  const dispatcher = new MessageDispatcher();
  metadata.register(dispatcher);
  const urlB = revUrl(identifier, 'b');
  await dispatcher.dispatchRaw(
    revUrl('building_entity_lookup', 'b'),
    JSON.stringify([{ identifier, url: urlB }]),
  );

  // 3. Startup detects the stale in-memory definition and resolves revision b.
  const fetched = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    fetched.push(url);
    return {
      ok: true,
      json: async () => ({ id, name: 'FreshLiveB' }),
    };
  });

  const renders = [];
  let pending;
  scheduleStartupRender({
    msg: { responseData: { city_map: { entities: [{ cityentity_id: id }] } } },
    getCityEntityDef,
    resolveMissingCityEntities: (ids, done) => {
      pending = metadata.resolveMissingCityEntities(ids, done);
      return pending;
    },
    onResolved: () => renders.push(getCityEntityDef(id)?.name),
    renderLiveCityStats: () =>
      renders.push('fallback:' + getCityEntityDef(id)?.name),
  });
  assert.ok(pending, 'startup must invoke resolver for stale in-memory entity');
  await pending;

  assert.deepEqual(fetched, [urlB]);
  assert.deepEqual(renders, ['FreshLiveB']);
  assert.equal(getCityEntityDef(id)?.name, 'FreshLiveB');
  // Clean alias in metadataStore must also reflect the updated definition.
  assert.equal(metadataStore.peekEntity('StaleStorage1')?.name, 'FreshLiveB');
  assert.equal(
    store.disk['metadata:cityEntities'].entries[id].revision,
    'b'.repeat(40),
  );
});

test('stale in-memory definition falls back cleanly without retry loop when CDN fetch fails', async (t) => {
  const id = 'W_MultiAge_StaleOffline1';
  const identifier = 'building_entity_' + id;
  installMockChrome(t);

  const dispatcher = new MessageDispatcher();
  metadata.register(dispatcher);
  await dispatcher.dispatchRaw(
    revUrl('building_entity_lookup', 'a'),
    JSON.stringify([{ identifier, url: revUrl(identifier, 'a') }]),
  );
  await dispatcher.dispatchRaw(
    revUrl(identifier, 'a'),
    JSON.stringify({ id, name: 'VersionA' }),
  );
  assert.equal(getCityEntityDef(id)?.name, 'VersionA');

  // Newer live lookup arrives, but CDN is unreachable.
  await dispatcher.dispatchRaw(
    revUrl('building_entity_lookup', 'b'),
    JSON.stringify([{ identifier, url: revUrl(identifier, 'b') }]),
  );

  let fetchCalls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    fetchCalls++;
    return { ok: false, status: 503 };
  });

  const renders = [];
  let pending;
  scheduleStartupRender({
    msg: { responseData: { city_map: { entities: [{ cityentity_id: id }] } } },
    getCityEntityDef,
    resolveMissingCityEntities: (ids, done) => {
      pending = metadata.resolveMissingCityEntities(ids, done);
      return pending;
    },
    onResolved: () => renders.push('resolved'),
    renderLiveCityStats: () =>
      renders.push('fallback:' + getCityEntityDef(id)?.name),
  });
  assert.ok(pending, 'startup must attempt refresh for stale definition');
  await pending;
  await new Promise((r) => setImmediate(r));

  assert.equal(fetchCalls, 1);
  assert.deepEqual(renders, ['fallback:VersionA']);
  assert.equal(getCityEntityDef(id)?.name, 'VersionA');
});

test('separate worlds isolate metadata:cityEntities and BuildingEntityLookup keys without clobbering', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const id = 'W_MultiAge_CrossWorld1';
  const identifier = 'building_entity_' + id;
  const store = installMockChrome(t, {
    'metadata:cityEntities': {
      version: 1,
      entries: {
        legacy_only: {
          fetchedAt: Date.now(),
          data: { id: 'legacy_only', name: 'GlobalFallback' },
        },
      },
    },
  });

  const urlEn7 = revUrl(identifier, 'a');
  const urlZz1 = revUrl(identifier, 'b');

  // World en7 writes lookup and entity revision a.
  detectAndSyncWorldOrigin('https://en7.forgeofempires.com/game/json', {});
  resolver.persistBuildingEntityLookupDebounced(id, urlEn7);
  t.mock.timers.tick(2000);
  await resolver.persistMetadataBatch({
    [id]: {
      fetchedAt: Date.now(),
      revision: 'a'.repeat(40),
      data: { id, name: 'En7Def' },
    },
  });

  // World zz1 writes lookup and entity revision b.
  detectAndSyncWorldOrigin('https://zz1.forgeofempires.com/game/json', {});
  resolver.persistBuildingEntityLookupDebounced(id, urlZz1);
  t.mock.timers.tick(2000);
  await resolver.persistMetadataBatch({
    [id]: {
      fetchedAt: Date.now() + 10,
      revision: 'b'.repeat(40),
      data: { id, name: 'Zz1Def' },
    },
  });

  // Wait for async storage merges to finish.
  await new Promise((r) => setImmediate(r));

  assert.equal(store.disk['BuildingEntityLookup:en7']?.[id], urlEn7);
  assert.equal(store.disk['BuildingEntityLookup:zz1']?.[id], urlZz1);
  assert.equal(
    store.disk['metadata:cityEntities:en7']?.entries?.[id]?.data?.name,
    'En7Def',
  );
  assert.equal(
    store.disk['metadata:cityEntities:zz1']?.entries?.[id]?.data?.name,
    'Zz1Def',
  );
  // Existing global fallback key remains untouched.
  assert.equal(
    store.disk['metadata:cityEntities'].entries.legacy_only.data.name,
    'GlobalFallback',
  );

  // While on zz1, a storage change for en7 must be ignored.
  const injected = [];
  handleStorageChange(
    {
      'BuildingEntityLookup:en7': { newValue: { other_en7: urlEn7 } },
      'metadata:cityEntities:en7': {
        newValue: {
          version: 1,
          entries: {
            other_en7: {
              fetchedAt: Date.now(),
              revision: 'a'.repeat(40),
              data: { id: 'other_en7', name: 'OtherEn7' },
            },
          },
        },
      },
    },
    'local',
    {
      BuildingEntityLookup: {},
      processMetadataData: (d) => injected.push(d),
      storage: {},
    },
  );
  assert.deepEqual(injected, []);
  assert.equal(metadataStore.getLookupUrl('other_en7'), null);
});

test('world switch discards in-flight resolver downloads and clears prior world lookup state', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const id = 'W_MultiAge_WorldSwitch1';
  const identifier = 'building_entity_' + id;
  const store = installMockChrome(t);

  const switcher = createWorldSwitcher({
    storage: {
      setWorld() {},
      getWorldSettings: async () => ({}),
    },
    applyCardVisibility() {},
  });

  await switcher.switchToWorld('en7');
  const dispatcher = new MessageDispatcher();
  metadata.register(dispatcher);
  const urlEn7 = revUrl(identifier, 'a');
  await dispatcher.dispatchRaw(
    revUrl('building_entity_lookup', 'a'),
    JSON.stringify([{ identifier, url: urlEn7 }]),
  );

  // Start resolver download under en7 (also leaves debounced lookup pending).
  const started = Promise.withResolvers();
  const response = Promise.withResolvers();
  t.mock.method(globalThis, 'fetch', (url) => {
    started.resolve(url);
    return response.promise;
  });
  const pending = metadata.resolveMissingCityEntities([id]);
  assert.equal(await started.promise, urlEn7);

  // Switch to en16 before en7's download and lookup debounce finish.
  await switcher.switchToWorld('en16');
  assert.equal(metadataStore.getLookupUrl(id), null);

  // Advance debounce timer: en7's pending lookup must NOT write into en16.
  t.mock.timers.tick(2000);
  await new Promise((r) => setImmediate(r));
  assert.equal(store.disk['BuildingEntityLookup:en16'], undefined);

  // Complete en7's late fetch: must be discarded and NOT persisted to en16 or en7.
  response.resolve({ ok: true, json: async () => ({ id, name: 'LateEn7' }) });
  await pending;
  assert.equal(metadataStore.peekEntity(id), null);
  assert.equal(store.disk['metadata:cityEntities:en16'], undefined);
  assert.equal(store.disk['metadata:cityEntities:en7'], undefined);
});

test('offline startup keeps unversioned cached definition when no live lookup exists', async (t) => {
  const id = 'W_MultiAge_OfflineFallback1';
  const identifier = 'building_entity_' + id;
  const store = installMockChrome(t, {
    BuildingEntityLookup: { [id]: revUrl(identifier, 'a') },
    'metadata:cityEntities': {
      version: 1,
      entries: {
        [id]: {
          fetchedAt: Date.now(),
          data: { id, name: 'OfflineCached' },
        },
      },
    },
  });

  handleReceiveStorage(store.disk, {
    BuildingEntityLookup: {},
    processMetadataData: metadata.processMetadataData,
    storage: {},
  });

  let fetchCalls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    fetchCalls++;
    return { ok: false, status: 503 };
  });

  const renders = [];
  scheduleStartupRender({
    msg: { responseData: { city_map: { entities: [{ cityentity_id: id }] } } },
    getCityEntityDef,
    resolveMissingCityEntities: () => assert.fail('must not resolve offline'),
    onResolved: () => renders.push('resolved'),
    renderLiveCityStats: () => renders.push(getCityEntityDef(id)?.name),
  });

  assert.equal(fetchCalls, 0);
  assert.deepEqual(renders, ['OfflineCached']);
});

test('same-world storage change refreshes a stale in-memory definition without fetching', async (t) => {
  const id = 'W_MultiAge_SameWorldRefresh1';
  const identifier = 'building_entity_' + id;
  installMockChrome(t);
  cityCache.setWorld('en16');

  const dispatcher = new MessageDispatcher();
  metadata.register(dispatcher);
  await dispatcher.dispatchRaw(
    revUrl('building_entity_lookup', 'a'),
    JSON.stringify([{ identifier, url: revUrl(identifier, 'a') }]),
  );
  await dispatcher.dispatchRaw(
    revUrl(identifier, 'a'),
    JSON.stringify({ id, name: 'OldRevA' }),
  );
  await dispatcher.dispatchRaw(
    revUrl('building_entity_lookup', 'b'),
    JSON.stringify([{ identifier, url: revUrl(identifier, 'b') }]),
  );
  assert.ok(cityCache.staleRevision(id));

  // Another panel on en16 persists rev b.
  handleStorageChange(
    {
      'metadata:cityEntities:en16': {
        newValue: {
          version: 1,
          entries: {
            [id]: {
              fetchedAt: Date.now(),
              revision: 'b'.repeat(40),
              data: { id, name: 'PeerRevB' },
            },
          },
        },
      },
    },
    'local',
    {
      processMetadataData: metadata.processMetadataData,
      storage: {},
    },
  );

  assert.equal(getCityEntityDef(id)?.name, 'PeerRevB');
  assert.equal(cityCache.staleRevision(id), null);
});

test('world-scoped snapshot prefers active world lookups and merges global fallback entities', async (t) => {
  const idScoped = 'W_MultiAge_ScopedSnap1';
  const idGlobal = 'W_MultiAge_GlobalOnly1';
  const store = installMockChrome(t, {
    // Global key intentionally appears before world-scoped key.
    BuildingEntityLookup: {
      [idScoped]: revUrl('building_entity_' + idScoped, 'a'),
      [idGlobal]: revUrl('building_entity_' + idGlobal, 'a'),
    },
    'BuildingEntityLookup:en16': {
      [idScoped]: revUrl('building_entity_' + idScoped, 'b'),
    },
    'BuildingEntityLookup:en7': {
      [idScoped]: revUrl('building_entity_' + idScoped, 'c'),
    },
    'metadata:cityEntities': {
      version: 1,
      entries: {
        [idScoped]: {
          fetchedAt: Date.now(),
          revision: 'a'.repeat(40),
          data: { id: idScoped, name: 'GlobalScoped' },
        },
        [idGlobal]: {
          fetchedAt: Date.now(),
          data: { id: idGlobal, name: 'GlobalFallbackOnly' },
        },
      },
    },
    'metadata:cityEntities:en16': {
      version: 1,
      entries: {
        [idScoped]: {
          fetchedAt: Date.now(),
          revision: 'b'.repeat(40),
          data: { id: idScoped, name: 'En16Scoped' },
        },
      },
    },
  });

  cityCache.setWorld('en16');
  const lookup = {};
  handleReceiveStorage(store.disk, {
    BuildingEntityLookup: lookup,
    processMetadataData: metadata.processMetadataData,
    storage: {},
  });

  assert.equal(lookup[idScoped], revUrl('building_entity_' + idScoped, 'b'));
  assert.equal(lookup[idGlobal], revUrl('building_entity_' + idGlobal, 'a'));
  assert.equal(getCityEntityDef(idScoped)?.name, 'En16Scoped');
  assert.equal(getCityEntityDef(idGlobal)?.name, 'GlobalFallbackOnly');
});

test('late building_entity_lookup arriving after startupService refreshes stale storage entities', async (t) => {
  const id = 'W_MultiAge_PostStartupLookup1';
  const identifier = 'building_entity_' + id;
  const store = installMockChrome(t, {
    'metadata:cityEntities': {
      version: 1,
      entries: {
        [id]: {
          fetchedAt: Date.now(),
          data: { id, name: 'PreLookupStorage' },
        },
      },
    },
  });

  handleReceiveStorage(store.disk, {
    processMetadataData: metadata.processMetadataData,
    storage: {},
  });

  // Startup runs BEFORE building_entity_lookup arrives (matching live Brave HAR order).
  startupService({
    requestId: 1,
    responseData: {
      user_data: { player_id: 1, user_name: 'Synthetic', era: 'IronAge' },
      city_map: { entities: [{ cityentity_id: id }] },
    },
  });
  assert.equal(getCityEntityDef(id)?.name, 'PreLookupStorage');

  const urlB = revUrl(identifier, 'b');
  const fetched = [];
  const resolved = Promise.withResolvers();
  t.mock.method(globalThis, 'fetch', async (url) => {
    fetched.push(url);
    return {
      ok: true,
      json: async () => {
        setTimeout(() => resolved.resolve(), 10);
        return { id, name: 'PostLookupFreshB' };
      },
    };
  });

  // Live lookup arrives after startup.
  const dispatcher = new MessageDispatcher();
  metadata.register(dispatcher);
  await dispatcher.dispatchRaw(
    revUrl('building_entity_lookup', 'b'),
    JSON.stringify([{ identifier, url: urlB }]),
  );

  await resolved.promise;

  assert.deepEqual(fetched, [urlB]);
  assert.equal(getCityEntityDef(id)?.name, 'PostLookupFreshB');
  assert.equal(cityCache.staleRevision(id), null);
});

test('same-world onNavigated reload resets session generation, metadata buffers, dedup cache, and in-flight downloads', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.after(() => {
    resetDispatchOrdering();
    messageDispatcher.clearDedupCache();
  });

  const id = 'W_MultiAge_SameWorldReload1';
  const identifier = 'building_entity_' + id;
  const store = installMockChrome(t);

  let navListener = null;
  const browserObj = {
    devtools: {
      inspectedWindow: { eval: (_s, cb) => cb('en7.forgeofempires.com') },
      network: {
        onNavigated: {
          addListener(fn) {
            navListener = fn;
          },
        },
      },
    },
  };

  bindNetworkBridge({
    browser: browserObj,
    storage: {
      setWorld() {},
      registerKnownWorld() {},
      getWorldSettings: async () => ({}),
      isPlayableWorld: (w) => /^en[1-9][0-9]*$/.test(w),
    },
    state: {},
    setOptions() {},
    setGameOrigin() {},
    getInspectedWorldId: () => 'en7',
    setInspectedWorldId() {},
    getGameVersion: () => 0,
    setGameVersion() {},
    onGameVersionChange() {},
    networkListeners() {},
  });
  await Promise.resolve();

  const dispatcher = new MessageDispatcher();
  metadata.register(dispatcher);
  const urlA = revUrl(identifier, 'a');
  const urlB = revUrl(identifier, 'b');

  // Pre-reload session establishes live revision A and starts an in-flight download + pending lookup persist.
  await dispatcher.dispatchRaw(
    revUrl('building_entity_lookup', 'a'),
    JSON.stringify([{ identifier, url: urlA }]),
  );
  assert.equal(cityCache.liveRevisions.get(identifier), 'a'.repeat(40));

  // Populate shared dedupCache before reload.
  const startupUrl = 'https://en7.forgeofempires.com/game/json?h=abc';
  assert.equal(
    messageDispatcher.isDuplicate(startupUrl, '[{"requestId":1}]', null, 1000),
    false,
  );

  // Start a slow resolver download and a queued pre-reload dispatch.
  const fetchStarted = Promise.withResolvers();
  const fetchResponse = Promise.withResolvers();
  t.mock.method(globalThis, 'fetch', (url) => {
    fetchStarted.resolve(url);
    return fetchResponse.promise;
  });
  const pendingDownload = metadata.resolveMissingCityEntities([id]);
  assert.equal(await fetchStarted.promise, urlA);

  const preReloadGen = intakePolicy.currentDispatchGeneration();
  const blocker = Promise.withResolvers();
  const seenAfterReload = [];
  const occupying = processContentDirect(
    startupUrl,
    '[{"requestId":1}]',
    '',
    [],
    null,
    {
      messageDispatcher: {
        dispatchRaw: async () => {
          await blocker.promise;
          return { batchResult: { results: [] } };
        },
      },
    },
    stampNextDispatchToken(preReloadGen),
  );
  const queuedPreReload = processContentDirect(
    startupUrl,
    '[{"requestId":2}]',
    '',
    [],
    null,
    {
      messageDispatcher: {
        dispatchRaw: async (u) => {
          seenAfterReload.push(u);
          return { batchResult: { results: [] } };
        },
      },
    },
    stampNextDispatchToken(preReloadGen),
  );

  // Trigger a SAME-WORLD reload on en7.
  navListener('https://en7.forgeofempires.com/game/index');

  // 1. Dispatch generation advanced -> queued pre-reload dispatch is dropped.
  blocker.resolve();
  const queuedResult = await queuedPreReload;
  await occupying;
  assert.equal(queuedResult?.dropped, true);
  assert.deepEqual(seenAfterReload, []);

  // 2. Shared dedup cache cleared -> fast reload startup is not suppressed.
  assert.equal(
    messageDispatcher.isDuplicate(startupUrl, '[{"requestId":1}]', null, 1100),
    false,
  );

  // 3. Old liveRevisions cleared (so a new body rev B before lookup is not vetoed by pre-reload rev A),
  //    while same-world BuildingEntityLookup fallback stays intact.
  assert.equal(cityCache.liveRevisions.has(identifier), false);
  assert.equal(metadataStore.getLookupUrl(id), urlA);

  // 4. Pre-reload debounced lookup persist was cancelled.
  t.mock.timers.tick(2000);
  await new Promise((r) => setImmediate(r));
  assert.equal(store.disk['BuildingEntityLookup:en7'], undefined);

  // 5. Pre-reload in-flight download resolves late -> discarded, not applied or persisted.
  fetchResponse.resolve({
    ok: true,
    json: async () => ({ id, name: 'PreReloadStaleA' }),
  });
  await pendingDownload;
  assert.equal(metadataStore.peekEntity(id), null);
  assert.equal(store.disk['metadata:cityEntities:en7'], undefined);

  // 6. Post-reload session can immediately ingest rev B cleanly.
  await dispatcher.dispatchRaw(
    urlB,
    JSON.stringify({ id, name: 'PostReloadB' }),
  );
  assert.equal(getCityEntityDef(id)?.name, 'PostReloadB');
});

test('out-of-order lower requestId top-level StaticDataService.getMetadata does not roll back newer descriptors', async (t) => {
  installMockChrome(t);
  cityCache.setWorld('en7', true);

  const dispatcher = new MessageDispatcher();
  metadata.register(dispatcher);

  const lookupA = revUrl('building_entity_lookup', 'a');
  const lookupB = revUrl('building_entity_lookup', 'b');

  // Newer top-level descriptor batch (requestId 10) arrives first.
  await dispatcher.dispatchBatch([
    {
      requestClass: 'StaticDataService',
      requestMethod: 'getMetadata',
      requestId: 10,
      responseData: [{ identifier: 'building_entity_lookup', url: lookupB }],
    },
  ]);
  assert.equal(
    cityCache.liveRevisions.get('building_entity_lookup'),
    'b'.repeat(40),
  );

  // Older top-level descriptor batch (requestId 2) arrives late -> must be ignored.
  await dispatcher.dispatchBatch([
    {
      requestClass: 'StaticDataService',
      requestMethod: 'getMetadata',
      requestId: 2,
      responseData: [{ identifier: 'building_entity_lookup', url: lookupA }],
    },
  ]);
  assert.equal(
    cityCache.liveRevisions.get('building_entity_lookup'),
    'b'.repeat(40),
  );
  assert.equal(metadataStore.getLookupUrl('building_entity_lookup'), lookupB);

  // After a same-world reload, a fresh session's requestId 2 is accepted again.
  cityCache.setWorld('en7', true);
  await dispatcher.dispatchBatch([
    {
      requestClass: 'StaticDataService',
      requestMethod: 'getMetadata',
      requestId: 2,
      responseData: [{ identifier: 'building_entity_lookup', url: lookupA }],
    },
  ]);
  assert.equal(
    cityCache.liveRevisions.get('building_entity_lookup'),
    'a'.repeat(40),
  );
});
