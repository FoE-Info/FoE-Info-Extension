import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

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
