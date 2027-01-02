import assert from 'node:assert/strict';
import { test } from 'node:test';
import serviceDomBridge from '../../src/js/ui/serviceDomBridge.js';

function withJqueryI18n(recorder) {
  const original$ = globalThis.$;
  globalThis.$ = { i18n: (options) => recorder.push(options.locale) };
  return (locale) => {
    try {
      serviceDomBridge.applyStartupLocale(locale);
    } finally {
      if (original$ === undefined) delete globalThis.$;
      else globalThis.$ = original$;
    }
  };
}

test('applyStartupLocale strips the region subtag from a game locale tag', () => {
  const calls = [];
  withJqueryI18n(calls)('en-US');
  assert.deepEqual(calls, ['en']);
});

test('applyStartupLocale maps every canonical region tag onto its language', () => {
  const expected = {
    'de-DE': 'de',
    'el-GR': 'el',
    'en-GB': 'en',
    'en-US': 'en',
    'es-ES': 'es',
    'fr-FR': 'fr',
    'gr-GR': 'gr',
    'it-IT': 'it',
  };
  for (const [tag, language] of Object.entries(expected)) {
    const calls = [];
    withJqueryI18n(calls)(tag);
    assert.deepEqual(
      calls,
      [language],
      `${tag} should normalize to ${language}`,
    );
  }
});

test('applyStartupLocale leaves a bare canonical code unchanged', () => {
  const calls = [];
  withJqueryI18n(calls)('de');
  assert.deepEqual(calls, ['de']);
});

test('applyStartupLocale does not throw when jq-i18n is unavailable', () => {
  const original$ = globalThis.$;
  delete globalThis.$;
  try {
    assert.doesNotThrow(() => serviceDomBridge.applyStartupLocale('en-US'));
  } finally {
    if (original$ !== undefined) globalThis.$ = original$;
  }
});
