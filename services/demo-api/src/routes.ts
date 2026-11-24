import { z } from 'zod';
import {
  controlRequestSchema,
  eventLabSchema,
  labSchema,
  logBatchSchema,
  publicationStateSchema,
  selectionSchema,
} from '@campusflow/event-contracts';
import { errorMessage } from '@campusflow/rabbitmq-client';
import { HttpError, validate, type Express, type RequestHandler } from '@campusflow/service-kit';
import { claimsOf } from '@campusflow/web';
import type { BrokerMonitor } from './broker-monitor.ts';
import { consumerRecord, controlConsumer, UpstreamError, type AcademicClient } from './clients.ts';
import type { RunEngine } from './engine.ts';
import { outcomesCsv } from './export.ts';
import { servicesFor, servicesOf } from './registry.ts';
import type { MonitoringStore } from './store.ts';
import { streamRun } from './stream.ts';

const createRunSchema = z
  .object({
    lab: labSchema,
    count: z.int().min(1).max(1000),
    delayMs: z.int().min(0).max(1000).default(0),
    selection: selectionSchema.optional(),
    clientRequestId: z.uuid().optional(),
  })
  .refine((run) => !run.selection || run.count === 1, 'a single enrollment requires count = 1');

const runParams = z.object({ id: z.uuid() });
const eventParams = z.object({ id: z.uuid(), eventId: z.uuid() });
/** Observing and pausing also covers the portal; runs exist only for the two labs. */
const labParams = z.object({ lab: eventLabSchema });
const controlParams = z.object({ lab: eventLabSchema, serviceId: z.string().max(64) });
const runsQuery = z.object({ lab: labSchema.optional() });
const listQuery = z.object({
  limit: z.coerce.number().int().min(1).max(500).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
const exportQuery = z.object({ format: z.enum(['json', 'csv']).default('json') });
const eventsQuery = z.object({
  /** With offset: numbered pages and filters. Without: cursor pages of everything. */
  offset: z.coerce.number().int().min(0).optional(),
  search: z.string().max(64).default(''),
  state: publicationStateSchema.optional(),
  outcome: z.enum(['complete', 'missing']).optional(),
  cursor: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
const logsQuery = z.object({
  afterSeq: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});

export interface ApiContext {
  store: MonitoringStore;
  engine: RunEngine;
  broker: BrokerMonitor;
  academic: AcademicClient;
  /** Recorded in exports when the operator provides it; null otherwise. */
  commitSha: string | null;
  /** Protects everything except /health; null only in the emergency fallback. */
  guard: RequestHandler | null;
}

/** An unreachable dependency is a 503, never a 200 with made-up data. */
const unavailable = (code: string) => (error: unknown) => {
  if (error instanceof UpstreamError && error.status < 500) {
    throw new HttpError(error.status, 'UPSTREAM_REJECTED', error.message);
  }
  throw new HttpError(503, code, errorMessage(error));
};

export function publicRoutes(
  app: Express,
  { store, engine, broker, academic, commitSha, guard }: ApiContext,
): void {
  const base = '/api/v1';

  app.get(`${base}/health`, async (_req, res) => {
    const [academicHealth, mq, pubsub] = await Promise.all([
      academic.health().catch(() => null),
      broker.observe('mq'),
      broker.observe('pubsub'),
    ]);
    const healthy = academicHealth !== null && !mq.stale && !pubsub.stale;
    res.json({
      status: healthy ? 'ok' : 'degraded',
      academic: academicHealth ?? 'unreachable',
      brokerManagement: mq.stale || pubsub.stale ? 'unreachable' : 'ok',
    });
  });

  if (guard) app.use(base, guard);

  app.get(`${base}/students`, async (req, res) => {
    const { limit, offset } = validate(listQuery, req.query);
    res.json(await academic.students(limit, offset).catch(unavailable('ACADEMIC_UNAVAILABLE')));
  });

  app.get(`${base}/courses`, async (_req, res) => {
    res.json(await academic.courses().catch(unavailable('ACADEMIC_UNAVAILABLE')));
  });

  app.post(`${base}/runs`, async (req, res) => {
    const { lab, count, delayMs, selection, clientRequestId } = validate(createRunSchema, req.body);
    const { run, created } = await engine.create(
      lab,
      { count, delayMs, selection },
      clientRequestId ?? null,
    );
    res.status(created ? 201 : 200).json({
      runId: run.runId,
      state: run.state,
      expectedDestinations: run.destinations,
      expectedOutcomes: run.config.count * run.destinations.length,
    });
  });

  app.post(`${base}/runs/:id/start`, async (req, res) => {
    const { id } = validate(runParams, req.params);
    const run = await engine.startRun(id);
    res.status(202).json({ runId: id, state: run.state, expectedDestinations: run.destinations });
  });

  app.post(`${base}/runs/:id/cancel`, async (req, res) => {
    const { id } = validate(runParams, req.params);
    const run = await engine.cancel(id);
    res.json({ runId: id, state: run.state, reason: run.reason });
  });

  app.post(`${base}/runs/:id/retry-publications`, async (req, res) => {
    const { id } = validate(runParams, req.params);
    const run = await engine.retryPublications(id);
    res.status(202).json({ runId: id, state: run.state });
  });

  app.get(`${base}/runs/:id/stream`, (req, res) => {
    // The stream must not outlive the token that opened it.
    const { expiresAt } = guard ? claimsOf(res) : { expiresAt: null };
    streamRun(req, res, validate(runParams, req.params).id, engine, store, expiresAt);
  });

  app.get(`${base}/runs/:id/export`, async (req, res) => {
    const { id } = validate(runParams, req.params);
    const { format } = validate(exportQuery, req.query);
    const run = engine.require(id);
    res.attachment(`campusflow-${run.lab}-${id}.${format}`);
    if (format === 'csv') {
      res.type('text/csv').send(outcomesCsv(run, store));
      return;
    }
    res.json({
      exportedAt: new Date().toISOString(),
      commitSha,
      summary: await engine.summary(id),
      events: store.exportEvents(id),
      logs: store.logs(id, 0, 100_000),
    });
  });

  app.get(`${base}/runs`, (req, res) => {
    const { lab } = validate(runsQuery, req.query);
    res.json({ items: store.runs(lab ?? null) });
  });

  app.get(`${base}/runs/:id`, async (req, res) => {
    res.json(await engine.summary(validate(runParams, req.params).id));
  });

  app.get(`${base}/runs/:id/events`, (req, res) => {
    const { id } = validate(runParams, req.params);
    const { cursor, limit, offset, search, state, outcome } = validate(eventsQuery, req.query);
    const run = engine.require(id);
    if (offset === undefined) {
      res.json(store.events(id, cursor, limit));
      return;
    }
    const filter = {
      search,
      state: state ?? null,
      outcome: outcome ?? null,
      expected: run.destinations.length,
    };
    res.json(store.searchEvents(id, filter, offset, limit));
  });

  app.get(`${base}/runs/:id/events/:eventId`, async (req, res) => {
    const { id, eventId } = validate(eventParams, req.params);
    const run = engine.require(id);
    const event = store.event(id, eventId);
    if (!event) throw new HttpError(404, 'NOT_FOUND', 'No such event in this run');
    // Business records come from their owners at request time; unreachable is stated as such.
    const records = await Promise.all(
      run.destinations.map(async (destination) => {
        for (const service of servicesFor(run.lab, destination)) {
          try {
            return await consumerRecord(service, id, eventId);
          } catch (error) {
            if (error instanceof UpstreamError && error.status === 404) {
              return { destination, record: null };
            }
          }
        }
        return { destination, record: null, unreachable: true };
      }),
    );
    res.json({ ...event, records });
  });

  app.get(`${base}/runs/:id/logs`, (req, res) => {
    const { id } = validate(runParams, req.params);
    const { afterSeq, limit } = validate(logsQuery, req.query);
    engine.require(id);
    res.json({ items: store.logs(id, afterSeq, limit) });
  });

  app.get(`${base}/labs/:lab/topology`, async (req, res) => {
    res.json(await broker.observe(validate(labParams, req.params).lab));
  });

  app.get(`${base}/labs/:lab/services`, async (req, res) => {
    const { lab } = validate(labParams, req.params);
    const items = await engine.serviceStatuses(lab, 0);
    res.json({ items, observedAt: new Date().toISOString() });
  });

  app.post(`${base}/labs/:lab/services/:serviceId/control`, async (req, res) => {
    const { lab, serviceId } = validate(controlParams, req.params);
    const { action } = validate(controlRequestSchema, req.body);
    const service = servicesOf(lab).find((s) => s.id === serviceId);
    if (!service) throw new HttpError(404, 'NOT_FOUND', 'Unknown service for this lab');
    res.json(await controlConsumer(service, action).catch(unavailable('SERVICE_UNAVAILABLE')));
  });
}

/** Served on a port that Compose never publishes to the host. */
export function internalRoutes(app: Express, store: MonitoringStore): void {
  app.post('/internal/logs', (req, res) => {
    const { records, dropped } = validate(logBatchSchema, req.body);
    if (dropped > 0) store.recordDroppedLogs(records[0]?.service ?? 'unknown', dropped);
    res.status(202).json({ added: store.ingestLogs(records) });
  });
}
