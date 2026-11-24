import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { StudentEnrolledEvent } from '@campusflow/event-contracts';
import { openDatabase, processOnce } from '@campusflow/service-kit';
import { createNotification, NOTIFICATION_MIGRATIONS, readNotification } from '../src/domain.ts';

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

describe('notification domain', () => {
  it('records one effect per event, even when an event is delivered twice', () => {
    const db = openDatabase(':memory:', NOTIFICATION_MIGRATIONS);
    const [a, b] = [event(), event()];
    for (const e of [a, b, a]) {
      processOnce(
        db,
        { runId, eventId: e.eventId, workerId: 'w', attemptId: randomUUID() },
        () => createNotification(db, e).effectId,
      );
    }
    expect(db.prepare('SELECT COUNT(*) AS n FROM notifications').get()?.['n']).toBe(2);
    expect(readNotification(db, runId, a.eventId)).toMatchObject({ student_id: 'DEMO-STU-0001' });
    expect(readNotification(db, runId, randomUUID())).toBeNull();
  });
});
