import { spawnSync, spawn } from 'node:child_process';
import { resolve, join } from 'node:path';
import { mkdir, readFile } from 'node:fs/promises';
if (process.env.MANAGED_LOCAL_POSTGRES === 'true') {
  const root = resolve(process.env.LOCAL_POSTGRES_ROOT || 'data/local-postgres'),
    cluster = join(root, 'cluster');
  const port = process.env.PG_PORT || '55432';
  if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535)
    throw Error('PG_PORT must be a valid TCP port');
  let bin,
    suffix = '';
  if (process.platform === 'win32') {
    bin = process.env.PG_BIN || 'C:/Program Files/PostgreSQL/18/bin';
    suffix = '.exe';
    if ((await readFile(join(cluster, 'PG_VERSION'), 'utf8')).trim() !== '18')
      throw Error('Unexpected local PostgreSQL cluster version');
  } else {
    const configured = process.env.PG_BIN;
    const lookup = configured
      ? null
      : spawnSync('pg_config', ['--bindir'], { encoding: 'utf8', windowsHide: true });
    bin = configured || lookup?.stdout?.trim();
    if (!bin || (!configured && lookup?.status !== 0))
      throw Error('PostgreSQL binaries not found. Set PG_BIN to the PostgreSQL bin directory.');
    await readFile(join(cluster, 'PG_VERSION'), 'utf8');
  }
  const ctl = join(bin, 'pg_ctl' + suffix),
    socket = join(root, 'socket');
  await mkdir(socket, { recursive: true });
  const status = spawnSync(ctl, ['-D', cluster, 'status'], { windowsHide: true, stdio: 'ignore' });
  if (status.status !== 0) {
    const options = `-h 127.0.0.1 -p ${port}${process.platform === 'win32' ? '' : ` -k ${socket}`}`;
    const start = spawnSync(
      ctl,
      ['-D', cluster, '-l', join(root, 'server.log'), '-o', options, '-w', 'start'],
      { windowsHide: true, stdio: 'ignore' },
    );
    if (start.status !== 0)
      throw Error('Local PostgreSQL could not start. Check data/local-postgres/server.log.');
  }
}
const app = spawn(process.execPath, ['server.js'], {
  stdio: 'inherit',
  windowsHide: true,
  env: process.env,
});
app.on('error', () => {
  console.error('Application process could not start');
  process.exitCode = 1;
});
app.on('exit', (code) => {
  process.exitCode = code ?? 1;
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => app.kill(signal));
