import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { mapPart, part, Sources } from '../src/sources.ts';

const servers: Server[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    server.close();
  }
});

async function upstream(status: number, body: unknown): Promise<string> {
  const server = createServer((_req, res) => {
    res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
const DEAD = 'http://127.0.0.1:1';
const sources = (urls: Partial<ConstructorParameters<typeof Sources>[0]>) =>
  new Sources({
    academic: DEAD,
    finance: [DEAD],
    notification: DEAD,
    analytics: DEAD,
    lms: DEAD,
    ...urls,
  });
const emptyFees = { items: [], total: 0, totalVnd: 0, students: 0 };

describe('portal sources', () => {
  it('reports a silent owner as unavailable instead of empty', async () => {
    const result = await part(sources({}).memberships('DEMO-STU-0001'));
    expect(result).toMatchObject({ available: false, reason: 'LMS does not answer' });
    expect(mapPart(result, () => [])).toBe(result);
  });

  it('asks the next Finance worker when one is down', async () => {
    const finance = [DEAD, await upstream(200, emptyFees)];
    expect(await sources({ finance }).fees({})).toEqual(emptyFees);
  });

  it('keeps a business refusal, and hides an internal failure behind 503', async () => {
    const refused = await upstream(409, { error: { code: 'CREDIT_LIMIT', message: 'too many' } });
    const body = { studentId: 's', courseId: 'c', clientRequestId: crypto.randomUUID() };
    await expect(sources({ academic: refused }).enroll(body)).rejects.toMatchObject({
      status: 409,
      code: 'CREDIT_LIMIT',
    });
    const broken = await upstream(500, { error: { code: 'X', message: 'secret detail' } });
    await expect(sources({ academic: broken }).enroll(body)).rejects.toMatchObject({
      status: 503,
      code: 'SOURCE_UNAVAILABLE',
      message: 'Academic answered 500',
    });
  });

  it('does not accept a malformed answer', async () => {
    const lms = await upstream(200, { items: [{ memberId: 1 }] });
    expect(await part(sources({ lms }).memberships('s'))).toMatchObject({ available: false });
  });
});
