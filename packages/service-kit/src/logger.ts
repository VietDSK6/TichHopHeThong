import { randomUUID } from 'node:crypto';
import type { LogRecord, LogStage } from '@campusflow/event-contracts';
import { errorMessage, type DiagnosticLog, type StageFields } from '@campusflow/rabbitmq-client';

export interface LoggerOptions {
  service: string;
  workerId: string | null;
  /** Monitoring ingestion endpoint. Omit to log to stdout only. */
  shipUrl?: string | undefined;
  flushIntervalMs?: number;
  bufferLimit?: number;
  write?: (line: string) => void;
}

const BATCH_SIZE = 200;

/**
 * stdout JSON is the retained local log. Shipping to monitoring is best effort: the buffer
 * is bounded, drops are counted and reported, and nothing here can block or fail the
 * business transaction or the ACK.
 */
export class EventLogger implements DiagnosticLog {
  #options: LoggerOptions;
  #buffer: LogRecord[] = [];
  #dropped = 0;
  #flushing = false;
  #timer: NodeJS.Timeout | null = null;
  #write: (line: string) => void;

  constructor(options: LoggerOptions) {
    this.#options = options;
    this.#write = options.write ?? ((line) => process.stdout.write(`${line}\n`));
    if (options.shipUrl) {
      this.#timer = setInterval(() => void this.flush(), options.flushIntervalMs ?? 200);
      this.#timer.unref();
    }
  }

  get pending(): number {
    return this.#buffer.length;
  }

  get dropped(): number {
    return this.#dropped;
  }

  stage(stage: LogStage, fields: StageFields): void {
    const record: LogRecord = {
      logId: randomUUID(),
      runId: fields.runId ?? null,
      eventId: fields.eventId ?? null,
      service: this.#options.service,
      workerId: this.#options.workerId,
      attemptId: fields.attemptId ?? null,
      stage,
      at: new Date().toISOString(),
      details: fields.details ?? {},
    };
    this.#write(JSON.stringify(record));
    if (!this.#options.shipUrl) return;
    if (this.#buffer.length >= (this.#options.bufferLimit ?? 5_000)) {
      this.#buffer.shift();
      this.#dropped += 1;
    }
    this.#buffer.push(record);
  }

  info(message: string, fields: Record<string, unknown> = {}): void {
    this.#diagnostic('info', message, fields);
  }

  warn(message: string, fields: Record<string, unknown> = {}): void {
    this.#diagnostic('warn', message, fields);
  }

  error(message: string, fields: Record<string, unknown> = {}): void {
    this.#diagnostic('error', message, fields);
  }

  async flush(): Promise<void> {
    const { shipUrl } = this.#options;
    if (!shipUrl || this.#flushing || this.#buffer.length === 0) return;
    this.#flushing = true;
    const records = this.#buffer.slice(0, BATCH_SIZE);
    const dropped = this.#dropped;
    try {
      const response = await fetch(shipUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ records, dropped }),
        signal: AbortSignal.timeout(2_000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      // The receiver is idempotent by logId, so a lost response only causes a resend.
      const sent = new Set(records.map((record) => record.logId));
      this.#buffer = this.#buffer.filter((record) => !sent.has(record.logId));
      this.#dropped -= dropped;
    } catch {
      // Keep the batch; the next tick retries. Local stdout already has every record.
    } finally {
      this.#flushing = false;
    }
  }

  async close(): Promise<void> {
    if (this.#timer) clearInterval(this.#timer);
    for (let i = 0; i < 10 && this.#buffer.length > 0; i += 1) {
      const before = this.#buffer.length;
      await this.flush();
      if (this.#buffer.length === before) break;
    }
  }

  #diagnostic(level: string, message: string, fields: Record<string, unknown>): void {
    const { service, workerId } = this.#options;
    const at = new Date().toISOString();
    this.#write(JSON.stringify({ level, service, workerId, at, message, ...fields }));
  }
}

export { errorMessage };
