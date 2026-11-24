import { DatabaseSync } from 'node:sqlite';

export type Database = DatabaseSync;

const SQLITE_BUSY = 5;

function isBusy(error: unknown): boolean {
  if (!(error instanceof Error) || !('errcode' in error)) return false;
  // Extended result codes keep the primary code in the low byte.
  return typeof error.errcode === 'number' && (error.errcode & 0xff) === SQLITE_BUSY;
}

function blockingSleep(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * Open a service-owned database. Several Finance workers (separate containers, one
 * kernel, one named volume) may open the same file at the same moment, so switching to
 * WAL and migrating both tolerate a concurrent writer.
 */
export function openDatabase(path: string, migrations: readonly string[]): Database {
  const db = new DatabaseSync(path, { timeout: 2_000 });
  for (let attempt = 0; ; attempt += 1) {
    try {
      db.exec('PRAGMA journal_mode = WAL');
      break;
    } catch (error) {
      if (!isBusy(error) || attempt >= 20) throw error;
      blockingSleep(100);
    }
  }
  // FULL: a committed effect is on disk before we ACK the message.
  db.exec('PRAGMA synchronous = FULL');
  db.exec('PRAGMA foreign_keys = ON');
  migrate(db, migrations);
  return db;
}

/**
 * BEGIN IMMEDIATE takes the write lock up front. A deferred transaction that reads and then
 * writes can fail with SQLITE_BUSY immediately, ignoring the busy timeout.
 */
export function transaction<T>(db: Database, work: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}

function migrate(db: Database, migrations: readonly string[]): void {
  transaction(db, () => {
    const row = db.prepare('PRAGMA user_version').get();
    const current = Number(row?.['user_version'] ?? 0);
    if (current > migrations.length) {
      throw new Error(`database version ${current} is newer than this build`);
    }
    for (const sql of migrations.slice(current)) db.exec(sql);
    db.exec(`PRAGMA user_version = ${migrations.length}`);
  });
}
