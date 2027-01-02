/** Army panel RPC service parsing units, boosts, and casualties. */
let globals = null;
let helper = null;
let showOptions = { showArmy: true };
let defaultState = { armyDIV: null, MilitaryDefs: [] };

if (typeof __webpack_require__ !== 'undefined') {
  try {
    globals = require('../fn/globals.mjs');
  } catch {}
  try {
    helper = require('../fn/helper.mjs');
  } catch {}
  try {
    const showOpt = require('../state/showOptions.mjs');
    showOptions = showOpt.showOptions || showOpt;
  } catch {}
  try {
    defaultState = require('../state/state.mjs');
  } catch {}
} else {
  try {
    globals = require('../fn/globals.mjs');
  } catch {}
}

const { createLogger } = require('../utils/logger.js');
const logger = createLogger('ArmyUnitManagementService');
const { armyState } = require('../state/ArmyState.js');

let metadataStore = null;
try {
  const ms = require('../state/MetadataStore.js');
  metadataStore = ms.metadataStore || ms;
} catch {}

let ArmyUnits = {};
let ArmyUnitMeta = {};
let currentArmyCounts = new Map();
let lastArmyDeps = {};
const appliedBattleKeys = new Set();
const MAX_APPLIED_BATTLE_KEYS = 200;
let hasArmyBaseline = false;
let baselineAllUnits = 0;

const ERA_LEVELS = {
  BronzeAge: 1,
  IronAge: 2,
  EarlyMiddleAge: 3,
  HighMiddleAge: 4,
  LateMiddleAge: 5,
  ColonialAge: 6,
  IndustrialAge: 7,
  ProgressiveEra: 8,
  ModernEra: 9,
  PostModernEra: 10,
  ContemporaryEra: 11,
  TomorrowEra: 12,
  FutureEra: 13,
  ArcticFuture: 14,
  OceanicFuture: 15,
  VirtualFuture: 16,
  SpaceAgeMars: 17,
  SpaceAgeAsteroidBelt: 18,
  SpaceAgeVenus: 19,
  SpaceAgeJupiterMoon: 20,
  SpaceAgeTitan: 21,
  SpaceAgeSpaceHub: 22,
  StellarAgeDiscovery: 23,
  SpaceAgeDiscovery: 23,
};

function fallbackAgeLevel(era) {
  return ERA_LEVELS[era] ?? 0;
}

function inferEraFromUnitId(unitTypeId) {
  if (!unitTypeId || typeof unitTypeId !== 'string') return 'NoAge';
  if (
    unitTypeId.startsWith('StellarAgeDiscovery') ||
    unitTypeId.startsWith('SpaceAgeDiscovery')
  )
    return 'StellarAgeDiscovery';
  if (unitTypeId.startsWith('SpaceAgeSpaceHub')) return 'SpaceAgeSpaceHub';
  if (unitTypeId.startsWith('SpaceAgeTitan')) return 'SpaceAgeTitan';
  if (unitTypeId.startsWith('SpaceAgeJupiterMoon'))
    return 'SpaceAgeJupiterMoon';
  if (unitTypeId.startsWith('SpaceAgeVenus')) return 'SpaceAgeVenus';
  if (unitTypeId.startsWith('SpaceAgeAsteroidBelt'))
    return 'SpaceAgeAsteroidBelt';
  if (unitTypeId.startsWith('SpaceAgeMars')) return 'SpaceAgeMars';
  if (unitTypeId.startsWith('VirtualFuture')) return 'VirtualFuture';
  if (unitTypeId.startsWith('OceanicFuture')) return 'OceanicFuture';
  if (unitTypeId.startsWith('ArcticFuture')) return 'ArcticFuture';
  return 'NoAge';
}

function fallbackGVGagesname(age) {
  if (age === 'BronzeAge') return 'BA';
  if (age === 'IronAge') return 'IA';
  if (age === 'EarlyMiddleAge') return 'EMA';
  if (age === 'HighMiddleAge') return 'HMA';
  if (age === 'LateMiddleAge') return 'LMA';
  if (age === 'ColonialAge') return 'CA';
  if (age === 'IndustrialAge') return 'InA';
  if (age === 'ProgressiveEra') return 'PE';
  if (age === 'ModernEra') return 'ME';
  if (age === 'PostModernEra') return 'PME';
  if (age === 'ContemporaryEra') return 'CE';
  if (age === 'TomorrowEra') return 'TE';
  if (age === 'FutureEra') return 'FE';
  if (age === 'ArcticFuture') return 'AF';
  if (age === 'OceanicFuture') return 'OF';
  if (age === 'VirtualFuture') return 'VF';
  if (age === 'SpaceAgeMars') return 'SAM';
  if (age === 'SpaceAgeAsteroidBelt') return 'SAAB';
  if (age === 'SpaceAgeVenus') return 'SAV';
  if (age === 'SpaceAgeJupiterMoon') return 'SAJM';
  if (age === 'SpaceAgeTitan') return 'SAT';
  if (age === 'SpaceAgeSpaceHub') return 'SASH';
  if (age === 'StellarAgeDiscovery' || age === 'SpaceAgeDiscovery')
    return 'SAD';
  if (age === 'AllAge') return 'AA';
  return age || 'NoAge';
}

function resolveUnitDisplay(unitTypeId, MilitaryDefs) {
  const def =
    (MilitaryDefs && MilitaryDefs[unitTypeId]) ||
    (metadataStore &&
      typeof metadataStore.getUnit === 'function' &&
      metadataStore.getUnit(unitTypeId)) ||
    null;
  const eraId = def?.era || def?.minEra || inferEraFromUnitId(unitTypeId);
  let unitName = def?.name || unitTypeId;
  if (unitName === unitTypeId && unitTypeId.includes('_')) {
    const parts = unitTypeId.split('_');
    if (parts[0] === 'StellarAgeDiscovery' || parts[0].startsWith('SpaceAge')) {
      unitName = parts
        .slice(1)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');
    }
  }
  unitName = unitName.replace(/^FGX-\d+\s*/i, '');
  return { def, eraId, unitName };
}

function buildAndPublishSnapshot(countsEntries, deps = {}, isInitial = false) {
  const MilitaryDefs = deps.MilitaryDefs || defaultState?.MilitaryDefs || {};
  const unitsPerEra = [];
  const unitChanges = [];
  const seenNonRogueIds = new Set();
  const getAgeName = helper?.fGVGagesname || fallbackGVGagesname;
  let allUnits = 0;
  let rogues = 0;

  for (const [unitTypeId, rawUnits] of countsEntries) {
    const units = Number(rawUnits) || 0;
    if (units <= 0) continue;

    const { def, eraId, unitName } = resolveUnitDisplay(
      unitTypeId,
      MilitaryDefs,
    );
    const eraText = getAgeName(eraId);
    const isRogue = unitTypeId === 'rogue';
    const shouldInclude = !def?.era || eraId !== 'NoAge' || isRogue;
    if (!shouldInclude) continue;

    if (isRogue) {
      rogues += units;
    } else {
      seenNonRogueIds.add(unitTypeId);
      if (isInitial) {
        ArmyUnits[unitTypeId] = (ArmyUnits[unitTypeId] ?? 0) + units;
        ArmyUnitMeta[unitTypeId] = { era: eraId, name: unitName };
        unitsPerEra.push({
          era: eraId,
          name: unitName,
          amount: units,
          change: 0,
          text: `${eraText}: ${unitName} ${units}`,
        });
      } else {
        const baseline = ArmyUnits[unitTypeId] ?? 0;
        const change = units - baseline;
        const diffHtml =
          change !== 0 ?
            `<span class=${change > 0 ? '"green">+' : '"red">'}${change}</span>`
          : '';
        unitsPerEra.push({
          era: eraId,
          name: unitName,
          amount: units,
          change,
          text: `${eraText}: ${unitName} ${units} ${diffHtml}`.trimEnd(),
        });
        if (change !== 0) {
          unitChanges.push({ era: eraId, name: unitName, change });
        }
      }
      allUnits += units;
    }
  }

  if (!isInitial) {
    for (const [unitTypeId, baseCount] of Object.entries(ArmyUnits)) {
      if (unitTypeId === 'rogue' || seenNonRogueIds.has(unitTypeId)) continue;
      const numericBase = Number(baseCount) || 0;
      if (numericBase <= 0) continue;
      const storedMeta = ArmyUnitMeta[unitTypeId];
      const meta =
        storedMeta ||
        (() => {
          const { eraId, unitName } = resolveUnitDisplay(
            unitTypeId,
            MilitaryDefs,
          );
          return { era: eraId, name: unitName };
        })();
      unitChanges.push({
        era: meta.era,
        name: meta.name,
        change: -numericBase,
      });
    }
  }

  if (isInitial && (rogues || allUnits)) {
    if (rogues > 0) ArmyUnits['rogue'] = rogues;
    baselineAllUnits = allUnits;
    hasArmyBaseline = true;
  }

  const diff = rogues - (ArmyUnits['rogue'] ?? 0);
  const unitsDiff = allUnits - baselineAllUnits;

  const isArmyVisible = showOptions ? showOptions.showArmy : true;
  if (isArmyVisible && (rogues || allUnits)) {
    const depsGlobals = deps.globals || globals;
    const rawArmySize =
      deps.toolOptions?.armySize ??
      depsGlobals?.toolOptions?.armySize ??
      globals?.toolOptions?.armySize;
    const armySize =
      typeof rawArmySize === 'number' && rawArmySize >= 50 ? rawArmySize : 185;

    armyState.setArmyPanel({
      rogues,
      allUnits,
      diff,
      unitsDiff,
      unitsPerEra,
      unitChanges,
      armySize,
      showArmy: isArmyVisible,
      fallbackDiv: defaultState?.armyDIV,
      getAgeLevel: helper?.fLevelfromAge || fallbackAgeLevel,
      onResize: deps.setArmySize || depsGlobals?.setArmySize,
      bindResizableCollapse: deps.bindResizableCollapse,
      ResizeObserverClass: deps.ResizeObserver,
    });
  }

  return {
    success: true,
    rogues,
    allUnits,
    totalUnits: rogues + allUnits,
    diff,
    unitsDiff,
    unitsPerEra,
    unitChanges,
    armyUnits: ArmyUnits,
  };
}

function isRaidUnitId(unitTypeId) {
  return (
    typeof unitTypeId === 'string' &&
    (unitTypeId.startsWith('guild_raids_') || unitTypeId.startsWith('quantum_'))
  );
}

function isNonMainCityArmyRequest(msg, army) {
  const reqBattleType = msg?.requestData?.[0]?.battleType;
  if (reqBattleType && !isMainCityBattleType(reqBattleType)) {
    return true;
  }
  if (
    Array.isArray(army) &&
    army.length > 0 &&
    army.every((item) => item && isRaidUnitId(item.unitTypeId || item.id))
  ) {
    return true;
  }
  return false;
}

function armyUnitManagementService(msg, deps = {}) {
  let army = null;
  if (Array.isArray(msg?.responseData?.counts)) {
    army = msg.responseData.counts;
  } else if (Array.isArray(msg?.responseData)) {
    army = msg.responseData;
  } else if (Array.isArray(msg?.counts)) {
    army = msg.counts;
  } else if (Array.isArray(msg)) {
    army = msg;
  }

  if (!army || !army.length) {
    return {
      success: false,
      rogues: 0,
      allUnits: 0,
      totalUnits: 0,
      diff: 0,
      unitsDiff: 0,
      unitsPerEra: [],
      unitChanges: [],
      armyUnits: ArmyUnits,
    };
  }

  if (isNonMainCityArmyRequest(msg, army)) {
    return {
      success: false,
      ignored: true,
      reason: 'non_main_city_army',
      rogues: 0,
      allUnits: 0,
      totalUnits: 0,
      diff: 0,
      unitsDiff: 0,
      unitsPerEra: [],
      unitChanges: [],
      armyUnits: ArmyUnits,
    };
  }

  const isInitialSnapshot = !hasArmyBaseline;
  const nextCounts = new Map();
  for (let j = army.length - 1; j >= 0; j--) {
    const item = army[j];
    if (!item) continue;
    const unitTypeId = item.unitTypeId || item.id || 'unknown';
    let units = 0;
    if (item.unattached) units += Number(item.unattached) || 0;
    if (item.attached) units += Number(item.attached) || 0;
    if (!units && (item.count || item.units)) {
      units = Number(item.count || item.units) || 0;
    }
    if (units > 0) {
      nextCounts.set(unitTypeId, (nextCounts.get(unitTypeId) || 0) + units);
    }
  }

  currentArmyCounts = nextCounts;
  lastArmyDeps = deps;
  return buildAndPublishSnapshot(nextCounts.entries(), deps, isInitialSnapshot);
}

function isMainCityBattleType(battleType) {
  const raw =
    typeof battleType === 'string' ? battleType
    : typeof battleType?.type === 'string' ? battleType.type
    : '';
  const lower = raw.toLowerCase();
  if (lower.includes('guild_raid') || lower.includes('quantum')) return false;
  return true;
}

function recordAppliedBattleKey(key) {
  if (appliedBattleKeys.size >= MAX_APPLIED_BATTLE_KEYS) {
    const oldest = appliedBattleKeys.values().next().value;
    if (oldest !== undefined) appliedBattleKeys.delete(oldest);
  }
  appliedBattleKeys.add(key);
}

function applyBattlefieldLosses(msg, deps = {}) {
  if (!hasArmyBaseline || currentArmyCounts.size === 0) {
    return { applied: false, lost: 0 };
  }
  const rd = msg?.responseData || msg;
  const state = rd?.state;
  if (!state || (state.winnerBit !== 1 && state.winnerBit !== 2)) {
    return { applied: false, lost: 0 };
  }
  if (!isMainCityBattleType(rd?.battleType)) {
    return { applied: false, lost: 0 };
  }

  const battleId = rd?.battleId;
  const battleKey =
    battleId != null ?
      `${battleId}:${rd?.currentWave ?? state?.round ?? 0}:${state.winnerBit}`
    : null;
  if (battleKey && appliedBattleKeys.has(battleKey)) {
    return { applied: false, lost: 0 };
  }

  const allUnits = [
    ...(Array.isArray(state.unitsOrder) ? state.unitsOrder : []),
    ...(Array.isArray(state.retiredUnits) ? state.retiredUnits : []),
  ];
  const seenUnitIds = new Set();
  const lossesByType = new Map();
  let totalLost = 0;

  for (const unit of allUnits) {
    if (!unit || unit.teamFlag !== 1) continue;
    if (Number(unit.currentHitpoints) > 0) continue;
    if (unit.unitId != null) {
      if (seenUnitIds.has(unit.unitId)) continue;
      seenUnitIds.add(unit.unitId);
    }
    const unitTypeId = unit.unitTypeId;
    if (!unitTypeId || isRaidUnitId(unitTypeId)) {
      continue;
    }
    lossesByType.set(unitTypeId, (lossesByType.get(unitTypeId) || 0) + 1);
    totalLost += 1;
  }

  if (battleKey) recordAppliedBattleKey(battleKey);
  if (totalLost === 0) {
    return { applied: false, lost: 0 };
  }

  let modified = false;
  for (const [unitTypeId, lostCount] of lossesByType.entries()) {
    const prev = currentArmyCounts.get(unitTypeId) || 0;
    if (prev <= 0) continue;
    const next = Math.max(0, prev - lostCount);
    if (next > 0) currentArmyCounts.set(unitTypeId, next);
    else currentArmyCounts.delete(unitTypeId);
    modified = true;
  }

  if (!modified) {
    return { applied: false, lost: 0 };
  }

  const mergedDeps = { ...lastArmyDeps, ...deps };
  const snapshot = buildAndPublishSnapshot(
    currentArmyCounts.entries(),
    mergedDeps,
    false,
  );
  return { applied: true, lost: totalLost, ...snapshot };
}

function clearArmyUnits() {
  ArmyUnits = {};
  ArmyUnitMeta = {};
  currentArmyCounts = new Map();
  lastArmyDeps = {};
  appliedBattleKeys.clear();
  hasArmyBaseline = false;
  baselineAllUnits = 0;
}

function register(dispatcher, options = {}) {
  if (!dispatcher || typeof dispatcher.register !== 'function') return this;
  const targetArmyService =
    options.armyUnitManagementService || armyUnitManagementService;
  const targetBattleLossHandler =
    options.applyBattlefieldLosses || applyBattlefieldLosses;

  dispatcher.register(
    'ArmyUnitManagementService',
    'getArmyInfo',
    targetArmyService,
  );
  dispatcher.register(
    'ArmyUnitManagementService',
    'getArmyOverview',
    targetArmyService,
  );
  dispatcher.register(
    'ArmyUnitManagementService',
    'getArmyArtillery',
    targetArmyService,
  );
  dispatcher.register(
    'BattlefieldService',
    'startByBattleType',
    targetBattleLossHandler,
  );
  dispatcher.register(
    'BattlefieldService',
    'submitMove',
    targetBattleLossHandler,
  );
  dispatcher.register(
    'BattlefieldService',
    'surrender',
    targetBattleLossHandler,
  );
  dispatcher.register(
    'BattlefieldService',
    'autoFinish',
    targetBattleLossHandler,
  );

  logger?.debug('ArmyUnitManagementService registered RPC handlers');
  return this;
}

armyUnitManagementService.register = register;

const exportsObj = {
  armyUnitManagementService,
  ArmyUnitManagementService: armyUnitManagementService,
  applyBattlefieldLosses,
  clearArmyUnits,
  register,
};

Object.defineProperty(exportsObj, 'ArmyUnits', {
  get: () => ArmyUnits,
  set: (val) => {
    ArmyUnits = val || {};
    ArmyUnitMeta = {};
    currentArmyCounts = new Map(
      Object.entries(ArmyUnits)
        .map(([id, count]) => [id, Number(count) || 0])
        .filter(([, count]) => count > 0),
    );
    appliedBattleKeys.clear();
    hasArmyBaseline = Object.keys(ArmyUnits).length > 0;
    baselineAllUnits = Object.entries(ArmyUnits).reduce(
      (sum, [id, count]) => (id === 'rogue' ? sum : sum + (Number(count) || 0)),
      0,
    );
  },
  enumerable: true,
  configurable: true,
});

module.exports = exportsObj;
module.exports.default = exportsObj;
module.exports.armyUnitManagementService = armyUnitManagementService;
module.exports.ArmyUnitManagementService = armyUnitManagementService;
module.exports.applyBattlefieldLosses = applyBattlefieldLosses;
module.exports.clearArmyUnits = clearArmyUnits;
module.exports.register = register;
