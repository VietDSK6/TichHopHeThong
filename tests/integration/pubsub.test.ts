import { afterEach, beforeAll, describe, expect, it, onTestFailed } from 'vitest';
import { compose, eventually, management } from '../support/compose.ts';
import {
  allEvents,
  control,
  get,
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

const SERVICES = BASE.map((destination) => SUBSCRIBERS[destination].service);

describe('Pub/Sub lab on the real broker', () => {
  beforeAll(async () => {
    await compose('up', '-d', '--build', '--wait', 'keycloak', 'demo-api', 'academic', ...SERVICES);
    // finance-worker-1 is only used here to prove that the MQ database stays untouched.
    await compose('up', '-d', '--build', '--wait', 'finance-worker-1');
    for (const service of SERVICES) await control('pubsub', service, 'resume');
    await consuming(SERVICES);
    // Preconditions: run `pnpm test:clean` if an earlier failure left messages or LMS bound.
    await drained(BASE);
    const topology = await get<{ destinations: string[] }>('/labs/pubsub/topology');
    expect(topology.destinations.sort()).toEqual([...BASE].sort());
  });

  afterEach(async () => {
    await compose('start', 'notification');
    await eventually(
      'notification control',
      () => control('pubsub', 'notification', 'resume'),
      (status) => status.state === 'consuming',
    );
    await consuming(SERVICES);
  });

  const dumpOnFailure = (runId: string) =>
    onTestFailed(async () => {
      console.error('summary', JSON.stringify(await summary(runId).catch(String)));
      console.error('services', JSON.stringify(await services('pubsub').catch(String)));
      for (const d of BASE) console.error(d, JSON.stringify(await pubsubDepth(d).catch(String)));
    });

  it('T06 one event reaches three subscribers with the same event ID', async () => {
    const runId = await startRun({ lab: 'pubsub', count: 1 });
    dumpOnFailure(runId);
    const done = await untilRun(runId, 'completed', (s) => s.state === 'completed');
    expect(done).toMatchObject({ confirmedEvents: 1, expectedOutcomes: 3, successfulOutcomes: 3 });

    const events = await allEvents(runId);
    expect(events).toHaveLength(1);
    const eventId = events[0]?.eventId;
    for (const destination of BASE) {
      expect(await eventIdsIn(SUBSCRIBERS[destination], runId)).toEqual([eventId]);
    }

    const detail = await eventually(
      'three ACK_SENT logs',
      () =>
        get<{
          logs: { stage: string; service: string; attemptId: string | null }[];
          records: { destination: string; record: unknown }[];
        }>(`/runs/${runId}/events/${eventId}`),
      (d) => d.logs.filter((l) => l.stage === 'ACK_SENT').length === 3,
    );
    // Published once, delivered three times: one confirm, three separate attempts and ACKs.
    expect(detail.logs.filter((l) => l.stage === 'PUBLISH_CONFIRMED')).toHaveLength(1);
    const acks = detail.logs.filter((l) => l.stage === 'ACK_SENT');
    expect(acks.map((l) => l.service).sort()).toEqual([...SERVICES].sort());
    expect(new Set(acks.map((l) => l.attemptId)).size).toBe(3);
    expect(detail.records.every((r) => r.record !== null)).toBe(true);

    // Independent labs: the MQ Finance database and queue know nothing about this run.
    expect(
      await sql(
        'finance-worker-1',
        '/data/finance.db',
        'SELECT fee_id FROM tuition_fees WHERE run_id = ?',
        runId,
      ),
    ).toEqual([]);
  });

  it('T07 100 events: 100 unique per subscriber, 300 outcomes, correct records', async () => {
    const runId = await startRun({ lab: 'pubsub', count: 100 });
    dumpOnFailure(runId);
    const done = await untilRun(runId, 'completed', (s) => s.state === 'completed');
    expect(done).toMatchObject({
      confirmedEvents: 100,
      expectedOutcomes: 300,
      successfulOutcomes: 300,
      successfulByDestination: { finance: 100, notification: 100, analytics: 100 },
      telemetryIncomplete: false,
    });
    expect(done.expectedDestinations.sort()).toEqual([...BASE].sort());

    const published = new Set((await allEvents(runId)).map((e) => e.eventId));
    expect(published.size).toBe(100);
    for (const destination of BASE) {
      const ids = await eventIdsIn(SUBSCRIBERS[destination], runId);
      expect(ids).toHaveLength(100);
      expect(new Set(ids)).toEqual(published);
    }

    // Business rules, checked against what Academic stored for the same events.
    const [academic] = await sql<{ credits: number }>(
      'academic',
      '/data/academic.db',
      `SELECT SUM(c.credits) AS credits FROM enrollments e
       JOIN courses c ON c.course_id = e.course_id WHERE e.run_id = ?`,
      runId,
    );
    const [finance] = await sql<{ total: number; unpaid: number }>(
      'finance-pubsub',
      '/data/finance.db',
      `SELECT SUM(amount_vnd) AS total, SUM(status = 'UNPAID') AS unpaid
       FROM tuition_fees WHERE run_id = ?`,
      runId,
    );
    expect(finance).toEqual({ total: (academic?.credits ?? 0) * 500_000, unpaid: 100 });
    const perCourse = 'GROUP BY course_id ORDER BY course_id';
    expect(
      await sql(
        'analytics',
        '/data/analytics.db',
        `SELECT course_id, COUNT(*) AS n FROM enrollment_facts WHERE run_id = ? ${perCourse}`,
        runId,
      ),
    ).toEqual(
      await sql(
        'academic',
        '/data/academic.db',
        `SELECT course_id, COUNT(*) AS n FROM enrollments WHERE run_id = ? ${perCourse}`,
        runId,
      ),
    );

    // Broker view: one fanout exchange with three independent queues, now empty.
    const bindings = await management<{ destination: string }[]>(
      `exchanges/${encodeURIComponent('/pubsub-lab')}/academic.events/bindings/source`,
    );
    expect(bindings.map((b) => b.destination).sort()).toEqual(
      BASE.map((d) => `${d}.events`).sort(),
    );
    await drained(BASE);
    console.log('T07 result', JSON.stringify({ ...done.successfulByDestination, ...done.timings }));
  });

  /** Shared T09 assertions; only the way Notification goes away and comes back differs. */
  async function outage(stop: () => Promise<unknown>, recover: () => Promise<unknown>) {
    await drained(BASE);
    await stop();
    const runId = await startRun({ lab: 'pubsub', count: 10 });
    dumpOnFailure(runId);
    const during = await untilRun(
      runId,
      'other subscribers finished and the run waiting',
      (s) =>
        s.state === 'waiting' &&
        s.successfulByDestination['finance'] === 10 &&
        s.successfulByDestination['analytics'] === 10,
    );
    expect(during).toMatchObject({ state: 'waiting', confirmedEvents: 10, successfulOutcomes: 20 });
    expect(await pubsubDepth('notification')).toEqual({ ready: 10, unacked: 0, consumers: 0 });
    expect(await eventIdsIn(SUBSCRIBERS.finance, runId)).toHaveLength(10);
    expect(await eventIdsIn(SUBSCRIBERS.analytics, runId)).toHaveLength(10);
    // An unreachable subscriber is unknown, so the API must say that its view is incomplete.
    const reachable = (await services('pubsub')).find((s) => s.id === 'notification')?.reachable;
    expect((await summary(runId)).telemetryIncomplete).toBe(!reachable);

    await recover();
    const done = await untilRun(runId, 'completed', (s) => s.state === 'completed');
    expect(done).toMatchObject({ successfulOutcomes: 30, telemetryIncomplete: false });
    const ids = await eventIdsIn(SUBSCRIBERS.notification, runId);
    expect(ids).toHaveLength(10);
    expect(new Set(ids)).toEqual(new Set(await eventIdsIn(SUBSCRIBERS.finance, runId)));
    await drained(BASE);
  }

  it('T09 Notification paused: others finish, backlog of 10, resume completes', async () => {
    await outage(
      async () =>
        expect(await control('pubsub', 'notification', 'pause')).toMatchObject({ state: 'paused' }),
      () => control('pubsub', 'notification', 'resume'),
    );
  });

  it('T09 Notification container stopped and started: same recovery', async () => {
    await outage(
      () => compose('stop', 'notification'),
      () => compose('start', 'notification'),
    );
  });
});
