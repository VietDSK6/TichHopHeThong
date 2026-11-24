import type { NextFunction, Request, Response } from '@campusflow/service-kit';
import { HttpError } from '@campusflow/service-kit';

const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);

const hostnameOf = (url: string): string | null => {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
};

/**
 * Everything answers this machine only. A foreign Origin is refused, and so is a foreign Host
 * (DNS rebinding). People who open `localhost` are sent to 127.0.0.1, because the SSO accepts
 * exactly one address per portal.
 */
export function localOnly(ssoOrigin: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const hostHeader = req.get('host') ?? '';
    const host = hostnameOf(`http://${hostHeader}`);
    const origin = req.get('origin');
    if (!host || !LOCAL.has(host)) {
      throw new HttpError(403, 'LOCAL_ONLY', 'This API only answers on localhost');
    }
    if (origin !== undefined && !LOCAL.has(hostnameOf(origin) ?? '')) {
      throw new HttpError(403, 'LOCAL_ONLY', 'Cross-site requests are not allowed');
    }
    if (host !== '127.0.0.1' && req.method === 'GET' && !req.path.startsWith('/api/')) {
      const port = hostHeader.replace(/^.*?(?::(\d+))?$/, '$1');
      res.redirect(302, `http://127.0.0.1${port ? `:${port}` : ''}${req.originalUrl}`);
      return;
    }
    res.set({
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      // Component styles are injected at runtime, hence inline styles; scripts stay external.
      'content-security-policy':
        "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; " +
        `font-src 'self' data:; connect-src 'self' ${ssoOrigin}; ` +
        "frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
    });
    next();
  };
}
