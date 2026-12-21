const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { createExpoStore } = require('../build/src/expo/store.js');

/** The async methods of expo-sqlite that the store uses, on Node's own SQLite. */
function adapt(db) {
  const adapter = {
    execAsync: async (sql) => { db.exec(sql); },
    runAsync: async (sql, params) => {
      const { changes, lastInsertRowid } = db.prepare(sql).run(...params);
      return { changes: Number(changes), lastInsertRowId: Number(lastInsertRowid) };
    },
    getFirstAsync: async (sql, params) => db.prepare(sql).get(...params) ?? null,
    getAllAsync: async (sql, params) => db.prepare(sql).all(...params),
    withTransactionAsync: async (task) => {
      db.exec('BEGIN');
      try { await task(); db.exec('COMMIT'); } catch (error) { db.exec('ROLLBACK'); throw error; }
    },
    closeAsync: async () => { db.close(); },
  };
  return adapter;
}

function file(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'locoray-'));
  t.after(() => fs.rmSync(directory, { recursive: true }));
  return path.join(directory, 'locoray.db');
}
const openAt = (name) => async () => adapt(new DatabaseSync(name));

const location = (uuid, timestamp) => ({
  uuid, timestamp, isMoving: true, odometer: 1.5, event: null, extras: { note: "it's; DROP TABLE" },
  activity: { type: 'unknown', confidence: 0 },
  coords: { latitude: 1, longitude: 2, accuracy: null, altitude: null, speed: null, heading: null },
});
const uuids = async (store, query = {}) => (await store.listLocations(query)).map((l) => l.uuid);
async function filled(t) {
  const store = createExpoStore(openAt(file(t)));
  for (const [uuid, timestamp] of [['a', 10], ['b', 30], ['c', 10], ['d', 20]]) {
    await store.insertLocation(location(uuid, timestamp));
  }
  return store;
}

test('lists newest first, breaks ties by insertion, includes since and applies limit', async (t) => {
  const store = await filled(t);
  assert.deepEqual(await uuids(store), ['b', 'd', 'c', 'a']);
  assert.deepEqual(await uuids(store, { since: 20 }), ['b', 'd']);
  assert.deepEqual(await uuids(store, { limit: 1 }), ['b']);
  assert.deepEqual(await uuids(store, { limit: 0 }), []);
  assert.deepEqual((await store.listLocations({ limit: 1 }))[0], location('b', 30));
});

test('counts and deletes', async (t) => {
  const store = await filled(t);
  assert.equal(await store.countLocations(), 4);
  await store.deleteLocation('b');
  await store.deleteLocation('missing');
  assert.equal(await store.countLocations(), 3);
  await store.deleteAllLocations();
  assert.equal(await store.countLocations(), 0);
});

test('prunes by age, then by number', async (t) => {
  const store = await filled(t);
  await store.pruneLocations({ olderThan: 0, keep: 3 });
  assert.deepEqual(await uuids(store), ['b', 'd', 'c']);
  await store.pruneLocations({ olderThan: 20, keep: 3 });
  assert.deepEqual(await uuids(store), ['b', 'd']);
  await store.pruneLocations({ olderThan: 0, keep: 0 });
  assert.deepEqual(await uuids(store), []);
});

test('locations and state survive reopening the file', async (t) => {
  const name = file(t);
  const first = createExpoStore(openAt(name));
  assert.equal(await first.readState(), null);
  await first.writeState('one');
  await first.writeState('two');
  await first.insertLocation(location('a', 1));
  const second = createExpoStore(openAt(name));
  assert.equal(await second.readState(), 'two');
  assert.deepEqual(await uuids(second), ['a']);
});

test('opens once for concurrent calls, uses WAL and records a schema version', async (t) => {
  const name = file(t);
  let opens = 0;
  const store = createExpoStore(async () => { opens += 1; return openAt(name)(); });
  assert.equal(opens, 0);
  await Promise.all([store.countLocations(), store.readState(), store.insertLocation(location('a', 1))]);
  assert.equal(opens, 1);
  const db = new DatabaseSync(name);
  assert.equal(db.prepare('PRAGMA journal_mode').get().journal_mode, 'wal');
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 1);
  db.close();
});

test('a failed open rejects that call and is retried by the next one', async (t) => {
  const name = file(t);
  let attempts = 0;
  const store = createExpoStore(async () => {
    attempts += 1;
    if (attempts === 1) throw new Error('disk is locked');
    return openAt(name)();
  });
  await assert.rejects(store.countLocations(), /disk is locked/);
  assert.equal(await store.countLocations(), 0);
});

test('an unreadable row is skipped', async (t) => {
  const name = file(t);
  const store = createExpoStore(openAt(name));
  await store.insertLocation(location('good', 1));
  await store.insertLocation(location('broken', 2));
  await store.insertLocation(location('odd', 3));
  const db = new DatabaseSync(name);
  db.prepare('UPDATE locations SET record = ? WHERE uuid = ?').run('{"uuid":', 'broken');
  db.prepare('UPDATE locations SET record = ? WHERE uuid = ?').run('null', 'odd');
  db.close();
  assert.deepEqual(await uuids(store), ['good']);
});
