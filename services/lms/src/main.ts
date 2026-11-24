import { pubsubQueueFor } from '@campusflow/event-contracts';
import { assertPubsubSubscription, errorMessage } from '@campusflow/rabbitmq-client';
import { runConsumerService } from '@campusflow/service-kit';
import { addCourseMember, LMS_MIGRATIONS, readCourseMember } from './domain.ts';

const DESTINATION = 'lms';

// Plug-in subscriber (PS-04). topology-init does not know it: the queue and its binding are
// created here, so only events published after this point reach LMS.
runConsumerService({
  service: DESTINATION,
  destination: DESTINATION,
  lab: 'pubsub',
  queue: pubsubQueueFor(DESTINATION),
  assertTopology: (channel) => assertPubsubSubscription(channel, DESTINATION),
  migrations: LMS_MIGRATIONS,
  applyEffect: addCourseMember,
  readRecord: readCourseMember,
}).catch((error: unknown) => {
  console.error(JSON.stringify({ service: DESTINATION, error: errorMessage(error) }));
  process.exit(1);
});
