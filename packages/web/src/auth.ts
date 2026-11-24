import {
  createRemoteJWKSet,
  errors,
  jwtVerify,
  type FlattenedJWSInput,
  type JWSHeaderParameters,
} from 'jose';
import { z } from 'zod';
import { HttpError, type NextFunction, type Request, type Response } from '@campusflow/service-kit';

export interface AuthConfig {
  /** As the browser sees it: the `iss` of every token. */
  issuer: string;
  /** Inside the private network. */
  jwksUrl: string;
  audience: string;
}

export interface Claims {
  subject: string;
  username: string | null;
  /** The client the token was issued to: which portal the person is using. */
  client: string;
  roles: string[];
  studentId: string | null;
  expiresAt: number;
}

const claimsSchema = z.object({
  sub: z.string().min(1),
  azp: z.string().min(1),
  exp: z.number(),
  roles: z.array(z.string()).default([]),
  student_id: z.string().optional(),
  preferred_username: z.string().optional(),
});

/** The keys could not be fetched. That must never be confused with a good or a bad token. */
class KeysUnavailable extends Error {}

/**
 * Verifies access tokens by themselves: signature, issuer, audience, expiry. Keys are cached, so
 * a short SSO outage does not stop people who are already signed in; without any key the answer
 * is 503, never "let through".
 */
export class TokenVerifier {
  readonly #config: AuthConfig;
  readonly #keys: ReturnType<typeof createRemoteJWKSet>;

  constructor(config: AuthConfig) {
    this.#config = config;
    this.#keys = createRemoteJWKSet(new URL(config.jwksUrl), {
      cacheMaxAge: 24 * 60 * 60 * 1000,
      cooldownDuration: 10_000,
      timeoutDuration: 2_000,
    });
  }

  async verify(authorization: string | undefined): Promise<Claims> {
    const token = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*)$/.exec(
      authorization ?? '',
    )?.[1];
    if (!token) throw new HttpError(401, 'UNAUTHENTICATED', 'Sign in first');

    const key = async (header: JWSHeaderParameters, input: FlattenedJWSInput) => {
      try {
        return await this.#keys(header, input);
      } catch (error) {
        if (error instanceof errors.JWKSNoMatchingKey || error instanceof errors.JOSENotSupported) {
          throw error;
        }
        throw new KeysUnavailable();
      }
    };
    try {
      const { payload } = await jwtVerify(token, key, {
        issuer: this.#config.issuer,
        audience: this.#config.audience,
        algorithms: ['RS256'],
        clockTolerance: 5,
      });
      const claims = claimsSchema.parse(payload);
      return {
        subject: claims.sub,
        username: claims.preferred_username ?? null,
        client: claims.azp,
        roles: claims.roles,
        studentId: claims.student_id ?? null,
        expiresAt: claims.exp * 1000,
      };
    } catch (error) {
      if (error instanceof KeysUnavailable) {
        throw new HttpError(503, 'SSO_UNAVAILABLE', 'Tokens cannot be verified right now');
      }
      if (error instanceof errors.JWTExpired) {
        throw new HttpError(401, 'TOKEN_EXPIRED', 'The session token has expired');
      }
      throw new HttpError(401, 'UNAUTHENTICATED', 'The session token is not valid');
    }
  }
}

export interface AccessRule {
  /** Both must hold: anyone can obtain a token for any portal, but only with their own roles. */
  clients: readonly string[];
  role: string;
}

/** Throws unless these claims satisfy the rule. */
export function checkAccess(claims: Claims, rule: AccessRule): void {
  if (!rule.clients.includes(claims.client)) {
    throw new HttpError(403, 'WRONG_PORTAL', 'This token belongs to another portal');
  }
  if (!claims.roles.includes(rule.role)) {
    throw new HttpError(403, 'MISSING_ROLE', 'Your account has no access to this portal');
  }
}

const CLAIMS = 'claims';

/** Only after `requireAccess`. */
export const claimsOf = (res: Response): Claims => {
  const claims: unknown = res.locals[CLAIMS];
  if (!claims) throw new HttpError(401, 'UNAUTHENTICATED', 'Sign in first');
  return claims as Claims;
};

export function requireAccess(verifier: TokenVerifier, rule: AccessRule) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const claims = await verifier.verify(req.get('authorization'));
      checkAccess(claims, rule);
      res.locals[CLAIMS] = claims;
    } catch (error) {
      if (error instanceof HttpError && error.status === 401) {
        res.set('www-authenticate', 'Bearer');
      }
      throw error;
    }
    next();
  };
}

/** A student may only touch the student their own token names. */
export function requireOwnStudent(req: Request, res: Response, next: NextFunction): void {
  const { studentId } = claimsOf(res);
  if (studentId === null || studentId !== req.params['studentId']) {
    throw new HttpError(403, 'NOT_YOUR_DATA', 'You can only use your own student data');
  }
  next();
}
