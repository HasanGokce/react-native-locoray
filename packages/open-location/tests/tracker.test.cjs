const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createTracker, normalizeConfiguration, lifecycleEvents } = require('../build/src/index.js');

function fixture(overrides = {}) {
  const calls = [];
  const listeners = new Map();
  const native = {
    configure: async config => { calls.push(['configure', config]); return { status: 'stopped', updatedAt: 1 }; },
    requestPermission: async kind => { calls.push(['permission', kind]); },
    start: async () => { calls.push(['start']); return { status: 'tracking', updatedAt: 2 }; },
    stop: async () => { calls.push(['stop']); return { status: 'stopped', updatedAt: 3 }; },
    getPermissions: async () => ({ location: 'granted', backgroundLocation: 'denied', notifications: 'denied', precise: false }),
    getState: async () => ({ status: 'stopped', updatedAt: 3 }),
    getLocations: async limit => { calls.push(['locations', limit]); return []; },
    clearLocations: async () => { calls.push(['clear']); },
    getHistory: async limit => { calls.push(['history', limit]); return []; },
    addListener: (name, callback) => { listeners.set(name, callback); return { remove: () => listeners.delete(name) }; },
    ...overrides,
  };
  return { tracker: createTracker(native), calls, listeners };
}
test('all setup and tracking events have default notices without coordinates', () => {
  const config = normalizeConfiguration();
  assert.deepEqual(config.notifications.events, lifecycleEvents);
  for (const event of lifecycleEvents) {
    assert.ok(config.notifications.messages[event].title);
    assert.ok(config.notifications.messages[event].body);
    assert.doesNotMatch(JSON.stringify(config.notifications.messages[event]), /latitude|longitude/);
  }
});
test('configuration is detached from caller data and defaults are not mutated', async () => {
  const { tracker, calls } = fixture();
  const config = { notifications: { events: ['started', 'started'], messages: { started: { title: 'A', body: 'B' } } } };
  const result = tracker.configure(config);
  config.notifications.messages.started.title = 'changed';
  config.notifications.events.push('stopped');
  await result;
  assert.equal(calls[0][1].notifications.messages.started.title, 'A');
  assert.deepEqual(calls[0][1].notifications.events, ['started']);
  assert.notEqual(normalizeConfiguration().notifications.messages.started.title, 'changed');
});
test('configure, start, stop cannot overtake a pending native command', async () => {
  let release;
  const order = [];
  const { tracker } = fixture({
    configure: async () => { order.push('configure'); await new Promise(resolve => { release = resolve; }); return { status: 'stopped', updatedAt: 1 }; },
    start: async () => { order.push('start'); return { status: 'tracking', updatedAt: 2 }; },
    stop: async () => { order.push('stop'); return { status: 'stopped', updatedAt: 3 }; },
  });
  const commands = [tracker.configure(), tracker.start(), tracker.stop()];
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(order, ['configure']);
  release();
  await Promise.all(commands);
  assert.deepEqual(order, ['configure', 'start', 'stop']);
});
test('a failed start does not prevent stop or a subsequent start', async () => {
  let attempts = 0;
  const { tracker, calls } = fixture({ start: async () => {
    if (++attempts === 1) throw new Error('FOREGROUND_REQUIRED');
    return { status: 'tracking', updatedAt: 1 };
  } });
  await assert.rejects(tracker.start(), /FOREGROUND_REQUIRED/);
  await tracker.stop();
  assert.equal((await tracker.start()).status, 'tracking');
  assert.equal(calls[0][0], 'stop');
});
test('invalid config and limits never cross the native boundary', () => {
  const { tracker, calls } = fixture();
  for (const distanceFilter of [NaN, Infinity, -1, 10001]) assert.throws(() => tracker.configure({ distanceFilter }));
  assert.throws(() => tracker.configure({ maxLocations: 1.5 }));
  assert.throws(() => tracker.configure({ notifications: { events: ['unknown'] } }));
  assert.throws(() => tracker.configure({ notifications: { messages: { started: { title: '', body: 'body' } } } }));
  assert.throws(() => tracker.getLocations(1001));
  assert.throws(() => tracker.getHistory(0));
  assert.throws(() => tracker.requestPermission('camera'));
  assert.deepEqual(calls, []);
});
test('listeners are removable and event identity is preserved', () => {
  const { tracker, listeners } = fixture();
  const received = [];
  const subscription = tracker.onLifecycle(record => received.push(record));
  const event = { id: 'native-event', type: 'started', status: 'tracking', timestamp: 1, code: 'OK' };
  listeners.get('onLifecycle')(event);
  assert.equal(received[0], event);
  subscription.remove();
  assert.equal(listeners.size, 0);
});
test('location and history retrieval use independent bounded native queues', async () => {
  const { tracker, calls } = fixture();
  await tracker.getLocations(10);
  await tracker.getHistory(20);
  await tracker.clearLocations();
  assert.deepEqual(calls, [['locations', 10], ['history', 20], ['clear']]);
});
test('turning off lifecycle notices does not disable Android service notice', () => {
  const config = normalizeConfiguration({ notifications: { events: [] } });
  assert.deepEqual(config.notifications.events, []);
  assert.ok(config.notifications.foreground.title);
});

test('notification denial is represented separately from location grant', async () => {
  const { tracker } = fixture();
  const permissions = await tracker.getPermissions();
  assert.equal(permissions.location, 'granted');
  assert.equal(permissions.notifications, 'denied');
  assert.equal(permissions.precise, false);
});

test('malformed native start result rejects without blocking a later stop', async () => {
  const { tracker, calls } = fixture({
    start: async () => ({ status: 'tracking', updatedAt: NaN }),
  });
  await assert.rejects(tracker.start(), { name: 'TypeError', message: /Invalid native tracker state/ });
  assert.equal((await tracker.stop()).status, 'stopped');
  assert.deepEqual(calls, [['stop']]);
});

test('all native state-returning commands reject malformed wire payloads', async () => {
  const invalid = [null, undefined, {}, { status: 'running', updatedAt: 1 },
    { status: 'tracking', updatedAt: '1' }, { status: 'stopped', updatedAt: -1 },
    { status: 'blocked', updatedAt: Infinity }];
  for (const method of ['configure', 'start', 'stop', 'getState']) {
    for (const payload of invalid) {
      const { tracker } = fixture({ [method]: async () => payload });
      await assert.rejects(tracker[method](), { name: 'TypeError', message: /Invalid native tracker state/ }, `${method}: ${JSON.stringify(payload)}`);
    }
  }
});

test('valid native states including Android starting and initial timestamp zero pass through', async () => {
  for (const status of ['unconfigured', 'stopped', 'starting', 'tracking', 'blocked']) {
    const expected = { status, updatedAt: 0 };
    const { tracker } = fixture({ getState: async () => expected });
    assert.deepEqual(await tracker.getState(), expected);
  }
});
