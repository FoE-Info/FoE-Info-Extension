import assert from 'node:assert/strict';
import { test } from 'node:test';
import orchestrator from '../../src/js/msg/StartupService.js';
import { setWorld } from '../../src/js/state/cityMetadataCache.js';
import metadataStorePkg from '../../src/js/state/MetadataStore.js';
import { bindStartupMetadataLoading } from '../../src/js/ui/startupPanel.js';

const { MetadataStore } = metadataStorePkg;

bindStartupMetadataLoading();

const msg = {
  responseData: { city_map: { entities: [{ cityentity_id: 'pending' }] } },
};

function setup(options = {}) {
  const card = { innerHTML: '' };
  let complete;
  let value = 'intermediate';
  const render = () =>
    orchestrator.renderWhenStartupReady(() => (card.innerHTML = value));
  orchestrator.scheduleStartupRender({
    msg,
    citystats: card,
    getCityEntityDef: () => null,
    renderLiveCityStats: render,
    resolveMissingCityEntities: (_ids, callback) => {
      complete = callback;
    },
    onResolved: () => {
      value = 'final';
      render();
    },
    ...options,
  });
  return { card, render, complete: () => complete() };
}

test('metadata subscriber cannot replace spinner before aggregate completion', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const run = setup();
  run.render(); // The same guarded entrypoint used by the metadata subscriber.
  assert.match(run.card.innerHTML, /spinner-border/);
  run.complete();
  assert.equal(run.card.innerHTML, 'final');
});

test('completion releases barrier before synchronous startup recomputation', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let next;
  const first = setup({ onResolved: () => (next = setup()) });
  first.complete();
  next.render();
  assert.match(next.card.innerHTML, /spinner-border/);
  next.complete();
  assert.equal(next.card.innerHTML, 'final');
});

test('superseded completion cannot release the current startup barrier', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const first = setup();
  const current = setup();
  first.complete();
  current.render();
  assert.match(current.card.innerHTML, /spinner-border/);
  current.complete();
  assert.equal(current.card.innerHTML, 'final');
});

test('timeout retains spinner until actual completion, then recomputes', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const run = setup({ fallbackTimeoutMs: 10 });
  t.mock.timers.tick(10);
  run.render();
  assert.match(run.card.innerHTML, /spinner-border/);
  run.complete();
  assert.equal(run.card.innerHTML, 'final');
});

for (const rejects of [false, true]) {
  test(`settled resolver without callback releases barrier (rejects=${rejects})`, async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const run = setup({
      resolveMissingCityEntities: async () => {
        if (rejects) throw new Error('offline');
      },
    });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(run.card.innerHTML, 'intermediate');
  });
}

for (const reload of [false, true]) {
  test(`${reload ? 'reload' : 'world switch'} retires pending startup before the next map arrives`, async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    setWorld('en1');
    t.after(() => setWorld(null));
    const pending = Promise.withResolvers();
    const renders = [];
    setup({
      resolveMissingCityEntities: () => pending.promise,
      renderLiveCityStats: () => renders.push('old fallback'),
    });
    setWorld(reload ? 'en1' : 'en2', reload);
    pending.resolve();
    await pending.promise;
    assert.deepEqual(renders, []);
    const current = setup({ onResolved: () => renders.push('new') });
    current.render();
    assert.match(current.card.innerHTML, /spinner-border/);
    current.complete();
    current.complete();
    assert.deepEqual(renders, ['new']);
  });
}

test('metadata render subscription survives store reset, renders once, and cancels pending timer on unsubscribe', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const store = new MetadataStore();
  const calls = [];
  const unsubscribe = orchestrator.subscribeMetadataRenders({
    metadataStore: store,
    onRenderBuildingCollectionTimes: () => calls.push('times'),
    onRenderGalaxy: () => calls.push('galaxy'),
    onRenderLiveCityStats: () => calls.push('stats'),
    onRefreshStaleEntities: () => calls.push('stale'),
  });

  const flushYields = async () => {
    for (let i = 0; i < 3; i++) {
      await Promise.resolve();
      t.mock.timers.tick(0);
    }
    await Promise.resolve();
  };

  store.reset();
  store.notifySubscribers({ type: 'metadataUpdated' });
  t.mock.timers.tick(50);
  await flushYields();
  assert.deepEqual(calls, ['stale', 'times', 'galaxy', 'stats']);

  calls.length = 0;
  store.notifySubscribers({ type: 'metadataUpdated' });
  unsubscribe();
  t.mock.timers.tick(50);
  await flushYields();
  assert.deepEqual(calls, []);
});
