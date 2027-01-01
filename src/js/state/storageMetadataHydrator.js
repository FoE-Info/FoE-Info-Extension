const {
  cachedEntries,
  entityKey,
  getWorld,
  liveRevisions,
  markRevision,
  worldKey,
} = require('./cityMetadataCache.js');
/**
 * storageMetadataHydrator.js
 *
 * Handles hydration and cache synchronization for definition tables,
 * lookup registries, and city entities from browser storage.
 * Decoupled from storageListener.js.
 */

const { metadataStore: store } = require('./MetadataStore.js');

const ASSIGN_KEYS = [
  'AllyDefs',
  'ResearchDefs',
  'MilitaryDefs',
  'MetaIds',
  'playerNameCache',
  'deletedPlayerIds',
];

function missingDefs(defs) {
  return Object.fromEntries(
    Object.entries(defs).filter(([key, data]) => {
      const id = data?.id || key;
      return !store.peekEntity(id) && !liveRevisions.has(entityKey(id));
    }),
  );
}

function applyCachedEntries(entries, deps) {
  if (!entries.length) return;
  deps.processMetadataData?.(entries.map((entry) => entry.data));
  for (const entry of entries) markRevision(entry.data.id, entry.revision);
}

/**
 * Hydrates definition lookups and auxiliary caches.
 *
 * @param {string} key - Storage key
 * @param {*} value - Storage value
 * @param {Object} deps - Resolved dependencies
 * @param {Object} [metadataStore] - Metadata store reference
 * @returns {boolean} True if the key was handled as a lookup/definition
 */
function hydrateLookupDefinitions(key, value, deps = {}, metadataStore = null) {
  if (!value || typeof value !== 'object') return false;

  if (key === 'ResourceDefs') {
    deps.setResourceDefs?.(value);
    return true;
  }

  if (
    key === 'BuildingEntityLookup' ||
    key.startsWith('BuildingEntityLookup:')
  ) {
    const scoped = key.length > 20;
    if (scoped && key.slice(21) !== getWorld()) return true;
    for (const [id, url] of Object.entries(value)) {
      if (scoped && liveRevisions.has(entityKey(id))) continue;
      const current =
        scoped ? url : (
          metadataStore?.getLookupUrl?.(id) ||
          deps.BuildingEntityLookup?.[id] ||
          url
        );
      if (deps.BuildingEntityLookup) deps.BuildingEntityLookup[id] = current;
      metadataStore?.registerLookupUrl?.(id, current);
    }
    return true;
  }

  if (ASSIGN_KEYS.includes(key)) {
    if (deps[key]) Object.assign(deps[key], value);
    return true;
  }

  return false;
}

/**
 * Hydrates city entity definitions from storage snapshot (Pass 2) and resolves pending startup.
 *
 * @param {Object} result - Storage key/value snapshot
 * @param {Object} deps - Resolved dependencies
 */
function hydrateCityEntitiesFromSnapshot(result, deps = {}) {
  if (!result || typeof result !== 'object') return;

  const scopedKey = worldKey('metadata:cityEntities');
  const primary =
    scopedKey !== 'metadata:cityEntities' && result[scopedKey] ?
      cachedEntries(result[scopedKey], store)
    : [];
  const seen = new Set(primary.map((entry) => entry.data.id));
  const fallback = cachedEntries(result['metadata:cityEntities'], store).filter(
    (entry) => !seen.has(entry.data.id),
  );
  const entries = [...primary, ...fallback];
  const hasCityEntityDefs =
    result.CityEntityDefs && typeof result.CityEntityDefs === 'object';

  const pendingStartupMsg = deps.getPendingStartupMsg?.();
  if (!hasCityEntityDefs && !entries.length && !pendingStartupMsg) return;

  if (hasCityEntityDefs) {
    deps.processMetadataData?.(missingDefs(result.CityEntityDefs));
  }
  applyCachedEntries(entries, deps);

  deps.setMetadataLoaded?.(true);
  const lastStartupMsg =
    deps.getLastStartupMsg?.() || deps.getServiceLastStartupMsg?.();
  const targetMapEntities = lastStartupMsg?.responseData?.city_map?.entities;
  if (targetMapEntities) {
    deps.resolveMissingCityEntitiesFromMap?.(targetMapEntities);
  }

  const startupMsgToProcess = pendingStartupMsg || lastStartupMsg;
  if (startupMsgToProcess) {
    deps.setLastStartupMsg?.(startupMsgToProcess);
    deps.startupService?.(startupMsgToProcess);
    if (pendingStartupMsg) {
      deps.setPendingStartupMsg?.(null);
    }
    deps.renderLiveCityStats?.();
  }
}

/**
 * Hydrates city entities when triggered by a live storage change event.
 *
 * @param {string} key - Changed storage key
 * @param {*} newValue - New storage value
 * @param {Object} deps - Resolved dependencies
 * @returns {boolean} True if the key was a city entity change
 */
function hydrateCityEntitiesFromChange(key, newValue, deps = {}) {
  const isLegacy = key === 'CityEntityDefs';
  const isMeta =
    key === 'metadata:cityEntities' || key.startsWith('metadata:cityEntities:');
  if (!isLegacy && !isMeta) return false;

  if (isLegacy) {
    if (!newValue || typeof newValue !== 'object') return false;
    deps.processMetadataData?.(missingDefs(newValue));
  } else {
    if (key.length > 21 && key !== worldKey('metadata:cityEntities'))
      return true;
    if (!newValue?.entries || typeof newValue.entries !== 'object')
      return false;
    const entries = cachedEntries(newValue, store);
    if (!entries.length) return true;
    applyCachedEntries(entries, deps);
  }

  deps.setMetadataLoaded?.(true);
  const lastStartupMsg =
    deps.getLastStartupMsg?.() || deps.getServiceLastStartupMsg?.();
  if (lastStartupMsg) deps.startupService?.(lastStartupMsg);
  return true;
}

module.exports = {
  hydrateLookupDefinitions,
  hydrateCityEntitiesFromSnapshot,
  hydrateCityEntitiesFromChange,
};
module.exports.default = module.exports;
