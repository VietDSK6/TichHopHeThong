import { z } from 'zod';
import { CAMPUS_PERIOD_ID, type CampusMembership } from '@campusflow/event-contracts';
import { validate, type Database, type Express } from '@campusflow/service-kit';

const query = z.object({ studentId: z.string().min(1).max(64) });

/** Read-only view of LMS's own course memberships for the portal. */
export function campusRoutes(app: Express, db: Database): void {
  app.get('/campus/memberships', (req, res) => {
    const { studentId } = validate(query, req.query);
    const items = db
      .prepare(
        `SELECT * FROM course_members WHERE run_id = ? AND student_id = ?
         ORDER BY created_at DESC, rowid DESC`,
      )
      .all(CAMPUS_PERIOD_ID, studentId)
      .map((row): CampusMembership => ({
        memberId: String(row['member_id']),
        eventId: String(row['event_id']),
        studentId: String(row['student_id']),
        courseId: String(row['course_id']),
        createdAt: String(row['created_at']),
      }));
    res.json({ items });
  });
}
