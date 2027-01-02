import assert from 'node:assert/strict';
import test from 'node:test';
import {
  indexEntityAliases,
  isEntityEqual,
  peekEntity,
  reportEntityLookup,
} from '../../src/js/state/entityResolver.js';

test('entityResolver - isEntityEqual deep equality', () => {
  assert.equal(isEntityEqual(null, null), true);
  assert.equal(isEntityEqual(undefined, undefined), true);
  assert.equal(isEntityEqual(null, {}), false);
  assert.equal(isEntityEqual({}, null), false);

  const objA = {
    id: 'building_1',
    size: { width: 3, length: 4 },
    tags: ['military'],
  };
  const objB = {
    id: 'building_1',
    size: { width: 3, length: 4 },
    tags: ['military'],
  };
  const objC = {
    id: 'building_1',
    size: { width: 3, length: 5 },
    tags: ['military'],
  };

  assert.equal(isEntityEqual(objA, objB), true);
  assert.equal(isEntityEqual(objA, objC), false);
  assert.equal(isEntityEqual(objA, { id: 'building_1' }), false);
});

test('entityResolver - indexEntityAliases and peekEntity prefix stripping', () => {
  const map = new Map();
  const entity = {
    id: 'building_entity_W_MultiAge_GrandTower',
    asset_id: 'grand_tower_asset',
    name: 'Grand Tower',
    entity_levels: [
      {
        id: 'grand_tower_lvl1',
        asset_id: 'grand_tower_lvl1_asset',
        name: 'Grand Tower L1',
      },
      { id: 'grand_tower_lvl2', name: 'Grand Tower L2' },
    ],
  };

  indexEntityAliases(map, entity);

  // Exact ID
  assert.equal(
    peekEntity(map, 'building_entity_W_MultiAge_GrandTower')?.name,
    'Grand Tower',
  );
  // Asset ID
  assert.equal(peekEntity(map, 'grand_tower_asset')?.name, 'Grand Tower');
  // Raw entity ID without prefix
  assert.equal(peekEntity(map, 'W_MultiAge_GrandTower')?.name, 'Grand Tower');
  // Clean ID
  assert.equal(peekEntity(map, 'GrandTower')?.name, 'Grand Tower');
  // Level IDs
  assert.equal(peekEntity(map, 'grand_tower_lvl1')?.name, 'Grand Tower L1');
  assert.equal(
    peekEntity(map, 'grand_tower_lvl1_asset')?.name,
    'Grand Tower L1',
  );
  assert.equal(peekEntity(map, 'grand_tower_lvl2')?.name, 'Grand Tower L2');

  // Null / missing lookups
  assert.equal(peekEntity(map, null), null);
  assert.equal(peekEntity(map, ''), null);
  assert.equal(peekEntity(map, 'unknown_id'), null);
});

test('entityResolver - reportEntityLookup bounded tracking', () => {
  const misses = new Set();

  reportEntityLookup(misses, 'building_missing_1', null);
  assert.equal(misses.has('building_missing_1'), false); // debug is disabled in test mode

  // When found, delete from misses
  misses.add('existing_id');
  reportEntityLookup(misses, 'existing_id', { id: 'existing_id' });
  assert.equal(misses.has('existing_id'), false);

  // Null safety
  reportEntityLookup(misses, null, null);
  reportEntityLookup(null, 'some_id', null);
});

test('entityResolver - replacement removes stale asset_id and entity_levels aliases without clobbering unrelated entities', () => {
  const map = new Map();
  const unrelated = {
    id: 'R_MultiAge_Tower',
    asset_id: 'shared_asset',
    name: 'Unrelated Tower',
  };
  indexEntityAliases(map, unrelated);

  const v1 = {
    id: 'W_MultiAge_Tower',
    asset_id: 'tower_v1_asset',
    name: 'Tower v1',
    entity_levels: [
      { id: 'tower_l1', asset_id: 'tower_l1_v1', name: 'L1 v1' },
      { id: 'tower_l2', asset_id: 'tower_l2_v1', name: 'L2 v1' },
    ],
  };
  indexEntityAliases(map, v1);

  // Unrelated entity keeps ownership of colliding cleanId 'Tower'.
  assert.equal(map.get('Tower'), unrelated);

  // Take over v1's asset_id with another entity to verify cleanup checks identity.
  const otherOwner = {
    id: 'W_MultiAge_Other',
    asset_id: 'tower_l1_v1',
    name: 'Other Owner',
  };
  indexEntityAliases(map, otherOwner);

  const v2 = {
    id: 'W_MultiAge_Tower',
    asset_id: 'tower_v2_asset',
    name: 'Tower v2',
    entity_levels: [{ id: 'tower_l1', asset_id: 'tower_l1_v2', name: 'L1 v2' }],
  };
  indexEntityAliases(map, v2);

  // Stale aliases owned by v1 are removed from the map index.
  assert.equal(map.has('tower_v1_asset'), false);
  assert.equal(peekEntity(map, 'tower_v1_asset'), null);
  assert.equal(map.has('tower_l2'), false);
  assert.equal(peekEntity(map, 'tower_l2'), null);
  assert.equal(map.has('tower_l2_v1'), false);
  assert.equal(peekEntity(map, 'tower_l2_v1'), null);

  // Current aliases resolve to v2.
  assert.equal(peekEntity(map, 'W_MultiAge_Tower')?.name, 'Tower v2');
  assert.equal(peekEntity(map, 'tower_v2_asset')?.name, 'Tower v2');
  assert.equal(peekEntity(map, 'tower_l1')?.name, 'L1 v2');
  assert.equal(peekEntity(map, 'tower_l1_v2')?.name, 'L1 v2');

  // Unrelated entities are untouched.
  assert.equal(map.get('Tower'), unrelated);
  assert.equal(map.get('tower_l1_v1'), otherOwner);
});

test('entityResolver - prefixed and unprefixed replacements clear stale aliases and refresh cleanId', () => {
  const map = new Map();

  // Prefixed -> unprefixed replacement
  indexEntityAliases(map, {
    id: 'building_entity_W_MultiAge_Keep',
    asset_id: 'keep_v1',
    name: 'Keep v1',
  });
  indexEntityAliases(map, {
    id: 'W_MultiAge_Keep',
    asset_id: 'keep_v2',
    name: 'Keep v2',
  });

  assert.equal(map.has('building_entity_W_MultiAge_Keep'), false);
  assert.equal(map.has('keep_v1'), false);
  assert.equal(
    peekEntity(map, 'building_entity_W_MultiAge_Keep')?.name,
    'Keep v2',
  );
  assert.equal(peekEntity(map, 'Keep')?.name, 'Keep v2');

  // Unprefixed -> prefixed replacement
  indexEntityAliases(map, {
    id: 'W_MultiAge_Fort',
    asset_id: 'fort_v1',
    name: 'Fort v1',
  });
  indexEntityAliases(map, {
    id: 'building_entity_W_MultiAge_Fort',
    asset_id: 'fort_v2',
    name: 'Fort v2',
  });

  assert.equal(map.has('fort_v1'), false);
  assert.equal(peekEntity(map, 'W_MultiAge_Fort')?.name, 'Fort v2');
  assert.equal(peekEntity(map, 'Fort')?.name, 'Fort v2');
});
