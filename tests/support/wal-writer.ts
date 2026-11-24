/** Runs inside a container: processes the same 200 events as every sibling container. */
import { openDatabase, processOnce, PROCESSED_EVENTS_SQL } from '@campusflow/service-kit';

const workerId = process.env['WORKER_ID'] ?? 'unknown';
const db = openDatabase('/data/wal.db', [
  `${PROCESSED_EVENTS_SQL} CREATE TABLE effects (id TEXT PRIMARY KEY, worker_id TEXT NOT NULL);`,
]);
const insert = db.prepare('INSERT INTO effects VALUES (?, ?)');

// A common start time, so the containers contend instead of running one after another.
const wait = Number(process.env['START_AT'] ?? 0) - Date.now();
if (wait > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, wait);

const offset = Number(process.env['OFFSET'] ?? 0);
let committed = 0;
let duplicates = 0;
for (let i = 0; i < 200; i += 1) {
  // Same 200 events for everyone, different order: otherwise the leader always commits first.
  const eventId = `event-${(i + offset) % 200}`;
  const result = processOnce(
    db,
    { runId: 'wal', eventId, workerId, attemptId: `${workerId}-${i}` },
    () => {
      insert.run(eventId, workerId);
      return eventId;
    },
  );
  if (result.duplicate) duplicates += 1;
  else committed += 1;
  // Yield so that the containers really interleave.
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2);
}
const mode = db.prepare('PRAGMA journal_mode').get()?.['journal_mode'];
const integrity = db.prepare('PRAGMA integrity_check').get()?.['integrity_check'];
const effects = Number(db.prepare('SELECT COUNT(*) AS n FROM effects').get()?.['n']);
db.close();
console.log(JSON.stringify({ workerId, committed, duplicates, mode, integrity, effects }));
