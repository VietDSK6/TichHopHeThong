import { z } from 'zod';
import {
  BASE_PUBSUB_DESTINATIONS,
  CAMPUS_DESTINATIONS,
  destinationFromPubsubQueue,
  LAB_EXCHANGES,
  MQ_QUEUE,
  pubsubQueueFor,
  type EventLab,
} from '@campusflow/event-contracts';

const bindingsSchema = z.array(
  z.object({ source: z.string(), destination: z.string(), destination_type: z.string() }),
);
// A queue that has not emitted totals yet has no counters: that is null, never 0.
const queueTotalsSchema = z.array(
  z.object({
    name: z.string(),
    messages_ready: z.number().optional(),
    messages_unacknowledged: z.number().optional(),
  }),
);
const consumersSchema = z.array(z.object({ queue: z.object({ name: z.string() }) }));

/**
 * The default queue view is sampled every ~5 s whatever collect_statistics_interval says
 * (measured, see ADR 0001). Totals mode reads the live counters and matched an AMQP passive
 * declare in every sample.
 */
const TOTALS = 'disable_stats=true&enable_queue_totals=true';

export interface QueueMetric {
  queue: string;
  ready: number | null;
  unacked: number | null;
  consumers: number | null;
}

export interface TopologySnapshot {
  lab: EventLab;
  vhost: string;
  exchange: string;
  exchangeType: string;
  /** Queues currently bound to the lab exchange, read from the broker. */
  boundQueues: string[];
  destinations: string[];
  missingQueues: string[];
  queueMetrics: QueueMetric[];
  observedAt: string | null;
  stale: boolean;
}

const requiredQueues: Record<EventLab, string[]> = {
  mq: [MQ_QUEUE],
  pubsub: BASE_PUBSUB_DESTINATIONS.map(pubsubQueueFor),
  campus: CAMPUS_DESTINATIONS.map(pubsubQueueFor),
};

const destinationOf = (lab: EventLab, queue: string): string | null => {
  if (lab !== 'mq') return destinationFromPubsubQueue(queue);
  return queue === MQ_QUEUE ? 'finance' : null;
};

/** Reads the RabbitMQ management API, with a short cache and an explicit stale marker. */
export class BrokerMonitor {
  readonly #baseUrl: string;
  readonly #authorization: string;
  readonly #cacheMs: number;
  #last = new Map<EventLab, { at: number; snapshot: TopologySnapshot }>();

  constructor(baseUrl: string, user: string, password: string, cacheMs = 1_000) {
    this.#baseUrl = baseUrl;
    this.#authorization = `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`;
    this.#cacheMs = cacheMs;
  }

  /** For decisions such as starting a run: reads the broker now, or throws. */
  async fresh(lab: EventLab): Promise<TopologySnapshot> {
    const { vhost, exchange, type } = LAB_EXCHANGES[lab];
    const name = encodeURIComponent(vhost);
    const [bindings, queues, consumers] = await Promise.all([
      this.#get(
        `exchanges/${name}/${encodeURIComponent(exchange)}/bindings/source`,
        bindingsSchema,
      ),
      this.#get(`queues/${name}?${TOTALS}`, queueTotalsSchema),
      this.#get(`consumers/${name}`, consumersSchema),
    ]);
    const boundQueues = bindings
      .filter((b) => b.destination_type === 'queue')
      .map((b) => b.destination)
      .sort();
    const snapshot: TopologySnapshot = {
      lab,
      vhost,
      exchange,
      exchangeType: type,
      boundQueues,
      destinations: boundQueues
        .map((queue) => destinationOf(lab, queue))
        .filter((destination) => destination !== null),
      missingQueues: requiredQueues[lab].filter((queue) => !boundQueues.includes(queue)),
      queueMetrics: queues.map((q) => ({
        queue: q.name,
        ready: q.messages_ready ?? null,
        unacked: q.messages_unacknowledged ?? null,
        consumers: consumers.filter((c) => c.queue.name === q.name).length,
      })),
      observedAt: new Date().toISOString(),
      stale: false,
    };
    this.#last.set(lab, { at: Date.now(), snapshot });
    return snapshot;
  }

  /** For display: never throws. Old counters are nulled rather than shown as current. */
  async observe(lab: EventLab): Promise<TopologySnapshot> {
    const last = this.#last.get(lab);
    if (last && Date.now() - last.at < this.#cacheMs) return last.snapshot;
    try {
      return await this.fresh(lab);
    } catch {
      const { vhost, exchange, type } = LAB_EXCHANGES[lab];
      const known = last?.snapshot;
      return {
        lab,
        vhost,
        exchange,
        exchangeType: type,
        boundQueues: known?.boundQueues ?? [],
        destinations: known?.destinations ?? [],
        missingQueues: [],
        queueMetrics: (known?.queueMetrics ?? []).map((q) => ({
          queue: q.queue,
          ready: null,
          unacked: null,
          consumers: null,
        })),
        observedAt: known?.observedAt ?? null,
        stale: true,
      };
    }
  }

  async #get<T extends z.ZodType>(path: string, schema: T): Promise<z.infer<T>> {
    const response = await fetch(`${this.#baseUrl}/api/${path}`, {
      headers: { authorization: this.#authorization },
      signal: AbortSignal.timeout(3_000),
    });
    if (!response.ok) throw new Error(`management API ${path} -> HTTP ${response.status}`);
    return schema.parse(await response.json());
  }
}
