/**
 * Tokens for the integration tests, from the real Keycloak of the test project. Password grants
 * are switched on here, through the Admin API, and exist only in that project.
 */
import { TEST_ENV } from './compose.ts';

export const SSO = `http://127.0.0.1:${TEST_ENV.SSO_PORT}`;
export const REALM = `${SSO}/realms/campusflow`;
const ADMIN = `${SSO}/admin/realms/campusflow`;
export const PASSWORD = TEST_ENV.SSO_DEMO_PASSWORD;

export type Portal = 'lab' | 'student' | 'finance' | 'training';
export const CLIENT: Record<Portal, string> = {
  lab: 'lab-console',
  student: 'student-portal',
  finance: 'finance-portal',
  training: 'training-portal',
};
export const ORIGIN: Record<Portal, string> = {
  lab: `http://127.0.0.1:${TEST_ENV.API_PORT}`,
  student: `http://127.0.0.1:${TEST_ENV.STUDENT_PORTAL_PORT}`,
  finance: `http://127.0.0.1:${TEST_ENV.FINANCE_PORTAL_PORT}`,
  training: `http://127.0.0.1:${TEST_ENV.TRAINING_PORTAL_PORT}`,
};

export interface TokenSet {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
}

export async function tokenRequest(
  realm: string,
  form: Record<string, string>,
): Promise<{ status: number; body: TokenSet & { error?: string } }> {
  const response = await fetch(`${realm}/protocol/openid-connect/token`, {
    method: 'POST',
    body: new URLSearchParams(form),
  });
  return { status: response.status, body: (await response.json()) as TokenSet };
}

async function grant(realm: string, form: Record<string, string>): Promise<TokenSet> {
  const { status, body } = await tokenRequest(realm, form);
  if (status !== 200) throw new Error(`token -> ${status} ${JSON.stringify(body)}`);
  return body;
}

const cache = new Map<string, { token: string; until: number }>();
async function cached(key: string, load: () => Promise<TokenSet>): Promise<string> {
  const hit = cache.get(key);
  if (hit && hit.until > Date.now()) return hit.token;
  const { access_token: token, expires_in: seconds } = await load();
  cache.set(key, { token, until: Date.now() + (seconds - 20) * 1000 });
  return token;
}

const adminToken = () =>
  cached('admin', () =>
    grant(`${SSO}/realms/master`, {
      grant_type: 'password',
      client_id: 'admin-cli',
      username: 'admin',
      password: TEST_ENV.SSO_ADMIN_PASSWORD,
    }),
  );

export async function admin<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(ADMIN + path, {
    method,
    headers: {
      authorization: `Bearer ${await adminToken()}`,
      'content-type': 'application/json',
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok) throw new Error(`${method} ${path} -> ${response.status}`);
  const text = await response.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

/** Service account of the scripts: what the lab suites use. */
export const cliToken = () =>
  cached('cli', () =>
    grant(REALM, {
      grant_type: 'client_credentials',
      client_id: 'campusflow-cli',
      client_secret: TEST_ENV.SSO_CLI_SECRET,
    }),
  );

const enabled = new Set<string>();
export async function enableDirectGrant(clientId: string): Promise<void> {
  if (enabled.has(clientId)) return;
  const [client] = await admin<Record<string, unknown>[]>('GET', `/clients?clientId=${clientId}`);
  if (!client) throw new Error(`no client ${clientId}`);
  await admin('PUT', `/clients/${String(client['id'])}`, {
    ...client,
    directAccessGrantsEnabled: true,
  });
  enabled.add(clientId);
}

export async function login(clientId: string, username: string): Promise<TokenSet> {
  await enableDirectGrant(clientId);
  return grant(REALM, {
    grant_type: 'password',
    client_id: clientId,
    scope: 'openid',
    username,
    password: PASSWORD,
  });
}

export const userToken = (portal: Portal, username: string) =>
  cached(`${portal}/${username}`, () => login(CLIENT[portal], username));

const users = new Map<string, string>();
/** Account of any fixture student: sv0001 for DEMO-STU-0001, created when the realm lacks it. */
export async function studentAccount(studentId: string): Promise<string> {
  const known = users.get(studentId);
  if (known) return known;
  const username = `sv${studentId.slice(-4)}`;
  const found = await admin<unknown[]>('GET', `/users?username=${username}&exact=true`);
  if (found.length === 0) {
    await admin('POST', '/users', {
      username,
      enabled: true,
      email: `${username}@demo.invalid`,
      emailVerified: true,
      firstName: 'Sinh viên',
      lastName: username,
      attributes: { student_id: [studentId] },
      credentials: [{ type: 'password', value: PASSWORD, temporary: false }],
    });
    const [user] = await admin<{ id: string }[]>('GET', `/users?username=${username}&exact=true`);
    const role = await admin<unknown>('GET', '/roles/student');
    await admin('POST', `/users/${user?.id}/role-mappings/realm`, [role]);
  }
  users.set(studentId, username);
  return username;
}

export const studentToken = async (studentId: string): Promise<string> =>
  userToken('student', await studentAccount(studentId));
