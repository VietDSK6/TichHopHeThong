/** Helpers for driving a lab through the public API and checking it from independent sources. */
import { compose, eventually, management, TEST_ENV } from './compose.ts';
import { cliToken } from './sso.ts';

const API = `http://127.0.0.1:${TEST_ENV.API_PORT}/api/v1`;

export interface Summary {
  runId: string;
  state: string;
  confirmedEvents: number;
  failedPublishes: number;
  unknownPublishes: number;
  expectedOutcomes: number;
  expectedDestinations: string[];
  successfulOutcomes: number;
  successfulByDestination: Record<string, number>;
  workerOutcomes: Record<string, number>;
  observedFromLogs: {
    deliveryAttempts: number;
    duplicatesSkipped: number;
    rejectedAttempts: number;
    processingFailures: number;
    acksSent: number;
  };
  telemetryIncomplete: boolean;
  timings: Record<string, number | string | null> | null;
  metricsStale: boolean;
  queueMetrics: { queue: string; ready: number | null; unacked: number | null }[];
}

export interface EventItem {
  eventId: string;
  publishState: string;
  publishAttempts: number;
  successfulOutcomes: number;
}

export async function api<T>(
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; body: T }> {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${await cliToken()}`,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, body: (await response.json()) as T };
}

export async function get<T>(path: string): Promise<T> {
  const { status, body } = await api<T>('GET', path);
  if (status !== 200) throw new Error(`GET ${path} -> ${status} ${JSON.stringify(body)}`);
  return body;
}

export const summary = (runId: string): Promise<Summary> => get<Summary>(`/runs/${runId}`);

export async function createRun(input: Record<string, unknown>): Promise<string> {
  const { status, body } = await api<{ runId: string }>('POST', '/runs', input);
  if (status !== 201) throw new Error(`create run -> ${status} ${JSON.stringify(body)}`);
  return body.runId;
}

export async function startRun(input: Record<string, unknown>): Promise<string> {
  const runId = await createRun(input);
  const { status, body } = await api('POST', `/runs/${runId}/start`);
  if (status !== 202) throw new Error(`start run -> ${status} ${JSON.stringify(body)}`);
  return runId;
}

export const untilRun = (
  runId: string,
  what: string,
  accept: (s: Summary) => boolean,
  timeoutMs = 60_000,
): Promise<Summary> => eventually(what, () => summary(runId), accept, timeoutMs);

export async function allEvents(runId: string): Promise<EventItem[]> {
  const items: EventItem[] = [];
  let cursor = 0;
  for (;;) {
    const page = await get<{ items: EventItem[]; next: number }>(
      `/runs/${runId}/events?cursor=${cursor}&limit=200`,
    );
    if (page.items.length === 0) return items;
    items.push(...page.items);
    cursor = page.next;
  }
}

export interface ServiceItem {
  id: string;
  reachable: boolean;
  status: { state: string; inFlight: number; workerId: string } | null;
}

export const services = async (lab: string): Promise<ServiceItem[]> =>
  (await get<{ items: ServiceItem[] }>(`/labs/${lab}/services`)).items;

export async function control(lab: string, id: string, action: 'pause' | 'resume') {
  const { status, body } = await api<{ state: string; inFlight: number }>(
    'POST',
    `/labs/${lab}/services/${id}/control`,
    { action },
  );
  if (status !== 200) throw new Error(`${action} ${id} -> ${status} ${JSON.stringify(body)}`);
  return body;
}

/** Independent source 1: live broker totals (the default stats view is ~5 s behind). */
export async function queueDepth(
  vhost: string,
  queue: string,
): Promise<{ ready: number; unacked: number; consumers: number }> {
  const name = encodeURIComponent(vhost);
  const [queues, consumers] = await Promise.all([
    management<{ name: string; messages_ready: number; messages_unacknowledged: number }[]>(
      `queues/${name}?disable_stats=true&enable_queue_totals=true`,
    ),
    management<{ queue: { name: string } }[]>(`consumers/${name}`),
  ]);
  const q = queues.find((item) => item.name === queue);
  if (!q) throw new Error(`queue ${queue} not found in ${vhost}`);
  return {
    ready: q.messages_ready,
    unacked: q.messages_unacknowledged,
    consumers: consumers.filter((c) => c.queue.name === queue).length,
  };
}

/** Independent source 2: read-only SQL executed inside the container that owns the database. */
export async function sql<T>(
  service: string,
  dbPath: string,
  query: string,
  ...params: string[]
): Promise<T[]> {
  const script = `
    const { DatabaseSync } = require('node:sqlite');
    const [path, query, ...params] = process.argv.slice(1);
    const db = new DatabaseSync(path, { readOnly: true, timeout: 2000 });
    console.log(JSON.stringify(db.prepare(query).all(...params)));`;
  const output = await compose(
    ...['exec', '-T', service, 'node', '-e', script, '--', dbPath, query, ...params],
  );
  return JSON.parse(output) as T[];
}
