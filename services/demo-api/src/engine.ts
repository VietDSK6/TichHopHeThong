import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import type { ConsumerStatus, EventLab, Lab } from '@campusflow/event-contracts';
import { errorMessage } from '@campusflow/rabbitmq-client';
import { HttpError, type EventLogger } from '@campusflow/service-kit';
import type { BrokerMonitor, TopologySnapshot } from './broker-monitor.ts';
import {
  consumerOutcomes,
  consumerStatus,
  PULL_PAGE,
  UpstreamError,
  type AcademicClient,
} from './clients.ts';
import { servicesFor, servicesOf } from './registry.ts';
import { ACTIVE_STATES, nextRunState, percentile } from './run-state.ts';
import type { MonitoringStore, Run, RunConfig } from './store.ts';

const TICK_MS = 500;

export interface ServiceStatus {
  id: string;
  destination: string;
  optional: boolean;
  reachable: boolean;
  status: ConsumerStatus | null;
}

/** Starts runs and keeps their recorded facts in step with Academic and the consumers. */
export class RunEngine {
  readonly #store: MonitoringStore;
  readonly #academic: AcademicClient;
  readonly #broker: BrokerMonitor;
  readonly #log: EventLogger;
  #timer: NodeJS.Timeout | null = null;
  #ticking = false;
  /** Outcome cursors per run and destination; losing them only causes an idempotent re-read. */
  #cursors = new Map<string, number>();
  /** Runs in the middle of a retry request: the tick must not judge them on old facts. */
  #held = new Set<string>();
  #statusCache = new Map<EventLab, { at: number; value: Promise<ServiceStatus[]> }>();
  /** Runs whose last refresh could not reach every source. */
  #incomplete = new Set<string>();

  constructor(
    store: MonitoringStore,
    academic: AcademicClient,
    broker: BrokerMonitor,
    log: EventLogger,
  ) {
    this.#store = store;
    this.#academic = academic;
    this.#broker = broker;
    this.#log = log;
  }

  start(): void {
    this.#timer = setInterval(() => void this.#tick(), TICK_MS);
  }

  stop(): void {
    if (this.#timer) clearInterval(this.#timer);
  }

  async create(
    lab: Lab,
    config: RunConfig,
    clientRequestId: string | null,
  ): Promise<{ run: Run; created: boolean }> {
    const existing = clientRequestId ? this.#store.runByClientRequest(clientRequestId) : null;
    if (existing) return { run: existing, created: false };
    const topology = await this.#broker.observe(lab);
    const run: Run = {
      runId: randomUUID(),
      lab,
      state: 'created',
      reason: null,
      config,
      destinations: topology.destinations,
      jobRunning: false,
      createdAt: new Date().toISOString(),
      startedAt: null,
      finishedAt: null,
    };
    this.#store.createRun(run, clientRequestId);
    return { run, created: true };
  }

  /** Starting a run that already left `created` returns it unchanged: nothing is republished. */
  async startRun(runId: string): Promise<Run> {
    const run = this.require(runId);
    if (run.state !== 'created') return run;

    const topology = await this.#requirePublishable(run.lab);
    const config: RunConfig = {
      ...run.config,
      services: await this.#serviceConfig(run.lab),
      // Left over from an earlier (for example cancelled) run; makes queue metrics ambiguous.
      residualAtStart: topology.queueMetrics.some(
        (q) => topology.boundQueues.includes(q.queue) && (q.ready ?? 0) + (q.unacked ?? 0) > 0,
      ),
    };
    if (!this.#store.startRun(runId, topology.destinations, config)) {
      const current = this.require(runId);
      if (current.state !== 'created') return current;
      throw new HttpError(409, 'LAB_BUSY', `Another ${run.lab} run is active`);
    }
    // 202: hand the job to Academic and answer. Progress is followed by the tick, and if this
    // request fails the tick repeats it (the job is idempotent by run ID).
    await this.#ensureJob(this.require(runId)).catch((error: unknown) => {
      this.#log.warn('publish job not handed over yet', { runId, error: errorMessage(error) });
    });
    return this.require(runId);
  }

  async cancel(runId: string): Promise<Run> {
    const run = this.require(runId);
    if (run.state !== 'created' && !ACTIVE_STATES.includes(run.state)) {
      throw new HttpError(409, 'RUN_NOT_ACTIVE', `Run is ${run.state}`);
    }
    if (run.state !== 'created') {
      await this.#academic.cancel(runId).catch((error: unknown) => {
        if (error instanceof UpstreamError && error.status === 404) return;
        throw new HttpError(503, 'ACADEMIC_UNAVAILABLE', errorMessage(error));
      });
    }
    this.#store.cancelRun(runId, 'Cancelled by operator; delivered or queued work may continue');
    return this.require(runId);
  }

  /** Explicit retry of failed/unknown publications. Academic resends the same event IDs. */
  async retryPublications(runId: string): Promise<Run> {
    const run = this.require(runId);
    if (!['waiting', 'partial_failed', 'failed'].includes(run.state)) {
      throw new HttpError(409, 'RUN_NOT_RETRYABLE', `Run is ${run.state}`);
    }
    const { failed, unknown } = this.#store.publicationCounts(runId);
    if (failed + unknown === 0) {
      throw new HttpError(409, 'NOTHING_TO_RETRY', 'No failed or unknown publication');
    }
    await this.#requirePublishable(run.lab);
    this.#held.add(runId);
    try {
      // A tick already in progress may still hold facts from before the retry.
      while (this.#ticking) await sleep(50);
      if (!this.#store.reopenRun(runId)) {
        throw new HttpError(409, 'LAB_BUSY', `Another ${run.lab} run is active`);
      }
      try {
        await this.#academic.retry(runId);
      } catch (error) {
        // Nothing was resent as far as we know; go back to judging the run on its facts.
        await this.refresh(runId);
        throw new HttpError(503, 'RETRY_NOT_STARTED', errorMessage(error));
      }
      await this.refresh(runId);
    } finally {
      this.#held.delete(runId);
    }
    return this.require(runId);
  }

  metrics(lab: EventLab): Promise<TopologySnapshot> {
    return this.#broker.observe(lab);
  }

  /** Shared by all streams, so that more viewers do not mean more polling. */
  serviceStatuses(lab: EventLab, maxAgeMs = 1_000): Promise<ServiceStatus[]> {
    const cached = this.#statusCache.get(lab);
    if (cached && Date.now() - cached.at < maxAgeMs) return cached.value;
    const value = Promise.all(
      servicesOf(lab).map(async (service) => {
        const { id, destination, optional } = service;
        const status = await consumerStatus(service).catch(() => null);
        return { id, destination, optional, reachable: status !== null, status };
      }),
    );
    this.#statusCache.set(lab, { at: Date.now(), value });
    return value;
  }

  require(runId: string): Run {
    const run = this.#store.run(runId);
    if (!run) throw new HttpError(404, 'NOT_FOUND', 'No such run');
    return run;
  }

  async summary(runId: string): Promise<Record<string, unknown>> {
    const run = this.require(runId);
    const started = run.startedAt !== null;
    const publications = this.#store.publicationCounts(runId);
    const stages = this.#store.stageCounts(runId);
    const outcomes = this.#store.outcomeCounts(runId);
    const topology = await this.#broker.observe(run.lab);

    const droppedLogRecords = run.startedAt ? this.#store.droppedLogsSince(run.startedAt) : 0;

    const successfulByDestination: Record<string, number> = {};
    for (const destination of run.destinations) successfulByDestination[destination] = 0;
    const workerOutcomes: Record<string, number> = {};
    for (const { destination, workerId, count } of outcomes) {
      successfulByDestination[destination] = (successfulByDestination[destination] ?? 0) + count;
      workerOutcomes[workerId] = (workerOutcomes[workerId] ?? 0) + count;
    }

    return {
      runId,
      lab: run.lab,
      state: run.state,
      reason: run.reason,
      config: run.config,
      createdAt: run.createdAt,
      startedAt: run.startedAt,
      finishedAt: run.finishedAt,
      requestedEvents: run.config.count,
      pendingPublishes: publications.pending,
      confirmedEvents: publications.confirmed,
      failedPublishes: publications.failed,
      unknownPublishes: publications.unknown,
      expectedDestinations: run.destinations,
      destinationsAre: started ? 'snapshot' : 'preview',
      expectedOutcomes: run.config.count * run.destinations.length,
      expectedByDestination: Object.fromEntries(run.destinations.map((d) => [d, run.config.count])),
      successfulOutcomes: outcomes.reduce((total, o) => total + o.count, 0),
      successfulByDestination,
      workerOutcomes,
      // From consumer logs, which are best effort; see telemetryIncomplete.
      observedFromLogs: {
        deliveryAttempts: stages.RECEIVED ?? 0,
        duplicatesSkipped: stages.DUPLICATE_SKIPPED ?? 0,
        rejectedAttempts: stages.REJECTED ?? 0,
        processingFailures: stages.PROCESSING_FAILED ?? 0,
        acksSent: stages.ACK_SENT ?? 0,
      },
      lastLogSeq: this.#store.lastLogSeq(runId),
      droppedLogRecords,
      telemetryIncomplete: this.#incomplete.has(runId) || droppedLogRecords > 0,
      timings: this.#timings(run),
      // Whole-lab broker counters at one instant; not per-run and not additive with the above.
      queueMetrics: topology.queueMetrics,
      metricsObservedAt: topology.observedAt,
      metricsStale: topology.stale,
    };
  }

  /** Pull current facts for one run and advance its state. */
  async refresh(runId: string): Promise<void> {
    const run = this.require(runId);
    let complete = true;
    const attempt = async (what: string, work: () => Promise<void>): Promise<void> => {
      try {
        await work();
      } catch (error) {
        complete = false;
        this.#log.warn('run refresh incomplete', { runId, what, error: errorMessage(error) });
      }
    };

    let jobRunning = run.jobRunning;
    await attempt('academic', async () => {
      jobRunning = (await this.#ensureJob(run)).state === 'running';
      await this.#pullPublications(runId);
    });
    for (const destination of run.destinations) {
      await attempt(destination, () => this.#pullOutcomes(run, destination));
    }
    if (complete) this.#incomplete.delete(runId);
    else this.#incomplete.add(runId);

    let missingOutcomes = 0;
    let rejectedOutcomes = 0;
    for (const destination of run.destinations) {
      const services = servicesFor(run.lab, destination).map((entry) => entry.logName);
      const { missing, rejected } = this.#store.missingOutcomes(runId, destination, services);
      missingOutcomes += missing;
      rejectedOutcomes += rejected;
    }
    const facts = {
      requested: run.config.count,
      jobRunning,
      ...this.#store.publicationCounts(runId),
      missingOutcomes,
      rejectedOutcomes,
    };
    const next = nextRunState(facts);
    this.#store.updateActive(runId, next, jobRunning);
    if (next !== run.state) this.#log.info('run state', { runId, from: run.state, to: next });
  }

  async #tick(): Promise<void> {
    if (this.#ticking) return;
    this.#ticking = true;
    try {
      for (const run of this.#store.activeRuns()) {
        if (!this.#held.has(run.runId)) await this.refresh(run.runId);
      }
    } catch (error) {
      this.#log.error('run engine tick failed', { error: errorMessage(error) });
    } finally {
      this.#ticking = false;
    }
  }

  /** Broker reachable, required queues bound, publisher connected; else a 503 with the reason. */
  async #requirePublishable(lab: Lab): Promise<TopologySnapshot> {
    const topology = await this.#broker.fresh(lab).catch((error: unknown) => {
      throw new HttpError(503, 'BROKER_UNAVAILABLE', errorMessage(error));
    });
    if (topology.missingQueues.length > 0) {
      throw new HttpError(503, 'TOPOLOGY_INCOMPLETE', 'Required queues are not bound', {
        missingQueues: topology.missingQueues,
      });
    }
    const health = await this.#academic.health().catch((error: unknown) => {
      throw new HttpError(503, 'ACADEMIC_UNAVAILABLE', errorMessage(error));
    });
    if (!health.publisherReady[lab]) {
      throw new HttpError(
        503,
        'PUBLISHER_NOT_CONNECTED',
        'Academic is not connected to the broker',
      );
    }
    return topology;
  }

  /** The job request is idempotent by run ID, so repeating it after a lost response is safe. */
  async #ensureJob(run: Run) {
    try {
      return await this.#academic.job(run.runId);
    } catch (error) {
      if (!(error instanceof UpstreamError) || error.status !== 404) throw error;
      const { count, delayMs, selection } = run.config;
      return this.#academic.createJob({
        runId: run.runId,
        lab: run.lab,
        count,
        delayMs,
        ...(selection ? { selection } : {}),
      });
    }
  }

  async #pullPublications(runId: string): Promise<void> {
    for (;;) {
      const cursor = this.#store.publicationCursor(runId);
      const page = await this.#academic.publications(runId, cursor);
      this.#store.upsertPublications(page.items);
      // A short page means caught up. Waiting for an empty one would follow a running job to its
      // end, because publishing keeps changing rows.
      if (page.items.length < PULL_PAGE) return;
    }
  }

  /** Workers of one destination share a database, so any reachable one can answer. */
  async #pullOutcomes(run: Run, destination: string): Promise<void> {
    const candidates = servicesFor(run.lab, destination);
    const key = `${run.runId}/${destination}`;
    let lastError: unknown = new Error(`no registered service for ${destination}`);
    for (const service of candidates) {
      try {
        for (;;) {
          const cursor = this.#cursors.get(key) ?? 0;
          const page = await consumerOutcomes(service, run.runId, cursor);
          this.#store.upsertOutcomes(destination, page.items);
          this.#cursors.set(key, page.next);
          if (page.items.length < PULL_PAGE) return;
        }
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError;
  }

  async #serviceConfig(lab: Lab): Promise<Record<string, unknown>> {
    const entries = await Promise.all(
      servicesOf(lab).map(async (service) => {
        const status = await consumerStatus(service).catch(() => null);
        return [
          service.id,
          status && { state: status.state, prefetch: status.prefetch, ...status.config },
        ] as const;
      }),
    );
    return Object.fromEntries(entries);
  }

  #timings(run: Run): Record<string, unknown> | null {
    if (!run.startedAt) return null;
    const { firstConfirmedAt, lastCommitAt, latenciesMs } = this.#store.timingFacts(run.runId);
    const since = (from: string | null): number | null =>
      from && lastCommitAt ? Date.parse(lastCommitAt) - Date.parse(from) : null;
    const wallMs = since(run.startedAt);
    return {
      firstConfirmedAt,
      lastCommitAt,
      startToLastCommitMs: wallMs,
      firstConfirmToLastCommitMs: since(firstConfirmedAt),
      throughputPerSecond: wallMs ? latenciesMs.length / (wallMs / 1000) : null,
      // Producer-to-business latency: commit time minus occurredAt, same host clock.
      latencyP50Ms: percentile(latenciesMs, 50),
      latencyP95Ms: percentile(latenciesMs, 95),
    };
  }
}
