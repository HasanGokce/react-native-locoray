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

test('Android prebuild meets SDK minimum without downgrading a higher host setting', async () => {
  for (const initial of [undefined, '24', '26', '29']) {
    const config = plugin({ name: 'test', slug: 'test' }, options);
    assert.equal(typeof config.mods.android.gradleProperties, 'function', 'must configure Android minimum SDK for consumers');
    let modResults = [{ type: 'property', key: 'unrelated', value: 'keep' }];
    if (initial) modResults.push({ type: 'property', key: 'android.minSdkVersion', value: initial });
    for (let run = 0; run < 2; run++) {
      const result = await config.mods.android.gradleProperties({
        ...config, modResults,
        modRequest: { projectRoot: process.cwd(), platform: 'android', modName: 'gradleProperties' },
      });
      modResults = result.modResults;
    }
    const minimums = modResults.filter(item => item.key === 'android.minSdkVersion');
    assert.equal(minimums.length, 1);
    assert.equal(minimums[0].value, String(Math.max(26, Number(initial ?? 0))));
    assert.ok(modResults.some(item => item.key === 'unrelated' && item.value === 'keep'));
  }
});
