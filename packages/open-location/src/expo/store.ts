import type { SQLiteDatabase } from 'expo-sqlite';
import type { EngineStore } from '../engine.js';
import type { Location } from '../types.js';
import { messageOf } from './async.js';

/** The part of `expo-sqlite` the store uses. */
export type StoreDatabase = Pick<
  SQLiteDatabase,
  'execAsync' | 'runAsync' | 'getFirstAsync' | 'getAllAsync' | 'withTransactionAsync' | 'closeAsync'
>;

const SCHEMA_VERSION = 1;
const SCHEMA = `
  CREATE TABLE locations (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    uuid TEXT NOT NULL UNIQUE,
    timestamp INTEGER NOT NULL,
    record TEXT NOT NULL
  );
  CREATE INDEX locations_timestamp ON locations (timestamp);
  CREATE TABLE state (id INTEGER PRIMARY KEY CHECK (id = 1), value TEXT NOT NULL);
  PRAGMA user_version = ${SCHEMA_VERSION};
`;

async function prepare(db: StoreDatabase): Promise<void> {
  await db.execAsync('PRAGMA journal_mode = WAL');
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version', []);
  if ((row?.user_version ?? 0) < SCHEMA_VERSION) {
    await db.withTransactionAsync(() => db.execAsync(SCHEMA));
  }
}

function isLocation(value: unknown): value is Location {
  return typeof value === 'object' && value !== null
    && 'uuid' in value && typeof value.uuid === 'string'
    && 'timestamp' in value && typeof value.timestamp === 'number'
    && 'coords' in value && typeof value.coords === 'object' && value.coords !== null;
}

/** One damaged row must not hide the others, so it is skipped. */
function readRecord(record: string): Location[] {
  try {
    const value: unknown = JSON.parse(record);
    return isLocation(value) ? [value] : [];
  } catch {
    return [];
  }
}

/**
 * Whether SQLite reported SQLITE_CORRUPT (11) or SQLITE_NOTADB (26). Expo passes on only text:
 * `Error code <code>: ...` for prepared statements, SQLite's bare message for `execAsync`, both
 * possibly after a `Caused by: `. A code decides alone; its low byte is the primary code.
 */
function isDamage(error: unknown): boolean {
  const message = messageOf(error);
  const code = /(?:^|: )Error code (\d+)/.exec(message)?.[1];
  if (code !== undefined) return [11, 26].includes(Number(code) & 0xff);
  return /(?:^|: )(?:database disk image is malformed$|file is not a database$|malformed database schema \()/.test(message);
}

/**
 * `remove` deletes the closed database. That loses every stored location, so it happens only when
 * SQLite says that the file is damaged, and at most once. `logError` is told about it.
 */
export function createExpoStore(
  open: () => Promise<StoreDatabase>, remove: () => Promise<void>, logError: (message: string) => void,
): EngineStore {
  let database: Promise<StoreDatabase> | undefined;
  const active = new Set<Promise<unknown>>();
  let recovery: Promise<void> | undefined;

  const openAndPrepare = async (): Promise<StoreDatabase> => {
    const db = await open();
    try {
      await prepare(db);
      return db;
    } catch (error) {
      await db.closeAsync().catch(() => undefined);
      throw error;
    }
  };
  const use = (): Promise<StoreDatabase> => {
    database ??= openAndPrepare().catch((error: unknown) => {
      // The next call tries again.
      database = undefined;
      throw error;
    });
    return database;
  };

  /** Never rejects: when it fails, the calls that run again report the damage themselves. */
  const recover = async (): Promise<void> => {
    // Closing would break the calls that still use the database. New calls wait for the recovery.
    await Promise.allSettled(active);
    try {
      const damaged = await database;
      database = undefined;
      await damaged?.closeAsync();
      await remove();
      logError('the location database was damaged and is replaced by an empty one');
    } catch (error) {
      logError(`the damaged location database could not be replaced: ${messageOf(error)}`);
    }
  };
  const run = async <T>(query: (db: StoreDatabase) => Promise<T>): Promise<T> => {
    const recovered = recovery;
    // Without a recovery nothing may be awaited before the call is in `active`.
    if (recovered) await recovered;
    const attempt = use().then(query);
    active.add(attempt);
    try {
      return await attempt;
    } catch (error) {
      if (recovered || !isDamage(error)) throw error;
    } finally {
      active.delete(attempt);
    }
    recovery ??= recover();
    return run(query);
  };

  return {
    async insertLocation(location) {
      await run((db) => db.runAsync(
        'INSERT INTO locations (uuid, timestamp, record) VALUES (?, ?, ?)',
        [location.uuid, location.timestamp, JSON.stringify(location)],
      ));
    },
    async listLocations({ since, limit }) {
      const order = 'ORDER BY timestamp DESC, seq DESC LIMIT ?';
      // SQLite reads a negative limit as no limit.
      const maximum = limit ?? -1;
      const rows = await run((db) => (since === undefined
        ? db.getAllAsync<{ record: string }>(`SELECT record FROM locations ${order}`, [maximum])
        : db.getAllAsync<{ record: string }>(
          `SELECT record FROM locations WHERE timestamp >= ? ${order}`, [since, maximum])));
      return rows.flatMap((row) => readRecord(row.record));
    },
    async countLocations() {
      const row = await run((db) => (
        db.getFirstAsync<{ total: number }>('SELECT COUNT(*) AS total FROM locations', [])));
      return row?.total ?? 0;
    },
    async deleteLocation(uuid) {
      await run((db) => db.runAsync('DELETE FROM locations WHERE uuid = ?', [uuid]));
    },
    async deleteAllLocations() {
      await run((db) => db.runAsync('DELETE FROM locations', []));
    },
    async pruneLocations({ olderThan, keep }) {
      // One statement, so it is atomic without a transaction that other calls could enter.
      await run((db) => db.runAsync(
        `DELETE FROM locations WHERE seq NOT IN (
          SELECT seq FROM locations WHERE timestamp >= ? ORDER BY timestamp DESC, seq DESC LIMIT ?
        )`,
        [olderThan, keep],
      ));
    },
    async readState() {
      const row = await run((db) => (
        db.getFirstAsync<{ value: string }>('SELECT value FROM state WHERE id = 1', [])));
      return row?.value ?? null;
    },
    async writeState(state) {
      await run((db) => db.runAsync(
        'INSERT INTO state (id, value) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET value = excluded.value',
        [state],
      ));
    },
  };
}
