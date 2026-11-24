import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { compose, eventually, ROOT } from '../support/compose.ts';
import { services, startRun, untilRun } from '../support/lab.ts';
import {
  admin,
  CLIENT,
  cliToken,
  login,
  ORIGIN,
  PASSWORD,
  REALM,
  SSO,
  studentAccount,
  studentToken,
  tokenRequest,
  userToken,
  type Portal,
} from '../support/sso.ts';

const PORTALS = ['student', 'finance', 'training'] as const;
const CONSUMERS = [
  ...['finance-campus-1', 'finance-campus-2', 'finance-campus-3'],
  ...['notification-campus', 'analytics-campus', 'lms-campus'],
];
const base = (portal: Portal) => ORIGIN[portal] + (portal === 'lab' ? '/api/v1' : '/api/portal/v1');

const send = async (
  portal: Portal,
  method: string,
  path: string,
  token?: string,
  body?: unknown,
) => {
  const response = await fetch(base(portal) + path, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  const json = (text.startsWith('{') ? JSON.parse(text) : {}) as { error?: { code: string } };
  return { status: response.status, code: json.error?.code ?? null, headers: response.headers };
};

const STUDENT = 'DEMO-STU-0001';
const OTHER = 'DEMO-STU-0002';
const OWN = `/students/${STUDENT}/overview`;
const claimsOf = (token: string) =>
  JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString()) as Record<
    string,
    unknown
  >;

/** Endpoints read from the source, so that a new one cannot be forgotten here. */
function endpoints(file: string): { method: string; path: string }[] {
  const source = readFileSync(join(ROOT, file), 'utf8');
  return [...source.matchAll(/app\.(get|post)\(\s*`\$\{base\}([^`]+)`/g)].map((match) => ({
    method: (match[1] ?? '').toUpperCase(),
    path: (match[2] ?? '').replace(/:lab/, 'mq').replace(/:\w+/g, randomUUID()),
  }));
}

describe('single sign-on with the real Keycloak', () => {
  beforeAll(async () => {
    const names = ['keycloak', 'demo-api', 'academic', 'portal-api', 'finance-worker-1'];
    await compose('up', '-d', '--build', '--wait', ...names, ...CONSUMERS);
  });
  afterAll(async () => {
    await compose('up', '-d', '--wait', 'keycloak', 'demo-api', 'portal-api');
  });

  it('S01 every endpoint refuses a request without a token', async () => {
    const lab = endpoints('services/demo-api/src/routes.ts').filter((e) => e.path !== '/health');
    const portal = endpoints('services/portal-api/src/routes.ts');
    expect(lab.length).toBeGreaterThanOrEqual(15);
    expect(portal.length).toBeGreaterThanOrEqual(8);
    for (const { method, path } of lab) {
      expect([path, (await send('lab', method, path)).status]).toEqual([path, 401]);
    }
    for (const kind of PORTALS) {
      for (const { method, path } of portal) {
        const { status, headers } = await send(kind, method, path);
        expect([kind, path, status]).toEqual([kind, path, 401]);
        expect(headers.get('www-authenticate')).toBe('Bearer');
      }
    }
    expect((await send('lab', 'GET', '/health')).status).toBe(200);
    for (const portalId of ['lab', ...PORTALS] as const) {
      const config = await fetch(`${ORIGIN[portalId]}/app-config.json`);
      expect(await config.json()).toMatchObject({ portal: portalId, authMode: 'required' });
      expect((await fetch(ORIGIN[portalId])).status).toBe(200);
    }
  });

  it('S02 a token works only in its own portal and only with the role', async () => {
    const student = await studentToken(STUDENT);
    const finance = await userToken('finance', 'taichinh');
    expect((await send('student', 'GET', OWN, student)).status).toBe(200);
    expect((await send('finance', 'GET', '/finance/fees', finance)).status).toBe(200);

    // The right person in the wrong portal.
    for (const [portal, path, token] of [
      ['finance', '/finance/fees', student],
      ['training', '/training/stats', student],
      ['lab', '/runs', student],
      ['training', '/training/stats', finance],
      ['student', OWN, finance],
      ['student', OWN, await cliToken()],
    ] as const) {
      expect(await send(portal, 'GET', path, token)).toMatchObject({
        status: 403,
        code: 'WRONG_PORTAL',
      });
    }

    // Anyone can obtain a token for any portal; without the role it opens nothing.
    for (const [portal, path] of [
      ['finance', '/finance/fees'],
      ['training', '/training/stats'],
      ['lab', '/runs'],
    ] as const) {
      const token = await userToken(portal, 'sv0001');
      expect(claimsOf(token)['azp']).toBe(CLIENT[portal]);
      expect(await send(portal, 'GET', path, token)).toMatchObject({
        status: 403,
        code: 'MISSING_ROLE',
      });
    }

    // One account with two roles gets into both portals, each with that portal's role only.
    const both = await userToken('finance', 'canbo');
    expect(claimsOf(both)['roles']).toEqual(['finance']);
    expect((await send('finance', 'GET', '/finance/fees', both)).status).toBe(200);
    expect(
      (await send('training', 'GET', '/training/stats', await userToken('training', 'canbo')))
        .status,
    ).toBe(200);

    // Endpoints of other portals do not exist at all.
    expect((await send('finance', 'GET', '/training/stats', finance)).status).toBe(404);
  });

  it("S03 a student cannot read or change another student's data", async () => {
    const token = await studentToken(STUDENT);
    const other = `/students/${OTHER}`;
    for (const [method, path, body] of [
      ['GET', `${other}/overview`, undefined],
      ['POST', `${other}/enrollments`, { courseId: 'DEMO-C01', clientRequestId: randomUUID() }],
      ['POST', `${other}/notifications/${randomUUID()}/read`, {}],
      ['GET', '/students/demo-stu-0001/overview', undefined],
      ['GET', `/students/${STUDENT}%20/overview`, undefined],
    ] as const) {
      expect(await send('student', method, path, token, body)).toMatchObject({
        status: 403,
        code: 'NOT_YOUR_DATA',
      });
    }
  });

  it('S04 forged, foreign and expired tokens are refused', async () => {
    const good = await studentToken(STUDENT);
    const [header = '', payload = '', signature = ''] = good.split('.');
    const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const edited = encode({ ...claimsOf(good), student_id: OTHER });
    const unsigned = encode({ alg: 'none', typ: 'JWT' });

    // Wrong issuer: a real token of the master realm. Wrong audience: a real token of this
    // realm from a client that has no business with our API.
    const { body: master } = await tokenRequest(`${SSO}/realms/master`, {
      grant_type: 'password',
      client_id: 'admin-cli',
      username: 'admin',
      password: PASSWORD,
    });
    const foreign = await login('account-console', 'sv0001');
    const { iss, aud, azp } = claimsOf(foreign.access_token);
    expect({ iss, azp }).toEqual({ iss: REALM, azp: 'account-console' });
    expect([aud].flat()).not.toContain('campusflow-api');

    for (const token of [
      `${header}.${edited}.${signature}`,
      `${header}.${payload}.${signature.slice(0, -4)}AAAA`,
      `${unsigned}.${edited}.`,
      master.access_token,
      foreign.access_token,
    ]) {
      expect((await send('student', 'GET', OWN, token)).status).toBe(401);
    }

    // Expired: a short-lived token of the real client, past its life and the 5 s tolerance.
    const [client] = await admin<{ id: string; attributes: object }[]>(
      'GET',
      `/clients?clientId=${CLIENT.student}`,
    );
    const lifespan = (value: string) =>
      admin('PUT', `/clients/${client?.id}`, {
        ...client,
        directAccessGrantsEnabled: true,
        attributes: { ...client?.attributes, 'access.token.lifespan': value },
      });
    await lifespan('1');
    const { access_token: short } = await login(CLIENT.student, 'sv0001');
    await lifespan('');
    await sleep(7_500);
    expect(await send('student', 'GET', OWN, short)).toMatchObject({
      status: 401,
      code: 'TOKEN_EXPIRED',
    });
  });

  it('S05 a student cannot give themself another student ID', async () => {
    // An account created by an administrator has Keycloak's default rights to edit its own
    // profile, which the imported demo accounts do not even have.
    const username = await studentAccount('DEMO-STU-0011');
    const body = await login('account-console', username);
    const account = (method: string, data?: unknown) =>
      fetch(`${REALM}/account/`, {
        method,
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          authorization: `Bearer ${body.access_token}`,
        },
        ...(data === undefined ? {} : { body: JSON.stringify(data) }),
      });
    const read = await account('GET');
    expect(read.status).toBe(200); // the account API itself is usable with this token
    const profile = (await read.json()) as { attributes: Record<string, string[]> };
    expect(profile.attributes['student_id']).toEqual(['DEMO-STU-0011']);
    // The same request without the change is accepted, so a refusal is about student_id.
    expect((await account('POST', profile)).status).toBeLessThan(300);
    const attempt = await account('POST', {
      ...profile,
      attributes: { ...profile.attributes, student_id: [OTHER] },
    });
    expect(attempt.status).toBeGreaterThanOrEqual(400);

    const { access_token: again } = await login(CLIENT.student, username);
    expect(claimsOf(again)['student_id']).toBe('DEMO-STU-0011');
  });

  it('S06 signing out ends the shared session; access tokens live two minutes at most', async () => {
    const { access_token: access, refresh_token: refresh = '' } = await login(
      CLIENT.student,
      'sv0003',
    );
    const { iat, exp } = claimsOf(access) as { iat: number; exp: number };
    expect(exp - iat).toBeLessThanOrEqual(120);

    const renewed = await tokenRequest(REALM, {
      grant_type: 'refresh_token',
      client_id: CLIENT.student,
      refresh_token: refresh,
    });
    expect(renewed.status).toBe(200);
    const signOut = await fetch(`${REALM}/protocol/openid-connect/logout`, {
      method: 'POST',
      body: new URLSearchParams({
        client_id: CLIENT.student,
        refresh_token: renewed.body.refresh_token ?? '',
      }),
    });
    expect(signOut.status).toBe(204);
    expect(
      await tokenRequest(REALM, {
        grant_type: 'refresh_token',
        client_id: CLIENT.student,
        refresh_token: renewed.body.refresh_token ?? '',
      }),
    ).toMatchObject({ status: 400, body: { error: 'invalid_grant' } });
  });

  it('S07 SSO down: signed-in people and events continue; without keys nobody gets in', async () => {
    await eventually(
      'portal consumers',
      () => services('campus'),
      (list) => list.every((s) => s.status?.state === 'consuming'),
      60_000,
    );
    const token = await studentToken(STUDENT);
    await cliToken();
    await compose('stop', 'keycloak');
    try {
      expect((await send('student', 'GET', OWN, token)).status).toBe(200);
      const runId = await startRun({ lab: 'mq', count: 5 });
      await untilRun(runId, 'run without SSO', (s) => s.state === 'completed');

      await compose('restart', 'portal-api');
      await eventually(
        'portal-api up',
        () => fetch(`${ORIGIN.student}/app-config.json`).then((r) => r.status),
        (status) => status === 200,
      );
      expect(await send('student', 'GET', OWN, token)).toMatchObject({
        status: 503,
        code: 'SSO_UNAVAILABLE',
      });
    } finally {
      await compose('up', '-d', '--wait', 'keycloak');
    }
    await eventually(
      'tokens verified again',
      async () => (await send('student', 'GET', OWN, await studentToken(STUDENT))).status,
      (status) => status === 200,
      30_000,
    );
  });

  it('S08 one sign-in opens every portal; PKCE and redirect address are enforced', async () => {
    const cookies = new Map<string, string>();
    const visit = async (url: string, init: RequestInit = {}) => {
      const cookie = [...cookies].map(([name, value]) => `${name}=${value}`).join('; ');
      const response = await fetch(url, {
        ...init,
        redirect: 'manual',
        headers: { ...(init.headers as Record<string, string>), cookie },
      });
      for (const line of response.headers.getSetCookie()) {
        const [, name = '', value = ''] = /^([^=]+)=([^;]*)/.exec(line) ?? [];
        if (value === '' || /Max-Age=0/i.test(line)) cookies.delete(name);
        else cookies.set(name, value);
      }
      return response;
    };
    const authorize = (portal: Portal, verifier: string, redirect = callback(portal)) =>
      visit(
        `${REALM}/protocol/openid-connect/auth?` +
          new URLSearchParams({
            client_id: CLIENT[portal],
            redirect_uri: redirect,
            response_type: 'code',
            scope: 'openid',
            state: randomUUID(),
            code_challenge: createHash('sha256').update(verifier).digest('base64url'),
            code_challenge_method: 'S256',
          }).toString(),
      );
    const callback = (portal: Portal) => `${ORIGIN[portal]}/auth/callback`;
    const exchange = (portal: Portal, location: string, verifier: string) =>
      tokenRequest(REALM, {
        grant_type: 'authorization_code',
        client_id: CLIENT[portal],
        redirect_uri: callback(portal),
        code: new URL(location).searchParams.get('code') ?? '',
        code_verifier: verifier,
      });
    const newVerifier = () => randomBytes(32).toString('base64url');

    // First portal: a login form, a wrong password, then the right one.
    const first = newVerifier();
    const form = await authorize('finance', first);
    expect(form.status).toBe(200);
    const action = (html: string) =>
      (/action="([^"]+)"/.exec(html)?.[1] ?? '').replaceAll('&amp;', '&');
    const post = (url: string, password: string) =>
      visit(url, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ username: 'canbo', password }).toString(),
      });
    const wrong = await post(action(await form.text()), 'wrong-password');
    expect(wrong.status).toBe(200);
    const signedIn = await post(action(await wrong.text()), PASSWORD);
    expect(signedIn.status).toBe(302);
    const location = signedIn.headers.get('location') ?? '';
    expect(location.startsWith(`${callback('finance')}?`)).toBe(true);
    const tokens = await exchange('finance', location, first);
    expect(tokens.status).toBe(200);
    expect(claimsOf(tokens.body.access_token)).toMatchObject({ azp: 'finance-portal' });
    const fees = await send('finance', 'GET', '/finance/fees', tokens.body.access_token);
    expect(fees.status).toBe(200);

    // The code is for one use only.
    expect((await exchange('finance', location, first)).status).toBe(400);

    // Other portals: a code straight away, no form. Roles decide what it is worth.
    for (const [portal, path, status] of [
      ['training', '/training/stats', 200],
      ['student', OWN, 403],
      ['lab', '/runs', 403],
    ] as const) {
      const verifier = newVerifier();
      const direct = await authorize(portal, verifier);
      expect([portal, direct.status]).toEqual([portal, 302]);
      const result = await exchange(portal, direct.headers.get('location') ?? '', verifier);
      expect(result.status).toBe(200);
      expect((await send(portal, 'GET', path, result.body.access_token)).status).toBe(status);
    }

    // A stolen code is useless without the verifier, and codes go to the known address only.
    const stolen = await authorize('training', newVerifier());
    expect(
      await exchange('training', stolen.headers.get('location') ?? '', newVerifier()),
    ).toMatchObject({ status: 400, body: { error: 'invalid_grant' } });
    const foreign = await authorize('training', newVerifier(), 'https://evil.example/callback');
    expect(foreign.status).toBe(400);
    expect(foreign.headers.get('location')).toBeNull();
  });
});
