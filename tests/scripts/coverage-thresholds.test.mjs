import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  buildCoverageArgs,
  parseCoverageReport,
} from '../../scripts/quality/coverage-thresholds.mjs';

test('parseCoverageReport parses LF and Windows CRLF Node coverage tables', () => {
  const report = [
    'ℹ start of coverage report',
    'ℹ file       | line % | branch % | funcs % | uncovered lines',
    'ℹ src        |        |          |         |',
    'ℹ  js        |        |          |         |',
    'ℹ   utils    |        |          |         |',
    'ℹ    escape.js | 100.00 | 95.00 | 100.00 |',
    'ℹ all files  | 100.00 | 95.00 | 100.00 |',
    'ℹ end of coverage report',
  ].join('\r\n');

  const parsed = parseCoverageReport(report);
  assert.deepEqual(parsed.get('src/js/utils/escape.js'), {
    lines: 100,
    branches: 95,
    functions: 100,
  });
});

test('buildCoverageArgs reports src/js coverage even when checkout path contains a "test" directory', (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'foe-cov-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));

  const repoRoot = path.join(base, 'test');
  fs.mkdirSync(path.join(repoRoot, 'src', 'js'), { recursive: true });
  fs.mkdirSync(path.join(repoRoot, 'tests'), { recursive: true });
  fs.writeFileSync(
    path.join(repoRoot, 'src', 'js', 'sample.js'),
    'export function add(a, b) {\n  return a + b;\n}\n',
  );
  fs.writeFileSync(
    path.join(repoRoot, 'tests', 'sample.test.mjs'),
    "import assert from 'node:assert/strict';\nimport test from 'node:test';\nimport { add } from '../src/js/sample.js';\ntest('add', () => assert.equal(add(1, 2), 3));\n",
  );

  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const run = spawnSync(
    process.execPath,
    buildCoverageArgs(['tests/sample.test.mjs']),
    { cwd: repoRoot, env, encoding: 'utf8' },
  );
  assert.equal(run.status, 0, run.stderr);
  const parsed = parseCoverageReport(run.stdout + run.stderr);
  assert.deepEqual(parsed.get('src/js/sample.js'), {
    lines: 100,
    branches: 100,
    functions: 100,
  });
});
