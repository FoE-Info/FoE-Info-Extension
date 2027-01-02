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
const GOLD_MIN = 110;
const COPPER_MIN = 180;
const COPPER_MAX = 200;

function classifyTierRate(rate) {
  if (rate >= COPPER_MIN && rate <= COPPER_MAX) return 'copper';
  if (rate >= GOLD_MIN && rate < COPPER_MIN) return 'gold';
  return null;
}

function extractRatesFromTitle(title) {
  if (!title || typeof title !== 'string') return null;

  const pair = title.match(
    /(?:^|[^\d.,])([12][.,]\d{1,2}|\d{2,3}%)\s*\/\s*([12][.,]\d{1,2}|\d{2,3}%)(?!\d|[.,]\d)/,
  );
  if (pair) {
    const first = extractRateFromTitle(pair[1]);
    const second = extractRateFromTitle(pair[2]);
    const firstTier = classifyTierRate(first);
    const secondTier = classifyTierRate(second);
    if (!firstTier || !secondTier) return null;
    if (firstTier !== secondTier) {
      return { [firstTier]: first, [secondTier]: second };
    }
    return { copper: first, gold: second };
  }

  const rates = [];
  for (const match of title.matchAll(RATE_TOKEN_RE)) {
    const val = extractRateFromTitle(match[1]);
    if (val) rates.push(val);
  }
  if (rates.length === 0) return null;

  // 180%–200% (1.80–2.00) -> Copper; 110%–179% (1.10–1.79) -> Gold.
  // Values <110% (e.g. "100% Fair Trade") or >200% are ignored.
  const result = {};
  for (const val of rates) {
    const tier = classifyTierRate(val);
    if (tier && result[tier] === undefined) result[tier] = val;
  }
  return Object.keys(result).length > 0 ? result : null;
}

module.exports = { extractRateFromTitle, extractRatesFromTitle };
module.exports.default = { extractRateFromTitle, extractRatesFromTitle };
module.exports.extractRateFromTitle = extractRateFromTitle;
module.exports.extractRatesFromTitle = extractRatesFromTitle;
