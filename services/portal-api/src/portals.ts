import type { Express } from '@campusflow/service-kit';
import { createApp, HttpError } from '@campusflow/service-kit';
import {
  localOnly,
  PORTAL_CLIENTS,
  requireAccess,
  serveSite,
  type SiteConfig,
  type TokenVerifier,
} from '@campusflow/web';
import { base, commonRoutes, financeRoutes, studentRoutes, trainingRoutes } from './routes.ts';
import type { Sources } from './sources.ts';

const ROUTES = { student: studentRoutes, finance: financeRoutes, training: trainingRoutes };
export type PortalKind = keyof typeof ROUTES;

/**
 * One portal: its own origin, its own OIDC client and only its own API. The other portals'
 * endpoints do not exist here, and a token of another portal is refused as well.
 */
export function portalApp(
  kind: PortalKind,
  sources: Sources,
  verifier: TokenVerifier,
  site: Omit<SiteConfig, 'portal'>,
  ssoOrigin: string,
  staticDir: string,
): Express {
  const { clientId, role } = PORTAL_CLIENTS[kind];
  return createApp((app) => {
    app.use(localOnly(ssoOrigin));
    app.use(base, requireAccess(verifier, { clients: [clientId], role }));
    commonRoutes(app, sources);
    ROUTES[kind](app, sources);
    app.use('/api', () => {
      throw new HttpError(404, 'NOT_FOUND', 'No such endpoint in this portal');
    });
    serveSite(app, { ...site, portal: kind }, staticDir);
  });
}
