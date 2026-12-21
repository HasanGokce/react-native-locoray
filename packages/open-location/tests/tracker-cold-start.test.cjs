const { test } = require('node:test');
const assert = require('node:assert/strict');
const { open, tracking, parked, hasCode, createFakeDevice, SECOND, MINUTE, HOUR } = require('./tracker-harness.cjs');

const state = async (app) => {
  const { enabled, isMoving } = await app.locoray.getState();
  return { enabled, isMoving };
};

test('one story over several processes on one device', async () => {
  const app = await tracking({ config: { distanceFilter: 50 } });
  const { device } = app;
  await app.go(100, 30 * SECOND);

  // Killed. A position starts JavaScript without UI; the app never calls ready().
  let headless = open(device, { headless: true });
  await headless.go(200, 30 * SECOND);
  assert.deepEqual(headless.names(), ['location']);
  assert.equal(Math.round(headless.events[0].params.odometer), 200);
  await headless.go(203, 5 * MINUTE);
  assert.deepEqual(headless.names(), ['location', 'location', 'motionchange']);
  const [circle] = device.regions.internal;

  // Killed again. The wake for the heartbeat comes hours late.
  headless = open(device, { headless: true });
  headless.engine.advance(3 * HOUR);
  headless.engine.positions.push(headless.fix(210));
  await headless.engine.emit({ type: 'wake' });
  assert.deepEqual(headless.names(), ['location', 'heartbeat']);
  assert.equal(device.wakeAt, headless.engine.now() + 900 * SECOND);
  assert.equal(device.regions.internal[0].identifier, circle.identifier);

  // Killed again. The device leaves the circle.
  headless = open(device, { headless: true });
  headless.engine.advance(HOUR);
  headless.engine.positions.push(headless.fix(600));
  await headless.engine.emit({
    type: 'geofence', group: 'internal', identifier: circle.identifier, inside: false, timestamp: headless.engine.now(),
  });
  assert.deepEqual(headless.names(), ['location', 'motionchange']);
  assert.equal(headless.events[1].params.isMoving, true);
  assert.equal(device.delivery.pace, 'moving');

  const last = open(device);
  assert.deepEqual(await state(last), { enabled: true, isMoving: true });
  assert.equal(await last.locoray.getCount(), 6);
  assert.equal(Math.round(await last.locoray.getOdometer()), 600);
});

test('a position after a long sleep is judged by where it is, not by the time that passed', async () => {
  const { device } = await tracking();
  const later = open(device);
  await later.go(5000, 8 * HOUR);
  assert.deepEqual(later.names(), ['location']);
  assert.equal((await state(later)).isMoving, true);
});

test('an unchanged resume registers nothing with the OS again except the wake', async () => {
  const { device } = await parked();
  const later = open(device);
  await later.locoray.getState();
  const changes = later.engine.calls.map((call) => call.name)
    .filter((name) => /^(start|stop|set[RW])/.test(name));
  assert.deepEqual(changes, ['setWake']);
});

test('everything is registered again when position delivery is gone', async () => {
  const app = await parked();
  await app.locoray.addGeofence({ identifier: 'a', latitude: 1, longitude: 1, radius: 100 });
  const { device } = app;
  Object.assign(device, { delivery: null, activity: false, session: null, regions: { app: [], internal: [] } });
  const later = open(device);
  later.engine.failNext('startSession');
  await later.engine.emit({ type: 'wake' });
  assert.equal(device.delivery.pace, 'stationary');
  assert.deepEqual([device.activity, device.regions.app.length, device.regions.internal.length], [true, 1, 1]);
  assert.equal((await state(later)).enabled, true, 'a refused session is not fatal');
});

test('ready registers everything again while tracking is on, and keeps the user data', async () => {
  const app = await parked();
  await app.go(400);
  const { device } = app;
  const later = open(device);
  await later.engine.emit({ type: 'wake' });
  later.forget();
  const restored = await later.locoray.ready({ distanceFilter: 70 });
  assert.deepEqual([restored.enabled, restored.isMoving, Math.round(restored.odometer), restored.distanceFilter],
    [true, true, 400, 70]);
  assert.deepEqual(later.events, []);
  for (const name of ['startSession', 'startPositions', 'startActivity']) {
    assert.equal(later.called(name).length, 1, name);
  }
});

test('an iOS exit that relaunches the app is recognised although delivery is gone', async () => {
  const { device } = await tracking({ platform: 'ios' });
  const [region] = device.regions.internal;
  device.delivery = null;
  const later = open(device, { platform: 'ios', headless: true });
  later.engine.advance(HOUR);
  later.engine.positions.push(later.fix(800));
  await later.engine.emit({
    type: 'geofence', group: 'internal', identifier: region.identifier, inside: false, timestamp: later.engine.now(),
  });
  assert.deepEqual(later.names(), ['location']);
  assert.equal(device.delivery.pace, 'moving');
  assert.equal(device.regions.internal[0].longitude, later.fix(800).coords.longitude);
});

test('stopOnTerminate turns tracking off at the next process start', async () => {
  const { device } = await tracking({ config: { stopOnTerminate: true } });
  const later = open(device, { headless: true });
  await later.go(500);
  assert.deepEqual(later.events, [{ name: 'enabledchange', params: false }]);
  assert.equal(device.rows.length, 1);
  assert.deepEqual([device.delivery, device.session, device.wakeAt], [null, null, null]);
  assert.deepEqual(await state(later), { enabled: false, isMoving: false });
});

test('ready applies the stored stopOnTerminate, not the new one', async () => {
  const { device } = await tracking({ config: { stopOnTerminate: true } });
  const later = open(device);
  assert.equal((await later.locoray.ready({ stopOnTerminate: false })).enabled, false);
});

test('startOnBoot false turns tracking off after a reboot, but not after a restart', async () => {
  const { device } = await tracking({ config: { startOnBoot: false } });
  assert.equal((await state(open(device))).enabled, true);
  device.bootId = { supported: true, value: 'boot-2' };
  const later = open(device);
  assert.equal((await state(later)).enabled, false);
  assert.deepEqual(later.names(), ['enabledchange']);
});

test('startOnBoot true resumes after a reboot and registers everything again', async () => {
  const { device } = await tracking();
  device.bootId = { supported: true, value: 'boot-2' };
  const later = open(device);
  assert.equal((await state(later)).enabled, true);
  assert.equal(later.called('startPositions').length, 1);
  await later.locoray.setConfig({ startOnBoot: false });
  assert.equal((await state(open(device))).enabled, true, 'the new boot id was stored');
});

test('an engine without boot ids keeps tracking and says so once', async () => {
  const device = createFakeDevice({ bootId: { supported: false, reason: 'no module' } });
  await tracking({ device, config: { startOnBoot: false } });
  const later = open(device);
  assert.equal((await state(later)).enabled, true);
  await later.locoray.getState();
  assert.equal(later.engine.logs.filter((line) => line.level === 'info' && /startOnBoot/.test(line.message)).length, 1);
});

test('a failed read fails that call only and is retried', async () => {
  const { device } = await tracking();
  const later = open(device);
  later.engine.failNext('readState');
  await assert.rejects(later.locoray.getState(), /readState/);
  assert.equal((await state(later)).enabled, true);
});

test('a stored state from before late fixes were handled counts as damaged', async () => {
  const { device } = await tracking();
  const old = JSON.parse(device.state);
  delete old.tracking.motion.trail;
  delete old.tracking.motion.streamAt;
  device.state = JSON.stringify(old);
  const later = open(device);
  await later.go(500);
  assert.equal(device.delivery, null);
  await assert.rejects(later.locoray.getState(), hasCode('not-ready'));
});

for (const [name, content] of [
  ['unreadable', 'not json'],
  ['newer', JSON.stringify({ version: 99 })],
  ['incomplete', JSON.stringify({ version: 1, config: {} })],
]) {
  test(`${name} stored state counts as never configured and stops the OS registrations`, async () => {
    const { device } = await parked();
    device.state = content;
    const later = open(device);
    await later.go(500);
    assert.equal(later.engine.logs.filter((line) => line.level === 'error').length, 1);
    assert.deepEqual([device.delivery, device.session, device.activity, device.wakeAt], [null, null, false, null]);
    assert.deepEqual([device.regions.internal, later.events], [[], []]);
    await assert.rejects(later.locoray.getState(), hasCode('not-ready'));
    assert.equal((await later.locoray.ready({})).enabled, false);
  });
}

test('blocked tracking is restored by a later process', async () => {
  const app = await parked();
  const { device } = app;
  device.provider = { ...device.provider, enabled: false };
  await app.engine.emit({ type: 'provider', provider: device.provider });
  device.provider = { ...device.provider, enabled: true };
  const later = open(device, { headless: true });
  later.engine.positions.push({ ...later.fix(20), timestamp: device.wakeAt });
  await later.engine.fireWake();
  assert.deepEqual(later.names(), ['providerchange', 'location', 'motionchange']);
});

test('a provider that changed while the app was closed is reported on the next start', async () => {
  const { device } = await tracking();
  device.provider = { ...device.provider, precise: false };
  const later = open(device);
  await later.go(100);
  assert.deepEqual(later.names(), ['providerchange', 'location']);
});

test('repeated geofence states are not reported again after a restart', async () => {
  const app = await tracking();
  const inside = (target) => target.engine.emit({
    type: 'geofence', group: 'app', identifier: 'a', inside: true, timestamp: target.engine.now(),
  });
  await app.locoray.addGeofence({ identifier: 'a', latitude: 1, longitude: 1, radius: 100 });
  await inside(app);
  assert.deepEqual(app.names(), ['geofence']);
  const later = open(app.device);
  await inside(later);
  await later.locoray.ready({});
  await inside(later);
  assert.deepEqual(later.events, []);
});

test('the retry limit of a failing registration survives a restart', async () => {
  const app = await tracking();
  app.engine.failNext('startPositions');
  await app.locoray.changePace(false);
  const later = open(app.device);
  await later.go(1);
  assert.equal(later.called('startPositions').length, 0);
  await later.go(1, MINUTE);
  assert.equal(later.called('startPositions').length, 1);
});

test('a kill between registering the region and saving the state does not lose the next exit', async () => {
  const app = await tracking({ platform: 'ios' });
  const { setRegions, store } = app.engine;
  app.engine.setRegions = async (...args) => {
    await setRegions(...args);
    store.writeState = async () => { throw new Error('killed'); };
  };
  await app.go(160);
  const [region] = app.device.regions.internal;
  const later = open(app.device, { platform: 'ios', headless: true });
  later.engine.advance(HOUR);
  later.engine.positions.push(later.fix(900));
  await later.engine.emit({
    type: 'geofence', group: 'internal', identifier: region.identifier, inside: false, timestamp: later.engine.now(),
  });
  assert.deepEqual(later.names(), ['location']);
  assert.equal(later.device.regions.internal[0].longitude, later.fix(900).coords.longitude);
});

/** Tracking on the device, in a new process that cannot read the state until `heal`. */
async function unreadable() {
  const { device } = await tracking();
  const app = open(device);
  const { readState } = app.engine.store;
  app.engine.store.readState = async () => { throw new Error('disk image is malformed'); };
  return { ...app, heal: () => { app.engine.store.readState = readState; } };
}

test('stop stops the OS although the state cannot be read, and is remembered', async () => {
  const app = await unreadable();
  await assert.rejects(app.locoray.stop(), /malformed/);
  const { device } = app;
  assert.deepEqual([device.delivery, device.session, device.activity, device.wakeAt], [null, null, false, null]);
  for (let i = 0; i < 5; i += 1) await app.go(i * 100);
  assert.deepEqual([device.delivery, app.called('startPositions').length], [null, 0]);
  app.heal();
  await app.go(900);
  assert.deepEqual(await state(app), { enabled: false, isMoving: false });
  assert.deepEqual(app.events, [{ name: 'enabledchange', params: false }]);
  assert.deepEqual([device.delivery, app.rows().length], [null, 1]);
  assert.equal((await state(open(device))).enabled, false);
});

test('an OS stop that fails while the state cannot be read is tried again', async () => {
  const app = await unreadable();
  app.engine.failNext('stopPositions');
  await assert.rejects(app.locoray.stop(), /malformed/);
  assert.notEqual(app.device.delivery, null);
  await app.go(1, MINUTE);
  assert.equal(app.device.delivery, null);
});

test('a later start cancels the remembered stop and registers everything again', async () => {
  const app = await unreadable();
  await assert.rejects(app.locoray.stop(), /malformed/);
  app.heal();
  assert.equal((await app.locoray.start()).enabled, true);
  assert.deepEqual(app.events, []);
  assert.equal(app.device.delivery.pace, 'moving');
  assert.equal(app.device.activity, true);
});
