const { test } = require('node:test');
const assert = require('node:assert/strict');
const { open, tracking, parked, until, createFakeDevice, SECOND, MINUTE, HOUR } = require('./tracker-harness.cjs');

const TITLE = 'Locoray debug: ';
const site = { identifier: 'site-12', latitude: 0, longitude: 0, radius: 200 };
const granted = { enabled: true, authorization: 'always', precise: true };
const noServices = { ...granted, enabled: false };
const debug = { config: { debug: true } };

/** What the developer sees, without the prefix every title must have. */
const shown = (app) => app.called('notify').map(({ args: [{ title, text, replaces }] }) => {
  assert.ok(title.startsWith(TITLE), title);
  assert.ok(text.length > 0);
  return { title: title.slice(TITLE.length), text, replaces };
});
const titles = (app) => shown(app).map(({ title }) => title);
const asked = (app) => app.called('requestPermission').map(({ args: [kind] }) => kind);
const hang = () => new Promise(() => {});

/** One of everything that `debug` reports. */
async function journey(app) {
  await app.locoray.ready({ logLevel: 'off', ...app.config });
  await app.locoray.addGeofence(site);
  await app.locoray.start();
  await app.go(0);
  await app.engine.emit({ type: 'geofence', group: 'app', identifier: 'site-12', inside: true, timestamp: app.engine.now() });
  await app.locoray.changePace(false);
  await app.engine.emit({ type: 'provider', provider: noServices });
  await app.engine.emit({ type: 'provider', provider: granted });
  await app.engine.emit({ type: 'error', source: 'position', message: 'no signal' });
  await app.locoray.stop();
}

test('debug is off by default: no notification and no extra permission', async () => {
  const app = open();
  await journey(app);
  await app.locoray.requestPermission('notifications');
  assert.deepEqual(app.called('notify'), []);
  assert.deepEqual(asked(app), ['motion', 'notifications']);
});

test('true needs a development build, always does not', async () => {
  for (const [value, isDevelopment, expected] of [
    [true, true, true], [true, false, false], ['always', true, true], ['always', false, true], [false, true, false],
  ]) {
    const app = open(undefined, { isDevelopment });
    app.config = { debug: value };
    await journey(app);
    assert.equal(shown(app).length > 0, expected, `${value}, development ${isDevelopment}`);
    assert.equal(asked(app).includes('debugNotifications'), expected);
  }
});

test('debug is part of the state, and setConfig switches it', async () => {
  const app = await tracking();
  assert.equal((await app.locoray.getState()).debug, false);
  assert.equal((await app.locoray.setConfig({ debug: 'always' })).debug, 'always');
  await app.go(100);
  assert.equal(shown(app).length, 1);
  await app.locoray.setConfig({ debug: false });
  await app.go(200);
  assert.equal(shown(app).length, 1);
});

test('tracking on and off', async () => {
  const app = open();
  await app.locoray.ready({ debug: true });
  await app.locoray.start();
  await app.locoray.stop();
  assert.deepEqual(titles(app), ['tracking on', 'tracking off']);
});

test('moving and stationary', async () => {
  const app = await tracking(debug);
  await app.locoray.changePace(false);
  await app.locoray.changePace(true);
  assert.deepEqual(titles(app).filter((title) => !title.startsWith('position')), ['stationary', 'moving']);
});

test('a heartbeat', async () => {
  const app = await parked(debug);
  app.engine.positions.push(app.fix(0, { ago: -15 * MINUTE }));
  await app.engine.fireWake();
  assert.ok(titles(app).includes('heartbeat'), String(titles(app)));
});

test('geofence crossings with their identifier', async () => {
  const app = await tracking(debug);
  await app.locoray.addGeofence(site);
  for (const inside of [true, false]) {
    await app.engine.emit({ type: 'geofence', group: 'app', identifier: 'site-12', inside, timestamp: app.engine.now() });
  }
  assert.deepEqual(shown(app).map(({ title, text }) => [title, text]), [['geofence ENTER', 'site-12'], ['geofence EXIT', 'site-12']]);
});

test('provider changes, and tracking blocked and resumed', async () => {
  const app = await tracking(debug);
  await app.engine.emit({ type: 'provider', provider: noServices });
  await app.engine.emit({ type: 'provider', provider: { ...granted, authorization: 'whenInUse', precise: false } });
  const all = shown(app);
  assert.deepEqual(all.map(({ title }) => title).sort(),
    ['location access changed', 'location access changed', 'tracking blocked', 'tracking resumed']);
  const [off, on] = all.filter(({ title }) => title === 'location access changed').map(({ text }) => text);
  assert.match(off, /services off/i);
  assert.match(on, /services on.*whenInUse.*approximate/i);
});

test('a start without location services says that it is blocked', async () => {
  const app = open(createFakeDevice({ provider: noServices }));
  await app.locoray.ready({ debug: true });
  await app.locoray.start();
  assert.deepEqual(titles(app), ['tracking on', 'tracking blocked']);
});

test('recorded positions share one notification with count, accuracy and time, without coordinates', async () => {
  const app = await tracking(debug);
  await app.go(100, SECOND, { accuracy: 8.4 });
  await app.go(200, SECOND, { accuracy: null });
  const [first, second] = shown(app);
  assert.equal(shown(app).length, 2);
  assert.equal(typeof first.replaces, 'string');
  assert.equal(first.replaces, second.replaces);
  assert.deepEqual([first.title, second.title], ['position 2', 'position 3']);
  assert.match(first.text, /^±8 m, \d\d:\d\d:\d\d$/);
  assert.match(second.text, /^accuracy unknown, \d\d:\d\d:\d\d$/);
  await app.go(201);
  assert.equal(shown(app).length, 2, 'a position that is not recorded is not shown');
});

test('only positions are replaced', async () => {
  const app = open();
  app.config = { debug: true };
  await journey(app);
  for (const { title, replaces } of shown(app)) assert.equal(replaces === null, !title.startsWith('position'), title);
});

test('errors are shown whatever the log level, and a repeated one at most every ten minutes', async () => {
  const app = await tracking({ config: { debug: true, logLevel: 'off' } });
  const fail = (message) => app.engine.emit({ type: 'error', source: 'activity', message });
  await fail('broken');
  await fail('broken');
  await fail('something else');
  const errors = () => shown(app).filter(({ title }) => title === 'error').map(({ text }) => text);
  assert.equal(errors().length, 2);
  assert.match(errors()[0], /broken/);
  assert.match(errors()[1], /something else/);
  assert.deepEqual(app.engine.logs, []);
  app.engine.advance(10 * MINUTE);
  await fail('broken');
  assert.equal(errors().length, 3);
});

test('shown without any listener or background handler', async () => {
  const { engine, device } = await tracking(debug);
  const { createLocoray } = require('../build/src/tracker.js');
  const { createFakeEngine, fakePosition } = require('../build/src/testing/fake-engine.js');
  const next = createFakeEngine({ device });
  createLocoray(next);
  next.advance(SECOND);
  await next.emit({ type: 'position', position: fakePosition(0, 0.01, engine.now()) });
  assert.equal(next.calls.filter(({ name }) => name === 'notify').length, 1);
});

test('a throwing listener or handler changes nothing, and its error is shown', async () => {
  for (const headless of [false, true]) {
    const app = await tracking({ ...debug, headless });
    if (headless) app.locoray.defineBackgroundTask(async () => { throw new Error('app bug'); });
    else app.locoray.onLocation(() => { throw new Error('app bug'); });
    await app.go(100);
    assert.deepEqual(titles(app).sort(), ['error', 'position 2']);
    assert.match(shown(app).find(({ title }) => title === 'error').text, /app bug/);
  }
});

test('a hanging handler does not hold back notifications', async () => {
  const app = await tracking({ ...debug, headless: true });
  app.locoray.defineBackgroundTask(hang);
  void app.go(100);
  await until(() => shown(app).length === 1);
  void app.go(200);
  await until(() => shown(app).length === 2);
  assert.equal(app.rows().length, 3);
});

test('the location is stored before its notification, and the notification precedes app code', async () => {
  const app = await tracking(debug);
  let before;
  app.locoray.onLocation(() => { before ??= app.engine.calls.map(({ name }) => name); });
  await app.go(100);
  assert.ok(before.includes('notify'));
  assert.ok(before.indexOf('store.insertLocation') < before.indexOf('notify'));
});

test('a rejected or throwing notification is logged once and causes no other', async () => {
  for (const notify of [async () => { throw new Error('not allowed'); }, () => { throw new Error('not allowed'); }]) {
    const app = await tracking({ config: { debug: true, logLevel: 'error' } });
    let tries = 0;
    app.engine.notify = () => { tries += 1; return notify(); };
    await app.go(100);
    await app.go(200);
    assert.equal(tries, 2);
    assert.equal(app.engine.logs.length, 1);
    assert.match(app.engine.logs[0].message, /notification.*not allowed/);
    assert.equal(app.rows().length, 3);
    assert.deepEqual(app.names(), ['location', 'location']);
  }
});

test('an event stays open until its notification is posted', async () => {
  const app = await tracking(debug);
  let post;
  app.engine.notify = () => new Promise((resolve) => { post = resolve; });
  let done = false;
  const event = app.go(100).then(() => { done = true; });
  await until(() => post !== undefined && app.names().length === 1);
  for (let turns = 0; turns < 20; turns += 1) await new Promise(setImmediate);
  assert.equal(done, false);
  post();
  await event;
});

test('a hanging notification delays no command, no storing and no later event', async () => {
  const app = await tracking(debug);
  const { notify } = app.engine;
  app.engine.notify = hang;
  void app.go(100);
  await until(() => app.names().length === 1);
  app.engine.notify = notify;
  await app.go(200);
  await app.locoray.changePace(false);
  assert.equal(app.rows().length, 4);
  assert.deepEqual(app.names(), ['location', 'location', 'location', 'motionchange']);
});

test('a cold start in the background goes on showing them', async () => {
  const first = await tracking({ config: { debug: 'always' } });
  const app = open(first.device, { headless: true, isDevelopment: false });
  await app.go(100, MINUTE);
  assert.deepEqual(titles(app), ['position 1']);
  assert.deepEqual(asked(app), [], 'nobody is asked for a permission in the background');
});

test('a cold start that ends tracking says so', async () => {
  const first = await tracking({ config: { debug: true, stopOnTerminate: true } });
  const app = open(first.device, { headless: true });
  await app.go(100, HOUR);
  assert.deepEqual(titles(app), ['tracking off']);
});

test('state stored before the option existed still loads, with debug off', async () => {
  const { device } = await tracking();
  const state = JSON.parse(device.state);
  delete state.config.debug;
  device.state = JSON.stringify(state);
  const app = open(device);
  const now = await app.locoray.getState();
  assert.equal(now.debug, false);
  assert.equal(now.enabled, true);
  assert.deepEqual(app.engine.logs, []);
});

test('start asks after motion, outside the lane, also when tracking is already on', async () => {
  const app = open();
  await app.locoray.ready({ debug: true });
  const { requestPermission } = app.engine;
  let answer;
  app.engine.requestPermission = async (kind) => {
    await requestPermission(kind);
    if (kind === 'debugNotifications') await new Promise((resolve) => { answer = resolve; });
  };
  const start = app.locoray.start();
  await until(() => answer !== undefined);
  assert.deepEqual(asked(app), ['motion', 'debugNotifications']);
  assert.equal((await app.locoray.getState()).enabled, false);
  answer();
  assert.equal((await start).enabled, true);

  app.forget();
  answer = undefined;
  const again = app.locoray.start();
  await until(() => answer !== undefined);
  await app.locoray.stop();
  answer();
  assert.equal((await again).enabled, false, 'a stop during the question wins');
  assert.deepEqual(asked(app), ['debugNotifications']);
});

test('a failed permission request does not fail start', async () => {
  const app = open();
  await app.locoray.ready({ debug: true });
  const { requestPermission } = app.engine;
  app.engine.requestPermission = async (kind) => {
    await requestPermission(kind);
    if (kind === 'debugNotifications') throw new Error('no dialog');
  };
  assert.equal((await app.locoray.start()).enabled, true);
});

test('requestPermission(notifications) asks for debug notifications while debug is active', async () => {
  const app = open();
  await app.locoray.ready({ debug: true });
  await app.locoray.requestPermission('notifications');
  assert.deepEqual(asked(app), ['debugNotifications']);
  const release = open(undefined, { isDevelopment: false });
  await release.locoray.ready({ debug: true });
  await release.locoray.requestPermission('notifications');
  assert.deepEqual(asked(release), ['notifications']);
});
