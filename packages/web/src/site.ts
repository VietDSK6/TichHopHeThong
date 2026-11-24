import { serveStatic, type Express } from '@campusflow/service-kit';

export type PortalId = 'lab' | 'student' | 'finance' | 'training';

export interface PortalInfo {
  id: PortalId;
  clientId: string;
  role: string;
  url: string;
}

/** What the browser needs to know about the site it loaded. Public, no secrets. */
export interface SiteConfig {
  portal: PortalId;
  authority: string;
  authMode: 'required' | 'off';
  portals: PortalInfo[];
}

export const PORTAL_CLIENTS: Record<PortalId, { clientId: string; role: string }> = {
  lab: { clientId: 'lab-console', role: 'lab-admin' },
  student: { clientId: 'student-portal', role: 'student' },
  finance: { clientId: 'finance-portal', role: 'finance' },
  training: { clientId: 'training-portal', role: 'training' },
};

export const API_AUDIENCE = 'campusflow-api';

export const portalInfos = (urls: Record<PortalId, string>): PortalInfo[] =>
  (Object.keys(PORTAL_CLIENTS) as PortalId[]).map((id) => ({
    id,
    ...PORTAL_CLIENTS[id],
    url: urls[id],
  }));

/** The same built app on every origin; the configuration says which portal it is. */
export function serveSite(app: Express, config: SiteConfig, directory: string): void {
  app.get('/app-config.json', (_req, res) => {
    res.set('cache-control', 'no-store').json(config);
  });
  if (!directory) return;
  app.use(serveStatic(directory, { index: 'index.html' }));
  // Client-side routes: any other page URL gets the app, but an unknown API path stays a 404.
  app.get(/^\/(?!api\/).*/, (_req, res) => {
    res.sendFile('index.html', { root: directory });
  });
}
