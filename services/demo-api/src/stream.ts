import { z } from 'zod';
import { HttpError, validate, type Request, type Response } from '@campusflow/service-kit';
import type { RunEngine } from './engine.ts';
import type { MonitoringStore } from './store.ts';

const LOG_INTERVAL_MS = 300;
const SNAPSHOT_INTERVAL_MS = 1_000;
const PING_INTERVAL_MS = 1_000;
const MAX_CLIENTS = 50;
const LOG_PAGE = 500;

const resumeSchema = z.coerce.number().int().min(0).default(0);
let clients = 0;

/**
 * Server-sent events for one run. Each connection reads the log table from its own cursor, so
 * a reconnect with Last-Event-ID replays exactly what was missed, with no gap between replay
 * and live. Snapshots carry no ID: they are current state, not a history to replay.
 */
export function streamRun(
  req: Request,
  res: Response,
  runId: string,
  engine: RunEngine,
  store: MonitoringStore,
  expiresAt: number | null,
): void {
  const { lab } = engine.require(runId);
  let cursor = validate(resumeSchema, req.get('last-event-id') ?? req.query['afterSeq']);
  if (clients >= MAX_CLIENTS) throw new HttpError(503, 'TOO_MANY_STREAMS', 'Too many streams');
  clients += 1;

  res.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
  });
  res.write('retry: 1000\n\n');

  let writable = true;
  let closed = false;
  let busy = false;
  const previous = new Map<string, string>();
  const send = (event: string, data: string, id?: number): void => {
    const idLine = id === undefined ? '' : `id: ${id}\n`;
    writable = res.write(`${idLine}event: ${event}\ndata: ${data}\n\n`);
  };
  res.on('drain', () => (writable = true));

  const sendLogs = (): void => {
    // A slow client keeps its cursor; nothing accumulates in memory for it.
    if (!writable) return;
    for (const record of store.logs(runId, cursor, LOG_PAGE)) {
      send('log', JSON.stringify(record), record.seq);
      cursor = record.seq;
    }
  };

  const sendSnapshot = (event: string, value: unknown): void => {
    const data = JSON.stringify(value);
    if (previous.get(event) === data) return;
    previous.set(event, data);
    send(event, data);
  };

  const sendSnapshots = async (): Promise<void> => {
    if (busy || !writable) return;
    busy = true;
    try {
      const [summary, metrics, services] = await Promise.all([
        engine.summary(runId),
        engine.metrics(lab),
        engine.serviceStatuses(lab),
      ]);
      if (closed) return;
      sendSnapshot('summary', summary);
      sendSnapshot('metrics', metrics);
      sendSnapshot('service_status', services);
    } catch {
      // The next snapshot retries; the client's stale indicator covers the silence.
    } finally {
      busy = false;
    }
  };

  const timers = [
    setInterval(sendLogs, LOG_INTERVAL_MS),
    setInterval(() => void sendSnapshots(), SNAPSHOT_INTERVAL_MS),
    // Snapshots are skipped when nothing changed; this tells the client the stream is alive.
    setInterval(() => {
      if (writable) send('ping', JSON.stringify({ at: Date.now() }));
    }, PING_INTERVAL_MS),
  ];
  const expiry =
    expiresAt === null ? null : setTimeout(() => res.end(), Math.max(0, expiresAt - Date.now()));
  res.on('close', () => {
    if (expiry) clearTimeout(expiry);
    closed = true;
    clients -= 1;
    timers.forEach(clearInterval);
  });
  sendLogs();
  void sendSnapshots();
}
