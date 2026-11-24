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
import { BrokerMonitor } from './broker-monitor.ts';
import { AcademicClient } from './clients.ts';
import { RunEngine } from './engine.ts';
import { internalRoutes, publicRoutes } from './routes.ts';
import { MonitoringStore } from './store.ts';

async function main(): Promise<void> {
  const env = parseEnv(
    z.object({
      DB_PATH: z.string().min(1),
      ACADEMIC_URL: z.url(),
      RABBITMQ_MANAGEMENT_URL: z.url(),
      RABBITMQ_USER: z.string().min(1),
      RABBITMQ_PASSWORD: z.string().min(1),
      API_PORT: z.coerce.number().int().positive().default(3000),
      COMMIT_SHA: z.string().default(''),
      INTERNAL_PORT: z.coerce.number().int().positive().default(3001),
    }),
    process.env,
  );
  const log = new EventLogger({ service: 'demo-api', workerId: null });
  const store = new MonitoringStore(env.DB_PATH);
  const broker = new BrokerMonitor(
    env.RABBITMQ_MANAGEMENT_URL,
    env.RABBITMQ_USER,
    env.RABBITMQ_PASSWORD,
  );
  const academic = new AcademicClient(env.ACADEMIC_URL);
  const engine = new RunEngine(store, academic, broker, log);

  const publicServer = await listen(
    createApp((app) =>
      publicRoutes(app, { store, engine, broker, academic, commitSha: env.COMMIT_SHA || null }),
    ),
    env.API_PORT,
  );
  const internalServer = await listen(
    createApp((app) => internalRoutes(app, store), '2mb'),
    env.INTERNAL_PORT,
  );
  // Active runs survive a restart: the tick resumes reconciling them from their owners.
  engine.start();
  log.info('service started');

  onShutdown(log, async () => {
    engine.stop();
    await closeServer(publicServer);
    await closeServer(internalServer);
    store.close();
  });
}

main().catch((error: unknown) => {
  console.error(JSON.stringify({ service: 'demo-api', error: errorMessage(error) }));
  process.exit(1);
});
