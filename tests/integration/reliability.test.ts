import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterEach, beforeAll, describe, expect, it, onTestFailed } from 'vitest';
import { compose, composeWith, eventually, TEST_ENV } from '../support/compose.ts';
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
import {
  BASE,
  consuming,
  drained,
  eventIdsIn,
  pubsubDepth,
  SUBSCRIBERS,
} from '../support/pubsub.ts';
import { newEvent, publishRaw } from '../support/raw-publisher.ts';
import { cliToken } from '../support/sso.ts';

const WORKERS = ['finance-worker-1', 'finance-worker-2', 'finance-worker-3'];
const SUBSCRIBER_SERVICES = BASE.map((d) => SUBSCRIBERS[d].service);
const FINANCE_DB = '/data/finance.db';

interface LogRow {
  stage: string;
  service: string;
  worker_id: string | null;
  event_id: string | null;
  run_id: string | null;
  attempt_id: string | null;
  details_json: string;
}

/** Monitoring logs read directly, so runs unknown to the API can be checked too. */
const logsWhere = (condition: string, ...params: string[]) =>
  sql<LogRow>(
    'demo-api',
    '/data/monitoring.db',
    `SELECT * FROM event_logs WHERE ${condition} ORDER BY seq`,
    ...params,
  );
const fees = (runId: string, service = 'finance-worker-1') =>
  sql<{ event_id: string }>(
    service,
    FINANCE_DB,
    'SELECT event_id FROM tuition_fees WHERE run_id = ?',
    runId,
  );
const mqDepth = () => queueDepth('/mq-lab', 'finance.tasks');
const mqDrained = () =>
  eventually('empty finance.tasks', mqDepth, (q) => q.ready === 0 && q.unacked === 0);

const allConsuming = async () => {
  await eventually(
    'three MQ workers consuming',
    async () => ({ list: await services('mq'), queue: await mqDepth() }),
    ({ list, queue }) =>
      list.filter((s) => s.status?.state === 'consuming').length === 3 && queue.consumers === 3,
    60_000,
  );
  await consuming(SUBSCRIBER_SERVICES);
};

const publisherReady = () =>
  eventually(
    'Academic connected to the broker',
    () => get<{ academic: { publisherReady?: { mq: boolean; pubsub: boolean } } }>('/health'),
    ({ academic }) => academic.publisherReady?.mq === true && academic.publisherReady.pubsub,
    60_000,
  );

const dumpOnFailure = (runId: string) =>
  onTestFailed(async () => {
    console.error('summary', JSON.stringify(await summary(runId).catch(String)));
    console.error('services', JSON.stringify(await services('mq').catch(String)));
    console.error('queue', JSON.stringify(await mqDepth().catch(String)));
  });

describe('reliability on the real broker', () => {
  beforeAll(async () => {
    const names = [...WORKERS, ...SUBSCRIBER_SERVICES];
    await compose('up', '-d', '--build', '--wait', 'keycloak', 'demo-api', 'academic', ...names);
    for (const id of WORKERS) await control('mq', id, 'resume');
    for (const id of SUBSCRIBER_SERVICES) await control('pubsub', id, 'resume');
    await allConsuming();
    await mqDrained();
    await drained(BASE);
  });

  // Whatever a test broke, the next one starts from a working stack.
  afterEach(async () => {
    await compose('unpause', 'rabbitmq').catch(() => undefined);
    await compose('start', 'rabbitmq');
    // Docker reports a container as unhealthy from a pause until its next probe, and
    // `up --wait` gives up on that at once, so poll for the probe instead.
    await eventually(
      'healthy broker',
      () => compose('ps', '--format', '{{.Health}}', 'rabbitmq'),
      (health) => health === 'healthy',
      60_000,
    );
    await compose('up', '-d', '--wait', 'academic', 'demo-api', ...WORKERS, ...SUBSCRIBER_SERVICES);
    await publisherReady();
    for (const id of WORKERS) await control('mq', id, 'resume');
    await allConsuming();
  });

  it('T10 MQ: every kind of invalid message is rejected once, without effect or hot loop', async () => {
    const marker = randomUUID();
    const base = newEvent('mq');
    const invalid = {
      json: `{not json ${marker}`,
      version: JSON.stringify({ ...base, eventId: randomUUID(), eventVersion: 99, marker }),
      type: JSON.stringify({
        ...base,
        eventId: randomUUID(),
        eventType: 'student.dropped',
        marker,
      }),
      credits: JSON.stringify({
        ...base,
        eventId: randomUUID(),
        payload: { ...base.payload, credits: 7 },
        marker,
      }),
      lab: JSON.stringify({ ...newEvent('pubsub'), eventId: randomUUID(), marker }),
    };
    await publishRaw('mq', Object.values(invalid));

    const rejected = () => logsWhere("stage = 'REJECTED' AND details_json LIKE ?", `%${marker}%`);
    const rows = await eventually('five rejections', rejected, (r) => r.length >= 5);
    await sleep(2_000); // long enough for a requeue loop to show itself
    expect(await rejected()).toHaveLength(5);
    const reasons = rows.map((r) => (JSON.parse(r.details_json) as { reason: string }).reason);
    expect(reasons.filter((r) => r === 'INVALID_JSON')).toHaveLength(1);
    expect(reasons.filter((r) => r.startsWith('SCHEMA_INVALID'))).toHaveLength(3);
    expect(reasons.filter((r) => r.startsWith('LAB_MISMATCH'))).toHaveLength(1);

    // Exactly one delivery attempt each, and no fabricated ID for the unreadable one.
    for (const row of rows) {
      const attempts = await logsWhere('attempt_id = ?', row.attempt_id ?? '');
      expect(attempts.map((a) => a.stage)).toEqual(['RECEIVED', 'REJECTED']);
    }
    const unreadable = rows.find((r) => r.details_json.includes('INVALID_JSON'));
    expect(unreadable).toMatchObject({ event_id: null, run_id: null });

    expect(await fees(base.runId)).toEqual([]);
    expect(await mqDepth()).toEqual({ ready: 0, unacked: 0, consumers: 3 });
    expect((await services('mq')).every((s) => s.status?.state === 'consuming')).toBe(true);
  });

  it('T10 Pub/Sub: each subscriber rejects its own copy', async () => {
    const event = { ...newEvent('pubsub'), eventVersion: 99 };
    await publishRaw('pubsub', [JSON.stringify(event)]);
    const rows = await eventually(
      'three rejections',
      () => logsWhere("stage = 'REJECTED' AND event_id = ?", event.eventId),
      (r) => r.length >= 3,
    );
    expect(rows.map((r) => r.service).sort()).toEqual([...SUBSCRIBER_SERVICES].sort());
    for (const destination of BASE) {
      expect(await eventIdsIn(SUBSCRIBERS[destination], event.runId)).toEqual([]);
    }
    await drained(BASE);
  });

  it('T11 republishing a stored event adds attempts but no second effect', async () => {
    const mqRun = await startRun({ lab: 'mq', count: 3 });
    await untilRun(mqRun, 'completed', (s) => s.state === 'completed');
    const psRun = await startRun({ lab: 'pubsub', count: 1 });
    await untilRun(psRun, 'completed', (s) => s.state === 'completed');

    for (const [lab, runId, copies] of [
      ['mq', mqRun, 1],
      ['pubsub', psRun, 3],
    ] as const) {
      const before = await untilRun(
        runId,
        'all ACK logs',
        (s) => s.observedFromLogs.acksSent === s.expectedOutcomes,
      );
      const eventId = (await allEvents(runId))[0]?.eventId ?? '';
      const detail = await get<{ event: unknown }>(`/runs/${runId}/events/${eventId}`);
      await publishRaw(lab, [JSON.stringify(detail.event)]);
      const after = await untilRun(
        runId,
        'duplicates acknowledged',
        (s) => s.observedFromLogs.acksSent === before.observedFromLogs.acksSent + copies,
      );
      expect(after.observedFromLogs).toMatchObject({
        duplicatesSkipped: copies,
        deliveryAttempts: before.observedFromLogs.deliveryAttempts + copies,
      });
      expect(after).toMatchObject({
        state: 'completed',
        successfulOutcomes: before.successfulOutcomes,
      });
    }
    expect(await fees(mqRun)).toHaveLength(3);
    for (const destination of BASE) {
      expect(await eventIdsIn(SUBSCRIBERS[destination], psRun)).toHaveLength(1);
    }
  });

  it('T12 worker killed after commit, before ACK: redelivered, recognised, one fee', async () => {
    const event = newEvent('mq');
    await publishRaw('mq', [JSON.stringify(event)], { 'x-test-gate': 'hold-before-ack' });
    await eventually(
      'committed fee',
      () => fees(event.runId),
      (rows) => rows.length === 1,
    );
    const [processed] = await sql<{ worker_id: string; attempt_id: string }>(
      'finance-worker-1',
      FINANCE_DB,
      'SELECT worker_id, attempt_id FROM processed_events WHERE event_id = ?',
      event.eventId,
    );
    const victim = processed?.worker_id ?? '';
    const survivor = WORKERS.find((w) => w !== victim) ?? '';
    // Committed but unacknowledged: the broker still holds the message.
    await eventually('one unacked message', mqDepth, (q) => q.unacked === 1 && q.ready === 0);
    const stages = async () => (await logsWhere('event_id = ?', event.eventId)).map((l) => l.stage);
    await eventually('commit log', stages, (s) => s.includes('EFFECT_COMMITTED'));
    expect(await stages()).toEqual(['RECEIVED', 'EFFECT_COMMITTED']);

    await compose('kill', victim);
    const logs = await eventually(
      'duplicate acknowledged by another worker',
      () => logsWhere('event_id = ?', event.eventId),
      (rows) => rows.some((l) => l.stage === 'ACK_SENT'),
    );
    expect(logs.map((l) => l.stage)).toEqual([
      'RECEIVED',
      'EFFECT_COMMITTED',
      'RECEIVED',
      'DUPLICATE_SKIPPED',
      'ACK_SENT',
    ]);
    const [first, , second, duplicate] = logs;
    expect(first?.worker_id).toBe(victim);
    expect(second?.worker_id).not.toBe(victim);
    expect(second?.attempt_id).not.toBe(first?.attempt_id);
    expect(JSON.parse(second?.details_json ?? '{}')).toMatchObject({ redelivered: true });
    expect(JSON.parse(duplicate?.details_json ?? '{}')).toMatchObject({ redelivered: true });
    expect(await fees(event.runId, survivor)).toHaveLength(1);
    await mqDrained();
    console.log('T12 result', JSON.stringify({ victim, finishedBy: second?.worker_id }));
  });

  it('T13a broker down at start: 503, nothing published, and the run can start later', async () => {
    const runId = await createRun({ lab: 'mq', count: 5 });
    await compose('stop', 'rabbitmq');
    expect(await api('POST', `/runs/${runId}/start`)).toMatchObject({
      status: 503,
      body: { error: { code: 'BROKER_UNAVAILABLE' } },
    });
    const down = await summary(runId);
    expect(down).toMatchObject({ state: 'created', confirmedEvents: 0, metricsStale: true });
    // Unknown is null, never a reassuring zero.
    expect(down.queueMetrics.every((q) => q.ready === null && q.unacked === null)).toBe(true);

    await compose('up', '-d', '--wait', 'rabbitmq');
    await publisherReady();
    await allConsuming();
    expect((await api('POST', `/runs/${runId}/start`)).status).toBe(202);
    await untilRun(runId, 'completed', (s) => s.state === 'completed');
    expect(await fees(runId)).toHaveLength(5);
  });

  it('T13b publishing while the broker is down: all failed, then retried with the same IDs', async () => {
    const runId = randomUUID();
    // Bypass the API preflight: ask Academic directly, from inside the private network.
    const academic = async (path: string, body?: unknown) => {
      const script = `
        const [path, body] = process.argv.slice(1);
        fetch('http://academic:3100' + path, {
          method: body ? 'POST' : 'GET',
          headers: { 'content-type': 'application/json' },
          ...(body ? { body } : {}),
        }).then((r) => r.text()).then(console.log);`;
      const output = await compose(
        ...['exec', '-T', 'demo-api', 'node', '-e', script, '--', path],
        ...(body === undefined ? [] : [JSON.stringify(body)]),
      );
      return JSON.parse(output) as { state: string; confirmed: number; failed: number };
    };
    const stored = () =>
      sql<{ event_id: string; state: string; attempts: number; error: string | null }>(
        'academic',
        '/data/academic.db',
        'SELECT event_id, state, attempts, error FROM publications WHERE run_id = ? ORDER BY event_id',
        runId,
      );

    await compose('stop', 'rabbitmq');
    await academic('/internal/publish-jobs', { runId, lab: 'mq', count: 10, delayMs: 0 });
    const failed = await eventually(
      'job settled',
      () => academic(`/internal/publish-jobs/${runId}`),
      (job) => job.state === 'done',
    );
    expect(failed).toMatchObject({ confirmed: 0, failed: 10 });
    const before = await stored();
    expect(before.every((p) => p.error === 'BROKER_UNAVAILABLE')).toBe(true);

    await compose('up', '-d', '--wait', 'rabbitmq');
    await publisherReady();
    await academic(`/internal/publish-jobs/${runId}/retry`, {});
    await eventually(
      'retry settled',
      () => academic(`/internal/publish-jobs/${runId}`),
      (job) => job.state === 'done' && job.confirmed === 10,
    );
    const after = await stored();
    expect(after.map((p) => p.event_id)).toEqual(before.map((p) => p.event_id));
    expect(after.every((p) => p.state === 'confirmed' && p.attempts === 2)).toBe(true);
    const rows = await eventually(
      'ten fees',
      () => fees(runId),
      (r) => r.length === 10,
    );
    expect(new Set(rows.map((r) => r.event_id))).toEqual(new Set(after.map((p) => p.event_id)));
  });

  /** Start a paced run, break the broker mid-way, and return the run with its honest record. */
  async function pacedRun(count: number): Promise<string> {
    await composeWith({ TEST_PUBLISH_PACE_MS: '60' }, 'up', '-d', '--wait', 'academic');
    await publisherReady();
    const runId = await startRun({ lab: 'mq', count });
    dumpOnFailure(runId);
    await untilRun(runId, 'some confirmed', (s) => s.confirmedEvents >= 5);
    return runId;
  }

  async function retryToCompletion(runId: string, count: number): Promise<void> {
    const idsBefore = (await allEvents(runId)).map((e) => e.eventId);
    expect((await api('POST', `/runs/${runId}/retry-publications`)).status).toBe(202);
    const done = await untilRun(runId, 'completed after retry', (s) => s.state === 'completed');
    expect(done).toMatchObject({
      confirmedEvents: count,
      failedPublishes: 0,
      unknownPublishes: 0,
      successfulOutcomes: count,
    });
    const idsAfter = (await allEvents(runId)).map((e) => e.eventId);
    expect(new Set(idsAfter)).toEqual(new Set(idsBefore));
    const rows = await fees(runId);
    expect(rows).toHaveLength(count);
    expect(new Set(rows.map((r) => r.event_id))).toEqual(new Set(idsBefore));
    expect((await api('POST', `/runs/${runId}/retry-publications`)).status).toBe(409);
  }

  it('T13c broker stopped mid-batch: no false confirm, then an explicit retry completes', async () => {
    const runId = await pacedRun(60);
    await compose('stop', 'rabbitmq');
    const broken = await untilRun(
      runId,
      'every publication settled',
      (s) => s.confirmedEvents + s.failedPublishes + s.unknownPublishes === 60,
    );
    expect(broken.failedPublishes + broken.unknownPublishes).toBeGreaterThan(0);
    expect(broken.confirmedEvents).toBeGreaterThan(0);
    expect(broken.state).not.toBe('completed');

    await compose('up', '-d', '--wait', 'rabbitmq');
    await publisherReady();
    await allConsuming();
    await untilRun(runId, 'partial_failed', (s) => s.state === 'partial_failed');
    // Every confirmed event really has an effect: none was confirmed and then lost.
    const confirmed = (await allEvents(runId)).filter((e) => e.publishState === 'confirmed');
    const paid = new Set((await fees(runId)).map((r) => r.event_id));
    expect(confirmed.every((e) => paid.has(e.eventId))).toBe(true);
    console.log(
      'T13c broken',
      JSON.stringify({
        confirmed: broken.confirmedEvents,
        failed: broken.failedPublishes,
        unknown: broken.unknownPublishes,
      }),
    );
    await retryToCompletion(runId, 60);
  });

  it('T13d broker frozen mid-batch: unknown results, real ambiguity, no duplicate effect', async () => {
    const runId = await pacedRun(40);
    await compose('pause', 'rabbitmq');
    const frozen = await untilRun(
      runId,
      'confirm timeouts recorded as unknown',
      (s) => s.unknownPublishes > 0,
    );
    expect(frozen.state).not.toBe('completed');
    await compose('unpause', 'rabbitmq');
    const settled = await untilRun(runId, 'partial_failed', (s) => s.state === 'partial_failed');
    expect(settled.unknownPublishes).toBeGreaterThan(0);

    // The ambiguity is real: some "unknown" messages had reached the queue after all.
    const unknownIds = (await allEvents(runId))
      .filter((e) => e.publishState === 'unknown')
      .map((e) => e.eventId);
    const paid = new Set((await fees(runId)).map((r) => r.event_id));
    const arrived = unknownIds.filter((id) => paid.has(id)).length;
    expect(arrived).toBeGreaterThan(0);
    console.log(
      'T13d frozen',
      JSON.stringify({ confirmed: settled.confirmedEvents, unknown: unknownIds.length, arrived }),
    );
    await retryToCompletion(runId, 40);
    // Retrying an event that had arrived is a duplicate delivery, skipped by idempotency.
    await untilRun(
      runId,
      'duplicates logged',
      (s) => s.observedFromLogs.duplicatesSkipped === arrived,
    );
  });

  it('demo-api stopped mid-run: business work continues and totals reconcile after restart', async () => {
    const runId = await startRun({ lab: 'mq', count: 100, delayMs: 100 });
    dumpOnFailure(runId);
    await untilRun(runId, 'work under way', (s) => s.successfulOutcomes >= 5);
    await compose('stop', 'demo-api');
    const midway = (await fees(runId)).length;
    expect(midway).toBeLessThan(100);
    await eventually(
      '100 fees without monitoring',
      () => fees(runId),
      (rows) => rows.length === 100,
    );
    await compose('start', 'demo-api');
    const done = await untilRun(
      runId,
      'completed, with logs kept by the senders',
      (s) => s.state === 'completed' && s.observedFromLogs.acksSent === 100,
    );
    expect(done).toMatchObject({
      confirmedEvents: 100,
      successfulOutcomes: 100,
      telemetryIncomplete: false,
      observedFromLogs: { deliveryAttempts: 100, duplicatesSkipped: 0 },
    });
  });

  it('SSE replays missed logs by Last-Event-ID without gaps or repeats', async () => {
    const base = `http://127.0.0.1:${TEST_ENV.API_PORT}/api/v1`;
    interface Message {
      id: number | null;
      event: string;
    }
    /** Read a stream until enough logs arrived, or until the predicate is satisfied. */
    async function read(
      runId: string,
      lastEventId: number | null,
      until: (messages: Message[]) => boolean,
    ): Promise<Message[]> {
      const abort = new AbortController();
      const timeout = setTimeout(() => abort.abort(), 20_000);
      const messages: Message[] = [];
      try {
        const response = await fetch(`${base}/runs/${runId}/stream`, {
          signal: abort.signal,
          headers: {
            authorization: `Bearer ${await cliToken()}`,
            ...(lastEventId === null ? {} : { 'last-event-id': String(lastEventId) }),
          },
        });
        expect(response.headers.get('content-type')).toContain('text/event-stream');
        const decoder = new TextDecoder();
        let buffer = '';
        for await (const chunk of response.body ?? []) {
          buffer += decoder.decode(chunk, { stream: true });
          const blocks = buffer.split('\n\n');
          buffer = blocks.pop() ?? '';
          for (const block of blocks) {
            const event = /^event: (.+)$/m.exec(block)?.[1];
            const id = /^id: (\d+)$/m.exec(block)?.[1];
            if (event) messages.push({ id: id === undefined ? null : Number(id), event });
          }
          if (until(messages)) break;
        }
      } finally {
        clearTimeout(timeout);
        abort.abort();
      }
      return messages;
    }
    const logIds = (messages: Message[]) =>
      messages.filter((m) => m.event === 'log').map((m) => m.id);

    const runId = await startRun({ lab: 'mq', count: 10, delayMs: 100 });
    const first = await read(
      runId,
      null,
      (m) =>
        logIds(m).length >= 15 && ['summary', 'ping'].every((e) => m.some((x) => x.event === e)),
    );
    expect(first.map((m) => m.event)).toEqual(
      expect.arrayContaining(['log', 'summary', 'metrics', 'service_status', 'ping']),
    );
    // Snapshots have no ID, so they never move the replay position.
    expect(first.filter((m) => m.event !== 'log').every((m) => m.id === null)).toBe(true);
    const seen = logIds(first).slice(0, 15);
    const resumeFrom = seen.at(-1) ?? 0;

    await untilRun(runId, 'all ACKs', (s) => s.observedFromLogs.acksSent === 10);
    const stored = (await get<{ items: { seq: number }[] }>(`/runs/${runId}/logs?limit=500`)).items;
    const rest = logIds(
      await read(runId, resumeFrom, (m) => logIds(m).length >= stored.length - seen.length),
    );
    expect([...seen, ...rest]).toEqual(stored.map((l) => l.seq));

    const authorization = `Bearer ${await cliToken()}`;
    const missing = await fetch(`${base}/runs/${randomUUID()}/stream`, {
      headers: { authorization },
    });
    expect(missing.status).toBe(404);
    const bad = await fetch(`${base}/runs/${runId}/stream`, {
      headers: { authorization, 'last-event-id': 'x' },
    });
    expect(bad.status).toBe(400);
    await bad.body?.cancel();
  });

  it('exports real evidence as JSON and CSV', async () => {
    const runId = await startRun({ lab: 'pubsub', count: 4 });
    await untilRun(
      runId,
      'all ACKs',
      (s) => s.state === 'completed' && s.observedFromLogs.acksSent === 12,
    );
    const json = await get<{
      summary: { successfulOutcomes: number };
      events: { eventId: string; outcomes: { destination: string; effectId: string }[] }[];
      logs: { stage: string }[];
    }>(`/runs/${runId}/export?format=json`);
    expect(json.summary.successfulOutcomes).toBe(12);
    expect(json.events.every((e) => e.outcomes.length === 3)).toBe(true);
    expect(json.logs.filter((l) => l.stage === 'ACK_SENT')).toHaveLength(12);
    const effectIds = json.events.flatMap((e) =>
      e.outcomes.filter((o) => o.destination === 'finance').map((o) => o.effectId),
    );
    const feeIds = await sql<{ fee_id: string }>(
      'finance-pubsub',
      FINANCE_DB,
      'SELECT fee_id FROM tuition_fees WHERE run_id = ?',
      runId,
    );
    expect(new Set(effectIds)).toEqual(new Set(feeIds.map((r) => r.fee_id)));

    const csv = await (
      await fetch(`http://127.0.0.1:${TEST_ENV.API_PORT}/api/v1/runs/${runId}/export?format=csv`, {
        headers: { authorization: `Bearer ${await cliToken()}` },
      })
    ).text();
    const lines = csv.trim().split('\r\n');
    expect(lines).toHaveLength(13);
    expect(lines.slice(1).every((line) => line.includes(',committed,'))).toBe(true);
    expect((await pubsubDepth('finance')).ready).toBe(0);
  });
});
