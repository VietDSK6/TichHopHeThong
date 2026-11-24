import { eventually } from './compose.ts';
import { queueDepth, services, sql } from './lab.ts';

/** Where each Pub/Sub destination keeps its own business rows. */
export const SUBSCRIBERS = {
  finance: { service: 'finance-pubsub', db: '/data/finance.db', table: 'tuition_fees' },
  notification: { service: 'notification', db: '/data/notification.db', table: 'notifications' },
  analytics: { service: 'analytics', db: '/data/analytics.db', table: 'enrollment_facts' },
} as const;
export type BaseDestination = keyof typeof SUBSCRIBERS;
export const BASE = Object.keys(SUBSCRIBERS) as BaseDestination[];

export async function eventIdsIn(
  target: { service: string; db: string; table: string },
  runId: string,
): Promise<string[]> {
  const rows = await sql<{ event_id: string }>(
    target.service,
    target.db,
    `SELECT event_id FROM ${target.table} WHERE run_id = ?`,
    runId,
  );
  return rows.map((row) => row.event_id);
}

export const pubsubDepth = (destination: string) =>
  queueDepth('/pubsub-lab', `${destination}.events`);

export const consuming = (ids: readonly string[]) =>
  eventually(
    `${ids.join(', ')} consuming`,
    () => services('pubsub'),
    (list) => ids.every((id) => list.find((s) => s.id === id)?.status?.state === 'consuming'),
    60_000,
  );

export const drained = (destinations: readonly string[]) =>
  eventually(
    'empty Pub/Sub queues',
    () => Promise.all(destinations.map(pubsubDepth)),
    (queues) => queues.every((q) => q.ready === 0 && q.unacked === 0),
  );
