import { z } from 'zod';
import type { PortalId } from './site.ts';

/** Settings shared by every web-facing service. */
export const webEnv = z.object({
  /** Where browsers reach Keycloak; also the first part of the token issuer. */
  SSO_PUBLIC_URL: z.url(),
  /** Where services reach it inside the private network. */
  SSO_INTERNAL_URL: z.url(),
  STATIC_DIR: z.string().default(''),
  LAB_URL: z.url(),
  STUDENT_PORTAL_URL: z.url(),
  FINANCE_PORTAL_URL: z.url(),
  TRAINING_PORTAL_URL: z.url(),
});
type WebEnv = z.infer<typeof webEnv>;

const REALM = '/realms/campusflow';

export const authorityOf = (env: WebEnv): string => env.SSO_PUBLIC_URL + REALM;
export const jwksUrlOf = (env: WebEnv): string =>
  `${env.SSO_INTERNAL_URL}${REALM}/protocol/openid-connect/certs`;

export const portalUrls = (env: WebEnv): Record<PortalId, string> => ({
  lab: env.LAB_URL,
  student: env.STUDENT_PORTAL_URL,
  finance: env.FINANCE_PORTAL_URL,
  training: env.TRAINING_PORTAL_URL,
});
