/** Time-windowed dedup cache used by MessageDispatcher to suppress replay payloads. */
let logger = null;
try {
  const { createLogger } = require('../utils/logger.js');
  logger = createLogger('DedupCache');
} catch {}

function hashText(str) {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(36)}:${(h2 >>> 0).toString(36)}`;
}

class DedupCache {
  constructor({ windowMs = 1000, maxSize = 500 } = {}) {
    this.windowMs = typeof windowMs === 'number' ? windowMs : 1000;
    this.maxSize = typeof maxSize === 'number' ? maxSize : 500;
    this._cache = new Map();
  }

  isDuplicate(reqUrl, textBody, requestPayload = null, now = Date.now()) {
    if (!reqUrl || !textBody) {
      logger?.warn('Malformed dedup input; treating as non-duplicate', {
        hasReqUrl: Boolean(reqUrl),
        hasTextBody: Boolean(textBody),
      });
      return false;
    }
    if (typeof requestPayload === 'number') {
      now = requestPayload;
      requestPayload = null;
    }
    const body = typeof textBody === 'string' ? textBody : '';
    const reqStr =
      typeof requestPayload === 'string' ? requestPayload
      : requestPayload ? JSON.stringify(requestPayload)
      : '';
    const key = `${reqUrl}:${body.length}:${hashText(body)}:${reqStr.length}:${reqStr ? hashText(reqStr) : ''}`;

    if (this._cache.has(key)) {
      const lastTime = this._cache.get(key);
      if (now - lastTime < this.windowMs) {
        return true;
      }
    }
    this._cache.set(key, now);
    if (this._cache.size > this.maxSize) {
      const firstKey = this._cache.keys().next().value;
      this._cache.delete(firstKey);
    }
    return false;
  }

  clear() {
    this._cache.clear();
  }
}

module.exports = { DedupCache };
module.exports.default = DedupCache;
