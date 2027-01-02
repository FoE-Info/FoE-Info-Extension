/** Server boost RPC service surfacing limited and city-wide bonuses. */
import { messageDispatcher } from '../protocol/MessageDispatcher.js';
import { blueGalaxyState, bonusState, City } from '../state/CityDomainState.js';
import { metadataStore } from '../state/MetadataStore.js';
import { showOptions } from '../state/showOptions.mjs';
import { Bonus } from '../state/state.mjs';
import { createLogger } from '../utils/logger.js';

const logger = createLogger('BonusService');

let lastDailyBonusFp = 0;
const ownBonuses = new Map();
const passiveRewardTypes = new Set([
  'helping_hands',
  'helping_hands_boosted',
  'plunder_and_pillage',
  'mysterious_shards',
  'totem_drop',
]);

function sameBonusEntries(a, b) {
  if (a === b) return true;
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length)
    return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (
      x?.type !== y?.type ||
      x?.kind !== y?.kind ||
      x?.remaining !== y?.remaining ||
      x?.origin !== y?.origin ||
      x?.buildingName !== y?.buildingName ||
      String(x?.entityId ?? '') !== String(y?.entityId ?? '')
    ) {
      return false;
    }
  }
  return true;
}

export function updateOwnCityBonuses(
  entities,
  ownerId,
  { replace = false } = {},
) {
  if (!Array.isArray(entities) || !ownerId) return;
  const ownerKey = String(ownerId);
  let matchedOwnGb = false;
  const nextOwn = replace ? new Map() : new Map(ownBonuses);

  for (const entity of entities) {
    if (
      !entity ||
      String(entity.player_id) !== ownerKey ||
      entity.type !== 'greatbuilding' ||
      !Array.isArray(entity.bonuses)
    )
      continue;
    matchedOwnGb = true;
    const name = metadataStore.getEntity(entity.cityentity_id)?.name || '';
    const entries = entity.bonuses
      .filter(
        (bonus) =>
          bonus &&
          typeof bonus.type === 'string' &&
          bonus.type !== 'double_collection' &&
          !passiveRewardTypes.has(bonus.type) &&
          bonus.amount != null &&
          Number.isFinite(Number(bonus.amount)) &&
          Number(bonus.amount) >= 0,
      )
      .map((bonus) => ({
        ...bonus,
        origin: 'cityEntity',
        entityId: entity.id,
        buildingName: name,
        kind: 'limited',
        remaining: remainingUses(bonus),
      }));
    nextOwn.set(String(entity.id), entries);
  }

  if (!replace && !matchedOwnGb) return;

  ownBonuses.clear();
  for (const [key, val] of nextOwn) ownBonuses.set(key, val);

  const prevLimited = bonusState.getLimitedBonuses();
  const external = prevLimited.filter(
    (entry) =>
      entry.origin !== 'cityEntity' && !ownBonuses.has(String(entry.entityId)),
  );
  const nextLimited = [...ownBonuses.values()].flat().concat(external);
  if (sameBonusEntries(prevLimited, nextLimited)) return;

  const summary = bonusState.getSummary();
  bonusState.setSummary({
    ...summary,
    bonusHTML: bonusState.getBonusHTML(),
    dailyForgePoints: bonusState.getDailyForgePoints(),
    limitedBonuses: nextLimited,
  });
}

// `value` is the bonus strength/chance; `amount` is remaining uses.
function bonusAmount(entry) {
  return entry.value ?? entry.amount ?? 0;
}
function remainingUses(entry) {
  if (entry.isActive === false) return 0;
  const amount = Number(entry.amount);
  return entry.amount != null && Number.isFinite(amount) && amount >= 0 ?
      amount
    : null;
}

export function resetDailyBonusAccumulator() {
  lastDailyBonusFp = 0;
  ownBonuses.clear();
  bonusState.setSummary();
}
export function getLimitedBonuses(msg) {
  if (Array.isArray(msg?.responseData)) {
    const galaxy = msg.responseData.find(
      (entry) => entry.type === 'double_collection',
    );
    // Success percentage is not a remaining-attempt count. Missing/inactive
    // charge data must never manufacture usable attempts, even in debug mode.
    blueGalaxyState.setCharges(
      galaxy?.isActive === false ? 0 : (galaxy?.amount ?? 0),
    );
  }
  if (
    showOptions &&
    showOptions.showBonus &&
    Array.isArray(msg?.responseData)
  ) {
    let bonusHTML = '';
    Bonus.aid = Bonus.spoils = Bonus.diplomatic = Bonus.strike = 0;
    const limitedBonuses = msg.responseData
      .filter(
        (entry) =>
          entry &&
          typeof entry.type === 'string' &&
          !['daily_strategypoint', 'double_collection'].includes(entry.type) &&
          !passiveRewardTypes.has(entry.type) &&
          entry.__class__ !== 'DailyStrategyPointBonus',
      )
      .map((entry) => ({ ...entry, remaining: remainingUses(entry) }));
    let dailyForgePoints = null;
    let currentPayloadDailyFp = 0;
    logger.debug('Limited bonuses received:', msg.responseData);

    msg.responseData.forEach((entry) => {
      if (entry.type == 'spoils_of_war') {
        Bonus.spoils = remainingUses(entry) ?? 0;
        if (Bonus.spoils)
          bonusHTML += `Spoils <span id="spoilsID">${Bonus.spoils}</span> `;
      } else if (entry.type == 'diplomatic_gifts') {
        Bonus.diplomatic = remainingUses(entry) ?? 0;
        if (Bonus.diplomatic)
          bonusHTML += `Dip <span id="diplomaticID">${Bonus.diplomatic}</span> `;
      } else if (entry.type == 'first_strike') {
        Bonus.strike = remainingUses(entry) ?? 0;
        if (Bonus.strike)
          bonusHTML += `Strike <span id="firststrikeID">${Bonus.strike}</span> `;
      } else if (entry.type == 'aid_goods') {
        Bonus.aid = remainingUses(entry) ?? 0;
        if (Bonus.aid) bonusHTML += `Aid <span id="aidID">${Bonus.aid}</span> `;
      } else if (
        entry.type == 'daily_strategypoint' ||
        entry.__class__ == 'DailyStrategyPointBonus'
      ) {
        currentPayloadDailyFp += bonusAmount(entry);
      }
    });

    if (currentPayloadDailyFp > 0 || lastDailyBonusFp > 0) {
      const baseFp =
        (City.ForgePoints || 0) >= lastDailyBonusFp ?
          (City.ForgePoints || 0) - lastDailyBonusFp
        : City.ForgePoints || 0;
      City.ForgePoints = baseFp + currentPayloadDailyFp;
      lastDailyBonusFp = currentPayloadDailyFp;
      dailyForgePoints = City.ForgePoints;
    }

    bonusState.setSummary({
      bonusHTML,
      limitedBonuses: [...ownBonuses.values()]
        .flat()
        .filter(
          (owned) =>
            !limitedBonuses.some(
              (entry) =>
                String(entry.entityId) === String(owned.entityId) &&
                entry.type === owned.type,
            ),
        )
        .concat(limitedBonuses),
      aid: Bonus.aid,
      spoils: Bonus.spoils,
      diplomatic: Bonus.diplomatic,
      strike: Bonus.strike,
      dailyForgePoints,
    });
  }
}

export class BonusService {
  constructor() {
    this.getLimitedBonuses = getLimitedBonuses;
    this.resetDailyBonusAccumulator = resetDailyBonusAccumulator;
    this.register = this.register.bind(this);
  }

  register(dispatcher = messageDispatcher, options = {}) {
    if (!dispatcher || typeof dispatcher.register !== 'function') return this;
    const handler = options.getLimitedBonuses || getLimitedBonuses;
    dispatcher.register('BonusService', 'getLimitedBonuses', handler);
    logger.debug('BonusService registered getLimitedBonuses');
    return this;
  }
}

export const bonusService = new BonusService();
export const register = (dispatcher, options) =>
  bonusService.register(dispatcher, options);
export default bonusService;
