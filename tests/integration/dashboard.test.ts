import { beforeAll, describe, expect, it } from 'vitest';
import { request } from 'node:http';
import { compose, TEST_ENV } from '../support/compose.ts';
import { get, startRun, untilRun } from '../support/lab.ts';
import { cliToken } from '../support/sso.ts';

const port = Number(TEST_ENV.API_PORT);
const base = `http://127.0.0.1:${port}`;

/** node:http, because fetch does not allow a forged Host header. */
const raw = (method: string, path: string, headers: Record<string, string>): Promise<number> =>
  new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, method, path, headers }, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    req.on('error', reject);
    req.end();
  });

describe('dashboard hosting and event search', () => {
  beforeAll(async () => {
    await compose(
      'up',
      '-d',
      '--build',
      '--wait',
      'keycloak',
      'demo-api',
      'academic',
      'finance-worker-1',
    );
  });

  it('serves the app for its own routes only, with a strict script policy', async () => {
    for (const path of ['/', '/mq', '/events?run=x']) {
      const response = await fetch(base + path);
      expect(response.status).toBe(200);
      expect(await response.text()).toContain('<div id="root">');
      expect(response.headers.get('content-security-policy')).toContain("default-src 'self'");
    }
    const api = await fetch(`${base}/api/v1/unknown`, {
      headers: { authorization: `Bearer ${await cliToken()}` },
    });
    expect(api.status).toBe(404);
    expect(api.headers.get('content-type')).toContain('application/json');
  });

  it('refuses foreign hosts and cross-site requests, including state changes', async () => {
    const path = '/api/v1/runs/00000000-0000-4000-8000-000000000000/start';
    expect(await raw('GET', '/api/v1/health', { host: 'evil.example' })).toBe(403);
    expect(await raw('POST', path, { origin: 'https://evil.example' })).toBe(403);
    const authorization = `Bearer ${await cliToken()}`;
    const origin = `http://127.0.0.1:${port}`;
    expect(await raw('POST', path, { origin, authorization })).toBe(404);
    expect(await raw('POST', path, { origin: 'https://evil.example', authorization })).toBe(403);
    expect(await raw('GET', '/', { host: `localhost:${port}` })).toBe(302);
  });

  it('pages and filters events on the server', async () => {
    const runId = await startRun({ lab: 'mq', count: 25 });
    await untilRun(runId, 'completed', (s) => s.state === 'completed');
    interface Page {
      items: { eventId: string }[];
      total: number;
    }
    const page = (query: string) => get<Page>(`/runs/${runId}/events?${query}`);
    const ids = new Set<string>();
    for (const offset of [0, 10, 20]) {
      const { items, total } = await page(`offset=${offset}&limit=10`);
      expect(total).toBe(25);
      items.forEach((item) => ids.add(item.eventId));
    }
    expect(ids.size).toBe(25);
    const [one = ''] = ids;
    expect(await page(`offset=0&search=${one}`)).toMatchObject({ total: 1 });
    expect((await page('offset=0&outcome=complete')).total).toBe(25);
    expect((await page('offset=0&outcome=missing')).total).toBe(0);
    expect((await page('offset=0&state=failed')).total).toBe(0);
  });
});
