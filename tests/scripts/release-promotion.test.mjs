import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

for (const scenario of ['promote', 'empty-unreleased', 'no-changelog']) {
  test(`release promotion: ${scenario}`, (t) => {
    const root = mkdtempSync(join(tmpdir(), 'foe-release-promote-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    for (const dir of ['scripts', 'src/chrome', 'bin', 'build/FoE-Info-Prod'])
      mkdirSync(join(root, dir), { recursive: true });
    copyFileSync(
      new URL('../../scripts/release.mjs', import.meta.url),
      join(root, 'scripts/release.mjs'),
    );
    writeFileSync(join(root, 'package.json'), '{"version":"1.2.3"}');
    writeFileSync(
      join(root, 'src/chrome/manifest.json'),
      '{"version":"1.2.3"}',
    );
    const date = new Date().toISOString().slice(0, 10);
    writeFileSync(
      join(root, 'build', `FoE-Info_WEBSTORE_1.2.3_${date}.zip`),
      'mock archive',
    );
    writeFileSync(
      join(root, 'build/FoE-Info-Prod/PROVENANCE.json'),
      '{"gitSha":"mock-head"}',
    );

    const changelogBefore =
      scenario === 'no-changelog' ? null
      : scenario === 'empty-unreleased' ?
        '# Changelog\n\n## [Unreleased]\n\n## [1.2.2] - 2026-09-01\n\n### Fixed\n\n- earlier fix\n'
      : '# Changelog\n\n## [Unreleased]\n\n### Fixed\n\n- fixed a bug\n\n### Added\n\n- added a thing\n\n## [1.2.2] - 2026-09-01\n\n### Added\n\n- earlier entry\n';

    if (changelogBefore !== null)
      writeFileSync(join(root, 'CHANGELOG.md'), changelogBefore);

    for (const command of ['git', 'npm', 'node', 'gh']) {
      const target = join(root, 'bin', command);
      writeFileSync(
        target,
        `#!${process.execPath}\n` +
          `const fs = require('node:fs');\n` +
          `const args = process.argv.slice(2);\n` +
          `fs.appendFileSync('calls.jsonl', JSON.stringify({command: ${JSON.stringify(command)}, args}) + '\\n');\n` +
          `if (${JSON.stringify(command)} === 'git') { if(args[0] === 'rev-parse') console.log('mock-head'); if(args[0] === 'rev-list') process.exit(1); }\n` +
          `if (${JSON.stringify(command)} === 'gh') {\n` +
          `  const i = args.indexOf('--notes-file');\n` +
          `  if (i !== -1) fs.copyFileSync(args[i + 1], 'captured-notes.md');\n` +
          `  fs.writeFileSync('gh-release-called', '');\n` +
          `}\n`,
      );
      chmodSync(target, 0o755);
    }

    const env = {
      ...process.env,
      PATH: `${join(root, 'bin')}:${process.env.PATH}`,
    };
    const result = spawnSync(process.execPath, ['scripts/release.mjs'], {
      cwd: root,
      env,
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stdout + result.stderr);

    const ghCalled = existsSync(join(root, 'gh-release-called'));
    assert.ok(ghCalled, 'gh release was not invoked');

    if (scenario === 'no-changelog') {
      assert.ok(!existsSync(join(root, 'CHANGELOG.md')));
      return;
    }

    const after = readFileSync(join(root, 'CHANGELOG.md'), 'utf8');
    if (scenario === 'empty-unreleased') {
      assert.match(after, /## \[Unreleased\]\n\n## \[1\.2\.2\]/);
      assert.ok(!after.includes('## [1.2.3]'));
      assert.ok(after.includes('earlier fix'));
    } else {
      assert.ok(after.includes(`## [1.2.3] - ${date}`));
      const addedIdx = after.indexOf('### Added\n\n- added a thing');
      const fixedIdx = after.indexOf('### Fixed\n\n- fixed a bug');
      assert.notEqual(addedIdx, -1);
      assert.notEqual(fixedIdx, -1);
      assert.ok(addedIdx < fixedIdx);
      assert.ok(after.indexOf(`## [1.2.3] - ${date}`) < addedIdx);
      assert.match(after, /## \[Unreleased\]\n\n## \[1\.2\.3\]/);
      const notes = readFileSync(join(root, 'captured-notes.md'), 'utf8');
      assert.ok(notes.includes('added a thing'));
      assert.ok(notes.includes('fixed a bug'));
      assert.ok(!notes.includes('earlier entry'));
    }
  });
}
