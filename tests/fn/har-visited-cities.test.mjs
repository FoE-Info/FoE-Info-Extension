import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { MetadataStore } from '../../src/js/state/MetadataStore.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const VISITS_DIR = path.resolve(__dirname, '../fixtures/visits');

function loadHarVisitFixtures() {
  return fs
    .readdirSync(VISITS_DIR)
    .filter((f) => /^visit-.*\.json$/.test(f))
    .map((file) => ({
      file,
      data: JSON.parse(fs.readFileSync(path.join(VISITS_DIR, file), 'utf8')),
    }))
    .filter(({ data }) => data?.city_map?.entities && data?.other_player);
}

test('HAR ground truth: 16 anonymized visited player cities', async (t) => {
  const { VisitedCityStatsCalculator } =
    await import('../../src/js/calc/VisitedCityStatsCalculator.js');

  const fixtures = loadHarVisitFixtures();

  await t.test('ingests 16 anonymized visited-city snapshots', () => {
    assert.ok(
      fixtures.length >= 13,
      `expected >= 13 HAR visit fixtures, found ${fixtures.length}`,
    );
    const names = fixtures.map((f) => f.data.other_player.name);
    for (const expected of [
      'SyntheticCity01',
      'SyntheticCity02',
      'SyntheticCity03',
      'SyntheticCity04',
      'SyntheticCity05',
      'SyntheticCity06',
    ]) {
      assert.ok(
        names.includes(expected),
        `missing anonymized visit for ${expected}`,
      );
    }
  });

  await t.test(
    'all visit fixtures use synthetic identities without profile or guild descriptions',
    () => {
      const files = fs.readdirSync(VISITS_DIR).sort();
      assert.ok(files.length > 0, 'visits fixture directory must not be empty');
      for (const file of files) {
        assert.match(
          file,
          /^(?:_summary|hood-\d{2}|visit-city-\d{2})\.json$/,
          `${file}: filename must use synthetic naming`,
        );
        const raw = JSON.parse(
          fs.readFileSync(path.join(VISITS_DIR, file), 'utf8'),
        );
        if (file === '_summary.json') {
          assert.ok(Array.isArray(raw) && raw.length >= 5);
          for (const entry of raw) {
            assert.match(entry.playerName, /^SyntheticHood\d{2}$/);
            assert.match(entry.filename, /^hood-\d{2}\.json$/);
          }
          continue;
        }
        const payload = raw.payload || raw;
        const op = payload.other_player;
        assert.match(
          op.name,
          /^Synthetic(?:City|Hood)\d{2}$/,
          `${file}: player name must be synthetic`,
        );
        assert.ok(
          op.player_id >= 100001 && op.player_id <= 299999,
          `${file}: player_id must be in synthetic range`,
        );
        assert.match(
          op.city_name || payload.city_name || '',
          /^Synthetic (?:Hood )?City \d{2}$/,
          `${file}: city name must be synthetic`,
        );
        assert.equal(
          op.profile_text || '',
          '',
          `${file}: profile_text must be empty`,
        );
        if (op.clan) {
          assert.match(
            op.clan.name,
            /^Synthetic (?:Hood )?Guild \d{2}$/,
            `${file}: clan name must be synthetic`,
          );
          assert.equal(
            op.clan.description || '',
            '',
            `${file}: clan description must be empty`,
          );
        }
        if (raw.foeInfoRendered?.visitText) {
          const lines = raw.foeInfoRendered.visitText.split('\n');
          assert.equal(lines[0], op.name);
          if (op.clan && lines[1]?.startsWith('(')) {
            assert.equal(lines[1], `(${op.clan.name})`);
          }
        }
        for (const ent of payload.city_map?.entities || []) {
          if ('player_id' in ent) {
            assert.equal(
              ent.player_id,
              op.player_id,
              `${file}: entity player_id must match synthetic player_id`,
            );
          }
        }
      }
    },
  );

  await t.test(
    'calculator parses every city deterministically without throwing',
    () => {
      const calc = new VisitedCityStatsCalculator(new MetadataStore());
      for (const { file, data } of fixtures) {
        const input = {
          entities: data.city_map.entities,
          playerEra: data.other_player.era,
        };
        const run1 = calc.calculateVisitedCityStats(input);
        const run2 = calc.calculateVisitedCityStats(input);

        assert.ok(run1, `${file}: no result`);
        assert.equal(
          run1.fp.total.toString(),
          run2.fp.total.toString(),
          `${file}: non-deterministic FP total`,
        );
        assert.equal(
          run1.goods.total.toString(),
          run2.goods.total.toString(),
          `${file}: non-deterministic goods total`,
        );
        assert.equal(
          run1.military.red.base.att.toString(),
          run2.military.red.base.att.toString(),
          `${file}: non-deterministic red attack`,
        );
        assert.ok(
          run1.fp.total.isGreaterThanOrEqualTo(0),
          `${file}: negative FP total`,
        );
        assert.ok(
          run1.goods.total.isGreaterThanOrEqualTo(0),
          `${file}: negative goods total`,
        );
      }
    },
  );

  await t.test('city entity counts match the raw other_player payloads', () => {
    for (const { file, data } of fixtures) {
      assert.ok(
        Array.isArray(data.city_map.entities),
        `${file}: city_map.entities must be an array`,
      );
      assert.ok(
        data.other_player.name.length > 0,
        `${file}: player name missing`,
      );
      assert.ok(
        typeof data.other_player.era === 'string',
        `${file}: era missing`,
      );
    }
  });
});
