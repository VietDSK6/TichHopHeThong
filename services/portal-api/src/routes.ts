import { z } from 'zod';
import { validate, type Express } from '@campusflow/service-kit';
import { requireOwnStudent } from '@campusflow/web';
import { mapPart, part, type Sources } from './sources.ts';

export const base = '/api/portal/v1';

const id = z.string().min(1).max(64);
const studentParams = z.object({ studentId: id });
const notificationParams = z.object({ studentId: id, notificationId: z.uuid() });
const enrollBody = z.object({ courseId: id, clientRequestId: z.uuid() });
const pageQuery = z.object({
  studentId: id.optional(),
  queuedOnly: z.enum(['true', 'false']).default('false'),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

/** Same for every portal: can events leave Academic at the moment? */
export function commonRoutes(app: Express, sources: Sources): void {
  app.get(`${base}/status`, async (_req, res) => {
    const ready = await part(sources.messagingReady());
    res.json({ messaging: ready.available && ready.data });
  });
}

/** A student sees and changes only their own data. */
export function studentRoutes(app: Express, sources: Sources): void {
  app.get(`${base}/courses`, async (_req, res) => {
    const [courses, price] = await Promise.all([
      sources.courses(),
      part(sources.pricePerCreditVnd()),
    ]);
    // The price belongs to Finance. Without Finance the estimate is unknown, not zero.
    res.json({ ...courses, pricePerCreditVnd: price.available ? price.data : null });
  });

  app.get(`${base}/students/:studentId/overview`, requireOwnStudent, async (req, res) => {
    const { studentId } = validate(studentParams, req.params);
    const [enrollments, fees, notifications, lms] = await Promise.all([
      part(sources.enrollments({ studentId })),
      part(sources.fees({ studentId, limit: 100 })),
      part(sources.notifications(studentId)),
      part(sources.memberships(studentId)),
    ]);
    res.json({
      enrollments: mapPart(enrollments, (page) => page.items),
      fees: mapPart(fees, ({ items, totalVnd }) => ({ items, totalVnd })),
      notifications: mapPart(notifications, ({ items }) => items),
      lms: mapPart(lms, ({ items }) => items),
      observedAt: new Date().toISOString(),
    });
  });

  app.post(`${base}/students/:studentId/enrollments`, requireOwnStudent, async (req, res) => {
    const { studentId } = validate(studentParams, req.params);
    const body = validate(enrollBody, req.body);
    res.status(201).json(await sources.enroll({ studentId, ...body }));
  });

  app.post(
    `${base}/students/:studentId/notifications/:notificationId/read`,
    requireOwnStudent,
    async (req, res) => {
      const { studentId, notificationId } = validate(notificationParams, req.params);
      res.json(await sources.markRead(notificationId, studentId));
    },
  );
}

export function financeRoutes(app: Express, sources: Sources): void {
  app.get(`${base}/students`, async (_req, res) => {
    res.json(await sources.students());
  });

  app.get(`${base}/finance/fees`, async (req, res) => {
    const { studentId, limit, offset } = validate(pageQuery, req.query);
    const page = await sources.fees({ ...(studentId ? { studentId } : {}), limit, offset });
    // Finance does not own courses or names; Academic adds them when it answers.
    const details = await part(sources.enrollmentsByEvents(page.items.map((fee) => fee.eventId)));
    const byEvent = new Map(
      (details.available ? details.data.items : []).map((item) => [item.eventId, item]),
    );
    res.json({
      ...page,
      academicAvailable: details.available,
      items: page.items.map((fee) => {
        const enrollment = byEvent.get(fee.eventId);
        return {
          ...fee,
          studentName: enrollment?.studentName ?? null,
          courseId: enrollment?.courseId ?? null,
          courseTitle: enrollment?.courseTitle ?? null,
          credits: enrollment?.credits ?? null,
        };
      }),
    });
  });
}

export function trainingRoutes(app: Express, sources: Sources): void {
  app.get(`${base}/training/stats`, async (_req, res) => {
    const [stats, courses] = await Promise.all([part(sources.stats()), part(sources.courses())]);
    res.json({ stats, courses: mapPart(courses, ({ items }) => items) });
  });

  app.get(`${base}/training/enrollments`, async (req, res) => {
    const { limit, offset, queuedOnly } = validate(pageQuery, req.query);
    res.json(await sources.enrollments({ limit, offset, queuedOnly: queuedOnly === 'true' }));
  });
}
