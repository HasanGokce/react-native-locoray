const { test } = require('node:test');
const assert = require('node:assert/strict');
const g = require('../build/src/geofences.js');

const fence = (identifier, extra = {}) => ({ identifier, latitude: 41, longitude: 29, radius: 100, ...extra });
const invalid = (fn) => assert.throws(fn, (e) => e.name === 'LocorayError' && e.code === 'invalid-argument');

test('limits leave one region for Locoray', () => {
  assert.equal(g.geofenceLimit('ios'), 19);
  assert.equal(g.geofenceLimit('android'), 99);
});

test('adding fills defaults and lists detached copies', () => {
  const entries = g.addGeofences([], [fence('a'), fence('b', { notifyOnExit: false })], 'ios');
  assert.deepEqual(entries.map((e) => e.inside), [null, null]);
  const list = g.listGeofences(entries);
  assert.deepEqual(list[0], { ...fence('a'), notifyOnEntry: true, notifyOnExit: true });
  assert.equal(list[1].notifyOnExit, false);
  list[0].radius = 5;
  assert.equal(entries[0].geofence.radius, 100);
  assert.deepEqual(g.toRegions(entries)[0], { identifier: 'a', latitude: 41, longitude: 29, radius: 100 });
});

test('invalid input throws and adds nothing', () => {
  const base = [];
  const bad = [
    fence(''), fence(5), fence('x', { latitude: 91 }), fence('x', { longitude: -181 }),
    fence('x', { radius: 0 }), fence('x', { radius: Infinity }), fence('x', { radius: NaN }),
    fence('x', { latitude: NaN }), fence('x', { notifyOnEntry: 'yes' }),
  ];
  for (const b of bad) invalid(() => g.addGeofences(base, [fence('ok'), b], 'ios'));
  invalid(() => g.addGeofences(base, [fence('d'), fence('d')], 'ios'));
});

test('Android allows 89 characters in an identifier, iOS has no such limit', () => {
  assert.equal(g.addGeofences([], [fence('x'.repeat(89))], 'android').length, 1);
  invalid(() => g.addGeofences([], [fence('x'.repeat(90))], 'android'));
  assert.equal(g.addGeofences([], [fence('x'.repeat(90))], 'ios').length, 1);
});

test('the platform limit counts the total after adding', () => {
  const many = (n, p = 'g') => Array.from({ length: n }, (_, i) => fence(`${p}${i}`));
  const full = g.addGeofences([], many(19), 'ios');
  invalid(() => g.addGeofences(full, [fence('extra')], 'ios'));
  // replacing an existing one does not grow the total
  assert.equal(g.addGeofences(full, [fence('g0', { radius: 5 })], 'ios').length, 19);
  assert.equal(g.addGeofences([], many(99), 'android').length, 99);
  invalid(() => g.addGeofences([], many(100), 'android'));
});

test('replacing keeps place, and keeps inside only if the area is unchanged', () => {
  let e = g.addGeofences([], [fence('a'), fence('b')], 'ios');
  e = g.crossGeofence(e, 'a', true).entries;
  const same = g.addGeofences(e, [fence('a', { notifyOnExit: false })], 'ios');
  assert.equal(same[0].inside, true);
  assert.equal(same[0].geofence.notifyOnExit, false);
  const moved = g.addGeofences(e, [fence('a', { radius: 200 })], 'ios');
  assert.equal(moved[0].inside, null);
  assert.deepEqual(moved.map((x) => x.geofence.identifier), ['a', 'b']);
  const centre = g.addGeofences(e, [fence('a', { latitude: 42 })], 'ios');
  assert.equal(centre[0].inside, null);
});

test('remove', () => {
  const e = g.addGeofences([], [fence('a'), fence('b')], 'ios');
  assert.deepEqual(g.removeGeofence(e, 'a').map((x) => x.geofence.identifier), ['b']);
  assert.equal(g.removeGeofence(e, 'zzz'), e);
  assert.equal(e.length, 2);
});

test('crossing reports only real changes', () => {
  const e0 = g.addGeofences([], [fence('a')], 'ios');
  const outFirst = g.crossGeofence(e0, 'a', false);
  assert.equal(outFirst.action, null);
  assert.equal(outFirst.entries[0].inside, false);
  const inFirst = g.crossGeofence(e0, 'a', true);
  assert.equal(inFirst.action, 'ENTER');
  assert.equal(inFirst.entries[0].inside, true);
  assert.equal(e0[0].inside, null);
  const again = g.crossGeofence(inFirst.entries, 'a', true);
  assert.equal(again.action, null);
  assert.equal(again.entries, inFirst.entries);
  const out = g.crossGeofence(inFirst.entries, 'a', false);
  assert.equal(out.action, 'EXIT');
  assert.equal(g.crossGeofence(out.entries, 'a', true).action, 'ENTER');
});

test('disabled notifications update the state silently', () => {
  const e0 = g.addGeofences([], [fence('a', { notifyOnEntry: false, notifyOnExit: false })], 'ios');
  const r1 = g.crossGeofence(e0, 'a', true);
  assert.equal(r1.action, null);
  assert.equal(r1.entries[0].inside, true);
  assert.equal(g.crossGeofence(r1.entries, 'a', false).action, null);
});

test('unknown identifier changes nothing', () => {
  const e = g.addGeofences([], [fence('a')], 'ios');
  const r = g.crossGeofence(e, 'nope', true);
  assert.equal(r.action, null);
  assert.equal(r.entries, e);
});

test('non-object input from JavaScript callers throws invalid-argument', () => {
  for (const bad of [null, {}, 'x', 5, undefined]) invalid(() => g.addGeofences([], bad, 'ios'));
  for (const item of [null, 5, [], 'x', undefined]) invalid(() => g.addGeofences([], [fence('ok'), item], 'ios'));
  for (const id of [5, '', null, undefined]) invalid(() => g.removeGeofence([], id));
});
