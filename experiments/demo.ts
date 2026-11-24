/**
 * Demo CLI over the public API. Examples:
 *   pnpm demo status mq
 *   pnpm demo run mq 100 300        # 100 events, 300 ms delay, follow until finished
 *   pnpm demo pause mq finance-worker-2
 *   pnpm demo resume mq finance-worker-2
 *   pnpm demo show <runId>
 *   pnpm demo retry <runId>         # resend failed/unknown publications, same event IDs
 *   pnpm demo lms:remove --yes      # rehearsal reset: delete the LMS queue and its messages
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
  case 'retry':
    console.dir(await call('POST', `/runs/${args[0] ?? ''}/retry-publications`));
    await follow(args[0] ?? '');
    break;
  case 'show':
    await follow(args[0] ?? '');
    break;
  case 'lms:remove': {
    if (args[0] !== '--yes') {
      throw new Error('This deletes lms.events and any message in it. Repeat with --yes.');
    }
    const { items } = await call<{ items: { state: string }[] }>('GET', '/runs?lab=pubsub');
    if (items.some((run) => ['publishing', 'waiting'].includes(run.state))) {
      throw new Error('A Pub/Sub run is active. Finish or cancel it first.');
    }
    const user = process.env['RABBITMQ_USER'] ?? '';
    const password = process.env['RABBITMQ_PASSWORD'] ?? '';
    const port = process.env['RABBITMQ_MANAGEMENT_PORT'] ?? '15672';
    // if-unused: the broker itself refuses while LMS is still consuming.
    const response = await fetch(
      `http://127.0.0.1:${port}/api/queues/${encodeURIComponent('/pubsub-lab')}/lms.events?if-unused=true`,
      {
        method: 'DELETE',
        headers: {
          authorization: `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`,
        },
      },
    );
    if (response.ok) console.log('lms.events removed');
    else if (response.status === 404) console.log('lms.events does not exist');
    else {
      throw new Error(
        `Not removed (HTTP ${response.status}). Stop LMS first: docker compose --profile lms stop lms`,
      );
    }
    break;
  }
  default:
    console.log(
      'Commands: status <lab> | run <lab> <count> <delayMs> | pause|resume <lab> <service> | show|retry <runId> | lms:remove --yes',
    );
    process.exitCode = 1;
}
