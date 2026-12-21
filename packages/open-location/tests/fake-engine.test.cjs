const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createFakeEngine } = require('../build/src/testing/fake-engine.js');
const { distanceBetween } = require('../build/src/geo.js');

const location = (uuid, timestamp) => ({
  uuid, timestamp, isMoving: true, odometer: 0, event: null, extras: null,
  activity: { type: 'unknown', confidence: 0 },
  coords: { latitude: 0, longitude: 0, accuracy: null, altitude: null, speed: null, heading: null },
});

test('the store lists newest first, breaks ties by insertion and includes since', async () => {
  const { store } = createFakeEngine();
  for (const [uuid, timestamp] of [['a', 10], ['b', 30], ['c', 10], ['d', 20]]) {
    await store.insertLocation(location(uuid, timestamp));
  }
  const uuids = async (query) => (await store.listLocations(query)).map((l) => l.uuid);
  assert.deepEqual(await uuids({}), ['b', 'd', 'c', 'a']);
  assert.deepEqual(await uuids({ since: 20 }), ['b', 'd']);
  assert.deepEqual(await uuids({ limit: 1 }), ['b']);
  await store.pruneLocations({ olderThan: 0, keep: 3 });
  assert.deepEqual(await uuids({}), ['b', 'd', 'c']);
  await store.pruneLocations({ olderThan: 20, keep: 3 });
  assert.deepEqual(await uuids({}), ['b', 'd']);
});

test('a second engine on the same device sees what the first one stored', async () => {
  const first = createFakeEngine();
  await first.store.writeState('saved');
  await first.setWake(first.now() + 5);
  const second = createFakeEngine({ device: first.device });
  assert.equal(await second.store.readState(), 'saved');
  const events = [];
  second.setEventHandler(async (event) => { events.push(event); });
  assert.equal(await second.fireWake(), true);
  assert.equal(await second.fireWake(), false);
  assert.deepEqual(events, [{ type: 'wake' }]);
});

test('failNext rejects exactly one call', async () => {
  const engine = createFakeEngine();
  engine.failNext('startSession');
  await assert.rejects(engine.startSession({ stopOnTerminate: false }));
  await engine.startSession({ stopOnTerminate: false });
  assert.deepEqual(engine.device.session, { stopOnTerminate: false });
});

test('one degree of latitude is about 111 km', () => {
  const metres = distanceBetween({ latitude: 0, longitude: 0 }, { latitude: 1, longitude: 0 });
  assert.ok(Math.abs(metres - 111_195) < 5);
});
