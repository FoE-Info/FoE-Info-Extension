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

const RATE_TOKEN_RE = /(?:^|[^\d.,])([12][.,]\d{1,2}|\d{2,3}%)(?!\d|[.,]\d)/g;

function extractRatesFromTitle(title) {
  if (!title || typeof title !== 'string') return null;

  const pair = title.match(
    /(?:^|[^\d.,])([12][.,]\d{1,2}|\d{2,3}%)\s*\/\s*([12][.,]\d{1,2}|\d{2,3}%)(?!\d|[.,]\d)/,
  );
  if (pair) {
    const first = extractRateFromTitle(pair[1]);
    const second = extractRateFromTitle(pair[2]);
    if (!first || !second) return null;
    if (first < 150 && second >= 150) return { copper: second, gold: first };
    return { copper: first, gold: second };
  }

  const rates = [];
  for (const match of title.matchAll(RATE_TOKEN_RE)) {
    const val = extractRateFromTitle(match[1]);
    if (val) rates.push(val);
  }
  if (rates.length === 0) return null;

  // Map non-slash rates by tier (>=150% Copper, <150% Gold) so multi-rate
  // titles like "1.2 Gold & 2.0 Copper" or "1.9 - 1.2" set both tiers in any
  // order, and single-rate titles only override their matching tier.
  const result = {};
  for (const val of rates) {
    if (val >= 150 && result.copper === undefined) result.copper = val;
    else if (val < 150 && result.gold === undefined) result.gold = val;
  }
  return Object.keys(result).length > 0 ? result : null;
}

module.exports = { extractRateFromTitle, extractRatesFromTitle };
module.exports.default = { extractRateFromTitle, extractRatesFromTitle };
module.exports.extractRateFromTitle = extractRateFromTitle;
module.exports.extractRatesFromTitle = extractRatesFromTitle;
