import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import vm from 'node:vm';
import dedupPkg from '../../src/js/protocol/dedupCache.js';
import dispatcherPkg from '../../src/js/protocol/MessageDispatcher.js';
import { isInventoryAsset } from '../../src/js/utils/inventorySignal.js';

const { DedupCache } = dedupPkg;
const { MessageDispatcher } = dispatcherPkg;

const URL = 'https://en7.forgeofempires.com/game/json';
const BODY = JSON.stringify([{ requestClass: 'ResourceService' }]);

test('DedupCache - time-windowed deduplication and bounded eviction', async (t) => {
  await t.test('detects duplicate payload inside the window', () => {
    const cache = new DedupCache({ windowMs: 1000 });
    assert.equal(cache.isDuplicate(URL, BODY, null, 1000), false);
    assert.equal(cache.isDuplicate(URL, BODY, null, 1500), true);
    assert.equal(cache.isDuplicate(URL, BODY, null, 1999), true);
  });

  await t.test('does not detect duplicate after window expiry', () => {
    const cache = new DedupCache({ windowMs: 1000 });
    assert.equal(cache.isDuplicate(URL, BODY, null, 1000), false);
    assert.equal(cache.isDuplicate(URL, BODY, null, 2000), false);
    assert.equal(cache.isDuplicate(URL, BODY, null, 2500), true);
  });

  await t.test('treats numeric third argument as injected now', () => {
    const cache = new DedupCache({ windowMs: 1000 });
    assert.equal(cache.isDuplicate(URL, BODY, 500), false);
    assert.equal(cache.isDuplicate(URL, BODY, 900), true);
    assert.equal(cache.isDuplicate(URL, BODY, 1600), false);
  });

  await t.test('keeps distinct request payloads non-duplicate', () => {
    const cache = new DedupCache({ windowMs: 1000 });
    assert.equal(cache.isDuplicate(URL, BODY, { requestData: [1] }, 0), false);
    assert.equal(cache.isDuplicate(URL, BODY, { requestData: [2] }, 1), false);
    assert.equal(cache.isDuplicate(URL, BODY, { requestData: [1] }, 2), true);
  });

  await t.test('clears and resets cached entries', () => {
    const cache = new DedupCache({ windowMs: 1000 });
    assert.equal(cache.isDuplicate(URL, BODY, null, 100), false);
    assert.equal(cache.isDuplicate(URL, BODY, null, 200), true);
    cache.clear();
    assert.equal(cache.isDuplicate(URL, BODY, null, 300), false);
  });

  await t.test('evicts oldest entry when exceeding max size', () => {
    const cache = new DedupCache({ windowMs: 10000, maxSize: 3 });
    assert.equal(cache.isDuplicate(URL, 'a', null, 0), false);
    assert.equal(cache.isDuplicate(URL, 'b', null, 1), false);
    assert.equal(cache.isDuplicate(URL, 'c', null, 2), false);
    assert.equal(cache.isDuplicate(URL, 'd', null, 3), false);
    assert.equal(cache.isDuplicate(URL, 'b', null, 4), true);
    assert.equal(cache.isDuplicate(URL, 'a', null, 5), false);
  });

  await t.test('MessageDispatcher delegates to the extracted cache', () => {
    const dispatcher = new MessageDispatcher({
      dedupWindowMs: 1000,
      maxCacheSize: 2,
    });
    assert.equal(dispatcher.isDuplicate(URL, BODY, null, 0), false);
    assert.equal(dispatcher.isDuplicate(URL, BODY, null, 500), true);
    assert.equal(dispatcher.isDuplicate(URL, '{"b":2}', null, 0), false);
    assert.equal(dispatcher.isDuplicate(URL, '{"c":3}', null, 1), false);
    assert.equal(dispatcher.isDuplicate(URL, BODY, null, 2), false);
    dispatcher.clearDedupCache();
    assert.equal(dispatcher.isDuplicate(URL, '{"c":3}', null, 3), false);
  });

  await t.test(
    'does not falsely collide equal-length bodies differing only in the middle',
    () => {
      const cache = new DedupCache({ windowMs: 1000 });
      const prefix =
        '[{"__class__":"ServerResponse","responseData":{"padding":"' +
        'a'.repeat(80) +
        '","val":';
      const suffix =
        ',"tail":"' +
        'z'.repeat(90) +
        '"},"requestClass":"ResourceService","requestMethod":"get"}]';
      const body1 = `${prefix}1001${suffix}`;
      const body2 = `${prefix}2002${suffix}`;
      assert.equal(body1.length, body2.length);
      assert.equal(body1.slice(0, 100), body2.slice(0, 100));
      assert.equal(body1.slice(-100), body2.slice(-100));

      assert.equal(cache.isDuplicate(URL, body1, null, 1000), false);
      assert.equal(cache.isDuplicate(URL, body2, null, 1100), false);
      assert.equal(cache.isDuplicate(URL, body1, null, 1200), true);
      assert.equal(cache.isDuplicate(URL, body2, null, 1200), true);
    },
  );

  await t.test(
    'does not falsely collide request payloads differing past 120 characters',
    () => {
      const cache = new DedupCache({ windowMs: 1000 });
      const pad = 'x'.repeat(130);
      const req1 = [{ requestData: [pad, 1] }];
      const req2 = [{ requestData: [pad, 2] }];
      assert.equal(cache.isDuplicate(URL, BODY, req1, 1000), false);
      assert.equal(cache.isDuplicate(URL, BODY, req2, 1100), false);
      assert.equal(cache.isDuplicate(URL, BODY, req1, 1200), true);
    },
  );

  await t.test(
    'deduplicates identical GET responses across MAIN-world (null request) and DevTools',
    async () => {
      const source = fs
        .readFileSync('src/js/devtools.mjs', 'utf8')
        .replace(/^import[\s\S]*?;\n/gm, '');
      let shown, ready, requestFinished;
      const delivered = [];
      const panelWindow = { postMessage() {} };
      const context = vm.createContext({
        browser: {
          devtools: {
            panels: {
              create: async () => ({
                onShown: { addListener: (fn) => (shown = fn) },
                onHidden: { addListener() {} },
              }),
            },
            network: {
              onRequestFinished: {
                addListener: (fn) => (requestFinished = fn),
              },
            },
          },
        },
        window: { addEventListener() {}, removeEventListener() {} },
        EXT_NAME: 'Test',
        performance: { now: () => 0 },
        console,
        isInventoryAsset,
        evaluateRequestOrigin: () => ({ accepted: true, kind: 'cdn' }),
        createLogger: () => ({ info() {}, debug() {}, error() {} }),
        isDebugEnabled: () => false,
        createHostMessageHandler: ({ onReady }) => {
          ready = onReady;
          return () => {};
        },
        MESSAGE_TYPES: { HOST_PING: 'ping' },
        postToWindow() {},
        postNetworkEntry: (_target, entry) => {
          delivered.push(entry);
          return true;
        },
        postRequestFinished() {
          return true;
        },
      });
      vm.runInContext(source, context);
      await setImmediate();
      shown(panelWindow);
      ready(panelWindow);

      const metaUrl =
        'https://foeen.innogamescdn.com/start/metadata?id=building_entity_Test1-' +
        'a'.repeat(40);
      const metaBody = JSON.stringify({ id: 'Test1', name: 'Test Building' });
      requestFinished({
        request: { url: metaUrl, method: 'GET', headers: [] },
        getContent: (cb) => cb(metaBody, ''),
      });
      assert.equal(delivered.length, 1);
      assert.equal(delivered[0].request.postData, null);

      const dispatcher = new MessageDispatcher({ dedupWindowMs: 1000 });
      let handledCount = 0;
      dispatcher.registerDirectMetadata(() => {
        handledCount++;
      });

      // MAIN-world arrives with request = null, then DevTools arrives with extracted GET request.
      const first = await dispatcher.dispatchRaw(
        metaUrl,
        metaBody,
        '',
        [],
        null,
      );
      const second = await dispatcher.dispatchRaw(
        metaUrl,
        metaBody,
        '',
        [],
        delivered[0].request,
      );
      assert.equal(first.handled, true);
      assert.equal(second.duplicate, true);
      assert.equal(handledCount, 1);

      // Legacy wrapper { postData: { text: null } } also normalizes to null payload.
      dispatcher.clearDedupCache();
      await dispatcher.dispatchRaw(metaUrl, metaBody, '', [], null);
      const third = await dispatcher.dispatchRaw(metaUrl, metaBody, '', [], {
        postData: { text: null },
        request: { postData: { text: null } },
      });
      assert.equal(third.duplicate, true);
      assert.equal(handledCount, 2);
    },
  );
});
