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
import {
  API_AUDIENCE,
  authorityOf,
  jwksUrlOf,
  localOnly,
  PORTAL_CLIENTS,
  portalInfos,
  portalUrls,
  requireAccess,
  serveSite,
  TokenVerifier,
  webEnv,
} from '@campusflow/web';
import { BrokerMonitor } from './broker-monitor.ts';
import { AcademicClient } from './clients.ts';
import { RunEngine } from './engine.ts';
import { internalRoutes, publicRoutes } from './routes.ts';
import { MonitoringStore } from './store.ts';

async function main(): Promise<void> {
  const env = parseEnv(
    webEnv.extend({
      DB_PATH: z.string().min(1),
      ACADEMIC_URL: z.url(),
      RABBITMQ_MANAGEMENT_URL: z.url(),
      RABBITMQ_USER: z.string().min(1),
      RABBITMQ_PASSWORD: z.string().min(1),
      API_PORT: z.coerce.number().int().positive().default(3000),
      COMMIT_SHA: z.string().default(''),
      /** off only in compose.no-sso.yaml, the emergency fallback for the lab. */
      AUTH_MODE: z.enum(['required', 'off']).default('required'),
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

  const verifier = new TokenVerifier({
    issuer: authorityOf(env),
    jwksUrl: jwksUrlOf(env),
    audience: API_AUDIENCE,
  });
  const { clientId, role } = PORTAL_CLIENTS.lab;
  const guard =
    env.AUTH_MODE === 'off'
      ? null
      : requireAccess(verifier, { clients: [clientId, 'campusflow-cli'], role });
  if (!guard) log.warn('SSO is switched off for the lab API');

  const publicServer = await listen(
    createApp((app) => {
      app.use(localOnly(env.SSO_PUBLIC_URL));
      publicRoutes(app, {
        store,
        engine,
        broker,
        academic,
        commitSha: env.COMMIT_SHA || null,
        guard,
      });
      serveSite(
        app,
        {
          portal: 'lab',
          authority: authorityOf(env),
          authMode: env.AUTH_MODE,
          portals: portalInfos(portalUrls(env)),
        },
        env.STATIC_DIR,
      );
    }),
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
