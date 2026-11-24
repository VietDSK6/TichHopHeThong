import { CAMPUS_PERIOD_ID, type CampusStats } from '@campusflow/event-contracts';
import type { Database, Express } from '@campusflow/service-kit';

/** Counted from deduplicated facts, so a redelivery cannot inflate them. */
export function campusRoutes(app: Express, db: Database): void {
  app.get('/campus/stats', (_req, res) => {
    const courses = db
      .prepare(
        `SELECT course_id, COUNT(*) AS n FROM enrollment_facts WHERE run_id = ?
         GROUP BY course_id ORDER BY n DESC, course_id`,
      )
      .all(CAMPUS_PERIOD_ID)
      .map((row) => ({ courseId: String(row['course_id']), registrations: Number(row['n']) }));
    const stats: CampusStats = {
      total: courses.reduce((total, course) => total + course.registrations, 0),
      courses,
    };
    res.json(stats);
  });
}
