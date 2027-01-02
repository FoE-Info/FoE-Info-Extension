/**
 * safeRequire.js
 *
 * Single canonical guarded-loading helper for optional extension modules.
 * Returns undefined on any failure (never null, never throws).
 */

function safeRequire(loader) {
  try {
    return loader();
  } catch {
    return undefined;
  }
}

module.exports = { safeRequire };
