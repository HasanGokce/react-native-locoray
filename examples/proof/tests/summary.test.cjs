const test = require('node:test');
const assert = require('node:assert/strict');
const { summarize, capRows } = require('../src/summary.cjs');
const row = (ts, source = 'position', appState = 'background') => ({ ts, source, appState, detail: '' });

test('empty log', () => {
  assert.deepEqual(summarize([], 1000), { total: 0, bySource: {}, headless: 0, longestPositionGapMs: 0, lastPositionAgoMs: null });
});
test('counts by source and headless wakes', () => {
  const s = summarize([row(0), row(10, 'geofence', 'headless'), row(20, 'position', 'headless')], 100);
  assert.equal(s.total, 3);
  assert.deepEqual(s.bySource, { position: 2, geofence: 1 });
  assert.equal(s.headless, 2);
});
test('longest gap uses position rows only and any input order', () => {
  const s = summarize([row(900_000), row(0), row(5, 'activity'), row(60_000)], 1_000_000);
  assert.equal(s.longestPositionGapMs, 840_000);
  assert.equal(s.lastPositionAgoMs, 100_000);
});
test('cap drops only the overflow', () => {
  assert.equal(capRows(5000, 5000), 0);
  assert.equal(capRows(5003, 5000), 3);
});
