import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import test from 'node:test';
import { Worker } from 'node:worker_threads';
import worldStorage from '../../src/js/utils/worldStorage.js';

const { getGlobalSettings, updateGlobalSettings, _clearMemoryCacheForTesting } =
  worldStorage;

/**
 * §4: a write that did not land must not look like one that did.
 *
 * `saveWorldSettings` and `updateGlobalSettings` both await `local.set` with
 * no catch, so their rejections reach the caller and the UI can avoid
 * reporting a save that will vanish on the next cold start. `getGlobalSettings`
 * used to swallow its seed write with `.catch(() => {})`, which is the one
 * remaining place on the global-settings path where a failed write reported
 * success.
 */
function createStorage({ rejectWrites = [] } = {}) {
  const store = Object.create(null);
  return {
    store,
    local: {
      async get(keys) {
        if (typeof keys === 'string') return { [keys]: store[keys] };
        if (Array.isArray(keys)) {
          const res = {};
          for (const k of keys) res[k] = store[k];
          return res;
        }
        return { ...store };
      },
      set(obj) {
        for (const k of Object.keys(obj)) {
          if (rejectWrites.includes(k)) {
            return Promise.reject(new Error(`storage write failed: ${k}`));
          }
        }
        Object.assign(store, obj);
        return Promise.resolve();
      },
    },
  };
}

function install(storage) {
  globalThis.browser = { storage: { local: storage.local } };
  _clearMemoryCacheForTesting();
}

function uninstall() {
  delete globalThis.browser;
  _clearMemoryCacheForTesting();
}

test('global settings', async (t) => {
  await t.test(
    'a failed seed write rejects instead of reporting success',
    async () => {
      const storage = createStorage({ rejectWrites: ['global:settings'] });
      install(storage);
      t.after(uninstall);

      await assert.rejects(getGlobalSettings(), /storage write failed/);
      assert.equal(
        storage.store['global:settings'],
        undefined,
        'a rejected write must not leave a value behind',
      );
    },
  );

  await t.test(
    'a successful seed write persists and is then cached',
    async () => {
      const storage = createStorage();
      install(storage);
      t.after(uninstall);

      const seeded = await getGlobalSettings();
      assert.ok(seeded, 'a cold start returns defaults');
      assert.deepEqual(storage.store['global:settings'], seeded);
    },
  );

  await t.test(
    'a failed update write rejects rather than only failing in memory',
    async () => {
      const storage = createStorage();
      install(storage);
      await getGlobalSettings();
      // Only reject the update, not the cold-start seed.
      const rejecting = {
        ...storage.local,
        set(obj) {
          if (Object.prototype.hasOwnProperty.call(obj, 'global:settings')) {
            return Promise.reject(new Error('storage write failed: update'));
          }
          return storage.local.set(obj);
        },
      };
      globalThis.browser = { storage: { local: rejecting } };

      await assert.rejects(
        updateGlobalSettings((g) => ({ ...g, theme: 'dark' })),
        /storage write failed/,
      );
    },
  );
});

test('partial world saves preserve webhooks after a context reload', async (t) => {
  const storage = createStorage();
  const webhook = 'https://discord.com/api/webhooks/fixture/saved';
  storage.store['world:en7:webhooks'] = { discordTargetURL: webhook };
  install(storage);
  t.after(uninstall);
  const payloads = [];
  const originalSet = storage.local.set;
  storage.local.set = (payload) => {
    payloads.push(payload);
    return originalSet(payload);
  };

  await worldStorage.saveWorldSettings('en7', {
    showOptions: { showBattlegroundChanges: true },
  });
  assert.equal(storage.store['world:en7:webhooks'].discordTargetURL, webhook);
  assert.equal(storage.store['world:en7'].webhooks.discordTargetURL, webhook);
  const worldWrite = payloads.find((payload) => payload['world:en7']);
  assert.equal(Object.hasOwn(worldWrite, 'world:en7:webhooks'), false);
  _clearMemoryCacheForTesting();
  assert.equal(
    (await worldStorage.getWorldSettings('en7')).webhooks.discordTargetURL,
    webhook,
  );
});

test("a stale context cannot overwrite another context's webhook during a partial save", async (t) => {
  const storage = createStorage();
  install(storage);
  t.after(uninstall);
  await worldStorage.getWorldSettings('en7');
  storage.store['world:en7:webhooks'] = {
    discordTargetURL: 'https://discord.com/api/webhooks/fixture/newer',
  };
  await worldStorage.saveWorldSettings('en7', {
    collapses: { collapseBattleground: false },
  });
  assert.equal(
    storage.store['world:en7:webhooks'].discordTargetURL,
    'https://discord.com/api/webhooks/fixture/newer',
  );
  assert.equal(
    storage.store['world:en7'].webhooks.discordTargetURL,
    'https://discord.com/api/webhooks/fixture/newer',
  );
});

test('a failed world-settings read prevents a destructive partial save', async (t) => {
  const storage = createStorage();
  install(storage);
  t.after(uninstall);
  storage.local.get = async () => {
    throw new Error('fixture read failure');
  };
  await assert.rejects(
    worldStorage.saveWorldSettings('en7', {
      showOptions: { showStats: false },
    }),
    /fixture read failure/,
  );
  assert.equal(Object.keys(storage.store).length, 0);
});

test('overlapping partial saves preserve both fields in storage and the warm cache', async (t) => {
  const storage = createStorage();
  install(storage);
  t.after(uninstall);
  await worldStorage.getWorldSettings('en7');
  await Promise.all([
    worldStorage.saveWorldSettings('en7', {
      showOptions: { showStats: false },
    }),
    worldStorage.saveWorldSettings('en7', {
      collapses: { collapseBattleground: false },
    }),
  ]);
  const warm = await worldStorage.getWorldSettings('en7');
  assert.equal(warm.showOptions.showStats, false);
  assert.equal(warm.collapses.collapseBattleground, false);
  _clearMemoryCacheForTesting();
  const cold = await worldStorage.getWorldSettings('en7');
  assert.equal(cold.showOptions.showStats, false);
  assert.equal(cold.collapses.collapseBattleground, false);
});

function loadIndependentWorldStoragePair(t) {
  const req = createRequire(import.meta.url);
  const resolved = req.resolve('../../src/js/utils/worldStorage.js');
  const originalCached = req.cache[resolved];
  delete req.cache[resolved];
  const ctxA = req(resolved);
  delete req.cache[resolved];
  const ctxB = req(resolved);
  if (originalCached) req.cache[resolved] = originalCached;
  else delete req.cache[resolved];
  t.after(() => {
    ctxA._clearMemoryCacheForTesting();
    ctxB._clearMemoryCacheForTesting();
  });
  return [ctxA, ctxB];
}

function createSharedContextStorage({ holdKey = null, holdCount = 2 } = {}) {
  const store = Object.create(null);
  const listeners = new Set();
  const held = [];
  let activeHoldKey = holdKey;
  let activeHoldCount = holdCount;
  let heldPeak = 0;
  let barrierTriggered = false;

  const local = {
    async get(keys) {
      if (typeof keys === 'string') {
        return {
          [keys]: keys in store ? structuredClone(store[keys]) : undefined,
        };
      }
      if (Array.isArray(keys)) {
        const res = {};
        for (const k of keys) {
          res[k] = k in store ? structuredClone(store[k]) : undefined;
        }
        return res;
      }
      return structuredClone(store);
    },
    async set(obj) {
      if (
        activeHoldKey &&
        !barrierTriggered &&
        Object.prototype.hasOwnProperty.call(obj, activeHoldKey)
      ) {
        const gate = Promise.withResolvers();
        held.push(gate);
        if (held.length > heldPeak) heldPeak = held.length;
        if (held.length >= activeHoldCount) {
          barrierTriggered = true;
          for (const g of held) g.resolve();
        }
        await gate.promise;
      }
      const changes = {};
      for (const [k, v] of Object.entries(obj)) {
        const oldValue = k in store ? structuredClone(store[k]) : undefined;
        store[k] = structuredClone(v);
        changes[k] = { oldValue, newValue: structuredClone(v) };
      }
      for (const fn of listeners) {
        try {
          fn(changes, 'local');
        } catch {}
      }
    },
  };

  return {
    store,
    local,
    armBarrier(key, count = 2) {
      activeHoldKey = key;
      activeHoldCount = count;
      held.length = 0;
      heldPeak = 0;
      barrierTriggered = false;
    },
    getHeldPeak: () => heldPeak,
    browser: {
      storage: {
        local,
        onChanged: {
          addListener: (fn) => listeners.add(fn),
          removeListener: (fn) => listeners.delete(fn),
        },
      },
    },
  };
}

function withoutNavigatorLocks(t) {
  const desc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const origLocks = globalThis.navigator?.locks;
  const locksDesc =
    globalThis.navigator ?
      Object.getOwnPropertyDescriptor(globalThis.navigator, 'locks')
    : undefined;
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    writable: true,
    value: { ...globalThis.navigator, locks: undefined },
  });
  t.after(() => {
    if (desc) Object.defineProperty(globalThis, 'navigator', desc);
    else delete globalThis.navigator;
    if (globalThis.navigator && locksDesc) {
      Object.defineProperty(globalThis.navigator, 'locks', locksDesc);
    } else if (globalThis.navigator && origLocks !== undefined) {
      try {
        globalThis.navigator.locks = origLocks;
      } catch {}
    }
  });
}

test(
  'cross-context concurrency (unlocked): concurrent registerKnownWorld preserves all worlds',
  { timeout: 5000 },
  async (t) => {
    withoutNavigatorLocks(t);
    const [ctxA, ctxB] = loadIndependentWorldStoragePair(t);
    const shared = createSharedContextStorage({
      holdKey: 'global:settings',
      holdCount: 2,
    });
    shared.store['global:settings'] = {
      language: 'auto',
      theme: 'auto',
      lastActiveWorld: 'en7',
      knownWorlds: ['en7'],
      timeFormatting: {
        mode: 'local',
        hourCycle: 'auto',
        dateFormat: 'auto',
      },
    };
    globalThis.browser = shared.browser;
    t.after(uninstall);

    await Promise.all([
      ctxA.registerKnownWorld('en8'),
      ctxB.registerKnownWorld('en9'),
    ]);

    assert.ok(
      shared.getHeldPeak() >= 2,
      `expected >= 2 overlapping global writes; saw ${shared.getHeldPeak()}`,
    );
    assert.deepEqual([...shared.store['global:settings'].knownWorlds].sort(), [
      'en7',
      'en8',
      'en9',
    ]);
  },
);

test(
  'cross-context concurrency (unlocked): concurrent same-field webhook writes preserve both sub-keys',
  { timeout: 5000 },
  async (t) => {
    withoutNavigatorLocks(t);
    const [ctxA, ctxB] = loadIndependentWorldStoragePair(t);
    const shared = createSharedContextStorage();
    globalThis.browser = shared.browser;
    t.after(uninstall);

    await ctxA.getWorldSettings('en7');
    await ctxB.getWorldSettings('en7');
    shared.armBarrier('world:en7:webhooks', 2);

    const discordUrl = 'https://discord.com/api/webhooks/111/alpha';
    const sheetUrl = 'https://script.google.com/macros/s/beta/exec';

    await Promise.all([
      ctxA.saveWorldSettings('en7', {
        webhooks: { discordTargetURL: discordUrl },
      }),
      ctxB.saveWorldSettings('en7', {
        webhooks: { sheetGuildURL: sheetUrl },
      }),
    ]);

    assert.ok(
      shared.getHeldPeak() >= 2,
      `expected >= 2 overlapping webhook writes; saw ${shared.getHeldPeak()}`,
    );
    assert.equal(
      shared.store['world:en7:webhooks'].discordTargetURL,
      discordUrl,
    );
    assert.equal(shared.store['world:en7:webhooks'].sheetGuildURL, sheetUrl);
    assert.equal(
      shared.store['world:en7'].webhooks.discordTargetURL,
      discordUrl,
    );
    assert.equal(shared.store['world:en7'].webhooks.sheetGuildURL, sheetUrl);

    ctxA._clearMemoryCacheForTesting();
    const cold = await ctxA.getWorldSettings('en7');
    assert.equal(cold.webhooks.discordTargetURL, discordUrl);
    assert.equal(cold.webhooks.sheetGuildURL, sheetUrl);
  },
);

test(
  'cross-context concurrency (unlocked): concurrent disjoint field writes survive hot and cold reads',
  { timeout: 5000 },
  async (t) => {
    withoutNavigatorLocks(t);
    const [ctxA, ctxB] = loadIndependentWorldStoragePair(t);
    const shared = createSharedContextStorage();
    globalThis.browser = shared.browser;
    t.after(uninstall);

    await ctxA.getWorldSettings('en7');
    await ctxB.getWorldSettings('en7');
    shared.armBarrier('world:en7', 2);

    await Promise.all([
      ctxA.saveWorldSettings('en7', { showOptions: { showStats: false } }),
      ctxB.saveWorldSettings('en7', {
        collapses: { collapseBattleground: false },
      }),
    ]);

    assert.ok(shared.getHeldPeak() >= 2);
    const hotA = await ctxA.getWorldSettings('en7');
    const hotB = await ctxB.getWorldSettings('en7');
    assert.equal(hotA.showOptions.showStats, false);
    assert.equal(hotA.collapses.collapseBattleground, false);
    assert.equal(hotB.showOptions.showStats, false);
    assert.equal(hotB.collapses.collapseBattleground, false);

    ctxA._clearMemoryCacheForTesting();
    const cold = await ctxA.getWorldSettings('en7');
    assert.equal(cold.showOptions.showStats, false);
    assert.equal(cold.collapses.collapseBattleground, false);
  },
);

test(
  'cross-context concurrency (Web Locks): separate worker holding lock serializes global and world writes',
  { timeout: 5000 },
  async (t) => {
    const shared = createSharedContextStorage();
    shared.store['global:settings'] = {
      language: 'auto',
      theme: 'auto',
      lastActiveWorld: 'en7',
      knownWorlds: ['en7'],
      timeFormatting: { mode: 'local', hourCycle: 'auto', dateFormat: 'auto' },
    };
    const getCalls = [];
    const origGet = shared.local.get;
    shared.local.get = async (keys) => {
      getCalls.push(keys);
      return origGet(keys);
    };
    globalThis.browser = shared.browser;
    _clearMemoryCacheForTesting();
    t.after(uninstall);

    const worker = new Worker(
      `
      const { parentPort, workerData } = require('node:worker_threads');
      navigator.locks.request(workerData, () => new Promise((resolve) => {
        parentPort.once('message', resolve);
        parentPort.postMessage('locked');
      }));
      `,
      { eval: true, workerData: 'worldStorage:global' },
    );
    t.after(() => worker.terminate());
    await once(worker, 'message');

    const pending = worldStorage.registerKnownWorld('en8');
    await new Promise((r) => setImmediate(r));
    assert.equal(
      getCalls.length,
      0,
      'global write must wait for worldStorage:global Web Lock before reading',
    );

    shared.store['global:settings'].knownWorlds.push('en9');
    worker.postMessage('release');
    await pending;

    assert.deepEqual([...shared.store['global:settings'].knownWorlds].sort(), [
      'en7',
      'en8',
      'en9',
    ]);

    // Verify per-world lock serialization for saveWorldSettings.
    await worldStorage.getWorldSettings('en7');
    getCalls.length = 0;
    const worldWorker = new Worker(
      `
      const { parentPort, workerData } = require('node:worker_threads');
      navigator.locks.request(workerData, () => new Promise((resolve) => {
        parentPort.once('message', resolve);
        parentPort.postMessage('locked');
      }));
      `,
      { eval: true, workerData: 'worldStorage:world:en7' },
    );
    t.after(() => worldWorker.terminate());
    await once(worldWorker, 'message');

    const discordUrl = 'https://discord.com/api/webhooks/222/local';
    const sheetUrl = 'https://script.google.com/macros/s/remote/exec';
    const worldPending = worldStorage.saveWorldSettings('en7', {
      webhooks: { discordTargetURL: discordUrl },
    });
    await new Promise((r) => setImmediate(r));
    assert.equal(
      getCalls.length,
      0,
      'world write must wait for worldStorage:world:en7 Web Lock before reading',
    );

    shared.store['world:en7:webhooks'] = {
      ...shared.store['world:en7:webhooks'],
      sheetGuildURL: sheetUrl,
    };
    worldWorker.postMessage('release');
    await worldPending;

    assert.equal(
      shared.store['world:en7:webhooks'].discordTargetURL,
      discordUrl,
    );
    assert.equal(shared.store['world:en7:webhooks'].sheetGuildURL, sheetUrl);
  },
);

test('cross-context concurrency (unlocked): adversarial contention stops after bounded attempts', async (t) => {
  withoutNavigatorLocks(t);
  const shared = createSharedContextStorage();
  let setCount = 0;
  const origSet = shared.local.set;
  shared.local.set = async (obj) => {
    setCount++;
    await origSet(obj);
    if (obj['global:settings']) {
      shared.store['global:settings'] = {
        ...obj['global:settings'],
        theme: `adversary-${setCount}`,
      };
    }
  };
  globalThis.browser = shared.browser;
  _clearMemoryCacheForTesting();
  t.after(uninstall);

  await updateGlobalSettings((g) => ({ ...g, language: 'de' }));
  assert.equal(setCount, 3, 'verify-and-replay must cap retries at 3 attempts');
});
