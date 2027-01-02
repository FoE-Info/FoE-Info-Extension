import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { checkDocs } from '../../scripts/check-docs.mjs';

function fixture(t, maintenance, omit) {
  const guides = [
    'docs/architecture.md',
    'docs/security-architecture.md',
    'docs/repository-contracts.md',
    'docs/browser-debugging.md',
    'CONTRIBUTING.md',
  ];
  const root = mkdtempSync(join(tmpdir(), 'foe-verify.'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'docs'));
  for (const guide of guides) writeFileSync(join(root, guide), 'Guide');
  writeFileSync(
    join(root, 'AGENTS.md'),
    [
      'docs/maintenance.md#current-work',
      './docs/index.md#some-codejs-1',
      ...guides,
    ]
      .filter((url) => url !== omit)
      .map((url) => '[renamed]( ' + url + ' )')
      .join(' '),
  );
  writeFileSync(
    join(root, 'docs/index.md'),
    '## Some `code.js`\n## Some `code.js`\n[external](https://example.com)\n`[example](missing)`',
  );
  writeFileSync(join(root, 'docs/maintenance.md'), maintenance);
  return checkDocs(root);
}

test('resolves duplicate headings and same-file links, skipping historical sources', (t) => {
  assert.deepEqual(
    fixture(t, '## Current work\n[old](#history)\n## History\n[gone](gone.md)'),
    { count: 8, errors: [] },
  );
});

test('reports broken files and anchors with source lines in current subsections', (t) => {
  const { errors } = fixture(
    t,
    '## Current work\n### Notes\n[a](missing.md)\n[b](index.md#gone)',
  );
  assert.deepEqual(errors, [
    'docs/maintenance.md:3 missing.md (missing repository file)',
    'docs/maintenance.md:4 index.md#gone (missing heading)',
  ]);
});

test('fails if the current work section disappears', (t) => {
  assert.deepEqual(
    fixture(t, '## History', 'docs/maintenance.md#current-work').errors,
    [
      'AGENTS.md: missing required link to docs/maintenance.md#current-work',
      'docs/maintenance.md: missing Current work section',
    ],
  );
});

test('missing entrypoint destinations fail even when all remaining links resolve', (t) => {
  for (const target of [
    'docs/maintenance.md#current-work',
    'docs/security-architecture.md',
  ]) {
    assert.deepEqual(fixture(t, '## Current work', target).errors, [
      'AGENTS.md: missing required link to ' + target,
    ]);
  }
});
