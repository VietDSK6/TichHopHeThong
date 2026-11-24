import { z } from 'zod';
import { labSchema, studentEnrolledEventSchema } from './event.ts';

/** Internal HTTP contracts between demo-api, Academic and the consumers. */

const timestamp = z.iso.datetime({ offset: true });

export const selectionSchema = z.object({
  studentId: z.string().min(1).max(64),
  courseId: z.string().min(1).max(64),
});

export const publishJobRequestSchema = z
  .object({
    runId: z.uuid(),
    lab: labSchema,
    count: z.int().min(1).max(1000),
    delayMs: z.int().min(0).max(1000),
    selection: selectionSchema.optional(),
  })
  .refine((job) => !job.selection || job.count === 1, 'a single enrollment requires count = 1');
export type PublishJobRequest = z.infer<typeof publishJobRequestSchema>;

export const publishJobSchema = z.object({
  runId: z.uuid(),
  state: z.enum(['running', 'done', 'cancelled']),
  requested: z.int(),
  pending: z.int(),
  confirmed: z.int(),
  failed: z.int(),
  unknown: z.int(),
});
export type PublishJob = z.infer<typeof publishJobSchema>;

export const publicationStateSchema = z.enum(['pending', 'confirmed', 'unknown', 'failed']);
export type PublicationState = z.infer<typeof publicationStateSchema>;

export const publicationSchema = z.object({
  changeSeq: z.int(),
  event: studentEnrolledEventSchema,
  state: publicationStateSchema,
  attempts: z.int(),
  settledAt: timestamp.nullable(),
  error: z.string().nullable(),
});
export type Publication = z.infer<typeof publicationSchema>;

/** `next` is the cursor for the following call; equal to the input cursor when empty. */
export const publicationPageSchema = z.object({
  items: z.array(publicationSchema),
  next: z.int(),
});

export const outcomeSchema = z.object({
  runId: z.uuid(),
  eventId: z.uuid(),
  effectId: z.string(),
  workerId: z.string(),
  attemptId: z.uuid(),
  committedAt: timestamp,
});
export type Outcome = z.infer<typeof outcomeSchema>;
export const outcomePageSchema = z.object({ items: z.array(outcomeSchema), next: z.int() });

export const consumerStateSchema = z.enum([
  'starting',
  'consuming',
  'draining',
  'paused',
  'paused_error',
  'disconnected',
  'stopped',
]);

export const consumerStatusSchema = z.object({
  service: z.string(),
  workerId: z.string(),
  lab: labSchema,
  destination: z.string(),
  queue: z.string(),
  state: consumerStateSchema,
  inFlight: z.int(),
  prefetch: z.int(),
  lastError: z.string().nullable(),
  config: z.record(z.string(), z.unknown()),
});
export type ConsumerStatus = z.infer<typeof consumerStatusSchema>;

export const controlRequestSchema = z.object({ action: z.enum(['pause', 'resume']) });

export const pageQuerySchema = z.object({
  runId: z.uuid(),
  cursor: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(500).default(500),
});
