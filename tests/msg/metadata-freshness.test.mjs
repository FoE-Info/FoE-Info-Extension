import assert from 'node:assert/strict';
import { test } from 'node:test';
import resolver from '../../src/js/msg/MetadataResolver.js';
import { scheduleStartupRender } from '../../src/js/msg/StartupService.js';

const week = 7 * 24 * 60 * 60 * 1000;

// Characterize today's policy. A URL change is a synthetic revision signal,
// not evidence that the live CDN uses it as a version guarantee.
for (const [
  scenario,
  age,
  expected,
  { late = false, schema = 1, versioned = false } = {},
] of [
  ['changed recognized revision', 1, 'new', { versioned: true }],
  [
    'changed recognized revision after startup',
    1,
    'new',
    { late: true, versioned: true },
  ],
  ['changed lookup before startup', 1, 'old'],
  ['changed lookup after startup', 1, 'old', { late: true }],
  ['exactly seven days', week, 'old'],
  ['past seven days', week + 1, 'new'],
  ['incompatible storage schema', 1, 'new', { schema: 2 }],
]) {
  test(`city metadata freshness: ${scenario}`, async (t) => {
    const id = 'synthetic_' + age + '_' + scenario.replaceAll(' ', '_');
    const base =
      'https://example.invalid/metadata?id=building_entity_' + id + '-';
    const oldUrl =
      versioned ? base + 'a'.repeat(40) : `https://example.invalid/${id}/old`;
    const newUrl =
      versioned ? base + 'b'.repeat(40) : `https://example.invalid/${id}/new`;
    const key = 'metadata:cityEntities';
    let now = 2 * week;
    t.mock.method(Date, 'now', () => now);
    let disk = {};
    const storage = () => ({
      get: async () => structuredClone(disk),
      set: async (value) => {
        disk = structuredClone(value);
      },
    });
    const previous = globalThis.chrome;
    globalThis.chrome = { storage: { local: storage() } };
    t.after(() => {
      if (previous === undefined) delete globalThis.chrome;
      else globalThis.chrome = previous;
    });
    const requests = [];
    t.mock.method(globalThis, 'fetch', async (url) => {
      requests.push(url);
      return {
        ok: true,
        json: async () => ({ id, name: url === oldUrl ? 'old' : 'new' }),
      };
    });
    const lookup = { [id]: oldUrl };
    const defs = {};
    const resolve = (ids, update) =>
      resolver.resolveMissingCityEntities(
        ids,
        update,
        lookup,
        defs,
        (entity) => {
          defs[entity.id] = entity;
        },
      );
    await resolve([id]);
    assert.equal(disk[key].entries[id].data.name, 'old');

    if (versioned) assert.equal(disk[key].entries[id].revision, 'a'.repeat(40));
    delete defs[id];
    globalThis.chrome.storage.local = storage();
    now += age;
    disk[key].version = schema;
    if (late) delete lookup[id];
    else lookup[id] = newUrl;
    const renders = [];
    let pending;
    scheduleStartupRender({
      msg: {
        responseData: { city_map: { entities: [{ cityentity_id: id }] } },
      },
      getCityEntityDef: (key) => defs[key],
      resolveMissingCityEntities: (ids, update) => {
        pending = resolve(ids, update);
        return pending;
      },
      onResolved: () => renders.push(defs[id]?.name),
      renderLiveCityStats: () => renders.push('fallback'),
    });
    await pending;
    assert.deepEqual(renders, [late ? 'old' : expected]);
    if (late) {
      lookup[id] = newUrl;
      // Unrecognized URLs keep the in-memory definition; recognized revisions refresh it.
      now += week;
      await resolve([id]);
    }
    assert.equal(defs[id].name, expected);
    assert.equal(
      disk[key].entries[id].data.name,
      schema === 1 ? expected : 'old',
    );
    assert.deepEqual(
      requests,
      expected === 'new' ? [oldUrl, newUrl] : [oldUrl],
    );
  });
}
