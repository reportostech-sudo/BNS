import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdir, writeFile, readFile, unlink, lstat } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import pg from '../postgres.js';
const root = resolve('data/local-postgres'),
  bin = 'C:/Program Files/PostgreSQL/18/bin',
  cluster = join(root, 'cluster'),
  port = 55432;
const run = (name, args) => {
  const r = spawnSync(join(bin, name + '.exe'), args, { windowsHide: true, stdio: 'ignore' });
  if (r.status !== 0)
    throw Error(name + ' failed: ' + (r.stderr || r.error?.message || r.stdout || 'unknown error'));
};
await mkdir(root, { recursive: true });
if ((await lstat(root)).isSymbolicLink()) throw Error('Database root must not be a link');
let credentials;
try {
  credentials = JSON.parse(await readFile(join(root, 'credentials.json'), 'utf8'));
} catch (e) {
  if (e.code !== 'ENOENT') throw e;
  credentials = { admin: randomBytes(32).toString('hex'), app: randomBytes(32).toString('hex') };
  await writeFile(join(root, 'credentials.json'), JSON.stringify(credentials), {
    flag: 'wx',
    mode: 0o600,
  });
}
try {
  await lstat(join(cluster, 'PG_VERSION'));
} catch (e) {
  if (e.code !== 'ENOENT') throw e;
  const passwordFile = join(root, 'init-password.tmp');
  try {
    await writeFile(passwordFile, credentials.admin, { flag: 'wx', mode: 0o600 });
    run('initdb', [
      '-D',
      cluster,
      '-U',
      'nirman_cluster_admin',
      '--pwfile=' + passwordFile,
      '--auth=scram-sha-256',
      '--encoding=UTF8',
      '--locale=C',
    ]);
  } finally {
    await unlink(passwordFile).catch(() => {});
  }
}
const state = spawnSync(join(bin, 'pg_ctl.exe'), ['-D', cluster, 'status'], {
  windowsHide: true,
  encoding: 'utf8',
});
if (state.status !== 0)
  run('pg_ctl', [
    '-D',
    cluster,
    '-l',
    join(root, 'server.log'),
    '-o',
    '-h 127.0.0.1 -p ' + port,
    '-w',
    'start',
  ]);
const client = new pg.Client({
  host: '127.0.0.1',
  port,
  user: 'nirman_cluster_admin',
  password: credentials.admin,
  database: 'postgres',
});
await client.connect();
try {
  if (!(await client.query("SELECT 1 FROM pg_roles WHERE rolname='nirman_app'")).rowCount)
    await client.query(
      'CREATE ROLE nirman_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD ' +
        "'" +
        credentials.app +
        "'",
    );
  if (
    !(await client.query("SELECT 1 FROM pg_database WHERE datname='nirman_construction'")).rowCount
  )
    await client.query('CREATE DATABASE nirman_construction OWNER nirman_app');
  const config = resolve('data/local-postgres/app.env');
  await writeFile(
    config,
    'DATABASE_URL=postgresql://nirman_app:' +
      credentials.app +
      '@127.0.0.1:' +
      port +
      '/nirman_construction\nHOST=0.0.0.0\nPORT=3001\n',
    { mode: 0o600 },
  );
  console.log(
    'Isolated PostgreSQL cluster ready at 127.0.0.1:' +
      port +
      '. Database: nirman_construction. Private configuration saved; app has not switched.',
  );
} finally {
  await client.end();
}
