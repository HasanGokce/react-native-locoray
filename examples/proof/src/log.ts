import * as SQLite from 'expo-sqlite';
import { AppState } from 'react-native';

import { capRows, type LogRow } from './summary.cjs';

const MAX_ROWS = 5000;
let db: SQLite.SQLiteDatabase | null = null;

/** Opens the database on first use, so a task started without UI can log too. */
function open(): SQLite.SQLiteDatabase {
  if (!db) {
    db = SQLite.openDatabaseSync('proof-log.db');
    db.execSync('CREATE TABLE IF NOT EXISTS log (ts INTEGER NOT NULL, source TEXT NOT NULL, appState TEXT NOT NULL, detail TEXT NOT NULL)');
  }
  return db;
}

function currentAppState(): LogRow['appState'] {
  const state = AppState.currentState;
  if (state === 'active') return 'active';
  if (state === 'background' || state === 'inactive') return 'background';
  return 'headless';
}

export function append(row: Pick<LogRow, 'source' | 'detail'>): void {
  try {
    const database = open();
    database.runSync('INSERT INTO log (ts, source, appState, detail) VALUES (?, ?, ?, ?)', [
      Date.now(),
      row.source,
      currentAppState(),
      row.detail,
    ]);
    const count = database.getFirstSync<{ n: number }>('SELECT COUNT(*) AS n FROM log')?.n ?? 0;
    const overflow = capRows(count, MAX_ROWS);
    if (overflow > 0) {
      database.runSync('DELETE FROM log WHERE rowid IN (SELECT rowid FROM log ORDER BY ts ASC LIMIT ?)', [overflow]);
    }
  } catch (error) {
    console.warn('[proof] log append failed', error);
  }
}

/** Newest first. */
export function read(limit: number): LogRow[] {
  return open().getAllSync<LogRow>('SELECT ts, source, appState, detail FROM log ORDER BY ts DESC LIMIT ?', [limit]);
}

export function clear(): void {
  open().runSync('DELETE FROM log');
}
