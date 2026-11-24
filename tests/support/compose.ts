/**
 * Integration tests run in their own Compose project (own containers, volumes and ports), so
 * demo data is never touched. `pnpm test:clean` removes that project and its volumes.
 */
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';

const run = promisify(execFile);
export const ROOT = join(import.meta.dirname, '../..');
export const PROJECT = 'campusflow-test';

export const TEST_ENV = {
  RABBITMQ_USER: 'campusflow-test',
  RABBITMQ_PASSWORD: 'test-only',
  AMQP_PORT: '25673',
  RABBITMQ_MANAGEMENT_PORT: '35672',
  API_PORT: '13000',
  PRICE_PER_CREDIT_VND: '500000',
  SSO_PORT: '18088',
  STUDENT_PORTAL_PORT: '13001',
  FINANCE_PORTAL_PORT: '13002',
  TRAINING_PORTAL_PORT: '13003',
  SSO_ADMIN_PASSWORD: 'test-only',
  SSO_DEMO_PASSWORD: 'test-only',
  SSO_CLI_SECRET: 'test-only-cli',
};

export async function docker(...args: string[]): Promise<string> {
  const { stdout } = await run('docker', args, { cwd: ROOT, maxBuffer: 32 * 1024 * 1024 });
  return stdout.trim();
}

const FILES = ['-f', 'compose.yaml', '-f', 'compose.test.yaml'];

export async function composeWith(env: Record<string, string>, ...args: string[]): Promise<string> {
  const { stdout } = await run('docker', ['compose', '-p', PROJECT, ...FILES, ...args], {
    cwd: ROOT,
    env: { ...process.env, ...TEST_ENV, ...env },
    maxBuffer: 32 * 1024 * 1024,
  });
  return stdout.trim();
}

export const compose = (...args: string[]): Promise<string> => composeWith({}, ...args);

export async function management<T>(path: string, method: 'GET' | 'DELETE' = 'GET'): Promise<T> {
  const { RABBITMQ_USER: user, RABBITMQ_PASSWORD: pass } = TEST_ENV;
  const response = await fetch(
    `http://127.0.0.1:${TEST_ENV.RABBITMQ_MANAGEMENT_PORT}/api/${path}`,
    {
      method,
      headers: { authorization: `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}` },
    },
  );
  // Deleting something that is already gone is fine for test cleanup.
  if (method === 'DELETE' && (response.ok || response.status === 404)) return undefined as T;
  if (!response.ok) throw new Error(`${method} ${path} -> ${response.status}`);
  return (await response.json()) as T;
}

/** Bounded polling: never a bare sleep as the only assertion. */
export async function eventually<T>(
  what: string,
  probe: () => Promise<T>,
  accept: (value: T) => boolean,
  timeoutMs = 30_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let last: unknown;
  while (Date.now() < deadline) {
    try {
      const value = await probe();
      if (accept(value)) return value;
      last = value;
    } catch (error) {
      last = error instanceof Error ? error.message : error;
    }
    await sleep(200);
  }
  throw new Error(`Timed out waiting for ${what}; last: ${JSON.stringify(last)}`);
}
