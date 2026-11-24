import type { EventLab } from './event.ts';

export interface LabExchange {
  readonly vhost: string;
  readonly exchange: string;
  readonly type: 'direct' | 'fanout';
  readonly routingKey: string;
}

/** Everything the publisher knows: no queue and no subscriber appears here. */
export const LAB_EXCHANGES: Record<EventLab, LabExchange> = {
  mq: {
    vhost: '/mq-lab',
    exchange: 'finance.direct',
    type: 'direct',
    routingKey: 'student.enrolled',
  },
  // A fanout exchange ignores the routing key; it is kept for readable traces.
  pubsub: {
    vhost: '/pubsub-lab',
    exchange: 'academic.events',
    type: 'fanout',
    routingKey: 'student.enrolled',
  },
  // The portal combines both patterns: fanout to every application, and several Finance
  // workers competing on Finance's own queue.
  campus: {
    vhost: '/campus',
    exchange: 'campus.events',
    type: 'fanout',
    routingKey: 'student.enrolled',
  },
};

/** One entry per lab, shared by topology-init and the consumers so declarations agree. */
export const MQ_QUEUE = 'finance.tasks';

/** Pub/Sub queues follow `<destination>.events`, so destinations can be read from bindings. */
export const pubsubQueueFor = (destination: string): string => `${destination}.events`;

export function destinationFromPubsubQueue(queue: string): string | null {
  const match = /^([a-z][a-z0-9-]*)\.events$/.exec(queue);
  return match?.[1] ?? null;
}

/** Pre-declared Pub/Sub destinations. Later subscribers declare their own queue. */
export const BASE_PUBSUB_DESTINATIONS = ['finance', 'notification', 'analytics'] as const;

/** All four applications are part of the portal from the start. */
export const CAMPUS_DESTINATIONS = ['finance', 'notification', 'analytics', 'lms'] as const;

/** Lab-control header: artificial processing time. Not part of the business payload. */
export const DELAY_HEADER = 'x-demo-delay-ms';
export const MAX_DELAY_MS = 1000;

/** Never trust the header: anything that is not a sane number means no delay. */
export function clampDelay(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.min(MAX_DELAY_MS, Math.max(0, Math.trunc(value)));
}
