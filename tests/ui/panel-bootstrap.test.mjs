import assert from 'node:assert/strict';
import test from 'node:test';

test('panel Bootstrap registers markup handlers and exposes tooltip APIs', async (t) => {
  const clicks = [];
  const selectors = [];
  globalThis.document = {
    readyState: 'loading',
    documentElement: { getAttribute: () => null },
    addEventListener(type, listener) {
      if (type === 'click') clicks.push(listener);
    },
    querySelectorAll(selector) {
      selectors.push(selector);
      return [];
    },
  };
  t.after(() => {
    delete globalThis.document;
  });
  const panel = await import('../../src/js/ui/panelBootstrap.mjs');
  for (const listener of clicks) listener.call(document, { target: document });
  assert.ok(selectors.includes('[data-bs-dismiss="alert"]'));
  assert.ok(selectors.includes('[data-bs-toggle="collapse"]'));
  for (const component of [panel.Tooltip, panel.Popover]) {
    assert.equal(typeof component.getOrCreateInstance, 'function');
  }
});
