const { test } = require('node:test');
const assert = require('node:assert/strict');
const { open, tracking, parked, SECOND, MINUTE } = require('./tracker-harness.cjs');

/** Android delivers in batches, so a requested position can overtake the fixes before it. */
const at = (app, start, seconds, east, coords = {}) =>
  ({ ...app.fix(east, coords), timestamp: start + seconds * SECOND });
const deliver = async (app, positions) => {
  for (const position of positions) await app.engine.emit({ type: 'position', position });
};
const path = (app) => app.rows().sort((a, b) => a.timestamp - b.timestamp);
const places = (app) => path(app).map(app.east);
/** The odometer must be the length of the recorded path in time order. */
const assertOdometer = async (app, expected) => {
  const recorded = places(app);
  const length = recorded.slice(1).reduce((sum, east, i) => sum + Math.abs(east - recorded[i]), 0);
  assert.equal(Math.round(await app.locoray.getOdometer()), length);
  assert.equal(length, expected);
};

test('a batch that follows the position of a wake is recorded', async () => {
  const app = await tracking({ config: { desiredAccuracy: 'balanced' } });
  const start = app.engine.now();
  app.engine.positions.push({ ...app.fix(4500), timestamp: app.device.wakeAt });
  await app.engine.fireWake();
  await deliver(app, [60, 120, 180, 240].map((s) => at(app, start, s, s * 15)));
  assert.deepEqual(places(app), [0, 900, 1800, 2700, 3600, 4500]);
  assert.deepEqual(app.names(), Array(5).fill('location'));
  assert.deepEqual(app.events.map((event) => app.east(event.params)), [4500, 900, 1800, 2700, 3600]);
  await assertOdometer(app, 4500);
  assert.deepEqual(path(app).map((row) => Math.round(row.odometer)), places(app), 'each record has its own distance');
});

test('getCurrentPosition before a batch does not count the way twice', async () => {
  const app = await tracking();
  const start = app.engine.now();
  app.engine.advance(30 * SECOND);
  app.engine.positions.push(app.fix(600));
  await app.locoray.getCurrentPosition();
  await deliver(app, [5, 10, 15, 20, 25].map((s) => at(app, start, s, s * 20)));
  await app.go(700, 5 * SECOND);
  assert.deepEqual(places(app), [0, 100, 200, 300, 400, 500, 600, 700]);
  await assertOdometer(app, 700);
});

for (const restart of [false, true]) {
  test(`two requested positions inside one batch${restart ? ', with a cold start before it' : ''}`, async () => {
    let app = await tracking();
    const start = app.engine.now();
    for (const east of [250, 450]) {
      app.engine.advance(10 * SECOND);
      app.engine.positions.push(app.fix(east));
      await app.locoray.getCurrentPosition();
    }
    if (restart) app = open(app.device);
    // The third fix makes a detour that the requested positions did not see.
    await deliver(app, [at(app, start, 4, 100), at(app, start, 8, 200), at(app, start, 15, 650), at(app, start, 17, 660)]);
    await app.go(700, 10 * SECOND);
    assert.deepEqual(places(app), [0, 100, 200, 250, 650, 450, 700]);
    await assertOdometer(app, 1100);
  });
}

test('a batch after the switch to stationary is recorded but does not start movement', async () => {
  const app = await tracking();
  const start = app.engine.now();
  app.engine.advance(30 * SECOND);
  app.engine.positions.push(app.fix(1000));
  // The last fix is young enough for changePace, so make it ask for a new one.
  app.engine.advance(MINUTE);
  app.engine.positions[0].timestamp = app.engine.now();
  await app.locoray.changePace(false);
  const { delivery, regions, wakeAt } = structuredClone(app.device);
  await deliver(app, [at(app, start, 10, 300), at(app, start, 20, 600), at(app, start, 30, 1300)]);
  assert.deepEqual(places(app), [0, 300, 600, 1300, 1000]);
  assert.deepEqual(app.names(), ['location', 'motionchange', 'location', 'location', 'location']);
  assert.equal((await app.locoray.getState()).isMoving, false);
  assert.deepEqual([app.device.delivery, app.device.regions, app.device.wakeAt], [delivery, regions, wakeAt]);
  await assertOdometer(app, 1600);
});

test('late fixes that are close, repeated or older than the last batch are not recorded', async () => {
  const app = await tracking();
  const start = app.engine.now();
  app.engine.advance(30 * SECOND);
  app.engine.positions.push(app.fix(600));
  await app.locoray.getCurrentPosition();
  const batch = [at(app, start, 5, 100), at(app, start, 6, 120), at(app, start, 10, 200), at(app, start, 30, 600)];
  await deliver(app, batch);
  await deliver(app, batch);
  await deliver(app, [at(app, start, -5, 9000), at(app, start, 7, 9000)]);
  assert.deepEqual(places(app), [0, 100, 200, 600]);
  await assertOdometer(app, 600);
});

test('a batch after the first position, which was requested, is recorded from the start on', async () => {
  const app = open();
  await app.locoray.ready({});
  await app.locoray.start();
  const start = app.engine.now();
  app.engine.advance(30 * SECOND);
  app.engine.positions.push(app.fix(600));
  await app.locoray.getCurrentPosition();
  await deliver(app, [at(app, start, -60, 9000), at(app, start, 10, 200), at(app, start, 20, 400)]);
  assert.deepEqual(places(app), [200, 400, 600]);
  await assertOdometer(app, 400);
});

test('getCurrentPosition alone keeps a driving device moving', async () => {
  const app = await tracking();
  for (let i = 1; i <= 20; i += 1) {
    const start = app.engine.now();
    app.engine.advance(30 * SECOND);
    app.engine.positions.push(app.fix(i * 600));
    await app.locoray.getCurrentPosition();
    await deliver(app, [at(app, start, 15, i * 600 - 300)]);
    if (app.device.wakeAt <= app.engine.now()) await app.engine.fireWake();
  }
  assert.equal((await app.locoray.getState()).isMoving, true);
  assert.equal(app.names().includes('motionchange'), false);
  await assertOdometer(app, 12_000);
});

test('very many requested positions keep the stored state small and the odometer right', async () => {
  const app = await tracking();
  const start = app.engine.now();
  for (let i = 1; i <= 200; i += 1) {
    app.engine.advance(SECOND);
    app.engine.positions.push(app.fix(i * 10));
    await app.locoray.getCurrentPosition();
  }
  assert.equal(app.device.state.length < 10_000, true);
  await deliver(app, [at(app, start, 0.5, 9000), at(app, start, 199.5, 2100)]);
  await assertOdometer(app, 2200);
});

test('a heartbeat position does not hide a stream fix that shows the device left', async () => {
  const app = await parked();
  app.engine.positions.push({ ...app.fix(10), timestamp: app.device.wakeAt });
  await app.engine.fireWake();
  await app.go(400);
  assert.equal(app.names().at(-1), 'motionchange');
});

test('any mix of batches, requested positions and restarts gives the length of the recorded path', async () => {
  let seed = 7;
  const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let run = 0; run < 40; run += 1) {
    let app = await tracking();
    let batch = [];
    let east = 0;
    for (let second = 1; second <= 300; second += 1) {
      app.engine.advance(SECOND);
      east += random() * 60 - 15;
      if (second % 3 === 0) batch.push(app.fix(east));
      if (random() < 0.05) {
        app.engine.positions.push(app.fix(east));
        // While stationary the position would be stored without being part of the path.
        await app.locoray.getCurrentPosition({ persist: (await app.locoray.getState()).isMoving });
      }
      if (random() < 0.01) await app.locoray.changePace(random() < 0.5);
      if (random() < 0.01) app = open(app.device);
      if (random() < 0.05) await deliver(app, batch.splice(0));
    }
    await deliver(app, batch);
    const recorded = path(app);
    const metres = recorded.slice(1).reduce((sum, row, i) =>
      sum + Math.abs(row.coords.longitude - recorded[i].coords.longitude), 0) * 6_371_008.8 * Math.PI / 180;
    assert.equal(Math.abs(await app.locoray.getOdometer() - metres) < 0.01, true, `run ${run}`);
  }
});

test('a batch from before changePace(false) completes the path but does not undo the call', async () => {
  const app = await tracking();
  const start = app.engine.now();
  app.engine.advance(50 * SECOND);
  // The last fix, at 0 m, is young enough to be the place of the stop.
  await app.locoray.changePace(false);
  await deliver(app, [at(app, start, 20, 400), at(app, start, 40, 800)]);
  assert.equal((await app.locoray.getState()).isMoving, false);
  assert.deepEqual(app.names(), ['location', 'motionchange', 'location', 'location']);
  await assertOdometer(app, 800);
  await app.go(900);
  assert.equal((await app.locoray.getState()).isMoving, true, 'a fix from after the call counts');
  await assertOdometer(app, 900);
});
