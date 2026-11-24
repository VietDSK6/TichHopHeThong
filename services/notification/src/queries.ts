import { z } from 'zod';
import { CAMPUS_PERIOD_ID, type CampusNotification } from '@campusflow/event-contracts';
import { HttpError, validate, type Database, type Express } from '@campusflow/service-kit';

const query = z.object({ studentId: z.string().min(1).max(64) });
const params = z.object({ notificationId: z.uuid() });

/** The portal's view of notifications. Marking one as read is Notification's own write. */
export function campusRoutes(app: Express, db: Database): void {
  app.get('/campus/notifications', (req, res) => {
    const { studentId } = validate(query, req.query);
    const items = db
      .prepare(
        `SELECT * FROM notifications WHERE run_id = ? AND student_id = ?
         ORDER BY created_at DESC, rowid DESC`,
      )
      .all(CAMPUS_PERIOD_ID, studentId)
      .map((row): CampusNotification => ({
        notificationId: String(row['notification_id']),
        eventId: String(row['event_id']),
        studentId: String(row['student_id']),
        title: String(row['title']),
        body: String(row['body']),
        createdAt: String(row['created_at']),
        readAt: row['read_at'] === null ? null : String(row['read_at']),
      }));
    res.json({ items });
  });

  app.post('/campus/notifications/:notificationId/read', (req, res) => {
    const { notificationId } = validate(params, req.params);
    const { studentId } = validate(query, req.body);
    // Reading twice keeps the first time.
    const { changes } = db
      .prepare(
        `UPDATE notifications SET read_at = COALESCE(read_at, ?)
         WHERE notification_id = ? AND run_id = ? AND student_id = ?`,
      )
      .run(new Date().toISOString(), notificationId, CAMPUS_PERIOD_ID, studentId);
    if (Number(changes) === 0) {
      throw new HttpError(404, 'NOT_FOUND', 'No such notification for this student');
    }
    res.json({ notificationId });
  });
}
