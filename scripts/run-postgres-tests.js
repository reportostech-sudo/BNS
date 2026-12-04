import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { randomInt } from 'node:crypto';

// Local isolated cluster: never reads .env or company database credentials.
const bin = process.env.POSTGRES_BIN || '/usr/lib/postgresql/16/bin';
const root = await mkdtemp(join(tmpdir(), 'nirman-pg-test-'));
const port = randomInt(20000, 60000);
let started = false;
function run(program, args, options = {}) {
  const result = spawnSync(program, args, { stdio: 'inherit', ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error(`${program} failed (${result.status})`);
}
try {
  run(join(bin, 'initdb'), [
    '-D',
    join(root, 'cluster'),
    '-U',
    'nirman_test',
    '--auth=trust',
    '--no-locale',
  ]);
  run(join(bin, 'pg_ctl'), [
    '-D',
    join(root, 'cluster'),
    '-l',
    join(root, 'postgres.log'),
    '-o',
    `-F -p ${port} -h 127.0.0.1 -k ${root}`,
    '-w',
    'start',
  ]);
  started = true;
  run(process.execPath, ['scripts/test-postgres-cost-control.js'], {
    env: {
      ...process.env,
      TEST_DATABASE_URL: `postgresql://nirman_test@127.0.0.1:${port}/postgres`,
    },
  });
} finally {
  if (started)
    run(join(bin, 'pg_ctl'), ['-D', join(root, 'cluster'), '-m', 'immediate', '-w', 'stop']);
  await rm(root, { recursive: true, force: true });
}
