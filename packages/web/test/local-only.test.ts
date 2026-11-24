import { describe, expect, it, vi } from 'vitest';
import type { Request, Response } from '@campusflow/service-kit';
import { localOnly } from '../src/local-only.ts';

const check = (headers: Record<string, string>) => {
  const next = vi.fn();
  const req = {
    get: (name: string) => headers[name],
    method: 'POST',
    path: '/api/v1/runs',
  } as unknown as Request;
  const res = { set: vi.fn() } as unknown as Response;
  localOnly('http://127.0.0.1:8088')(req, res, next);
  return next.mock.calls.length === 1;
};

describe('localOnly', () => {
  it.each([
    [{ host: '127.0.0.1:3000' }],
    [{ host: 'localhost:3000', origin: 'http://localhost:8000' }],
    [{ host: '[::1]:3000' }],
  ])('accepts %j', (headers) => {
    expect(check(headers)).toBe(true);
  });

  it.each([
    [{ host: 'evil.example' }],
    [{ host: 'localhost.evil.example:3000' }],
    [{ host: '127.0.0.1:3000', origin: 'https://evil.example' }],
    [{ host: '127.0.0.1:3000', origin: 'null' }],
    [{}],
  ])('refuses %j', (headers) => {
    expect(() => check(headers as Record<string, string>)).toThrow(/localhost|Cross-site/);
  });

  it.each([
    ['localhost:3001', '/portal/student?x=1', 'http://127.0.0.1:3001/portal/student?x=1'],
    ['[::1]:3000', '/', 'http://127.0.0.1:3000/'],
  ])('sends %s to the address the SSO knows', (host, originalUrl, target) => {
    const redirect = vi.fn();
    const next = vi.fn();
    const path = originalUrl.split('?')[0];
    const req = { get: (n: string) => (n === 'host' ? host : undefined), method: 'GET', path };
    localOnly('http://127.0.0.1:8088')(
      { ...req, originalUrl } as unknown as Request,
      { redirect, set: vi.fn() } as unknown as Response,
      next,
    );
    expect(redirect).toHaveBeenCalledWith(302, target);
    expect(next).not.toHaveBeenCalled();
  });
});
