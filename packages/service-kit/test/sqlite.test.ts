import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, processOnce, PROCESSED_EVENTS_SQL, transaction } from '../src/index.ts';

let dir: string;
let path: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'campusflow-sqlite-'));
  path = join(dir, 'test.db');
});
afterEach(() => rmSync(dir, { recursive: true }));

const MIGRATIONS = [`${PROCESSED_EVENTS_SQL} CREATE TABLE effects (id TEXT PRIMARY KEY);`];
const count = (db: ReturnType<typeof openDatabase>, table: string) =>
  Number(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()?.['n']);

describe('openDatabase', () => {
  it('uses WAL and full sync, and migrates only once', () => {
    const first = openDatabase(path, MIGRATIONS);
    expect(first.prepare('PRAGMA journal_mode').get()?.['journal_mode']).toBe('wal');
    expect(first.prepare('PRAGMA synchronous').get()?.['synchronous']).toBe(2);
    const second = openDatabase(path, [...MIGRATIONS, 'CREATE TABLE later (id TEXT)']);
    expect(count(second, 'later')).toBe(0);
    first.close();
    second.close();
  });

  it('refuses a database from a newer build', () => {
    openDatabase(path, [...MIGRATIONS, 'CREATE TABLE later (id TEXT)']).close();
    expect(() => openDatabase(path, MIGRATIONS)).toThrow(/newer/);
  });

  it('rolls back a failed transaction completely', () => {
    const db = openDatabase(path, MIGRATIONS);
    expect(() =>
      transaction(db, () => {
        db.exec("INSERT INTO effects VALUES ('a')");
        throw new Error('boom');
      }),
    ).toThrow('boom');
    expect(count(db, 'effects')).toBe(0);
    db.close();
  });
});

describe('processOnce', () => {
  const input = { runId: 'run', eventId: 'event', workerId: 'w1', attemptId: 'a1' };

  it('applies one effect for repeated deliveries and returns the original effect ID', () => {
    const db = openDatabase(path, MIGRATIONS);
    const effect = () => {
      db.exec("INSERT INTO effects VALUES ('fee-1')");
      return 'fee-1';
    };
    expect(processOnce(db, input, effect)).toEqual({ duplicate: false, effectId: 'fee-1' });
    expect(processOnce(db, { ...input, workerId: 'w2', attemptId: 'a2' }, effect)).toEqual({
      duplicate: true,
      effectId: 'fee-1',
    });
    expect(count(db, 'effects')).toBe(1);
    expect(db.prepare('SELECT worker_id FROM processed_events').get()?.['worker_id']).toBe('w1');
    db.close();
  });

  it('keeps runs separate', () => {
    const db = openDatabase(path, MIGRATIONS);
    let n = 0;
    const effect = () => `fee-${(n += 1)}`;
    processOnce(db, input, effect);
    expect(processOnce(db, { ...input, runId: 'other' }, effect).duplicate).toBe(false);
    db.close();
  });

  it('leaves no processed row when the effect fails, so a redelivery can succeed', () => {
    const db = openDatabase(path, MIGRATIONS);
    expect(() =>
      processOnce(db, input, () => {
        throw new Error('disk');
      }),
    ).toThrow('disk');
    expect(count(db, 'processed_events')).toBe(0);
    expect(processOnce(db, input, () => 'ok').duplicate).toBe(false);
    db.close();
  });
});
