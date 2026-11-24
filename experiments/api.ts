/** Lab API client of the scripts: signs in as the campusflow-cli service account. */

const env = (name: string, fallback: string): string => process.env[name] ?? fallback;

const API = `http://127.0.0.1:${env('API_PORT', '3000')}/api/v1`;
const TOKEN_URL = `http://127.0.0.1:${env('SSO_PORT', '8088')}/realms/campusflow/protocol/openid-connect/token`;

let cached: { token: string; expiresAt: number } | null = null;

async function token(): Promise<string | null> {
  if (cached && cached.expiresAt > Date.now() + 15_000) return cached.token;
  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: 'campusflow-cli',
      client_secret: env('SSO_CLI_SECRET', ''),
    }),
    // Without the SSO, try without a token: the API says clearly whether it needs one.
  }).catch(() => null);
  if (!response) return null;
  if (!response.ok) throw new Error(`SSO refused campusflow-cli: HTTP ${response.status}`);
  const body = (await response.json()) as { access_token: string; expires_in: number };
  cached = { token: body.access_token, expiresAt: Date.now() + body.expires_in * 1000 };
  return cached.token;
}

export async function request(method: string, path: string, body?: unknown): Promise<Response> {
  const bearer = await token();
  const response = await fetch(`${API}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok)
    throw new Error(`${method} ${path} -> ${response.status} ${await response.text()}`);
  return response;
}

export async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  return (await (await request(method, path, body)).json()) as T;
}
