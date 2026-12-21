const {
  getGreatBuildingTier,
  hasKnownGreatBuildingTier,
} = require('../calc/GreatBuildingCalculator.js');

function gbTierBadge(building) {
  const tier = getGreatBuildingTier(building);
  const assumed = !hasKnownGreatBuildingTier(building);
  const label =
    assumed ? 'Copper (assumed)'
    : tier === 'gold' ? 'Gold'
    : 'Copper';
  const colors =
    tier === 'gold' ?
      'background:#f2c94c;color:#212529'
    : 'background:#8b4513;color:#fff';
  const key = assumed ? 'gb_tier_copper_assumed' : `gb_tier_${tier}`;
  return `<span class="badge" style="${colors}" data-i18n="${key}">${label}</span>`;
}

module.exports = { gbTierBadge };
