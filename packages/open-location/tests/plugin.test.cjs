const { test } = require('node:test');
const assert = require('node:assert/strict');
const plugin = require('../build/plugin/index.js').default;
const withExpoLocation = require('expo-location/app.plugin.js').default;

const fresh = () => ({ name: 'test', slug: 'test' });
// The full set on site/guide/bare-react-native.md. RECEIVE_BOOT_COMPLETED is needed by expo-location's
// LocationUpdatesHandle.start(), which throws without it.
const ANDROID_PERMISSIONS = [
  'android.permission.ACCESS_COARSE_LOCATION', 'android.permission.ACCESS_FINE_LOCATION',
  'android.permission.ACCESS_BACKGROUND_LOCATION', 'android.permission.FOREGROUND_SERVICE',
  'android.permission.FOREGROUND_SERVICE_LOCATION', 'android.permission.POST_NOTIFICATIONS',
  'android.permission.ACTIVITY_RECOGNITION', 'com.google.android.gms.permission.ACTIVITY_RECOGNITION',
  'android.permission.RECEIVE_BOOT_COMPLETED',
];
const MOTION_KEY = 'NSMotionUsageDescription';

async function runIos(config, initial = {}, times = 2) {
  let modResults = initial;
  for (let run = 0; run < times; run++) {
    const result = await config.mods.ios.infoPlist({
      ...config, modResults,
      modRequest: { projectRoot: process.cwd(), platform: 'ios', modName: 'infoPlist' },
    });
    modResults = result.modResults;
  }
  return modResults;
}
async function runManifest(config, initial, times = 2) {
  let modResults = initial ?? { manifest: { $: {}, 'uses-permission': [], application: [{ $: { 'android:name': '.MainApplication' } }] } };
  for (let run = 0; run < times; run++) {
    const result = await config.mods.android.manifest({
      ...config, modResults,
      modRequest: { projectRoot: process.cwd(), platform: 'android', modName: 'manifest' },
    });
    modResults = result.modResults;
  }
  return modResults;
}
const permissionNames = (modResults) => modResults.manifest['uses-permission'].map((p) => p.$['android:name']);

test('works with no options, as shown in the install guide', async () => {
  const plist = await runIos(plugin(fresh()));
  assert.ok(plist.UIBackgroundModes.includes('location'));
  assert.equal(typeof plist.NSLocationWhenInUseUsageDescription, 'string');
  assert.equal(typeof plist.NSLocationAlwaysAndWhenInUseUsageDescription, 'string');
  assert.equal(typeof plist[MOTION_KEY], 'string');
});

test('iOS: background modes for location, task manager (fetch) and background task (processing)', async () => {
  const plist = await runIos(plugin(fresh()));
  assert.deepEqual([...plist.UIBackgroundModes].sort(), ['fetch', 'location', 'processing']);
  assert.deepEqual(plist.BGTaskSchedulerPermittedIdentifiers, ['com.expo.modules.backgroundtask.processing']);
});

test('iOS usage texts are passed through verbatim', async () => {
  const config = plugin(fresh(), {
    locationPermission: 'Yolculuk sırasında konumunuz kullanılır.',
    backgroundLocationPermission: 'Takip arka planda sürer.',
    motionPermission: 'Hareket durumu algılanır.',
  });
  const plist = await runIos(config);
  assert.equal(plist.NSLocationWhenInUseUsageDescription, 'Yolculuk sırasında konumunuz kullanılır.');
  assert.equal(plist.NSLocationAlwaysAndWhenInUseUsageDescription, 'Takip arka planda sürer.');
  assert.equal(plist.NSLocationAlwaysUsageDescription, 'Takip arka planda sürer.');
  assert.equal(plist[MOTION_KEY], 'Hareket durumu algılanır.');
});

test('blank, non-string and unknown options are errors that name the option', () => {
  for (const name of ['locationPermission', 'backgroundLocationPermission', 'motionPermission', 'androidNotificationIcon']) {
    assert.throws(() => plugin(fresh(), { [name]: '   ' }), new RegExp(name));
    assert.throws(() => plugin(fresh(), { [name]: 5 }), new RegExp(name));
  }
  assert.throws(() => plugin(fresh(), { locationPermision: 'typo' }), /locationPermision/);
});

test('iOS mods are idempotent and keep unrelated background modes and keys', async () => {
  const once = await runIos(plugin(fresh()), { UIBackgroundModes: ['audio', 'location'], ExistingSetting: true }, 1);
  const twice = await runIos(plugin(fresh()), { UIBackgroundModes: ['audio', 'location'], ExistingSetting: true }, 2);
  assert.deepEqual(twice, once);
  assert.equal(twice.ExistingSetting, true);
  assert.ok(twice.UIBackgroundModes.includes('audio'));
  assert.equal(twice.UIBackgroundModes.filter((m) => m === 'location').length, 1);
  assert.equal(twice.BGTaskSchedulerPermittedIdentifiers.length, 1);
});

test('Android permissions: location, background, foreground service, notifications, activity recognition', async () => {
  const names = permissionNames(await runManifest(plugin(fresh())));
  for (const expected of [
    'android.permission.ACCESS_COARSE_LOCATION', 'android.permission.ACCESS_FINE_LOCATION',
    'android.permission.ACCESS_BACKGROUND_LOCATION', 'android.permission.FOREGROUND_SERVICE',
    'android.permission.FOREGROUND_SERVICE_LOCATION', 'android.permission.POST_NOTIFICATIONS',
    'android.permission.ACTIVITY_RECOGNITION', 'android.permission.RECEIVE_BOOT_COMPLETED',
  ]) assert.ok(names.includes(expected), `missing ${expected}`);
});

test('Android mods are idempotent and keep unrelated permissions', async () => {
  const initial = { manifest: { $: {}, 'uses-permission': [{ $: { 'android:name': 'android.permission.CAMERA' } }], application: [{ $: { 'android:name': '.MainApplication' } }] } };
  const names = permissionNames(await runManifest(plugin(fresh()), initial));
  assert.ok(names.includes('android.permission.CAMERA'));
  assert.equal(names.length, new Set(names).size);
});

test('androidNotificationIcon becomes the expo-location foreground-service icon meta-data', async () => {
  const modResults = await runManifest(plugin(fresh(), { androidNotificationIcon: './assets/notification.png' }));
  const meta = modResults.manifest.application[0]['meta-data'] ?? [];
  const icon = meta.filter((m) => m.$['android:name'] === 'expo.modules.location.foreground_service_icon');
  assert.equal(icon.length, 1);
  assert.equal(icon[0].$['android:resource'], '@drawable/location_foreground_service_icon');
  const without = await runManifest(plugin(fresh()));
  assert.equal((without.manifest.application[0]['meta-data'] ?? []).length, 0);
});

test('no Gradle minSdk mod: SDK 59 and React Native 0.89 already require 24 or more', () => {
  const config = plugin(fresh());
  assert.equal(config.mods.android.gradleProperties, undefined);
});

test('nothing of expo-notifications is added: only apps that use debug install it', async () => {
  const config = plugin(fresh());
  assert.equal(config.mods.ios.entitlements, undefined, 'no push entitlement');
  assert.equal(config.mods.ios.xcodeproj, undefined);
  assert.equal(config._internal?.pluginHistory?.['expo-notifications'], undefined);
});

test('listed twice in the same app, the mods still run once', async () => {
  const config = plugin(plugin(fresh()));
  const names = permissionNames(await runManifest(config));
  assert.equal(names.length, new Set(names).size);
});

// createRunOncePlugin: the first caller of expo-location wins, a later call is skipped entirely.
test('app lists expo-location before Locoray: the app props win, Locoray still adds what it needs', async () => {
  let config = withExpoLocation(fresh(), { locationWhenInUsePermission: 'From the app' }); // no background flags
  config = plugin(config, { locationPermission: 'From Locoray' });
  const plist = await runIos(config);
  assert.equal(plist.NSLocationWhenInUseUsageDescription, 'From the app');
  assert.ok(plist.UIBackgroundModes.includes('location'));
  const names = permissionNames(await runManifest(config));
  for (const expected of ANDROID_PERMISSIONS) assert.ok(names.includes(expected), `missing ${expected}`);
});

test('app lists expo-location after Locoray: the Locoray props win', async () => {
  let config = plugin(fresh(), { locationPermission: 'From Locoray' });
  config = withExpoLocation(config, { locationWhenInUsePermission: 'From the app' });
  const plist = await runIos(config);
  assert.equal(plist.NSLocationWhenInUseUsageDescription, 'From Locoray');
});
