import { errorMessage } from '@campusflow/rabbitmq-client';
import { runConsumerService, subscriberRole } from '@campusflow/service-kit';
import { createNotification, NOTIFICATION_MIGRATIONS, readNotification } from './domain.ts';
import { campusRoutes } from './queries.ts';

// Independent subscriber: its own queue, binding, database and ACK lifecycle.
const role = subscriberRole('notification');

runConsumerService({
  ...role,
  ...(role.lab === 'campus' ? { routes: campusRoutes } : {}),
  migrations: NOTIFICATION_MIGRATIONS,
  applyEffect: createNotification,
  readRecord: readNotification,
}).catch((error: unknown) => {
  console.error(JSON.stringify({ service: role.service, error: errorMessage(error) }));
  process.exit(1);
});
