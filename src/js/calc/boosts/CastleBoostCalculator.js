/**
 * CastleBoostCalculator.js
 *
 * Pure Castle System boost resolution for Forge of Empires. Resolves exact
 * cumulative level boosts from compacted `castle_system_levels` metadata when
 * supplied, and falls back to visual-stage (0-7) estimates when metadata has
 * not arrived. Contains zero DOM, network, state, or msg-layer references.
 */

/**
 * Fallback military boost percentage per visual castle stage (0-7) used only
 * when compacted `castle_system_levels` metadata is not yet loaded.
 */
const STAGE_BOOST_MAP = Object.freeze({
  0: 0,
  1: 4,
  2: 9,
  3: 20,
  4: 30,
  5: 35,
  6: 45,
  7: 60,
});

/**
 * Representative castle level for each visual stage (0-7) exposed on visited
 * city entities (`V_AllAge_CastleSystem<N>`), where exact level is omitted.
 */
const STAGE_LEVEL_MAP = Object.freeze({
  0: 0,
  1: 2,
  2: 4,
  3: 7,
  4: 11,
  5: 13,
  6: 15,
  7: 20,
});

/**
 * Resolve cumulative military, coin, and supply boosts for a Castle System
 * level (0..N) by folding compacted `castle_system_levels` entries up to that
 * level (live metadata lists only boosts that changed at each level).
 *
 * @param {number|string} level Castle level (0..N).
 * @param {Array<{ level?: number, boosts?: Array<{ subType?: string, amount?: number }> }>} [castleDefs]
 * @returns {{ attackerAtt: number, attackerDef: number, defenderAtt: number, defenderDef: number, coinBoost: number, supplyBoost: number }|null}
 */
function getCastleBoostsForLevel(level, castleDefs) {
  const lvl = parseInt(String(level), 10);
  if (!Number.isInteger(lvl) || lvl < 0) return null;
  if (lvl === 0) {
    return {
      attackerAtt: 0,
      attackerDef: 0,
      defenderAtt: 0,
      defenderDef: 0,
      coinBoost: 0,
      supplyBoost: 0,
    };
  }
  if (!Array.isArray(castleDefs) || castleDefs.length === 0) return null;

  const sorted = castleDefs
    .filter(
      (entry) =>
        entry &&
        typeof entry.level === 'number' &&
        entry.level > 0 &&
        entry.level <= lvl,
    )
    .sort((a, b) => (a.level ?? 0) - (b.level ?? 0));
  if (sorted.length === 0) return null;

  let attackerAtt = 0;
  let attackerDef = 0;
  let defenderAtt = 0;
  let defenderDef = 0;
  let coinBoost = 0;
  let supplyBoost = 0;

  for (const entry of sorted) {
    for (const boost of entry.boosts || []) {
      const val = Number(boost?.amount) || 0;
      switch (boost?.subType) {
        case 'att_def_boost_attacker':
          attackerAtt = val;
          attackerDef = val;
          break;
        case 'att_boost_attacker':
          attackerAtt = val;
          break;
        case 'def_boost_attacker':
          attackerDef = val;
          break;
        case 'att_def_boost_defender':
          defenderAtt = val;
          defenderDef = val;
          break;
        case 'att_boost_defender':
          defenderAtt = val;
          break;
        case 'def_boost_defender':
          defenderDef = val;
          break;
        case 'coin_production':
          coinBoost = val;
          break;
        case 'supply_production':
          supplyBoost = val;
          break;
      }
    }
  }

  return {
    attackerAtt,
    attackerDef,
    defenderAtt,
    defenderDef,
    coinBoost,
    supplyBoost,
  };
}

/**
 * Resolve military (and, when metadata is loaded, coin/supply) boosts for a
 * Castle System visual stage (0-7).
 *
 * @param {number|string} stage Visual stage 0-7.
 * @param {Array<{ level?: number, boosts?: Array<{ subType?: string, amount?: number }> }>} [castleDefs]
 * @returns {{ attackerAtt: number, attackerDef: number, defenderAtt: number, defenderDef: number, coinBoost?: number, supplyBoost?: number }|null}
 */
function getCastleBoostsForStage(stage, castleDefs) {
  const s = parseInt(String(stage), 10);
  if (!(s in STAGE_BOOST_MAP)) return null;
  if (Array.isArray(castleDefs) && castleDefs.length > 0) {
    const dynamic = getCastleBoostsForLevel(
      /** @type {Record<number, number>} */ (STAGE_LEVEL_MAP)[s],
      castleDefs,
    );
    if (dynamic) return dynamic;
  }
  const boost = /** @type {Record<number, number>} */ (STAGE_BOOST_MAP)[s];
  return {
    attackerAtt: boost,
    attackerDef: boost,
    defenderAtt: boost,
    defenderDef: boost,
  };
}

/**
 * Resolve Castle System boosts for a city map entity.
 *
 * @param {{ cityentity_id?: string }} entity City map entity.
 * @param {Array<{ level?: number, boosts?: Array<{ subType?: string, amount?: number }> }>} [castleDefs]
 * @returns {{ attackerAtt: number, attackerDef: number, defenderAtt: number, defenderDef: number, coinBoost?: number, supplyBoost?: number }|null}
 */
function getCastleBoostsForEntity(entity, castleDefs) {
  if (!entity?.cityentity_id) return null;
  const match = entity.cityentity_id.match(/CastleSystem(\d+)/);
  if (!match) return null;
  return getCastleBoostsForStage(parseInt(match[1], 10), castleDefs);
}

module.exports = {
  getCastleBoostsForLevel,
  getCastleBoostsForStage,
  getCastleBoostsForEntity,
};
