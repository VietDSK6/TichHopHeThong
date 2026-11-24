import type { StudentEnrolledEvent } from '@campusflow/event-contracts';
import { PROCESSED_EVENTS_SQL, type Database } from '@campusflow/service-kit';

export const ANALYTICS_MIGRATIONS = [
  `
  ${PROCESSED_EVENTS_SQL}
  CREATE TABLE enrollment_facts (
    run_id      TEXT NOT NULL,
    event_id    TEXT NOT NULL,
    course_id   TEXT NOT NULL,
    semester    TEXT NOT NULL,
    recorded_at TEXT NOT NULL,
    PRIMARY KEY (run_id, event_id)
  );
  CREATE INDEX enrollment_facts_course ON enrollment_facts (run_id, course_id);
  `,
];

/** One fact per event. Counts are queried from facts, so a redelivery cannot inflate them. */
export function recordFact(
  db: Database,
  event: StudentEnrolledEvent,
): { effectId: string; details: Record<string, unknown> } {
  const { courseId, semester } = event.payload;
  db.prepare('INSERT INTO enrollment_facts VALUES (?, ?, ?, ?, ?)').run(
    event.runId,
    event.eventId,
    courseId,
    semester,
    new Date().toISOString(),
  );
  return { effectId: event.eventId, details: { courseId } };
}

export function readFact(
  db: Database,
  runId: string,
  eventId: string,
): Record<string, unknown> | null {
  const row = db
    .prepare(
      `SELECT f.*, (SELECT COUNT(*) FROM enrollment_facts c
         WHERE c.run_id = f.run_id AND c.course_id = f.course_id) AS course_registrations_in_run
       FROM enrollment_facts f WHERE f.run_id = ? AND f.event_id = ?`,
    )
    .get(runId, eventId);
  return row ? { ...row } : null;
}
