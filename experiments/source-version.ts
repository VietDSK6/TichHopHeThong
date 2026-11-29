import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);

/**
 * Which code produced a piece of evidence. A copy without git (for example unpacked from the
 * submitted zip) still records its evidence: the commit then comes from COMMIT_SHA, if set.
 */
export async function sourceVersion(
  root: string,
): Promise<{ commit: string | null; workingTreeClean: boolean | null }> {
  try {
    const git = async (...args: string[]) => (await exec('git', args, { cwd: root })).stdout.trim();
    return {
      commit: await git('rev-parse', 'HEAD'),
      workingTreeClean: (await git('status', '--porcelain')) === '',
    };
  } catch {
    return { commit: process.env['COMMIT_SHA'] || null, workingTreeClean: null };
  }
}
