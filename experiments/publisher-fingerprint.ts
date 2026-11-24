import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = join(import.meta.dirname, '..');

export interface PublisherFingerprint {
  /** Code that is actually running inside the container. */
  bundleSha256: string;
  containerId: string;
  startedAt: string;
  /** Academic source plus the shared packages it is built from. */
  sourceSha256: string;
}

export function sourceHash(directories: readonly string[]): string {
  const hash = createHash('sha256');
  for (const directory of directories) {
    const files = readdirSync(join(ROOT, directory), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name))
      .filter((file) => !/\/(node_modules|dist|test)\//.test(file))
      .sort();
    for (const file of files)
      hash.update(relative(ROOT, file)).update('\0').update(readFileSync(file));
  }
  return hash.digest('hex');
}

/** Four independent facts that must not change while a subscriber is added. */
export async function publisherFingerprint(
  compose: (...args: string[]) => Promise<string>,
  docker: (...args: string[]) => Promise<string>,
): Promise<PublisherFingerprint> {
  const containerId = await compose('ps', '-q', 'academic');
  if (!containerId) throw new Error('academic is not running');
  const startedAt = await docker('inspect', '-f', '{{.State.StartedAt}}', containerId);
  const output = await compose('exec', '-T', 'academic', 'sha256sum', '/app/main.cjs');
  return {
    bundleSha256: output.split(/\s+/)[0] ?? '',
    containerId,
    startedAt,
    sourceSha256: sourceHash(['services/academic', 'packages']),
  };
}
