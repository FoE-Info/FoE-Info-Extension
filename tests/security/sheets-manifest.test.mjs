import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('Sheets response redirect has CSP and host access without becoming a configured destination', async () => {
  const manifest = JSON.parse(readFileSync('src/chrome/manifest.json', 'utf8'));
  const origin = 'https://script.googleusercontent.com';
  assert.ok(manifest.host_permissions.includes(`${origin}/*`));
  const connect = manifest.content_security_policy.extension_pages
    .split(';')
    .find((part) => part.trim().startsWith('connect-src '));
  assert.ok(connect.trim().split(/\s+/).includes(origin));
  const { validateGoogleSheetUrl } =
    await import('../../src/js/utils/destinationValidator.js');
  assert.equal(
    validateGoogleSheetUrl(`${origin}/macros/echo?user_content_key=test`).valid,
    false,
  );
});
