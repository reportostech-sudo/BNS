import { waitForServer } from './server-ready.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep, basename } from 'node:path';
let child, root, cookie;
const base = 'http://127.0.0.1:13120/api/';
async function req(path, method = 'GET', body, auth = cookie) {
  const response = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(auth ? { Cookie: auth } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return {
    status: response.status,
    data: await response.json(),
    cookie: response.headers.get('set-cookie')?.split(';')[0],
  };
}
before(async () => {
  root = await mkdtemp(join(resolve(tmpdir()), 'nirman-backup-api-'));
  child = spawn(process.execPath, ['server.js'], {
    env: {
      ...process.env,
      PORT: '13120',
      DATABASE_URL: '',
      COMMERCE_EPHEMERAL: 'true',
      BACKUP_DATA_ROOT: root,
      ADMIN_USERNAME: 'admin',
      ADMIN_EMAIL: 'admin@backup.test',
      ADMIN_PASSWORD: 'Test-backup-password-123!',
    },
    stdio: 'pipe',
  });
  await waitForServer(child);
  cookie = (
    await req('login', 'POST', { username: 'admin', password: 'Test-backup-password-123!' })
  ).cookie;
});
after(async () => {
  child?.kill();
  if (root) {
    const base = resolve(tmpdir());
    assert(root.startsWith(base + sep) && basename(root).startsWith('nirman-backup-api-'));
    await rm(root, { recursive: true, force: true });
  }
});
test('administrator backup API creates verified archives and protects status/downloads from other roles', async () => {
  assert.equal((await req('system/status', 'GET', null, null)).status, 401);
  const state = await req('system/status');
  assert.equal(state.data.mode, 'demo');
  const backup = await req('system/backups', 'POST', {});
  assert.equal(backup.status, 201);
  assert.equal(backup.data.integrity, 'Verified');
  assert.equal(backup.data.restore_tested, false);
  const id = backup.data.id;
  assert.equal((await req('system/backups/' + id + '/verify', 'POST', {})).status, 200);
  const drill = await req('system/backups/' + id + '/drill', 'POST', {});
  assert.equal(drill.status, 200);
  assert.equal(drill.data.file_recovery_tested, true);
  assert.equal(drill.data.database_restore_tested, false);
  const recovered = resolve(drill.data.destination);
  assert(
    recovered.startsWith(resolve(tmpdir()) + sep) &&
      basename(recovered).startsWith('nirman-recovery-drill-'),
  );
  await rm(recovered, { recursive: true, force: true });
  const download = await fetch(base + 'system/backups/' + id + '/download', {
    headers: { Cookie: cookie },
  });
  assert.equal(download.status, 200);
  assert.equal(download.headers.get('content-type'), 'application/gzip');
  assert.match(download.headers.get('content-disposition'), /attachment/);
  await req('users', 'POST', {
    name: 'Manager',
    email: 'manager@backup.test',
    role: 'project_manager',
    project_ids: [],
    password: 'Test-manager-password-123!',
  });
  const manager = await req('login', 'POST', {
    email: 'manager@backup.test',
    password: 'Test-manager-password-123!',
  });
  assert.equal((await req('system/status', 'GET', null, manager.cookie)).status, 403);
  assert.equal(
    (await req('system/backups/' + id + '/verify', 'POST', {}, manager.cookie)).status,
    403,
  );
  assert.equal(
    (await req('system/backups/' + id + '/drill', 'POST', {}, manager.cookie)).status,
    403,
  );
  assert.equal(
    (
      await fetch(base + 'system/backups/' + id + '/download', {
        headers: { Cookie: manager.cookie },
      })
    ).status,
    403,
  );
});
test('administrator migration audit inventories live records without changing business data or exposing credentials', async () => {
  const before = (await req('data')).data;
  const audit = await req('system/readiness', 'POST', {});
  assert.equal(audit.status, 200);
  assert.equal(audit.data.mode, 'demo');
  assert(Array.isArray(audit.data.inventory));
  assert(audit.data.inventory.some((i) => i.table === 'daily_reports'));
  assert.equal(audit.data.restore_tested, false);
  assert(!JSON.stringify(audit.data).includes('password_hash'));
  const after = (await req('data')).data;
  assert.equal(after.tasks.length, before.tasks.length);
  assert.equal((await req('system/readiness', 'POST', {}, null)).status, 401);
  const manager = await req('login', 'POST', {
    email: 'manager@backup.test',
    password: 'Test-manager-password-123!',
  });
  assert.equal((await req('system/readiness', 'POST', {}, manager.cookie)).status, 403);
});
