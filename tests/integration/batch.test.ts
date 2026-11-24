import { setTimeout as sleep } from 'node:timers/promises';
import { beforeAll, describe, expect, it } from 'vitest';
import { compose } from '../support/compose.ts';
import { allEvents, api, control, createRun, sql, summary, untilRun } from '../support/lab.ts';
import { BASE, consuming, drained, eventIdsIn, SUBSCRIBERS } from '../support/pubsub.ts';

const WORKERS = ['finance-worker-1', 'finance-worker-2', 'finance-worker-3'];

/** AC-05: the largest allowed batch, in both labs, while the API stays usable. */
describe('batch of 1000', () => {
  beforeAll(async () => {
    const names = BASE.map((destination) => SUBSCRIBERS[destination].service);
    await compose(
      'up',
      '-d',
      '--build',
      '--wait',
      'keycloak',
      'demo-api',
      'academic',
      ...WORKERS,
      ...names,
    );
    for (const id of WORKERS) await control('mq', id, 'resume');
    for (const id of names) await control('pubsub', id, 'resume');
    await consuming(names);
    await drained(BASE);
  });

  async function run(lab: 'mq' | 'pubsub') {
    const runId = await createRun({ lab, count: 1000 });
    const before = performance.now();
    expect((await api('POST', `/runs/${runId}/start`)).status).toBe(202);
    const startMs = Math.round(performance.now() - before);
    // 202 means accepted: it must not wait for the batch to be published.
    expect(startMs).toBeLessThan(1_500);
    // Probe while the batch is being published and processed, not afterwards.
    const latencies: number[] = [];
    let running = true;
    const probe = (async () => {
      while (running) {
        const before = performance.now();
        await summary(runId);
        latencies.push(performance.now() - before);
        await sleep(100);
      }
    })();
    const done = await untilRun(
      runId,
      'completed',
      (s) => s.state === 'completed',
      110_000,
    ).finally(() => (running = false));
    await probe;
    const slowestMs = Math.round(Math.max(...latencies));
    const ids = new Set((await allEvents(runId)).map((event) => event.eventId));
    expect(ids.size).toBe(1000);
    expect(done).toMatchObject({ confirmedEvents: 1000, failedPublishes: 0, unknownPublishes: 0 });
    expect(latencies.length).toBeGreaterThan(5);
    expect(slowestMs).toBeLessThan(2_000);
    console.log(
      `batch 1000 ${lab}`,
      JSON.stringify({ ...done.timings, startMs, probes: latencies.length, slowestMs }),
    );
    return { runId, ids, done };
  }

  it('MQ: 1000 confirmed, 1000 unique fees', async () => {
    const { runId, ids, done } = await run('mq');
    expect(done.successfulOutcomes).toBe(1000);
    const fees = await sql<{ event_id: string }>(
      'finance-worker-1',
      '/data/finance.db',
      'SELECT event_id FROM tuition_fees WHERE run_id = ?',
      runId,
    );
    expect(fees).toHaveLength(1000);
    expect(new Set(fees.map((fee) => fee.event_id))).toEqual(ids);
  });

  it('Pub/Sub: 1000 unique per subscriber, 3000 outcomes', async () => {
    const { runId, ids, done } = await run('pubsub');
    expect(done.successfulOutcomes).toBe(3000);
    for (const destination of BASE) {
      const stored = await eventIdsIn(SUBSCRIBERS[destination], runId);
      expect(stored).toHaveLength(1000);
      expect(new Set(stored)).toEqual(ids);
    }
  });
});
