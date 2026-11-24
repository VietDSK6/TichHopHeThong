import { errorMessage } from '@campusflow/rabbitmq-client';
import { runConsumerService, subscriberRole } from '@campusflow/service-kit';
import { ANALYTICS_MIGRATIONS, readFact, recordFact } from './domain.ts';
import { campusRoutes } from './queries.ts';

// Independent subscriber: its own queue, binding, database and ACK lifecycle.
const role = subscriberRole('analytics');

runConsumerService({
  ...role,
  ...(role.lab === 'campus' ? { routes: campusRoutes } : {}),
  migrations: ANALYTICS_MIGRATIONS,
  applyEffect: recordFact,
  readRecord: readFact,
}).catch((error: unknown) => {
  console.error(JSON.stringify({ service: role.service, error: errorMessage(error) }));
  process.exit(1);
});
