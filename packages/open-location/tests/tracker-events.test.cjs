const { test } = require('node:test');
const assert = require('node:assert/strict');
const { open, tracking, parked, until, SECOND, MINUTE, HOUR } = require('./tracker-harness.cjs');

const allowed = { enabled: true, authorization: 'always', precise: true };
const off = { ...allowed, enabled: false };
const activity = (engine, type, confidence = 90) =>
  engine.emit({ type: 'activity', activity: { type, confidence }, timestamp: engine.now() });
const cross = (engine, identifier, inside, group = 'app') =>
  engine.emit({ type: 'geofence', group, identifier, inside, timestamp: engine.now() });

test('positions are thinned, stored and emitted, and the odometer grows between them', async () => {
  const app = await tracking();
  await app.go(20);
  await app.go(60);
  await app.go(80);
  await app.go(120);
  assert.deepEqual(app.names(), ['location', 'location']);
  assert.deepEqual(app.rows().slice(1), app.events.map((event) => event.params));
  assert.deepEqual(app.rows().map((row) => Math.round(row.odometer)), [0, 60, 120]);
  assert.deepEqual([app.rows()[1].event, app.rows()[1].isMoving], [null, true]);
});

test('a location is stored, then the state is written, then it is emitted', async () => {
  const app = await tracking();
  const order = [];
  app.locoray.onLocation(() => { order.push(...app.engine.calls.map((call) => call.name), 'emit'); });
  await app.go(100);
  const [insert, write, emit] = ['store.insertLocation', 'store.writeState', 'emit'].map((name) => order.indexOf(name));
  assert.equal(insert >= 0 && insert < write && write < emit, true, order.join());
});

test('a failed insert emits nothing and keeps the state, so the next fix is recorded instead', async () => {
  const app = await tracking();
  app.engine.failNext('insertLocation');
  await app.go(100);
  assert.deepEqual([app.events.length, await app.locoray.getOdometer()], [0, 0]);
  await app.go(101);
  assert.deepEqual(app.rows().map(app.east), [0, 101]);
  assert.equal(Math.round(await app.locoray.getOdometer()), 101);
});

test('a failed insert of a motion change leaves the motion state as it was', async () => {
  const app = await parked();
  app.engine.failNext('insertLocation');
  await app.go(400);
  assert.equal((await app.locoray.getState()).isMoving, false);
  await app.go(410);
  assert.deepEqual(app.names(), ['location', 'motionchange']);
});

test('a failed state write after an insert still emits, and is made up for later', async () => {
  const app = await tracking();
  app.engine.failNext('writeState');
  await app.go(100);
  assert.deepEqual(app.names(), ['location']);
  assert.equal(Math.round(await open(app.device).locoray.getOdometer()), 100);
});

test('a failing step does not stop later ones', async () => {
  const app = open();
  app.engine.failNext('readState');
  await assert.rejects(app.locoray.ready({}), /readState/);
  await app.locoray.ready({});
  await app.locoray.start();
  await app.go(0);
  assert.equal(app.rows().length, 1);
});

test('a still device causes no writes, moving or stationary', async () => {
  for (const app of [await tracking({ platform: 'ios' }), await parked({ platform: 'ios' })]) {
    for (let i = 0; i < 100; i += 1) {
      await app.go(i % 5);
      if (i % 10 === 0) await activity(app.engine, 'unknown', i);
    }
    assert.deepEqual(app.engine.calls.map((call) => call.name), []);
  }
});

test('standing still for stopTimeout makes the device stationary at its last position', async () => {
  const app = await tracking();
  await app.go(100);
  app.take();
  await app.go(105, 5 * MINUTE);
  assert.deepEqual(app.names(), ['location', 'motionchange']);
  const [{ params: location }, { params: change }] = app.events;
  assert.deepEqual([change.isMoving, change.location], [false, location]);
  assert.deepEqual([location.event, location.isMoving, app.east(location)], ['motionchange', false, 105]);
  assert.deepEqual(app.device.delivery, { pace: 'stationary', accuracy: 'high', keepAwake: false });
  assert.equal(app.device.regions.internal[0].radius, 150);
  assert.equal(app.device.wakeAt, app.engine.now() + 900 * SECOND);
});

test('the wake at the stop deadline makes a silent device stationary, with a fresh position', async () => {
  const app = await tracking();
  app.engine.positions.push({ ...app.fix(3), timestamp: app.device.wakeAt });
  await app.engine.fireWake();
  assert.deepEqual(app.names(), ['location', 'motionchange']);
  assert.equal(app.east(app.events[0].params), 3);
  assert.equal(app.called('getPosition')[0].args[0].timeoutMs, 10 * SECOND);
});

test('the wake at the stop deadline keeps moving when the fresh position is somewhere else', async () => {
  const app = await tracking();
  app.engine.positions.push({ ...app.fix(3000), timestamp: app.device.wakeAt });
  await app.engine.fireWake();
  assert.deepEqual(app.names(), ['location']);
  assert.equal((await app.locoray.getState()).isMoving, true);
  assert.equal(app.device.wakeAt, app.engine.now() + 5 * MINUTE);
});

test('without a fresh position the motion change uses the last fix', async () => {
  const app = await tracking();
  app.engine.positions.push(new Error('no signal'));
  await app.engine.fireWake();
  assert.deepEqual(app.names(), ['location', 'motionchange']);
  assert.equal(app.east(app.events[0].params), 0);
});

test('a motion change without any position is reported with the next fix', async () => {
  const app = open();
  await app.locoray.ready({});
  await app.locoray.start();
  app.forget();
  await app.locoray.changePace(false);
  assert.equal((await app.locoray.getState()).isMoving, false);
  assert.deepEqual(app.events, []);
  const later = open(app.device);
  await later.go(10);
  assert.deepEqual(later.names(), ['location', 'motionchange']);
  assert.equal(later.events[1].params.isMoving, false);
  await later.go(11);
  assert.equal(later.events.length, 2);
});

test('leaving the circle switches to moving and adds the distance to the odometer', async () => {
  const app = await parked();
  await app.go(100);
  assert.deepEqual(app.events, []);
  await app.go(400);
  assert.deepEqual(app.names(), ['location', 'motionchange']);
  assert.equal(app.events[1].params.isMoving, true);
  assert.equal(Math.round(app.events[0].params.odometer), 400);
  assert.deepEqual(app.device.regions.internal, []);
  assert.equal(app.device.delivery.pace, 'moving');
});

test('changePace fires a motion change once', async () => {
  const app = await tracking();
  await app.locoray.changePace(true);
  assert.deepEqual(app.events, []);
  await app.locoray.changePace(false);
  await app.locoray.changePace(false);
  assert.deepEqual(app.names(), ['location', 'motionchange']);
});

test('changePace(false) while stationary moves the circle to the last fix', async () => {
  const app = await parked();
  await app.go(100);
  const [before] = app.device.regions.internal;
  await app.locoray.changePace(false);
  const [after] = app.device.regions.internal;
  assert.deepEqual(app.events, []);
  assert.notEqual(after.identifier, before.identifier);
  assert.equal(after.longitude, app.fix(100).coords.longitude);
});

test('activitychange fires only for another type; every location has the current activity', async () => {
  const app = await tracking();
  await activity(app.engine, 'walking', 70);
  await activity(app.engine, 'walking', 80);
  await app.go(100);
  assert.deepEqual(app.names(), ['activitychange', 'location']);
  assert.deepEqual(app.events[0].params, { type: 'walking', confidence: 70 });
  assert.deepEqual(app.events[1].params.activity, { type: 'walking', confidence: 80 });
});

test('a moving activity ends stationary on Android, not on iOS', async () => {
  const android = await parked();
  android.engine.advance(SECOND);
  await activity(android.engine, 'in_vehicle');
  assert.deepEqual(android.names(), ['activitychange', 'location', 'motionchange']);
  const ios = await parked({ platform: 'ios' });
  ios.engine.advance(SECOND);
  await activity(ios.engine, 'in_vehicle');
  assert.deepEqual(ios.names(), ['activitychange']);
});

test('Android has the internal region only while stationary', async () => {
  const app = await tracking();
  assert.deepEqual(app.device.regions.internal, []);
  await app.locoray.changePace(false);
  const [region] = app.device.regions.internal;
  app.engine.advance(2 * MINUTE);
  app.engine.positions.push(app.fix(300));
  app.take();
  await cross(app.engine, region.identifier, false, 'internal');
  assert.deepEqual(app.names(), ['location', 'motionchange']);
  assert.equal(app.east(app.events[0].params), 300);
  assert.deepEqual(app.device.regions.internal, []);
});

test('iOS keeps the internal region around the last fix while moving', async () => {
  const app = await tracking({ platform: 'ios' });
  const [first] = app.device.regions.internal;
  await app.go(140);
  assert.equal(app.device.regions.internal[0].identifier, first.identifier);
  await app.go(160);
  const [second] = app.device.regions.internal;
  assert.notEqual(second.identifier, first.identifier);
  assert.equal(second.longitude, app.fix(160).coords.longitude);
});

test('iOS has the region around the stop before anything about the delivery changes', async () => {
  const app = await tracking({ platform: 'ios' });
  await app.go(100);
  app.forget();
  await app.locoray.changePace(false);
  const order = app.engine.calls.map(({ name }) => name).filter((name) => name === 'setRegions' || name === 'startPositions');
  assert.deepEqual(order, ['setRegions', 'startPositions']);
});

test('a change to moving says what noticed it', async () => {
  const region = await parked({ platform: 'ios' });
  region.engine.advance(2 * MINUTE);
  region.engine.positions.push(region.fix(500));
  await cross(region.engine, region.device.regions.internal[0].identifier, false, 'internal');
  assert.deepEqual(region.events.map(({ params }) => (params.location ?? params).trigger), ['region', 'region']);
  assert.equal(region.rows().at(-1).trigger, 'region');

  const position = await parked({ platform: 'ios' });
  await position.go(500);
  assert.equal(position.events[0].params.trigger, 'position');
  await position.go(600);
  assert.equal('trigger' in position.events.at(-1).params, false);

  const android = await parked();
  android.engine.advance(SECOND);
  await activity(android.engine, 'walking');
  assert.equal(android.events.find(({ name }) => name === 'location').params.trigger, 'activity');
});

test('an entry of the internal region is ignored', async () => {
  const app = await parked({ platform: 'ios' });
  await cross(app.engine, app.device.regions.internal[0].identifier, true, 'internal');
  await cross(app.engine, 'another', true, 'internal');
  assert.deepEqual([app.events, app.engine.calls], [[], []]);
});

for (const platform of ['ios', 'android']) {
  test(`${platform}: exits of an unknown internal region renew it at most once a minute, without moving`, async () => {
    const app = await parked({ platform });
    const [before] = app.device.regions.internal;
    app.engine.advance(2 * MINUTE);
    app.engine.positions.push(app.fix(20));
    for (let i = 0; i < 10; i += 1) await cross(app.engine, 'another', false, 'internal');
    assert.equal(app.called('setRegions').length, 1);
    assert.notEqual(app.device.regions.internal[0].identifier, before.identifier);
    assert.equal(app.device.regions.internal[0].longitude, before.longitude);
    assert.deepEqual(app.events, []);
    assert.equal((await app.locoray.getState()).isMoving, false);
  });
}

test('the exit of an unknown internal region finds out that the device has left', async () => {
  const app = await parked({ platform: 'ios' });
  app.engine.advance(2 * MINUTE);
  app.engine.positions.push(app.fix(900));
  await cross(app.engine, 'another', false, 'internal');
  assert.deepEqual(app.names(), ['location', 'motionchange']);
  assert.equal(app.device.regions.internal[0].longitude, app.fix(900).coords.longitude);
});

test('an iOS exit while moving records the new position and registers a new region', async () => {
  const app = await tracking({ platform: 'ios' });
  const [region] = app.device.regions.internal;
  app.engine.advance(2 * MINUTE);
  app.engine.positions.push(app.fix(500));
  await cross(app.engine, region.identifier, false, 'internal');
  assert.deepEqual(app.names(), ['location']);
  assert.equal(app.events[0].params.event, null);
  assert.equal(app.device.regions.internal[0].longitude, app.fix(500).coords.longitude);
});

test('repeated iOS exits without any new position do not loop', async () => {
  const app = await tracking({ platform: 'ios' });
  app.engine.advance(2 * MINUTE);
  for (let i = 0; i < 10; i += 1) {
    const [region] = app.device.regions.internal;
    await cross(app.engine, region.identifier, false, 'internal');
  }
  assert.equal(app.called('setRegions').length <= 1, true);
  await app.go(0, 2 * MINUTE);
  assert.equal(app.device.regions.internal.length, 1);
  assert.notEqual(app.called('setRegions').length, 0);
});

test('an iOS exit that cannot be stored keeps the device stationary and is made up for', async () => {
  const app = await parked({ platform: 'ios' });
  const [region] = app.device.regions.internal;
  app.engine.advance(2 * MINUTE);
  app.engine.positions.push(app.fix(500));
  app.engine.failNext('insertLocation');
  await cross(app.engine, region.identifier, false, 'internal');
  assert.deepEqual([app.events, (await app.locoray.getState()).isMoving], [[], false]);
  await app.go(510);
  assert.deepEqual(app.names(), ['location', 'motionchange']);
  await app.go(700, MINUTE);
  assert.equal(app.device.regions.internal[0].longitude, app.fix(700).coords.longitude);
});

test('app geofences report real crossings only, as geofence without location', async () => {
  const app = await tracking();
  await app.go(100);
  const odometer = await app.locoray.getOdometer();
  await app.locoray.addGeofences([
    { identifier: 'a', latitude: 5, longitude: 6, radius: 200 },
    { identifier: 'silent', latitude: 5, longitude: 6, radius: 200, notifyOnEntry: false },
  ]);
  app.take();
  await cross(app.engine, 'a', false);
  await cross(app.engine, 'silent', true);
  assert.deepEqual(app.events, []);
  await cross(app.engine, 'a', true);
  await cross(app.engine, 'a', true);
  assert.deepEqual(app.names(), ['geofence']);
  const [{ params }] = app.take();
  assert.deepEqual([params.identifier, params.action, params.location.event], ['a', 'ENTER', 'geofence']);
  assert.deepEqual(app.rows().at(-1), params.location);
  assert.equal(await app.locoray.getOdometer(), odometer);
  await cross(app.engine, 'a', false);
  assert.equal(app.take()[0].params.action, 'EXIT');
});

test('a geofence without any position uses its centre', async () => {
  const app = open();
  await app.locoray.ready({});
  await app.locoray.start();
  await app.locoray.addGeofence({ identifier: 'a', latitude: 5, longitude: 6, radius: 200 });
  app.take();
  await cross(app.engine, 'a', true);
  assert.deepEqual(app.events[0].params.location.coords,
    { latitude: 5, longitude: 6, accuracy: 200, altitude: null, speed: null, heading: null });
});

test('the heartbeat fires on its wake with a fresh position and is scheduled again', async () => {
  const app = await parked();
  app.engine.positions.push({ ...app.fix(10), timestamp: app.device.wakeAt });
  const odometer = await app.locoray.getOdometer();
  assert.equal(await app.engine.fireWake(), true);
  assert.deepEqual(app.names(), ['location', 'heartbeat']);
  const [{ params: location }, { params: beat }] = app.events;
  assert.deepEqual([location.event, location.isMoving, app.east(location)], ['heartbeat', false, 10]);
  assert.deepEqual(beat, { location });
  assert.equal(await app.locoray.getOdometer(), odometer);
  assert.equal(app.called('getPosition')[0].args[0].timeoutMs, 10 * SECOND);
  assert.equal(app.device.wakeAt, app.engine.now() + 900 * SECOND);
});

test('a heartbeat that is due rides on a position event and uses that position', async () => {
  const app = await parked({ platform: 'ios' });
  await app.go(5, HOUR);
  assert.deepEqual(app.names(), ['location', 'heartbeat']);
  assert.equal(app.called('getPosition').length, 0);
  await app.go(5);
  assert.equal(app.events.length, 2);
});

test('a heartbeat fix outside the circle is a motion change instead', async () => {
  const app = await parked();
  app.engine.positions.push({ ...app.fix(900), timestamp: app.device.wakeAt });
  await app.engine.fireWake();
  assert.deepEqual(app.names(), ['location', 'motionchange']);
  assert.equal(app.events[1].params.isMoving, true);
});

test('a heartbeat falls back to the last fix, and without any fix is skipped but scheduled', async () => {
  const app = await parked();
  await app.engine.fireWake();
  assert.deepEqual(app.names(), ['location', 'heartbeat']);
  assert.equal(app.east(app.events[0].params), 0);

  const blind = open();
  await blind.locoray.ready({});
  await blind.locoray.start();
  await blind.locoray.changePace(false);
  blind.take();
  await blind.engine.fireWake();
  assert.deepEqual(blind.events, []);
  assert.equal(blind.device.wakeAt, blind.engine.now() + 900 * SECOND);
});

test('a heartbeat that cannot be stored waits for the next interval', async () => {
  const app = await parked();
  app.engine.failNext('insertLocation');
  await app.engine.fireWake();
  assert.deepEqual(app.events, []);
  assert.equal(app.device.wakeAt, app.engine.now() + 900 * SECOND);
});

test('losing the provider blocks tracking and restoring it starts as moving', async () => {
  const app = await parked();
  await app.engine.emit({ type: 'provider', provider: off });
  assert.deepEqual(app.take(), [{ name: 'providerchange', params: off }]);
  assert.equal((await app.locoray.getState()).enabled, true);
  const { device } = app;
  assert.deepEqual([device.delivery, device.activity, device.regions.internal], [null, false, []]);
  assert.notEqual(device.session, null);
  assert.equal(device.wakeAt, app.engine.now() + 15 * MINUTE);

  device.provider = off;
  await app.engine.fireWake();
  assert.deepEqual(app.events, []);
  assert.equal(device.wakeAt, app.engine.now() + 15 * MINUTE);

  device.provider = allowed;
  app.engine.positions.push({ ...app.fix(5000), timestamp: device.wakeAt });
  await app.engine.fireWake();
  assert.deepEqual(app.names(), ['providerchange', 'location', 'motionchange']);
  assert.equal(app.events[2].params.isMoving, true);
  assert.equal(app.events[1].params.odometer, 0, 'distance while blocked is unknown');
  assert.equal(device.delivery.pace, 'moving');
});

test('tracking that was moving when it was blocked resumes without a motion change', async () => {
  const app = await tracking();
  await app.engine.emit({ type: 'provider', provider: { ...allowed, authorization: 'denied' } });
  await app.engine.emit({ type: 'provider', provider: allowed });
  assert.deepEqual(app.names(), ['providerchange', 'providerchange']);
  assert.equal(app.device.delivery.pace, 'moving');
});

test('another authorization registers everything again', async () => {
  const app = await tracking();
  await app.engine.emit({ type: 'provider', provider: { ...allowed, authorization: 'whenInUse' } });
  assert.deepEqual(app.names(), ['providerchange']);
  assert.equal(app.called('startPositions').length, 1);
  await app.engine.emit({ type: 'provider', provider: { ...allowed, authorization: 'whenInUse' } });
  assert.equal(app.called('startPositions').length, 1);
});

test('a position while blocked asks for the provider first', async () => {
  const app = await parked();
  await app.engine.emit({ type: 'provider', provider: off });
  app.device.provider = off;
  app.forget();
  await app.go(700);
  assert.deepEqual([app.events, app.rows().length], [[], 2]);
  app.device.provider = allowed;
  await app.go(800);
  assert.deepEqual(app.names(), ['providerchange', 'location', 'motionchange']);
  assert.equal(app.east(app.events[1].params), 800);
  assert.equal(app.rows().length, 3);
});

test('provider changes are reported while tracking is off, but not the first observation', async () => {
  const app = open();
  await app.engine.emit({ type: 'provider', provider: off });
  assert.deepEqual(app.events, []);
  await app.locoray.ready({});
  assert.deepEqual(app.events, []);
  await app.engine.emit({ type: 'provider', provider: off });
  await app.engine.emit({ type: 'provider', provider: off });
  assert.deepEqual(app.events, [{ name: 'providerchange', params: off }]);
});

test('powersavechange fires on change only', async () => {
  const app = await tracking();
  for (const enabled of [true, true, false, false]) await app.engine.emit({ type: 'powersave', enabled });
  assert.deepEqual(app.events.map((event) => event.params), [true, false]);
});

test('lost positions are registered again at most once a minute', async () => {
  const app = await tracking();
  const fail = () => {
    app.device.delivery = null;
    return app.engine.emit({ type: 'error', source: 'position', message: 'lost' });
  };
  for (let i = 0; i < 10; i += 1) { app.engine.advance(SECOND); await fail(); }
  assert.equal(app.called('startPositions').length, 1);
  assert.equal(app.device.wakeAt <= app.engine.now() + MINUTE, true, 'the retry has a wake');
  await app.engine.fireWake();
  assert.equal(app.called('startPositions').length, 2);
});

test('a position error while delivery goes on restarts it at most every 15 minutes', async () => {
  const app = await parked();
  for (let i = 0; i < 40; i += 1) {
    app.engine.advance(MINUTE);
    await app.engine.emit({ type: 'error', source: 'position', message: 'no signal' });
  }
  assert.equal(app.called('startPositions').length, 3);
  await app.locoray.changePace(true);
  assert.equal(app.device.delivery.pace, 'moving', 'another request is not held back');
});

test('a geofence error reads the provider', async () => {
  const app = await tracking();
  app.device.provider = off;
  await app.engine.emit({ type: 'error', source: 'geofence', message: 'not available' });
  assert.deepEqual(app.events, [{ name: 'providerchange', params: off }]);
  assert.equal(app.device.delivery, null);
});

test('a held registration is retried by a wake of its own', async () => {
  const app = await parked();
  app.engine.failNext('startSession');
  await app.locoray.setConfig({ notification: { title: 'new', text: 'text' } });
  assert.equal(app.device.wakeAt, app.engine.now() + MINUTE);
  await app.engine.fireWake();
  assert.equal(app.device.session.notification.title, 'new');
  assert.equal(app.device.wakeAt > app.engine.now() + MINUTE, true, 'then the wake is the heartbeat again');
});

test('a failed registration is tried again at most once a minute', async () => {
  const app = await tracking();
  app.engine.failNext('startPositions');
  await app.locoray.changePace(false);
  for (let i = 0; i < 30; i += 1) await app.go(0);
  assert.equal(app.called('startPositions').length, 1);
  await app.go(0, MINUTE);
  assert.equal(app.device.delivery.pace, 'stationary');
});

test('a background handler may call any method, and the engine waits until it is done', async () => {
  const app = await tracking({ headless: true });
  const { locoray, engine } = app;
  let finish;
  const seen = [];
  locoray.defineBackgroundTask(async (event) => {
    if (event.name !== 'location') return;
    seen.push((await locoray.getLocations()).length, (await locoray.stop()).enabled);
    await new Promise((resolve) => { finish = resolve; });
  });
  engine.advance(SECOND);
  let settled = false;
  const delivered = engine.emit({ type: 'position', position: app.fix(100) }).then(() => { settled = true; });
  await until(() => finish);
  for (let i = 0; i < 20; i += 1) await new Promise(setImmediate);
  assert.deepEqual([seen, settled], [[2, false], false]);
  assert.equal((await locoray.getState()).enabled, false, 'methods work while a handler runs');
  finish();
  await delivered;
});

test('an app handler that throws is logged and does not stop tracking', async () => {
  const app = await tracking({ headless: true });
  app.locoray.defineBackgroundTask(async () => { throw new Error('app bug'); });
  await app.go(100);
  assert.equal(app.engine.logs.some((line) => line.message.includes('app bug')), true);
  await app.go(200);
  assert.equal(app.rows().length, 3);
});

test('a stream that dies on every error is never dead for longer than a minute', async () => {
  const app = await tracking({ platform: 'ios' });
  const { startPositions } = app.engine;
  let alive = true;
  app.engine.startPositions = (request) => { alive = true; return startPositions(request); };
  app.engine.isDeliveringPositions = async () => alive;
  await app.locoray.ready({});
  let dead = 0;
  for (let second = 1; second <= 600; second += 1) {
    app.engine.advance(SECOND);
    if (second % 200 === 10) {
      alive = false;
      await app.engine.emit({ type: 'error', source: 'position', message: 'ended' });
    }
    if (alive) await app.engine.emit({ type: 'position', position: app.fix(second * 20) });
    else dead += 1;
    if (app.device.wakeAt <= app.engine.now()) await app.engine.fireWake();
  }
  assert.equal(dead <= 60, true, `${dead} s`);
});

test('late exits of regions that were replaced do not stop the region from following on iOS', async () => {
  const drive = async (lateExits) => {
    const app = await tracking({ platform: 'ios' });
    const seen = [app.device.regions.internal[0].identifier];
    let furthest = 0;
    for (let second = 1; second <= 300; second += 1) {
      await app.go(second * 30);
      const { identifier } = app.device.regions.internal[0];
      if (seen.at(-1) !== identifier) {
        if (lateExits) await cross(app.engine, seen.at(-1), false, 'internal');
        seen.push(identifier);
      }
      const [region] = app.device.regions.internal;
      furthest = Math.max(furthest, second * 30 - app.east({ coords: region }));
    }
    return { furthest, registrations: app.called('setRegions').length };
  };
  assert.deepEqual(await drive(true), await drive(false));
});

test('the region follows a new fix although an exit without one put it on hold', async () => {
  const app = await tracking({ platform: 'ios' });
  app.engine.advance(2 * MINUTE);
  await cross(app.engine, app.device.regions.internal[0].identifier, false, 'internal');
  await app.go(300);
  assert.equal(app.device.regions.internal[0].longitude, app.fix(300).coords.longitude);
});

test('unknown exits while driving do not stop the region from following', async () => {
  const app = await tracking({ platform: 'ios' });
  for (let second = 1; second <= 60; second += 1) {
    await app.go(second * 30);
    if (second % 5 === 0) await cross(app.engine, `unknown-${second}`, false, 'internal');
    assert.equal(second * 30 - app.east({ coords: app.device.regions.internal[0] }) < 200, true, `${second} s`);
  }
});

test('a registration that keeps failing is tried after 1, 5 and then every 15 minutes', async () => {
  const app = await parked({ config: { heartbeatInterval: 86_400 } });
  const { startSession } = app.engine;
  app.engine.startSession = async (options) => { app.engine.calls.push({ name: 'startSession', args: [app.engine.now()] }); throw new Error('refused'); };
  const start = app.engine.now();
  await app.locoray.setConfig({ notification: { title: 'new', text: 'text' } });
  const attempts = () => app.called('startSession').map((call) => (call.args[0] - start) / MINUTE);
  for (let i = 0; i < 4; i += 1) await app.engine.fireWake();
  assert.deepEqual(attempts(), [0, 1, 6, 21, 36]);
  // A new process does not begin again.
  const later = open(app.device);
  later.engine.startSession = async () => { throw new Error('refused'); };
  await later.engine.emit({ type: 'wake' });
  assert.equal(later.device.wakeAt, start + 51 * MINUTE);
  // A call by the app does.
  await later.locoray.setConfig({ notification: { title: 'newer', text: 'text' } });
  assert.equal(later.device.wakeAt, later.engine.now() + MINUTE);
  // So does a success.
  later.engine.startSession = startSession;
  await later.engine.fireWake();
  assert.equal(app.device.session.notification.title, 'newer');
  later.engine.startSession = async () => { throw new Error('refused'); };
  await later.locoray.start();
  assert.equal(later.device.wakeAt, later.engine.now() + MINUTE);
});

test('a region that cannot be registered is not tried with every fix', async () => {
  const app = await tracking({ platform: 'ios' });
  let tries = 0;
  app.engine.setRegions = async () => { tries += 1; throw new Error('refused'); };
  for (let second = 1; second <= 300; second += 1) await app.go(second * 30);
  assert.equal(tries, 2);
});

test('one event makes one position request, and the heartbeat then uses the last fix', async () => {
  for (const identifier of ['own', 'unknown']) {
    const app = await parked({ platform: 'ios' });
    const [region] = app.device.regions.internal;
    app.engine.advance(20 * MINUTE);
    await cross(app.engine, identifier === 'own' ? region.identifier : identifier, false, 'internal');
    assert.equal(app.called('getPosition').length, 1, identifier);
    if (identifier === 'unknown') assert.deepEqual(app.names(), ['location', 'heartbeat']);
    await app.engine.fireWake();
    app.engine.advance(20 * MINUTE);
    await app.engine.emit({ type: 'wake' });
    assert.equal(app.called('getPosition').length > 1, true, 'the next event may ask again');
  }
});
