import { pubsubQueueFor } from '@campusflow/event-contracts';
import { assertPubsubSubscription, errorMessage } from '@campusflow/rabbitmq-client';
import { runConsumerService } from '@campusflow/service-kit';
import { ANALYTICS_MIGRATIONS, readFact, recordFact } from './domain.ts';

const DESTINATION = 'analytics';

// Independent subscriber: its own queue, binding, database and ACK lifecycle.
runConsumerService({
  service: DESTINATION,
  destination: DESTINATION,
  lab: 'pubsub',
  queue: pubsubQueueFor(DESTINATION),
  assertTopology: (channel) => assertPubsubSubscription(channel, DESTINATION),
  migrations: ANALYTICS_MIGRATIONS,
  applyEffect: recordFact,
  readRecord: readFact,
}).catch((error: unknown) => {
  console.error(JSON.stringify({ service: DESTINATION, error: errorMessage(error) }));
  process.exit(1);
});
