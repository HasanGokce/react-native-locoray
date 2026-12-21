import type { SQLiteDatabase } from 'expo-sqlite';
import type { EngineStore } from '../engine.js';
import type { Location } from '../types.js';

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

export function createExpoStore(open: () => Promise<StoreDatabase>): EngineStore {
  let database: Promise<StoreDatabase> | undefined;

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

  return {
    async insertLocation(location) {
      await (await use()).runAsync(
        'INSERT INTO locations (uuid, timestamp, record) VALUES (?, ?, ?)',
        [location.uuid, location.timestamp, JSON.stringify(location)],
      );
    },
    async listLocations({ since, limit }) {
      const order = 'ORDER BY timestamp DESC, seq DESC LIMIT ?';
      // SQLite reads a negative limit as no limit.
      const maximum = limit ?? -1;
      const db = await use();
      const rows = since === undefined
        ? await db.getAllAsync<{ record: string }>(`SELECT record FROM locations ${order}`, [maximum])
        : await db.getAllAsync<{ record: string }>(
          `SELECT record FROM locations WHERE timestamp >= ? ${order}`, [since, maximum]);
      return rows.flatMap((row) => readRecord(row.record));
    },
    async countLocations() {
      const row = await (await use()).getFirstAsync<{ total: number }>('SELECT COUNT(*) AS total FROM locations', []);
      return row?.total ?? 0;
    },
    async deleteLocation(uuid) {
      await (await use()).runAsync('DELETE FROM locations WHERE uuid = ?', [uuid]);
    },
    async deleteAllLocations() {
      await (await use()).runAsync('DELETE FROM locations', []);
    },
    async pruneLocations({ olderThan, keep }) {
      // One statement, so it is atomic without a transaction that other calls could enter.
      await (await use()).runAsync(
        `DELETE FROM locations WHERE seq NOT IN (
          SELECT seq FROM locations WHERE timestamp >= ? ORDER BY timestamp DESC, seq DESC LIMIT ?
        )`,
        [olderThan, keep],
      );
    },
    async readState() {
      const row = await (await use()).getFirstAsync<{ value: string }>('SELECT value FROM state WHERE id = 1', []);
      return row?.value ?? null;
    },
    async writeState(state) {
      await (await use()).runAsync(
        'INSERT INTO state (id, value) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET value = excluded.value',
        [state],
      );
    },
  };
}
