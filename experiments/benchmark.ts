/**
 * T14 on the running demo stack: `pnpm benchmark [repetitions=3] [count=100] [delayMs=300]`.
 *
 * MQ lab only, 1/2/3 Finance workers, same workload. One warm-up run is discarded and the
 * repetitions are interleaved (1,2,3,1,2,3,...) so that drift of the machine affects every
 * group alike. Workers are paused or resumed between runs, never during one. Results go to
 * evidence/benchmark-<time>/, plus the raw export of each run.
 */
import { execFile } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { arch, cpus, platform, totalmem } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import { exclusionReason, summarize, type BenchmarkRun } from './benchmark-stats.ts';

const ROOT = join(import.meta.dirname, '..');
const API = `http://127.0.0.1:${process.env['API_PORT'] ?? '3000'}/api/v1`;
const WORKERS = ['finance-worker-1', 'finance-worker-2', 'finance-worker-3'];

const positive = (value: string | undefined, fallback: number): number => {
  const n = value === undefined ? fallback : Number(value);
  if (!Number.isInteger(n) || n < 0) throw new Error(`Not a whole number: ${value}`);
  return n;
};
const repetitions = positive(process.argv[2], 3);
const count = positive(process.argv[3], 100);
const delayMs = positive(process.argv[4], 300);

const exec = promisify(execFile);
const command = async (file: string, ...args: string[]): Promise<string> =>
  (await exec(file, args, { cwd: ROOT })).stdout.trim();

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok) throw new Error(`${path} -> ${response.status} ${await response.text()}`);
  return (await response.json()) as T;
}

interface Summary {
  runId: string;
  state: string;
  config: {
    residualAtStart?: boolean;
    services?: Record<string, { prefetch?: number } | null>;
  };
  confirmedEvents: number;
  successfulOutcomes: number;
  workerOutcomes: Record<string, number>;
  observedFromLogs: { deliveryAttempts: number; duplicatesSkipped: number; acksSent: number };
  timings: {
    startToLastCommitMs: number | null;
    firstConfirmToLastCommitMs: number | null;
    throughputPerSecond: number | null;
    latencyP50Ms: number | null;
    latencyP95Ms: number | null;
  } | null;
}
interface Topology {
  stale: boolean;
  queueMetrics: {
    queue: string;
    ready: number | null;
    unacked: number | null;
    consumers: number | null;
  }[];
}

const FINISHED = ['completed', 'partial_failed', 'failed', 'cancelled'];

async function until<T>(
  what: string,
  probe: () => Promise<T>,
  accept: (value: T) => boolean,
  timeoutMs = 20_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await probe();
    if (accept(value)) return value;
    if (Date.now() > deadline) throw new Error(`Timed out: ${what}: ${JSON.stringify(value)}`);
    await sleep(250);
  }
}

const control = (worker: string, action: 'pause' | 'resume') =>
  call('POST', `/labs/mq/services/${worker}/control`, { action });

/** Exactly these workers consume: checked against the broker's own consumer list. */
async function activate(workers: readonly string[]): Promise<void> {
  for (const worker of WORKERS)
    await control(worker, workers.includes(worker) ? 'resume' : 'pause');
  await until(
    `${workers.length} consumers and an empty queue`,
    () => call<Topology>('GET', '/labs/mq/topology'),
    ({ stale, queueMetrics }) => {
      const queue = queueMetrics.find((q) => q.queue === 'finance.tasks');
      return (
        !stale && queue?.consumers === workers.length && queue.ready === 0 && queue.unacked === 0
      );
    },
  );
}

async function measure(workers: readonly string[], repetition: number): Promise<BenchmarkRun> {
  await activate(workers);
  const { runId } = await call<{ runId: string }>('POST', '/runs', { lab: 'mq', count, delayMs });
  await call('POST', `/runs/${runId}/start`);
  const summary = () => call<Summary>('GET', `/runs/${runId}`);
  const limitMs = 60_000 + count * (delayMs + 200);
  let result: Summary;
  try {
    result = await until('run finished', summary, (s) => FINISHED.includes(s.state), limitMs);
    // Logs are shipped in batches; wait for the last ones so that attempts are complete.
    result = await until(
      'all ACK logs',
      summary,
      (s) => s.observedFromLogs.acksSent >= s.successfulOutcomes,
      5_000,
    ).catch(() => result);
  } catch {
    // Too slow: record it as it is, excluded, and free the lab for the next run.
    result = await summary();
    if (!FINISHED.includes(result.state)) await call('POST', `/runs/${runId}/cancel`);
  }
  for (const service of Object.values(result.config.services ?? {})) {
    if (service?.prefetch !== undefined) prefetch.add(service.prefetch);
  }
  const run = {
    runId,
    workers: workers.length,
    repetition,
    state: result.state,
    confirmed: result.confirmedEvents,
    outcomes: result.successfulOutcomes,
    attempts: result.observedFromLogs.deliveryAttempts,
    duplicates: result.observedFromLogs.duplicatesSkipped,
    wallMs: result.timings?.startToLastCommitMs ?? null,
    firstConfirmToLastCommitMs: result.timings?.firstConfirmToLastCommitMs ?? null,
    throughputPerSecond: result.timings?.throughputPerSecond ?? null,
    latencyP50Ms: result.timings?.latencyP50Ms ?? null,
    latencyP95Ms: result.timings?.latencyP95Ms ?? null,
    distribution: result.workerOutcomes,
  };
  const residual = result.config.residualAtStart === true;
  return { ...run, excluded: exclusionReason(run, count, workers, residual) };
}

const seconds = (ms: number | null | undefined): string =>
  ms === null || ms === undefined ? '-' : (ms / 1000).toFixed(2);

const active = (await call<{ items: { state: string }[] }>('GET', '/runs?lab=mq')).items.filter(
  (run) => ['publishing', 'waiting'].includes(run.state),
);
if (active.length > 0) throw new Error('An MQ run is active. Finish or cancel it first.');

const resumeAll = async (): Promise<void> => {
  for (const worker of WORKERS) await control(worker, 'resume');
};
// `finally` does not run on a signal, and a forgotten paused worker would spoil the next demo.
let interrupted = false;
process.on('SIGINT', () => {
  if (interrupted) process.exit(130);
  interrupted = true;
  console.error('\ninterrupted: resuming workers; a run in progress continues');
  void resumeAll().finally(() => process.exit(130));
});

const startedAt = new Date().toISOString();
const runs: BenchmarkRun[] = [];
/** As the workers reported it at the start of each run. */
const prefetch = new Set<number>();
let warmUp: BenchmarkRun | undefined;
try {
  warmUp = await measure(WORKERS, 0);
  console.log(`warm-up (discarded)  3 workers  ${seconds(warmUp.wallMs)} s`);
  for (let repetition = 1; repetition <= repetitions; repetition += 1) {
    for (let workers = 1; workers <= WORKERS.length; workers += 1) {
      const run = await measure(WORKERS.slice(0, workers), repetition);
      runs.push(run);
      console.log(
        `rep ${repetition}  ${workers} worker(s)  ${seconds(run.wallMs)} s  ` +
          `${run.throughputPerSecond?.toFixed(2) ?? '-'}/s  ${JSON.stringify(run.distribution)}` +
          (run.excluded ? `  EXCLUDED: ${run.excluded}` : ''),
      );
    }
  }
} finally {
  // Always leave the lab as it was found: every worker consuming.
  await resumeAll();
}

const groups = summarize(runs);
const environment = {
  startedAt,
  finishedAt: new Date().toISOString(),
  commit: await command('git', 'rev-parse', 'HEAD'),
  workingTreeClean: (await command('git', 'status', '--porcelain')) === '',
  host: `${platform()} ${arch()}, ${cpus()[0]?.model ?? 'unknown CPU'}, ${cpus().length} logical CPUs, ${Math.round(totalmem() / 2 ** 30)} GiB`,
  docker: await command('docker', 'info', '--format', '{{.ServerVersion}}, {{.NCPU}} CPUs'),
  broker: await command('docker', 'compose', 'images', 'rabbitmq', '--format', 'json').then(
    (json) => {
      const [image] = JSON.parse(json) as { Repository: string; Tag: string }[];
      return image ? `${image.Repository}:${image.Tag}` : 'unknown';
    },
  ),
  workload: {
    lab: 'mq',
    count,
    delayMs,
    prefetch: [...prefetch],
    repetitions,
    order: 'interleaved',
  },
};

const directory = join(ROOT, 'evidence', `benchmark-${startedAt.replaceAll(':', '-')}`);
mkdirSync(directory, { recursive: true });
writeFileSync(
  join(directory, 'summary.json'),
  `${JSON.stringify({ environment, groups, warmUp, runs }, null, 2)}\n`,
);
const columns = [
  ...['runId', 'workers', 'repetition', 'state', 'excluded', 'confirmed', 'outcomes', 'attempts'],
  ...['duplicates', 'wallMs', 'firstConfirmToLastCommitMs', 'throughputPerSecond'],
  ...['latencyP50Ms', 'latencyP95Ms'],
] as (keyof BenchmarkRun)[];
writeFileSync(
  join(directory, 'runs.csv'),
  [columns.join(','), ...runs.map((run) => columns.map((c) => run[c] ?? '').join(','))].join(
    '\r\n',
  ) + '\r\n',
);
for (const run of runs) {
  const folder = join(ROOT, 'evidence', run.runId);
  mkdirSync(folder, { recursive: true });
  for (const [format, file] of [
    ['json', 'summary.json'],
    ['csv', 'events.csv'],
  ] as const) {
    const response = await fetch(`${API}/runs/${run.runId}/export?format=${format}`);
    writeFileSync(join(folder, file), await response.text());
  }
}

const table = [
  '| Workers | Runs used | Excluded | Wall s: median (min–max) | Outcomes/s: median (min–max) | Wall ratio to 1 worker |',
  '|---:|---:|---:|---:|---:|---:|',
  ...groups.map(
    ({ workers, included, excluded, wallMs, throughputPerSecond: t, wallRatioToOneWorker }) =>
      [
        '',
        workers,
        included,
        excluded,
        wallMs ? `${seconds(wallMs.median)} (${seconds(wallMs.min)}–${seconds(wallMs.max)})` : '-',
        t ? `${t.median.toFixed(2)} (${t.min.toFixed(2)}–${t.max.toFixed(2)})` : '-',
        wallRatioToOneWorker?.toFixed(2) ?? '-',
        '',
      ].join(' | '),
  ),
]
  .map((line) => line.trim())
  .join('\n');
const anomalies = runs.filter(
  (run) => run.excluded ?? (run.duplicates > 0 || run.attempts !== count),
);
writeFileSync(
  join(directory, 'notes.md'),
  `# T14 benchmark

\`\`\`json
${JSON.stringify(environment, null, 2)}
\`\`\`

${table}

Definitions: wall = accepted start to last unique commit; throughput = unique outcomes / wall;
ratio = observed median wall with 1 worker / median wall of this group; "-" without a valid
1-worker group.

Limits: each event carries ${delayMs} ms of simulated processing, which dominates the result. One
host, one broker, shared SQLite file. This is not a capacity figure and does not transfer to
other hardware. MQ and Pub/Sub are not compared: they produce different numbers of outcomes.

Anomalies: ${anomalies.length === 0 ? 'none.' : `\n${anomalies.map((run) => `- ${run.runId}: ${run.excluded ?? `attempts ${run.attempts}, duplicates ${run.duplicates}`}`).join('\n')}`}
`,
);
console.log(`\n${table}\n\n${directory}`);
if (runs.some((run) => run.excluded)) process.exitCode = 1;
