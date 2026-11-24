import { setTimeout as sleep } from 'node:timers/promises';
import {
  DELAY_HEADER,
  LAB_EXCHANGES,
  type EventLab,
  type LogStage,
  type StudentEnrolledEvent,
} from '@campusflow/event-contracts';
import { errorMessage, type ConfirmPublisher } from '@campusflow/rabbitmq-client';
import type { EventLogger } from '@campusflow/service-kit';
import type { AcademicStore, Settled } from './store.ts';

const MAX_IN_FLIGHT = 50;
/** Batch size while a test paces publishing, so progress is recorded in small steps. */
const PACED_BATCH = 5;

const STAGE: Record<Settled['result']['state'], LogStage> = {
  confirmed: 'PUBLISH_CONFIRMED',
  failed: 'PUBLISH_FAILED',
  unknown: 'PUBLISH_UNKNOWN',
};

/**
 * Drains one job's pending publications. The publisher knows a vhost, an exchange and a routing
 * key per lab. It has no list of queues or subscribers, so adding one needs no change here.
 */
export async function publishJob(
  runId: string,
  store: AcademicStore,
  publishers: Record<EventLab, ConfirmPublisher>,
  log: EventLogger,
  /** Test-only spacing between messages; 0 outside integration tests. */
  paceMs = 0,
): Promise<void> {
  try {
    for (;;) {
      const job = store.job(runId);
      if (!job || job.state !== 'running') return;
      const batch = store.takePending(runId, paceMs > 0 ? PACED_BATCH : MAX_IN_FLIGHT);
      if (batch.length === 0) break;
      const settled = await Promise.all(
        batch.map(async (event, index) => {
          if (paceMs > 0) await sleep(index * paceMs);
          return publishOne(event, job.delayMs, publishers[event.lab]);
        }),
      );
      store.settle(settled);
      for (const { eventId, result } of settled) {
        log.stage(STAGE[result.state], {
          runId,
          eventId,
          details: result.state === 'confirmed' ? {} : { reason: result.reason },
        });
      }
    }
    store.finishJob(runId);
  } catch (error) {
    log.error('publish job failed', { runId, error: errorMessage(error) });
  }
}

async function publishOne(
  event: StudentEnrolledEvent,
  delayMs: number,
  publisher: ConfirmPublisher,
): Promise<Settled> {
  const { exchange, routingKey } = LAB_EXCHANGES[event.lab];
  const result = await publisher.publish({
    exchange,
    routingKey,
    content: Buffer.from(JSON.stringify(event)),
    messageId: event.eventId,
    type: event.eventType,
    headers: { [DELAY_HEADER]: delayMs },
  });
  return { eventId: event.eventId, result, at: new Date().toISOString() };
}
