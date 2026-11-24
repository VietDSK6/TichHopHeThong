import { describe, expect, it, vi } from 'vitest';
import type { Request, Response } from '@campusflow/service-kit';
import { localOnly } from '../src/local-only.ts';

const check = (headers: Record<string, string>) => {
  const next = vi.fn();
  const req = { get: (name: string) => headers[name] } as unknown as Request;
  const res = { set: vi.fn() } as unknown as Response;
  localOnly(req, res, next);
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
});
