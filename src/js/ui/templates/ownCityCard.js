/**
 * ownCityCard.js
 *
 * HTML template generator for player's own city card.
 */

const {
  formatStatNumber,
  formatPercent,
  formatEraName,
  escapeHtml,
  formatCritStrikeHTML,
  formatPassiveBonusesHTML,
  formatUnitsHTML,
  buildUnaidedIndicatorHTML,
} = require('../components/statFormatters.js');

let showOptions = {};
try {
  const showOptionsPkg = require('../../state/showOptions.mjs');
  if (showOptionsPkg?.showOptions) showOptions = showOptionsPkg.showOptions;
} catch {}

let i18nModule = null;
try {
  i18nModule = require('../../utils/i18n.js');
} catch {}

function tr(key, fallback) {
  const value = i18nModule?.t?.(key);
  return value && value !== key ? value : fallback;
}

function buildOwnCityCard({
  prefix,
  playerName,
  playerInfo,
  stats,
  isCollapsed,
  fpHTML,
  coins,
  supplies,
  goodsDisplay,
  goodsBoostText,
  goodsHTML,
  clanGoodsHTML,
  spec,
  units,
  mil,
  exact,
}) {
  const safePlayerName = escapeHtml(playerName);
  let originPrefix = '';
  if (playerInfo.origin) {
    const raw = String(playerInfo.origin).trim();
    const urlMatch = raw.match(/https?:\/\/([a-z0-9]+)\.forgeofempires\.com/i);
    const bracketMatch = raw.match(/^\[([a-z0-9]+)\]$/i);
    const plainMatch = raw.match(/^([a-z0-9]+)$/i);
    const worldCode =
      urlMatch ? urlMatch[1]
      : bracketMatch ? bracketMatch[1]
      : plainMatch ? plainMatch[1]
      : raw.replace(/[\][]/g, '').trim();
    if (worldCode) {
      originPrefix = `[${escapeHtml(worldCode.toUpperCase())}] `;
    }
  }
  const safeGuild = playerInfo.guild ? escapeHtml(playerInfo.guild) : '';
  const playerEra = playerInfo.era || '';
  const playerScore =
    playerInfo.score !== undefined && playerInfo.score !== null ?
      formatStatNumber(playerInfo.score, { exact, comma: true })
    : '';
  const userTooltip = (
    playerInfo.userTooltipHTML ||
    stats.userTooltipHTML ||
    ''
  ).replace(/"/g, '&quot;');
  const userTitle = escapeHtml(
    playerInfo.userTitle || tr('player_information', 'Player Information'),
  );
  const infoContent = `data-bs-container="body" data-bs-toggle="popover" data-bs-placement="bottom" data-bs-html="true"
          data-bs-title="${userTitle}" data-bs-content='${userTooltip || `<p class="pop"><em>${tr('none', 'None')}</em></p>`}'`;
  const infoIconHTML = `<span id="user" class="pop d-inline-flex align-items-center flex-shrink-0 ms-1" role="button" ${infoContent}>
          <span class="material-icons-outlined info-icon" id="infoIcon" style="font-size: 14px; line-height: 1; vertical-align: middle; cursor: pointer; color: #6c757d;">info</span>
        </span>`;
  const headerInfoIconHTML = `<span class="foe-header-info"><span id="${prefix}-header-user" class="pop d-inline-flex align-items-center flex-shrink-0 ms-1" role="button" ${infoContent}>
          <span class="material-icons-outlined info-icon" id="${prefix}-header-info-icon" style="font-size: 14px; line-height: 1; vertical-align: middle; cursor: pointer; color: #6c757d;">info</span>
        </span></span>`;
  const headerTitleHTML = `<span class="foe-title-expanded"><span data-i18n="city_overview">City Overview</span></span><span class="foe-title-collapsed">${originPrefix}${safePlayerName}</span>`;

  const hasGoldArcBonus = spec.arcGoldPercent && !spec.arcGoldPercent.isZero();
  const arcBonusHTML =
    spec.arcPercent && !spec.arcPercent.isZero() ?
      `<div>Arc <span data-i18n="bonus">Bonus</span>${hasGoldArcBonus ? ' (<span data-i18n="gb_tier_copper">Copper</span>)' : ''}: ${formatPercent(spec.arcPercent)}</div>`
    : '';
  const goldArcBonusHTML =
    hasGoldArcBonus ?
      `<div>Arc <span data-i18n="bonus">Bonus</span> (<span data-i18n="gb_tier_gold">Gold</span>): ${formatPercent(spec.arcGoldPercent)}</div>`
    : '';
  const cfBonusHTML =
    spec.chatBonus && !spec.chatBonus.isZero() ?
      `<div>CF <span data-i18n="bonus">Bonus</span>: ${formatPercent(spec.chatBonus)} (${formatStatNumber(spec.goodsPerQuest)} <span data-i18n="goods">Goods</span>)</div>`
    : '';
  const critStrikeHTML = formatCritStrikeHTML(spec);
  const passiveBonusesHTML = formatPassiveBonusesHTML(spec);
  const coinBoostVal = coins?.boostPercent ? Number(coins.boostPercent) : 0;
  const supplyBoostVal =
    supplies?.boostPercent ? Number(supplies.boostPercent) : 0;
  const showDailyCoins = showOptions.showDailyCoins !== false;
  const showDailySupplies = showOptions.showDailySupplies !== false;
  const showCoinBoost = showOptions.showCoinBoost !== false;
  const showSupplyBoost = showOptions.showSupplyBoost !== false;

  const coinUnaidedHTML = buildUnaidedIndicatorHTML({
    resource: 'coins',
    aidStats: stats.aidStats || playerInfo.aidStats,
    prefix,
    exact,
  });
  const supplyUnaidedHTML = buildUnaidedIndicatorHTML({
    resource: 'supplies',
    aidStats: stats.aidStats || playerInfo.aidStats,
    prefix,
    exact,
  });

  const dailyCoinsHTML =
    showDailyCoins ?
      `<div><span data-i18n="stat_coins">Coins</span>: ${formatStatNumber(coins?.total ?? 0, { exact, comma: true })}${showCoinBoost && coinBoostVal > 0 ? ` (+${coins.boostPercent}%)` : ''}${coinUnaidedHTML}</div>`
    : '';
  const dailySuppliesHTML =
    showDailySupplies ?
      `<div><span data-i18n="stat_supplies">Supplies</span>: ${formatStatNumber(supplies?.total ?? 0, { exact, comma: true })}${showSupplyBoost && supplyBoostVal > 0 ? ` (+${supplies.boostPercent}%)` : ''}${supplyUnaidedHTML}</div>`
    : '';
  const specBonusesHTML = `${arcBonusHTML}${goldArcBonusHTML}${cfBonusHTML}${critStrikeHTML}${passiveBonusesHTML}`;
  const unitsHTML = formatUnitsHTML(
    { ...stats, units },
    playerInfo,
    prefix,
    exact,
  );

  return `
<div id="${prefix}-panel" class="foe-original-card">
  <div class="d-flex align-items-center justify-content-between mb-1">
    <div class="d-flex align-items-center gap-1 text-truncate">
      <span role="button" tabindex="0" class="foe-collapse-icon header-icon collapse-toggle fw-bold font-monospace me-1 flex-shrink-0" id="${prefix}icon" data-bs-toggle="collapse" href="#${prefix}Text" data-bs-target="#${prefix}Text"
        aria-expanded="${!isCollapsed}" aria-controls="${prefix}Text" title="Toggle Stats" data-i18n-title="toggle_stats">${isCollapsed ? '[+]' : '[-]'}</span>
      <strong class="text-truncate cursor-pointer user-select-none" role="button" tabindex="0" data-bs-toggle="collapse" href="#${prefix}Text" data-bs-target="#${prefix}Text" aria-expanded="${!isCollapsed}" aria-controls="${prefix}Text" style="cursor: pointer; user-select: none;">${headerTitleHTML}</strong>
      ${headerInfoIconHTML}
    </div>
    <div class="d-flex align-items-center gap-1 flex-shrink-0">
      <span id="${prefix}-copy-btn" role="button" tabindex="0" class="foe-copy-btn flex-shrink-0"
        data-i18n="copy" title="Copy Stats" data-i18n-title="copy_stats">Copy</span>
    </div>
  </div>
  <hr class="foe-card-divider my-1">
  <div id="${prefix}Text" data-panel-resizable class="collapse ${isCollapsed ? '' : 'show'}">
    <div class="foe-panel-body">
      <div class="d-flex align-items-center gap-1 text-truncate mb-1">
        <strong class="text-truncate">${originPrefix}${safePlayerName}</strong>
        ${infoIconHTML}
      </div>
      ${safeGuild ? `<div><span data-i18n="guild">Guild</span>: ${safeGuild}</div>` : ''}
      ${playerEra ? `<div><span data-i18n="age">Age</span>: ${escapeHtml(formatEraName(playerEra))}</div>` : ''}
      ${playerScore ? `<div><span data-i18n="score">Score</span>: ${escapeHtml(playerScore)}</div>` : ''}
      ${specBonusesHTML}
      <div class="foe-section-header"><span data-i18n="daily_production">Daily Production</span></div>
      ${dailyCoinsHTML}
      ${dailySuppliesHTML}
      <div>${fpHTML}</div>
      ${goodsHTML ? `<div>${goodsHTML}</div>` : `<div><span data-i18n="stat_daily_goods">Daily Goods</span>: ${goodsDisplay || '0'}${goodsBoostText}</div>`}
      ${clanGoodsHTML ? `<div>${clanGoodsHTML}</div>` : ''}
      <div>${unitsHTML}</div>
      <div class="foe-section-header"><span data-i18n="combat_boosts">Combat Boosts</span></div>
      <div><span data-i18n="attackers">Attackers</span>: ${formatPercent(mil.red.base.att, true)} Att, ${formatPercent(mil.red.base.def, true)} Def</div>
      <div><span data-i18n="defenders">Defenders</span>: ${formatPercent(mil.blue.base.att, true)} Att, ${formatPercent(mil.blue.base.def, true)} Def</div>
      <div><span data-i18n="gbg-attackers">GBG Attackers</span>: ${formatPercent(mil.red.gbg.att, true)} Att, ${formatPercent(mil.red.gbg.def, true)} Def</div>
      <div><span data-i18n="gbg-defenders">GBG Defenders</span>: ${formatPercent(mil.blue.gbg.att, true)} Att, ${formatPercent(mil.blue.gbg.def, true)} Def</div>
      <div><span data-i18n="ge-attackers">GE Attackers</span>: ${formatPercent(mil.red.ge.att, true)} Att, ${formatPercent(mil.red.ge.def, true)} Def</div>
      <div><span data-i18n="ge-defenders">GE Defenders</span>: ${formatPercent(mil.blue.ge.att, true)} Att, ${formatPercent(mil.blue.ge.def, true)} Def</div>
      <div><span data-i18n="qi-attackers">QI Attackers</span>: ${formatPercent(mil.red.qi.att, true)} Att, ${formatPercent(mil.red.qi.def, true)} Def</div>
      <div><span data-i18n="qi-defenders">QI Defenders</span>: ${formatPercent(mil.blue.qi.att, true)} Att, ${formatPercent(mil.blue.qi.def, true)} Def</div>
    </div>
  </div>
</div>`;
}

module.exports = { buildOwnCityCard };
module.exports.default = buildOwnCityCard;
