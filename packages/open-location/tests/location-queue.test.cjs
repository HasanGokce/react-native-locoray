const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createFakeEngine, fakePosition } = require('../build/src/testing/fake-engine.js');
const { createLocation, createLocationQueue } = require('../build/src/location-queue.js');

const DAY = 86_400_000;
const retention = { maxRecords: 1000, maxDaysToPersist: 3 };
const activity = { type: 'walking', confidence: 80 };

const make = (uuid, timestamp, extra = {}) => createLocation({
  uuid, position: fakePosition(41, 29, timestamp), isMoving: true, activity, odometer: 0, event: null, ...extra,
});
const setup = () => {
  const engine = createFakeEngine();
  const errors = [];
  const queue = createLocationQueue(engine.store, (e) => errors.push(e));
  return { engine, queue, errors, now: engine.now() };
};
const uuids = async (queue, now, query, r = retention) => (await queue.list(query, r, now)).map((l) => l.uuid);
const rejectsCode = (promise, code) =>
  assert.rejects(promise, (e) => e.name === 'LocorayError' && e.code === code);

test('createLocation has exactly the documented shape and is detached', () => {
  const position = fakePosition(41, 29, 1000, { altitude: 40 });
  const act = { type: 'still', confidence: 10 };
  const extras = { a: { b: 1 } };
  const loc = createLocation({ uuid: 'u', position, isMoving: false, activity: act, odometer: 5, event: 'heartbeat', extras });
  assert.deepEqual(Object.keys(loc).sort(), ['activity', 'coords', 'event', 'extras', 'isMoving', 'odometer', 'timestamp', 'uuid']);
  assert.deepEqual(Object.keys(loc.coords).sort(), ['accuracy', 'altitude', 'heading', 'latitude', 'longitude', 'speed']);
  assert.equal(loc.timestamp, 1000);
  assert.equal(loc.event, 'heartbeat');
  position.coords.latitude = 0; act.type = 'walking'; extras.a.b = 2;
  assert.equal(loc.coords.latitude, 41);
  assert.equal(loc.activity.type, 'still');
  assert.deepEqual(loc.extras, { a: { b: 1 } });
});

test('createLocation: extras default to null; bad extras are invalid-argument', () => {
  assert.equal(make('u', 1).extras, null);
  assert.equal(make('u', 1, { extras: null }).extras, null);
  const circular = {}; circular.self = circular;
  for (const extras of [circular, { n: 1n }, [1], 'text', 5, new Date(), new Map()]) {
    assert.throws(() => make('u', 1, { extras }), (e) => e.code === 'invalid-argument');
  }
});

test('add inserts before it prunes and resolves after both', async () => {
  const { engine, queue, now } = setup();
  await queue.add(make('a', now), retention, now);
  const names = engine.calls.map((c) => c.name).filter((n) => n.startsWith('store.'));
  assert.deepEqual(names, ['store.insertLocation', 'store.pruneLocations']);
  assert.deepEqual(engine.calls[1].args, [{ olderThan: now - 3 * DAY, keep: 1000 }]);
  assert.equal(engine.device.rows.length, 1);
});

test('add prunes by age and by count', async () => {
  const { queue, now } = setup();
  await queue.add(make('old', now - 4 * DAY), retention, now);
  assert.equal(await queue.count(retention, now), 0);
  const small = { maxRecords: 2, maxDaysToPersist: 3 };
  for (const [u, t] of [['a', now - 3], ['b', now - 2], ['c', now - 1]]) await queue.add(make(u, t), small, now);
  assert.deepEqual(await uuids(queue, now, undefined, small), ['c', 'b']);
});

test('a failed insert rejects', async () => {
  const { engine, queue, now, errors } = setup();
  engine.failNext('insertLocation', new Error('disk full'));
  await assert.rejects(queue.add(make('a', now), retention, now), /disk full/);
  assert.equal(engine.device.rows.length, 0);
  assert.equal(errors.length, 0);
});

test('a failed prune after a good insert is reported, not thrown', async () => {
  const { engine, queue, now, errors } = setup();
  const failure = new Error('prune broke');
  engine.failNext('pruneLocations', failure);
  await queue.add(make('a', now), retention, now);
  assert.equal(engine.device.rows.length, 1);
  assert.deepEqual(errors, [failure]);
});

test('list and count prune first, and survive a prune failure', async () => {
  const { engine, queue, now, errors } = setup();
  engine.device.rows.push(JSON.stringify(make('old', now - 10 * DAY)), JSON.stringify(make('new', now)));
  assert.deepEqual(await uuids(queue, now), ['new']);
  assert.equal(engine.calls[0].name, 'store.pruneLocations');
  engine.device.rows.push(JSON.stringify(make('old2', now - 10 * DAY)));
  assert.equal(await queue.count(retention, now), 1);

  const failure = new Error('nope');
  engine.failNext('pruneLocations', failure);
  assert.deepEqual(await uuids(queue, now), ['new']);
  engine.failNext('pruneLocations', failure);
  assert.equal(await queue.count(retention, now), 1);
  assert.equal(errors.length, 2);
});

test('list: since is inclusive, limit applies, newest first', async () => {
  const { queue, now } = setup();
  for (const [u, t] of [['a', now - 30], ['b', now - 20], ['c', now - 10]]) await queue.add(make(u, t), retention, now);
  assert.deepEqual(await uuids(queue, now, {}), ['c', 'b', 'a']);
  assert.deepEqual(await uuids(queue, now, { since: now - 20 }), ['c', 'b']);
  assert.deepEqual(await uuids(queue, now, { limit: 1 }), ['c']);
  assert.deepEqual(await uuids(queue, now, { since: undefined, limit: undefined }), ['c', 'b', 'a']);
  assert.deepEqual(await uuids(queue, now, { since: 0 }), ['c', 'b', 'a']);
});

test('list rejects invalid queries before touching the store', async () => {
  const { engine, queue, now } = setup();
  for (const query of [{ since: -1 }, { since: NaN }, { since: Infinity }, { since: '1' },
    { limit: 0 }, { limit: 1.5 }, { limit: -2 }, { limit: NaN }, { limit: '3' }, 'x', null]) {
    await rejectsCode(queue.list(query, retention, now), 'invalid-argument');
  }
  assert.equal(engine.calls.length, 0);
});

test('destroy validates the uuid; unknown uuids are fine', async () => {
  const { queue, now } = setup();
  await queue.add(make('a', now), retention, now);
  await queue.add(make('b', now + 1), retention, now);
  for (const uuid of ['', 5, null, undefined]) await rejectsCode(queue.destroy(uuid), 'invalid-argument');
  await queue.destroy('nope');
  await queue.destroy('a');
  assert.deepEqual(await uuids(queue, now), ['b']);
  await queue.destroyAll();
  assert.equal(await queue.count(retention, now), 0);
});

test('a second engine on the same device sees stored locations', async () => {
  const { queue, now, engine } = setup();
  await queue.add(make('a', now, { extras: { k: 'v' } }), retention, now);
  const second = createFakeEngine({ device: engine.device });
  const other = createLocationQueue(second.store, () => {});
  const [loc] = await other.list(undefined, retention, now);
  assert.equal(loc.uuid, 'a');
  assert.deepEqual(loc.extras, { k: 'v' });
});
