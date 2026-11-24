import { z } from 'zod';
import { CAMPUS_PERIOD_ID } from '@campusflow/event-contracts';
import { validate, type EventLogger, type Express } from '@campusflow/service-kit';
import { MAX_CREDITS, type CampusRelay, type CampusStore } from './campus.ts';
import { SEMESTER } from './fixtures.ts';
import type { AcademicStore } from './store.ts';

const id = z.string().min(1).max(64);
const enrollSchema = z.object({ studentId: id, courseId: id, clientRequestId: z.uuid() });
const listSchema = z.object({
  studentId: id.optional(),
  queuedOnly: z.enum(['true', 'false']).default('false'),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});
const byEventsSchema = z.object({ eventIds: z.array(z.uuid()).max(100) });

/** Portal endpoints of Academic. Internal network only; portal-api is the caller. */
export function campusRoutes(
  app: Express,
  campus: CampusStore,
  relay: CampusRelay,
  store: AcademicStore,
  log: EventLogger,
): void {
  app.get('/campus/courses', (_req, res) => {
    const counts = campus.enrolledCounts();
    const items = store
      .courses()
      .map((course) => ({ ...course, enrolled: counts.get(course.courseId) ?? 0 }));
    res.json({ items, semester: SEMESTER, maxCredits: MAX_CREDITS });
  });

  app.get('/campus/enrollments', (req, res) => {
    const { studentId, queuedOnly, limit, offset } = validate(listSchema, req.query);
    if (studentId !== undefined) {
      const items = campus.listByStudent(studentId);
      res.json({
        items,
        total: items.length,
        queued: items.filter((item) => item.delivery === 'queued').length,
      });
      return;
    }
    res.json(campus.recent(limit, offset, queuedOnly === 'true'));
  });

  app.post('/campus/enrollments/by-events', (req, res) => {
    const { eventIds } = validate(byEventsSchema, req.body);
    res.json({ items: campus.listByEvents(eventIds) });
  });

  app.post('/campus/enrollments', async (req, res) => {
    const request = validate(enrollSchema, req.body);
    const { created, enrollment } = campus.enroll(request);
    if (created) {
      log.stage('ENROLLMENT_CREATED', {
        runId: CAMPUS_PERIOD_ID,
        eventId: enrollment.eventId,
        details: { studentId: enrollment.studentId, courseId: enrollment.courseId },
      });
      // The enrollment is already stored. Whatever happens here, the relay finishes the job.
      await relay.publish(campus.event(enrollment.eventId));
    }
    const current = campus.listByEvents([enrollment.eventId])[0] ?? enrollment;
    res.status(created ? 201 : 200).json(current);
  });
}
