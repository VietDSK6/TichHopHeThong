import type { ConfirmChannel } from 'amqplib';
import {
  ConnectionSupervisor,
  errorMessage,
  type BrokerConfig,
  type DiagnosticLog,
} from './connection.ts';

/**
 * - confirmed: the broker took responsibility and routed the message to >= 1 queue.
 * - failed:    certain it was not accepted/routed (never sent, nacked, or returned).
 * - unknown:   it was sent, but the broker's answer never arrived. It may or may not
 *              be queued, so only an explicit retry with the same event ID is safe.
 */
export type PublishResult =
  | { state: 'confirmed' }
  | { state: 'failed'; reason: string }
  | { state: 'unknown'; reason: string };

export interface OutgoingMessage {
  exchange: string;
  routingKey: string;
  content: Buffer;
  messageId: string;
  type: string;
  headers?: Record<string, unknown>;
}

export interface PublisherOptions {
  broker: BrokerConfig;
  vhost: string;
  name: string;
  log: DiagnosticLog;
  confirmTimeoutMs?: number;
}

export class ConfirmPublisher {
  #supervisor: ConnectionSupervisor;
  #channel: ConfirmChannel | null = null;
  #confirmTimeoutMs: number;
  /** messageId -> reply text, filled by basic.return, which precedes the confirm. */
  #returned = new Map<string, string>();
  #inFlight = new Set<string>();

  constructor(options: PublisherOptions) {
    this.#confirmTimeoutMs = options.confirmTimeoutMs ?? 5_000;
    this.#supervisor = new ConnectionSupervisor({
      ...options,
      onConnected: async (connection) => {
        const channel = await connection.createConfirmChannel();
        channel.on('error', (error) => {
          options.log.warn('publisher channel error', { error: errorMessage(error) });
        });
        channel.on('close', () => {
          if (this.#channel === channel) {
            this.#channel = null;
            // E.g. 404 exchange missing: the connection survives but is useless to us.
            void this.#supervisor.reset();
          }
        });
        channel.on('return', (message) => {
          const id: unknown = message.properties.messageId;
          const replyText = 'replyText' in message.fields ? message.fields.replyText : undefined;
          if (typeof id === 'string') this.#returned.set(id, String(replyText ?? 'NO_ROUTE'));
        });
        this.#channel = channel;
      },
      onDisconnected: () => {
        this.#channel = null;
      },
    });
  }

  get ready(): boolean {
    return this.#channel !== null;
  }

  start(): void {
    this.#supervisor.start();
  }

  async stop(): Promise<void> {
    await this.#supervisor.stop();
  }

  /** Never rejects: every ending is one of the three explicit states. */
  publish(message: OutgoingMessage): Promise<PublishResult> {
    const channel = this.#channel;
    const { messageId } = message;
    if (!channel) {
      return Promise.resolve({ state: 'failed', reason: 'BROKER_UNAVAILABLE' });
    }
    if (this.#inFlight.has(messageId)) {
      return Promise.resolve({ state: 'failed', reason: 'ALREADY_IN_FLIGHT' });
    }
    this.#inFlight.add(messageId);
    this.#returned.delete(messageId);

    return new Promise((resolve) => {
      let settled = false;
      const settle = (result: PublishResult): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.#inFlight.delete(messageId);
        this.#returned.delete(messageId);
        resolve(result);
      };
      const timer = setTimeout(
        () => settle({ state: 'unknown', reason: 'CONFIRM_TIMEOUT' }),
        this.#confirmTimeoutMs,
      );

      try {
        channel.publish(
          message.exchange,
          message.routingKey,
          message.content,
          {
            persistent: true,
            mandatory: true,
            messageId,
            type: message.type,
            contentType: 'application/json',
            contentEncoding: 'utf-8',
            timestamp: Math.floor(Date.now() / 1000),
            headers: message.headers ?? {},
          },
          (error: unknown) => {
            if (!error) {
              const replyText = this.#returned.get(messageId);
              settle(
                replyText === undefined
                  ? { state: 'confirmed' }
                  : { state: 'failed', reason: `UNROUTABLE ${replyText}` },
              );
            } else if (errorMessage(error) === 'message nacked') {
              settle({ state: 'failed', reason: 'BROKER_NACK' });
            } else {
              settle({ state: 'unknown', reason: `CONFIRM_LOST ${errorMessage(error)}` });
            }
          },
        );
      } catch (error) {
        // amqplib throws synchronously when the channel is already closed: not sent.
        settle({ state: 'failed', reason: `NOT_SENT ${errorMessage(error)}` });
      }
    });
  }
}
