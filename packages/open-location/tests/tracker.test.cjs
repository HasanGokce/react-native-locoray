const { test } = require('node:test');
const assert = require('node:assert/strict');
const { open, tracking, parked, hasCode, createFakeDevice, until, SECOND, MINUTE } = require('./tracker-harness.cjs');

const denied = { enabled: true, authorization: 'denied', precise: true };
const allowed = { enabled: true, authorization: 'always', precise: true };
const site = { identifier: 'site', latitude: 1, longitude: 1, radius: 200 };

test('the event handler is set while createLocoray runs, before anything else', () => {
  const { engine } = open();
  assert.deepEqual(engine.calls.map((call) => call.name), ['setEventHandler']);
});

test('methods reject with not-ready before the first ready(), device methods do not', async () => {
  const { locoray } = open();
  const calls = [
    () => locoray.setConfig({}), () => locoray.start(), () => locoray.stop(), () => locoray.getState(),
    () => locoray.getCurrentPosition(), () => locoray.changePace(true), () => locoray.getLocations(),
    () => locoray.getCount(), () => locoray.destroyLocation('x'), () => locoray.destroyLocations(),
    () => locoray.getOdometer(), () => locoray.resetOdometer(), () => locoray.addGeofence(site),
    () => locoray.addGeofences([site]), () => locoray.removeGeofence('site'), () => locoray.removeGeofences(),
    () => locoray.getGeofences(),
  ];
  for (const call of calls) await assert.rejects(call, hasCode('not-ready'), String(call));
  assert.deepEqual(await locoray.getProviderState(), allowed);
  assert.equal(await locoray.isPowerSaveMode(), false);
  assert.equal(await locoray.isIgnoringBatteryOptimizations(), true);
  await locoray.openBatterySettings();
  await locoray.requestPermission('location');
});

test('ready returns the documented state and nothing internal', async () => {
  const { locoray, events } = open();
  assert.deepEqual(await locoray.ready({ distanceFilter: 20 }), {
    desiredAccuracy: 'high', distanceFilter: 20, stopTimeout: 5, stationaryRadius: 150,
    heartbeatInterval: 900, preventSuspend: false, stopOnTerminate: false, startOnBoot: true,
    maxRecords: 1000, maxDaysToPersist: 3, logLevel: 'off', debug: false, enabled: false, isMoving: false, odometer: 0,
  });
  assert.deepEqual(events, []);
});

test('ready replaces the config, setConfig merges it, and an invalid one changes nothing', async () => {
  const { locoray } = open();
  await locoray.ready({ distanceFilter: 20, stopTimeout: 9 });
  await locoray.setConfig({ distanceFilter: 30 });
  await assert.rejects(locoray.setConfig({ distanceFilter: -1 }), hasCode('invalid-argument'));
  await assert.rejects(locoray.ready({ nonsense: 1 }), hasCode('invalid-argument'));
  const merged = await locoray.getState();
  assert.deepEqual([merged.distanceFilter, merged.stopTimeout], [30, 9]);
  const replaced = await locoray.ready({});
  assert.deepEqual([replaced.distanceFilter, replaced.stopTimeout], [50, 5]);
});

test('a returned state does not share objects with the stored config', async () => {
  const { locoray } = open();
  const state = await locoray.ready({ notification: { title: 'a', text: 'b' } });
  state.notification.title = 'changed';
  assert.equal((await locoray.getState()).notification.title, 'a');
});

test('start registers with the OS, asks for motion and reports enabledchange', async () => {
  const { locoray, device, events, called } = open();
  await locoray.ready({ notification: { title: 'a', text: 'b' } });
  const state = await locoray.start();
  assert.deepEqual([state.enabled, state.isMoving], [true, true]);
  assert.deepEqual(events, [{ name: 'enabledchange', params: true }]);
  assert.deepEqual(called('requestPermission').map((call) => call.args), [['motion']]);
  assert.deepEqual(device.session, { notification: { title: 'a', text: 'b' }, stopOnTerminate: false });
  assert.deepEqual(device.delivery, { pace: 'moving', accuracy: 'high', keepAwake: false });
  assert.equal(device.activity, true);
  assert.equal(device.wakeAt, device.now + 5 * MINUTE);
});

test('start while on gives no event but tries the session again', async () => {
  const app = await tracking();
  await app.locoray.start();
  assert.deepEqual(app.events, []);
  assert.equal(app.called('startSession').length, 1);
  assert.equal(app.called('startPositions').length, 0);
  app.engine.failNext('startSession');
  assert.equal((await app.locoray.start()).enabled, true);
});

for (const authorization of ['denied', 'notDetermined']) {
  test(`start rejects while the location permission is ${authorization}`, async () => {
    const { locoray, device, events, called } = open(createFakeDevice({ provider: { ...denied, authorization } }));
    await locoray.ready({});
    await assert.rejects(locoray.start(), hasCode('permission-denied'));
    assert.equal((await locoray.getState()).enabled, false);
    assert.deepEqual([device.session, device.delivery, events], [null, null, []]);
    assert.equal(called('requestPermission').length, 0);
  });
}

test('start works without the motion permission, activity updates or regions', async () => {
  const { locoray, engine } = open();
  await locoray.ready({});
  await locoray.addGeofence(site);
  engine.failNext('requestPermission');
  engine.failNext('startActivity');
  engine.failNext('setRegions');
  assert.equal((await locoray.start()).enabled, true);
});

for (const operation of ['startSession', 'startPositions']) {
  test(`start undoes everything when ${operation} fails`, async () => {
    const { locoray, engine, device, events } = open();
    await locoray.ready({});
    await locoray.addGeofence(site);
    engine.failNext(operation, new Error('no service'));
    await assert.rejects(locoray.start(), /no service/);
    assert.equal((await locoray.getState()).enabled, false);
    assert.deepEqual([device.session, device.delivery, device.activity, device.wakeAt], [null, null, false, null]);
    assert.deepEqual(device.regions, { app: [], internal: [] });
    assert.deepEqual(events, []);
    assert.equal((await locoray.start()).enabled, true);
  });
}

test('start with location services off is on but blocked', async () => {
  const { locoray, device } = open(createFakeDevice({ provider: { ...allowed, enabled: false } }));
  await locoray.ready({});
  assert.equal((await locoray.start()).enabled, true);
  assert.notEqual(device.session, null);
  assert.equal(device.delivery, null);
  assert.equal(device.wakeAt, device.now + 15 * MINUTE);
});

test('stop turns everything off, reports once and keeps geofences, queue and odometer', async () => {
  const app = await tracking();
  await app.go(100);
  await app.locoray.addGeofence(site);
  app.take();
  const state = await app.locoray.stop();
  assert.deepEqual([state.enabled, state.isMoving], [false, false]);
  assert.deepEqual(app.take(), [{ name: 'enabledchange', params: false }]);
  const { device } = app;
  assert.deepEqual([device.session, device.delivery, device.activity, device.wakeAt], [null, null, false, null]);
  assert.deepEqual(device.regions, { app: [], internal: [] });
  assert.equal(Math.round(await app.locoray.getOdometer()), 100);
  assert.equal(await app.locoray.getCount(), 2);
  assert.equal((await app.locoray.getGeofences()).length, 1);
  await app.locoray.stop();
  assert.deepEqual(app.events, []);
});

test('stop attempts every OS stop even when some fail, and retries the failed one later', async () => {
  const app = await tracking();
  app.engine.failNext('stopPositions');
  app.engine.failNext('stopSession');
  assert.equal((await app.locoray.stop()).enabled, false);
  assert.deepEqual([app.device.activity, app.device.wakeAt], [false, null]);
  assert.notEqual(app.device.delivery, null);
  await app.go(500);
  assert.notEqual(app.device.delivery, null, 'not within a minute');
  await app.go(600, MINUTE);
  assert.deepEqual([app.device.delivery, app.device.session], [null, null]);
  assert.equal(app.rows().length, 1, 'nothing is recorded while off');
  assert.deepEqual(app.names(), ['enabledchange']);
});

test('events that arrive while off are not recorded and cause at most one stop a minute', async () => {
  const { locoray, go, called, rows, engine } = open();
  await locoray.ready({});
  for (let i = 0; i < 20; i += 1) await go(i * 100);
  assert.equal(called('stopPositions').length, 1);
  await go(0, MINUTE);
  assert.equal(called('stopPositions').length, 2);
  await engine.emit({ type: 'activity', activity: { type: 'walking', confidence: 90 }, timestamp: engine.now() });
  await engine.emit({ type: 'geofence', group: 'app', identifier: 'x', inside: true, timestamp: engine.now() });
  assert.deepEqual([called('stopActivity').length, called('setRegions').length, rows().length], [1, 1, 0]);
});

test('commands reject when their own state write fails, and change nothing', async () => {
  const { locoray, engine, device, events } = open();
  engine.failNext('writeState');
  await assert.rejects(locoray.ready({}), /writeState/);
  await assert.rejects(locoray.getState(), hasCode('not-ready'));
  await locoray.ready({});

  engine.failNext('writeState');
  await assert.rejects(locoray.setConfig({ distanceFilter: 99 }), /writeState/);
  assert.equal((await locoray.getState()).distanceFilter, 50);

  engine.failNext('writeState');
  await assert.rejects(locoray.start(), /writeState/);
  assert.equal((await locoray.getState()).enabled, false);
  assert.deepEqual([device.session, device.delivery, events], [null, null, []]);

  engine.failNext('writeState');
  await assert.rejects(locoray.addGeofence(site), /writeState/);
  assert.deepEqual(await locoray.getGeofences(), []);

  await locoray.start();
  engine.failNext('writeState');
  await assert.rejects(locoray.stop(), /writeState/);
  assert.equal((await locoray.getState()).enabled, false);
  assert.equal(device.delivery, null);
  assert.equal((await open(device).locoray.getState()).enabled, false, 'saved by a later step');
});

test('setConfig applies at once while tracking', async () => {
  const app = await parked({ platform: 'ios' });
  const { locoray, device } = app;
  const beat = device.wakeAt;
  await locoray.setConfig({
    notification: { title: 'new', text: 'text' }, desiredAccuracy: 'balanced', preventSuspend: true,
    stationaryRadius: 300, heartbeatInterval: 600,
  });
  assert.equal(device.session.notification.title, 'new');
  assert.deepEqual(device.delivery, { pace: 'stationary', accuracy: 'balanced', keepAwake: true });
  assert.equal(device.regions.internal[0].radius, 300);
  assert.equal(device.wakeAt, beat - 300 * SECOND);
});

test('setConfig applies the new retention at once', async () => {
  const app = await tracking();
  await app.go(100);
  await app.go(200);
  await app.locoray.setConfig({ maxRecords: 1 });
  assert.deepEqual(app.rows().map(app.east), [200]);
});

test('setConfig succeeds when the session update fails, which is tried again after a minute', async () => {
  const app = await tracking();
  app.engine.failNext('startSession');
  await app.locoray.setConfig({ notification: { title: 'new', text: 'text' } });
  assert.equal(app.engine.logs.some((line) => line.level === 'error'), true);
  await app.go(1);
  assert.equal(app.called('startSession').length, 1);
  await app.go(2, MINUTE);
  assert.equal(app.device.session.notification.title, 'new');
});

test('start, stop, start issued together ends on; start, stop ends off', async () => {
  const first = open();
  await first.locoray.ready({});
  await Promise.all([first.locoray.start(), first.locoray.stop(), first.locoray.start()]);
  assert.equal((await first.locoray.getState()).enabled, true);
  assert.notEqual(first.device.delivery, null);
  await Promise.all([first.locoray.stop(), first.locoray.start(), first.locoray.stop()]);
  assert.equal((await first.locoray.getState()).enabled, false);
  assert.equal(first.device.delivery, null);
});

test('the permission dialog of start does not hold up other calls', async () => {
  const { locoray, engine } = open();
  await locoray.ready({});
  let close;
  engine.requestPermission = () => new Promise((resolve) => { close = resolve; });
  const starting = locoray.start();
  await until(() => close);
  assert.equal((await locoray.getState()).enabled, false);
  close();
  assert.equal((await starting).enabled, true);
});

test('positions that arrive during a pending command are handled in order', async () => {
  const app = await tracking();
  const { engine, locoray, fix } = app;
  engine.advance(SECOND);
  const work = [
    engine.emit({ type: 'position', position: fix(100) }), locoray.setConfig({ distanceFilter: 500 }),
    engine.emit({ type: 'position', position: fix(200, { ago: -1 }) }), locoray.stop(),
    engine.emit({ type: 'position', position: fix(900, { ago: -2 }) }),
  ];
  await Promise.all(work);
  assert.deepEqual(app.rows().map(app.east), [0, 100]);
});

test('changePace needs a boolean and tracking that is on and not blocked', async () => {
  const { locoray, engine } = open();
  await locoray.ready({});
  await assert.rejects(locoray.changePace(true), hasCode('not-tracking'));
  await locoray.start();
  await assert.rejects(locoray.changePace('yes'), hasCode('invalid-argument'));
  await engine.emit({ type: 'provider', provider: denied });
  await assert.rejects(locoray.changePace(true), hasCode('not-tracking'));
});

test('geofences are kept while off, monitored while on, and unregistered on stop', async () => {
  const { locoray, device } = open();
  await locoray.ready({});
  await locoray.addGeofence(site);
  assert.deepEqual(device.regions.app, []);
  await locoray.start();
  assert.deepEqual(device.regions.app, [site]);
  await locoray.addGeofences([{ ...site, identifier: 'b' }, { ...site, identifier: 'c' }]);
  await locoray.removeGeofence('site');
  assert.deepEqual(device.regions.app.map((region) => region.identifier), ['b', 'c']);
  assert.deepEqual(await locoray.getGeofences(), ['b', 'c'].map((identifier) => (
    { ...site, identifier, notifyOnEntry: true, notifyOnExit: true })));
  await locoray.removeGeofences();
  assert.deepEqual(device.regions.app, []);
});

test('a failed registration makes addGeofence reject and restores the previous list', async () => {
  const { locoray, engine, device } = open();
  await locoray.ready({});
  await locoray.start();
  await locoray.addGeofence(site);
  engine.failNext('setRegions', new Error('too many'));
  await assert.rejects(locoray.addGeofence({ ...site, identifier: 'b' }), /too many/);
  assert.deepEqual((await locoray.getGeofences()).map((g) => g.identifier), ['site']);
  assert.deepEqual(device.regions.app.map((g) => g.identifier), ['site']);
  await locoray.addGeofence({ ...site, identifier: 'b' });
  await assert.rejects(locoray.addGeofence({ ...site, radius: 0 }), hasCode('invalid-argument'));
  assert.equal(device.regions.app.length, 2);
});

test('the odometer and the queue are read and reset through the API', async () => {
  const app = await tracking();
  await app.go(100);
  await app.go(200);
  const { locoray } = app;
  assert.equal(Math.round(await locoray.getOdometer()), 200);
  const [newest] = await locoray.getLocations({ limit: 1 });
  assert.equal(app.east(newest), 200);
  await locoray.destroyLocation(newest.uuid);
  assert.equal(await locoray.getCount(), 2);
  await locoray.destroyLocations();
  assert.equal(await locoray.getCount(), 0);
  await locoray.resetOdometer();
  await app.go(300);
  assert.equal(Math.round(await locoray.getOdometer()), 100, 'the baseline stays');
  await assert.rejects(locoray.getLocations({ limit: 0 }), hasCode('invalid-argument'));
});

test('unsupported device features reject with the reason', async () => {
  const no = { supported: false, reason: 'not in this build' };
  const { locoray, engine } = open(createFakeDevice({ powerSave: no, ignoringBatteryOptimizations: no }));
  engine.openBatterySettings = async () => no;
  for (const method of ['isPowerSaveMode', 'isIgnoringBatteryOptimizations', 'openBatterySettings']) {
    await assert.rejects(locoray[method](), (error) => hasCode('unsupported')(error) && /not in this build/.test(error.message));
  }
});

test('requestPermission passes the rationale and then reports a changed provider', async () => {
  const app = open(createFakeDevice({ provider: { ...allowed, authorization: 'notDetermined' } }));
  const rationale = { title: 't', message: 'm', positiveAction: 'y', negativeAction: 'n' };
  await app.locoray.ready({ backgroundPermissionRationale: rationale });
  app.device.provider = allowed;
  await app.locoray.requestPermission('backgroundLocation');
  assert.deepEqual(app.called('requestPermission')[0].args, ['backgroundLocation', rationale]);
  assert.deepEqual(app.events, [{ name: 'providerchange', params: allowed }]);
  await app.locoray.requestPermission('location');
  assert.deepEqual(app.called('requestPermission')[1].args, ['location']);
  await assert.rejects(app.locoray.requestPermission('motion'), hasCode('invalid-argument'));
});

test('logging respects logLevel and never contains coordinates', async () => {
  const quiet = await tracking({ config: { logLevel: 'off' } });
  quiet.engine.failNext('insertLocation');
  await quiet.go(100);
  assert.deepEqual(quiet.engine.logs, []);
  const errors = await tracking({ config: { logLevel: 'error' } });
  errors.engine.failNext('insertLocation');
  await errors.go(100);
  await errors.go(200);
  await errors.locoray.stop();
  assert.deepEqual(errors.engine.logs.map((line) => line.level), ['error']);
  const loud = await tracking();
  await loud.go(100);
  await loud.locoray.changePace(false);
  assert.equal(loud.engine.logs.length > 0, true);
  const [{ coords }] = loud.rows().slice(-1);
  for (const { message } of loud.engine.logs) assert.equal(message.includes(String(coords.longitude).slice(0, 6)), false);
});

test('an identifier that is too long for Android is refused and does not spoil the others', async () => {
  const { locoray, device } = open();
  await locoray.ready({});
  await locoray.addGeofence(site);
  await assert.rejects(locoray.addGeofence({ ...site, identifier: 'x'.repeat(90) }), hasCode('invalid-argument'));
  await locoray.start();
  assert.deepEqual(device.regions.app, [site]);
});
