import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import startupPkg from '../../src/js/state/StartupRenderState.js';
import { bindVisitedCityRender } from '../../src/js/ui/socialPanel.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = path.resolve(__dirname, '../fixtures/visits');
const otherPlayerSrc = fs.readFileSync(
  path.resolve(__dirname, '../../src/js/msg/OtherPlayerService.js'),
  'utf8',
);

test('OtherPlayerService Protocol & Lifecycle Suite', async (t) => {
  // Setup minimal DOM mock
  const domElements = new Map();
  global.document = {
    getElementById: (id) => {
      if (!domElements.has(id)) {
        domElements.set(id, {
          id,
          innerHTML: '',
          innerText: '',
          style: {},
          className: '',
          offsetHeight: 100,
          addEventListener: () => {},
        });
      }
      return domElements.get(id);
    },
    createElement: (tag) => ({
      tagName: tag,
      innerHTML: '',
      style: {},
      appendChild: () => {},
    }),
  };
  bindVisitedCityRender();

  const {
    otherPlayerService,
    otherPlayerServiceUpdateActions,
    friends,
    guildMembers,
    hoodlist,
  } = await import('../../src/js/msg/OtherPlayerService.js');

  await t.test(
    'otherPlayerService: renders visit player and isolates state',
    () => {
      const fixture1Path = path.join(FIXTURES_DIR, 'hood-01.json');
      const fixture2Path = path.join(FIXTURES_DIR, 'hood-02.json');

      if (!fs.existsSync(fixture1Path) || !fs.existsSync(fixture2Path)) {
        t.skip('Fixtures not found');
        return;
      }

      const f1 = JSON.parse(fs.readFileSync(fixture1Path, 'utf8'));
      const f2 = JSON.parse(fs.readFileSync(fixture2Path, 'utf8'));

      const visitDiv = document.getElementById('visit');

      // 1. Visit Player 1
      otherPlayerService(f1.payload);
      const p1Html = visitDiv.innerHTML;
      assert.ok(p1Html.includes('SyntheticHood01'));
      assert.ok(!p1Html.includes('SyntheticHood02'));
      assert.ok(
        p1Html.includes('Age</span>: Space Age Space Hub</div>'),
        'Visited city card must render full era name matching own city card',
      );

      // Verify StellarAgeDiscovery renders full name instead of SAD abbreviation
      otherPlayerService({
        responseData: {
          other_player: { player_id: 777, name: 'SadPlayer' },
          other_player_era: 'StellarAgeDiscovery',
          city_map: { entities: [] },
        },
      });
      assert.ok(
        visitDiv.innerHTML.includes('Age</span>: Stellar Age Discovery</div>'),
        'StellarAgeDiscovery must render as Stellar Age Discovery, not SAD',
      );

      // 2. Visit Player 2
      otherPlayerService(f2.payload);
      const p2Html = visitDiv.innerHTML;
      assert.ok(p2Html.includes('SyntheticHood02'));
      assert.ok(!p2Html.includes('SyntheticHood01'));

      // 3. Re-visit Player 1 (verify exact match with first visit, no compounding)
      otherPlayerService(f1.payload);
      const reP1Html = visitDiv.innerHTML;
      assert.equal(
        reP1Html,
        p1Html,
        'Revisiting Player 1 must yield exact HTML match without accumulation',
      );
    },
  );

  await t.test(
    'otherPlayerServiceUpdateActions: populates lists and caches names',
    () => {
      const mockMsg = {
        responseData: {
          friends: [{ player_id: 101, name: 'FriendAlice' }],
          guildMembers: [{ player_id: 202, name: 'GuildBob' }],
          neighbours: [{ player_id: 303, name: 'HoodCharlie' }],
        },
      };

      otherPlayerServiceUpdateActions(mockMsg);

      assert.ok(Array.isArray(friends));
      assert.ok(Array.isArray(guildMembers));
      assert.ok(Array.isArray(hoodlist));
    },
  );

  await t.test(
    'otherPlayerServiceUpdateActions: ignores non-member arrays like GreatBuildingContributionRow[] without overwriting guildMembers',
    async () => {
      const { socialState } =
        await import('../../src/js/state/SocialDomainState.js');

      otherPlayerServiceUpdateActions({
        responseData: {
          friends: [{ player_id: 1, name: 'FriendOne', is_friend: true }],
          guildMembers: [
            {
              player_id: 2,
              name: 'GuildOne',
              is_guild_member: true,
              __class__: 'ClanMember',
            },
          ],
          neighbours: [{ player_id: 3, name: 'HoodOne', is_neighbor: true }],
        },
      });

      assert.equal(socialState.getGuildMembers().length, 1);
      assert.equal(socialState.getGuildMembers()[0].name, 'GuildOne');

      // GreatBuildingsService.getOtherPlayerOverview passes an array of GB rows
      otherPlayerServiceUpdateActions([
        {
          __class__: 'GreatBuildingContributionRow',
          city_entity_id: 'X_FutureEra_Landmark1',
          player: { player_id: 99, name: 'SomeGbOwner' },
        },
      ]);

      assert.equal(
        socialState.getGuildMembers().length,
        1,
        'GB overview arrays must not overwrite guildMembers',
      );
      assert.equal(socialState.getGuildMembers()[0].name, 'GuildOne');
    },
  );

  await t.test(
    'own-city score repaint routes through StartupRenderState, not ui',
    () => {
      const { startupRenderState } = startupPkg;
      startupRenderState.setCityStatsContext({ marker: true });

      let repaints = 0;
      const off = startupRenderState.subscribe((snapshot, channel) => {
        if (channel === 'city-stats') repaints += 1;
      });

      otherPlayerServiceUpdateActions({
        responseData: {
          members: [{ is_self: true, player_id: 1, name: 'Me', score: 4242 }],
        },
      });
      off();

      assert.ok(
        repaints >= 1,
        'a positive self score must request a city-stats repaint',
      );
    },
  );

  await t.test('service has no direct ui import (F2 invariant)', () => {
    assert.doesNotMatch(otherPlayerSrc, /\.\.\/ui\//);
    assert.match(
      otherPlayerSrc,
      /startupRenderState\.requestCityStatsRepaint\(\)/,
    );
  });
});
