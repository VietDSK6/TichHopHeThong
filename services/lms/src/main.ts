import { errorMessage } from '@campusflow/rabbitmq-client';
import { runConsumerService, subscriberRole } from '@campusflow/service-kit';
import { addCourseMember, LMS_MIGRATIONS, readCourseMember } from './domain.ts';
import { campusRoutes } from './queries.ts';

// Plug-in subscriber of the Pub/Sub lab (PS-04): topology-init does not know that queue, so it is
// created here and only events published after this point reach it. MODE=campus runs the same
// code for the portal.
const role = subscriberRole('lms');

runConsumerService({
  ...role,
  ...(role.lab === 'campus' ? { routes: campusRoutes } : {}),
  migrations: LMS_MIGRATIONS,
  applyEffect: addCourseMember,
  readRecord: readCourseMember,
}).catch((error: unknown) => {
  console.error(JSON.stringify({ service: role.service, error: errorMessage(error) }));
  process.exit(1);
});
