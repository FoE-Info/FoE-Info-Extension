const { City } = require('../state/CityDomainState.js');
const { metadataStore } = require('../state/MetadataStore.js');
const { startupRenderState } = require('../state/StartupRenderState.js');
const {
  greatBuildingsState,
  investedState,
} = require('../state/GreatBuildingDomainState.js');
const { getContributions } = require('./InvestedService.js');
const {
  onMetadataUpdated,
  resolveResearchMetadata,
} = require('./MetadataService.js');
const { createLogger } = require('../utils/logger.js');

const logger = createLogger('ResearchService');

function refreshContributionPanels() {
  startupRenderState.requestCityStatsRepaint();
  greatBuildingsState.getDonation()?.onRerender?.();
  const contributions = investedState.getContributions();
  if (contributions) {
    getContributions(contributions.list, contributions.arcBonusPercent);
  }
}

class ResearchService {
  constructor({
    city = City,
    metadata = metadataStore,
    onChange = refreshContributionPanels,
    resolveMetadata = resolveResearchMetadata,
  } = {}) {
    this.city = city;
    this.metadata = metadata;
    this.onChange = onChange;
    this.resolveMetadata = resolveMetadata;
    this.unlockedNodes = null;
    this.playerId = null;
    this.metadataPending = false;
    this.warnedMissingMetadata = false;
    this.subscribed = false;
    this.getProgress = this.getProgress.bind(this);
    this.onStartup = this.onStartup.bind(this);
    this.onMetadata = this.onMetadata.bind(this);
  }

  register(dispatcher) {
    dispatcher.register('ResearchService', 'getProgress', this.getProgress);
    dispatcher.register('StartupService', 'getData', this.onStartup);
    if (!this.subscribed) {
      onMetadataUpdated(this.onMetadata);
      this.subscribed = true;
    }
    return this;
  }

  onStartup(msg) {
    const playerId = msg?.responseData?.user_data?.player_id;
    if (playerId == null) return;
    if (this.playerId != null && String(playerId) !== String(this.playerId)) {
      this.unlockedNodes = null;
      this.setBonus(0);
    }
    this.playerId = playerId;
  }

  getProgress(msg) {
    const progress = msg?.responseData ?? msg;
    if (!Array.isArray(progress?.unlockedNodes)) {
      logger.warn('Research progress is missing unlockedNodes');
      return;
    }
    this.unlockedNodes = new Set(progress.unlockedNodes);
    this.onMetadata();
  }

  onMetadata() {
    if (!this.unlockedNodes) return;
    let bonus = 0;
    let foundTechnology = false;
    for (const id of this.unlockedNodes) {
      const technology = this.metadata.getTechnology(id);
      if (technology) foundTechnology = true;
      for (const reward of technology?.rewards || []) {
        if (
          reward?.type === 'boost' &&
          reward.subType === 'contribution_boost_gold' &&
          typeof reward.amount === 'number' &&
          Number.isFinite(reward.amount)
        ) {
          bonus += reward.amount;
        }
      }
    }
    if (!foundTechnology && this.unlockedNodes.size > 0) {
      if (!this.warnedMissingMetadata) {
        logger.warn(
          'Research metadata is unavailable; Gold rewards may be incomplete',
        );
        this.warnedMissingMetadata = true;
      }
    } else {
      this.warnedMissingMetadata = false;
    }
    this.setBonus(bonus);
    if (!this.metadataPending) {
      this.metadataPending = true;
      Promise.resolve(this.resolveMetadata())
        .catch((error) =>
          logger.warn('Failed to resolve research metadata:', error),
        )
        .finally(() => {
          this.metadataPending = false;
        });
    }
  }

  setBonus(bonus) {
    if (this.city.ResearchGoldBonus === bonus) return;
    this.city.ResearchGoldBonus = bonus;
    this.onChange();
  }
}

const researchService = new ResearchService();
module.exports = { ResearchService, researchService };
