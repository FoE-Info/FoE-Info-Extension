import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);

function createNode(id = '') {
  return {
    id,
    innerHTML: '',
    style: {},
    querySelectorAll: () => [],
    addEventListener() {},
    classList: { contains: () => false, add() {}, remove() {} },
  };
}

test('rewards session reset clears the stale loot log on login and world switch', async (t) => {
  const cityrewardsNode = createNode('cityrewards');
  const rewardsNode = createNode('rewards');
  const previousDocument = globalThis.document;
  globalThis.document = {
    readyState: 'complete',
    getElementById: (id) =>
      id === 'cityrewards' ? cityrewardsNode
      : id === 'rewards' ? rewardsNode
      : null,
    createElement: (tag) => createNode(tag),
    addEventListener() {},
    removeEventListener() {},
    querySelector: () => null,
    querySelectorAll: () => [],
    body: createNode('body'),
  };
  t.after(() => {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    delete globalThis.__webpack_require__;
  });

  const { showReward, resetRewardsSession } =
    await import('../../src/js/ui/RewardRenderer.mjs');
  const state = await import('../../src/js/state/state.mjs');
  await import('../helpers/service-presentation.mjs');
  const { rewardState } = require('../../src/js/state/RewardState.js');
  const {
    gbDonationState,
  } = require('../../src/js/state/GreatBuildingDomainState.js');
  const {
    initializeStartupSession,
  } = require('../../src/js/msg/StartupService.js');
  const { bindNetworkBridge } = require('../../src/js/ui/networkBridge.js');

  const seedSessionRewards = () => {
    showReward('greatBuilding', {
      type: 'blueprint',
      subType: 'X_MiddleAge_Landmark1',
      amount: 2,
    });
    showReward('greatBuilding', {
      type: 'blueprint',
      subType: 'X_MiddleAge_Landmark1',
      amount: 3,
    });
    showReward('battleground', {
      type: 'resource',
      subType: 'strategy_points',
      name: 'Forge Points',
      amount: 10,
    });
    rewardState.setReward({ source: 'quest', payload: { name: 'Shards' } });
    gbDonationState.setReward({
      mode: 'generic',
      amount: 5,
      formattedName: 'GB reward',
    });
    state.setHiddenRewards([{ id: 1 }]);
  };

  const startupMsg = (player_id, user_name) => ({
    responseData: {
      user_data: { player_id, user_name, points: 1000 },
    },
  });

  const assertEmptied = (label) => {
    assert.deepEqual(state.rewardsBySource, {}, `${label}: rewardsBySource`);
    assert.deepEqual(state.rewardsGeneric, {}, `${label}: rewardsGeneric`);
    assert.equal(state.rewardsArmy.length, 0, `${label}: rewardsArmy`);
    assert.equal(state.hiddenRewards.length, 0, `${label}: hiddenRewards`);
    assert.equal(rewardState.getReward(), null, `${label}: rewardState slot`);
    assert.equal(
      gbDonationState.getReward(),
      null,
      `${label}: gbDonationState slot`,
    );
    assert.equal(cityrewardsNode.innerHTML, '', `${label}: #cityrewards DOM`);
    assert.equal(rewardsNode.innerHTML, '', `${label}: #rewards DOM`);
  };

  await t.test(
    'accumulated session rewards render into the mounted panel',
    () => {
      state.clearRewardsState();
      seedSessionRewards();
      const gbTotal = Object.values(state.rewardsBySource.greatBuilding).reduce(
        (sum, n) => sum + n,
        0,
      );
      assert.equal(gbTotal, 5, 'blueprint quantities accumulate');
      assert.match(cityrewardsNode.innerHTML, /5x \S*Blueprint/);
      assert.match(cityrewardsNode.innerHTML, /10x Forge Points/);
      assert.ok(rewardState.getReward(), 'rewardState slot seeded');
      assert.ok(gbDonationState.getReward(), 'gbDonationState slot seeded');
    },
  );

  await t.test('simulated login resets panel state and DOM', () => {
    const user = initializeStartupSession(
      {
        responseData: {
          user_data: { player_id: 4242, user_name: 'Relogin', points: 1000 },
        },
      },
      {
        City: {},
        setMyInfo: () => {},
        setMyScore: () => {},
      },
    );
    assert.ok(user, 'startup marker returned the user payload');
    assertEmptied('login');
  });

  await t.test(
    'same-player map reentry keeps the loot log; a new identity resets',
    () => {
      initializeStartupSession(startupMsg(4242, 'Relogin'), {
        City: {},
        state,
      });
      seedSessionRewards();
      assert.ok(Object.keys(state.rewardsBySource).length > 0, 'seeded');

      initializeStartupSession(startupMsg(4242, 'Relogin'), {
        City: {},
        state,
      });
      assert.ok(
        Object.keys(state.rewardsBySource).length > 0,
        'same-identity reentry must keep the loot log',
      );
      assert.match(cityrewardsNode.innerHTML, /10x Forge Points/);

      initializeStartupSession(startupMsg(9999, 'Switched'), {
        City: {},
        state,
      });
      assertEmptied('identity change');
    },
  );

  await t.test(
    'nested #cityrewards-inside-#rewards mount renders one card and survives reset',
    () => {
      const holder = createNode('cityrewards');
      const wrapper = createNode('rewards');
      const stray = createNode('stale-card');
      wrapper.children = [stray, holder];
      wrapper.contains = (n) => n === wrapper || n === holder;
      holder.contains = (n) => n === holder;
      stray.remove = () => {
        stray.removed = true;
        wrapper.children = wrapper.children.filter((c) => c !== stray);
      };
      let wrapperHtml = '';
      Object.defineProperty(wrapper, 'innerHTML', {
        get: () => wrapperHtml,
        set: (value) => {
          wrapperHtml = value;
          if (value === '') wrapper.children = [];
        },
      });

      const previousDocument = globalThis.document;
      globalThis.document = {
        getElementById: (id) =>
          id === 'cityrewards' ? holder
          : id === 'rewards' ? wrapper
          : null,
        createElement: (tag) => createNode(tag),
        addEventListener() {},
        removeEventListener() {},
      };
      try {
        showReward('quest', { name: 'Fresh Loot', amount: 2 });
        assert.equal(
          stray.removed,
          true,
          'stale direct wrapper card is pruned on render',
        );
        assert.match(
          holder.innerHTML,
          /REWARDS/,
          'the full card renders into the nested holder',
        );
        assert.equal(
          wrapper.children.includes(holder),
          true,
          'holder stays mounted',
        );

        resetRewardsSession();
        assert.equal(holder.innerHTML, '', 'reset clears the card content');
        assert.equal(
          wrapper.children.includes(holder),
          true,
          'reset must NOT detach the holder by clearing the wrapper',
        );
        assert.match(wrapper.innerHTML, /cityrewards|^$/, 'wrapper untouched');

        showReward('quest', { name: 'Later Loot', amount: 1 });
        assert.match(holder.innerHTML, /REWARDS/);
        assert.equal(
          wrapper.children.filter((c) => c !== holder).length,
          0,
          'still exactly one card mount',
        );
      } finally {
        globalThis.document = previousDocument;
      }
    },
  );

  await t.test(
    'world switch through the bridge default resets again',
    async () => {
      seedSessionRewards();
      assert.ok(Object.keys(state.rewardsBySource).length > 0, 'reseeded');
      assert.match(cityrewardsNode.innerHTML, /10x Forge Points/);

      globalThis.__webpack_require__ = () => {};
      let switchToWorld;
      bindNetworkBridge({
        storage: {
          setWorld() {},
          registerKnownWorld() {},
          isPlayableWorld: () => true,
          getWorldSettings: async () => ({}),
        },
        networkListeners: (deps) => {
          switchToWorld = deps.switchToWorld;
        },
      });
      assert.equal(
        typeof switchToWorld,
        'function',
        'bridge exposed a switch fn',
      );

      await switchToWorld('zz7');
      assertEmptied('world switch');

      showReward('quest', { name: 'Fresh Start', amount: 1 });
      assert.deepEqual(Object.keys(state.rewardsBySource), ['quest']);
      const questTotal = Object.values(state.rewardsBySource.quest).reduce(
        (sum, n) => sum + n,
        0,
      );
      assert.equal(questTotal, 1, 'post-reset accumulation starts clean');
      state.clearRewardsState();
      cityrewardsNode.innerHTML = '';
    },
  );
});
