import { connect, type ChannelModel } from 'amqplib';

export interface BrokerConfig {
  hostname: string;
  port: number;
  username: string;
  password: string;
}

export interface DiagnosticLog {
  info(message: string, fields?: Record<string, unknown>): void;
  warn(message: string, fields?: Record<string, unknown>): void;
  error(message: string, fields?: Record<string, unknown>): void;
}

export const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export function openConnection(
  broker: BrokerConfig,
  vhost: string,
  name: string,
): Promise<ChannelModel> {
  return connect(
    { protocol: 'amqp', ...broker, vhost, heartbeat: 30 },
    { timeout: 5_000, clientProperties: { connection_name: name } },
  );
}

export interface SupervisorOptions {
  broker: BrokerConfig;
  vhost: string;
  name: string;
  log: DiagnosticLog;
  /** Build channels here. Throwing closes this connection and schedules a retry. */
  onConnected(connection: ChannelModel): Promise<void>;
  onDisconnected?(): void;
}

const BACKOFF_MS = [500, 1_000, 2_000, 5_000, 10_000];

/**
 * Keeps one connection alive with bounded backoff. Channels are rebuilt from scratch
 * on every connection, so nothing can acknowledge on a replacement channel by accident.
 */
export class ConnectionSupervisor {
  #options: SupervisorOptions;
  #connection: ChannelModel | null = null;
  #timer: NodeJS.Timeout | null = null;
  #failures = 0;
  #stopped = false;

  constructor(options: SupervisorOptions) {
    this.#options = options;
  }

  get connected(): boolean {
    return this.#connection !== null;
  }

  start(): void {
    void this.#connect();
  }

  /** Drop the current connection; the close handler schedules a reconnect. */
  async reset(): Promise<void> {
    await this.#connection?.close().catch(() => undefined);
  }

  async stop(): Promise<void> {
    this.#stopped = true;
    if (this.#timer) clearTimeout(this.#timer);
    await this.#connection?.close().catch(() => undefined);
    this.#connection = null;
  }

  async #connect(): Promise<void> {
    if (this.#stopped) return;
    const { broker, vhost, name, log, onConnected, onDisconnected } = this.#options;
    let connection: ChannelModel;
    try {
      connection = await openConnection(broker, vhost, name);
    } catch (error) {
      log.warn('broker connection failed', { vhost, error: errorMessage(error) });
      this.#scheduleReconnect();
      return;
    }

    // stop() may have run while the socket was opening.
    if (this.#stopped) {
      await connection.close().catch(() => undefined);
      return;
    }

    connection.on('error', (error) => {
      log.warn('broker connection error', { vhost, error: errorMessage(error) });
    });
    connection.on('close', () => {
      if (this.#connection === connection) this.#connection = null;
      onDisconnected?.();
      if (!this.#stopped) {
        log.warn('broker connection closed', { vhost });
        this.#scheduleReconnect();
      }
    });

    this.#connection = connection;
    try {
      await onConnected(connection);
      this.#failures = 0;
    } catch (error) {
      log.error('broker setup failed', { vhost, error: errorMessage(error) });
      await connection.close().catch(() => undefined);
    }
  }

  #scheduleReconnect(): void {
    if (this.#stopped || this.#timer) return;
    const delay = BACKOFF_MS[Math.min(this.#failures, BACKOFF_MS.length - 1)] ?? 10_000;
    this.#failures += 1;
    this.#timer = setTimeout(() => {
      this.#timer = null;
      void this.#connect();
    }, delay);
  }
}
