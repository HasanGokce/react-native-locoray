const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createDelivery } = require('../build/src/delivery.js');

const setup = () => {
  const errors = [];
  const delivery = createDelivery((error, name) => { errors.push([error, name]); });
  return { delivery, errors };
};
const activity = (type) => ({ type, confidence: 50 });
const turn = () => new Promise((resolve) => { setImmediate(resolve); });

test('listeners are called synchronously, in subscription order, instead of the handler', async () => {
  const { delivery, errors } = setup();
  const seen = [];
  delivery.defineBackgroundTask(async (event) => { seen.push(['task', event]); });
  delivery.listen('enabledchange', (enabled) => { seen.push(['a', enabled]); });
  delivery.listen('enabledchange', (enabled) => { seen.push(['b', enabled]); });
  delivery.emit('enabledchange', false);
  assert.deepEqual(seen, [['a', false], ['b', false]]);
  await delivery.idle();
  assert.equal(seen.length, 2);
  assert.deepEqual(errors, []);
});

test('an event without a listener of its own goes to the handler', async () => {
  const { delivery } = setup();
  const seen = [];
  delivery.listen('enabledchange', () => { seen.push('listener'); });
  delivery.defineBackgroundTask(async (event) => { seen.push(event); });
  delivery.emit('powersavechange', true);
  await delivery.idle();
  assert.deepEqual(seen, [{ name: 'powersavechange', params: true }]);
});

test('an event with no receiver is dropped, not kept for later', async () => {
  const { delivery, errors } = setup();
  const seen = [];
  delivery.emit('enabledchange', true);
  delivery.listen('enabledchange', (enabled) => { seen.push(enabled); });
  delivery.defineBackgroundTask(async (event) => { seen.push(event); });
  await delivery.idle();
  assert.deepEqual(seen, []);
  assert.deepEqual(errors, []);
});

test('routing is decided at emit, not when the queued call runs', async () => {
  const { delivery } = setup();
  const seen = [];
  delivery.defineBackgroundTask(async ({ params }) => { seen.push(['task', params]); });
  delivery.emit('enabledchange', true);
  const subscription = delivery.listen('enabledchange', (enabled) => { seen.push(['listener', enabled]); });
  delivery.emit('enabledchange', false);
  subscription.remove();
  await delivery.idle();
  assert.deepEqual(seen, [['listener', false], ['task', true]]);
});

test('the latest handler wins and a non-function is refused', async () => {
  const { delivery } = setup();
  const seen = [];
  delivery.defineBackgroundTask(async () => { seen.push('first'); });
  delivery.defineBackgroundTask(async () => { seen.push('second'); });
  for (const bad of [undefined, null, {}, 'task']) {
    assert.throws(() => delivery.defineBackgroundTask(bad), { name: 'LocorayError', code: 'invalid-argument' });
  }
  delivery.emit('enabledchange', true);
  await delivery.idle();
  assert.deepEqual(seen, ['second']);
});

test('handler calls run one at a time in emission order', async () => {
  const { delivery } = setup();
  const log = [];
  const finish = [];
  delivery.defineBackgroundTask(({ name }) => {
    log.push(`start ${name}`);
    return new Promise((resolve) => { finish.push(() => { log.push(`end ${name}`); resolve(); }); });
  });
  delivery.emit('enabledchange', true);
  delivery.emit('powersavechange', true);
  await turn();
  assert.deepEqual(log, ['start enabledchange']);
  finish[0]();
  await turn();
  assert.deepEqual(log, ['start enabledchange', 'end enabledchange', 'start powersavechange']);
  finish[1]();
  await delivery.idle();
});

test('idle waits for running, queued and later queued calls', async () => {
  const { delivery } = setup();
  await delivery.idle();
  const finish = [];
  delivery.defineBackgroundTask(() => new Promise((resolve) => { finish.push(resolve); }));
  delivery.emit('enabledchange', true);
  let idle = false;
  const waiting = delivery.idle().then(() => { idle = true; });
  await turn();
  delivery.emit('enabledchange', false);
  finish[0]();
  await turn();
  assert.equal(finish.length, 2);
  assert.equal(idle, false);
  finish[1]();
  await waiting;
  assert.equal(idle, true);
});

test('a handler may emit without a deadlock', async () => {
  const { delivery, errors } = setup();
  const seen = [];
  delivery.defineBackgroundTask(async ({ name }) => {
    seen.push(`start ${name}`);
    if (name === 'powersavechange') delivery.emit('enabledchange', false);
    await turn();
    seen.push(`end ${name}`);
  });
  delivery.emit('powersavechange', true);
  await delivery.idle();
  assert.deepEqual(seen, [
    'start powersavechange', 'end powersavechange', 'start enabledchange', 'end enabledchange',
  ]);
  assert.deepEqual(errors, []);
});

test('a failing listener is reported and does not stop the others', async () => {
  const { delivery, errors } = setup();
  const thrown = new Error('thrown');
  const rejected = new Error('rejected');
  const seen = [];
  delivery.listen('enabledchange', () => { throw thrown; });
  delivery.listen('enabledchange', async () => { throw rejected; });
  delivery.listen('enabledchange', () => { seen.push('last'); });
  delivery.emit('enabledchange', true);
  assert.deepEqual(seen, ['last']);
  await turn();
  assert.deepEqual(errors, [[thrown, 'enabledchange'], [rejected, 'enabledchange']]);
});

test('a failing handler call is reported and the next one still runs', async () => {
  const { delivery, errors } = setup();
  const thrown = new Error('thrown');
  const rejected = new Error('rejected');
  const results = [
    () => { throw thrown; },
    () => Promise.reject(rejected),
    () => undefined,
    () => Promise.resolve(),
  ];
  let calls = 0;
  delivery.defineBackgroundTask(() => results[calls++]());
  for (const name of ['enabledchange', 'powersavechange', 'enabledchange', 'powersavechange']) {
    delivery.emit(name, true);
  }
  await delivery.idle();
  assert.equal(calls, 4);
  assert.deepEqual(errors.slice(0, 2), [[thrown, 'enabledchange'], [rejected, 'powersavechange']]);
  // Without a promise Locoray cannot know when the work ends, so the app should hear about it.
  assert.equal(errors.length, 3);
  assert.equal(errors[2][0].code, 'invalid-argument');
  assert.equal(errors[2][1], 'enabledchange');
});

test('an onError that throws is contained', async () => {
  const delivery = createDelivery(() => { throw new Error('onError'); });
  const seen = [];
  const listeners = [
    delivery.listen('enabledchange', () => { throw new Error('listener'); }),
    delivery.listen('enabledchange', async () => { throw new Error('async listener'); }),
    delivery.listen('enabledchange', () => { seen.push('listener'); }),
  ];
  delivery.emit('enabledchange', true);
  for (const listener of listeners) listener.remove();
  let first = true;
  delivery.defineBackgroundTask(async () => {
    if (first) { first = false; throw new Error('handler'); }
    seen.push('handler');
  });
  delivery.emit('enabledchange', true);
  delivery.emit('enabledchange', true);
  await delivery.idle();
  await turn();
  assert.deepEqual(seen, ['listener', 'handler']);
});

test('every receiver has its own copy, taken at emit', async () => {
  const { delivery } = setup();
  const seen = [];
  const spoil = (params) => { seen.push(params.type); params.type = 'spoiled'; };
  const params = activity('walking');
  const subscriptions = [delivery.listen('activitychange', spoil), delivery.listen('activitychange', spoil)];
  delivery.emit('activitychange', params);
  assert.deepEqual(seen, ['walking', 'walking']);
  assert.deepEqual(params, activity('walking'));

  for (const subscription of subscriptions) subscription.remove();
  delivery.defineBackgroundTask(async (event) => { spoil(event.params); });
  delivery.emit('activitychange', params);
  delivery.emit('activitychange', params);
  params.type = 'changed by the sender';
  await delivery.idle();
  assert.deepEqual(seen, ['walking', 'walking', 'walking', 'walking']);
});

test('a payload that cannot be copied is reported and emit does not throw', async () => {
  const { delivery, errors } = setup();
  const params = activity('walking');
  params.self = params;
  delivery.listen('activitychange', () => { assert.fail('must not be called'); });
  delivery.emit('activitychange', params);
  assert.equal(errors.length, 1);
  assert.equal(errors[0][1], 'activitychange');
});

test('the same function twice is two subscriptions and remove is idempotent', () => {
  const { delivery } = setup();
  let calls = 0;
  const callback = () => { calls += 1; };
  const first = delivery.listen('enabledchange', callback);
  const second = delivery.listen('enabledchange', callback);
  delivery.emit('enabledchange', true);
  assert.equal(calls, 2);
  first.remove();
  first.remove();
  delivery.emit('enabledchange', true);
  assert.equal(calls, 3);
  second.remove();
  delivery.emit('enabledchange', true);
  assert.equal(calls, 3);
});

test('adding or removing during an emit only affects the next one', () => {
  const { delivery } = setup();
  const seen = [];
  let second;
  const first = delivery.listen('enabledchange', () => {
    seen.push('first');
    first.remove();
    second.remove();
    delivery.listen('enabledchange', () => { seen.push('added'); });
  });
  second = delivery.listen('enabledchange', () => { seen.push('second'); });
  delivery.emit('enabledchange', true);
  assert.deepEqual(seen, ['first', 'second']);
  delivery.emit('enabledchange', true);
  assert.deepEqual(seen, ['first', 'second', 'added']);
});

test('idle waits for a pending async listener without holding up other deliveries', async () => {
  const { delivery } = setup();
  const seen = [];
  let finish;
  delivery.listen('enabledchange', (enabled) => {
    seen.push(enabled);
    return enabled ? new Promise((resolve) => { finish = resolve; }) : undefined;
  });
  delivery.defineBackgroundTask(async ({ name }) => { seen.push(name); });
  delivery.emit('enabledchange', true);
  delivery.emit('enabledchange', false);
  delivery.emit('powersavechange', true);
  let idle = false;
  const waiting = delivery.idle().then(() => { idle = true; });
  await turn();
  assert.deepEqual(seen, [true, false, 'powersavechange']);
  assert.equal(idle, false);
  finish();
  await waiting;
});

test('idle resolves after a listener rejects, once the rejection is reported', async () => {
  const { delivery, errors } = setup();
  const failure = new Error('upload failed');
  delivery.listen('enabledchange', async () => { await turn(); throw failure; });
  delivery.emit('enabledchange', true);
  await delivery.idle();
  assert.deepEqual(errors, [[failure, 'enabledchange']]);
});

test('idle also waits for a listener promise added while it waits', async () => {
  const { delivery } = setup();
  const finish = [];
  delivery.listen('enabledchange', () => new Promise((resolve) => { finish.push(resolve); }));
  delivery.emit('enabledchange', true);
  let idle = false;
  const waiting = delivery.idle().then(() => { idle = true; });
  await turn();
  delivery.emit('enabledchange', false);
  finish[0]();
  await turn();
  assert.equal(idle, false);
  finish[1]();
  await waiting;
});
