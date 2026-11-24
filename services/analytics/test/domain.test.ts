import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { StudentEnrolledEvent } from '@campusflow/event-contracts';
import { openDatabase, processOnce } from '@campusflow/service-kit';
import { ANALYTICS_MIGRATIONS, readFact, recordFact } from '../src/domain.ts';

const runId = randomUUID();
const event = (): StudentEnrolledEvent => ({
  eventId: randomUUID(),
  eventType: 'student.enrolled',
  eventVersion: 1,
  runId,
  lab: 'pubsub',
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

describe('analytics domain', () => {
  it('records one effect per event, even when an event is delivered twice', () => {
    const db = openDatabase(':memory:', ANALYTICS_MIGRATIONS);
    const [a, b] = [event(), event()];
    for (const e of [a, b, a]) {
      processOnce(
        db,
        { runId, eventId: e.eventId, workerId: 'w', attemptId: randomUUID() },
        () => recordFact(db, e).effectId,
      );
    }
    expect(db.prepare('SELECT COUNT(*) AS n FROM enrollment_facts').get()?.['n']).toBe(2);
    expect(readFact(db, runId, a.eventId)).toMatchObject({ course_registrations_in_run: 2 });
    expect(readFact(db, runId, randomUUID())).toBeNull();
  });
});
