import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const { QuestService } = require('../../src/js/msg/QuestService.js');
const { collectReward } = require('../../src/js/msg/RewardService.js');

const TWO_FP = {
  type: 'resource',
  subType: 'strategy_points',
  amount: 2,
  name: '2 Forge Points',
};

function setup() {
  const entries = [];
  const service = new QuestService({
    rewardState: { setReward: (entry) => entries.push(entry) },
  });
  return { entries, service };
}

function questBatch(service, questId, state, rewards) {
  return service.getUpdates({
    responseData: [
      { id: questId, type: 'generic', state, genericRewards: rewards },
    ],
  });
}

function collect(service, questId) {
  const requestId = 4000 + questId;
  return service.getUpdates(
    {
      requestClass: 'QuestService',
      requestMethod: 'getUpdates',
      requestId,
      responseData: [],
    },
    {
      requestPayload: [
        {
          requestId,
          requestClass: 'QuestService',
          requestMethod: 'advanceQuest',
          requestData: [questId],
        },
      ],
    },
  );
}

test('quest loot is counted at collect time only', async (t) => {
  await t.test(
    'ready -> absent, collect -> present once, re-collect -> once',
    () => {
      const { entries, service } = setup();

      questBatch(service, 500, 'accepted', []);
      questBatch(service, 500, 'collectReward', [TWO_FP]);
      assert.equal(
        entries.length,
        0,
        'uncollected ready reward never reaches the loot panel',
      );

      const first = collect(service, 500);
      assert.deepEqual(
        first.claimedQuestIds,
        [500],
        'claim detected via full-batch request scan',
      );
      assert.equal(entries.length, 1, 'collect publishes the reward once');
      assert.equal(entries[0].source, 'quest');
      assert.equal(entries[0].payload, TWO_FP);

      collect(service, 500);
      collect(service, 500);
      questBatch(service, 500, 'collectReward', [TWO_FP]);
      assert.equal(
        entries.length,
        1,
        're-collect and repeated ready batches stay idempotent',
      );
    },
  );

  await t.test('repeated ready batches do not pre-count the same loot', () => {
    const { entries, service } = setup();
    questBatch(service, 700016, 'collectReward', [TWO_FP]);
    questBatch(service, 700016, 'collectReward', [TWO_FP]);
    assert.equal(entries.length, 0);
    collect(service, 700016);
    assert.equal(entries.length, 1, 'the loot arrives exactly once');
  });

  await t.test('a claim for an unobserved quest invents no loot', () => {
    const { entries, service } = setup();
    const result = collect(service, 999);
    assert.deepEqual(result.claimedQuestIds, [999]);
    assert.equal(result.claimedRewards, 0);
    assert.equal(entries.length, 0, 'never-observed quests publish nothing');
  });

  await t.test(
    'collecting a quest observed as closed stays single-counted',
    () => {
      const { entries, service } = setup();
      questBatch(service, 600, 'collectReward', [TWO_FP]);
      collect(service, 600);
      assert.equal(entries.length, 1);

      questBatch(service, 600, 'closed', [TWO_FP]);
      assert.equal(
        entries.length,
        1,
        'the collected-state transition does not repeat the claim',
      );
    },
  );

  await t.test(
    'closed rows never count without a collect action (737,700x Supplies)',
    () => {
      const { entries, service } = setup();
      const bigSupplies = {
        type: 'resource',
        subType: 'supplies',
        amount: 737700,
        name: '737700 Supplies',
      };
      service.getUpdates({
        responseData: [
          { id: 601, state: 'closed', genericRewards: [bigSupplies] },
        ],
      });
      service.getUpdates({
        responseData: [
          { id: 601, state: 'closed', genericRewards: [bigSupplies] },
        ],
      });
      assert.equal(
        entries.length,
        0,
        'backlog/season closes never flood the tally',
      );

      collect(service, 601);
      assert.equal(entries.length, 1);
      assert.equal(entries[0].payload, bigSupplies);
      collect(service, 601);
      assert.equal(entries.length, 1, 're-claim stays idempotent');
    },
  );

  await t.test(
    'the grant envelope counts the collect and dedupes with the claim',
    () => {
      const { entries, service } = setup();
      const envelope = (questId, rewards, requestId) =>
        collectReward(
          {
            requestClass: 'RewardService',
            requestMethod: 'collectReward',
            requestId,
            responseData: [[...rewards], 'default'],
          },
          {
            state: { setReward: (entry) => entries.push(entry) },
            options: { showRewards: true },
            questLedger: service,
            context: {
              requestPayload: [
                {
                  requestId,
                  requestClass: 'QuestService',
                  requestMethod: 'advanceQuest',
                  requestData: [questId],
                },
              ],
            },
          },
        );

      envelope(620, [TWO_FP], 21);
      assert.equal(entries.length, 1);
      assert.equal(entries[0].source, 'quest');

      envelope(620, [TWO_FP], 22);
      assert.equal(entries.length, 1);

      questBatch(service, 621, 'collectReward', [TWO_FP]);
      collect(service, 621);
      const afterSettle = entries.length;
      envelope(621, [TWO_FP], 23);
      assert.equal(entries.length, afterSettle, 'settle already held the slot');

      envelope(622, [TWO_FP], 24);
      const afterEnvelope = entries.length;
      questBatch(service, 622, 'collectReward', [TWO_FP]);
      collect(service, 622);
      assert.equal(entries.length, afterEnvelope, 'settle defers to envelope');
    },
  );

  await t.test('hidden rewards leave the envelope slot free', () => {
    const { entries, service } = setup();
    collectReward(
      {
        requestClass: 'RewardService',
        requestMethod: 'collectReward',
        requestId: 31,
        responseData: [[TWO_FP], 'default'],
      },
      {
        state: {
          setReward: () => {
            throw new Error('hidden rewards published');
          },
        },
        options: { showRewards: false },
        questLedger: service,
        context: {
          requestPayload: [
            {
              requestId: 31,
              requestClass: 'QuestService',
              requestMethod: 'advanceQuest',
              requestData: [630],
            },
          ],
        },
      },
    );
    questBatch(service, 630, 'collectReward', [TWO_FP]);
    collect(service, 630);
    assert.equal(entries.length, 1);
  });

  await t.test('a new recurring cycle counts its own resolved payout', () => {
    const { entries, service } = setup();
    questBatch(service, 700, 'collectReward', [TWO_FP]);
    collect(service, 700);
    assert.equal(entries.length, 1);

    questBatch(service, 700, 'accepted', []);
    questBatch(service, 700, 'collectReward', [
      { ...TWO_FP, amount: 4, name: '4 Forge Points' },
    ]);
    assert.equal(entries.length, 1, 'still uncollected after the reset');
    collect(service, 700);
    assert.equal(entries.length, 2);
    assert.equal(entries[1].payload.amount, 4);
  });

  await t.test('ready loot is ignored while the rewards option is off', () => {
    const { entries, service } = setup();
    service.resolveShowRewards = () => false;
    questBatch(service, 710, 'collectReward', [TWO_FP]);
    collect(service, 710);
    assert.equal(entries.length, 0);
  });

  await t.test(
    'event quest pickup rides behind other requests and the push carries the loot',
    () => {
      const { entries, service } = setup();
      const claimBatch = (requestId) =>
        service.getUpdates(
          {
            requestClass: 'QuestService',
            requestMethod: 'getUpdates',
            requestId,
            responseData: [
              {
                id: 700023,
                type: 'SeasonSpecial_event_quest',
                state: 'collectReward',
                genericRewards: [TWO_FP],
              },
            ],
          },
          {
            requestPayload: [
              {
                requestId: 96,
                requestClass: 'QuestService',
                requestMethod: 'getQuestCategoryTimes',
                requestData: [],
              },
              {
                requestId: 97,
                requestClass: 'QuestService',
                requestMethod: 'advanceQuest',
                requestData: [700023],
              },
            ],
          },
        );

      const result = claimBatch(100000054);
      assert.deepEqual(result.claimedQuestIds, [700023]);
      assert.equal(
        result.claimedRewards,
        1,
        'claim-batch-carried loot settles at collect time',
      );
      assert.equal(entries.length, 1);
      assert.equal(entries[0].source, 'quest');
      assert.equal(entries[0].payload, TWO_FP);

      const again = claimBatch(100000055);
      assert.equal(again.claimedRewards, 0);
      assert.equal(entries.length, 1, 're-claim stays idempotent');
    },
  );

  await t.test('batched claims settle every claimed quest exactly once', () => {
    const { entries, service } = setup();
    const fpA = { ...TWO_FP, amount: 2 };
    const fpB = { ...TWO_FP, amount: 3, name: '3 Forge Points' };
    const claimPayload = [
      {
        requestId: 11,
        requestClass: 'QuestService',
        requestMethod: 'advanceQuest',
        requestData: [911],
      },
      {
        requestId: 12,
        requestClass: 'QuestService',
        requestMethod: 'advanceQuest',
        requestData: [912],
      },
    ];
    const result = service.getUpdates(
      {
        requestClass: 'QuestService',
        requestMethod: 'getUpdates',
        requestId: 13,
        responseData: [
          { id: 911, state: 'collectReward', genericRewards: [fpA] },
          { id: 912, state: 'collectReward', genericRewards: [fpB] },
        ],
      },
      { requestPayload: claimPayload },
    );
    assert.deepEqual(result.claimedQuestIds, [911, 912]);
    assert.equal(result.claimedRewards, 2);
    assert.deepEqual(
      entries.map((entry) => entry.payload.amount),
      [2, 3],
    );

    service.getUpdates(
      {
        requestClass: 'QuestService',
        requestMethod: 'getUpdates',
        requestId: 14,
        responseData: [
          { id: 911, state: 'collectReward', genericRewards: [fpA] },
          { id: 912, state: 'collectReward', genericRewards: [fpB] },
        ],
      },
      { requestPayload: claimPayload },
    );
    assert.equal(entries.length, 2, 're-delivery settles nothing more');
  });

  await t.test(
    'a claim batch that already advanced the quest invents nothing',
    () => {
      const { entries, service } = setup();
      const result = service.getUpdates(
        {
          requestClass: 'QuestService',
          requestMethod: 'getUpdates',
          requestId: 55,
          responseData: [
            {
              id: 920,
              state: 'accepted',
              genericRewards: [{ type: '', name: 'Random Reward' }],
            },
          ],
        },
        {
          requestPayload: [
            {
              requestId: 55,
              requestClass: 'QuestService',
              requestMethod: 'advanceQuest',
              requestData: [920],
            },
          ],
        },
      );
      assert.deepEqual(result.claimedQuestIds, [920]);
      assert.equal(entries.length, 0);
    },
  );

  await t.test(
    'a claim answered under its own method name settles through the same pipeline',
    () => {
      const { entries, service } = setup();
      const msg = {
        requestClass: 'QuestService',
        requestMethod: 'advanceQuest',
        requestId: 97,
        requestData: [730],
        responseData: [
          { id: 730, state: 'collectReward', genericRewards: [TWO_FP] },
        ],
      };
      const result = service.advanceQuest(msg, {});
      assert.deepEqual(result.claimedQuestIds, [730]);
      assert.equal(entries.length, 1);
      assert.equal(entries[0].source, 'quest');
      assert.equal(entries[0].payload, TWO_FP);

      service.advanceQuest({ ...msg, requestId: 98 }, {});
      assert.equal(
        entries.length,
        1,
        're-delivered claim responses stay idempotent',
      );
    },
  );

  await t.test(
    'the first observed batch counts only the quest it actually claimed',
    () => {
      const entries = [];
      const service = new QuestService({
        rewardState: { setReward: (entry) => entries.push(entry) },
      });
      service.getUpdates(
        {
          requestClass: 'QuestService',
          requestMethod: 'getUpdates',
          requestId: 61,
          responseData: [
            { id: 930, state: 'closed', genericRewards: [TWO_FP] },
            { id: 931, state: 'closed', genericRewards: [TWO_FP] },
          ],
        },
        {
          requestPayload: [
            {
              requestId: 61,
              requestClass: 'QuestService',
              requestMethod: 'advanceQuest',
              requestData: [930],
            },
          ],
        },
      );
      assert.equal(
        entries.length,
        1,
        'the claimed quest counts; the unclaimed backlog row stays out',
      );
      assert.equal(entries[0].payload, TWO_FP);

      service.getUpdates({
        responseData: [{ id: 931, state: 'closed', genericRewards: [TWO_FP] }],
      });
      assert.equal(entries.length, 1);
    },
  );
});
