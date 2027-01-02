// Lifecycle suite for GreatBuildingRegistry: capacity bound, alias
// normalization, and world-switch reset.
//
// Every sub-test is written to fail against the pre-change code for a
// BEHAVIOURAL reason, using only API that exists before the change:
//
// - Capacity: the pre-change Map grew without bound, so 2000 registrations
//   produced far more entries than the documented cap. Asserted against
//   `getRegistry().size` (pre-existing) and a fallback cap of 512, so the red
//   is the missing bound itself, not a missing export.
// - Alias count: pre-change filed 2 shared keys for this entity ('1001_777'
//   and '777'); '0_777' only appears when the owner id is 0, which it is not
//   here. Expected 1, found 2.
// - World-switch reset: driven through bindNetworkBridge's OWN default, with
//   no resetSessionState supplied by the test. An earlier version of this file
//   passed its own resetSessionState into createWorldSwitcher, which proved
//   only that a hook the test itself injected was invoked — and passed against
//   the pre-change code, since createWorldSwitcher already called any hook it
//   was given. The reset is captured via the injected networkListeners hook,
//   so the default resolution is what is under test.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const registry = require('../../src/js/state/GreatBuildingRegistry.js');
const bridge = require('../../src/js/ui/networkBridge.js');
const metadataStorePkg = require('../../src/js/state/MetadataStore.js');
const metadataStore = metadataStorePkg.metadataStore || metadataStorePkg;

const { registerGreatBuilding, getGreatBuilding, reset, getRegistry } =
  registry;
const bindNetworkBridge = bridge.bindNetworkBridge;

const DOCUMENTED_CAPACITY = 512;
const slug = 'X_FutureEra_Landmark1';

const entityAt = (i) => ({
  id: 900000 + i,
  cityentity_id: slug,
  type: 'greatbuilding',
  player_id: 1000 + i,
  level: 10 + (i % 50),
  max_level: 11,
  connected: 1,
  state: {
    invested_forge_points: 100,
    forge_points_for_level_up: 1000,
  },
});

test('GreatBuildingRegistry lifecycle: bound, aliasing, world reset', async (t) => {
  t.beforeEach(() => {
    reset();
    metadataStore.reset();
  });

  await t.test('preserves tier when a partial update is registered', () => {
    const entity = { ...entityAt(1), currentTier: { value: 'gold' } };
    registerGreatBuilding(entity, 1001);
    registerGreatBuilding({ id: entity.id, level: 20 }, 1001);
    assert.equal(getGreatBuilding(1001, entity.id).currentTier.value, 'gold');
  });

  await t.test('infers gold or copper tier from metadata and level', () => {
    metadataStore.registerEntity({
      id: slug,
      type: 'greatbuilding',
      maxTier: { value: 'gold' },
      bonuses: [{ tier: { value: 'copper' } }, { tier: { value: 'gold' } }],
    });

    const copper = registerGreatBuilding(
      { id: 910001, cityentity_id: slug, type: 'greatbuilding', level: 99 },
      1001,
    );
    const gold = registerGreatBuilding(
      { id: 910002, cityentity_id: slug, type: 'greatbuilding', level: 100 },
      1001,
    );

    assert.equal(copper.currentTier.value, 'copper');
    assert.equal(gold.currentTier.value, 'gold');
  });

  await t.test('re-resolves a derived tier when level reaches 100', () => {
    metadataStore.registerEntity({
      id: slug,
      type: 'greatbuilding',
      maxTier: { value: 'gold' },
    });

    const level99 = registerGreatBuilding(
      { id: 910004, cityentity_id: slug, type: 'greatbuilding', level: 99 },
      1001,
    );
    assert.equal(level99.currentTier.value, 'copper');
    assert.equal(level99.currentTierDerived, true);

    const level100 = registerGreatBuilding({ id: 910004, level: 100 }, 1001);
    assert.equal(level100.currentTier.value, 'gold');
    assert.equal(level100.currentTierDerived, true);

    const explicitCopper = registerGreatBuilding(
      {
        id: 910005,
        cityentity_id: slug,
        type: 'greatbuilding',
        level: 99,
        currentTier: { value: 'copper' },
      },
      1001,
    );
    assert.equal(
      registerGreatBuilding({ id: 910005, level: 100 }, 1001).currentTier.value,
      'copper',
    );
    assert.equal(explicitCopper.currentTierDerived, false);
  });

  await t.test(
    'backfills tier when metadata arrives after the city entity',
    () => {
      registerGreatBuilding(
        { id: 910003, cityentity_id: slug, type: 'greatbuilding', level: 100 },
        1001,
      );
      assert.equal(getGreatBuilding(1001, 910003).currentTier, undefined);

      metadataStore.registerEntity({
        id: slug,
        type: 'greatbuilding',
        maxTier: { value: 'gold' },
      });

      assert.equal(getGreatBuilding(1001, 910003).currentTier.value, 'gold');
    },
  );

  await t.test(
    'does not inherit another player’s tier for a shared entity id',
    () => {
      const entity = { ...entityAt(1), currentTier: { value: 'gold' } };
      registerGreatBuilding(entity, 1001);
      registerGreatBuilding({ id: entity.id, level: 20 }, 2002);
      assert.equal(getGreatBuilding(2002, entity.id).currentTier, undefined);
    },
  );

  await t.test('registry stays bounded under a synthetic flood', () => {
    const COUNT = 2000;
    for (let i = 0; i < COUNT; i++) {
      registerGreatBuilding(entityAt(i), 1000 + i);
    }

    const size = getRegistry().size;
    // Fall back to the documented cap so this still fails on pre-change code,
    // where the export does not exist yet.
    const cap = registry.registryCapacity ?? DOCUMENTED_CAPACITY;
    assert.ok(size > 0, 'some entries registered');
    assert.ok(
      size <= cap,
      `registry must stay bounded: ${size} entries > cap ${cap}`,
    );

    // Newest entries must remain retrievable (nothing spuriously dropped).
    const newest = getGreatBuilding(1000 + COUNT - 1, 900000 + COUNT - 1);
    assert.ok(newest, 'newest entry survives the flood');
    assert.equal(newest.player_id, 1000 + COUNT - 1);
    assert.equal(newest.id, 900000 + COUNT - 1);
  });

  await t.test('one logical entry costs one canonical key', () => {
    const e = {
      id: 777,
      entity_id: 777,
      cityentity_id: slug,
      type: 'greatbuilding',
      player_id: 1001,
      level: 80,
      max_level: 85,
      connected: 1,
      state: {
        invested_forge_points: 1500,
        forge_points_for_level_up: 5000,
      },
    };
    assert.ok(registerGreatBuilding(e, 1001), 'registered');

    const shared = [...getRegistry().values()].filter(
      (v) => v && v.id === 777 && v.player_id === 1001,
    ).length;
    assert.equal(shared, 1, `expected exactly 1 shared key; found ${shared}`);

    // Owner lookup and ownerless fallback resolve to the same record.
    assert.equal(getGreatBuilding(1001, 777), getGreatBuilding(null, 777));
  });

  await t.test(
    're-registering an unchanged GB reuses the existing record and omits raw payload retention',
    () => {
      const entity = entityAt(42);
      const first = registerGreatBuilding(entity, 1042);
      const second = registerGreatBuilding({ ...entity }, 1042);
      assert.strictEqual(second, first);
      assert.equal('raw' in first, false);

      // A real progress change still produces an updated record.
      const updated = registerGreatBuilding(
        {
          ...entity,
          state: {
            invested_forge_points: 250,
            forge_points_for_level_up: 1000,
          },
        },
        1042,
      );
      assert.notStrictEqual(updated, first);
      assert.equal(updated.current, 250);
    },
  );

  await t.test(
    'world switch clears prior-world entries via the bridge default',
    async () => {
      registerGreatBuilding(entityAt(1), 3001);
      assert.ok(
        getGreatBuilding(3001, 900001),
        'prior-world entry is readable before switch',
      );

      // Capture the switch function the bridge hands to the network layer.
      // No resetSessionState is supplied: the DEFAULT is what must fire.
      //
      // bindNetworkBridge resolves dependency defaults through safeRequire,
      // which is a deliberate no-op unless __webpack_require__ exists
      // (networkBridge.js:12) — the loader is a webpack concern. Defining the
      // global is therefore required to exercise the real default path here,
      // rather than handing the test its own hook and proving nothing. node
      // --test runs each file in its own process, so this does not leak.
      globalThis.__webpack_require__ = () => {};
      t.after(() => {
        delete globalThis.__webpack_require__;
      });

      let switchToWorld;
      bindNetworkBridge({
        storage: {
          setWorld() {},
          registerKnownWorld() {},
          isPlayableWorld: () => true,
          getWorldSettings: async () => ({}),
        },
        networkListeners: (deps) => {
          switchToWorld = deps.switchToWorld;
        },
      });
      assert.equal(
        typeof switchToWorld,
        'function',
        'bridge exposed a switch fn',
      );

      await switchToWorld('zz1');

      assert.equal(
        getGreatBuilding(3001, 900001),
        null,
        'previous world entry must not survive a world switch',
      );
      assert.equal(
        getRegistry().size,
        0,
        'registry must be empty after switch',
      );
    },
  );

  await t.test(
    'eviction removes stale alias buckets and prevents resurrection on re-registration',
    () => {
      const cap = registry.registryCapacity ?? DOCUMENTED_CAPACITY;
      registerGreatBuilding({ ...entityAt(0), id: 100, entity_id: 555 }, 1001);
      assert.equal(getGreatBuilding(1001, 100)?.id, 100);
      assert.equal(getGreatBuilding(null, 555)?.id, 100);

      for (let i = 1; i <= cap; i++) {
        registerGreatBuilding(entityAt(i), 2000 + i);
      }

      assert.equal(getGreatBuilding(1001, 100), null);
      assert.equal(getGreatBuilding(null, 100), null);
      assert.equal(getGreatBuilding(null, 555), null);
      assert.equal(registry.getAliasIndex().has('100'), false);
      assert.equal(registry.getAliasIndex().has('555'), false);

      registerGreatBuilding({ ...entityAt(0), id: 100, entity_id: 556 }, 1001);
      assert.equal(
        getGreatBuilding(null, 555),
        null,
        'evicted alias bucket 555 must not resurrect after re-registration',
      );
      assert.equal(registry.getAliasIndex().has('555'), false);
      assert.equal(getGreatBuilding(null, 556)?.id, 100);
      assert.equal(registry.getAliasIndex().get('556')?.has('1001_100'), true);
    },
  );

  await t.test(
    'eviction removes underscore-containing primary eid buckets from the alias index',
    () => {
      const cap = registry.registryCapacity ?? DOCUMENTED_CAPACITY;
      registerGreatBuilding(
        { city_entity_id: slug, type: 'greatbuilding', level: 10 },
        1001,
      );
      assert.equal(registry.getAliasIndex().has(slug), true);

      for (let i = 1; i <= cap; i++) {
        registerGreatBuilding(entityAt(i), 2000 + i);
      }

      assert.equal(getGreatBuilding(1001, slug), null);
      assert.equal(getGreatBuilding(null, slug), null);
      assert.equal(registry.getAliasIndex().has(slug), false);
    },
  );

  await t.test(
    'alias-changing re-registration retires superseded alias buckets',
    () => {
      const base = { ...entityAt(1), id: 100, entity_id: 888 };
      registerGreatBuilding(base, 1001);
      assert.equal(getGreatBuilding(null, 888)?.id, 100);
      assert.equal(registry.getAliasIndex().has('888'), true);

      // Re-register with same level and entity_id aligned to id.
      registerGreatBuilding({ ...base, entity_id: 100 }, 1001);
      assert.equal(
        getGreatBuilding(null, 888),
        null,
        'superseded alias bucket 888 must be retired when entity_id matches id',
      );
      assert.equal(registry.getAliasIndex().has('888'), false);
      assert.equal(getGreatBuilding(1001, 100)?.id, 100);
      assert.equal(getGreatBuilding(null, 100)?.id, 100);

      // Re-register with a new alias and updated level.
      registerGreatBuilding({ ...base, entity_id: 889, level: 25 }, 1001);
      assert.equal(getGreatBuilding(null, 889)?.level, 25);
      registerGreatBuilding({ ...base, entity_id: 890, level: 26 }, 1001);
      assert.equal(
        getGreatBuilding(null, 889),
        null,
        'superseded alias bucket 889 must be retired when alias changes',
      );
      assert.equal(registry.getAliasIndex().has('889'), false);
      assert.equal(getGreatBuilding(null, 890)?.level, 26);
      assert.equal(registry.getAliasIndex().get('890')?.has('1001_100'), true);
    },
  );

  await t.test(
    'world switch clears alias buckets and owner-0 precedence survives LRU touches',
    async () => {
      registerGreatBuilding({ ...entityAt(1), id: 200, level: 10 }, 0);
      registerGreatBuilding({ ...entityAt(1), id: 200, level: 20 }, 1001);
      // Touch owner copy; owner-0 record must remain preferred for ownerless lookup.
      assert.equal(getGreatBuilding(1001, 200)?.level, 20);
      assert.equal(getGreatBuilding(null, 200)?.player_id, 0);

      registerGreatBuilding({ ...entityAt(2), id: 300, entity_id: 650 }, 3001);
      assert.equal(getGreatBuilding(null, 650)?.id, 300);

      globalThis.__webpack_require__ = () => {};
      t.after(() => {
        delete globalThis.__webpack_require__;
      });

      let switchToWorld;
      bindNetworkBridge({
        storage: {
          setWorld() {},
          registerKnownWorld() {},
          isPlayableWorld: () => true,
          getWorldSettings: async () => ({}),
        },
        networkListeners: (deps) => {
          switchToWorld = deps.switchToWorld;
        },
      });

      await switchToWorld('zz1');
      registerGreatBuilding({ ...entityAt(2), id: 300, entity_id: 651 }, 3001);
      assert.equal(getGreatBuilding(null, 650), null);
      assert.equal(getGreatBuilding(null, 651)?.id, 300);
    },
  );
});
