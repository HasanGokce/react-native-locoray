const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  scheduleHeartbeat, isHeartbeatDue, rescheduleHeartbeat, nextWake,
} = require('../build/src/heartbeat.js');

const NOW = 1_797_868_800_000;
const HOUR = 3_600_000;

test('a heartbeat is due one interval after it was scheduled, not before', () => {
  const state = scheduleHeartbeat(NOW, 60);
  assert.deepEqual(state, { dueAt: NOW + 60_000 });
  assert.equal(isHeartbeatDue(state, NOW, 60), false);
  assert.equal(isHeartbeatDue(state, NOW + 59_999, 60), false);
  assert.equal(isHeartbeatDue(state, NOW + 60_000, 60), true);
});

test('without a schedule nothing is due', () => {
  assert.equal(isHeartbeatDue(null, NOW, 60), false);
  assert.equal(rescheduleHeartbeat(null, NOW, 60, 30), null);
});

test('a wake hours late gives one heartbeat, then a full interval of silence', () => {
  const late = NOW + 5 * HOUR;
  assert.equal(isHeartbeatDue(scheduleHeartbeat(NOW, 60), late, 60), true);
  const next = scheduleHeartbeat(late, 60);
  assert.equal(isHeartbeatDue(next, late, 60), false);
  assert.equal(isHeartbeatDue(next, late + 59_999, 60), false);
  assert.equal(isHeartbeatDue(next, late + 60_000, 60), true);
});

test('a clock that moved backwards makes the heartbeat due', () => {
  const state = scheduleHeartbeat(NOW, 60);
  assert.equal(isHeartbeatDue(state, NOW - 1, 60), true);
  assert.equal(isHeartbeatDue(state, NOW - 5 * HOUR, 60), true);
});

test('an interval that is not a whole number of milliseconds is not due at once', () => {
  for (let i = 0; i < 1000; i += 1) {
    const interval = 60 + i / 7919;
    assert.equal(isHeartbeatDue(scheduleHeartbeat(NOW + i, interval), NOW + i, interval), false);
  }
});

test('a new interval counts from the last heartbeat', () => {
  const state = scheduleHeartbeat(NOW, 60);
  const now = NOW + 40_000;
  const longer = rescheduleHeartbeat(state, now, 60, 100);
  assert.deepEqual(longer, { dueAt: NOW + 100_000 });
  assert.equal(isHeartbeatDue(longer, now, 100), false);
  const shorter = rescheduleHeartbeat(state, now, 60, 30);
  assert.equal(isHeartbeatDue(shorter, now, 30), true);
  assert.deepEqual(rescheduleHeartbeat(state, now, 60, 60), state);
  assert.deepEqual(state, { dueAt: NOW + 60_000 });
});

test('a new interval keeps a heartbeat due after the clock moved backwards', () => {
  const now = NOW - 5 * HOUR;
  const state = rescheduleHeartbeat(scheduleHeartbeat(NOW, 60), now, 60, 24 * 3600);
  assert.equal(isHeartbeatDue(state, now, 24 * 3600), true);
});

test('nextWake is the earliest deadline', () => {
  assert.equal(nextWake(30, null, 10, 20), 10);
  assert.equal(nextWake(0, 5), 0);
  assert.equal(nextWake(null, null), null);
  assert.equal(nextWake(), null);
});
