import assert from 'node:assert/strict';
import test from 'node:test';
import { processCityMapEntities } from '../../src/js/calc/CityMapEntityProcessor.js';
import { extractEntityProductionData } from '../../src/js/calc/prod/entityProductionParser.js';
import { extractEntityProduction } from '../../src/js/calc/prod/ProductionCalculator.js';
import { compactCityEntityMetadata } from '../../src/js/state/cityEntityCompactor.js';

const entity = { cityentity_id: 'R_MultiAge_Test', state: {} };

for (const [chance, expected] of [
  [0, 0],
  [0.25, 2],
  [undefined, 8],
]) {
  const products = [
    {
      type: 'resources',
      playerResources: { resources: { strategy_points: 8 } },
    },
    { type: 'genericReward', reward: { id: 'unit_test' } },
  ].map((product) =>
    chance === undefined ? { product } : { product, dropChance: chance },
  );
  const option = { products: [{ type: 'random', products }] };
  const raw = {
    components: {
      AllAge: {
        production: { options: [option] },
        lookup: { rewards: { unit_test: { type: 'unit', amount: 8 } } },
      },
    },
  };
  for (const [form, meta] of [
    ['raw', raw],
    ['compact', compactCityEntityMetadata(raw)],
  ]) {
    test(`${form} random production with dropChance ${chance ?? 'omitted'}`, () => {
      const City = { TrazUnits: 0 };
      processCityMapEntities([entity], {
        City,
        CityEntityDefs: { [entity.cityentity_id]: meta },
      });
      const stats = extractEntityProduction(entity, meta, 'IronAge');
      const production = extractEntityProductionData(entity, meta, 'IronAge');
      assert.deepEqual(
        {
          mapUnits: City.TrazUnits,
          statsUnits: stats.units,
          statsFP: stats.strategy_points,
          productionUnits: production.units.toNumber(),
          productionFP: production.fp.toNumber(),
        },
        {
          mapUnits: expected,
          statsUnits: expected,
          statsFP: expected,
          productionUnits: expected,
          productionFP: expected,
        },
      );
    });
  }
}
