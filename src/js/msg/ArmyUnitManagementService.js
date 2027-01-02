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
    const showOpt = require('../vars/showOptions.mjs');
    showOptions = showOpt.showOptions || showOpt;
  } catch {}
  try {
    defaultState = require('../vars/state.mjs');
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

  const MilitaryDefs = deps.MilitaryDefs || defaultState?.MilitaryDefs || {};
  const unitsPerEra = [];
  const unitChanges = [];
  const seenNonRogueIds = new Set();
  let allUnits = 0;
  let rogues = 0;
  const isInitialSnapshot = !hasArmyBaseline;

  const resolveUnitDisplay = (unitTypeId) => {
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
      if (
        parts[0] === 'StellarAgeDiscovery' ||
        parts[0].startsWith('SpaceAge')
      ) {
        unitName = parts
          .slice(1)
          .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
          .join(' ');
      }
    }
    unitName = unitName.replace(/^FGX-\d+\s*/i, '');
    return { def, eraId, unitName };
  };

  for (let j = army.length - 1; j >= 0; j--) {
    const item = army[j];
    if (!item) continue;

    const unitTypeId = item.unitTypeId || item.id || 'unknown';
    const { def, eraId, unitName } = resolveUnitDisplay(unitTypeId);
    const getAgeName = helper?.fGVGagesname || fallbackGVGagesname;
    const eraText = getAgeName(eraId);

    const isRogue = unitTypeId === 'rogue';
    const shouldInclude = !def?.era || eraId !== 'NoAge' || isRogue;

    if (shouldInclude) {
      let units = 0;
      if (item.unattached) units += Number(item.unattached) || 0;
      if (item.attached) units += Number(item.attached) || 0;
      if (!units && (item.count || item.units)) {
        units = Number(item.count || item.units) || 0;
      }

      if (isRogue) {
        rogues += units;
      } else {
        seenNonRogueIds.add(unitTypeId);
        if (isInitialSnapshot) {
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
  }

  if (!isInitialSnapshot) {
    for (const [unitTypeId, baseCount] of Object.entries(ArmyUnits)) {
      if (unitTypeId === 'rogue' || seenNonRogueIds.has(unitTypeId)) continue;
      const numericBase = Number(baseCount) || 0;
      if (numericBase <= 0) continue;
      const storedMeta = ArmyUnitMeta[unitTypeId];
      const meta =
        storedMeta ||
        (() => {
          const { eraId, unitName } = resolveUnitDisplay(unitTypeId);
          return { era: eraId, name: unitName };
        })();
      unitChanges.push({
        era: meta.era,
        name: meta.name,
        change: -numericBase,
      });
    }
  }

  if (isInitialSnapshot && (rogues || allUnits)) {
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

function clearArmyUnits() {
  ArmyUnits = {};
  ArmyUnitMeta = {};
  hasArmyBaseline = false;
  baselineAllUnits = 0;
}

function register(dispatcher, options = {}) {
  if (!dispatcher || typeof dispatcher.register !== 'function') return this;
  const targetArmyService =
    options.armyUnitManagementService || armyUnitManagementService;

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

  logger?.debug('ArmyUnitManagementService registered RPC handlers');
  return this;
}

armyUnitManagementService.register = register;

const exportsObj = {
  armyUnitManagementService,
  ArmyUnitManagementService: armyUnitManagementService,
  clearArmyUnits,
  register,
};

Object.defineProperty(exportsObj, 'ArmyUnits', {
  get: () => ArmyUnits,
  set: (val) => {
    ArmyUnits = val || {};
    ArmyUnitMeta = {};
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
module.exports.clearArmyUnits = clearArmyUnits;
module.exports.register = register;
