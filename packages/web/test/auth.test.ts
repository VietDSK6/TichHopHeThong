import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { exportJWK, generateKeyPair, SignJWT, UnsecuredJWT, type CryptoKey } from 'jose';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Request, Response } from '@campusflow/service-kit';
import { checkAccess, requireAccess, requireOwnStudent, TokenVerifier } from '../src/index.ts';

const ISSUER = 'http://127.0.0.1:8088/realms/campusflow';
const AUDIENCE = 'campusflow-api';
let server: Server;
let jwksUrl: string;
let key: CryptoKey;
let verifier: TokenVerifier;

beforeAll(async () => {
  const pair = await generateKeyPair('RS256', { extractable: true });
  key = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
  server = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ keys: [jwk] }));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  jwksUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  verifier = new TokenVerifier({ issuer: ISSUER, jwksUrl, audience: AUDIENCE });
});
afterAll(() => server.close());

const claims = { azp: 'student-portal', roles: ['student'], student_id: 'DEMO-STU-0001' };
const sign = (change: {
  claims?: object;
  issuer?: string;
  audience?: string;
  expires?: string;
  key?: CryptoKey;
  kid?: string;
}) =>
  new SignJWT({ ...claims, ...change.claims })
    .setProtectedHeader({ alg: 'RS256', kid: change.kid ?? 'k1' })
    .setSubject('user-1')
    .setIssuer(change.issuer ?? ISSUER)
    .setAudience(change.audience ?? AUDIENCE)
    .setExpirationTime(change.expires ?? '2m')
    .sign(change.key ?? key);
const verify = (token: string) => verifier.verify(`Bearer ${token}`);

describe('TokenVerifier', () => {
  it('accepts a good token and returns its claims', async () => {
    expect(await verify(await sign({}))).toMatchObject({
      client: 'student-portal',
      roles: ['student'],
      studentId: 'DEMO-STU-0001',
    });
  });

  it.each([undefined, '', 'Bearer', 'Bearer abc', 'Basic dXNlcjpwYXNz'])(
    'refuses the header %j',
    async (header) => {
      await expect(verifier.verify(header)).rejects.toMatchObject({ status: 401 });
    },
  );

  it('refuses wrong issuer, audience, key, expiry and shape', async () => {
    const other = (await generateKeyPair('RS256')).privateKey;
    for (const token of [
      await sign({ issuer: 'http://127.0.0.1:8088/realms/master' }),
      await sign({ audience: 'account' }),
      await sign({ key: other }),
      await sign({ kid: 'unknown' }),
      await sign({ claims: { azp: undefined } }),
      await sign({ claims: { roles: 'lab-admin' } }),
    ]) {
      await expect(verify(token)).rejects.toMatchObject({ status: 401 });
    }
    await expect(verify(await sign({ expires: '-1m' }))).rejects.toMatchObject({
      status: 401,
      code: 'TOKEN_EXPIRED',
    });
  });

  it('refuses unsigned tokens, other algorithms and a changed payload', async () => {
    const none = new UnsecuredJWT(claims)
      .setSubject('user-1')
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setExpirationTime('2m')
      .encode();
    const hmac = await new SignJWT(claims)
      .setProtectedHeader({ alg: 'HS256', kid: 'k1' })
      .setSubject('user-1')
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setExpirationTime('2m')
      .sign(new TextEncoder().encode('x'.repeat(32)));
    const [header, payload, signature] = (await sign({})).split('.');
    const changed = JSON.parse(Buffer.from(payload ?? '', 'base64url').toString()) as object;
    const forged = Buffer.from(JSON.stringify({ ...changed, roles: ['lab-admin'] }));
    for (const token of [none, hmac, `${header}.${forged.toString('base64url')}.${signature}`]) {
      await expect(verify(token)).rejects.toMatchObject({ status: 401 });
    }
  });

  it('answers 503 when it has no keys, and never lets the request through', async () => {
    const blind = new TokenVerifier({
      issuer: ISSUER,
      jwksUrl: 'http://127.0.0.1:1/certs',
      audience: AUDIENCE,
    });
    const next = vi.fn();
    const token = await sign({});
    const req = { get: () => `Bearer ${token}` } as unknown as Request;
    const guard = requireAccess(blind, { clients: ['student-portal'], role: 'student' });
    await expect(guard(req, { set: vi.fn() } as unknown as Response, next)).rejects.toMatchObject({
      status: 503,
      code: 'SSO_UNAVAILABLE',
    });
    expect(next).not.toHaveBeenCalled();
  });
});

describe('access rules', () => {
  const rule = { clients: ['finance-portal'], role: 'finance' };
  const base = { subject: 's', username: null, studentId: null, expiresAt: 0 };

  it('needs the right portal and the right role, not just one of them', () => {
    const ok = { ...base, client: 'finance-portal', roles: ['finance'] };
    expect(() => checkAccess(ok, rule)).not.toThrow();
    expect(() => checkAccess({ ...ok, roles: ['student'] }, rule)).toThrow(/no access/);
    expect(() => checkAccess({ ...ok, client: 'student-portal' }, rule)).toThrow(/another portal/);
  });

  it('lets a student use only their own ID', () => {
    const check = (studentId: string | null, path: string) => {
      const next = vi.fn();
      requireOwnStudent(
        { params: { studentId: path } } as unknown as Request,
        {
          locals: { claims: { ...base, client: 'student-portal', roles: ['student'], studentId } },
        } as unknown as Response,
        next,
      );
      return next.mock.calls.length;
    };
    expect(check('DEMO-STU-0001', 'DEMO-STU-0001')).toBe(1);
    expect(() => check('DEMO-STU-0001', 'DEMO-STU-0002')).toThrow(/own student/);
    expect(() => check(null, 'DEMO-STU-0001')).toThrow(/own student/);
  });
});
