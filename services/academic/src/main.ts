import { z } from 'zod';
import {
  LAB_EXCHANGES,
  pageQuerySchema,
  publishJobRequestSchema,
  type EventLab,
  type PublishJob,
} from '@campusflow/event-contracts';
import { ConfirmPublisher, errorMessage } from '@campusflow/rabbitmq-client';
import {
  brokerEnv,
  closeServer,
  createApp,
  EventLogger,
  HttpError,
  listen,
  onShutdown,
  parseEnv,
  testGatesEnv,
  toBroker,
  validate,
} from '@campusflow/service-kit';
import { CampusRelay, CampusStore } from './campus.ts';
import { campusRoutes } from './campus-routes.ts';
import { publishJob } from './publishing.ts';
import { AcademicStore } from './store.ts';

const runParams = z.object({ runId: z.uuid() });
const listQuery = z.object({
  limit: z.coerce.number().int().min(1).max(500).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

async function main(): Promise<void> {
  const env = parseEnv(
    brokerEnv.extend({
      DB_PATH: z.string().min(1),
      HTTP_PORT: z.coerce.number().int().positive().default(3100),
      LOG_SHIP_URL: z.url().optional(),
      ENABLE_TEST_GATES: testGatesEnv,
      PUBLISH_PACE_MS: z.coerce.number().int().min(0).max(1_000).default(0),
    }),
    process.env,
  );
  const log = new EventLogger({ service: 'academic', workerId: null, shipUrl: env.LOG_SHIP_URL });
  const paceMs = env.ENABLE_TEST_GATES ? env.PUBLISH_PACE_MS : 0;
  const store = new AcademicStore(env.DB_PATH);
  const interrupted = store.recoverInterrupted();
  if (interrupted > 0) log.warn('closed publications left by a restart', { interrupted });

  const publisherFor = (lab: EventLab): ConfirmPublisher =>
    new ConfirmPublisher({
      broker: toBroker(env),
      vhost: LAB_EXCHANGES[lab].vhost,
      name: `academic-${lab}`,
      log,
    });
  const publishers: Record<EventLab, ConfirmPublisher> = {
    mq: publisherFor('mq'),
    pubsub: publisherFor('pubsub'),
    campus: publisherFor('campus'),
  };
  const campus = new CampusStore(store.database);
  const relay = new CampusRelay(campus, publishers.campus, log);
  const ready = () => ({
    mq: publishers.mq.ready,
    pubsub: publishers.pubsub.ready,
    campus: publishers.campus.ready,
  });

  const requireJob = (runId: string): PublishJob => {
    const job = store.job(runId);
    if (!job) throw new HttpError(404, 'NOT_FOUND', 'No publish job for this run');
    return job;
  };

  const app = createApp((routes) => {
    routes.get('/health', (_req, res) => {
      res.json({ status: 'ok', publisherReady: ready() });
    });
    routes.get('/students', (req, res) => {
      const { limit, offset } = validate(listQuery, req.query);
      res.json({ items: store.students(limit, offset) });
    });
    routes.get('/courses', (_req, res) => {
      res.json({ items: store.courses() });
    });
    campusRoutes(routes, campus, relay, store, log);
    routes.post('/internal/publish-jobs', (req, res) => {
      const request = validate(publishJobRequestSchema, req.body);
      const { created, events } = store.createJob(request);
      for (const event of events) {
        log.stage('ENROLLMENT_CREATED', {
          runId: event.runId,
          eventId: event.eventId,
          details: { ...event.payload },
        });
      }
      if (created) void publishJob(request.runId, store, publishers, log, paceMs);
      res.status(created ? 202 : 200).json(requireJob(request.runId));
    });
    routes.get('/internal/publish-jobs/:runId', (req, res) => {
      res.json(requireJob(validate(runParams, req.params).runId));
    });
    routes.post('/internal/publish-jobs/:runId/cancel', (req, res) => {
      const { runId } = validate(runParams, req.params);
      requireJob(runId);
      store.cancelJob(runId);
      res.json(requireJob(runId));
    });
    routes.post('/internal/publish-jobs/:runId/retry', (req, res) => {
      const { runId } = validate(runParams, req.params);
      const resent = store.reopenJob(runId);
      log.info('explicit publication retry', { runId, resent });
      if (resent > 0) void publishJob(runId, store, publishers, log, paceMs);
      res.status(202).json(requireJob(runId));
    });
    routes.get('/internal/publications', (req, res) => {
      const { runId, cursor, limit } = validate(pageQuerySchema, req.query);
      const items = store.publications(runId, cursor, limit);
      res.json({ items, next: items.at(-1)?.changeSeq ?? cursor });
    });
  });

  const server = await listen(app, env.HTTP_PORT);
  publishers.mq.start();
  publishers.pubsub.start();
  publishers.campus.start();
  relay.start();
  log.info('service started');

  onShutdown(log, async () => {
    await closeServer(server);
    await publishers.mq.stop();
    await publishers.pubsub.stop();
    relay.stop();
    await publishers.campus.stop();
    await log.close();
    store.close();
  });
}

main().catch((error: unknown) => {
  console.error(JSON.stringify({ service: 'academic', error: errorMessage(error) }));
  process.exit(1);
});
