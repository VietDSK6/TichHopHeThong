import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { StudentEnrolledEvent } from '@campusflow/event-contracts';
import { openDatabase, processOnce } from '@campusflow/service-kit';
import { calculateFee, createFee, FINANCE_MIGRATIONS, readFee } from '../src/domain.ts';

const event = (): StudentEnrolledEvent => ({
  eventId: randomUUID(),
  eventType: 'student.enrolled',
  eventVersion: 1,
  runId: randomUUID(),
  lab: 'mq',
  source: 'academic-service',
  occurredAt: new Date().toISOString(),
  payload: {
    enrollmentId: randomUUID(),
    studentId: 'DEMO-STU-0001',
    courseId: 'DEMO-C01',
    semester: '2026-2027-1',
    credits: 3,
  },
});

describe('finance domain', () => {
  it('calculates integer VND and refuses fractions', () => {
    expect(calculateFee(3, 500_000)).toBe(1_500_000);
    expect(() => calculateFee(1.5, 500_000)).toThrow(RangeError);
    expect(() => calculateFee(3, 0.1)).toThrow(RangeError);
  });

  it('creates one UNPAID fee per event, even when delivered twice', () => {
    const db = openDatabase(':memory:', FINANCE_MIGRATIONS);
    const e = event();
    const deliver = (attemptId: string) =>
      processOnce(
        db,
        { runId: e.runId, eventId: e.eventId, workerId: 'w', attemptId },
        () => createFee(db, e, 500_000).effectId,
      );
    const first = deliver('a');
    expect(deliver('b')).toEqual({ duplicate: true, effectId: first.effectId });
    expect(readFee(db, e.runId, e.eventId)).toMatchObject({
      amount_vnd: 1_500_000,
      status: 'UNPAID',
      fee_id: first.effectId,
    });
    expect(db.prepare('SELECT COUNT(*) AS n FROM tuition_fees').get()?.['n']).toBe(1);
  });

  it('keeps the domain constraint: one fee per enrollment in a run', () => {
    const db = openDatabase(':memory:', FINANCE_MIGRATIONS);
    const e = event();
    createFee(db, e, 500_000);
    expect(() => createFee(db, { ...e, eventId: randomUUID() }, 500_000)).toThrow(/UNIQUE/);
  });
});
