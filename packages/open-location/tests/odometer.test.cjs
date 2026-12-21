const { test } = require('node:test');
const assert = require('node:assert/strict');
const { advanceOdometer } = require('../build/src/odometer.js');
const { distanceBetween } = require('../build/src/geo.js');

const a = { latitude: 41, longitude: 29 };
const b = { latitude: 41.001, longitude: 29 };

test('without a previous point the odometer is unchanged', () => {
  assert.equal(advanceOdometer(120, null, a), 120);
});

test('adds the distance between the two points', () => {
  assert.equal(advanceOdometer(100, a, b), 100 + distanceBetween(a, b));
  assert.ok(advanceOdometer(0, a, b) > 100);
});

test('the same point adds nothing', () => {
  assert.equal(advanceOdometer(5, a, a), 5);
});

test('never returns NaN or a smaller number', () => {
  const bad = { latitude: NaN, longitude: 29 };
  assert.equal(advanceOdometer(7, a, bad), 7);
  assert.equal(advanceOdometer(7, bad, a), 7);
  assert.equal(advanceOdometer(7, a, { latitude: Infinity, longitude: 0 }), 7);
  assert.equal(advanceOdometer(NaN, a, b) >= 0, true);
  assert.equal(Number.isNaN(advanceOdometer(NaN, null, a)), false);
});
