import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const repoRoot = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const projectPath = 'ios/Zingo.xcodeproj/project.pbxproj';

function appVersions(project, configuration) {
  const block = [...project.matchAll(/\t\t[0-9A-F]{24} \/\* (Debug|Release)(-Beta)? \*\/ = \{[\s\S]*?\n\t\t\};/g)]
    .find(match => `${match[1]}${match[2] || ''}` === configuration &&
      match[0].includes('ASSETCATALOG_COMPILER_APPICON_NAME = "AppIcon-Catecash";'))?.[0];
  assert.ok(block, `missing ${configuration} app configuration`);
  return {
    version: block.match(/MARKETING_VERSION = ([^;]+);/)?.[1],
    build: block.match(/CURRENT_PROJECT_VERSION = (\d+);/)?.[1],
  };
}

test('release prep updates only the selected iOS app channel', () => {
  const fixture = mkdtempSync(join(tmpdir(), 'catecash-release-prep-'));
  try {
    for (const path of ['scripts/release/release-prep.mjs', projectPath,
      'package.json', 'android/app/build.gradle.kts']) {
      mkdirSync(dirname(join(fixture, path)), { recursive: true });
      copyFileSync(join(repoRoot, path), join(fixture, path));
    }
    const before = readFileSync(join(fixture, projectPath), 'utf8');
    const run = (channel, version, build) => {
      const result = spawnSync(process.execPath,
        [join(fixture, 'scripts/release/release-prep.mjs'), channel, version, build],
        { encoding: 'utf8' });
      assert.equal(result.status, 0, result.stderr);
      return readFileSync(join(fixture, projectPath), 'utf8');
    };

    const prod = run('prod', '1.2.3', '400');
    for (const name of ['Debug', 'Release']) {
      assert.deepEqual(appVersions(prod, name), { version: '1.2.3', build: '400' });
    }
    for (const name of ['Debug-Beta', 'Release-Beta']) {
      assert.deepEqual(appVersions(prod, name), appVersions(before, name));
    }

    const beta = run('beta', '3.1.0', '401');
    for (const name of ['Debug-Beta', 'Release-Beta']) {
      assert.deepEqual(appVersions(beta, name), { version: '3.1.0', build: '401' });
    }
    for (const name of ['Debug', 'Release']) {
      assert.deepEqual(appVersions(beta, name), appVersions(prod, name));
    }
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
});
