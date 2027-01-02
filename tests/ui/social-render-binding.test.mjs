import assert from 'node:assert/strict';
import test from 'node:test';
import { SocialState } from '../../src/js/state/SocialDomainState.js';
import { bindSocialLists } from '../../src/js/ui/socialPanel.js';

test('socialRenderBinding Suite', async (t) => {
  await t.test(
    'subscribes to SocialState and triggers renderer on lists channel',
    () => {
      const state = new SocialState();
      const calls = [];

      const unbind = bindSocialLists(state, {
        renderer: (params) => calls.push(params),
        showOptions: { showFriends: true },
        CityProtections: [],
        toolOptions: { friendsSize: 250 },
      });

      assert.equal(calls.length, 0);

      state.setLists({
        friends: [{ name: 'TestFriend' }],
        guildMembers: [{ name: 'TestGuild' }],
        hoodlist: [{ name: 'TestHood' }],
      });

      assert.equal(calls.length, 1);
      assert.deepEqual(calls[0].friends, [{ name: 'TestFriend' }]);
      assert.deepEqual(calls[0].guildMembers, [{ name: 'TestGuild' }]);
      assert.deepEqual(calls[0].hoodlist, [{ name: 'TestHood' }]);

      unbind();
      state.setLists({ friends: [] });
      assert.equal(calls.length, 1, 'No calls after unbind');
    },
  );

  await t.test('safe no-op when state is invalid', () => {
    const off = bindSocialLists(null, {});
    assert.equal(typeof off, 'function');
    assert.doesNotThrow(() => off());
  });

  await t.test(
    're-renders populated lists on foe_options_updated and unregisters on unbind',
    () => {
      const listeners = new Map();
      const prevWindow = globalThis.window;
      globalThis.window = {
        addEventListener: (evt, fn) => listeners.set(evt, fn),
        removeEventListener: (evt, fn) => {
          if (listeners.get(evt) === fn) listeners.delete(evt);
        },
      };

      try {
        const state = new SocialState();
        const calls = [];
        const unbind = bindSocialLists(state, {
          renderer: (params) => calls.push(params),
          showOptions: () => ({ showFriends: false, showGuild: true }),
        });

        // Empty lists should not render on options update alone
        listeners.get('foe_options_updated')?.();
        assert.equal(calls.length, 0);

        state.setLists({
          guildMembers: [{ name: 'GuildMember1', is_guild_member: true }],
        });
        assert.equal(calls.length, 1);

        listeners.get('foe_options_updated')?.();
        assert.equal(calls.length, 2);
        assert.deepEqual(calls[1].showOptions, {
          showFriends: false,
          showGuild: true,
        });

        unbind();
        assert.equal(listeners.has('foe_options_updated'), false);
      } finally {
        globalThis.window = prevWindow;
      }
    },
  );
});
