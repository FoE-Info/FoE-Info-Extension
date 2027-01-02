/**
 * entityResolver.js
 *
 * Entity lookup, alias normalization, deep comparison, and cache-miss diagnostics
 * for Forge of Empires building and city entity metadata.
 */

const { cleanEntityId } = require('./cityMetadataCache.js');

let logger = null;
let isDebugEnabled = () => false;
try {
  const logging = require('../utils/logger.js');
  logger = logging.createLogger('entityResolver');
  isDebugEnabled = logging.isDebugEnabled;
} catch {}

function isEntityEqual(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (let i = 0; i < keysA.length; i++) {
    const key = keysA[i];
    const valA = a[key];
    const valB = b[key];
    if (valA === valB) continue;
    if (
      typeof valA === 'object' &&
      typeof valB === 'object' &&
      valA !== null &&
      valB !== null
    ) {
      if (JSON.stringify(valA) !== JSON.stringify(valB)) return false;
    } else {
      return false;
    }
  }
  return true;
}

const indexedAliases = new WeakMap();

function getAliasLedger(entitiesMap) {
  let ledger = indexedAliases.get(entitiesMap);
  if (!ledger) {
    ledger = new Map();
    indexedAliases.set(entitiesMap, ledger);
  }
  return ledger;
}

function indexEntityAliases(entitiesMap, entity) {
  if (!entitiesMap || !entity || !entity.id) return;

  const rawEntityId =
    typeof entity.id === 'string' ?
      entity.id.replace(/^building_entity_/, '')
    : entity.id;

  const previous =
    entitiesMap.get(entity.id) ||
    (rawEntityId !== entity.id ? entitiesMap.get(rawEntityId) : null) ||
    (typeof rawEntityId === 'string' ?
      entitiesMap.get(`building_entity_${rawEntityId}`)
    : null);

  const ledger = getAliasLedger(entitiesMap);
  const priorEntries = ledger.get(rawEntityId);
  if (priorEntries) {
    for (const [key, value] of priorEntries) {
      if (entitiesMap.get(key) === value) {
        entitiesMap.delete(key);
      }
    }
    ledger.delete(rawEntityId);
  }

  const nextEntries = new Map();
  const setAlias = (key, value) => {
    entitiesMap.set(key, value);
    nextEntries.set(key, value);
  };

  setAlias(entity.id, entity);

  if (entity.asset_id) {
    setAlias(entity.asset_id, entity);
  }

  // Index sub-levels if present
  if (Array.isArray(entity.entity_levels)) {
    entity.entity_levels.forEach((lvl) => {
      if (lvl && lvl.id) {
        const merged = { ...lvl, name: lvl.name || entity.name };
        setAlias(lvl.id, merged);
        if (lvl.asset_id) setAlias(lvl.asset_id, merged);
      }
    });
  }

  // Strip building_entity_ prefix alias and register cleanId fallback
  // (peekEntity normalizes W_/R_/M_ prefixes down to cleanId on read).
  if (typeof entity.id === 'string') {
    if (rawEntityId !== entity.id) setAlias(rawEntityId, entity);

    const cleanId = cleanEntityId(rawEntityId);
    if (cleanId && cleanId !== entity.id && cleanId !== rawEntityId) {
      const cur = entitiesMap.get(cleanId);
      if (!cur || cur === previous) setAlias(cleanId, entity);
    }
  }

  ledger.set(rawEntityId, nextEntries);
}

function peekEntity(entitiesMap, id) {
  if (!entitiesMap || !id) return null;
  let found =
    entitiesMap.get(id) ||
    entitiesMap.get(`building_entity_${id}`) ||
    entitiesMap.get(String(id).replace(/^building_entity_/, '')) ||
    null;

  if (!found && typeof id === 'string') {
    const cleanId = cleanEntityId(id);
    if (cleanId) {
      found =
        entitiesMap.get(cleanId) ||
        entitiesMap.get(`W_MultiAge_${cleanId}`) ||
        entitiesMap.get(`R_MultiAge_${cleanId}`) ||
        entitiesMap.get(`M_MultiAge_${cleanId}`) ||
        entitiesMap.get(`M_AllAge_${cleanId}`) ||
        null;
    }
  }
  return found;
}

function reportEntityLookup(reportedMissesSet, id, found) {
  if (!id) return;
  if (found) {
    reportedMissesSet?.delete(id);
  } else if (isDebugEnabled() && !reportedMissesSet?.has(id)) {
    // Bound diagnostic bookkeeping; this never caches a lookup result.
    if (reportedMissesSet && reportedMissesSet.size >= 4096) {
      reportedMissesSet.delete(reportedMissesSet.values().next().value);
    }
    reportedMissesSet?.add(id);
    logger?.debug('Cache miss for entity:', id);
  }
}

module.exports = {
  isEntityEqual,
  indexEntityAliases,
  peekEntity,
  reportEntityLookup,
};
