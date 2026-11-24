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
  portalInfos,
  portalUrls,
  TokenVerifier,
  webEnv,
} from '@campusflow/web';
import { portalApp, type PortalKind } from './portals.ts';
import { Sources } from './sources.ts';

/** Ports inside the container; Compose publishes them on 127.0.0.1 only. */
const PORTS: Record<PortalKind, number> = { student: 3101, finance: 3102, training: 3103 };

async function main(): Promise<void> {
  const env = parseEnv(
    webEnv.extend({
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
  const verifier = new TokenVerifier({
    issuer: authorityOf(env),
    jwksUrl: jwksUrlOf(env),
    audience: API_AUDIENCE,
  });
  const site = {
    authority: authorityOf(env),
    authMode: 'required' as const,
    portals: portalInfos(portalUrls(env)),
  };

  // Liveness for Compose; not published to the host.
  const servers = [
    await listen(
      createApp((app) => {
        app.get('/health', (_req, res) => {
          res.json({ status: 'ok' });
        });
      }),
      env.HTTP_PORT,
    ),
  ];
  for (const kind of Object.keys(PORTS) as PortalKind[]) {
    const app = portalApp(kind, sources, verifier, site, env.SSO_PUBLIC_URL, env.STATIC_DIR);
    servers.push(await listen(app, PORTS[kind]));
  }
  log.info('service started', { ports: PORTS });

  onShutdown(log, async () => {
    for (const server of servers) await closeServer(server);
  });
}

main().catch((error: unknown) => {
  console.error(JSON.stringify({ service: 'portal-api', error: errorMessage(error) }));
  process.exit(1);
});
