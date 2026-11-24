import { z } from 'zod';
import {
  controlRequestSchema,
  LAB_EXCHANGES,
  pageQuerySchema,
  type ConsumerStatus,
  type EventLab,
  type Outcome,
  type StudentEnrolledEvent,
} from '@campusflow/event-contracts';
import { ConsumerRuntime, type AttemptContext, type Channel } from '@campusflow/rabbitmq-client';
import { brokerEnv, parseEnv, testGatesEnv, toBroker } from './env.ts';
import { closeServer, createApp, HttpError, listen, validate } from './http.ts';
import type { Express } from 'express';
import { processOnce } from './idempotency.ts';
import { EventLogger } from './logger.ts';
import { onShutdown } from './shutdown.ts';
import { openDatabase, type Database } from './sqlite.ts';

export interface ConsumerServiceDefinition {
  /** Log name, e.g. `finance-mq`. */
  service: string;
  /** Business destination counted once per event, e.g. `finance`. */
  destination: string;
  lab: EventLab;
  queue: string;
  assertTopology(channel: Channel): Promise<void>;
  migrations: readonly string[];
  /** Runs inside the idempotent transaction. Returns the new record's ID. */
  applyEffect(
    db: Database,
    event: StudentEnrolledEvent,
  ): { effectId: string; details: Record<string, unknown> };
  /** The business record, for the event explorer and reconciliation. */
  readRecord(db: Database, runId: string, eventId: string): Record<string, unknown> | null;
  /** More endpoints over this service's own database, e.g. what the portal reads. */
  routes?(app: Express, db: Database): void;
  /** Non-secret configuration worth recording with a run. */
  config?: Record<string, unknown>;
}

const consumerEnv = brokerEnv.extend({
  WORKER_ID: z.string().min(1).max(64),
  DB_PATH: z.string().min(1),
  HTTP_PORT: z.coerce.number().int().positive().default(3100),
  LOG_SHIP_URL: z.url().optional(),
  ENABLE_TEST_GATES: testGatesEnv,
  PREFETCH: z.coerce.number().int().min(1).max(50).default(1),
});

/** T12: hold a committed but unacknowledged delivery so that the test can kill this process. */
const HOLD_HEADER = 'x-test-gate';
const holdBeforeAck = async (
  _event: StudentEnrolledEvent,
  attempt: AttemptContext,
): Promise<void> => {
  // The redelivery is not held, otherwise no worker could ever finish the message.
  if (attempt.headers[HOLD_HEADER] === 'hold-before-ack' && !attempt.redelivered) {
    await new Promise<never>(() => undefined);
  }
};

const outcomeParams = z.object({ runId: z.uuid(), eventId: z.uuid() });

/** Wire one business consumer: own database, one queue, internal status/control HTTP. */
export async function runConsumerService(definition: ConsumerServiceDefinition): Promise<void> {
  const { service, destination, lab, queue } = definition;
  const env = parseEnv(consumerEnv, process.env);
  const workerId = env.WORKER_ID;
  const log = new EventLogger({ service, workerId, shipUrl: env.LOG_SHIP_URL });
  const db = openDatabase(env.DB_PATH, definition.migrations);

  const consumer = new ConsumerRuntime({
    broker: toBroker(env),
    vhost: LAB_EXCHANGES[lab].vhost,
    name: workerId,
    lab,
    queue,
    prefetch: env.PREFETCH,
    log,
    stage: (stage, fields) => log.stage(stage, fields),
    assertTopology: (channel) => definition.assertTopology(channel),
    ...(env.ENABLE_TEST_GATES ? { beforeAck: holdBeforeAck } : {}),
    process: (event, attempt) => {
      let details: Record<string, unknown> = {};
      const result = processOnce(
        db,
        { runId: event.runId, eventId: event.eventId, workerId, attemptId: attempt.attemptId },
        () => {
          const effect = definition.applyEffect(db, event);
          details = effect.details;
          return effect.effectId;
        },
      );
      return {
        duplicate: result.duplicate,
        details: { ...details, effectId: result.effectId, destination },
      };
    },
  });

  const status = (): ConsumerStatus => ({
    service,
    workerId,
    lab,
    destination,
    queue,
    state: consumer.state,
    inFlight: consumer.inFlight,
    prefetch: env.PREFETCH,
    lastError: consumer.lastError,
    config: definition.config ?? {},
  });

  const listOutcomes = db.prepare(
    `SELECT rowid AS seq, * FROM processed_events
     WHERE run_id = ? AND rowid > ? ORDER BY rowid LIMIT ?`,
  );

  const app = createApp((routes) => {
    // Liveness only: a paused or disconnected consumer is still a healthy process.
    routes.get('/health', (_req, res) => {
      res.json({ status: 'ok' });
    });
    routes.get('/status', (_req, res) => {
      res.json(status());
    });
    routes.post('/control', async (req, res) => {
      const { action } = validate(controlRequestSchema, req.body);
      await (action === 'pause' ? consumer.pause() : consumer.resume());
      res.json(status());
    });
    routes.get('/outcomes', (req, res) => {
      const { runId, cursor, limit } = validate(pageQuerySchema, req.query);
      const rows = listOutcomes.all(runId, cursor, limit);
      const items: Outcome[] = rows.map((row) => ({
        runId: String(row['run_id']),
        eventId: String(row['event_id']),
        effectId: String(row['effect_id']),
        workerId: String(row['worker_id']),
        attemptId: String(row['attempt_id']),
        committedAt: String(row['committed_at']),
      }));
      res.json({ items, next: Number(rows.at(-1)?.['seq'] ?? cursor) });
    });
    definition.routes?.(routes, db);
    routes.get('/outcomes/:runId/:eventId', (req, res) => {
      const { runId, eventId } = validate(outcomeParams, req.params);
      const record = definition.readRecord(db, runId, eventId);
      if (!record) throw new HttpError(404, 'NOT_FOUND', 'No committed outcome for this event');
      res.json({ destination, record });
    });
  });

  const server = await listen(app, env.HTTP_PORT);
  consumer.start();
  log.info('service started', { queue, lab });

  onShutdown(log, async () => {
    await consumer.stop();
    await closeServer(server);
    await log.close();
    db.close();
  });
}
