import { z } from 'zod';
import { errorMessage } from '@campusflow/rabbitmq-client';
import {
  closeServer,
  createApp,
  EventLogger,
  listen,
  onShutdown,
  parseEnv,
} from '@campusflow/service-kit';
import { portalRoutes } from './routes.ts';
import { Sources } from './sources.ts';

async function main(): Promise<void> {
  const env = parseEnv(
    z.object({
      HTTP_PORT: z.coerce.number().int().positive().default(3100),
      ACADEMIC_URL: z.url(),
      /** Comma-separated: the workers share one database, any of them can answer. */
      FINANCE_URLS: z.string().transform((value) => z.array(z.url()).parse(value.split(','))),
      NOTIFICATION_URL: z.url(),
      ANALYTICS_URL: z.url(),
      LMS_URL: z.url(),
    }),
    process.env,
  );
  const log = new EventLogger({ service: 'portal-api', workerId: null });
  const sources = new Sources({
    academic: env.ACADEMIC_URL,
    finance: env.FINANCE_URLS,
    notification: env.NOTIFICATION_URL,
    analytics: env.ANALYTICS_URL,
    lms: env.LMS_URL,
  });
  const server = await listen(
    createApp((app) => portalRoutes(app, sources)),
    env.HTTP_PORT,
  );
  log.info('service started');
  onShutdown(log, () => closeServer(server));
}

main().catch((error: unknown) => {
  console.error(JSON.stringify({ service: 'portal-api', error: errorMessage(error) }));
  process.exit(1);
});
