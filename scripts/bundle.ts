/**
 * Bundle services into one self-contained CommonJS file each: <dir>/dist/main.cjs.
 * Usage: node scripts/bundle.ts --all | node scripts/bundle.ts <service-dir> [...]
 */
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'esbuild';

const root = join(import.meta.dirname, '..');
const args = process.argv.slice(2);

const allServices = (): string[] => [
  'infrastructure/rabbitmq',
  ...(existsSync(join(root, 'services'))
    ? readdirSync(join(root, 'services')).map((name) => `services/${name}`)
    : []),
];

const targets = (args.includes('--all') ? allServices() : args).filter((dir) =>
  existsSync(join(root, dir, 'src/main.ts')),
);
if (targets.length === 0) throw new Error('No service with src/main.ts to bundle');

for (const dir of targets) {
  await build({
    absWorkingDir: root,
    entryPoints: [`${dir}/src/main.ts`],
    outfile: `${dir}/dist/main.cjs`,
    bundle: true,
    platform: 'node',
    target: 'node24',
    format: 'cjs',
    logLevel: 'warning',
  });
  console.log(`bundled ${dir}/dist/main.cjs`);
}
