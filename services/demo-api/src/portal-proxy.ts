import { errorMessage } from '@campusflow/rabbitmq-client';
import { HttpError, type Express } from '@campusflow/service-kit';

/**
 * Passes `/api/portal/` on to portal-api, so the browser needs one origin only. The target is
 * fixed by configuration; nothing in a request can choose another host. It is mounted after
 * the local-only guard, which therefore protects the portal as well.
 */
export function portalProxy(app: Express, portalUrl: string): void {
  app.all(/^\/api\/portal\/.*/, async (req, res) => {
    if (req.method !== 'GET' && req.method !== 'POST') {
      throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Only GET and POST are supported');
    }
    // originalUrl starts with the fixed /api/portal/ prefix, so it stays a path on that host.
    const target = new URL(req.originalUrl, portalUrl);
    if (target.origin !== new URL(portalUrl).origin) {
      throw new HttpError(400, 'INVALID_INPUT', 'Invalid path');
    }
    let response: Response;
    try {
      response = await fetch(target, {
        method: req.method,
        headers: { 'content-type': 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
        ...(req.method === 'POST' ? { body: JSON.stringify(req.body ?? {}) } : {}),
      });
    } catch (error) {
      throw new HttpError(503, 'PORTAL_UNAVAILABLE', errorMessage(error));
    }
    res
      .status(response.status)
      .type('application/json')
      .send(await response.text());
  });
}
