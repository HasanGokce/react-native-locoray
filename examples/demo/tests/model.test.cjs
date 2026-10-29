const { test } = require('node:test');
const assert = require('node:assert/strict');
const { controls } = require('../model.cjs');
const snapshot = (status, location = 'granted', notifications = 'granted') => ({ status, permissions: { location, notifications } });
test('start becomes available only after setup and location grant', () => {
  assert.equal(controls(snapshot('unconfigured'), false).start, false);
  assert.equal(controls(snapshot('stopped', 'denied'), false).start, false);
  assert.equal(controls(snapshot('stopped'), false).start, true);
  assert.equal(controls(snapshot('blocked'), false).start, true);
});
test('notification denial never blocks a permissioned location start', () => {
  assert.equal(controls(snapshot('stopped', 'granted', 'denied'), false).start, true);
});
test('stop is available during service startup and active tracking', () => {
  assert.equal(controls(snapshot('starting'), false).stop, true);
  assert.equal(controls(snapshot('tracking'), false).stop, true);
  assert.equal(controls(snapshot('stopped'), false).stop, false);
});
test('pending commands disable both actions to avoid repeated taps', () => {
  assert.deepEqual(controls(snapshot('stopped'), true), { start: false, stop: false });
  assert.deepEqual(controls(snapshot('tracking'), true), { start: false, stop: false });
});
