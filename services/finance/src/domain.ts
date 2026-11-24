import { randomUUID } from 'node:crypto';
import type { StudentEnrolledEvent } from '@campusflow/event-contracts';
import { PROCESSED_EVENTS_SQL, type Database } from '@campusflow/service-kit';

export const FINANCE_MIGRATIONS = [
  `
  ${PROCESSED_EVENTS_SQL}
  CREATE TABLE tuition_fees (
    fee_id        TEXT PRIMARY KEY,
    run_id        TEXT NOT NULL,
    event_id      TEXT NOT NULL,
    enrollment_id TEXT NOT NULL,
    student_id    TEXT NOT NULL,
    amount_vnd    INTEGER NOT NULL CHECK (amount_vnd > 0),
    status        TEXT NOT NULL CHECK (status = 'UNPAID'),
    created_at    TEXT NOT NULL,
    UNIQUE (run_id, event_id),
    UNIQUE (run_id, enrollment_id)
  );
  `,
];

/** BR-04: integer VND only. A fictional price, never an actual PTIT fee. */
export function calculateFee(credits: number, pricePerCreditVnd: number): number {
  if (!Number.isInteger(credits) || !Number.isInteger(pricePerCreditVnd)) {
    throw new RangeError('credits and price must be integers');
  }
  return credits * pricePerCreditVnd;
}

/** A tuition obligation, not a payment. */
export function createFee(
  db: Database,
  event: StudentEnrolledEvent,
  pricePerCreditVnd: number,
): { effectId: string; details: Record<string, unknown> } {
  const feeId = randomUUID();
  const amountVnd = calculateFee(event.payload.credits, pricePerCreditVnd);
  db.prepare(
    `INSERT INTO tuition_fees
       (fee_id, run_id, event_id, enrollment_id, student_id, amount_vnd, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'UNPAID', ?)`,
  ).run(
    feeId,
    event.runId,
    event.eventId,
    event.payload.enrollmentId,
    event.payload.studentId,
    amountVnd,
    new Date().toISOString(),
  );
  return { effectId: feeId, details: { amountVnd } };
}

export function readFee(
  db: Database,
  runId: string,
  eventId: string,
): Record<string, unknown> | null {
  const row = db
    .prepare('SELECT * FROM tuition_fees WHERE run_id = ? AND event_id = ?')
    .get(runId, eventId);
  return row ? { ...row } : null;
}
