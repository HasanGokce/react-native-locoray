const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  startMotion, onPosition, onActivity, onRegionExit, onTick, setPace, markRecorded, lastRecorded, stopDeadline,
} = require('../build/src/motion.js');

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const T0 = 1_800_000_000_000;
const android = { platform: 'android', distanceFilter: 50, stopTimeout: 5, stationaryRadius: 150 };
const ios = { ...android, platform: 'ios' };

const METRES_PER_DEGREE = (6_371_008.8 * Math.PI) / 180;
/** A fix `east`/`north` metres from the origin, `ms` after T0. */
const fix = (ms, east, { accuracy = 5, north = 0 } = {}) => ({
  timestamp: T0 + ms,
  coords: {
    latitude: north / METRES_PER_DEGREE, longitude: east / METRES_PER_DEGREE,
    accuracy, altitude: null, speed: null, heading: null,
  },
});

/** States are frozen, so a function that changes its input throws. */
const freeze = (value) => {
  if (value && typeof value === 'object') Object.values(Object.freeze(value)).forEach(freeze);
  return value;
};
const feed = (state, positions, settings = android) => {
  const steps = [];
  for (const position of positions) {
    const step = onPosition(freeze(state), freeze(position), settings);
    steps.push(step);
    state = step.state;
  }
  return { state, steps, last: steps.at(-1) };
};
const moving = (...positions) => feed(startMotion(T0), positions).state;
const stationaryAt = (east, ms = 0) => setPace(startMotion(T0), false, T0 + ms, fix(ms, east)).state;
const outcome = ({ record, change }) => ({ record, change });
const nothing = { record: false, change: null };
const leaves = { record: true, change: true };

test('starts moving with nothing recorded', () => {
  const state = startMotion(T0);
  assert.equal(state.isMoving, true);
  assert.equal(lastRecorded(state), null);
  assert.equal(stopDeadline(state, android), T0 + 5 * MINUTE);
});

test('records the first position, whatever its accuracy, and then one per distanceFilter', () => {
  const { steps, state } = feed(startMotion(T0), [
    fix(1000, 0, { accuracy: 900 }), fix(2000, 49), fix(3000, 50.01), fix(4000, 99), fix(5000, 100.1),
  ]);
  assert.deepEqual(steps.map((s) => s.record), [true, false, true, false, true]);
  assert.ok(steps.every((s) => s.change === null));
  const last = lastRecorded(state);
  assert.deepEqual(last, {
    latitude: 0, longitude: fix(0, 100.1).coords.longitude, timestamp: T0 + 5000,
  });
});

test('a fix less precise than its distance is not recorded; unknown accuracy counts as exact', () => {
  const state = moving(fix(1000, 0));
  assert.equal(onPosition(state, fix(2000, 60, { accuracy: 61 }), android).record, false);
  assert.equal(onPosition(state, fix(2000, 60, { accuracy: 59 }), android).record, true);
  assert.equal(onPosition(state, fix(2000, 60, { accuracy: null }), android).record, true);
});

test('distanceFilter 0 records every fix', () => {
  const { steps } = feed(startMotion(T0), [fix(1000, 0), fix(2000, 0), fix(3000, 1, { accuracy: 80 })],
    { ...android, distanceFilter: 0 });
  assert.deepEqual(steps.map((s) => s.record), [true, true, true]);
});

test('markRecorded moves the baseline of thinning and odometer', () => {
  const state = markRecorded(freeze(moving(fix(1000, 0))), fix(2000, 40));
  assert.equal(lastRecorded(state).timestamp, T0 + 2000);
  assert.equal(onPosition(state, fix(3000, 60), android).record, false);
  assert.equal(onPosition(state, fix(3000, 90.1), android).record, true);
});

test('movement restarts the stop timer from the time of the fix', () => {
  const base = moving(fix(1000, 0));
  const deadline = (position) => stopDeadline(onPosition(base, position, android).state, android);
  assert.equal(deadline(fix(MINUTE, 24)), T0 + 5 * MINUTE);
  assert.equal(deadline(fix(MINUTE, 25.01)), T0 + 6 * MINUTE);
  assert.equal(deadline(fix(MINUTE, 40, { accuracy: 41 })), T0 + 5 * MINUTE);
});

test('slow movement adds up, because it is measured from where movement was last seen', () => {
  const { steps } = feed(startMotion(T0), Array.from({ length: 21 }, (_, i) => fix(i * MINUTE, i * 10)));
  assert.ok(steps.every((s) => s.change === null));
});

test('a still fix at the deadline makes it stationary and is not recorded by thinning', () => {
  const base = moving(fix(1000, 0));
  assert.deepEqual(outcome(onPosition(base, fix(5 * MINUTE - 1, 3), android)), nothing);
  const step = onPosition(base, fix(5 * MINUTE, 3), { ...android, distanceFilter: 0 });
  assert.deepEqual(outcome(step), { record: false, change: false });
  assert.equal(step.state.isMoving, false);
  assert.equal(stopDeadline(step.state, android), null);
});

test('a late position far away keeps it moving', () => {
  const step = onPosition(moving(fix(1000, 0)), fix(20 * MINUTE, 500), android);
  assert.deepEqual(outcome(step), { record: true, change: null });
  assert.equal(stopDeadline(step.state, android), T0 + 25 * MINUTE);
});

test('onTick switches at the deadline and not before', () => {
  const base = freeze(moving(fix(1000, 0)));
  const early = onTick(base, T0 + 5 * MINUTE - 1, android);
  assert.deepEqual(outcome(early), nothing);
  assert.equal(early.state, base);
  const step = onTick(base, T0 + 5 * MINUTE, android);
  assert.deepEqual(outcome(step), { record: false, change: false });
  assert.equal(onTick(step.state, T0 + HOUR, android).state, step.state);
});

test('a moving activity of confidence 60 restarts the stop timer from its own time', () => {
  const base = freeze(moving(fix(1000, 0)));
  for (const type of ['walking', 'on_foot', 'running', 'on_bicycle', 'in_vehicle']) {
    const step = onActivity(base, { type, confidence: 60 }, T0 + 4 * MINUTE, ios);
    assert.deepEqual(outcome(step), nothing);
    assert.equal(stopDeadline(step.state, ios), T0 + 9 * MINUTE, type);
  }
  for (const activity of [
    { type: 'walking', confidence: 59 }, { type: 'still', confidence: 100 }, { type: 'unknown', confidence: 100 },
  ]) assert.equal(onActivity(base, activity, T0 + 4 * MINUTE, ios).state, base);
});

test('a still activity after the deadline makes it stationary; a late movement does not move the timer back', () => {
  const base = moving(fix(1000, 0));
  assert.equal(onActivity(base, { type: 'still', confidence: 90 }, T0 + 5 * MINUTE, ios).change, false);
  const walking = { type: 'walking', confidence: 90 };
  const later = onActivity(base, walking, T0 + 4 * MINUTE, ios).state;
  assert.equal(stopDeadline(onActivity(later, walking, T0 + 2 * MINUTE, ios).state, ios), T0 + 9 * MINUTE);
  assert.equal(stopDeadline(onPosition(later, fix(3 * MINUTE, 80), ios).state, ios), T0 + 9 * MINUTE);
  assert.equal(stopDeadline(onRegionExit(later, T0 + 3 * MINUTE).state, ios), T0 + 9 * MINUTE);
});

test('while stationary only a fix clearly outside the circle counts', () => {
  const base = freeze(stationaryAt(0));
  for (const position of [fix(MINUTE, 149), fix(MINUTE, 160, { accuracy: 11 }), fix(MINUTE, 900, { accuracy: 800 })]) {
    const step = onPosition(base, position, { ...android, distanceFilter: 0 });
    assert.deepEqual(outcome(step), nothing);
    assert.equal(step.state, base);
  }
  assert.deepEqual(outcome(onPosition(base, fix(MINUTE, 151, { accuracy: null }), android)), leaves);
  const step = onPosition(base, fix(2 * MINUTE, 160, { accuracy: 9 }), android);
  assert.deepEqual(outcome(step), leaves);
  assert.equal(lastRecorded(step.state).timestamp, T0 + 2 * MINUTE);
  assert.equal(stopDeadline(step.state, android), T0 + 7 * MINUTE);
});

test('the centre is the last position seen, not the last recorded one', () => {
  const base = moving(fix(1000, 0), fix(2000, 45));
  assert.equal(lastRecorded(base).timestamp, T0 + 1000);
  const byTick = onTick(base, T0 + 10 * MINUTE, android).state;
  const byPosition = onPosition(base, fix(10 * MINUTE, 45), android).state;
  for (const state of [byTick, byPosition]) {
    assert.deepEqual(outcome(onPosition(state, fix(11 * MINUTE, 190), android)), nothing);
    assert.deepEqual(outcome(onPosition(state, fix(11 * MINUTE, -112), android)), leaves);
  }
});

test('an imprecise last position is still the centre', () => {
  const state = onTick(moving(fix(1000, 0), fix(2000, 40, { accuracy: 45 })), T0 + 10 * MINUTE, android).state;
  assert.deepEqual(outcome(onPosition(state, fix(11 * MINUTE, 180), android)), nothing);
});

test('with no position ever seen, the first later fix becomes the centre', () => {
  const still = onTick(startMotion(T0), T0 + 5 * MINUTE, android);
  assert.equal(still.change, false);
  const first = onPosition(still.state, fix(6 * MINUTE, 1000), android);
  assert.deepEqual(outcome(first), nothing);
  assert.deepEqual(outcome(onPosition(first.state, fix(7 * MINUTE, 1140), android)), nothing);
  assert.deepEqual(outcome(onPosition(first.state, fix(7 * MINUTE, 1160), android)), leaves);
});

test('a moving activity ends stationary on Android only', () => {
  const base = freeze(stationaryAt(0));
  const walking = { type: 'walking', confidence: 60 };
  const step = onActivity(base, walking, T0 + HOUR, android);
  assert.deepEqual(outcome(step), { record: false, change: true });
  assert.equal(stopDeadline(step.state, android), T0 + HOUR + 5 * MINUTE);
  assert.equal(onActivity(base, walking, T0 + HOUR, ios).state, base);
  for (const activity of [
    { type: 'walking', confidence: 59 }, { type: 'still', confidence: 100 }, { type: 'unknown', confidence: 100 },
  ]) assert.equal(onActivity(base, activity, T0 + HOUR, android).state, base);
});

test('an activity from before a forced stop does not undo it', () => {
  const base = stationaryAt(0, 10 * MINUTE);
  assert.equal(onActivity(base, { type: 'walking', confidence: 90 }, T0 + 9 * MINUTE, android).change, null);
});

test('leaving the region ends stationary, and only counts as movement while moving', () => {
  const step = onRegionExit(freeze(stationaryAt(0)), T0 + HOUR);
  assert.deepEqual(outcome(step), { record: false, change: true });
  assert.equal(stopDeadline(step.state, ios), T0 + HOUR + 5 * MINUTE);
  const again = onRegionExit(freeze(step.state), T0 + HOUR + MINUTE);
  assert.deepEqual(outcome(again), nothing);
  assert.equal(stopDeadline(again.state, ios), T0 + HOUR + 6 * MINUTE);
});

test('setPace changes the state, and repeating it changes nothing but the stop timer', () => {
  const base = freeze(moving(fix(1000, 0)));
  const same = setPace(base, true, T0 + 2 * MINUTE, null);
  assert.deepEqual(outcome(same), nothing);
  assert.equal(stopDeadline(same.state, android), T0 + 7 * MINUTE);

  const stopped = setPace(base, false, T0 + 3 * MINUTE, null);
  assert.deepEqual(outcome(stopped), { record: false, change: false });
  assert.equal(setPace(freeze(stopped.state), false, T0 + 4 * MINUTE, null).state, stopped.state);
  assert.deepEqual(outcome(onPosition(stopped.state, fix(4 * MINUTE, 160), android)), leaves);

  const moved = setPace(stopped.state, true, T0 + HOUR, null);
  assert.deepEqual(outcome(moved), { record: false, change: true });
  assert.equal(stopDeadline(moved.state, android), T0 + HOUR + 5 * MINUTE);
});

test('setPace uses the given position as centre and as anchor', () => {
  const base = moving(fix(1000, 0));
  const stopped = setPace(base, false, T0 + MINUTE, fix(MINUTE, 1000)).state;
  assert.deepEqual(outcome(onPosition(stopped, fix(2 * MINUTE, 1100), android)), nothing);
  const moved = setPace(stopped, true, T0 + HOUR, fix(HOUR, 2000)).state;
  const near = onPosition(moved, fix(HOUR + MINUTE, 2010), android).state;
  assert.equal(stopDeadline(near, android), T0 + HOUR + 5 * MINUTE);
});

test('duplicate and out-of-order fixes have no effect', () => {
  const base = freeze(moving(fix(MINUTE, 0)));
  for (const ms of [MINUTE, 30 * SECOND, MINUTE - HOUR]) {
    const step = onPosition(base, fix(ms, 5000), android);
    assert.deepEqual(outcome(step), nothing);
    assert.equal(step.state, base);
  }
});

test('a wrong future timestamp does not block tracking', () => {
  const wrong = moving(fix(1000, 0), fix(10 * 365 * 24 * HOUR, 100));
  const { steps, state } = feed(wrong, [fix(MINUTE, 101), fix(MINUTE + 1000, 151)]);
  assert.deepEqual(steps.map((s) => s.record), [false, true]);
  assert.equal(stopDeadline(state, android), T0 + 6 * MINUTE + 1000);
  const still = feed(wrong, [fix(MINUTE, 101), fix(3 * MINUTE, 101), fix(6 * MINUTE, 101)]);
  assert.deepEqual(still.steps.map((s) => s.change), [null, null, false]);
});

test('after a wrong future timestamp a still device settles again and keeps its baseline', () => {
  const wrong = markRecorded(moving(fix(1000, 0)), fix(1000 * HOUR, 40));
  const { steps, state } = feed(wrong, Array.from({ length: 10 }, (_, i) => fix(MINUTE + i * SECOND, 40)));
  assert.equal(steps.some((s) => s.record), false);
  assert.equal(new Set(steps.map((s) => s.state)).size, 1, 'nothing more to save');
  assert.equal(onPosition(state, fix(2 * MINUTE, 80), android).record, false);
  assert.equal(onPosition(state, fix(2 * MINUTE, 91), android).record, true);
});

test('a late fix is recorded in its place and changes nothing else', () => {
  const base = freeze(markRecorded(moving(fix(1000, 0)), fix(MINUTE, 1000)));
  const step = onPosition(base, fix(30 * SECOND, 400, { north: 300 }), android);
  assert.deepEqual(outcome(step), { record: true, change: null });
  assert.equal(Math.round(step.late.detour), Math.round(500 + Math.hypot(600, 300) - 1000));
  assert.equal(Math.round(step.late.remaining), Math.round(Math.hypot(600, 300)));
  assert.equal(lastRecorded(step.state).timestamp, T0 + MINUTE);
  for (const key of ['isMoving', 'movedAt', 'anchor', 'seen', 'fixAt']) {
    assert.deepEqual(step.state[key], base[key], key);
  }
  for (const [ms, east] of [[30 * SECOND, 400], [20 * SECOND, 5000]]) {
    assert.equal(onPosition(step.state, fix(ms, east), android).state, step.state);
  }
});

test('a requested fix never fills a gap, and the baseline never moves back', () => {
  const base = freeze(moving(fix(1000, 0), fix(MINUTE, 1000)));
  assert.equal(onPosition(base, fix(30 * SECOND, 500), android, 'requested').state, base);
  assert.equal(markRecorded(base, fix(30 * SECOND, 500)), base);
});

test('a wrong future clock does not keep it moving for ever', () => {
  const wrong = setPace(moving(fix(1000, 0)), true, T0 + 1000 * HOUR, null).state;
  const corrected = onTick(wrong, T0 + MINUTE, android);
  assert.equal(corrected.change, null);
  assert.equal(stopDeadline(corrected.state, android), T0 + 6 * MINUTE);
});

test('a still device with 10 m jitter gives one record and one change in 10 minutes', () => {
  const stream = Array.from({ length: 600 }, (_, i) =>
    fix(i * SECOND, 10 * Math.cos(i * 2.4), { north: 10 * Math.sin(i * 2.4), accuracy: 8 }));
  const { steps } = feed(startMotion(T0), stream);
  assert.equal(steps.filter((s) => s.record).length, 1);
  assert.deepEqual(steps.flatMap((s, i) => (s.change === null ? [] : [[i, s.change]])), [[300, false]]);
  assert.equal(new Set(steps.map((s) => s.state)).size, 2, 'only the first fix and the change need saving');
});

test('a 3 m/s walk records about every 51 m and never stops', () => {
  const { steps } = feed(startMotion(T0), Array.from({ length: 601 }, (_, i) => fix(i * SECOND, i * 3)));
  const recorded = steps.flatMap((s, i) => (s.record ? [i * 3] : []));
  assert.deepEqual(recorded, Array.from({ length: 36 }, (_, i) => i * 51));
  assert.ok(steps.every((s) => s.change === null));
});

test('every state survives JSON with identical later behaviour', () => {
  const walking = { type: 'walking', confidence: 90 };
  const script = [
    (s) => onPosition(s, fix(1000, 0), android),
    (s) => onPosition(s, fix(2000, 30), android),
    (s) => onActivity(s, walking, T0 + 3000, android),
    (s) => onTick(s, T0 + 6 * MINUTE, android),
    (s) => onPosition(s, fix(7 * MINUTE, 400), android),
    (s) => setPace(s, false, T0 + 8 * MINUTE, null),
    (s) => onRegionExit(s, T0 + 9 * MINUTE),
    (s) => ({ state: markRecorded(s, fix(10 * MINUTE, 500)), record: false, change: null }),
    (s) => onPosition(s, fix(11 * MINUTE, 520), android),
    (s) => onPosition(s, fix(17 * MINUTE, 521), android),
    (s) => setPace(s, true, T0 + 18 * MINUTE, fix(18 * MINUTE, 530)),
  ];
  let live = startMotion(T0);
  let stored = startMotion(T0);
  for (const run of script) {
    const expected = run(live);
    const actual = run(JSON.parse(JSON.stringify(stored)));
    assert.deepEqual(actual, expected);
    live = expected.state;
    stored = actual.state;
  }
});

test('restored after three hours', () => {
  const restored = JSON.parse(JSON.stringify(moving(fix(1000, 0))));
  assert.equal(onTick(restored, T0 + 3 * HOUR, ios).change, false);
  assert.deepEqual(outcome(onPosition(restored, fix(3 * HOUR, 4), ios)), { record: false, change: false });
  assert.deepEqual(outcome(onPosition(restored, fix(3 * HOUR, 9000), ios)), { record: true, change: null });
  const parked = JSON.parse(JSON.stringify(stationaryAt(0)));
  assert.deepEqual(outcome(onPosition(parked, fix(3 * HOUR, 4), ios)), nothing);
  assert.deepEqual(outcome(onPosition(parked, fix(3 * HOUR, 9000), ios)), leaves);
});
