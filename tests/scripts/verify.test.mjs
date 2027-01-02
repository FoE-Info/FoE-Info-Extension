import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { readProvenance, runGate, stages } from '../../scripts/verify.mjs';

const fixtureEnv = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')),
);

test('verification records each successful stage in order', () => {
  const report = runGate(() => ({ status: 0 }));
  assert.equal(report.exitCode, 0);
  assert.equal(report.failedStage, null);
  assert.deepEqual(
    report.stages.map((item) => item.stage),
    stages,
  );
  assert.ok(
    report.stages.every((item) => item.durationMs >= 0 && item.exitCode === 0),
  );
});

test('verification stops and preserves the first failure or interrupted process', () => {
  for (const status of [7, null]) {
    let calls = 0;
    const report = runGate(() => ({ status: ++calls === 1 ? 0 : status }));
    assert.equal(calls, 2);
    assert.equal(report.failedStage, stages[1]);
    assert.equal(report.exitCode, status ?? 1);
    assert.equal(report.stages[1].exitCode, report.exitCode);
  }
});

test('CLI writes a JSON summary after a failing npm stage', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'foe-verify.'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'scripts'));
  const runner = join(root, 'scripts', 'verify.mjs');
  copyFileSync(new URL('../../scripts/verify.mjs', import.meta.url), runner);
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({ scripts: { [stages[0]]: 'node -e "process.exit(7)"' } }),
  );
  const file = join(root, 'gate summary.json');
  const result = spawnSync(process.execPath, [runner, '--summary', file], {
    cwd: root,
    env: fixtureEnv,
    encoding: 'utf8',
  });
  assert.equal(result.status, 7, result.stderr);
  const report = JSON.parse(readFileSync(file, 'utf8'));
  assert.equal(report.revision, null);
  assert.equal(report.dirty, null);
  assert.equal(report.failedStage, stages[0]);
  assert.equal(report.exitCode, 7);
  assert.equal(report.stages.length, 1);
  assert.equal(report.stages[0].exitCode, 7);
});

test('provenance distinguishes clean, untracked, staged and unstaged changes', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'foe-verify.'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync('git', args, {
      cwd: root,
      env: fixtureEnv,
      encoding: 'utf8',
    }).trim();
  git('init', '-q');
  writeFileSync(join(root, '.gitignore'), 'ignored.txt\n');
  git('add', '.gitignore');
  git(
    '-c',
    'user.name=Fixture',
    '-c',
    'user.email=test@example.invalid',
    'commit',
    '--no-gpg-sign',
    '-qm',
    'fixture',
  );
  const revision = git('rev-parse', 'HEAD');
  writeFileSync(join(root, 'ignored.txt'), 'ignored');
  assert.deepEqual(readProvenance(root, fixtureEnv), {
    revision,
    dirty: false,
  });
  writeFileSync(join(root, '.gitignore'), 'changed\nignored.txt\n');
  assert.deepEqual(readProvenance(root, fixtureEnv), { revision, dirty: true });
  writeFileSync(join(root, '.gitignore'), 'ignored.txt\n');
  writeFileSync(join(root, 'new.txt'), 'new');
  assert.deepEqual(readProvenance(root, fixtureEnv), { revision, dirty: true });
  git('add', 'new.txt');
  assert.deepEqual(readProvenance(root, fixtureEnv), { revision, dirty: true });
});
