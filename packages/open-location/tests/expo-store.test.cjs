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

/**
 * One file with the rules of expo-sqlite's native code: errors of prepared statements begin with
 * the SQLite code, `execAsync` gives the bare message, iOS puts the failed function in front, and
 * an open database cannot be deleted. `before` runs ahead of every use of a connection.
 */
function device(t) {
  const name = file(t);
  const world = { name, opens: 0, deletes: 0, logs: [], open: new Set(), before: async () => {} };
  const native = (method, run) => async (...args) => {
    await world.before(method, ...args);
    try {
      return await run(...args);
    } catch (error) {
      if (error.errcode === undefined) throw error;
      const reason = method === 'execAsync' ? error.message : `Error code ${error.errcode}: ${error.message}`;
      throw new Error(`Calling the '${method}' function has failed\n→ Caused by: ${reason}`);
    }
  };
  const connect = async () => {
    world.opens += 1;
    const db = new DatabaseSync(name);
    const plain = adapt(db);
    const connection = Object.fromEntries(Object.entries(plain).map(([method, run]) => [method, native(method, run)]));
    connection.withTransactionAsync = plain.withTransactionAsync;
    connection.closeAsync = async () => { db.close(); world.open.delete(connection); };
    world.open.add(connection);
    return connection;
  };
  const remove = async () => {
    world.deletes += 1;
    if (world.open.size > 0) throw new Error('Unable to delete database that is currently open');
    for (const suffix of ['', '-wal', '-shm']) fs.rmSync(name + suffix, { force: true });
  };
  world.store = () => createExpoStore(connect, remove, (message) => { world.logs.push(message); });
  world.close = async () => { for (const connection of world.open) await connection.closeAsync(); };
  return world;
}

/** Leaves the first page, with the schema, readable: the damage shows only in a later query. */
async function damageRows(world) {
  await world.store().insertLocation(location('old', 1));
  await world.close();
  const bytes = fs.readFileSync(world.name);
  fs.writeFileSync(world.name, bytes.fill(0xff, 4096));
  world.opens = 0;
}
const malformed = new Error('Error code 11: database disk image is malformed');

test('a file that is not a database is replaced on opening, once for concurrent calls', async (t) => {
  const world = device(t);
  fs.writeFileSync(world.name, 'garbage '.repeat(2000));
  const store = world.store();
  await Promise.all([store.insertLocation(location('a', 1)), store.writeState('on'), store.countLocations()]);
  assert.deepEqual(await uuids(store), ['a']);
  assert.equal(await store.readState(), 'on');
  assert.deepEqual([world.opens, world.deletes, world.open.size, world.logs.length], [2, 1, 1, 1]);
});

test('a damaged schema is replaced on opening', async (t) => {
  const world = device(t);
  await world.store().writeState('old');
  await world.close();
  const db = new DatabaseSync(world.name, { defensive: false });
  db.exec("PRAGMA writable_schema = ON; UPDATE sqlite_schema SET rootpage = 999 WHERE name = 'locations'");
  db.close();
  assert.equal(await world.store().readState(), null);
  assert.equal(world.deletes, 1);
});

test('damage that shows in a later query is replaced, and the failed calls run again', async (t) => {
  const world = device(t);
  await damageRows(world);
  const store = world.store();
  await Promise.all([store.insertLocation(location('a', 2)), store.writeState('on'), store.insertLocation(location('b', 3))]);
  assert.deepEqual(await uuids(store), ['b', 'a']);
  assert.equal(await store.readState(), 'on');
  assert.deepEqual([world.opens, world.deletes, world.logs.length], [2, 1, 1]);
  assert.doesNotMatch(world.logs[0], /latitude|\d/);
});

test('the damaged database is closed only after the calls that use it, and later calls wait', async (t) => {
  const world = device(t);
  const store = world.store();
  await store.insertLocation(location('old', 1));
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let failed = false;
  world.before = async (method, sql) => {
    if (sql.startsWith('SELECT COUNT')) await gate;
    if (sql.startsWith('INSERT INTO state') && !failed) { failed = true; throw malformed; }
  };
  const slow = store.countLocations();
  const write = store.writeState('on');
  await new Promise(setImmediate);
  const late = uuids(store);
  await new Promise(setImmediate);
  assert.deepEqual([world.open.size, world.opens, world.deletes], [1, 1, 0]);
  release();
  assert.equal(await slow, 1);
  await write;
  assert.deepEqual(await late, []);
  assert.deepEqual([world.opens, world.deletes], [2, 1]);
});

test('lasting damage is replaced once, then reported to every call', async (t) => {
  const world = device(t);
  world.before = async (method, sql) => { if (sql.startsWith('SELECT')) throw malformed; };
  const store = world.store();
  await assert.rejects(store.countLocations(), /malformed/);
  await assert.rejects(store.readState(), /malformed/);
  assert.deepEqual([world.opens, world.deletes, world.logs.length], [2, 1, 1]);
});

test('a database that cannot be deleted is tried once, and the calls report the damage', async (t) => {
  const world = device(t);
  await damageRows(world);
  const store = world.store();
  world.open.add({ closeAsync: async () => {} });
  await assert.rejects(store.countLocations(), /malformed/);
  await assert.rejects(store.countLocations(), /malformed/);
  assert.deepEqual([world.deletes, world.logs.length], [1, 1]);
});

test('no other error deletes the database', async (t) => {
  const messages = [
    'Error code 1: SQL logic error', 'Error code 3: access permission denied', 'Error code 5: database is locked',
    'Error code 6: database table is locked', 'Error code 8: attempt to write a readonly database',
    'Error code 10: disk I/O error', 'Error code 13: database or disk is full', 'Error code 14: unable to open database file',
    'Error code 110: something new', 'Error code 1: database disk image is malformed', 'Error code 8458: disk I/O error',
    'database is locked', 'disk I/O error', 'Could not open database', 'Access to closed resource', 'unknown',
  ];
  for (const message of messages) {
    for (const start of ['PRAGMA journal_mode', 'SELECT COUNT']) {
      const world = device(t);
      const keeper = world.store();
      await keeper.insertLocation(location('kept', 1));
      await world.close();
      let failures = 1;
      world.before = async (method, sql) => { if (sql.startsWith(start) && failures-- > 0) throw new Error(message); };
      const store = world.store();
      await assert.rejects(store.countLocations(), { message });
      assert.equal(await store.countLocations(), 1);
      assert.deepEqual([world.deletes, world.logs], [0, []], message);
    }
  }
});

test('damage is recognised in every form the native code reports it', async (t) => {
  for (const reason of ['Error code 11: malformed database schema (x)', 'Error code 26: file is not a database',
    'Error code 779: database disk image is malformed', 'database disk image is malformed', 'file is not a database',
    'malformed database schema (locations) - invalid rootpage']) {
    for (const message of [reason, `Calling the 'execAsync' function has failed\n→ Caused by: ${reason}`]) {
      const world = device(t);
      let failures = 1;
      world.before = async (method, sql) => { if (sql.startsWith('SELECT') && failures-- > 0) throw new Error(message); };
      assert.equal(await world.store().countLocations(), 0);
      assert.equal(world.deletes, 1, message);
    }
  }
});
