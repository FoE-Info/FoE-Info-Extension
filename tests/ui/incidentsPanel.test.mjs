import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import {
  buildIncidentMarkup,
  buildIncidentTooltip,
  fIncidentName,
  fShowIncidents,
} from '../../src/js/ui/incidentsPanel.js';

describe('incidentsPanel UI Suite', () => {
  describe('fIncidentName', () => {
    it('maps standard road incident types', () => {
      const tree = fIncidentName('incident_fallen_tree_1x1');
      assert.equal(tree.type, 'r');
      assert.equal(tree.text, 'Fallen Tree');

      const tree2x2 = fIncidentName('incident_fallen_tree_2x2');
      assert.equal(tree2x2.type, '<strong>R</strong>');
      assert.equal(tree2x2.text, 'Fallen Tree 2x2');
    });

    it('maps nature and water incident types', () => {
      const bones = fIncidentName('incident_dinosaur_bones');
      assert.equal(bones.type, '<strong>N</strong>');

      const castaway = fIncidentName('incident_castaway');
      assert.equal(castaway.type, 'w');
      assert.equal(castaway.text, 'Castaway');
    });

    it('handles event incidents with green spans', () => {
      const cherry = fIncidentName('spring_cherry_tree');
      assert.equal(cherry.type, "<span class='green'>E</span>");
      assert.equal(cherry.text, 'Cherry Tree');

      const bday = fIncidentName('ages_birthday_gift_1');
      assert.equal(bday.type, "<span class='green'>E</span>");
      assert.equal(bday.text, 'Paper Money');
    });

    it('falls back to ? for unknown incidents', () => {
      const unknown = fIncidentName('incident_unknown_custom');
      assert.equal(unknown.type, '?');
      assert.equal(unknown.text, 'incident_unknown_custom');
    });
  });

  describe('buildIncidentTooltip', () => {
    it('builds tooltip body with legend and active incidents', () => {
      const html = buildIncidentTooltip('Pothole for 0:10:0<br>');
      assert.ok(html.includes('Pothole for 0:10:0<br>'));
      assert.ok(html.includes('data-i18n="legend"'));
      assert.ok(!html.includes('data-i18n="coming"'));
    });

    it('includes Coming Soon section when present', () => {
      const html = buildIncidentTooltip(
        'Pothole for 0:10:0<br>',
        'Shipwreck in 1:0:0<br>',
      );
      assert.ok(html.includes('data-i18n="coming"'));
      assert.ok(html.includes('Shipwreck in 1:0:0<br>'));
    });
  });

  describe('buildIncidentMarkup', () => {
    it('creates alert container with collapsible card and data-i18n="incident"', () => {
      const markup = buildIncidentMarkup({
        type: 'r',
        tooltipHTML: '<div>content</div>',
        isCollapsed: true,
      });

      assert.ok(markup.includes('id="incidentsTip"'));
      assert.ok(markup.includes('id="incidentsTextLabel"'));
      assert.ok(markup.includes('data-i18n="incident"'));
      assert.ok(markup.includes('id="incidentsText"'));
    });
  });

  describe('fShowIncidents container rendering', () => {
    let mockContainer;

    beforeEach(() => {
      mockContainer = {
        innerHTML: '',
        querySelector() {
          return null;
        },
      };
    });

    it('renders empty innerHTML when no rewards are present', () => {
      fShowIncidents(mockContainer);
      assert.equal(mockContainer.innerHTML, '');
    });

    it('uses default showOptions when context omits showOptions, skips expired incidents, and counts down to expireTime / startTime', () => {
      const nowSec = Math.floor(Date.now() / 1000);
      fShowIncidents(mockContainer, {
        hiddenRewards: [
          {
            // Active: started 10m ago, expires in 1h 05m 03s
            type: 'incident_fallen_tree_1x1',
            position: { context: 'cityRoadSmall' },
            startTime: nowSec - 600,
            expireTime: nowSec + 3903,
          },
          {
            // Upcoming: starts in 0h 30m 05s, expires in 24h 30m 05s
            type: 'incident_shipwreck',
            position: { context: 'cityShore' },
            startTime: nowSec + 1805,
            expireTime: nowSec + 88205,
          },
          {
            // Expired: ended 60s ago — must not render
            type: 'incident_pothole_1x1',
            position: { context: 'cityRoadSmall' },
            startTime: nowSec - 7200,
            expireTime: nowSec - 60,
          },
        ],
      });

      assert.ok(
        mockContainer.innerHTML.includes('id="incidentsTip"'),
        'must render #incidentsTip using default showOptions when context omits showOptions',
      );
      assert.match(
        mockContainer.innerHTML,
        /Fallen Tree for 1:05:0[0-3]/,
        'active incident must count down to expireTime, not elapsed since startTime',
      );
      assert.match(
        mockContainer.innerHTML,
        /Shipwreck in 0:30:0[2-5]/,
        'upcoming incident must count down to startTime, not expireTime',
      );
      assert.equal(
        mockContainer.innerHTML.includes('Pothole'),
        false,
        'expired incidents must be omitted',
      );
    });

    it('clears stale markup when rewards become empty or showIncidents is disabled', () => {
      mockContainer.innerHTML = '<div id="incidentsTip">stale</div>';
      fShowIncidents(mockContainer, {
        showOptions: { showIncidents: true },
        hiddenRewards: [],
      });
      assert.equal(mockContainer.innerHTML, '');

      mockContainer.innerHTML = '<div id="incidentsTip">stale</div>';
      const nowSec = Math.floor(Date.now() / 1000);
      fShowIncidents(mockContainer, {
        showOptions: { showIncidents: false },
        hiddenRewards: [
          {
            type: 'incident_fallen_tree_1x1',
            position: { context: 'cityRoadSmall' },
            startTime: nowSec - 60,
            expireTime: nowSec + 3600,
          },
        ],
      });
      assert.equal(mockContainer.innerHTML, '');
    });
  });
});
