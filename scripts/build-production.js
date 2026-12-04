import { cp, mkdir, mkdtemp, readdir, lstat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const releases = join(root, 'releases');

// Fail closed on symlinks so a source asset cannot pull private files into a release.
async function verifySource(path) {
  const stat = await lstat(path);
  if (stat.isSymbolicLink()) throw new Error(`Release source contains a symlink: ${path}`);
  if (stat.isDirectory()) {
    for (const name of await readdir(path)) await verifySource(join(path, name));
  } else if (!stat.isFile()) {
    throw new Error(`Release source is not a regular file: ${path}`);
  }
}

const runtimeFiles = (await readdir(root)).filter(
  (name) => name.endsWith('.js') && !['eslint.config.js', 'playwright.config.js'].includes(name),
);
const sources = [
  ...runtimeFiles,
  'package.json',
  'package-lock.json',
  'Dockerfile',
  '.dockerignore',
  '.env.production.example',
  'public',
  'db',
  'scripts/reset-password.js',
  'scripts/check-email.js',
  'docs/deployment-runbook.md',
];
for (const source of sources) await verifySource(join(root, source));
await mkdir(releases, { recursive: true });
const destination = await mkdtemp(join(releases, 'production-'));
for (const source of sources) {
  const target = join(destination, source);
  await mkdir(join(target, '..'), { recursive: true });
  await cp(join(root, source), target, { recursive: true });
}
console.log(`Production bundle: ${destination}`);
console.log(
  'Install with npm ci --omit=dev --ignore-scripts; start with npm run start:production.',
);
console.log('Configure environment variables and persistent data storage before starting.');
