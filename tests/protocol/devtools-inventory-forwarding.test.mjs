import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import vm from 'node:vm';
import { isInventoryAsset } from '../../src/js/utils/inventorySignal.js';

test('DevTools forwards live inventory hints and discards stale HTTP work', async () => {
  const source = fs
    .readFileSync('src/js/devtools.mjs', 'utf8')
    .replace(/^import[\s\S]*?;\n/gm, '');
  let shown,
    ready,
    requestFinished,
    hidden,
    navigated,
    now = 0;
  const delivered = [];
  const panelWindow = { postMessage() {} };
  const context = vm.createContext({
    browser: {
      devtools: {
        panels: {
          create: async () => ({
            onShown: {
              addListener(fn) {
                shown = fn;
              },
            },
            onHidden: {
              addListener(fn) {
                hidden = fn;
              },
            },
          }),
        },
        network: {
          onNavigated: {
            addListener(fn) {
              navigated = fn;
            },
          },
          onRequestFinished: {
            addListener(fn) {
              requestFinished = fn;
            },
          },
        },
      },
    },
    window: { addEventListener() {}, removeEventListener() {} },
    EXT_NAME: 'Test',
    performance: { now: () => now },
    Date: { now: () => now },
    console,
    isInventoryAsset,
    evaluateRequestOrigin: () => ({ accepted: true }),
    createLogger: () => ({ info() {}, debug() {} }),
    isDebugEnabled: () => false,
    createHostMessageHandler: ({ onReady }) => {
      ready = onReady;
      return () => {};
    },
    MESSAGE_TYPES: { HOST_PING: 'ping' },
    postToWindow() {},
    postNetworkEntry: (target, entry) => {
      assert.equal(target, panelWindow);
      delivered.push(entry);
      return true;
    },
    postRequestFinished: () => {
      throw Error('URL-only hint must use raw envelope');
    },
  });
  vm.runInContext(source, context);
  await setImmediate();
  const url =
    'https://foeen.innogamescdn.com/assets/shared/gui/shop_inventory/shop_inventory_0-822fc9d8d.json';
  requestFinished({
    request: { url },
    getContent: () => {
      throw Error('Atlas body must not be read');
    },
  });
  assert.equal(delivered.length, 0);
  const reads = [];
  const rpc = () =>
    requestFinished({
      request: {
        url: 'https://en7.forgeofempires.com/game/json',
        headers: [
          { name: 'Cookie', value: 'synthetic' },
          { name: 'Client-Identification', value: 'version' },
        ],
      },
      getContent(cb) {
        if (!cb) throw Error('callback required');
        reads.push(cb);
      },
    });
  rpc();
  shown(panelWindow);
  rpc();
  ready(panelWindow);
  assert.equal(delivered.length, 0);
  assert.equal(reads.length, 0);
  requestFinished({ request: { url } });
  assert.equal(delivered.length, 1);
  assert.equal(delivered[0].url, url);
  assert.equal(delivered[0].body, null);
  requestFinished({ request: { url } });
  assert.equal(delivered.length, 2);
  rpc();
  hidden();
  rpc();
  shown(panelWindow);
  ready(panelWindow);
  assert.equal(reads.length, 1);
  reads.shift()('hidden');
  rpc();
  navigated();
  reads.shift()('previous page');
  rpc();
  now += 1000;
  reads.shift()('expired');
  assert.equal(delivered.length, 2);
  rpc();
  reads.shift()('fresh');
  assert.equal(delivered.length, 3);
  assert.equal(delivered[2].body, 'fresh');
  assert.equal(delivered[2].expiresAt, now + 1000);
  assert.deepEqual(
    delivered[2].headers.map((h) => h.name),
    ['Client-Identification'],
  );

  // webextension-polyfill rejects getContent(callback) before reading a body.
  const promiseRead = () =>
    requestFinished({
      request: { url: 'https://en7.forgeofempires.com/game/json' },
      getContent(...args) {
        if (args.length) throw Error('Expected at most 0 arguments');
        return Promise.resolve(['e30=', 'base64']);
      },
    });
  promiseRead();
  await setImmediate();
  assert.equal(delivered[3].body, 'e30=');
  assert.equal(delivered[3].encoding, 'base64');
  promiseRead();
  navigated();
  await setImmediate();
  assert.equal(delivered.length, 4);

  // Native Chromium globalThis.browser.devtools.network.Request.getContent()
  // resolves to { content, encoding } rather than a [content, encoding] tuple.
  requestFinished({
    request: { url: 'https://en7.forgeofempires.com/game/json' },
    getContent(...args) {
      if (args.length) throw Error('Expected at most 0 arguments');
      return Promise.resolve({ content: '[{"native":true}]', encoding: '' });
    },
  });
  await setImmediate();
  assert.equal(delivered.length, 5);
  assert.equal(typeof delivered[4].body, 'string');
  assert.equal(delivered[4].body, '[{"native":true}]');
  assert.equal(delivered[4].encoding, '');

  // Non-throwing callback-only getContent(cb) bindings still deliver once.
  let quietCbCalls = 0;
  requestFinished({
    request: { url: 'https://en7.forgeofempires.com/game/json' },
    getContent(cb) {
      if (typeof cb === 'function') {
        quietCbCalls++;
        cb('{"quiet":true}', '');
      }
    },
  });
  assert.equal(quietCbCalls, 1);
  assert.equal(delivered.length, 6);
  assert.equal(delivered[5].body, '{"quiet":true}');
});

test('panel registration failures are reported without losing the network listener', async () => {
  const source = fs
    .readFileSync('src/js/devtools.mjs', 'utf8')
    .replace(/^import[\s\S]*?;\n/gm, '');
  for (const reject of [false, true]) {
    const failure = new Error('panel unavailable');
    const errors = [];
    let listener;
    const context = vm.createContext({
      browser: {
        devtools: {
          panels: {
            create() {
              if (reject) return Promise.reject(failure);
              throw failure;
            },
          },
          network: {
            onNavigated: { addListener() {} },
            onRequestFinished: {
              addListener(fn) {
                listener = fn;
              },
            },
          },
        },
      },
      EXT_NAME: 'Test',
      createLogger: () => ({ error: (...args) => errors.push(args) }),
    });
    vm.runInContext(source, context);
    await setImmediate();
    assert.equal(typeof listener, 'function');
    assert.equal(errors.length, 1);
    assert.equal(errors[0][1], failure);
  }
});
