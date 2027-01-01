import assert from 'node:assert/strict';
import test from 'node:test';
import { IncidentState } from '../../src/js/state/CityDomainState.js';
import { bindIncidentPanels } from '../../src/js/ui/incidentsPanel.js';

test('incidentRenderBinding Suite', async (t) => {
  await t.test(
    'bindIncidentPanels subscribes to incidents, serverTime, and all channels',
    () => {
      const store = new IncidentState();
      const calls = [];
      const mockRenderer = (target, context) => {
        calls.push({ target, context });
      };

      const mockTarget = { id: 'incidents', innerHTML: '' };
      const unsubscribe = bindIncidentPanels(store, {
        renderer: mockRenderer,
        targetEl: mockTarget,
        showOptions: { showIncidents: true },
        collapseIncidents: false,
      });

      // Test incidents channel
      const testRewards = [{ type: 'incident_pothole_1x1' }];
      store.setIncidents(testRewards);

      assert.equal(calls.length, 1);
      assert.strictEqual(calls[0].target, mockTarget);
      assert.deepEqual(calls[0].context.hiddenRewards, testRewards);
      assert.equal(calls[0].context.collapseIncidents, false);

      // Test serverTime channel
      store.setServerTime(1700000000);
      assert.equal(calls.length, 2);
      assert.equal(calls[1].context.serverTime, 1700000000);

      // Test all channel notify
      store.notify('all');
      assert.equal(calls.length, 3);

      // Test unhandled channel does not trigger renderer
      store.notify('other');
      assert.equal(calls.length, 3);

      unsubscribe();
      store.setIncidents([]);
      assert.equal(calls.length, 3);
    },
  );

  await t.test(
    'bindIncidentPanels with default options renders live incidents into target container',
    () => {
      const store = new IncidentState();
      const mockTarget = { id: 'incidents', innerHTML: '' };
      const nowSec = Math.floor(Date.now() / 1000);

      // Mirrors initializeUIBindings() calling bindIncidentPanels(undefined, undefined)
      const unsubscribe = bindIncidentPanels(store, {
        targetEl: mockTarget,
      });
      try {
        store.setIncidents([
          {
            type: 'incident_fallen_tree_1x1',
            position: { context: 'cityRoadSmall' },
            startTime: nowSec - 120,
            expireTime: nowSec + 1800,
          },
        ]);
        assert.ok(
          mockTarget.innerHTML.includes('id="incidentsTip"'),
          'default binding must render incidents without requiring window.showOptions',
        );
        assert.ok(mockTarget.innerHTML.includes('Fallen Tree'));
      } finally {
        unsubscribe();
      }
    },
  );
});
