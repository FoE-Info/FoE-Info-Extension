import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parse } from 'yaml';

const job = parse(
  readFileSync(
    new URL('../../.github/workflows/ci.yml', import.meta.url),
    'utf8',
  ),
).jobs.verify;
test('CI installs dependencies and font tools before the required extension gate', () => {
  const install = job.steps.findIndex((step) => step.run === 'npm ci');
  const fonts = job.steps.findIndex((step) =>
    step.uses?.startsWith('astral-sh/setup-uv@'),
  );
  const verify = job.steps.findIndex((step) => step.id === 'verify');
  assert.ok(install >= 0 && fonts >= 0 && verify > install && verify > fonts);
  assert.equal(job.env.HUSKY, '0');
  for (const step of [
    job.steps[install],
    job.steps[fonts],
    job.steps[verify],
  ]) {
    assert.ok(!step.if);
    assert.ok(!step['continue-on-error']);
  }
});

test('CI uploads only the summary after a successful or failed gate', () => {
  const gate = job.steps.find((step) => step.id === 'verify');
  assert.equal(
    gate?.run,
    'npm run verify -- --summary "$RUNNER_TEMP/verify.json"',
  );
  assert.ok(!job['continue-on-error']);
  const upload = job.steps.find((step) =>
    step.uses?.startsWith('actions/upload-artifact@'),
  );
  assert.ok(job.steps.indexOf(upload) > job.steps.indexOf(gate));
  assert.equal(
    upload.if,
    "!cancelled() && (steps.verify.outcome == 'success' || steps.verify.outcome == 'failure')",
  );
  assert.equal(upload.with.path, '${{ runner.temp }}/verify.json');
  assert.equal(upload.with.name, 'verification-${{ github.run_attempt }}');
  assert.equal(upload.with['if-no-files-found'], 'error');
});
