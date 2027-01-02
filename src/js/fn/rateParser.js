/**
 * rateParser.js
 *
 * Pure helper for extracting Great Building donation rates from chat titles.
 */

function extractRateFromTitle(title) {
  if (!title || typeof title !== 'string') return 0;

  // Match decimal rates like 1.85, 1.9, 1.92, 1,9, 2.0
  const decMatch = title.match(/(?:^|\s|[^\d])([12][.,]\d{1,2})(?:$|\s|[^\d])/);
  if (decMatch) {
    const val = parseFloat(decMatch[1].replace(',', '.'));
    if (!isNaN(val) && val >= 1.0 && val <= 2.5) {
      return Math.round(val * 100);
    }
  }

  // Match percentage rates like 190%, 185%, 192%
  const pctMatch = title.match(/(\d{2,3})%/);
  if (pctMatch) {
    const val = parseInt(pctMatch[1], 10);
    if (!isNaN(val) && val >= 100 && val <= 250) {
      return val;
    }
  }

  return 0;
}

function extractRatesFromTitle(title) {
  if (!title || typeof title !== 'string') return null;

  const pair = title.match(
    /(?:^|[^\d.,])([12][.,]\d{1,2}|\d{2,3}%)\s*\/\s*([12][.,]\d{1,2}|\d{2,3}%)(?!\d|[.,]\d)/,
  );
  if (pair) {
    const copper = extractRateFromTitle(pair[1]);
    const gold = extractRateFromTitle(pair[2]);
    return copper && gold ? { copper, gold } : null;
  }

  const rate = extractRateFromTitle(title);
  if (!rate) return null;
  // Single-rate threads apply only to their matching tier (>=150% Copper,
  // <150% Gold) so a 1.9 thread never overwrites the configured Gold rate
  // (and a 1.2 Gold thread never overwrites the configured Copper rate).
  return rate >= 150 ? { copper: rate } : { gold: rate };
}

module.exports = { extractRateFromTitle, extractRatesFromTitle };
module.exports.default = { extractRateFromTitle, extractRatesFromTitle };
module.exports.extractRateFromTitle = extractRateFromTitle;
module.exports.extractRatesFromTitle = extractRatesFromTitle;
