import assert from 'node:assert/strict';
import test from 'node:test';
import pkg from '../../src/js/ui/optionsForm.js';

const {
  CHECKBOX_CONFIG,
  populateForm,
  readGlobalSettingsFromForm,
  readWorldSettingsFromForm,
} = pkg;

function createMockElement(initial = {}) {
  return {
    checked: initial.checked ?? false,
    value: initial.value ?? '',
  };
}

function setupMockDOM() {
  const elements = {};
  for (const { id } of CHECKBOX_CONFIG) {
    elements[id] = createMockElement({ checked: true });
  }
  elements['donationPercent'] = createMockElement({ value: '185' });
  elements['donationGoldPercent'] = createMockElement({ value: '125' });
  elements['donationSuffix'] = createMockElement({ value: ' Arc' });
  elements['targets'] = createMockElement({ value: 'targets_list' });
  elements['targetText'] = createMockElement({ value: 'Target #1' });
  elements['discordTargetURL'] = createMockElement({
    value: 'https://discord.com/api/webhooks/123456/abcdef-token',
  });
  elements['sheetGuildURL'] = createMockElement({
    value: 'https://script.google.com/macros/s/AKfycbw6QT/exec',
  });
  elements['minSize'] = createMockElement({ value: '45' });
  elements['language'] = createMockElement({ value: 'de' });
  elements['theme'] = createMockElement({ value: 'auto' });
  elements['GBGtimeMode'] = createMockElement({ value: 'server' });
  elements['dateTimeFormat'] = createMockElement({
    value: 'DD.MM.YYYY HH:mm:ss',
  });
  elements['customDateTimePattern'] = createMockElement({ value: '' });
  elements['customPatternDiv'] = { style: { display: 'none' } };

  globalThis.document = {
    getElementById: (id) => elements[id] || null,
  };

  return elements;
}

test('optionsForm - readWorldSettingsFromForm and readGlobalSettingsFromForm', () => {
  const elements = setupMockDOM();

  const worldSettings = readWorldSettingsFromForm();
  assert.strictEqual(worldSettings.showOptions.showBonus, true);
  assert.strictEqual(
    worldSettings.showOptions.showInternationalExpedition,
    true,
  );
  assert.strictEqual(worldSettings.showOptions.showGuildPosition, true);
  assert.strictEqual(worldSettings.showOptions.showGalaxy, true);
  assert.strictEqual(worldSettings.showOptions.clipboard, true);
  assert.strictEqual(worldSettings.showOptions.showQuantum, true);
  assert.strictEqual(worldSettings.showOptions.showQuantumLeaderboard, true);
  assert.strictEqual(worldSettings.showOptions.GBGtimeMode, 'server');

  // Test reading 'local'
  elements['GBGtimeMode'].value = 'local';
  const worldSettingsLocal = readWorldSettingsFromForm();
  assert.strictEqual(worldSettingsLocal.showOptions.GBGtimeMode, 'local');

  assert.strictEqual(worldSettings.donation.percent, 185);
  assert.strictEqual(worldSettings.donation.goldPercent, 125);
  assert.strictEqual(worldSettings.donation.suffix, ' Arc');
  assert.strictEqual(worldSettings.donation.targets, 'targets_list');
  assert.strictEqual(worldSettings.donation.targetText, 'Target #1');
  assert.strictEqual(
    worldSettings.webhooks.discordTargetURL,
    'https://discord.com/api/webhooks/123456/abcdef-token',
  );
  assert.strictEqual(
    worldSettings.webhooks.sheetGuildURL,
    'https://script.google.com/macros/s/AKfycbw6QT/exec',
  );
  assert.strictEqual(worldSettings.toolOptions.minSize, 45);

  // When minSize is empty, 0, or negative, defaults to 50
  elements['minSize'].value = '0';
  assert.strictEqual(readWorldSettingsFromForm().toolOptions.minSize, 50);
  elements['minSize'].value = '';
  assert.strictEqual(readWorldSettingsFromForm().toolOptions.minSize, 50);

  // Donation % clamping & empty fallbacks for both tiers
  elements['donationPercent'].value = '';
  elements['donationGoldPercent'].value = '';
  let clamped = readWorldSettingsFromForm();
  assert.strictEqual(clamped.donation.percent, 190);
  assert.strictEqual(clamped.donation.goldPercent, 120);

  elements['donationPercent'].value = '300';
  elements['donationGoldPercent'].value = '-5';
  clamped = readWorldSettingsFromForm();
  assert.strictEqual(clamped.donation.percent, 250);
  assert.strictEqual(clamped.donation.goldPercent, 0);

  elements['donationPercent'].value = '185';
  elements['donationGoldPercent'].value = '125';

  // When targets is empty or whitespace, defaults to 'Targets'
  elements['targets'].value = '';
  assert.strictEqual(readWorldSettingsFromForm().donation.targets, 'Targets');
  elements['targets'].value = '   ';
  assert.strictEqual(readWorldSettingsFromForm().donation.targets, 'Targets');
  elements['targets'].value = 'targets_list';

  const globalSettings = readGlobalSettingsFromForm();
  assert.strictEqual(globalSettings.language, 'de');
  assert.strictEqual(globalSettings.theme, 'auto');
  assert.strictEqual(
    globalSettings.timeFormatting.dateTimeFormat,
    'DD.MM.YYYY HH:mm:ss',
  );
  assert.strictEqual(globalSettings.timeFormatting.timeFormat, 'HH:mm:ss');
  assert.strictEqual(globalSettings.timeFormatting.customPattern, '');

  // Test 12-hour US preset derives 12-hour time format
  elements['dateTimeFormat'].value = 'MM/DD/YYYY hh:mm:ss A';
  elements['theme'].value = 'dark';
  const globalSettings12h = readGlobalSettingsFromForm();
  assert.strictEqual(globalSettings12h.timeFormatting.timeFormat, 'hh:mm:ss A');
  assert.strictEqual(globalSettings12h.theme, 'dark');
});

test('optionsForm - populateForm binds settings to DOM', () => {
  const elements = setupMockDOM();

  populateForm(
    {
      showOptions: {
        showBonus: false,
        showInternationalExpedition: false,
        showGuildPosition: false,
        showGalaxy: false,
        showQuantum: false,
        showQuantumLeaderboard: false,
        GBGtimeMode: 'local',
      },
      donation: {
        percent: 195,
        goldPercent: 122,
        suffix: ' FP',
        targets: 'new_targets',
        targetText: 'Take safe spot',
      },
      webhooks: {
        discordTargetURL: 'https://discord.test',
        sheetGuildURL: 'https://sheet.test',
      },
      toolOptions: {
        minSize: 60,
      },
    },
    { language: 'fr', theme: 'dark' },
  );

  assert.strictEqual(elements['bonus'].checked, false);
  assert.strictEqual(elements['InternationalExpedition'].checked, false);
  assert.strictEqual(elements['donationGuildPosition'].checked, false);
  assert.strictEqual(elements['showGalaxy'].checked, false);
  assert.strictEqual(elements['quantumContributions'].checked, false);
  assert.strictEqual(elements['quantumLeaderboard'].checked, false);
  assert.strictEqual(elements['GBGtimeMode'].value, 'local');
  assert.strictEqual(elements['donationPercent'].value, 195);
  assert.strictEqual(elements['donationGoldPercent'].value, 122);
  assert.strictEqual(elements['donationSuffix'].value, ' FP');
  assert.strictEqual(elements['targets'].value, 'new_targets');
  assert.strictEqual(elements['targetText'].value, 'Take safe spot');
  assert.strictEqual(
    elements['discordTargetURL'].value,
    'https://discord.test',
  );
  assert.strictEqual(elements['sheetGuildURL'].value, 'https://sheet.test');
  assert.strictEqual(elements['minSize'].value, 60);
  assert.strictEqual(elements['language'].value, 'fr');
  assert.strictEqual(elements['theme'].value, 'dark');

  // Test fallback to 50 when minSize is 0 or undefined
  populateForm({ toolOptions: { minSize: 0 } }, {});
  assert.strictEqual(elements['minSize'].value, 50);
  assert.strictEqual(elements['theme'].value, 'auto');
  populateForm({ toolOptions: {} }, {});
  assert.strictEqual(elements['minSize'].value, 50);

  // Test fallback to Targets when donation.targets is empty, whitespace, or undefined
  populateForm({ donation: { targets: '' } }, {});
  assert.strictEqual(elements['targets'].value, 'Targets');
  populateForm({ donation: { targets: '   ' } }, {});
  assert.strictEqual(elements['targets'].value, 'Targets');
  populateForm({ donation: {} }, {});
  assert.strictEqual(elements['targets'].value, 'Targets');
  assert.strictEqual(elements['donationGoldPercent'].value, 120);
});

test('optionsForm - invalid destination URLs are rejected at intake', () => {
  const elements = setupMockDOM();

  // Set invalid URLs
  elements['discordTargetURL'] = createMockElement({
    value: 'https://evil.example.com/not-a-webhook',
  });
  elements['sheetGuildURL'] = createMockElement({
    value: 'http://script.google.com/malicious',
  });

  const worldSettings = readWorldSettingsFromForm();

  // Invalid destinations are normalized to empty string at intake
  assert.strictEqual(worldSettings.webhooks.discordTargetURL, '');
  assert.strictEqual(worldSettings.webhooks.sheetGuildURL, '');
});

test('optionsForm - empty destination URLs are accepted at intake', () => {
  const elements = setupMockDOM();

  elements['discordTargetURL'] = createMockElement({ value: '' });
  elements['sheetGuildURL'] = createMockElement({ value: '' });

  const worldSettings = readWorldSettingsFromForm();

  assert.strictEqual(worldSettings.webhooks.discordTargetURL, '');
  assert.strictEqual(worldSettings.webhooks.sheetGuildURL, '');
});

test('optionsForm - http: scheme destinations are rejected at intake', () => {
  const elements = setupMockDOM();

  elements['discordTargetURL'] = createMockElement({
    value: 'http://discord.com/api/webhooks/123456/abcdef',
  });
  elements['sheetGuildURL'] = createMockElement({
    value: 'http://script.google.com/macros/s/AKfycbw/exec',
  });

  const worldSettings = readWorldSettingsFromForm();

  assert.strictEqual(worldSettings.webhooks.discordTargetURL, '');
  assert.strictEqual(worldSettings.webhooks.sheetGuildURL, '');
});
