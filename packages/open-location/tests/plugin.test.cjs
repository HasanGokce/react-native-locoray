const { test } = require('node:test');
const assert = require('node:assert/strict');
const plugin = require('../build/plugin/index.js').default;
const options = { locationPermission: 'Yolculuk sırasında konumunuz kullanılır.', backgroundLocationPermission: 'Yolculuk takibi arka planda devam eder.' };

test('Expo plugin requires explicit permission explanations', () => {
  assert.throws(() => plugin({ name: 'test', slug: 'test' }, {}), /explanations/);
});
test('repeated Expo iOS mods preserve unrelated background modes without duplicates', async () => {
  const config = plugin({ name: 'test', slug: 'test' }, options);
  let modResults = { UIBackgroundModes: ['audio', 'location'], ExistingSetting: true };
  for (let run = 0; run < 2; run++) {
    const result = await config.mods.ios.infoPlist({
      ...config, modResults,
      modRequest: { projectRoot: process.cwd(), platform: 'ios', modName: 'infoPlist' },
    });
    modResults = result.modResults;
  }
  assert.deepEqual(modResults.UIBackgroundModes, ['audio', 'location']);
  assert.equal(modResults.ExistingSetting, true);
  assert.equal(modResults.NSLocationWhenInUseUsageDescription, options.locationPermission);
});
test('repeated Expo Android mods preserve permissions without duplicates', async () => {
  const config = plugin({ name: 'test', slug: 'test' }, options);
  let modResults = { manifest: { $: {}, 'uses-permission': [{ $: { 'android:name': 'android.permission.CAMERA' } }], application: [] } };
  for (let run = 0; run < 2; run++) {
    const result = await config.mods.android.manifest({
      ...config, modResults,
      modRequest: { projectRoot: process.cwd(), platform: 'android', modName: 'manifest' },
    });
    modResults = result.modResults;
  }
  const names = modResults.manifest['uses-permission'].map(permission => permission.$['android:name']);
  assert.ok(names.includes('android.permission.CAMERA'));
  assert.ok(names.includes('android.permission.FOREGROUND_SERVICE_LOCATION'));
  assert.equal(names.length, new Set(names).size);
});
