import { randomUUID } from 'node:crypto';
import type { StudentEnrolledEvent } from '@campusflow/event-contracts';
import { PROCESSED_EVENTS_SQL, type Database } from '@campusflow/service-kit';

export const NOTIFICATION_MIGRATIONS = [
  `
  ${PROCESSED_EVENTS_SQL}
  CREATE TABLE notifications (
    notification_id TEXT PRIMARY KEY,
    run_id          TEXT NOT NULL,
    event_id        TEXT NOT NULL,
    student_id      TEXT NOT NULL,
    title           TEXT NOT NULL,
    body            TEXT NOT NULL,
    created_at      TEXT NOT NULL,
    UNIQUE (run_id, event_id)
  );
  `,
  'ALTER TABLE notifications ADD COLUMN read_at TEXT;',
];

/** BR-05: an in-app mock record only. Nothing is ever emailed or texted. */
export function createNotification(
  db: Database,
  event: StudentEnrolledEvent,
): { effectId: string; details: Record<string, unknown> } {
  const notificationId = randomUUID();
  const { studentId, courseId, semester } = event.payload;
  const title = `Đăng ký thành công ${courseId}`;
  db.prepare(
    `INSERT INTO notifications
       (notification_id, run_id, event_id, student_id, title, body, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    notificationId,
    event.runId,
    event.eventId,
    studentId,
    title,
    `Sinh viên ${studentId} đã đăng ký học phần ${courseId}, học kỳ ${semester}.`,
    new Date().toISOString(),
  );
  return { effectId: notificationId, details: { title } };
}

export function readNotification(
  db: Database,
  runId: string,
  eventId: string,
): Record<string, unknown> | null {
  const row = db
    .prepare('SELECT * FROM notifications WHERE run_id = ? AND event_id = ?')
    .get(runId, eventId);
  return row ? { ...row } : null;
}
