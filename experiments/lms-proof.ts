/**
 * Live T08 on the demo stack: `pnpm lms-proof [count]`.
 * Records the publisher, runs a batch, adds LMS, runs a new batch, records the publisher again
 * and writes the result to evidence/lms-proof/.
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import { publisherFingerprint } from './publisher-fingerprint.ts';

const ROOT = join(import.meta.dirname, '..');
const API = `http://127.0.0.1:${process.env['API_PORT'] ?? '3000'}/api/v1`;
const count = Number(process.argv[2] ?? 100);

const exec = promisify(execFile);
const docker = async (...args: string[]): Promise<string> =>
  (await exec('docker', args, { cwd: ROOT })).stdout.trim();
const compose = (...args: string[]): Promise<string> => docker('compose', ...args);

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const json = (await response.json()) as T;
  if (!response.ok) throw new Error(`${path} -> ${response.status} ${JSON.stringify(json)}`);
  return json;
}

interface Summary {
  runId: string;
  state: string;
  expectedOutcomes: number;
  successfulOutcomes: number;
  successfulByDestination: Record<string, number>;
}

const bindings = async (): Promise<string[]> =>
  (await call<{ boundQueues: string[] }>('GET', '/labs/pubsub/topology')).boundQueues;

async function runBatch(): Promise<Summary> {
  const { runId } = await call<{ runId: string }>('POST', '/runs', { lab: 'pubsub', count });
  await call('POST', `/runs/${runId}/start`);
  const deadline = Date.now() + 120_000;
  for (;;) {
    const summary = await call<Summary>('GET', `/runs/${runId}`);
    if (summary.state === 'completed') return summary;
    if (Date.now() > deadline || ['failed', 'partial_failed'].includes(summary.state)) {
      throw new Error(`run ${runId} did not complete: ${summary.state}`);
    }
    await sleep(500);
  }
}

const pick = ({
  runId,
  expectedOutcomes,
  successfulOutcomes,
  successfulByDestination,
}: Summary) => ({
  runId,
  expectedOutcomes,
  successfulOutcomes,
  successfulByDestination,
});

const bindingsBefore = await bindings();
assert(
  !bindingsBefore.includes('lms.events'),
  'LMS is already subscribed; see `pnpm demo lms:remove --yes`',
);
const publisherBefore = await publisherFingerprint(compose, docker);
const before = await runBatch();
console.log('without LMS', pick(before));

await compose('--profile', 'lms', 'up', '-d', '--build', '--no-deps', '--wait', 'lms');
for (let i = 0; !(await bindings()).includes('lms.events'); i += 1) {
  if (i > 60) throw new Error('LMS did not bind its queue in time');
  await sleep(500);
}
const bindingsAfter = await bindings();
const after = await runBatch();
console.log('with LMS   ', pick(after));

const publisherAfter = await publisherFingerprint(compose, docker);
const oldRun = await call<Summary>('GET', `/runs/${before.runId}`);
assert.equal(before.successfulOutcomes, count * 3);
assert.equal(after.successfulOutcomes, count * 4);
assert.equal(oldRun.expectedOutcomes, count * 3);
assert.deepEqual(publisherAfter, publisherBefore);

const directory = join(ROOT, 'evidence/lms-proof');
mkdirSync(directory, { recursive: true });
const recordedAt = new Date().toISOString();
const file = join(directory, `${recordedAt.replaceAll(':', '-')}.json`);
const evidence = {
  recordedAt,
  commit: (await exec('git', ['rev-parse', 'HEAD'], { cwd: ROOT })).stdout.trim(),
  workingTreeClean:
    (await exec('git', ['status', '--porcelain'], { cwd: ROOT })).stdout.trim() === '',
  count,
  bindingsBefore,
  bindingsAfter,
  runWithoutLms: pick(before),
  runWithLms: pick(after),
  oldRunAfterwards: pick(oldRun),
  publisherBefore,
  publisherAfter,
};
writeFileSync(file, `${JSON.stringify(evidence, null, 2)}\n`);
console.log('publisher unchanged', publisherAfter);
console.log(`LMS PROOF PASSED -> ${file}`);
