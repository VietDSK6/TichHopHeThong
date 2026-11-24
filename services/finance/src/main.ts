import { z } from 'zod';
import { MQ_QUEUE } from '@campusflow/event-contracts';
import { assertMqTopology, errorMessage } from '@campusflow/rabbitmq-client';
import { parseEnv, runConsumerService } from '@campusflow/service-kit';
import { createFee, FINANCE_MIGRATIONS, readFee } from './domain.ts';

const env = parseEnv(
  z.object({
    MODE: z.literal('worker'),
    PRICE_PER_CREDIT_VND: z.coerce.number().int().positive(),
  }),
  process.env,
);
const pricePerCreditVnd = env.PRICE_PER_CREDIT_VND;

// Competing consumer: every worker reads the same queue and shares the Finance MQ database.
runConsumerService({
  service: 'finance-mq',
  destination: 'finance',
  lab: 'mq',
  queue: MQ_QUEUE,
  assertTopology: assertMqTopology,
  migrations: FINANCE_MIGRATIONS,
  applyEffect: (db, event) => createFee(db, event, pricePerCreditVnd),
  readRecord: readFee,
  config: { pricePerCreditVnd },
}).catch((error: unknown) => {
  console.error(JSON.stringify({ service: 'finance', error: errorMessage(error) }));
  process.exit(1);
});
