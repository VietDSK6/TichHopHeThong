import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Channel, ConsumeMessage } from 'amqplib';
import {
  clampDelay,
  DELAY_HEADER,
  parseStudentEnrolled,
  type EventLab,
  type LogStage,
  type StudentEnrolledEvent,
} from '@campusflow/event-contracts';
import {
  ConnectionSupervisor,
  errorMessage,
  type BrokerConfig,
  type DiagnosticLog,
} from './connection.ts';

export type ConsumerState =
  'starting' | 'consuming' | 'draining' | 'paused' | 'paused_error' | 'disconnected' | 'stopped';

export interface AttemptContext {
  attemptId: string;
  redelivered: boolean;
  headers: Record<string, unknown>;
}

export interface ProcessResult {
  duplicate: boolean;
  details: Record<string, unknown>;
}

export interface StageFields {
  runId?: string | null;
  eventId?: string | null;
  attemptId?: string | null;
  details?: Record<string, unknown>;
}

export interface ConsumerOptions {
  broker: BrokerConfig;
  vhost: string;
  name: string;
  lab: EventLab;
  queue: string;
  prefetch: number;
  log: DiagnosticLog;
  /** Structured event log. Best effort by contract: it must never throw. */
  stage(stage: LogStage, fields: StageFields): void;
  /** Assert this consumer's own exchange, queue and binding. */
  assertTopology(channel: Channel): Promise<void>;
  /** Synchronous, transactional business effect. Returning means it is committed. */
  process(event: StudentEnrolledEvent, attempt: AttemptContext): ProcessResult;
  /** Test-only hook between commit and ACK. */
  beforeAck?(event: StudentEnrolledEvent, attempt: AttemptContext): Promise<void>;
  retryDelaysMs?: number[];
}

const RAW_PREVIEW_BYTES = 512;

/**
 * Manual-ACK consumer for one queue.
 *
 * Order per delivery: RECEIVED -> validate -> delay -> commit -> ACK. The channel that
 * delivered a message is captured by the delivery closure, and is the only channel ever
 * used to settle it. If that channel is gone we do not ACK: the broker redelivers and the
 * idempotent `process` reports a duplicate.
 */
export class ConsumerRuntime {
  #options: ConsumerOptions;
  #supervisor: ConnectionSupervisor;
  #channel: Channel | null = null;
  #consumerTag: string | null = null;
  #wantRunning = true;
  #state: ConsumerState = 'starting';
  #lastError: string | null = null;
  #inFlight = new Set<Promise<void>>();
  #control: Promise<unknown> = Promise.resolve();

  constructor(options: ConsumerOptions) {
    this.#options = options;
    this.#supervisor = new ConnectionSupervisor({
      broker: options.broker,
      vhost: options.vhost,
      name: options.name,
      log: options.log,
      onConnected: async (connection) => {
        const channel = await connection.createChannel();
        channel.on('error', (error) => {
          this.#lastError = errorMessage(error);
          options.log.warn('consumer channel error', { error: errorMessage(error) });
        });
        channel.on('close', () => {
          if (this.#channel === channel) {
            this.#channel = null;
            this.#consumerTag = null;
            void this.#supervisor.reset();
          }
        });
        await options.assertTopology(channel);
        // Per-consumer prefetch; global QoS is a denied deprecated feature since 4.3.
        await channel.prefetch(options.prefetch, false);
        this.#channel = channel;
        await this.#exclusive(async () => {
          if (this.#wantRunning) await this.#startConsuming(channel);
          else if (this.#state === 'disconnected') this.#state = 'paused';
        });
      },
      onDisconnected: () => {
        this.#channel = null;
        this.#consumerTag = null;
        if (this.#state !== 'stopped' && this.#state !== 'paused_error') {
          this.#state = 'disconnected';
        }
      },
    });
  }

  get state(): ConsumerState {
    return this.#state;
  }

  get lastError(): string | null {
    return this.#lastError;
  }

  get inFlight(): number {
    return this.#inFlight.size;
  }

  start(): void {
    this.#supervisor.start();
  }

  /** basic.cancel, then let in-flight work finish. The queue and binding stay. */
  pause(drainTimeoutMs = 5_000): Promise<ConsumerState> {
    return this.#exclusive(async () => {
      this.#wantRunning = false;
      await this.#cancelConsumer();
      if (this.#state === 'paused_error' || this.#state === 'disconnected') return this.#state;
      this.#state = 'draining';
      const drained = await this.#drain(drainTimeoutMs);
      if (drained) this.#markPaused();
      else void this.#drain(null).then(() => this.#markPaused());
      return this.#state;
    });
  }

  resume(): Promise<ConsumerState> {
    return this.#exclusive(async () => {
      this.#wantRunning = true;
      this.#lastError = null;
      if (!this.#channel) {
        // Reconnect will start consuming because wantRunning is true.
        this.#state = 'disconnected';
      } else if (!this.#consumerTag) {
        await this.#startConsuming(this.#channel);
        this.#options.stage('CONSUMER_RESUMED', { details: { queue: this.#options.queue } });
      }
      return this.#state;
    });
  }

  /** Graceful shutdown. Work that outlives the timeout stays unacked and is redelivered. */
  async stop(drainTimeoutMs = 5_000): Promise<void> {
    this.#wantRunning = false;
    await this.#cancelConsumer();
    this.#state = 'stopped';
    await this.#drain(drainTimeoutMs);
    await this.#supervisor.stop();
  }

  /** Control operations and reconnects must not interleave. */
  #exclusive<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.#control.then(operation, operation);
    this.#control = next.catch(() => undefined);
    return next;
  }

  #markPaused(): void {
    if (this.#state !== 'draining') return;
    this.#state = 'paused';
    this.#options.stage('CONSUMER_PAUSED', { details: { queue: this.#options.queue } });
  }

  async #startConsuming(channel: Channel): Promise<void> {
    const { queue } = this.#options;
    const { consumerTag } = await channel.consume(
      queue,
      (message) => {
        if (message === null) {
          // Broker-side cancel, e.g. the queue was deleted. Rebuild from scratch.
          this.#options.log.warn('consumer cancelled by broker', { queue });
          void this.#supervisor.reset();
          return;
        }
        const work = this.#handle(channel, message).catch((error: unknown) => {
          this.#options.log.error('unexpected consumer error', { error: errorMessage(error) });
        });
        this.#inFlight.add(work);
        void work.finally(() => this.#inFlight.delete(work));
      },
      { noAck: false },
    );
    this.#consumerTag = consumerTag;
    this.#state = 'consuming';
    // Ready is only claimed after the broker accepted basic.consume.
    this.#options.stage('SERVICE_READY', {
      details: { queue, prefetch: this.#options.prefetch },
    });
  }

  async #cancelConsumer(): Promise<void> {
    const channel = this.#channel;
    const tag = this.#consumerTag;
    this.#consumerTag = null;
    if (channel && tag) {
      await channel.cancel(tag).catch((error: unknown) => {
        this.#options.log.warn('cancel failed', { error: errorMessage(error) });
      });
    }
  }

  async #drain(timeoutMs: number | null): Promise<boolean> {
    const done = Promise.allSettled([...this.#inFlight]).then(() => true);
    if (timeoutMs === null) return done;
    const abort = new AbortController();
    const timeout = sleep(timeoutMs, false, { signal: abort.signal }).catch(() => false);
    const drained = await Promise.race([done, timeout]);
    abort.abort();
    return drained;
  }

  async #handle(channel: Channel, message: ConsumeMessage): Promise<void> {
    const { stage, lab, queue, process, beforeAck } = this.#options;
    const attempt: AttemptContext = {
      attemptId: randomUUID(),
      redelivered: message.fields.redelivered,
      headers: { ...message.properties.headers },
    };
    const parsed = parseStudentEnrolled(message.content, lab);
    const ids = {
      runId: parsed.ok ? parsed.event.runId : parsed.runId,
      eventId: parsed.ok ? parsed.event.eventId : parsed.eventId,
      attemptId: attempt.attemptId,
    };
    stage('RECEIVED', { ...ids, details: { queue, redelivered: attempt.redelivered } });

    if (!parsed.ok) {
      const rawPreview = message.content.subarray(0, RAW_PREVIEW_BYTES).toString('utf8');
      stage('REJECTED', { ...ids, details: { reason: parsed.reason, rawPreview } });
      this.#settle(channel, 'reject', () => channel.nack(message, false, false));
      return;
    }

    const { event } = parsed;
    const delayMs = clampDelay(attempt.headers[DELAY_HEADER]);
    if (delayMs > 0) await sleep(delayMs);

    let result: ProcessResult;
    try {
      result = await this.#processWithRetry(() => process(event, attempt));
    } catch (error) {
      await this.#stopOnFailure(channel, message, ids, error);
      return;
    }

    stage(result.duplicate ? 'DUPLICATE_SKIPPED' : 'EFFECT_COMMITTED', {
      ...ids,
      details: { ...result.details, redelivered: attempt.redelivered },
    });
    await beforeAck?.(event, attempt);
    if (this.#settle(channel, 'ack', () => channel.ack(message))) {
      stage('ACK_SENT', { ...ids, details: {} });
    }
  }

  async #processWithRetry(process: () => ProcessResult): Promise<ProcessResult> {
    const delays = this.#options.retryDelaysMs ?? [200, 500, 1_000];
    for (let attempt = 0; ; attempt += 1) {
      try {
        return process();
      } catch (error) {
        const delay = delays[attempt];
        if (delay === undefined) throw error;
        this.#options.log.warn('processing failed, retrying while unacked', {
          attempt: attempt + 1,
          error: errorMessage(error),
        });
        await sleep(delay);
      }
    }
  }

  /**
   * Retries are exhausted. Stop consuming first, then requeue once: because this consumer
   * no longer consumes, the message cannot bounce back here in a hot loop.
   */
  async #stopOnFailure(
    channel: Channel,
    message: ConsumeMessage,
    ids: StageFields,
    error: unknown,
  ): Promise<void> {
    this.#wantRunning = false;
    this.#state = 'paused_error';
    this.#lastError = errorMessage(error);
    this.#options.stage('PROCESSING_FAILED', { ...ids, details: { error: this.#lastError } });
    await this.#cancelConsumer();
    if (this.#settle(channel, 'nack', () => channel.nack(message, false, true))) {
      this.#options.stage('NACK_SENT', { ...ids, details: { requeue: true } });
    }
  }

  #settle(channel: Channel, action: string, send: () => void): boolean {
    if (this.#channel !== channel) {
      this.#options.log.warn('delivery channel is gone, broker will redeliver', { action });
      return false;
    }
    try {
      send();
      return true;
    } catch (error) {
      this.#options.log.warn('could not settle delivery', { action, error: errorMessage(error) });
      return false;
    }
  }
}
