import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { logBatchSchema, logRecordSchema, type LogBatch } from '@campusflow/event-contracts';
import { EventLogger } from '../src/index.ts';

let server: Server | undefined;
afterEach(() => {
  server?.closeAllConnections();
  server?.close();
});

async function receiver(status: () => number): Promise<{ url: string; batches: LogBatch[] }> {
  const batches: LogBatch[] = [];
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk: Buffer) => (body += chunk.toString()));
    req.on('end', () => {
      if (status() === 200) batches.push(logBatchSchema.parse(JSON.parse(body)));
      res.writeHead(status()).end();
    });
  });
  await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, batches };
}

describe('EventLogger', () => {
  it('writes contract-valid records to stdout and nulls for missing IDs', () => {
    const lines: string[] = [];
    const log = new EventLogger({ service: 's', workerId: null, write: (l) => lines.push(l) });
    log.stage('SERVICE_READY', {});
    const record = logRecordSchema.parse(JSON.parse(lines[0] ?? ''));
    expect(record).toMatchObject({ stage: 'SERVICE_READY', runId: null, eventId: null });
    expect(log.pending).toBe(0);
  });

  it('keeps records while monitoring is down and delivers them afterwards', async () => {
    let status = 503;
    const { url, batches } = await receiver(() => status);
    const log = new EventLogger({
      service: 's',
      workerId: 'w',
      shipUrl: url,
      flushIntervalMs: 60_000,
      write: () => undefined,
    });
    log.stage('RECEIVED', {});
    await log.flush();
    expect(log.pending).toBe(1);
    status = 200;
    await log.close();
    expect(log.pending).toBe(0);
    expect(batches.flatMap((b) => b.records.map((r) => r.stage))).toEqual(['RECEIVED']);
  });

  it('bounds the buffer and reports what it dropped', async () => {
    const { url, batches } = await receiver(() => 200);
    const log = new EventLogger({
      service: 's',
      workerId: null,
      shipUrl: url,
      bufferLimit: 2,
      flushIntervalMs: 60_000,
      write: () => undefined,
    });
    for (let i = 0; i < 5; i += 1) log.stage('RECEIVED', { details: { i } });
    expect(log.pending).toBe(2);
    expect(log.dropped).toBe(3);
    await log.close();
    expect(batches[0]).toMatchObject({ dropped: 3 });
    expect(log.dropped).toBe(0);
  });
});
