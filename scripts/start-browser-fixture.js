import { mkdtemp, readdir, cp, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';

// Run the browser app from a separate filesystem, including all uploaded evidence.
const root = await mkdtemp(join(tmpdir(), 'nirman-browser-'));
for (const entry of await readdir('.'))
  if (entry.endsWith('.js')) await cp(entry, join(root, entry));
for (const directory of ['public', 'db'])
  await cp(directory, join(root, directory), { recursive: true });
await symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
const child = spawn(process.execPath, ['server.js'], {
  cwd: root,
  stdio: 'inherit',
  env: {
    ...process.env,
    NODE_ENV: 'test',
    DATABASE_URL: '',
    COMMERCE_EPHEMERAL: 'true',
    HOST: '127.0.0.1',
    PORT: '13150',
    COOKIE_SECURE: 'false',
    PUBLIC_ORIGIN: '',
    ADMIN_EMAIL: 'browser-admin@test.invalid',
    ADMIN_USERNAME: 'admin',
    ADMIN_PASSWORD: 'Browser-admin-password-2026!',
  },
});
child.once('exit', async (code) => {
  await rm(root, { recursive: true, force: true });
  process.exit(code || 0);
});
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => child.kill(signal));
