import { afterEach, beforeAll, describe, expect, it, onTestFailed } from 'vitest';
import { openConnection } from '@campusflow/rabbitmq-client';
import { compose, eventually, management, TEST_ENV } from '../support/compose.ts';
import {
  allEvents,
  api,
  control,
  createRun,
  get,
  queueDepth,
  services,
  sql,
  startRun,
  summary,
  untilRun,
} from '../support/lab.ts';

const WORKERS = ['finance-worker-1', 'finance-worker-2', 'finance-worker-3'];
const DB = '/data/finance.db';

interface Fee {
  fee_id: string;
  event_id: string;
  enrollment_id: string;
  amount_vnd: number;
  status: string;
}
interface LogItem {
  stage: string;
  eventId: string;
  workerId: string | null;
  attemptId: string | null;
  seq: number;
}

const fees = (runId: string) =>
  sql<Fee>('finance-worker-1', DB, 'SELECT * FROM tuition_fees WHERE run_id = ?', runId);
const depth = () => queueDepth('/mq-lab', 'finance.tasks');

async function allLogs(runId: string): Promise<LogItem[]> {
  const items: LogItem[] = [];
  for (;;) {
    const page = await get<{ items: LogItem[] }>(
      `/runs/${runId}/logs?afterSeq=${items.at(-1)?.seq ?? 0}&limit=500`,
    );
    if (page.items.length === 0) return items;
    items.push(...page.items);
  }
}

const workersConsuming = (count = 3) =>
  eventually(
    `${count} workers consuming`,
    async () => ({ list: await services('mq'), queue: await depth() }),
    ({ list, queue }) =>
      list.filter((s) => s.status?.state === 'consuming').length === count &&
      queue.consumers === count,
  );

const emptyQueue = () =>
  eventually('empty finance.tasks', depth, (q) => q.ready === 0 && q.unacked === 0);

describe('MQ lab on the real broker', () => {
  beforeAll(async () => {
    await compose('up', '-d', '--build', '--wait', 'keycloak', 'demo-api', 'academic', ...WORKERS);
    for (const worker of WORKERS) await control('mq', worker, 'resume');
    await workersConsuming();
    // A precondition, not a cleanup: run `pnpm test:clean` if an earlier failure left messages.
    await emptyQueue();
  });

  // Leave no worker paused for the next test, even after a failed assertion.
  afterEach(async () => {
    for (const worker of WORKERS) await control('mq', worker, 'resume');
    await workersConsuming();
  });

  const dumpOnFailure = (runId: string) =>
    onTestFailed(async () => {
      console.error('queue', JSON.stringify(await depth().catch(String)));
      console.error('services', JSON.stringify(await services('mq').catch(String)));
      console.error('summary', JSON.stringify(await summary(runId).catch(String)));
    });

  it('T01 one valid enrollment: event, confirm, fee and ACK', async () => {
    const runId = await startRun({
      lab: 'mq',
      count: 1,
      selection: { studentId: 'DEMO-STU-0007', courseId: 'DEMO-C02' },
    });
    dumpOnFailure(runId);
    await untilRun(runId, 'completed', (s) => s.state === 'completed');

    const events = await allEvents(runId);
    expect(events).toHaveLength(1);
    const eventId = events[0]?.eventId ?? '';
    expect(events[0]).toMatchObject({ publishState: 'confirmed', publishAttempts: 1 });

    const detail = await eventually(
      'ACK_SENT log',
      () =>
        get<{
          event: { eventType: string; payload: { studentId: string; credits: number } };
          logs: LogItem[];
          records: { destination: string; record: { amount_vnd: number } | null }[];
        }>(`/runs/${runId}/events/${eventId}`),
      (d) => d.logs.some((l) => l.stage === 'ACK_SENT'),
    );
    expect(detail.event).toMatchObject({
      eventType: 'student.enrolled',
      payload: { studentId: 'DEMO-STU-0007', courseId: 'DEMO-C02', credits: 4 },
    });
    expect(detail.records[0]?.record).toMatchObject({ amount_vnd: 2_000_000, status: 'UNPAID' });
    expect(detail.logs.map((l) => l.stage)).toEqual(
      expect.arrayContaining(['ENROLLMENT_CREATED', 'PUBLISH_CONFIRMED', 'RECEIVED']),
    );

    const rows = await fees(runId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ event_id: eventId, amount_vnd: 2_000_000, status: 'UNPAID' });
  });

  it('T02 100 events, 3 workers, prefetch 1, delay 300 ms', async () => {
    await emptyQueue();
    const runId = await startRun({ lab: 'mq', count: 100, delayMs: 300 });
    dumpOnFailure(runId);
    const done = await untilRun(runId, 'completed', (s) => s.state === 'completed', 90_000);

    // API view
    expect(done).toMatchObject({
      confirmedEvents: 100,
      failedPublishes: 0,
      unknownPublishes: 0,
      expectedOutcomes: 100,
      successfulOutcomes: 100,
      telemetryIncomplete: false,
    });
    const events = await allEvents(runId);
    const confirmedIds = events.filter((e) => e.publishState === 'confirmed').map((e) => e.eventId);
    expect(new Set(confirmedIds).size).toBe(100);

    // Finance database view, read inside its own container
    const rows = await fees(runId);
    expect(rows).toHaveLength(100);
    expect(new Set(rows.map((r) => r.event_id))).toEqual(new Set(confirmedIds));
    expect(new Set(rows.map((r) => r.enrollment_id)).size).toBe(100);
    const processed = await sql<{ worker_id: string; n: number }>(
      'finance-worker-1',
      DB,
      'SELECT worker_id, COUNT(*) AS n FROM processed_events WHERE run_id = ? GROUP BY worker_id',
      runId,
    );
    expect(processed.reduce((total, row) => total + row.n, 0)).toBe(100);
    expect(processed.length).toBeGreaterThanOrEqual(2); // participation, not an even split
    expect(Object.fromEntries(processed.map((r) => [r.worker_id, r.n]))).toEqual(
      done.workerOutcomes,
    );

    // Broker view
    await emptyQueue();

    // Delivery attempts mapped to events: in this healthy run, one attempt each
    const logs = await eventually(
      '100 ACK_SENT logs',
      () => allLogs(runId),
      (items) => items.filter((l) => l.stage === 'ACK_SENT').length >= 100,
    );
    const attempts = new Map<string, number>();
    for (const log of logs.filter((l) => l.stage === 'RECEIVED')) {
      attempts.set(log.eventId, (attempts.get(log.eventId) ?? 0) + 1);
    }
    expect(attempts.size).toBe(100);
    console.log('T02 result', JSON.stringify({ workers: done.workerOutcomes, ...done.timings }));
    expect(Math.max(...attempts.values())).toBe(1);
  });

  it('T03 a paused worker drains, then receives nothing while the others continue', async () => {
    const runId = await startRun({ lab: 'mq', count: 30, delayMs: 300 });
    dumpOnFailure(runId);
    await untilRun(runId, 'first outcomes', (s) => s.successfulOutcomes >= 3);
    const paused = await control('mq', 'finance-worker-2', 'pause');
    expect(paused).toMatchObject({ state: 'paused', inFlight: 0 });

    const countOf = async () =>
      (
        await sql<{ n: number }>(
          'finance-worker-1',
          DB,
          "SELECT COUNT(*) AS n FROM processed_events WHERE run_id = ? AND worker_id = 'finance-worker-2'",
          runId,
        )
      )[0]?.n;
    const atPause = await countOf();
    expect((await summary(runId)).state).toBe('waiting'); // work is really left for the others

    const done = await untilRun(runId, 'completed', (s) => s.state === 'completed');
    expect(done.successfulOutcomes).toBe(30);
    expect(await countOf()).toBe(atPause);
    expect((await fees(runId)).length).toBe(30);
    expect(done.observedFromLogs.duplicatesSkipped).toBe(0);
  });

  it('T04 + T05 all workers paused: real backlog and no outcomes; resume drains it', async () => {
    await emptyQueue();
    for (const worker of WORKERS) {
      expect(await control('mq', worker, 'pause')).toMatchObject({ state: 'paused' });
    }
    const runId = await startRun({ lab: 'mq', count: 10 });
    dumpOnFailure(runId);
    const waiting = await untilRun(runId, 'waiting', (s) => s.state === 'waiting');
    expect(waiting).toMatchObject({ confirmedEvents: 10, successfulOutcomes: 0 });
    const backlog = await eventually('backlog of 10', depth, (q) => q.ready === 10);
    expect(backlog).toEqual({ ready: 10, unacked: 0, consumers: 0 });
    expect(await fees(runId)).toHaveLength(0);
    // The queue and its binding survive while nobody consumes.
    const bindings = await management<{ destination: string }[]>(
      `exchanges/${encodeURIComponent('/mq-lab')}/finance.direct/bindings/source`,
    );
    expect(bindings.map((b) => b.destination)).toEqual(['finance.tasks']);

    for (const worker of WORKERS) await control('mq', worker, 'resume');
    const done = await untilRun(runId, 'completed', (s) => s.state === 'completed');
    expect(done.successfulOutcomes).toBe(10);
    expect(await fees(runId)).toHaveLength(10);
    await emptyQueue();
  });

  it('reports queue depth that agrees with an AMQP passive declare during a run', async () => {
    const connection = await openConnection(
      {
        hostname: '127.0.0.1',
        port: Number(TEST_ENV.AMQP_PORT),
        username: TEST_ENV.RABBITMQ_USER,
        password: TEST_ENV.RABBITMQ_PASSWORD,
      },
      '/mq-lab',
      'metrics-freshness-test',
    );
    try {
      const channel = await connection.createChannel();
      const runId = await startRun({ lab: 'mq', count: 40, delayMs: 300 });
      dumpOnFailure(runId);
      const observed = new Set<number | null | undefined>();
      await untilRun(runId, 'completed', (s) => {
        observed.add(s.queueMetrics.find((q) => q.queue === 'finance.tasks')?.ready);
        return s.state === 'completed';
      });
      expect((await channel.checkQueue('finance.tasks')).messageCount).toBe(0);
      // A frozen metric would show one value; a live backlog of 40 drains through many.
      expect(observed.size).toBeGreaterThanOrEqual(3);

      const second = await startRun({ lab: 'mq', count: 40, delayMs: 300 });
      await untilRun(second, 'half way', (s) => s.successfulOutcomes >= 10);
      for (let i = 0; i < 3; i += 1) {
        const amqp = (await channel.checkQueue('finance.tasks')).messageCount;
        const api = (await summary(second)).queueMetrics[0]?.ready ?? Number.NaN;
        // Up to 1 s of API cache plus processing at ~10 events/s.
        expect(Math.abs(api - amqp)).toBeLessThanOrEqual(13);
        expect(api).toBeGreaterThan(0);
      }
      await untilRun(second, 'completed', (s) => s.state === 'completed');
    } finally {
      await connection.close();
    }
  });

  it('repeating start returns the run and publishes nothing new', async () => {
    const runId = await startRun({ lab: 'mq', count: 5 });
    const again = await api<{ runId: string }>('POST', `/runs/${runId}/start`);
    expect(again).toMatchObject({ status: 202, body: { runId } });
    await untilRun(runId, 'completed', (s) => s.state === 'completed');
    await api('POST', `/runs/${runId}/start`);
    expect(await fees(runId)).toHaveLength(5);
    const stored = await sql<{ n: number; attempts: number }>(
      'academic',
      '/data/academic.db',
      'SELECT COUNT(*) AS n, SUM(attempts) AS attempts FROM publications WHERE run_id = ?',
      runId,
    );
    expect(stored).toEqual([{ n: 5, attempts: 5 }]);
  });

  it('rejects a second active run, reuses clientRequestId, and cancels', async () => {
    for (const worker of WORKERS) await control('mq', worker, 'pause');
    const first = await startRun({ lab: 'mq', count: 2 });
    const second = await createRun({ lab: 'mq', count: 1 });
    expect(await api('POST', `/runs/${second}/start`)).toMatchObject({
      status: 409,
      body: { error: { code: 'LAB_BUSY' } },
    });
    await untilRun(first, 'waiting', (s) => s.state === 'waiting');
    expect(await api('POST', `/runs/${first}/cancel`)).toMatchObject({
      status: 200,
      body: { state: 'cancelled' },
    });

    const clientRequestId = crypto.randomUUID();
    const input = { lab: 'mq', count: 1, clientRequestId };
    const a = await api<{ runId: string }>('POST', '/runs', input);
    const b = await api<{ runId: string }>('POST', '/runs', input);
    expect([a.status, b.status]).toEqual([201, 200]);
    expect(b.body.runId).toBe(a.body.runId);

    // Cancelling does not recall queued messages; let them drain for the next test.
    // Business rows, not queue depth: broker statistics can be up to a second old.
    for (const worker of WORKERS) await control('mq', worker, 'resume');
    await eventually(
      'queued work of the cancelled run',
      () => fees(first),
      (rows) => rows.length === 2,
    );
    expect((await summary(first)).state).toBe('cancelled');
  });

  it('validates input at the API boundary', async () => {
    for (const input of [
      { lab: 'mq', count: 0 },
      { lab: 'mq', count: 1001 },
      { lab: 'mq', count: 1, delayMs: 1001 },
      { lab: 'other', count: 1 },
      { lab: 'mq', count: 2, selection: { studentId: 'a', courseId: 'b' } },
    ]) {
      expect(await api('POST', '/runs', input)).toMatchObject({
        status: 400,
        body: { error: { code: 'INVALID_INPUT' } },
      });
    }
    expect((await api('GET', `/runs/${crypto.randomUUID()}`)).status).toBe(404);
    const unknown = await api('POST', '/labs/mq/services/rabbitmq/control', { action: 'pause' });
    expect(unknown.status).toBe(404);
  });
});
