import { z } from 'zod';
import { MQ_QUEUE, pubsubQueueFor } from '@campusflow/event-contracts';
import {
  assertMqTopology,
  assertPubsubSubscription,
  errorMessage,
} from '@campusflow/rabbitmq-client';
import { parseEnv, runConsumerService } from '@campusflow/service-kit';
import { createFee, FINANCE_MIGRATIONS, readFee } from './domain.ts';

const env = parseEnv(
  z.object({
    MODE: z.enum(['worker', 'subscriber']),
    PRICE_PER_CREDIT_VND: z.coerce.number().int().positive(),
  }),
  process.env,
);
const pricePerCreditVnd = env.PRICE_PER_CREDIT_VND;
const DESTINATION = 'finance';

// Same business rule, two deployments with separate vhosts, queues and databases.
const role =
  env.MODE === 'worker'
    ? // Competing consumer: all workers share one queue and one database.
      {
        service: 'finance-mq',
        lab: 'mq' as const,
        queue: MQ_QUEUE,
        assertTopology: assertMqTopology,
      }
    : // Pub/Sub subscriber: one queue of its own.
      {
        service: 'finance-pubsub',
        lab: 'pubsub' as const,
        queue: pubsubQueueFor(DESTINATION),
        assertTopology: (channel: Parameters<typeof assertMqTopology>[0]) =>
          assertPubsubSubscription(channel, DESTINATION),
      };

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
