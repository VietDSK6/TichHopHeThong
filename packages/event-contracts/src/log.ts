import { z } from 'zod';

export const logStageSchema = z.enum([
  'ENROLLMENT_CREATED',
  'PUBLISH_CONFIRMED',
  'PUBLISH_FAILED',
  'PUBLISH_UNKNOWN',
  'RECEIVED',
  'EFFECT_COMMITTED',
  'DUPLICATE_SKIPPED',
  'ACK_SENT', // the application issued basic.ack; not a broker-side receipt
  'NACK_SENT',
  'REJECTED',
  'PROCESSING_FAILED',
  'SERVICE_READY',
  'CONSUMER_PAUSED',
  'CONSUMER_RESUMED',
]);
export type LogStage = z.infer<typeof logStageSchema>;

/** runId/eventId are null for lifecycle logs and for messages that carry no valid ID. */
export const logRecordSchema = z.object({
  logId: z.uuid(),
  runId: z.uuid().nullable(),
  eventId: z.uuid().nullable(),
  service: z.string().min(1).max(64),
  workerId: z.string().min(1).max(64).nullable(),
  attemptId: z.uuid().nullable(),
  stage: logStageSchema,
  at: z.iso.datetime({ offset: true }),
  details: z.record(z.string(), z.unknown()),
});
export type LogRecord = z.infer<typeof logRecordSchema>;

export const logBatchSchema = z.object({
  records: z.array(logRecordSchema).min(1).max(500),
  /** Records this sender discarded since its last successful batch. */
  dropped: z.int().min(0),
});
export type LogBatch = z.infer<typeof logBatchSchema>;
