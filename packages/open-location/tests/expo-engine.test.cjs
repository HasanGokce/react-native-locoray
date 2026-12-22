const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');

const { createFakeDevice, createFakeEngine } = require('../build/src/testing/fake-engine.js');
const { createLocoray } = require('../build/src/tracker.js');

const build = path.dirname(require.resolve('expo-location'));
const backgroundBuild = path.dirname(require.resolve('expo-background-task'));
const enums = {
  ...require(path.join(build, 'next/types/Position.types.js')),
  ...require(path.join(build, 'next/types/Permissions.types.js')),
  ...require(path.join(build, 'next/types/Geofencing.types.js')),
  ...require(path.join(build, 'next/types/BackgroundSession.types.js')),
};
const legacyEnums = require(path.join(build, 'Location.types.js'));
const backgroundEnums = require(path.join(backgroundBuild, 'BackgroundTask.types.js'));
const position = { coordinates: { latitude: 1, longitude: 2 }, timestamp: 1000.4, horizontalAccuracy: 5 };
const settle = () => new Promise((resolve) => { setImmediate(() => setImmediate(resolve)); });

/**
 * Loads a fresh engine on stub packages. `calls` lists what reached Expo, in order. With
 * `earlier`, the world of an ended process, the OS still has the tasks registered there.
 */
function load(platform = 'android', earlier = undefined) {
  const calls = [];
  const world = {
    calls, tasks: new Map(), registered: new Set(earlier?.registered), options: new Map(earlier?.options), watchers: [], alerts: [], appState: undefined,
    foreground: { granted: true, status: 'granted', accuracy: 'full', scope: 'always' },
    background: { granted: true, status: 'granted', accuracy: 'full', scope: 'always' },
    motion: { granted: true }, backgroundStatus: 2, fail: {}, position,
    wakeTaskRegistered: false, sessionState: 'NOT_RUNNING',
  };
  const call = (name, ...args) => {
    calls.push([name, ...args]);
    if (world.fail[name]) throw world.fail[name];
  };
  class Handle {
    constructor(kind, name) { this.kind = kind; this.name = name; }
    async start(regions) {
      call(`${this.kind}.start`, regions ? this.name : this.profile, ...(regions ? [regions] : []));
      world.registered.add(this.name);
      world.options.set(this.name, regions ? { regions } : { profile: this.profile });
    }
    async stop() { call(`${this.kind}.stop`, ...(this.kind === 'regions' ? [this.name] : [])); world.registered.delete(this.name); }
    async hasStarted() { return world.registered.has(this.name); }
  }
  const modules = {
    'expo-location/next': {
      ...enums,
      LocationUpdatesHandle: class extends Handle {
        constructor(name) { super('positions', name); }
        withProfile(profile) { this.profile = profile; return this; }
      },
      GeofencingHandle: class extends Handle { constructor(name) { super('regions', name); } },
      Location: {
        hasLocationServicesEnabled: () => true,
        getForegroundPermissions: async () => world.foreground,
        getBackgroundPermissions: async () => world.background,
        requestForegroundPermissions: async () => { call('requestForeground'); },
        requestBackgroundPermissions: async () => { call('requestBackground'); },
        requestNotificationPermissions: async () => { call('requestNotifications'); },
        ensureBackgroundSessionStarted: async (options) => { call('session.start', options); },
        getBackgroundSessionStatus: () => ({ state: world.sessionState }),
        stopBackgroundSession: async () => { call('session.stop'); },
        getPosition: async (options) => { call('getPosition', options); return world.position; },
        watchPosition: (options) => {
          call('watch', options.profile);
          world.watchers.push(options);
          return { dispose: () => { call('watch.dispose'); } };
        },
      },
    },
    'expo-location': {
      ...legacyEnums,
      getMotionActivityPermissionsAsync: async () => world.motion,
      requestMotionActivityPermissionsAsync: async () => { call('requestMotion'); },
      startMotionActivityUpdatesAsync: async (name) => { call('activity.start'); world.registered.add(name); },
      stopMotionActivityUpdatesAsync: async (name) => { call('activity.stop'); world.registered.delete(name); },
      hasStartedMotionActivityUpdatesAsync: async (name) => world.registered.has(name),
    },
    'expo-task-manager': {
      defineTask: (name, run) => { world.tasks.set(name, run); },
      getTaskOptionsAsync: async (name) => (world.registered.has(name) ? world.options.get(name) : null),
      isTaskRegisteredAsync: async () => world.wakeTaskRegistered,
    },
    'expo-background-task': {
      ...backgroundEnums,
      getStatusAsync: async () => world.backgroundStatus,
      registerTaskAsync: async (name, options) => { call('background.register', options); world.wakeTask = name; },
      unregisterTaskAsync: async () => { call('background.unregister'); },
    },
    expo: { requireOptionalNativeModule: (name) => (world.hasNotifications && name === 'ExpoNotificationScheduler' ? {} : null) },
    'expo-sqlite': { openDatabaseAsync: async () => { throw new Error('not used here'); } },
    'react-native': {
      Platform: { OS: platform },
      AppState: { currentState: 'active', addEventListener: (_type, listener) => { world.appState = listener; return { remove() {} }; } },
      Alert: { alert: (...args) => { world.alerts.push(args); } },
      Linking: { sendIntent: async (action) => { call('intent', action); } },
    },
  };
  /** Installing also counts what reaches the package, and that it is loaded only then. */
  world.installNotifications = () => {
    world.hasNotifications = true;
    Object.defineProperty(modules, 'expo-notifications', { configurable: true, get: () => {
      call('notifications.load');
      return {
        AndroidImportance: { DEFAULT: 5 },
        setNotificationHandler: () => { call('setHandler'); },
        requestPermissionsAsync: async (...args) => { call('notifications.request', ...args); return { granted: false }; },
        setNotificationChannelAsync: async (...args) => { call('channel', ...args); return null; },
        scheduleNotificationAsync: async (request) => { call('schedule', request); if (world.hangs) await new Promise(() => {}); return request.identifier; },
      };
    } });
  };
  world.modules = modules;
  const directory = path.join(__dirname, '../build/src/expo');
  for (const key of Object.keys(require.cache)) if (key.startsWith(directory)) delete require.cache[key];
  const original = Module._load;
  /** Runs `task` as in an app that has only the stub packages. */
  world.inApp = (task) => {
    Module._load = function (name, ...rest) {
      if (name === 'expo-notifications' && !(name in modules)) throw new Error(`Cannot find module '${name}'`);
      return modules[name] ?? original.call(this, name, ...rest);
    };
    try {
      return task();
    } finally {
      Module._load = original;
    }
  };
  world.engine = world.inApp(() => require('../build/src/expo/engine.js').createExpoEngine());
  world.events = [];
  world.handler = async (event) => { world.events.push(event); };
  world.engine.setEventHandler((event) => world.handler(event));
  /** Runs the task registered under a name, as Expo does. */
  world.run = (name, data, error = null) => world.tasks.get(name)({ data, error, executionInfo: { eventId: '1', taskName: name } });
  world.taskNames = async () => {
    await world.engine.setRegions('app', [{ identifier: 'x', latitude: 0, longitude: 0, radius: 1 }]);
    await world.engine.setRegions('internal', [{ identifier: 'x', latitude: 0, longitude: 0, radius: 1 }]);
    const [app, internal] = calls.filter(([name]) => name === 'regions.start').map(([, task]) => task);
    return { app, internal };
  };
  return world;
}
const moving = { pace: 'moving', accuracy: 'high', keepAwake: false };
const still = { pace: 'stationary', accuracy: 'high', keepAwake: false };

async function positionTask(world) {
  await world.engine.startPositions(moving);
  return [...world.registered][0];
}

test('tasks are defined synchronously by setEventHandler', () => {
  assert.equal(load().tasks.size, 5);
});

test('a position task stays open until the handler has finished', async () => {
  const world = load();
  const name = await positionTask(world);
  let finish;
  world.handler = (event) => { world.events.push(event); return new Promise((resolve) => { finish = resolve; }); };
  let done = false;
  const task = world.run(name, position).then(() => { done = true; });
  await settle();
  assert.equal(done, false);
  assert.deepEqual(world.events, [{ type: 'position', position: { timestamp: 1000,
    coords: { latitude: 1, longitude: 2, accuracy: 5, altitude: null, speed: null, heading: null } } }]);
  finish();
  await task;
  assert.equal(done, true);
});

test('task errors, malformed data and a failing handler never escape a task', async () => {
  const world = load();
  const name = await positionTask(world);
  await world.run(name, null, { code: 1, message: 'gps gone' });
  await world.run(name, { nonsense: true });
  assert.deepEqual(world.events.map((e) => [e.type, e.source]), [['error', 'position'], ['error', 'position']]);
  assert.equal(world.events[0].message, 'gps gone');
  world.handler = async () => { throw new Error('core bug'); };
  await world.run(name, position);
});

test('geofence events carry the group of their own handle', async () => {
  const world = load();
  const { app, internal } = await world.taskNames();
  assert.notEqual(app, internal);
  for (const name of [app, internal]) assert.match(name, /^[A-Za-z0-9]+$/);
  await world.run(app, { identifier: 'home', state: 'inside', timestamp: 5 });
  await world.run(internal, { identifier: 'here', state: 'outside', timestamp: 6 });
  await world.run(internal, null, { code: 1, message: 'too many' });
  assert.deepEqual(world.events, [
    { type: 'geofence', group: 'app', identifier: 'home', inside: true, timestamp: 5 },
    { type: 'geofence', group: 'internal', identifier: 'here', inside: false, timestamp: 6 },
    { type: 'error', source: 'geofence', message: 'too many' },
  ]);
  world.calls.length = 0;
  await world.engine.setRegions('internal', []);
  assert.deepEqual(world.calls, [['regions.stop', internal]]);
});

test('a new pace stops the delivery and starts it with the new profile', async () => {
  const world = load();
  await world.engine.startPositions(moving);
  assert.equal(await world.engine.isDeliveringPositions(), true);
  world.calls.length = 0;
  await world.engine.startPositions(still);
  assert.deepEqual(world.calls, [['positions.stop'], ['positions.start', 'lowPower']]);
  await world.engine.stopPositions();
  await world.engine.stopPositions();
  assert.equal(await world.engine.isDeliveringPositions(), false);
});

test('overlapping position calls run in order', async () => {
  const world = load();
  await Promise.all([world.engine.startPositions(moving), world.engine.startPositions(still), world.engine.stopPositions()]);
  assert.deepEqual(world.calls.map(([name]) => name),
    ['positions.stop', 'positions.start', 'positions.stop', 'positions.start', 'positions.stop']);
  assert.equal(await world.engine.isDeliveringPositions(), false);
});

test('iOS keeps a running delivery when the profile stays the same, until it reports an error', async () => {
  const world = load('ios');
  const name = await positionTask(world);
  world.calls.length = 0;
  await world.engine.startPositions({ ...still, keepAwake: true });
  assert.deepEqual(world.calls, []);
  await world.run(name, null, { code: 1, message: 'ended' });
  await world.engine.startPositions(moving);
  assert.deepEqual(world.calls, [['positions.stop'], ['positions.start', 'default']]);
});

test('iOS leaves a delivery of an earlier process alone while the profile stays the same', async () => {
  const earlier = load('ios');
  await earlier.engine.startPositions(moving);
  const world = load('ios', earlier);
  await world.engine.startPositions(moving);
  assert.deepEqual(world.calls, []);
});

test('iOS keeps the same delivery running through a stop, so that the next movement wakes the app', async () => {
  const world = load('ios');
  await world.engine.startPositions(moving);
  world.calls.length = 0;
  await world.engine.startPositions(still);
  await world.engine.startPositions(moving);
  assert.deepEqual(world.calls, []);
  assert.equal(await world.engine.isDeliveringPositions(), true);
});

test('iOS replaces the low-power delivery that 1.0.0-beta.0 left while stationary', async () => {
  const earlier = load('ios');
  await earlier.engine.startPositions(moving);
  earlier.options.set('LocorayPosition', { profile: 'lowPower' });
  const world = load('ios', earlier);
  await world.engine.startPositions(still);
  assert.deepEqual(world.calls, [['positions.stop'], ['positions.start', 'default']]);
});

test('iOS restarts a delivery of an earlier process that reported an error in this one, once', async () => {
  const earlier = load('ios');
  const name = await positionTask(earlier);
  const world = load('ios', earlier);
  // Expo hands over an error from before the bundle loaded, so it can precede every start.
  await world.run(name, null, { code: 1, message: 'ended' });
  await world.engine.startPositions(moving);
  await world.engine.startPositions(moving);
  assert.deepEqual(world.calls, [['positions.stop'], ['positions.start', 'default']]);
});

test('iOS does not count a delivery that reported an error as running, until it is started again', async () => {
  const earlier = load('ios');
  await earlier.engine.startPositions(moving);
  const world = load('ios', earlier);
  assert.equal(await world.engine.isDeliveringPositions(), true, 'also when an earlier process started it');
  await world.run('LocorayPosition', null, { message: 'ended' });
  assert.equal(await world.engine.isDeliveringPositions(), false);
  await world.engine.stopPositions();
  assert.equal(await world.engine.isDeliveringPositions(), false);
  await world.engine.startPositions(moving);
  assert.equal(await world.engine.isDeliveringPositions(), true);

  const android = load('android');
  await android.engine.startPositions(moving);
  await android.run('LocorayPosition', null, { message: 'no signal' });
  assert.equal(await android.engine.isDeliveringPositions(), true, 'Android goes on by itself');
});

test('iOS: one error soon after a relaunch and ready() restarts the delivery within a minute', async () => {
  const device = createFakeDevice();
  /** The core on the Expo engine, with a store and a clock the test controls. */
  const launch = async (earlier) => {
    const world = load('ios', earlier);
    const fake = createFakeEngine({ platform: 'ios', device });
    let wake;
    const locoray = createLocoray({
      ...world.engine, store: fake.store, now: () => device.now,
      setWake: async (at) => { device.wakeAt = at; },
      setEventHandler: (handler) => { wake = () => handler({ type: 'wake' }); world.engine.setEventHandler(handler); },
    });
    await locoray.ready({});
    return { world, locoray, wake: () => wake() };
  };
  const first = await launch();
  await first.locoray.start();
  const { world, wake } = await launch(first.world);
  const starts = () => world.calls.filter(([name]) => name === 'positions.start').length;
  assert.equal(starts(), 0);
  device.now += 10_000;
  await world.run('LocorayPosition', null, { message: 'ended' });
  if (starts() === 0) {
    assert.equal(device.wakeAt <= device.now + 60_000, true);
    device.now = device.wakeAt;
    await wake();
  }
  assert.equal(starts(), 1);
});

test('iOS starts a delivery that is no longer registered', async () => {
  const world = load('ios');
  await positionTask(world);
  world.registered.clear();
  world.calls.length = 0;
  await world.engine.startPositions(moving);
  assert.deepEqual(world.calls, [['positions.stop'], ['positions.start', 'default']]);
});

test('Android restarts a delivery of an earlier process', async () => {
  const earlier = load();
  await earlier.engine.startPositions(moving);
  const world = load('android', earlier);
  await world.engine.startPositions(moving);
  assert.deepEqual(world.calls, [['positions.stop'], ['positions.start', 'otherNavigation']]);
});

test('Android without the background permission watches in process, and uses the task once it is granted', async () => {
  const world = load();
  world.background = { granted: false, status: 'denied', scope: 'whenInUse' };
  await world.engine.startPositions(moving);
  assert.deepEqual(world.calls, [['positions.stop'], ['watch', 'otherNavigation']]);
  assert.equal(await world.engine.isDeliveringPositions(), true);
  world.watchers[0].onPosition(position);
  world.watchers[0].onError({ code: 'E', message: 'refused' });
  await settle();
  assert.deepEqual(world.events.map((e) => e.type), ['position', 'error']);
  world.calls.length = 0;
  world.background = { granted: true, status: 'granted', scope: 'always' };
  await world.engine.startPositions(moving);
  assert.deepEqual(world.calls, [['watch.dispose'], ['positions.stop'], ['positions.start', 'otherNavigation']]);
});

test('stopPositions disposes the watcher', async () => {
  const world = load();
  world.background = { granted: false, status: 'denied', scope: 'whenInUse' };
  await world.engine.startPositions(moving);
  await world.engine.stopPositions();
  assert.ok(world.calls.some(([name]) => name === 'watch.dispose'));
  assert.equal(await world.engine.isDeliveringPositions(), false);
});

test('getPosition converts milliseconds to seconds', async () => {
  const world = load();
  const result = await world.engine.getPosition({ accuracy: 'balanced', timeoutMs: 1500, maximumAgeMs: 60_000 });
  assert.equal(result.timestamp, 1000);
  assert.deepEqual(world.calls, [['getPosition', { profile: 'default', timeout: 1.5, maxCachedAge: 60 }]]);
  world.position = null;
  assert.equal(await world.engine.getPosition({ accuracy: 'high', timeoutMs: 0, maximumAgeMs: 0 }), null);
});

test('the session gets the notification and stopOnTerminate on Android, and nothing on iOS', async () => {
  const android = load();
  await android.engine.startSession({ notification: { title: 'T', text: 'B' }, stopOnTerminate: true });
  await android.engine.startSession({ stopOnTerminate: false });
  await android.engine.stopSession();
  assert.deepEqual(android.calls, [
    ['session.start', { notificationTitle: 'T', notificationBody: 'B', stopOnTaskRemoved: true }],
    ['session.start', { stopOnTaskRemoved: false }],
    ['session.stop'],
  ]);
  const ios = load('ios');
  await ios.engine.startSession({ stopOnTerminate: true });
  await ios.engine.stopSession();
  assert.deepEqual(ios.calls, []);
});

/** Lets promises settle between steps of the mocked clock. */
async function pass(milliseconds) {
  for (let elapsed = 0; elapsed < milliseconds; elapsed += 100) {
    await settle();
    mock.timers.tick(100);
  }
  await settle();
}

test('a start right after a stop waits until the old service has stopped', async (t) => {
  mock.timers.enable({ apis: ['setTimeout'] });
  t.after(() => mock.timers.reset());
  const world = load();
  const stop = world.engine.stopSession();
  world.sessionState = 'PENDING';
  const start = world.engine.startSession({ stopOnTerminate: false });
  await pass(500);
  assert.deepEqual(world.calls.map(([name]) => name), ['session.stop']);
  world.sessionState = 'NOT_RUNNING';
  await pass(200);
  await Promise.all([stop, start]);
  assert.deepEqual(world.calls.map(([name]) => name), ['session.stop', 'session.start']);
});

test('a service that never settles is started anyway after three seconds, and may reject', async (t) => {
  mock.timers.enable({ apis: ['setTimeout'] });
  t.after(() => mock.timers.reset());
  const world = load();
  world.sessionState = 'PENDING';
  world.fail['session.start'] = new Error('still stopping');
  const start = assert.rejects(world.engine.startSession({ stopOnTerminate: false }), /still stopping/);
  await pass(2800);
  assert.deepEqual(world.calls, []);
  await pass(400);
  await start;
  await world.engine.stopSession();
  assert.deepEqual(world.calls.map(([name]) => name), ['session.start', 'session.stop']);
});

test('a session start does not wait while the app is not active', async () => {
  const world = load();
  world.sessionState = 'PENDING';
  world.modules['react-native'].AppState.currentState = 'background';
  await world.engine.startSession({ stopOnTerminate: false });
  assert.equal(world.calls.length, 1);
});

test('overlapping session calls run in order', async () => {
  const world = load();
  let release;
  world.modules['expo-location/next'].Location.stopBackgroundSession = async () => {
    world.calls.push(['session.stop']);
    await new Promise((resolve) => { release = resolve; });
  };
  const stop = world.engine.stopSession();
  const start = world.engine.startSession({ stopOnTerminate: false });
  await settle();
  assert.deepEqual(world.calls.map(([name]) => name), ['session.stop']);
  release();
  await Promise.all([stop, start]);
  assert.deepEqual(world.calls.map(([name]) => name), ['session.stop', 'session.start']);
});

test('activity starts only with permission and stops only when running', async () => {
  const world = load();
  await world.engine.stopActivity();
  world.motion = { granted: false };
  assert.equal(await world.engine.startActivity(), false);
  assert.deepEqual(world.calls, []);
  world.motion = { granted: true };
  assert.equal(await world.engine.startActivity(), true);
  const [name] = world.registered;
  const activities = Object.fromEntries(['automotive', 'cycling', 'running', 'walking', 'stationary', 'unknown']
    .map((type) => [type, { detected: type === 'walking', confidence: type === 'walking' ? 2 : 0 }]));
  await world.run(name, { activity: { activities, timestamp: 9 } });
  assert.deepEqual(world.events, [{ type: 'activity', activity: { type: 'walking', confidence: 100 }, timestamp: 9 }]);
  await world.engine.stopActivity();
  world.fail['activity.start'] = new Error('no Google Play services');
  assert.equal(await world.engine.startActivity(), false);
});

test('a wake uses a timer and one background task that repeated calls leave alone', async (t) => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000 });
  t.after(() => mock.timers.reset());
  const world = load();
  await world.engine.setWake(2000);
  await world.engine.setWake(3000);
  assert.deepEqual(world.calls, [['background.register', { minimumInterval: 15 }]]);
  mock.timers.tick(1000);
  assert.deepEqual(world.events, []);
  mock.timers.tick(1000);
  assert.deepEqual(world.events, [{ type: 'wake' }]);
  assert.equal(await world.run(world.wakeTask, null), 1);
  assert.equal(world.events.length, 2);
  await world.engine.setWake(4000);
  await world.engine.setWake(null);
  mock.timers.tick(5000);
  assert.equal(world.events.length, 2);
  assert.deepEqual(world.calls.map(([name]) => name), ['background.register', 'background.unregister']);
});

test('a wake task registered by an earlier process is left alone, and can still be cancelled', async (t) => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 });
  t.after(() => mock.timers.reset());
  const world = load();
  world.wakeTaskRegistered = true;
  await world.engine.setWake(1000);
  await world.engine.setWake(2000);
  assert.deepEqual(world.calls, []);
  await world.engine.setWake(null);
  assert.deepEqual(world.calls, [['background.unregister']]);
});

test('a wake beyond the timer limit does not fire early', async (t) => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 });
  t.after(() => mock.timers.reset());
  const world = load();
  await world.engine.setWake(2 ** 31 + 5000);
  mock.timers.tick(2 ** 31 - 1);
  assert.deepEqual(world.events, []);
  mock.timers.tick(5001);
  assert.deepEqual(world.events, [{ type: 'wake' }]);
});

test('without background tasks the timer remains and the reason is reported once', async (t) => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 });
  t.after(() => mock.timers.reset());
  for (const limit of [(world) => { world.backgroundStatus = 1; }, (world) => { world.fail['background.register'] = new Error('no'); }]) {
    const world = load();
    limit(world);
    // A core that is still busy with this event must not block setWake.
    world.handler = (event) => { world.events.push(event); return new Promise(() => {}); };
    const at = Date.now();
    await world.engine.setWake(at + 10);
    await world.engine.setWake(at + 20);
    assert.deepEqual(world.events.map((e) => [e.type, e.source]), [['error', 'wake']]);
    mock.timers.tick(20);
    assert.equal(world.events[1].type, 'wake');
  }
});

test('a damaged database is deleted by the name it was opened with, and logged', async (t) => {
  const error = t.mock.method(console, 'error', () => {});
  const world = load();
  const names = [];
  Object.assign(world.modules['expo-sqlite'], {
    openDatabaseAsync: async (name) => { names.push(['open', name]); throw new Error('Error code 26: file is not a database'); },
    deleteDatabaseAsync: async (name) => { names.push(['delete', name]); },
  });
  await assert.rejects(world.engine.store.readState(), /not a database/);
  assert.deepEqual(names, [['open', 'locoray.db'], ['delete', 'locoray.db'], ['open', 'locoray.db']]);
  assert.equal(error.mock.callCount(), 1);
});

test('returning to the foreground sends the provider state, then a wake', async () => {
  const world = load();
  world.appState('background');
  await settle();
  assert.deepEqual(world.events, []);
  world.appState('active');
  await settle();
  assert.deepEqual(world.events, [
    { type: 'provider', provider: { enabled: true, authorization: 'always', precise: true } }, { type: 'wake' }]);
  world.events.length = 0;
  world.modules['expo-location/next'].Location.getForegroundPermissions = async () => { throw new Error('gone'); };
  world.appState('active');
  await settle();
  assert.deepEqual(world.events, [{ type: 'wake' }]);
});

const rationale = { title: 'Why', message: 'Because', positiveAction: 'Go', negativeAction: 'No' };
const notYet = { granted: false, status: 'undetermined', scope: 'whenInUse' };

test('Android shows the rationale before the background request', async () => {
  const world = load();
  world.background = notYet;
  const request = world.engine.requestPermission('backgroundLocation', rationale);
  await settle();
  assert.deepEqual(world.calls, []);
  const [title, message, buttons] = world.alerts[0];
  assert.deepEqual([title, message, ...buttons.map((b) => b.text)], ['Why', 'Because', 'No', 'Go']);
  buttons[1].onPress();
  await request;
  assert.deepEqual(world.calls, [['requestBackground']]);
});

test('refusing or dismissing the rationale asks for nothing', async () => {
  for (const refuse of [([, , buttons]) => buttons[0].onPress(), ([, , , options]) => options.onDismiss()]) {
    const world = load();
    world.background = notYet;
    const request = world.engine.requestPermission('backgroundLocation', rationale);
    await settle();
    refuse(world.alerts[0]);
    await request;
    assert.deepEqual(world.calls, []);
  }
});

test('a rationale that cannot be shown does not leave the request hanging', async () => {
  const world = load();
  world.background = notYet;
  world.modules['react-native'].AppState.currentState = 'background';
  await world.engine.requestPermission('backgroundLocation', rationale);
  assert.deepEqual([world.alerts, world.calls], [[], []]);
});

test('asking for motion resolves when the app was built without it', async () => {
  const world = load('ios');
  world.fail.requestMotion = new Error('companion missing');
  await world.engine.requestPermission('motion');
});

test('no rationale on iOS, without a text, or when already granted', async () => {
  const ios = load('ios');
  ios.background = notYet;
  await ios.engine.requestPermission('backgroundLocation', rationale);
  const plain = load();
  plain.background = notYet;
  await plain.engine.requestPermission('backgroundLocation');
  const granted = load();
  await granted.engine.requestPermission('backgroundLocation', rationale);
  for (const world of [ios, plain, granted]) assert.equal(world.alerts.length, 0);
  assert.deepEqual([ios.calls, plain.calls], [[['requestBackground']], [['requestBackground']]]);
});

test('the background request needs the foreground permission first', async () => {
  const world = load();
  world.foreground = { granted: false, status: 'denied', scope: 'notGranted' };
  await assert.rejects(world.engine.requestPermission('backgroundLocation', rationale),
    { name: 'LocorayError', code: 'permission-denied' });
  assert.equal(world.alerts.length, 0);
});

test('the other permissions go to Expo; notifications exist on Android only', async () => {
  const android = load();
  for (const kind of ['location', 'notifications', 'motion']) await android.engine.requestPermission(kind);
  assert.deepEqual(android.calls, [['requestForeground'], ['requestNotifications'], ['requestMotion']]);
  const ios = load('ios');
  await ios.engine.requestPermission('notifications');
  assert.deepEqual(ios.calls, []);
});

test('features Expo lacks say why', async () => {
  const android = load();
  const ios = load('ios');
  for (const result of [await android.engine.isPowerSaveMode(), await ios.engine.isPowerSaveMode(),
    await android.engine.getBootId(), await android.engine.isIgnoringBatteryOptimizations()]) {
    assert.equal(result.supported, false);
    assert.ok(result.reason.length > 0);
  }
  assert.deepEqual(await ios.engine.isIgnoringBatteryOptimizations(), { supported: true, value: true });
  assert.equal((await ios.engine.openBatterySettings()).supported, true);
  assert.deepEqual(ios.calls, []);
  assert.equal((await android.engine.openBatterySettings()).supported, true);
  assert.deepEqual(android.calls, [['intent', 'android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS']]);
});

test('uuids are version 4, with and without a crypto global', (t) => {
  const { engine } = load();
  const v4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  const original = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  t.after(() => Object.defineProperty(globalThis, 'crypto', original));
  const { crypto } = globalThis;
  for (const value of [crypto, { getRandomValues: (bytes) => crypto.getRandomValues(bytes) }, undefined]) {
    Object.defineProperty(globalThis, 'crypto', { value, configurable: true });
    const uuids = new Set(Array.from({ length: 200 }, () => engine.createUuid()));
    assert.equal(uuids.size, 200);
    for (const uuid of uuids) assert.match(uuid, v4);
  }
});

test('logs carry the package prefix', (t) => {
  const { engine } = load();
  const error = t.mock.method(console, 'error', () => {});
  const log = t.mock.method(console, 'log', () => {});
  engine.log('error', 'bad');
  engine.log('info', 'fine');
  assert.deepEqual(error.mock.calls[0].arguments, ['[locoray] bad']);
  assert.deepEqual(log.mock.calls[0].arguments, ['[locoray] fine']);
});

const note = { title: 'Locoray debug: moving', text: 'text', replaces: null };

test('debug notifications: the package is loaded with the first one only, and no handler is set', async () => {
  const world = load('ios');
  world.installNotifications();
  await world.engine.startPositions(moving);
  assert.ok(!world.calls.some(([name]) => name === 'notifications.load'));
  world.calls.length = 0;
  await world.inApp(() => world.engine.notify(note));
  await world.inApp(() => world.engine.notify(note));
  assert.deepEqual(world.calls.map(([name]) => name), ['notifications.load', 'schedule', 'schedule']);
  const [first, second] = world.calls.slice(1).map(([, request]) => request);
  assert.deepEqual({ ...first, identifier: '' },
    { identifier: '', content: { title: note.title, body: 'text', sound: false, interruptionLevel: 'active' }, trigger: null });
  assert.notEqual(first.identifier, second.identifier);
  for (const { identifier } of [first, second]) assert.match(identifier, /^locoray-debug-/);
});

test('debug notifications that replace each other share an identifier and stay quiet', async () => {
  const world = load('ios');
  world.installNotifications();
  for (const text of ['1', '2']) await world.inApp(() => world.engine.notify({ ...note, text, replaces: 'position' }));
  const requests = world.calls.filter(([name]) => name === 'schedule').map(([, request]) => request);
  assert.deepEqual(requests.map(({ identifier }) => identifier), ['locoray-debug-position', 'locoray-debug-position']);
  assert.equal(requests[1].content.interruptionLevel, 'passive');
});

test('Android posts to a silent channel of its own, created once, and again after a failure', async () => {
  const world = load();
  world.installNotifications();
  world.fail.channel = new Error('not yet');
  await assert.rejects(world.inApp(() => world.engine.notify(note)), /not yet/);
  delete world.fail.channel;
  world.calls.length = 0;
  await world.engine.notify(note);
  await world.engine.notify(note);
  assert.deepEqual(world.calls.map(([name]) => name), ['channel', 'schedule', 'schedule']);
  const [, id, channel] = world.calls[0];
  assert.deepEqual(channel, { name: 'Locoray debug', importance: 5, sound: null, enableVibrate: false, showBadge: false });
  assert.deepEqual(world.calls[1][1].trigger, { channelId: id });
});

test('without expo-notifications, or without its native part, one error says what to install', async (t) => {
  const error = t.mock.method(console, 'error', () => {});
  for (const installed of [false, true]) {
    error.mock.resetCalls();
    const world = load('ios');
    if (installed) { world.installNotifications(); world.hasNotifications = false; } else world.hasNotifications = true;
    await world.inApp(() => world.engine.notify(note));
    await world.inApp(() => world.engine.notify(note));
    await world.inApp(() => world.engine.requestPermission('debugNotifications'));
    assert.equal(error.mock.callCount(), 1);
    assert.match(error.mock.calls[0].arguments[0], /bunx expo install expo-notifications/);
    assert.deepEqual(world.calls, [], 'a package without its native part is not loaded');
  }
});

test('a debug notification that hangs is given up after three seconds', async (t) => {
  mock.timers.enable({ apis: ['setTimeout'] });
  t.after(() => mock.timers.reset());
  const world = load('ios');
  world.installNotifications();
  world.hangs = true;
  const result = assert.rejects(world.inApp(() => world.engine.notify(note)), /3 seconds/);
  await pass(3000);
  await result;
});

test('the debug permission: Expo location on Android, expo-notifications on iOS, nobody in the background', async () => {
  for (const [platform, expected] of [
    ['android', [['requestNotifications']]], ['ios', [['notifications.load'], ['notifications.request']]],
  ]) {
    const world = load(platform);
    world.installNotifications();
    await world.inApp(() => world.engine.requestPermission('debugNotifications'));
    assert.deepEqual(world.calls, expected);
    world.calls.length = 0;
    world.modules['react-native'].AppState.currentState = 'background';
    await world.inApp(() => world.engine.requestPermission('debugNotifications'));
    assert.deepEqual(world.calls, []);
  }
});

test('the engine knows a development build, also when __DEV__ does not exist', (t) => {
  t.after(() => { delete globalThis.__DEV__; });
  assert.equal(load().engine.isDevelopment, false);
  for (const value of [true, false]) {
    globalThis.__DEV__ = value;
    assert.equal(load().engine.isDevelopment, value);
  }
});
