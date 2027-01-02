import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'bootstrap') {
      return {
        url: 'data:text/javascript,export class Alert {} export class Popover {} export class Tooltip {}',
        shortCircuit: true,
      };
    }
    if (specifier === 'webextension-polyfill') {
      return {
        url: 'data:text/javascript,export default {}',
        shortCircuit: true,
      };
    }
    return nextResolve(specifier, context);
  },
});

const state = await import('../../src/js/state/state.mjs');
const { showOptions } = await import('../../src/js/state/showOptions.mjs');
const globals = await import('../../src/js/fn/globals.mjs');
const { fshowBattleground, DEFAULT_RESTRICTED_GBG_HEIGHT } =
  await import('../../src/js/ui/gbgPanel.js');

function render(contentHeight, { changesMode }) {
  const target = { innerHTML: '' };
  const viewport = {
    style: {},
    classList: { contains: () => false },
    addEventListener() {},
    clientHeight: contentHeight,
  };
  const checkbox = { checked: null, addEventListener() {} };
  globalThis.document = {
    getElementById: (id) => {
      if (id === 'battleground') return target;
      if (id === 'battlegroundCollapse') return viewport;
      if (id === 'showGBGchanges') return checkbox;
      return null;
    },
  };
  showOptions.showBattlegroundChanges = changesMode;
  fshowBattleground();
  return { target, viewport, checkbox };
}

test('GBG battleground viewport shares one cap across filter views', async (t) => {
  const originalDocument = globalThis.document;
  const originalSize = globals.toolOptions?.battlegroundsSize;
  t.after(() => {
    globalThis.document = originalDocument;
    showOptions.showBattlegroundChanges = false;
    state.BattlegroundPerformance.length = 0;
    state.GuildMembers.length = 0;
    if (globals.toolOptions)
      globals.toolOptions.battlegroundsSize = originalSize;
  });

  state.setGameOrigin('https://zz1.forgeofempires.com');
  state.BattlegroundPerformance.push(
    { name: 'Fighter', wonBattles: 18, wonNegotiations: 0, attrition: 15 },
    { name: 'Negotiator', wonBattles: 0, wonNegotiations: 4, attrition: 1 },
  );
  state.GuildMembers.push(
    { name: 'Fighter', wonBattles: 15, wonNegotiations: 0, attrition: 12 },
    { name: 'Negotiator', wonBattles: 0, wonNegotiations: 2 },
  );

  await t.test(
    'full roster clamps tall content to the shared cap with inner scroll',
    () => {
      const { viewport } = render(1500, { changesMode: false });
      assert.equal(viewport.style.height, `${DEFAULT_RESTRICTED_GBG_HEIGHT}px`);
      assert.equal(viewport.style.overflowY, 'auto');
    },
  );

  await t.test(
    'changes-only clamps tall content to the SAME cap with inner scroll',
    () => {
      const roster = render(1500, { changesMode: false });
      const changes = render(719, { changesMode: true });
      assert.equal(changes.viewport.style.height, roster.viewport.style.height);
      assert.equal(
        changes.viewport.style.height,
        `${DEFAULT_RESTRICTED_GBG_HEIGHT}px`,
      );
      assert.equal(changes.viewport.style.overflowY, 'auto');
      assert.equal(changes.viewport.style.maxHeight, 'none');
    },
  );

  await t.test('short content keeps its natural height in both views', () => {
    const roster = render(200, { changesMode: false });
    const changes = render(200, { changesMode: true });
    assert.equal(roster.viewport.style.height, undefined);
    assert.equal(changes.viewport.style.height, undefined);
    assert.equal(changes.viewport.style.overflowY, 'auto');
  });

  await t.test(
    'the shared cap follows the user-resized battlegroundsSize',
    () => {
      globals.toolOptions.battlegroundsSize = 600;
      try {
        const roster = render(719, { changesMode: false });
        const changes = render(719, { changesMode: true });
        assert.equal(roster.viewport.style.height, '600px');
        assert.equal(
          changes.viewport.style.height,
          roster.viewport.style.height,
        );
      } finally {
        globals.toolOptions.battlegroundsSize = originalSize;
      }
    },
  );

  await t.test('the filter checkbox tracks the rendered view', () => {
    const changes = render(719, { changesMode: true });
    assert.equal(changes.checkbox.checked, true);
    assert.match(changes.target.innerHTML, /gbg-changes-full/);
    const roster = render(719, { changesMode: false });
    assert.equal(roster.checkbox.checked, false);
    assert.match(roster.target.innerHTML, /gbg-full-roster/);
  });
});
