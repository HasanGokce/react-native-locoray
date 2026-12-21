const { createFakeEngine, createFakeDevice, fakePosition } = require('../build/src/testing/fake-engine.js');
const { createLocoray } = require('../build/src/tracker.js');

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const METRES_PER_DEGREE = (6_371_008.8 * Math.PI) / 180;

const LISTENERS = {
  location: 'onLocation', motionchange: 'onMotionChange', activitychange: 'onActivityChange',
  providerchange: 'onProviderChange', heartbeat: 'onHeartbeat', geofence: 'onGeofence',
  enabledchange: 'onEnabledChange', powersavechange: 'onPowerSaveChange',
};

/**
 * One JavaScript context on a device. Calling it again with the same device is a cold start.
 * `headless`: no listeners, only the background task, like an app that was closed.
 */
function open(device = createFakeDevice(), { platform = 'android', headless = false, isDevelopment } = {}) {
  const engine = createFakeEngine({ platform, device, isDevelopment });
  const locoray = createLocoray(engine);
  const events = [];
  if (headless) locoray.defineBackgroundTask(async (event) => { events.push(event); });
  else {
    for (const [name, method] of Object.entries(LISTENERS)) {
      locoray[method]((params) => { events.push({ name, params }); });
    }
  }
  /** A fix `east` metres from the origin. */
  const fix = (east, { ago = 0, ...coords } = {}) =>
    fakePosition(0, east / METRES_PER_DEGREE, engine.now() - ago, coords);
  return {
    engine, locoray, events, device, fix,
    /** Time passes, then the OS reports a position. */
    async go(east, milliseconds = SECOND, coords = {}) {
      engine.advance(milliseconds);
      await engine.emit({ type: 'position', position: fix(east, coords) });
    },
    names: () => events.map((event) => event.name),
    /** Returns the events so far and forgets them. */
    take: () => events.splice(0),
    called: (name) => engine.calls.filter((call) => call.name === name),
    forget: () => { engine.calls.length = 0; engine.logs.length = 0; events.length = 0; },
    rows: () => device.rows.map((row) => JSON.parse(row)),
    east: (location) => Math.round(location.coords.longitude * METRES_PER_DEGREE),
  };
}

/** Tracking, moving, with a first fix recorded at the origin. */
async function tracking(options = {}) {
  const { config = {}, device, ...rest } = options;
  const app = open(device, rest);
  await app.locoray.ready({ logLevel: 'verbose', ...config });
  await app.locoray.start();
  await app.go(0);
  app.forget();
  return app;
}

/** Tracking, stationary at the origin. */
async function parked(options = {}) {
  const app = await tracking(options);
  await app.locoray.changePace(false);
  app.forget();
  return app;
}

const hasCode = (code) => (error) => error.name === 'LocorayError' && error.code === code;

/** Lets pending work run until `condition` holds. */
async function until(condition) {
  for (let turns = 0; turns < 1000; turns += 1) {
    if (condition()) return;
    await new Promise(setImmediate);
  }
  throw new Error('the condition never held');
}

module.exports = { until, open, tracking, parked, hasCode, createFakeDevice, SECOND, MINUTE, HOUR };
