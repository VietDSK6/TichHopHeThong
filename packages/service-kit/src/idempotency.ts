import { transaction, type Database } from './sqlite.ts';

/** Every consumer database includes this table in its first migration. */
export const PROCESSED_EVENTS_SQL = `
  CREATE TABLE processed_events (
    run_id       TEXT NOT NULL,
    event_id     TEXT NOT NULL,
    effect_id    TEXT NOT NULL,
    worker_id    TEXT NOT NULL,
    attempt_id   TEXT NOT NULL,
    committed_at TEXT NOT NULL,
    PRIMARY KEY (run_id, event_id)
  );
`;

export interface ProcessedEvent {
  runId: string;
  eventId: string;
  effectId: string;
  workerId: string;
  attemptId: string;
  committedAt: string;
}

export interface ProcessOnceInput {
  runId: string;
  eventId: string;
  workerId: string;
  attemptId: string;
}

export interface ProcessOnceResult {
  duplicate: boolean;
  effectId: string;
}

/**
 * Apply a business effect at most once per (run, event). The check, the effect and the
 * processed_events row share one immediate transaction, so two workers holding copies of
 * the same event serialize here and the second one sees a duplicate.
 */
export function processOnce(
  db: Database,
  input: ProcessOnceInput,
  applyEffect: () => string,
): ProcessOnceResult {
  return transaction(db, () => {
    const existing = db
      .prepare('SELECT effect_id FROM processed_events WHERE run_id = ? AND event_id = ?')
      .get(input.runId, input.eventId);
    if (existing) return { duplicate: true, effectId: String(existing['effect_id']) };

    const effectId = applyEffect();
    db.prepare(
      `INSERT INTO processed_events
         (run_id, event_id, effect_id, worker_id, attempt_id, committed_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(
      input.runId,
      input.eventId,
      effectId,
      input.workerId,
      input.attemptId,
      new Date().toISOString(),
    );
    return { duplicate: false, effectId };
  });
}
