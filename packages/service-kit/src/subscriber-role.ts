import { pubsubQueueFor } from '@campusflow/event-contracts';
import { assertSubscription, type Channel } from '@campusflow/rabbitmq-client';
import { z } from 'zod';
import { parseEnv } from './env.ts';

const modeEnv = z.object({ MODE: z.enum(['lab', 'campus']).default('lab') });

/**
 * Where a subscriber is deployed. Same code and same business rule; the Pub/Sub lab and the
 * portal have separate vhosts, queues, containers and databases.
 */
export function subscriberRole(destination: string) {
  const { MODE } = parseEnv(modeEnv, process.env);
  const lab = MODE === 'campus' ? ('campus' as const) : ('pubsub' as const);
  return {
    service: MODE === 'campus' ? `${destination}-campus` : destination,
    destination,
    lab,
    queue: pubsubQueueFor(destination),
    assertTopology: (channel: Channel) => assertSubscription(channel, lab, destination),
  };
}
