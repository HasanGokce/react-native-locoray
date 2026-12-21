const { test } = require('node:test');
const assert = require('node:assert/strict');
const { open, tracking, parked, hasCode, createFakeDevice, until, SECOND, MINUTE } = require('./tracker-harness.cjs');

async function stopped() {
  const app = open();
  await app.locoray.ready({});
  app.forget();
  return app;
}

test('invalid options are refused', async () => {
  const { locoray } = await tracking();
  class Thing {}
  const circular = {};
  circular.self = circular;
  for (const options of [
    null, 5, { samples: 0 }, { samples: 11 }, { samples: 1.5 }, { timeout: 0 }, { timeout: 301 }, { timeout: NaN },
    { maximumAge: -1 }, { persist: 'yes' }, { extras: [] }, { extras: null }, { extras: new Thing() }, { extras: circular },
  ]) {
    await assert.rejects(locoray.getCurrentPosition(options), hasCode('invalid-argument'), String(Object.keys(options ?? {})));
  }
});

test('a missing permission or location service is reported as such', async () => {
  const { locoray, device } = await stopped();
  device.provider = { enabled: true, authorization: 'denied', precise: true };
  await assert.rejects(locoray.getCurrentPosition(), hasCode('permission-denied'));
  device.provider = { enabled: false, authorization: 'always', precise: true };
  await assert.rejects(locoray.getCurrentPosition(), hasCode('position-unavailable'));
});

test('while tracking the position is stored, emitted and becomes the baseline', async () => {
  const app = await tracking();
  app.engine.advance(SECOND);
  app.engine.positions.push(app.fix(30));
  const extras = { reason: 'check-in', nested: { a: 1 } };
  const location = await app.locoray.getCurrentPosition({ extras });
  assert.deepEqual([location.event, location.extras, location.isMoving], [null, extras, true]);
  assert.equal(Math.round(location.odometer), 30);
  assert.deepEqual(app.events, [{ name: 'location', params: location }]);
  assert.deepEqual(app.rows().at(-1), location);
  await app.go(60);
  assert.equal(app.rows().length, 2, '30 m from the baseline');
  await app.go(90);
  assert.equal(Math.round(await app.locoray.getOdometer()), 90);
});

test('while stationary it leaves the baseline, the odometer and the motion state alone', async () => {
  const app = await parked();
  app.engine.positions.push(app.fix(900));
  const location = await app.locoray.getCurrentPosition();
  assert.deepEqual([location.isMoving, location.odometer], [false, 0]);
  assert.deepEqual(app.names(), ['location']);
  assert.equal((await app.locoray.getState()).isMoving, false);
});

test('persist false, or tracking off, stores and emits nothing', async () => {
  const app = await tracking();
  app.engine.positions.push(app.fix(500));
  await app.locoray.getCurrentPosition({ persist: false });
  assert.deepEqual([app.events, app.rows().length, await app.locoray.getOdometer()], [[], 1, 0]);

  const off = await stopped();
  off.engine.positions.push(off.fix(1));
  assert.equal((await off.locoray.getCurrentPosition()).isMoving, false);
  assert.equal(off.rows().length, 0);
  off.engine.positions.push(off.fix(2));
  await off.locoray.getCurrentPosition({ persist: true });
  assert.deepEqual([off.rows().length, off.names()], [1, ['location']]);
});

test('the most accurate of several samples wins, and no accuracy is the worst', async () => {
  const app = await stopped();
  app.engine.positions.push(
    app.fix(1, { accuracy: null }), app.fix(2, { accuracy: 30 }), new Error('no signal'),
    app.fix(2, { accuracy: 30 }), app.fix(3, { accuracy: 8 }),
  );
  const location = await app.locoray.getCurrentPosition({ samples: 3, maximumAge: 2000, timeout: 20 });
  assert.equal(app.east(location), 3);
  const requests = app.called('getPosition').map((call) => call.args[0]);
  assert.deepEqual(requests.map((request) => request.maximumAgeMs), [2000, 0, 0, 0, 0]);
  assert.equal(requests[0].timeoutMs, 20 * SECOND);
});

test('all samples share one deadline, after which the best so far is returned', async () => {
  const app = await stopped();
  const waits = [];
  app.engine.getPosition = async ({ timeoutMs }) => {
    waits.push(timeoutMs);
    app.engine.advance(8 * SECOND);
    return app.fix(waits.length, { accuracy: waits.length });
  };
  const location = await app.locoray.getCurrentPosition({ samples: 5, timeout: 20 });
  assert.deepEqual(waits, [20 * SECOND, 12 * SECOND, 4 * SECOND]);
  assert.equal(app.east(location), 1);
});

test('old fixes do not count, and the number of attempts is limited', async () => {
  const app = await stopped();
  app.engine.positions.push(app.fix(1, { ago: MINUTE }), app.fix(2, { ago: 4 * SECOND }));
  assert.equal(app.east(await app.locoray.getCurrentPosition()), 2);
  app.forget();
  await assert.rejects(app.locoray.getCurrentPosition({ samples: 2 }), hasCode('position-unavailable'));
  assert.equal(app.called('getPosition').length, 6);
  app.engine.positions.push(app.fix(1, { ago: MINUTE }));
  assert.equal(app.east(await app.locoray.getCurrentPosition({ maximumAge: MINUTE })), 1);
});

test('sampling does not hold up other calls, and a failed insert rejects', async () => {
  const app = await tracking();
  let answer;
  app.engine.getPosition = () => new Promise((resolve) => { answer = resolve; });
  const pending = app.locoray.getCurrentPosition();
  await until(() => answer);
  assert.equal(await app.locoray.getCount(), 1);
  app.engine.failNext('insertLocation');
  answer(app.fix(10));
  await assert.rejects(pending, /insertLocation/);
  assert.deepEqual(app.events, []);
});

test('it works from a cold start without ready()', async () => {
  const { device } = await tracking({ device: createFakeDevice() });
  const app = open(device);
  app.engine.positions.push(app.fix(3));
  assert.equal(app.east(await app.locoray.getCurrentPosition()), 3);
});
