import { pubsubQueueFor } from '@campusflow/event-contracts';
import { assertPubsubSubscription, errorMessage } from '@campusflow/rabbitmq-client';
import { runConsumerService } from '@campusflow/service-kit';
import { createNotification, NOTIFICATION_MIGRATIONS, readNotification } from './domain.ts';

const DESTINATION = 'notification';

// Independent subscriber: its own queue, binding, database and ACK lifecycle.
runConsumerService({
  service: DESTINATION,
  destination: DESTINATION,
  lab: 'pubsub',
  queue: pubsubQueueFor(DESTINATION),
  assertTopology: (channel) => assertPubsubSubscription(channel, DESTINATION),
  migrations: NOTIFICATION_MIGRATIONS,
  applyEffect: createNotification,
  readRecord: readNotification,
}).catch((error: unknown) => {
  console.error(JSON.stringify({ service: DESTINATION, error: errorMessage(error) }));
  process.exit(1);
});
