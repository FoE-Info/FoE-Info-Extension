import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import bridgePkg from '../../src/js/protocol/devtoolsBridge.js';

// Both ends of the bridge are extension pages, so the module resolves its
// targetOrigin from the extension runtime. Without this stub every send
// fails closed — which is itself the behaviour asserted below.
const EXTENSION_ORIGIN = 'chrome-extension://foeinfotestid';
function stubExtensionRuntime(value) {
  if (value === null) {
    delete globalThis.chrome;
    return;
  }
  globalThis.chrome = { runtime: { getURL: () => value } };
}
stubExtensionRuntime(`${EXTENSION_ORIGIN}/`);
after(() => stubExtensionRuntime(null));

const {
  CHANNEL,
  MESSAGE_TYPES,
  createHostMessageHandler,
  installPanelBridge,
  postNetworkEntry,
  postToWindow,
} = bridgePkg;

test('devtoolsBridge - extension origin', () => {
  after(() => stubExtensionRuntime(`${EXTENSION_ORIGIN}/`));

  test('sends to the extension origin, never to a wildcard', () => {
    const parent = createMockWindow();
    const panel = createMockWindow();
    panel.parent = parent;
    let targetOriginSeen;
    parent.postMessage = (data, targetOrigin) => {
      targetOriginSeen = targetOrigin;
      parent.posted.push(data);
    };

    installPanelBridge(panel, {});

    assert.equal(targetOriginSeen, EXTENSION_ORIGIN);
    assert.notEqual(targetOriginSeen, '*');
  });

  test('fails closed when the extension origin cannot be resolved', () => {
    const panel = createMockWindow();
    panel.parent = createMockWindow();
    stubExtensionRuntime(null);

    assert.equal(postNetworkEntry(panel, { url: 'u' }), false);
    assert.equal(panel.posted.length, 0);
  });
});

test('devtoolsBridge - postToWindow returns false without a window', () => {
  assert.equal(postToWindow(null, MESSAGE_TYPES.HOST_PING), false);
  assert.equal(postToWindow({}, MESSAGE_TYPES.HOST_PING), false);
});

function createMockWindow() {
  const listeners = new Map();
  const posted = [];
  const win = {
    posted,
    location: { href: EXTENSION_ORIGIN + '/devtools.html' },
    chrome: { devtools: { inspectedWindow: { tabId: 42 } } },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = listeners.get(type) || [];
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    postMessage(data) {
      posted.push(data);
    },
    dispatch(data, source, origin = EXTENSION_ORIGIN) {
      const event = {
        data: { expiresAt: Date.now() + 1000, ...data },
        source,
        origin,
      };
      (listeners.get('message') || []).forEach((fn) => fn(event));
    },
  };
  return win;
}

test('devtoolsBridge - structured panel channel', async (t) => {
  await t.test('announces readiness to the parent window', () => {
    const parent = createMockWindow();
    const panel = createMockWindow();
    panel.parent = parent;

    installPanelBridge(panel, {});

    assert.equal(parent.posted.length, 1);
    assert.equal(parent.posted[0].source, CHANNEL);
    assert.equal(parent.posted[0].type, MESSAGE_TYPES.READY);
  });

  await t.test('re-announces readiness in response to a host ping', () => {
    const parent = createMockWindow();
    const panel = createMockWindow();
    panel.parent = parent;

    installPanelBridge(panel, {});
    panel.dispatch({ source: CHANNEL, type: MESSAGE_TYPES.HOST_PING }, parent);

    assert.equal(parent.posted.length, 2);
    assert.equal(parent.posted[1].type, MESSAGE_TYPES.READY);
  });

  await t.test('routes raw network entries to the handler', () => {
    const panel = createMockWindow();
    panel.parent = createMockWindow();
    const received = [];
    installPanelBridge(panel, {
      handleRawNetworkEntry: (url, headers, body, encoding, request) => {
        received.push({ url, headers, body, encoding, request });
      },
    });

    panel.dispatch(
      {
        source: CHANNEL,
        type: MESSAGE_TYPES.RAW_NETWORK_ENTRY,
        payload: {
          url: 'https://en7.forgeofempires.com/game/json',
          headers: [{ name: 'x', value: 'y' }],
          body: '{}',
          encoding: 'utf-8',
          request: { url: 'x' },
        },
      },
      panel.parent,
    );

    assert.equal(received.length, 1);
    assert.equal(received[0].encoding, 'utf-8');
    assert.equal(received[0].headers[0].name, 'x');
  });

  await t.test(
    'routes request-finished envelopes and ignores foreign sources',
    () => {
      const parent = createMockWindow();
      const panel = createMockWindow();
      panel.parent = parent;
      let finished = 0;
      installPanelBridge(panel, {
        handleRequestFinished: () => {
          finished += 1;
        },
      });

      panel.dispatch(
        { source: 'other', type: MESSAGE_TYPES.REQUEST_FINISHED, payload: {} },
        null,
      );
      // Right channel string, wrong window: must not be routed.
      panel.dispatch(
        {
          source: CHANNEL,
          type: MESSAGE_TYPES.REQUEST_FINISHED,
          payload: { request: {} },
        },
        createMockWindow(),
      );
      panel.dispatch(
        {
          source: CHANNEL,
          type: MESSAGE_TYPES.REQUEST_FINISHED,
          payload: { request: {} },
        },
        parent,
      );

      assert.equal(finished, 1);
    },
  );

  await t.test('removes the listener on teardown', () => {
    const panel = createMockWindow();
    let handled = 0;
    const teardown = installPanelBridge(panel, {
      handleRawNetworkEntry: () => {
        handled += 1;
      },
    });

    teardown();
    panel.dispatch(
      { source: CHANNEL, type: MESSAGE_TYPES.RAW_NETWORK_ENTRY, payload: {} },
      null,
    );

    assert.equal(handled, 0);
  });

  await t.test(
    'host handler fires only for the current panel window',
    (subtest) => {
      const warnings = [];
      subtest.mock.method(console, 'warn', (...args) =>
        warnings.push(args.join(' ')),
      );
      const panel = createMockWindow();
      let ready = 0;
      const handler = createHostMessageHandler({
        getPanelWindow: () => panel,
        onReady: () => {
          ready += 1;
        },
      });

      handler({
        origin: EXTENSION_ORIGIN,
        data: { source: CHANNEL, type: MESSAGE_TYPES.READY },
        source: {},
      });
      assert.equal(ready, 0);
      assert.equal(warnings.length, 1);
      assert.match(warnings[0], /unexpected window/);
      handler({
        origin: 'https://example.invalid',
        data: { source: CHANNEL, type: MESSAGE_TYPES.READY },
        source: panel,
      });
      assert.equal(ready, 0);
      handler({
        origin: EXTENSION_ORIGIN,
        data: { source: CHANNEL, type: MESSAGE_TYPES.READY },
        source: panel,
      });
      assert.equal(ready, 1);
    },
  );

  await t.test(
    'host handler ignores early READY before onShown without warning',
    (subtest) => {
      // The panel window is only learned from devtools.panels.onShown. Before
      // that, an unknown window must not be adopted as the traffic sink, but
      // normal proactive READY startup races must not trigger extension warnings.
      const warnings = [];
      subtest.mock.method(console, 'warn', (...args) =>
        warnings.push(args.join(' ')),
      );
      let readySource = null;
      const handler = createHostMessageHandler({
        getPanelWindow: () => null,
        onReady: (source) => {
          readySource = source;
        },
      });

      const impostor = createMockWindow();
      handler({
        origin: EXTENSION_ORIGIN,
        data: { source: CHANNEL, type: MESSAGE_TYPES.READY },
        source: impostor,
      });

      assert.equal(readySource, null);
      assert.equal(warnings.length, 0);
    },
  );

  await t.test('postNetworkEntry sends a channel envelope', () => {
    const panel = createMockWindow();
    postNetworkEntry(panel, { url: 'u', body: 'b', encoding: 'e' });

    assert.equal(panel.posted.length, 1);
    assert.equal(panel.posted[0].source, CHANNEL);
    assert.equal(panel.posted[0].type, MESSAGE_TYPES.RAW_NETWORK_ENTRY);
    assert.equal(panel.posted[0].payload.url, 'u');
  });
});

test('Chromium sibling host authenticates on late install and re-show', () => {
  const panel = createMockWindow();
  const host = createMockWindow();
  const wrongTab = createMockWindow();
  wrongTab.chrome.devtools.inspectedWindow.tabId++;
  const wrongPage = createMockWindow();
  wrongPage.location.href = EXTENSION_ORIGIN + '/options.html';
  const inaccessible = {
    get location() {
      throw Error('cross-origin');
    },
  };
  const parent = { frames: [inaccessible, wrongTab, wrongPage, host, panel] };
  for (const frame of parent.frames) frame.parent = parent;
  let received = 0;
  installPanelBridge(panel, {
    handleRawNetworkEntry() {
      received++;
    },
  });
  assert.equal(host.posted.length, 1);
  const ping = { source: CHANNEL, type: MESSAGE_TYPES.HOST_PING };
  const raw = { source: CHANNEL, type: MESSAGE_TYPES.RAW_NETWORK_ENTRY };
  panel.dispatch(ping, host);
  assert.equal(host.posted.length, 2);
  for (const other of [
    null,
    wrongPage,
    wrongTab,
    inaccessible,
    createMockWindow(),
    { ...host },
  ]) {
    panel.dispatch(ping, other);
    panel.dispatch(raw, other);
  }
  panel.dispatch(raw, host, 'https://example.invalid');
  assert.equal(received, 0);
  panel.dispatch({ ...raw, expiresAt: Date.now() - 1 }, host);
  panel.dispatch({ ...raw, expiresAt: undefined }, host);
  assert.equal(received, 0);
  panel.dispatch(raw, host);
  assert.equal(received, 1);
  host.location.href = EXTENSION_ORIGIN + '/options.html';
  panel.dispatch(raw, host);
  assert.equal(received, 1);
});

test('a sibling ping can establish readiness after panel installation', () => {
  const panel = createMockWindow();
  const host = createMockWindow();
  panel.parent = host.parent = { frames: [] };
  installPanelBridge(panel);
  const ping = { source: CHANNEL, type: MESSAGE_TYPES.HOST_PING };
  panel.dispatch(ping, host, 'https://example.invalid');
  assert.equal(host.posted.length, 0);
  panel.dispatch(ping, host);
  assert.equal(host.posted.length, 1);
});
