#!/usr/bin/env node
/** Run the extension checks in order and preserve any failing exit status. */
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const root = fileURLToPath(new URL('..', import.meta.url));
export const stages = [
  'version:check',
  'audit:refs:published',
  'check:docs',
  'check',
  'lint',
  'typecheck',
  'contracts:audit',
  'rpc:contract:check',
  'i18n:check',
  'test',
  'test:coverage',
  'build:dev',
  'check:bundle-budget',
];
export function runGate(run = spawnSync) {
  const results = [];
  for (const stage of stages) {
    console.log(`\nVerify: ${stage}`);
    const start = performance.now();
    const result = run(
      process.platform === 'win32' ? 'npm.cmd' : 'npm',
      ['run', stage],
      { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' },
    );
    if (result.error) console.error(result.error.message);
    const exitCode = result.status ?? 1;
    results.push({
      stage,
      durationMs: Math.round(performance.now() - start),
      exitCode,
    });
    if (exitCode !== 0)
      return { stages: results, failedStage: stage, exitCode };
  }
  return { stages: results, failedStage: null, exitCode: 0 };
}

export function readProvenance(cwd, env = process.env) {
  const git = (...args) =>
    spawnSync('git', args, { cwd, env, encoding: 'utf8' });
  const head = git('rev-parse', '--verify', 'HEAD');
  const status = git('status', '--porcelain=v1', '--untracked-files=normal');
  return {
    revision: head.status === 0 ? head.stdout.trim() : null,
    dirty: status.status === 0 ? status.stdout.length > 0 : null,
  };
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const {
    values: { summary },
  } = parseArgs({ options: { summary: { type: 'string' } } });
  const provenance = summary ? readProvenance(root) : null;
  const result = runGate();
  process.exitCode = result.exitCode;
  if (summary) {
    try {
      writeFileSync(
        summary,
        JSON.stringify({ ...provenance, ...result }, null, 2) + '\n',
        { flag: 'wx' },
      );
    } catch (error) {
      console.error('Cannot write verification summary:', error.message);
      process.exitCode = result.exitCode || 1;
    }
  }
}
