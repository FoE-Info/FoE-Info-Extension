const { cachedEntities, liveRevisions } = require('./cityMetadataCache.js');
/**
 * storageMetadataHydrator.js
 *
 * Handles hydration and cache synchronization for definition tables,
 * lookup registries, and city entities from browser storage.
 * Decoupled from storageListener.js.
 */

const { metadataStore: store } = require('./MetadataStore.js');

function missingDefs(defs) {
  return Object.fromEntries(
    Object.entries(defs).filter(([key, data]) => {
      const id = data?.id || key;
      return (
        !store.peekEntity(id) && !liveRevisions.has('building_entity_' + id)
      );
    }),
  );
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

  switch (key) {
    case 'ResourceDefs':
      deps.setResourceDefs?.(value);
      return true;

    case 'BuildingEntityLookup':
      for (const [id, url] of Object.entries(value)) {
        const current =
          metadataStore?.getLookupUrl?.(id) ||
          deps.BuildingEntityLookup?.[id] ||
          url;
        if (deps.BuildingEntityLookup) deps.BuildingEntityLookup[id] = current;
        metadataStore?.registerLookupUrl?.(id, current);
      }
      return true;

    case 'AllyDefs':
      if (deps.AllyDefs) {
        Object.assign(deps.AllyDefs, value);
      }
      return true;

    case 'ResearchDefs':
      if (deps.ResearchDefs) {
        Object.assign(deps.ResearchDefs, value);
      }
      return true;

    case 'MilitaryDefs':
      if (deps.MilitaryDefs) {
        Object.assign(deps.MilitaryDefs, value);
      }
      return true;

    case 'MetaIds':
      if (deps.MetaIds) {
        Object.assign(deps.MetaIds, value);
      }
      return true;

    case 'playerNameCache':
      if (deps.playerNameCache) {
        Object.assign(deps.playerNameCache, value);
      }
      return true;

    case 'deletedPlayerIds':
      if (deps.deletedPlayerIds) {
        Object.assign(deps.deletedPlayerIds, value);
      }
      return true;

    default:
      return false;
  }
}

/**
 * Hydrates city entity definitions from storage snapshot (Pass 2) and resolves pending startup.
 *
 * @param {Object} result - Storage key/value snapshot
 * @param {Object} deps - Resolved dependencies
 */
function hydrateCityEntitiesFromSnapshot(result, deps = {}) {
  if (!result || typeof result !== 'object') return;

  const entityList = cachedEntities(result['metadata:cityEntities'], store);
  const hasCityEntityDefs =
    result.CityEntityDefs && typeof result.CityEntityDefs === 'object';

  const pendingStartupMsg = deps.getPendingStartupMsg?.();
  if (!hasCityEntityDefs && !entityList.length && !pendingStartupMsg) return;

  if (hasCityEntityDefs) {
    deps.processMetadataData?.(missingDefs(result.CityEntityDefs));
  }
  if (entityList.length) deps.processMetadataData?.(entityList);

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
  if (key === 'CityEntityDefs') {
    if (newValue && typeof newValue === 'object') {
      deps.processMetadataData?.(missingDefs(newValue));
      deps.setMetadataLoaded?.(true);
      const lastStartupMsg =
        deps.getLastStartupMsg?.() || deps.getServiceLastStartupMsg?.();
      if (lastStartupMsg) {
        deps.startupService?.(lastStartupMsg);
      }
      return true;
    }
  } else if (key === 'metadata:cityEntities') {
    if (newValue?.entries && typeof newValue.entries === 'object') {
      const entityList = cachedEntities(newValue, store);
      if (!entityList.length) return true;
      deps.processMetadataData?.(entityList);
      deps.setMetadataLoaded?.(true);
      const lastStartupMsg =
        deps.getLastStartupMsg?.() || deps.getServiceLastStartupMsg?.();
      if (lastStartupMsg) {
        deps.startupService?.(lastStartupMsg);
      }
      return true;
    }
  }
  return false;
}

module.exports = {
  hydrateLookupDefinitions,
  hydrateCityEntitiesFromSnapshot,
  hydrateCityEntitiesFromChange,
};
module.exports.default = module.exports;
