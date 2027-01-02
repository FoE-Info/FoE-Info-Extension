/** Fetches, resolves, and ingests live game metadata payloads. */
const { metadataStore } = require('../state/MetadataStore.js');

const resolver = require('./MetadataResolver.js');
const { messageDispatcher } = require('../protocol/MessageDispatcher.js');

let postBackgroundTask = (fn) => setTimeout(fn, 0);
try {
  const scheduler = require('../utils/scheduler.js');
  if (typeof scheduler.postBackgroundTask === 'function') {
    postBackgroundTask = scheduler.postBackgroundTask;
  }
} catch {}

let defaultState = {};
try {
  defaultState = require('../state/state.mjs');
} catch {
  // Defensive fallback for environments where state.js is not loaded or during Node testing
}

const AllyDefs = defaultState.AllyDefs || {};
const BoostMetadataDefs = defaultState.BoostMetadataDefs || [];
const BuildingEntityLookup = defaultState.BuildingEntityLookup || {};
const CastleDefs = defaultState.CastleDefs || [];
const CityEntityDefs = defaultState.CityEntityDefs || {};
const MilitaryDefs = defaultState.MilitaryDefs || {};
const ResearchDefs = defaultState.ResearchDefs || {};
const SelectionKitDefs = defaultState.SelectionKitDefs || [];
const VolcanoProvinceDefs =
  metadataStore.volcanoProvinces || defaultState.VolcanoProvinceDefs || [];
const WaterfallProvinceDefs =
  metadataStore.waterfallProvinces || defaultState.WaterfallProvinceDefs || [];
const BuildingDefs =
  metadataStore.buildingDefs || defaultState.BuildingDefs || [];

const { getEntityId, processCityEntity } = resolver;
function handleBattlegroundMap(
  mapObj,
  VolcanoProvinceDefs,
  WaterfallProvinceDefs,
) {
  if (!mapObj || typeof mapObj !== 'object') return;
  const mapId = String(
    mapObj.id ||
      mapObj.mapId ||
      mapObj.name ||
      (mapObj.map && mapObj.map.id) ||
      '',
  ).toLowerCase();
  const rawProvinces = mapObj.provinces || (mapObj.map && mapObj.map.provinces);
  if (!rawProvinces) return;

  const target =
    mapId.includes('volcano') ? VolcanoProvinceDefs
    : mapId.includes('waterfall') ? WaterfallProvinceDefs
    : null;

  if (!target) return;

  const provinceList =
    Array.isArray(rawProvinces) ? rawProvinces : (
      Object.entries(rawProvinces).map(([k, v]) => ({
        id: v.id !== undefined ? v.id : Number(k),
        ...v,
      }))
    );

  target.length = 0;
  for (const p of provinceList) {
    if (!p || typeof p !== 'object') continue;
    const provId =
      p.id !== undefined ? p.id
      : p.provinceId !== undefined ? p.provinceId
      : null;
    const normalized = {
      ...p,
      id: provId !== null ? provId : p.id,
      name: p.name || p.title || '',
      connections:
        Array.isArray(p.connections) ? p.connections
        : Array.isArray(p.connectedProvinces) ? p.connectedProvinces
        : [],
      totalBuildingSlots:
        p.totalBuildingSlots !== undefined ? p.totalBuildingSlots
        : p.slots !== undefined ? p.slots
        : 0,
    };
    target.push(normalized);
  }
}

function handleBattlegroundBuilding(b, BuildingDefs) {
  if (!b || typeof b !== 'object') return;
  const bId =
    b.id !== undefined ? b.id
    : b.buildingId !== undefined ? b.buildingId
    : b.identifier;
  if (bId === undefined || bId === null) return;

  const normalized = {
    ...b,
    id: bId,
    buildingId: b.buildingId !== undefined ? b.buildingId : bId,
    name: b.name || b.title || b.name_key || '',
  };

  const num = Number(bId);
  if (!Number.isNaN(num) && Number.isInteger(num) && num >= 0) {
    BuildingDefs[num] = normalized;
  } else {
    BuildingDefs[bId] = normalized;
    if (!BuildingDefs.includes(normalized)) {
      BuildingDefs.push(normalized);
    }
  }
}

function ingestBattlegroundMapMetadata(
  msg,
  VolcanoProvinceDefs,
  WaterfallProvinceDefs,
) {
  const data = msg.responseData || msg;
  if (Array.isArray(data)) {
    data.forEach((m) =>
      handleBattlegroundMap(m, VolcanoProvinceDefs, WaterfallProvinceDefs),
    );
  } else if (Array.isArray(data.maps)) {
    data.maps.forEach((m) =>
      handleBattlegroundMap(m, VolcanoProvinceDefs, WaterfallProvinceDefs),
    );
  } else {
    handleBattlegroundMap(data, VolcanoProvinceDefs, WaterfallProvinceDefs);
  }
}

function ingestBattlegroundBuildingMetadata(msg, BuildingDefs) {
  const payload = msg.responseData || msg;
  if (Array.isArray(payload)) {
    payload.forEach((b) => handleBattlegroundBuilding(b, BuildingDefs));
  } else if (Array.isArray(payload.buildings)) {
    payload.buildings.forEach((b) =>
      handleBattlegroundBuilding(b, BuildingDefs),
    );
  } else if (payload.buildings && typeof payload.buildings === 'object') {
    Object.entries(payload.buildings).forEach(([k, v]) => {
      if (v && typeof v === 'object') {
        handleBattlegroundBuilding(
          { id: k, buildingId: k, ...v },
          BuildingDefs,
        );
      }
    });
  } else {
    handleBattlegroundBuilding(payload, BuildingDefs);
  }
}

const IGNORED_CLASSES = new Set(['QuestTabMetadata', 'InfoScreen']);

function processResearchMetadata(data) {
  const pending = [data];
  while (pending.length) {
    const item = pending.pop();
    if (!item || typeof item !== 'object') continue;
    if (item.__class__ === 'ResearchTechnology') {
      const id = getEntityId(item.id);
      if (id) {
        ResearchDefs[id] = item;
        metadataStore.registerTechnologies([item]);
      }
      continue;
    }
    for (const value of Object.values(item)) {
      if (value && typeof value === 'object') pending.push(value);
    }
  }
}

// Permanent castle boosts are identical across eras; keep only { level, boosts }
// instead of retaining ~4 MB of per-era daily/one-time reward copy.
function compactCastleLevelMetadata(msg) {
  const compact = {};
  if (msg.id !== undefined) compact.id = msg.id;
  if (msg.level !== undefined) compact.level = msg.level;
  if (Array.isArray(msg.boosts)) {
    compact.boosts = msg.boosts;
    return compact;
  }
  const boosts = [];
  const permanent = msg.permanentRewards;
  if (permanent && typeof permanent === 'object') {
    const firstEra =
      Array.isArray(permanent) ? permanent : Object.values(permanent)[0];
    const rewards =
      Array.isArray(firstEra) ? firstEra
      : firstEra ? [firstEra]
      : [];
    for (const r of rewards) {
      if (r?.type === 'boost' && r.subType) {
        boosts.push({
          subType: r.subType,
          amount: r.amount ?? r.boostValue ?? 0,
        });
      }
    }
  }
  compact.boosts = boosts;
  return compact;
}

// Retain ally identity and per-rarity/level boosts (~81 KB) while dropping ~5 MB
// of lore descriptions, level-up costs, production rewards, and limited bonuses.
function compactAllyMetadata(msg, id) {
  const compact = { id };
  if (msg.name !== undefined) compact.name = msg.name;
  if (msg.allyType !== undefined) compact.allyType = msg.allyType;
  if (msg.rarities && typeof msg.rarities === 'object') {
    compact.rarities = msg.rarities;
    return compact;
  }
  if (!Array.isArray(msg.rarityInfo)) return compact;

  const rarities = {};
  for (const ri of msg.rarityInfo) {
    const rv =
      ri?.rarity?.value || (typeof ri?.rarity === 'string' ? ri.rarity : null);
    if (!rv) continue;
    const packed = [];
    for (const rb of ri.rarityBoosts || []) {
      const bMap = rb?.boost;
      if (!bMap || typeof bMap !== 'object') continue;
      const levels = Object.keys(bMap)
        .map(Number)
        .filter(Number.isFinite)
        .sort((a, b) => a - b);
      if (!levels.length) continue;
      const first = bMap[levels[0]];
      const firstFeature = first?.targetedFeature || 'all';
      const uniform = levels.every(
        (lvl, idx) =>
          lvl === levels[0] + idx &&
          bMap[lvl]?.type === first?.type &&
          (bMap[lvl]?.targetedFeature || 'all') === firstFeature,
      );
      if (uniform) {
        packed.push({
          type: first?.type,
          feature: firstFeature,
          minLevel: levels[0],
          values: levels.map((lvl) => bMap[lvl]?.value ?? 0),
        });
      } else {
        packed.push({
          byLevel: Object.fromEntries(
            levels.map((lvl) => [
              lvl,
              {
                type: bMap[lvl]?.type,
                feature: bMap[lvl]?.targetedFeature || 'all',
                value: bMap[lvl]?.value ?? 0,
              },
            ]),
          ),
        });
      }
    }
    rarities[rv] = packed;
  }
  compact.rarities = rarities;
  return compact;
}

const METADATA_HANDLERS = {
  // Valid descriptors are handled before class dispatch. Ignore incomplete ones.
  StaticData() {},
  UnitType(msg) {
    const unitTypeId = getEntityId(msg.unitTypeId) || msg.unitTypeId;
    if (unitTypeId) {
      MilitaryDefs[unitTypeId] = { name: msg.name, era: msg.minEra };
      if (metadataStore?.registerUnit) {
        metadataStore.registerUnit({
          unitTypeId,
          name: msg.name,
          era: msg.minEra,
        });
      }
    }
  },
  CastleSystemLevelMetadata(msg) {
    const id = getEntityId(msg.id) || msg.level;
    const compact = compactCastleLevelMetadata(msg);
    const idx = CastleDefs.findIndex(
      (item) => (getEntityId(item.id) || item.level) === id,
    );
    if (idx >= 0) CastleDefs[idx] = compact;
    else CastleDefs.push(compact);
  },
  SelectionKitMetadata(msg) {
    const id = getEntityId(msg.id);
    if (!SelectionKitDefs.some((item) => getEntityId(item.id) === id)) {
      SelectionKitDefs.push(msg);
      metadataStore.registerSelectionKits([msg]);
    }
  },
  BoostMetadata(msg) {
    const id = getEntityId(msg.id);
    if (!BoostMetadataDefs.some((item) => getEntityId(item.id) === id)) {
      BoostMetadataDefs.push(msg);
    }
  },
  ResearchTechnology(msg) {
    const id = getEntityId(msg.id);
    if (id) {
      ResearchDefs[id] = msg;
      metadataStore.registerTechnologies([msg]);
    }
  },
  BranchChoiceCompositeNode: processResearchMetadata,
  ResearchBranch: processResearchMetadata,
  AllyMetadata(msg) {
    const id = getEntityId(msg.id);
    if (id) {
      const compact = compactAllyMetadata(msg, id);
      AllyDefs[id] = compact;
      metadataStore.registerAllies([compact]);
    }
  },
  BuildingSetMetadata(msg) {
    metadataStore?.registerBuildingSets?.([msg]);
  },
  ChainMetadata(msg) {
    metadataStore?.registerBuildingChains?.([msg]);
  },
  BuildingUpgrade(msg) {
    metadataStore?.registerBuildingUpgrades?.([msg]);
  },
  GuildBattlegroundMapMetadata(msg) {
    ingestBattlegroundMapMetadata(
      msg,
      VolcanoProvinceDefs,
      WaterfallProvinceDefs,
    );
  },
  GuildBattlegroundBuildingMetadata(msg) {
    ingestBattlegroundBuildingMetadata(msg, BuildingDefs);
  },
};

// Only live descriptors establish ordering. Storage may describe an older session.
const earlyBodies = new Map();
const earlyBodyLimit = 256;

const {
  cityRevision,
  entityKey,
  liveRevisions,
  markRevision,
  onWorldChange,
} = require('../state/cityMetadataCache.js');
const lookupKey = 'building_entity_lookup';
const earlyLists = new Map();
let lastTopLevelReqId = 0;

onWorldChange((next, prev) => {
  earlyBodies.clear();
  earlyLists.clear();
  lastTopLevelReqId = 0;
  if (prev && next !== prev) {
    metadataStore.lookupUrls.clear();
    for (const key of Object.keys(BuildingEntityLookup))
      delete BuildingEntityLookup[key];
  }
});

function stampBodyRevision(data, url) {
  const match = cityRevision(url);
  if (!match || match[1] === lookupKey || !data || Array.isArray(data)) return;
  const id = getEntityId(data.id);
  if (id && entityKey(id) === match[1]) markRevision(id, match[2]);
}

function registerLookup(identifier, url) {
  const rawId = String(identifier).replace(/^building_entity_/, '');
  for (const key of new Set([identifier, rawId])) {
    BuildingEntityLookup[key] = url;
    metadataStore.registerLookupUrl(key, url);
  }
  resolver.persistBuildingEntityLookupDebounced(
    identifier === lookupKey ? identifier : rawId,
    url,
  );
  const match = cityRevision(url);
  const key = 'building_entity_' + rawId;
  if (match && match[1] === key) {
    liveRevisions.set(key, match[2]);
    const token = key + '-' + match[2];
    const pending = key === lookupKey ? earlyLists : earlyBodies;
    const body = pending.get(token);
    if (body) {
      pending.delete(token);
      processMetadataEntry(body);
      if (key !== lookupKey) markRevision(rawId, match[2]);
    }
  } else {
    liveRevisions.delete(key);
  }
}

// Both the direct callback and its synthetic RPC can run, with an await between them.
function deferCityBody(data, url) {
  const match = cityRevision(url);
  if (!match || !data) return false;
  const [, key, revision] = match;
  const list = key === lookupKey && Array.isArray(data);
  if (!list && 'building_entity_' + getEntityId(data.id) !== key) return false;
  const current = liveRevisions.get(key);
  if (current === revision) return false;
  const pending = list ? earlyLists : earlyBodies;
  pending.set(key + '-' + revision, data);
  if (pending.size > (list ? 2 : earlyBodyLimit))
    pending.delete(pending.keys().next().value);
  return !!current;
}

function processMetadataEntry(msg) {
  if (!msg || typeof msg !== 'object') return;

  if (msg.responseData) {
    if (
      !msg.isDirectMetadata &&
      typeof msg.requestId === 'number' &&
      msg.requestId > 0 &&
      Array.isArray(msg.responseData)
    ) {
      if (msg.requestId < lastTopLevelReqId) return;
      lastTopLevelReqId = msg.requestId;
    }
    if (msg.isDirectMetadata && deferCityBody(msg.responseData, msg.reqUrl))
      return;
    if (Array.isArray(msg.responseData)) {
      msg.responseData.forEach((item) => processMetadataEntry(item));
    } else if (typeof msg.responseData === 'object') {
      processMetadataEntry(msg.responseData);
      if (msg.isDirectMetadata) stampBodyRevision(msg.responseData, msg.reqUrl);
    }
    return;
  }
  if (Array.isArray(msg)) {
    msg.forEach((item) => processMetadataEntry(item));
    return;
  }

  const id = getEntityId(msg.id) || msg.asset_id || msg.identifier;
  const name =
    msg.name ||
    msg.Name ||
    msg.title ||
    (Array.isArray(msg.entity_levels) && msg.entity_levels[0]?.name) ||
    msg.name_key ||
    msg.nameKey;

  const staticId = msg.identifier || msg.id;
  if (staticId && msg.url) {
    const identifier = getEntityId(staticId) || staticId;
    registerLookup(identifier, msg.url);
    notifyMetadataUpdated();

    return;
  }

  if (msg.__class__ && IGNORED_CLASSES.has(msg.__class__)) return;

  const handler = msg.__class__ ? METADATA_HANDLERS[msg.__class__] : null;
  if (handler) {
    handler(msg);
    return;
  }

  const isCityEntityClass =
    msg.__class__ &&
    (msg.__class__.startsWith('CityEntity') ||
      msg.__class__ === 'GenericCityEntity');

  if (isCityEntityClass || (!msg.__class__ && id && name)) {
    processCityEntity(msg, id, name, CityEntityDefs);
    if (id) notifyMetadataUpdated();
    return;
  }

  // Recurse into nested metadata dictionaries
  if (!id && !name && typeof msg === 'object') {
    Object.keys(msg).forEach((key) => {
      const val = msg[key];
      if (val && typeof val === 'object') {
        if (!Array.isArray(val) && !val.id && !val.asset_id) val.id = key;
        processMetadataEntry(val);
      }
    });
  }
}

let isBatchProcessing = false;
const metadataUpdateListeners = new Set();

function onMetadataUpdated(listener) {
  if (typeof listener !== 'function') return () => {};
  metadataUpdateListeners.add(listener);
  return () => metadataUpdateListeners.delete(listener);
}

let notifyDebounceTimer = null;
function notifyMetadataUpdated(options = {}) {
  if (options.immediate) {
    if (notifyDebounceTimer) {
      clearTimeout(notifyDebounceTimer);
      notifyDebounceTimer = null;
    }
    triggerMetadataUpdated();
    return;
  }
  if (!notifyDebounceTimer) {
    notifyDebounceTimer = setTimeout(() => {
      notifyDebounceTimer = null;
      postBackgroundTask(triggerMetadataUpdated);
    }, 50);
  }
}

function triggerMetadataUpdated() {
  for (const listener of metadataUpdateListeners) {
    try {
      listener();
    } catch (err) {
      console.warn('MetadataService onMetadataUpdated error:', err);
    }
  }
  if (metadataStore?.notifySubscribers) {
    metadataStore.notifySubscribers({ type: 'metadataUpdated' });
  }
}

function processMetadataData(data, options = {}) {
  if (!data || deferCityBody(data, options.reqUrl)) return;
  const wasBatch = isBatchProcessing;
  isBatchProcessing = true;
  try {
    if (options.metaId === 'research') {
      processResearchMetadata(data);
    } else if (Array.isArray(data)) {
      for (let i = 0; i < data.length; i++) processMetadataEntry(data[i]);
    } else if (typeof data === 'object') {
      if (data.__class__ || data.id || (data.identifier && data.url)) {
        processMetadataEntry(data);
      } else {
        for (const [key, entry] of Object.entries(data)) {
          if (
            typeof entry === 'string' &&
            entry.startsWith('http') &&
            key.includes('building_entity')
          ) {
            registerLookup(key, entry);
          } else if (Array.isArray(entry)) {
            for (let i = 0; i < entry.length; i++)
              processMetadataEntry(entry[i]);
          } else if (entry && typeof entry === 'object') {
            processMetadataEntry(entry);
          }
        }
      }
    }
    stampBodyRevision(data, options.reqUrl);
  } finally {
    if (!wasBatch) {
      isBatchProcessing = false;
      notifyMetadataUpdated(options);
    }
  }
}

const resolveMissingCityEntities = (ids, onUpdate) =>
  resolver.resolveMissingCityEntities(
    ids,
    onUpdate,
    BuildingEntityLookup,
    CityEntityDefs,
    processMetadataData,
  );

const resolveMissingUnitTypes = (onUpdate) =>
  resolver.resolveMissingUnitTypes(
    onUpdate,
    BuildingEntityLookup,
    processMetadataData,
  );

const resolveResearchMetadata = () =>
  resolver.resolveResearchMetadata(
    metadataStore.getLookupUrl('research') || BuildingEntityLookup.research,
    processMetadataData,
  );

function register(dispatcher = messageDispatcher, options = {}) {
  if (!dispatcher || typeof dispatcher.register !== 'function') return this;
  const entryHandler = options.processMetadataEntry || processMetadataEntry;
  const dataHandler = options.processMetadataData || processMetadataData;

  dispatcher.register('StaticDataService', 'getMetadata', entryHandler);
  if (typeof dispatcher.registerDirectMetadata === 'function') {
    dispatcher.registerDirectMetadata(dataHandler);
  } else if (typeof dispatcher.setDirectMetadataHandler === 'function') {
    dispatcher.setDirectMetadataHandler(dataHandler);
  }

  return this;
}

const metadataService = {
  register,
  processMetadataEntry,
  processMetadataData,
  resolveMissingCityEntities,
  resolveMissingUnitTypes,
  resolveResearchMetadata,
  onMetadataUpdated,
  notifyMetadataUpdated,
  triggerMetadataUpdated,
};

module.exports = {
  fetchedMetadataUrls: resolver.fetchedMetadataUrls,
  getEntityId,
  getCandidateEntityLookupKeys: resolver.getCandidateEntityLookupKeys,
  ...metadataService,
  VolcanoProvinceDefs,
  WaterfallProvinceDefs,
  BuildingDefs,
  metadataService,
};
module.exports.default = module.exports;
