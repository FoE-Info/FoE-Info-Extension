/** Shared policy for metadata:cityEntities. Legacy CityEntityDefs is separate. */
const PERSISTENT_METADATA_VERSION = 1;
const MAX_AGE = 7 * 24 * 60 * 60 * 1000;

const liveRevisions = new Map();

function cityRevision(url) {
  return (
    typeof url === 'string' &&
    /[?&]id=(building_entity_[^&#]+)-([a-f\d]{40})(?:&|$)/i.exec(url)
  );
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
  const timestamp = entry?.fetchedAt;
  if (
    !Number.isFinite(timestamp) ||
    timestamp <= 0 ||
    timestamp > now ||
    now - timestamp > MAX_AGE
  )
    return null;
  const data = entry.data;
  return data && typeof data === 'object' && !Array.isArray(data) ? data : null;
}

function cachedEntities(snapshot, store) {
  const now = Date.now();
  return Object.values(cacheEntries(snapshot))
    .map((entry) =>
      cachedEntity(entry, now, store.getLookupUrl(entry?.data?.id)),
    )
    .filter((data) => data && !store.peekEntity(data.id));
}

module.exports = {
  PERSISTENT_METADATA_VERSION,
  liveRevisions,
  cityRevision,
  cacheEntries,
  cachedEntity,
  cachedEntities,
};
