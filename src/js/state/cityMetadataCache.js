/** Shared policy for metadata:cityEntities. Legacy CityEntityDefs is separate. */
const PERSISTENT_METADATA_VERSION = 1;
const MAX_AGE = 7 * 24 * 60 * 60 * 1000;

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

function cachedEntity(entry, now = Date.now()) {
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

function cachedEntities(snapshot) {
  const now = Date.now();
  return Object.values(cacheEntries(snapshot))
    .map((entry) => cachedEntity(entry, now))
    .filter(Boolean);
}

module.exports = {
  PERSISTENT_METADATA_VERSION,
  cacheEntries,
  cachedEntity,
  cachedEntities,
};
