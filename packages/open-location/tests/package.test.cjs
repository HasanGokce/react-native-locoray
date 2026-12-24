const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
let directory;
let manifest;
let entries;
before(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'locoray-pack-'));
  const filename = execFileSync('bun', ['pm', 'pack', '--ignore-scripts', '--quiet', '--destination', directory], {
    cwd: path.resolve(__dirname, '..'), encoding: 'utf8',
  }).trim();
  const archive = path.resolve(path.resolve(__dirname, '..'), filename);
  // Inspect the real tarball, not the package.json files list.
  const listing = execFileSync('tar', ['-tzf', archive], { encoding: 'utf8' });
  entries = [...new Set(listing.trim().split('\n').map((entry) => entry.replace(/^package\//, '')))];
  manifest = JSON.parse(execFileSync('tar', ['-xOf', archive, 'package/package.json'], { encoding: 'utf8' }));
});
after(() => { if (directory) rmSync(directory, { recursive: true, force: true }); });

test('public identity, version and publish settings', () => {
  assert.equal(manifest.name, '@hasangokce/react-native-locoray');
  assert.equal(manifest.homepage, 'https://hasangokce.github.io/react-native-locoray/');
  assert.equal(manifest.version, '1.0.0-beta.3');
  assert.equal(manifest.license, 'MIT');
  assert.notEqual(manifest.private, true);
  assert.deepEqual(manifest.publishConfig, { access: 'public', tag: 'beta', registry: 'https://registry.npmjs.org/' });
  assert.equal(manifest.repository.url, 'git+https://github.com/HasanGokce/react-native-locoray.git');
  assert.equal(manifest.repository.directory, 'packages/open-location');
});

test('the Expo packages are peers, and the old config-plugins dependency is gone', () => {
  for (const name of ['expo', 'expo-location', 'expo-task-manager', 'expo-background-task', 'expo-sqlite', 'react-native']) {
    assert.ok(manifest.peerDependencies?.[name], `missing peer: ${name}`);
  }
  assert.equal(manifest.dependencies?.['@expo/config-plugins'], undefined);
  assert.deepEqual(Object.keys(manifest.dependencies ?? {}), []);
});

test('expo-notifications is an optional peer, needed only for debug', () => {
  assert.equal(manifest.peerDependencies['expo-notifications'], '>=59');
  assert.deepEqual(manifest.peerDependenciesMeta, { 'expo-notifications': { optional: true } });
});

test('the tarball has the consumer entry points', () => {
  assert.equal(manifest.main, 'build/src/index.js');
  assert.equal(manifest.types, 'build/src/index.d.ts');
  for (const entry of [manifest.main, manifest.types, 'app.plugin.js', 'build/plugin/index.js', 'LICENSE', 'README.md']) {
    assert.ok(entries.includes(entry), `missing consumer file: ${entry}`);
  }
});

test('the tarball has no fake engine, tests, native code or module config', () => {
  assert.ok(!entries.some((entry) => entry.startsWith('build/src/testing')), 'the fake engine must not ship');
  assert.ok(!entries.some((entry) => /^(tests|tests-types|node_modules)\//.test(entry)), 'no tests or node_modules');
  assert.ok(!entries.some((entry) => /^(android|ios)\//.test(entry)), 'no native folders in the TypeScript core');
  assert.ok(!entries.includes('expo-module.config.json'));
});
