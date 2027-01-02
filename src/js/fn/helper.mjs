/** Legacy helper facade re-exporting GB naming, formatters, i18n, and city lookups. */
import { fGBname } from '../calc/gbNaming.js';
import { metadataStore } from '../state/MetadataStore.js';
import { CityEntityDefs, Goods, ResourceNames, url } from '../state/state.mjs';
import { fResourceShortName as formattersResourceShortName } from '../utils/formatters.js';
import { translateContainer as nativeTranslateContainer } from '../utils/i18n.js';

export {
  formatEntityId,
  fRewardShortName,
  fRound,
  fNumber,
  fFormatNumber,
  fAgestring,
} from '../utils/formatters.js';
export {
  escapeHTML,
  escapeHTMLAttribute,
  toDisplayString,
} from '../utils/escape.js';

export function fResourceShortName(name, lookup = null) {
  return formattersResourceShortName(name, lookup || ResourceNames);
}

export {
  numAges,
  fLevelfromAge,
  fAgefromLevel,
  fGVGagesname,
  fEraAbbreviation,
} from '../calc/eraMapping.js';

export { fGBsname, fGBname, fCFname, fArcname } from '../calc/gbNaming.js';

export let MyGuildPermissions = 0;

export function translateContainer(container = document.body) {
  nativeTranslateContainer(container);
}

export function getCityEntityDef(id) {
  if (!id) return null;
  let rawId = id;
  if (typeof id === 'object') {
    rawId = id.value || id.id || id.identifier || String(id);
  }
  if (!rawId) return null;

  const strId = String(rawId);
  const cleanId = strId
    .replace(/^building_entity_/, '')
    .replace(/^(W_|R_|X_|L_|D_|B_|M_|S_|P_|G_|Q_)/, '')
    .replace(/^(MultiAge_|AllAge_)/, '');

  const candidates = [
    strId,
    `building_entity_${strId}`,
    cleanId,
    `building_entity_${cleanId}`,
    `W_MultiAge_${cleanId}`,
    `building_entity_W_MultiAge_${cleanId}`,
    `R_MultiAge_${cleanId}`,
    `L_MultiAge_${cleanId}`,
    `X_MultiAge_${cleanId}`,
    `M_MultiAge_${cleanId}`,
    `M_AllAge_${cleanId}`,
  ];

  const lookupIn = (getter) => {
    for (const key of candidates) {
      const def = getter(key);
      const entityName = def && (def.name || def.Name || def.title);
      if (entityName) {
        metadataStore.reportEntityLookup(strId, def);
        return { ...def, name: entityName };
      }
    }
    return null;
  };

  const fromLegacy = lookupIn((key) => CityEntityDefs[key]);
  if (fromLegacy) return fromLegacy;

  if (metadataStore && typeof metadataStore.getEntity === 'function') {
    const fromMeta = lookupIn((key) => metadataStore.peekEntity(key));
    if (fromMeta) return fromMeta;
  }

  const gbName = fGBname(strId, false) || fGBname(cleanId, false);
  if (gbName && gbName !== strId && gbName !== cleanId) {
    metadataStore.reportEntityLookup(strId, true);
    return { id: strId, name: gbName };
  }

  metadataStore.reportEntityLookup(strId, false);
  return null;
}

function trimLevelName(name) {
  if (name.includes(' - Lv.')) return name.substring(0, name.indexOf(' - Lv.'));
  return name.replace(/Lv\. [12] - /, '');
}

export function fEntityNameTrim(name) {
  if (!name) return '';
  let raw = String(name);
  if (typeof name === 'object') {
    raw = name.value || name.id || name.identifier || String(name);
  }

  const def = getCityEntityDef(raw);
  if (def && def.name) return trimLevelName(def.name);

  const gbName = fGBname(raw);
  if (gbName && gbName !== raw) return gbName;

  const metadata = metadataStore?.getEntity?.(raw);
  const metadataName = metadata?.name || metadata?.Name || metadata?.title;
  return metadataName ? trimLevelName(metadataName) : raw;
}

const ERA_GOODS_KEY = {
  BronzeAge: 'ba',
  IronAge: 'ia',
  EarlyMiddleAge: 'ema',
  HighMiddleAge: 'hma',
  LateMiddleAge: 'lma',
  ColonialAge: 'cma',
  IndustrialAge: 'ina',
  ProgressiveEra: 'pe',
  ModernEra: 'me',
  PostModernEra: 'pme',
  ContemporaryEra: 'ce',
  TomorrowEra: 'te',
  FutureEra: 'fe',
  ArcticFuture: 'af',
  OceanicFuture: 'of',
  VirtualFuture: 'vf',
  SpaceAgeMars: 'sam',
  SpaceAgeAsteroidBelt: 'saab',
  SpaceAgeVenus: 'sav',
  SpaceAgeJupiterMoon: 'sajm',
  SpaceAgeTitan: 'sat',
  SpaceAgeSpaceHub: 'sash',
  StellarAgeDiscovery: 'sad',
  NoAge: 'noage',
};

export function fGoodsTally(age, good) {
  const key = ERA_GOODS_KEY[age];
  if (key) Goods[key] += good;
}

export function fHideTooltips() {}

export function checkGBG() {
  if (MyGuildPermissions & 64 && url.discordTargetURL) return true;
  else if (DEV) return true;
  else return false;
}

export function setMyGuildPermissions(permissions) {
  MyGuildPermissions = permissions;
}

// export function getKey(text){
// 	var key = crypto.createCipher('aes-128-cbc', salt);
// 	var str = key.update(text, 'utf8', 'hex')
// 	str += key.final('hex');
// 	return str;
// }
