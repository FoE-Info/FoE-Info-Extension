/** Shared policy for metadata:cityEntities. Legacy CityEntityDefs is separate. */
const PERSISTENT_METADATA_VERSION = 1;
const MAX_AGE = 7 * 24 * 60 * 60 * 1000;

const liveRevisions = new Map();
const loadedRevisions = new Map();
const worldListeners = new Set();
let activeWorld = null;
let sessionGen = 0;

const entityKey = (id) =>
  'building_entity_' + String(id).replace(/^building_entity_/, '');

const cleanEntityId = (raw) =>
  String(raw)
    .replace(/^building_entity_/, '')
    .replace(/^(W_|R_|X_|L_|D_|B_|M_|S_|P_|G_|Q_)/, '')
    .replace(/^(MultiAge_|AllAge_)/, '');

const cityRevision = (url) =>
  typeof url === 'string' &&
  /[?&]id=(building_entity_[^&#]+)-([a-f\d]{40})(?:&|$)/i.exec(url);

const getWorld = () => activeWorld;
const getSession = () => sessionGen;
const worldKey = (base, world = activeWorld) =>
  world ? base + ':' + world : base;
const onWorldChange = (fn) => (
  worldListeners.add(fn),
  () => worldListeners.delete(fn)
);

function setWorld(world, reload) {
  const next =
    typeof world === 'string' && /^[a-z]+[1-9][0-9]*$/i.test(world.trim()) ?
      world.trim().toLowerCase()
    : null;
  if (next === activeWorld && !(reload && next)) return false;
  const prev = activeWorld;
  activeWorld = next;
  if ((prev && next) || (reload && next)) {
    sessionGen += 1;
    liveRevisions.clear();
    for (const fn of worldListeners) fn(next, prev);
  }
  return true;
}

function markRevision(id, rev) {
  if (!id) return;
  const key = entityKey(id);
  if (rev) loadedRevisions.set(key, rev);
  else loadedRevisions.delete(key);
}

function staleRevision(id, url) {
  if (!id) return null;
  const key = entityKey(id);
  const match = cityRevision(url);
  const expected =
    liveRevisions.get(key) || (match && match[1] === key ? match[2] : null);
  if (!expected) return null;
  const loaded = loadedRevisions.get(key);
  return (
      (loaded !== undefined || liveRevisions.has(key)) && loaded !== expected
    ) ?
      expected
    : null;
}

function cacheEntries(snapshot) {
  const entries = snapshot?.entries;
  return (
      snapshot?.version === PERSISTENT_METADATA_VERSION &&
        entries &&
        typeof entries === 'object' &&
        !Array.isArray(entries)
    ) ?
      entries
    : {};
}

function cachedEntity(entry, now = Date.now(), url) {
  const current = cityRevision(url);
  if (
    current &&
    (entry?.revision || liveRevisions.has(current[1])) &&
    entry?.revision !== current[2]
  )
    return null;
  const ts = entry?.fetchedAt;
  if (!Number.isFinite(ts) || ts <= 0 || ts > now || now - ts > MAX_AGE)
    return null;
  const data = entry.data;
  return data && typeof data === 'object' && !Array.isArray(data) ? data : null;
}

function cachedEntries(snapshot, store) {
  const now = Date.now();
  const list = [];
  for (const entry of Object.values(cacheEntries(snapshot))) {
    const data = cachedEntity(entry, now, store.getLookupUrl(entry?.data?.id));
    if (data && (!store.peekEntity(data.id) || staleRevision(data.id))) {
      list.push({ data, revision: entry.revision });
    }
  }
  return list;
}

module.exports = {
  PERSISTENT_METADATA_VERSION,
  liveRevisions,
  entityKey,
  cleanEntityId,
  cityRevision,
  getWorld,
  getSession,
  worldKey,
  onWorldChange,
  setWorld,
  markRevision,
  staleRevision,
  cacheEntries,
  cachedEntity,
  cachedEntries,
};
