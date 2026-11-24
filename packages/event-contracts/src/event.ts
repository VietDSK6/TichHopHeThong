import { z } from 'zod';

/** The two independent experiments. Only these have runs. */
export const labSchema = z.enum(['mq', 'pubsub']);
export type Lab = z.infer<typeof labSchema>;

/** Where an event may be published: a lab, or the portal (ADR 0005). */
export const eventLabSchema = z.enum(['mq', 'pubsub', 'campus']);
export type EventLab = z.infer<typeof eventLabSchema>;

/**
 * Every event carries a run ID. Portal events have no run: they belong to one enrollment period,
 * so this constant stands in and the per-run uniqueness rules become per-semester rules.
 */
export const CAMPUS_PERIOD_ID = '5f0b7a52-3d0e-4c8e-9a51-20262027a001';

const boundedId = z.string().min(1).max(64);

/**
 * `student.enrolled` v1 (docs/05). Unknown extra fields are stripped, so additive
 * optional fields are tolerated; an unknown type or version is rejected.
 */
export const studentEnrolledEventSchema = z.object({
  eventId: z.uuid(),
  eventType: z.literal('student.enrolled'),
  eventVersion: z.literal(1),
  runId: z.uuid(),
  lab: eventLabSchema,
  source: z.literal('academic-service'),
  occurredAt: z.iso.datetime({ offset: true }),
  payload: z.object({
    enrollmentId: z.uuid(),
    studentId: boundedId,
    courseId: boundedId,
    semester: boundedId,
    credits: z.int().min(1).max(6),
  }),
});
export type StudentEnrolledEvent = z.infer<typeof studentEnrolledEventSchema>;

export type ParsedEvent =
  | { ok: true; event: StudentEnrolledEvent }
  | { ok: false; reason: string; eventId: string | null; runId: string | null };

const uuid = z.uuid();
const uuidOrNull = (value: unknown): string | null => {
  const parsed = uuid.safeParse(value);
  return parsed.success ? parsed.data : null;
};

/**
 * Parse an AMQP body. On failure, IDs are returned only when the body really
 * carries valid ones: an invalid message never gets a fabricated ID.
 */
export function parseStudentEnrolled(content: Buffer, expectedLab: EventLab): ParsedEvent {
  let body: unknown;
  try {
    body = JSON.parse(content.toString('utf8'));
  } catch {
    return { ok: false, reason: 'INVALID_JSON', eventId: null, runId: null };
  }

  const ids =
    typeof body === 'object' && body !== null
      ? {
          eventId: 'eventId' in body ? uuidOrNull(body.eventId) : null,
          runId: 'runId' in body ? uuidOrNull(body.runId) : null,
        }
      : { eventId: null, runId: null };

  const parsed = studentEnrolledEventSchema.safeParse(body);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .slice(0, 5)
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('; ');
    return { ok: false, reason: `SCHEMA_INVALID ${issues}`, ...ids };
  }
  if (parsed.data.lab !== expectedLab) {
    return { ok: false, reason: `LAB_MISMATCH expected ${expectedLab}`, ...ids };
  }
  return { ok: true, event: parsed.data };
}
