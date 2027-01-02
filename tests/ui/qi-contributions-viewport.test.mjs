import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import * as globals from '../../src/js/fn/globals.mjs';
import quantumPkg from '../../src/js/ui/quantumPanel.js';

const { renderQuantumContributionsCard, applyContributionsSizing } =
  quantumPkg.default || quantumPkg;

function createMockElement(id = '') {
  const listeners = new Map();
  return {
    id,
    innerHTML: '',
    style: {},
    className: '',
    checked: false,
    value: '',
    classList: {
      contains: () => false,
      add() {},
      remove() {},
    },
    addEventListener(event, fn) {
      listeners.set(event, [fn]);
    },
    dispatchEvent(event) {
      for (const fn of listeners.get(event?.type || event) || []) fn(event);
    },
  };
}

function mountCard() {
  const domStore = new Map();
  const contributions = createMockElement('quantumContributions');
  const viewport = createMockElement('qiContributionsCollapse');
  const checkbox = createMockElement('showQIchanges');
  domStore.set('quantumContributions', contributions);
  domStore.set('qiContributionsCollapse', viewport);
  domStore.set('showQIchanges', checkbox);
  globalThis.document = {
    getElementById(id) {
      if (!domStore.has(id)) domStore.set(id, createMockElement(id));
      return domStore.get(id);
    },
    createElement: createMockElement,
  };
  return { contributions, viewport, checkbox };
}

const changedMembers = () => [
  {
    playerId: 1001,
    name: 'PlayerAlpha',
    progressContribution: 13120,
    progressDiff: 1890,
    actionPoints: 4602900,
    actionPointsDiff: 662300,
  },
  {
    playerId: 1002,
    name: 'PlayerBeta',
    progressContribution: 6990,
    progressDiff: 1070,
    actionPoints: 2455300,
    actionPointsDiff: 375900,
  },
];

const toolOptions = globals.getToolOptions();
let originalSize;
let originalHeights;

beforeEach(() => {
  originalSize = toolOptions.qiContributionsSize;
  originalHeights = toolOptions.panelHeights;
});

afterEach(() => {
  toolOptions.qiContributionsSize = originalSize;
  if (originalHeights === undefined) delete toolOptions.panelHeights;
  else toolOptions.panelHeights = originalHeights;
});

describe('QI contributions viewport', () => {
  it('clamps both filter views to one shared cap with inner scroll', () => {
    const el = createMockElement();
    applyContributionsSizing(el);
    assert.equal(el.style.height, 'auto');
    assert.equal(el.style.maxHeight, '480px');
    assert.equal(el.style.overflowY, 'auto');
  });

  it('renders changes-only with the shared clamp, not the escaping branch', () => {
    const { viewport, checkbox } = mountCard();
    renderQuantumContributionsCard(changedMembers(), 1760000000000);
    checkbox.checked = true;
    checkbox.dispatchEvent({ type: 'change' });

    assert.equal(viewport.style.overflowY, 'auto');
    assert.equal(viewport.style.maxHeight, '480px');
    assert.notEqual(viewport.style.maxHeight, 'none');
    assert.equal(viewport.style.height, 'auto');

    checkbox.checked = false;
    checkbox.dispatchEvent({ type: 'change' });
    assert.equal(viewport.style.maxHeight, '480px');
    assert.equal(viewport.style.overflowY, 'auto');
  });

  it('a dragged contributions size moves the single cap for both views', () => {
    toolOptions.qiContributionsSize = 620;
    const el = createMockElement();
    applyContributionsSizing(el);
    assert.equal(el.style.maxHeight, '620px');
  });

  it('sub-floor or garbage persisted sizes fall back to the default cap', () => {
    for (const stored of [120, 50, undefined, null, 'tall']) {
      toolOptions.qiContributionsSize = stored;
      const el = createMockElement();
      applyContributionsSizing(el);
      assert.equal(el.style.maxHeight, '480px');
    }
  });

  it('ignores the legacy raw panelHeights store for this panel', () => {
    toolOptions.panelHeights = { qiContributionsCollapse: 50 };
    const el = createMockElement();
    applyContributionsSizing(el);
    assert.equal(el.style.maxHeight, '480px');
    assert.equal(el.style.height, 'auto');
  });
});
