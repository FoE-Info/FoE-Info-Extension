import assert from 'node:assert/strict';
import test from 'node:test';
import copy from '../../src/js/ui/armyCopy.js';

test('Army copy groups eras and retains translated totals and signed changes', () => {
  const text = (textContent) => ({ textContent });
  const row = (era, cells) => ({
    textContent: cells.join(''),
    classList: { contains: () => era },
    querySelectorAll: () => cells.map(text),
  });
  const nodes = {
    '.mb-2': { querySelector: () => text('Total') },
    '#armyUnits3': text('Units: 758,898'),
    '#armyUnits2': {
      ...text('Rogues: 55,268'),
      nextElementSibling: text('-10'),
    },
  };
  const body = {
    querySelector: (selector) => nodes[selector],
    querySelectorAll: () => [
      row(true, ['SAD']),
      row(false, ['Anvil', '1,760']),
      row(true, ['SASH']),
      row(false, ['Galactic Juggernaut', '149,931 +8']),
    ],
  };
  assert.equal(
    copy.formatArmyCopy(body),
    'Total:\nUnits: 758,898\nRogues: 55,268 -10\n\nSAD\nAnvil 1,760\n\nSASH\nGalactic Juggernaut 149,931 +8',
  );
});

test('Army copy includes signed total Units diff when present and ignores empty br sibling', () => {
  const text = (textContent) => ({ textContent });
  const withUnitsDiff = {
    querySelector: (selector) =>
      ({
        '.mb-2': { querySelector: () => text('Total') },
        '#armyUnits3': {
          ...text('Units: 362,897'),
          nextElementSibling: text('-2'),
        },
        '#armyUnits2': {
          ...text('Rogues: 46,355'),
          nextElementSibling: text(''),
        },
      })[selector],
    querySelectorAll: () => [],
  };
  assert.equal(
    copy.formatArmyCopy(withUnitsDiff),
    'Total:\nUnits: 362,897 -2\nRogues: 46,355',
  );

  const withBrSibling = {
    querySelector: (selector) =>
      ({
        '.mb-2': { querySelector: () => text('Total') },
        '#armyUnits3': {
          ...text('Units: 362,899'),
          nextElementSibling: text(''),
        },
        '#armyUnits2': text('Rogues: 46,355'),
      })[selector],
    querySelectorAll: () => [],
  };
  assert.equal(
    copy.formatArmyCopy(withBrSibling),
    'Total:\nUnits: 362,899\nRogues: 46,355',
  );
});

test('Army copy ignores Changes table and copies only Total and clean era inventory', () => {
  const text = (textContent) => ({ textContent });
  const row = (era, cells) => ({
    textContent: cells.join(''),
    classList: { contains: () => era },
    querySelectorAll: () => cells.map(text),
  });
  const inventoryRows = [
    row(true, ['FE']),
    row(false, ['Hover Tank', '11,074']),
  ];
  const changeRows = [row(false, ['Hover Tank (FE)', '-2'])];
  const body = {
    querySelector: (selector) =>
      ({
        '.mb-2': { querySelector: () => text('Total') },
        '#armyUnits3': {
          ...text('Units: 362,897'),
          nextElementSibling: text('-2'),
        },
        '#armyUnits2': text('Rogues: 46,355'),
        '#armyInventoryTable': {
          querySelectorAll: () => inventoryRows,
        },
      })[selector],
    querySelectorAll: () => [...changeRows, ...inventoryRows],
  };
  assert.equal(
    copy.formatArmyCopy(body),
    'Total:\nUnits: 362,897 -2\nRogues: 46,355\n\nFE\nHover Tank 11,074',
  );
});
