const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
let directory;
let archive;
let manifest;
let entries;
before(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'locoray-pack-'));
  // A parent `npm publish --dry-run` exports npm_config_dry_run=true. Tests still
  // need a real local archive to verify the artifact (without publishing it).
  const args = ['pack', '--dry-run=false', '--ignore-scripts', '--json', '--pack-destination', directory, '--cache', path.join(directory, 'cache')];
  const output = process.env.npm_execpath
    ? execFileSync(process.execPath, [process.env.npm_execpath, ...args], { cwd: path.resolve(__dirname, '..'), encoding: 'utf8' })
    : execFileSync('npm', args, { cwd: path.resolve(__dirname, '..'), encoding: 'utf8' });
  const result = JSON.parse(output)[0];
  archive = path.join(directory, result.filename);
  manifest = JSON.parse(execFileSync('tar', ['-xOf', archive, 'package/package.json'], { encoding: 'utf8' }));
  entries = new Set(result.files.map(item => item.path));
});
after(() => { if (directory) rmSync(directory, { recursive: true, force: true }); });
test('packed release uses the public Locoray identity and an explicit alpha tag', () => {
  assert.equal(manifest.name, '@hasangokce/react-native-locoray');
  assert.notEqual(manifest.private, true);
  assert.equal(manifest.publishConfig.access, 'public');
  assert.equal(manifest.publishConfig.tag, 'alpha');
  assert.equal(manifest.publishConfig.registry, 'https://registry.npmjs.org/');
  assert.equal(manifest.repository.url, 'git+https://github.com/HasanGokce/react-native-locoray.git');
  assert.equal(manifest.repository.directory, 'packages/open-location');
});
test('packed config plugin declares its runtime dependency for consumer installs', () => {
  assert.ok(manifest.dependencies?.['@expo/config-plugins']);
});
test('packed SDK includes consumer entry points and native engines, excluding development material', () => {
  for (const entry of [manifest.main, manifest.types, 'app.plugin.js', 'build/plugin/index.js', 'expo-module.config.json',
    'ios/OpenLocation.podspec', 'ios/TrackerEngine.swift', 'android/src/main/AndroidManifest.xml',
    'android/src/main/java/dev/openlocation/OpenLocationModule.kt', 'LICENSE', 'README.md']) {
    assert.ok(entries.has(entry), `missing consumer file: ${entry}`);
  }
  assert.ok(![...entries].some(entry => /^(tests|tests-types|node_modules|react-native-background-geolocation)\//.test(entry)));
  assert.ok(![...entries].some(entry => /^(android|ios)\/(build|\.gradle|\.cxx)\//.test(entry)), 'native build intermediates must never ship');
});
