const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');

// The enum files are the only parts of expo-location that load without a native runtime.
const build = path.dirname(require.resolve('expo-location'));
const next = {
  ...require(path.join(build, 'next/types/Position.types.js')),
  ...require(path.join(build, 'next/types/Permissions.types.js')),
  ...require(path.join(build, 'next/types/Geofencing.types.js')),
};
const legacy = require(path.join(build, 'Location.types.js'));
const load = Module._load;
Module._load = function (name, ...rest) {
  if (name === 'expo-location/next') return next;
  if (name === 'expo-location') return legacy;
  return load.call(this, name, ...rest);
};
const mapping = require('../build/src/expo/mapping.js');
Module._load = load;

test('requests map to the profile with the closest delivery rate', () => {
  const profile = (platform, pace, accuracy, keepAwake = false) =>
    mapping.profileFor(platform, { pace, accuracy, keepAwake });
  assert.equal(profile('android', 'moving', 'high'), 'otherNavigation');
  assert.equal(profile('android', 'moving', 'balanced'), 'default');
  assert.equal(profile('ios', 'moving', 'high'), 'default');
  assert.equal(profile('ios', 'moving', 'balanced'), 'default');
  assert.equal(profile('android', 'stationary', 'high'), 'lowPower');
  // LOW_POWER waits for 3000 m on iOS, so a walk would go unseen.
  assert.equal(profile('ios', 'stationary', 'high'), 'default');
  assert.equal(profile('ios', 'stationary', 'high', true), 'default');
  assert.equal(profile('android', 'stationary', 'high', true), 'lowPower');
});

test('a position keeps documented fields, rounds the time and turns absent values into null', () => {
  assert.deepEqual(mapping.toPosition({
    coordinates: { latitude: 41, longitude: 29 }, horizontalAccuracy: 12.5, timestamp: 1791277756380.6,
    altitude: 40, mslAltitude: 3, verticalAccuracy: 2, mocked: false, heading: null, speed: 0,
  }), {
    timestamp: 1791277756381,
    coords: { latitude: 41, longitude: 29, accuracy: 12.5, altitude: 40, speed: 0, heading: null },
  });
  assert.deepEqual(mapping.toPosition({ coordinates: { latitude: 0, longitude: 0 }, timestamp: 1 }).coords,
    { latitude: 0, longitude: 0, accuracy: null, altitude: null, speed: null, heading: null });
});

test('malformed platform data is refused', () => {
  for (const data of [null, undefined, 'x', {}, { timestamp: 1 }, { coordinates: { latitude: '1', longitude: 2 }, timestamp: 1 },
    { coordinates: { latitude: NaN, longitude: 2 }, timestamp: 1 }, { coordinates: { latitude: 1, longitude: 2 } }]) {
    assert.equal(mapping.toPosition(data), null);
  }
  for (const data of [null, {}, { identifier: 'a', state: 'unknown', timestamp: 1 }, { identifier: 1, state: 'inside', timestamp: 1 },
    { identifier: 'a', state: 'inside' }]) {
    assert.equal(mapping.toGeofence(data), null);
  }
  for (const data of [null, {}, { activity: {} }, { activity: { activities: {} } }]) {
    assert.equal(mapping.toActivity(data), null);
  }
});

test('geofence states become inside or outside', () => {
  assert.deepEqual(mapping.toGeofence({ identifier: 'a', state: next.GeofencingEventState.Inside, timestamp: 5.4 }),
    { identifier: 'a', inside: true, timestamp: 5 });
  assert.equal(mapping.toGeofence({ identifier: 'a', state: next.GeofencingEventState.Outside, timestamp: 5 }).inside, false);
});

const { Low, Medium, High } = legacy.MotionActivityConfidence;
const activity = (detected) => {
  const activities = {};
  for (const type of Object.values(legacy.MotionActivityType)) {
    activities[type] = { detected: type in detected, confidence: detected[type] ?? Low };
  }
  return mapping.toActivity({ activity: { activities, timestamp: 7.6 } });
};

test('every Expo activity type and confidence has a public name', () => {
  const names = { automotive: 'in_vehicle', cycling: 'on_bicycle', running: 'running', walking: 'walking', stationary: 'still', unknown: 'unknown' };
  assert.deepEqual(Object.keys(names).sort(), Object.values(legacy.MotionActivityType).sort());
  for (const [type, name] of Object.entries(names)) {
    assert.deepEqual(activity({ [type]: High }), { activity: { type: name, confidence: 100 }, timestamp: 8 });
  }
  assert.equal(activity({ walking: Medium }).activity.confidence, 66);
  assert.equal(activity({ walking: Low }).activity.confidence, 33);
});

test('the most confident activity wins and a tie goes to movement', () => {
  assert.equal(activity({ walking: Medium, stationary: High }).activity.type, 'still');
  assert.equal(activity({ stationary: High, automotive: High }).activity.type, 'in_vehicle');
  assert.equal(activity({ unknown: High, walking: High }).activity.type, 'walking');
  assert.deepEqual(activity({}).activity, { type: 'unknown', confidence: 0 });
});

test('permissions map to one authorization', () => {
  const state = (scope, status, accuracy = 'full') => mapping.toProviderState(true,
    { granted: status === 'granted', status, accuracy }, { scope });
  assert.deepEqual(state('always', 'granted'), { enabled: true, authorization: 'always', precise: true });
  assert.deepEqual(state('whenInUse', 'granted', 'reduced'), { enabled: true, authorization: 'whenInUse', precise: false });
  assert.deepEqual(state('notGranted', 'undetermined', 'notGranted'), { enabled: true, authorization: 'notDetermined', precise: false });
  assert.equal(state('notGranted', 'denied', 'notGranted').authorization, 'denied');
});
