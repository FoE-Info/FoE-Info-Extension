import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';

const require = createRequire(import.meta.url);

test('GBG target renderer escapes untrusted message and sender text', () => {
  const previousDocument = globalThis.document;
  const targetContainer = {
    innerHTML: '',
    querySelectorAll: () => [],
  };
  globalThis.document = {
    getElementById: (id) => (id === 'targetsGBG' ? targetContainer : null),
  };

  try {
    const {
      renderTargetMessage,
    } = require('../../src/js/ui/renderGbgTargets.js');
    renderTargetMessage(
      {
        text: '<img src=x onerror=alert(1)>',
        sender: { name: '<svg onload=alert(2)>' },
        date: 1_700_000_000,
      },
      { setTargetMessageActive() {} },
    );

    assert.match(
      targetContainer.innerHTML,
      /&lt;img src=x onerror=alert\(1\)&gt;/,
    );
    assert.match(targetContainer.innerHTML, /&lt;svg onload=alert\(2\)&gt;/);
    assert.doesNotMatch(targetContainer.innerHTML, /<(?:img|svg)\b/i);
    assert.match(
      targetContainer.innerHTML,
      /<div id="targetText" class="collapse [^"]*"><p class="mb-0 overflow-hidden">/,
    );
  } finally {
    if (previousDocument === undefined) {
      delete globalThis.document;
    } else {
      globalThis.document = previousDocument;
    }
  }
});

test('GBG target renderer wires matching alert close button to clear targetMessageActive', () => {
  const previousDocument = globalThis.document;
  const listeners = new Map();
  let alertId = null;
  let active = false;

  const closeBtn = {
    addEventListener(event, fn) {
      listeners.set(`close:${event}`, fn);
    },
  };
  const alertEl = {
    addEventListener(event, fn) {
      listeners.set(`alert:${event}`, fn);
    },
    querySelector(sel) {
      return sel === '.btn-close' ? closeBtn : null;
    },
  };
  const targetContainer = {
    _html: '',
    get innerHTML() {
      return this._html;
    },
    set innerHTML(val) {
      this._html = val;
      const match = String(val).match(/id="(alert-[^"]+)"/);
      alertId = match ? match[1] : null;
    },
    querySelectorAll: () => [],
  };

  globalThis.document = {
    getElementById: (id) => {
      if (id === 'targetsGBG') return targetContainer;
      if (alertId && id === alertId) return alertEl;
      return null;
    },
  };

  try {
    const {
      renderTargetMessage,
    } = require('../../src/js/ui/renderGbgTargets.js');
    renderTargetMessage(
      {
        text: 'A1S HOLD',
        sender: { name: 'Commander' },
        date: 1_700_000_000,
      },
      {
        setTargetMessageActive(val) {
          active = Boolean(val);
        },
      },
    );

    assert.ok(alertId, 'alert element ID should be rendered');
    assert.equal(active, true);
    assert.equal(typeof listeners.get('alert:closed.bs.alert'), 'function');
    assert.equal(typeof listeners.get('close:click'), 'function');

    listeners.get('close:click')();
    assert.equal(active, false);
  } finally {
    if (previousDocument === undefined) {
      delete globalThis.document;
    } else {
      globalThis.document = previousDocument;
    }
  }
});

function loadTargetRenderer(dependencies) {
  const module = { exports: {} };
  const bridgeCalls = [];
  const context = vm.createContext({
    module,
    exports: module.exports,
    console: { warn() {}, error() {}, log() {}, debug() {} },
    require(name) {
      if (name === './serviceDomBridge.js')
        return {
          renderGbgTargetMessage: (opts) => {
            bridgeCalls.push(opts);
          },
        };
      if (!Object.hasOwn(dependencies, name))
        throw new Error(`Unavailable fixture dependency: ${name}`);
      const dependency = dependencies[name];
      if (dependency instanceof Error) throw dependency;
      return dependency;
    },
    document: { getElementById: () => null },
    setTimeout: () => ({ unref() {} }),
    clearTimeout: () => {},
  });
  vm.runInContext(
    fs.readFileSync('src/js/ui/renderGbgTargets.js', 'utf8'),
    context,
    { filename: 'src/js/ui/renderGbgTargets.js' },
  );
  return {
    renderTargetMessage: module.exports.renderTargetMessage,
    bridgeCalls,
  };
}

function targetFixtureDeps({ url, helper }) {
  return {
    '../utils/logger.js': {
      createLogger: () => ({ debug() {}, warn() {}, error() {} }),
    },
    '../fn/AddElement.mjs': {
      close: () => '<span class="btn-close"></span>',
      post: (id) => `<button id="${id}">post</button>`,
      icon: () => '<span class="icon"></span>',
    },
    '../fn/collapse.mjs': { collapseTarget: false },
    '../fn/helper.mjs': helper,
    '../utils/escape.js': { escapeHTML: (value) => String(value ?? '') },
    '../fn/post.js': { postTargetsToDiscord() {} },
    '../vars/state.mjs': { url },
  };
}

test('post affordance requires a configured Discord webhook URL', () => {
  const renderer = loadTargetRenderer(
    targetFixtureDeps({
      url: {},
      helper: { checkGBG: () => true, MyGuildPermissions: 64 },
    }),
  );
  renderer.renderTargetMessage(
    { text: 'Push at the capital', sender: 'Guild Lead', date: 'tonight' },
    { setTargetMessageActive() {} },
  );
  const [call] = renderer.bridgeCalls;
  assert.ok(!call.html.includes('targetPostID'));
  assert.equal(call.postTargets, null);
});

test('post affordance appears when the webhook URL and permission align', () => {
  const renderer = loadTargetRenderer(
    targetFixtureDeps({
      url: { discordTargetURL: 'https://discord.example/api/webhooks/x/y' },
      helper: { checkGBG: () => true, MyGuildPermissions: 64 },
    }),
  );
  renderer.renderTargetMessage(
    { text: 'Push at the capital', sender: 'Guild Lead', date: 'tonight' },
    { setTargetMessageActive() {} },
  );
  const [call] = renderer.bridgeCalls;
  assert.ok(call.html.includes('targetPostID'));
  assert.equal(typeof call.postTargets, 'function');
});

test('configured URL alone does not grant the post affordance', () => {
  const renderer = loadTargetRenderer(
    targetFixtureDeps({
      url: { discordTargetURL: 'https://discord.example/api/webhooks/x/y' },
      helper: { checkGBG: () => false, MyGuildPermissions: 0 },
    }),
  );
  renderer.renderTargetMessage(
    { text: 'Push at the capital', sender: 'Guild Lead', date: 'tonight' },
    { setTargetMessageActive() {} },
  );
  const [call] = renderer.bridgeCalls;
  assert.ok(!call.html.includes('targetPostID'));
  assert.equal(call.postTargets, null);
});
