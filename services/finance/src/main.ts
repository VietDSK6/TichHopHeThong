import { z } from 'zod';
import { MQ_QUEUE, pubsubQueueFor } from '@campusflow/event-contracts';
import {
  assertMqTopology,
  assertSubscription,
  errorMessage,
  type Channel,
} from '@campusflow/rabbitmq-client';
import { parseEnv, runConsumerService } from '@campusflow/service-kit';
import { createFee, FINANCE_MIGRATIONS, readFee } from './domain.ts';
import { campusRoutes } from './queries.ts';

const env = parseEnv(
  z.object({
    MODE: z.enum(['worker', 'subscriber', 'campus']),
    PRICE_PER_CREDIT_VND: z.coerce.number().int().positive(),
  }),
  process.env,
);
const pricePerCreditVnd = env.PRICE_PER_CREDIT_VND;
const DESTINATION = 'finance';

const subscription = (lab: 'pubsub' | 'campus') => ({
  lab,
  queue: pubsubQueueFor(DESTINATION),
  assertTopology: (channel: Channel) => assertSubscription(channel, lab, DESTINATION),
});

// Same business rule, three deployments with separate vhosts, queues and databases.
const roles = {
  // MQ lab: every worker competes on one queue and shares one database.
  worker: {
    service: 'finance-mq',
    lab: 'mq' as const,
    queue: MQ_QUEUE,
    assertTopology: assertMqTopology,
  },
  // Pub/Sub lab: one subscriber with a queue of its own.
  subscriber: { service: 'finance-pubsub', ...subscription('pubsub') },
  // Portal: a subscription like the others, but several workers compete on it.
  campus: { service: 'finance-campus', ...subscription('campus'), routes: campusRoutes },
};
const role = roles[env.MODE];

runConsumerService({
  ...role,
  destination: DESTINATION,
  migrations: FINANCE_MIGRATIONS,
  applyEffect: (db, event) => createFee(db, event, pricePerCreditVnd),
  readRecord: readFee,
  config: { pricePerCreditVnd },
}).catch((error: unknown) => {
  console.error(JSON.stringify({ service: role.service, error: errorMessage(error) }));
  process.exit(1);
});
