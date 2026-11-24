/**
 * Demo CLI over the public API. Examples:
 *   pnpm demo status mq
 *   pnpm demo run mq 100 300        # 100 events, 300 ms delay, follow until finished
 *   pnpm demo pause mq finance-worker-2
 *   pnpm demo resume mq finance-worker-2
 *   pnpm demo show <runId>
 */
import { setTimeout as sleep } from 'node:timers/promises';

const API = `http://127.0.0.1:${process.env['API_PORT'] ?? '3000'}/api/v1`;
const [command, ...args] = process.argv.slice(2);

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const json = (await response.json()) as T;
  if (!response.ok)
    throw new Error(`${method} ${path} -> ${response.status} ${JSON.stringify(json)}`);
  return json;
}

interface Summary {
  state: string;
  requestedEvents: number;
  confirmedEvents: number;
  expectedOutcomes: number;
  successfulOutcomes: number;
  workerOutcomes: Record<string, number>;
  successfulByDestination: Record<string, number>;
  observedFromLogs: Record<string, number>;
  queueMetrics: { queue: string; ready: number | null; unacked: number | null }[];
  metricsStale: boolean;
  timings: Record<string, unknown> | null;
}

const FINISHED = ['completed', 'partial_failed', 'failed', 'cancelled'];

async function follow(runId: string): Promise<void> {
  for (;;) {
    const s = await call<Summary>('GET', `/runs/${runId}`);
    const queues = s.queueMetrics
      .map((q) => `${q.queue} ready=${q.ready ?? '?'} unacked=${q.unacked ?? '?'}`)
      .join(', ');
    console.log(
      `${s.state.padEnd(10)} confirmed ${s.confirmedEvents}/${s.requestedEvents}  ` +
        `outcomes ${s.successfulOutcomes}/${s.expectedOutcomes}  [${queues}]` +
        (s.metricsStale ? ' (broker metrics stale)' : ''),
    );
    if (FINISHED.includes(s.state)) {
      const { workerOutcomes, successfulByDestination, observedFromLogs, timings } = s;
      console.log({ workerOutcomes, successfulByDestination, observedFromLogs, timings });
      return;
    }
    await sleep(1_000);
  }
}

switch (command) {
  case 'status': {
    const lab = args[0] ?? 'mq';
    console.dir(await call('GET', `/labs/${lab}/topology`), { depth: null });
    console.dir(await call('GET', `/labs/${lab}/services`), { depth: null });
    break;
  }
  case 'run': {
    const [lab = 'mq', count = '10', delayMs = '0'] = args;
    const { runId } = await call<{ runId: string }>('POST', '/runs', {
      lab,
      count: Number(count),
      delayMs: Number(delayMs),
    });
    console.log(`run ${runId}`);
    await call('POST', `/runs/${runId}/start`);
    await follow(runId);
    break;
  }
  case 'pause':
  case 'resume': {
    const [lab = 'mq', service = ''] = args;
    const path = `/labs/${lab}/services/${encodeURIComponent(service)}/control`;
    console.dir(await call('POST', path, { action: command }));
    break;
  }
  case 'show':
    await follow(args[0] ?? '');
    break;
  default:
    console.log(
      'Commands: status <lab> | run <lab> <count> <delayMs> | pause|resume <lab> <service> | show <runId>',
    );
    process.exitCode = 1;
}
