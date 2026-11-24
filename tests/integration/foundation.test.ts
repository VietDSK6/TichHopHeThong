import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'esbuild';
import { beforeAll, describe, expect, it } from 'vitest';
import { compose, docker, eventually, management, ROOT } from '../support/compose.ts';

interface Binding {
  source: string;
  destination: string;
}
interface Queue {
  name: string;
  durable: boolean;
  exclusive: boolean;
  auto_delete: boolean;
  type: string;
}

const bindings = async (vhost: string): Promise<string[]> =>
  (await management<Binding[]>(`bindings/${encodeURIComponent(vhost)}`))
    .filter((b) => b.source !== '')
    .map((b) => `${b.source} -> ${b.destination}`)
    .sort();

describe('M1 foundation on the real broker', () => {
  beforeAll(async () => {
    await compose('up', '-d', '--build', '--wait', 'rabbitmq');
    await compose('up', '--build', '--exit-code-from', 'topology-init', 'topology-init');
  });

  it('declares exactly the base topology, without LMS', async () => {
    expect(await bindings('/mq-lab')).toEqual(['finance.direct -> finance.tasks']);
    expect(await bindings('/pubsub-lab')).toEqual([
      'academic.events -> analytics.events',
      'academic.events -> finance.events',
      'academic.events -> notification.events',
    ]);
    for (const vhost of ['/mq-lab', '/pubsub-lab']) {
      const queues = await eventually(
        `queues of ${vhost}`,
        () => management<Queue[]>(`queues/${encodeURIComponent(vhost)}`),
        (list) => list.length > 0,
      );
      for (const queue of queues) {
        expect(queue).toMatchObject({
          durable: true,
          exclusive: false,
          auto_delete: false,
          type: 'classic',
        });
      }
    }
  });

  it('can be rerun without changing the topology', async () => {
    const before = [await bindings('/mq-lab'), await bindings('/pubsub-lab')];
    await compose('run', '--rm', 'topology-init');
    expect([await bindings('/mq-lab'), await bindings('/pubsub-lab')]).toEqual(before);
  });

  it('lets three containers share one WAL database with one effect per event', async () => {
    const outfile = join(ROOT, 'tests/dist/wal-writer.cjs');
    mkdirSync(join(ROOT, 'tests/dist'), { recursive: true });
    await build({
      entryPoints: [join(ROOT, 'tests/support/wal-writer.ts')],
      outfile,
      bundle: true,
      platform: 'node',
      target: 'node24',
      format: 'cjs',
      logLevel: 'error',
    });
    const volume = `campusflow-wal-check-${Date.now()}`;
    await docker('volume', 'create', volume);
    const startAt = Date.now() + 4_000;
    try {
      const reports = await Promise.all(
        ['w1', 'w2', 'w3'].map(async (worker, index) => {
          const output = await docker(
            ...['run', '--rm', '-e', `WORKER_ID=${worker}`, '-e', `START_AT=${startAt}`],
            ...['-e', `OFFSET=${index * 67}`, '-v', `${volume}:/data`],
            ...['-v', `${outfile}:/app/main.cjs:ro`, 'node:24.22.2-bookworm-slim'],
            ...['node', '/app/main.cjs'],
          );
          return JSON.parse(output) as {
            committed: number;
            duplicates: number;
            mode: string;
            integrity: string;
            effects: number;
          };
        }),
      );
      console.log('shared WAL reports', JSON.stringify(reports));
      const sum = (key: 'committed' | 'duplicates') =>
        reports.reduce((total, report) => total + report[key], 0);
      expect(sum('committed')).toBe(200);
      expect(sum('duplicates')).toBe(400);
      // Without overlap this test would prove nothing about concurrent writers.
      expect(reports.every((r) => r.committed > 0)).toBe(true);
      expect(reports.every((r) => r.mode === 'wal' && r.integrity === 'ok')).toBe(true);
      expect(Math.max(...reports.map((r) => r.effects))).toBe(200);
    } finally {
      // Only the volume this test created.
      await docker('volume', 'rm', volume);
    }
  });
});
