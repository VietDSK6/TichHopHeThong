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
 * The API has no login, so it must only answer this machine's own pages. Binding to 127.0.0.1
 * is not enough: any website open in the same browser can send requests there. A foreign
 * Origin is refused (CSRF), and so is a foreign Host (DNS rebinding).
 */
export function localOnly(req: Request, res: Response, next: NextFunction): void {
  const host = hostnameOf(`http://${req.get('host') ?? ''}`);
  const origin = req.get('origin');
  if (!host || !LOCAL.has(host)) {
    throw new HttpError(403, 'LOCAL_ONLY', 'This API only answers on localhost');
  }
  if (origin !== undefined && !LOCAL.has(hostnameOf(origin) ?? '')) {
    throw new HttpError(403, 'LOCAL_ONLY', 'Cross-site requests are not allowed');
  }
  res.set({
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    // Component styles are injected at runtime, hence inline styles; scripts stay external.
    'content-security-policy':
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; " +
      "font-src 'self' data:; frame-ancestors 'none'; base-uri 'self'",
  });
  next();
}
