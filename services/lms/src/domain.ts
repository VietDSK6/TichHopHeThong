import { randomUUID } from 'node:crypto';
import type { StudentEnrolledEvent } from '@campusflow/event-contracts';
import { PROCESSED_EVENTS_SQL, type Database } from '@campusflow/service-kit';

export const LMS_MIGRATIONS = [
  `
  ${PROCESSED_EVENTS_SQL}
  CREATE TABLE course_members (
    member_id     TEXT PRIMARY KEY,
    run_id        TEXT NOT NULL,
    event_id      TEXT NOT NULL,
    enrollment_id TEXT NOT NULL,
    student_id    TEXT NOT NULL,
    course_id     TEXT NOT NULL,
    created_at    TEXT NOT NULL,
    UNIQUE (run_id, event_id),
    UNIQUE (run_id, enrollment_id)
  );
  `,
];

/** A mock course membership; no real LMS is contacted. */
export function addCourseMember(
  db: Database,
  event: StudentEnrolledEvent,
): { effectId: string; details: Record<string, unknown> } {
  const memberId = randomUUID();
  const { enrollmentId, studentId, courseId } = event.payload;
  db.prepare('INSERT INTO course_members VALUES (?, ?, ?, ?, ?, ?, ?)').run(
    memberId,
    event.runId,
    event.eventId,
    enrollmentId,
    studentId,
    courseId,
    new Date().toISOString(),
  );
  return { effectId: memberId, details: { courseId } };
}

export function readCourseMember(
  db: Database,
  runId: string,
  eventId: string,
): Record<string, unknown> | null {
  const row = db
    .prepare('SELECT * FROM course_members WHERE run_id = ? AND event_id = ?')
    .get(runId, eventId);
  return row ? { ...row } : null;
}
