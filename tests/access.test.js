import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { can, roleDefaults } from '../access.js';
let child, adminCookie;
const base = 'http://127.0.0.1:13098/api/';
async function req(path, method = 'GET', body, cookie = adminCookie) {
  const r = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return {
    status: r.status,
    data: await r.json(),
    cookie: r.headers.get('set-cookie')?.split(';')[0],
  };
}
before(async () => {
  child = spawn(process.execPath, ['server.js'], {
    env: {
      ...process.env,
      PORT: '13098',
      DATABASE_URL: '',
      COMMERCE_EPHEMERAL: 'true',
      ADMIN_EMAIL: 'admin@test.example',
      ADMIN_USERNAME: 'admin',
      ADMIN_PASSWORD: 'Test-admin-password-123!',
    },
    stdio: 'pipe',
  });
  await new Promise((resolve, reject) => {
    const ready = (chunk) => {
      if (String(chunk).includes('Nirman running')) {
        child.stdout.off('data', ready);
        resolve();
      }
    };
    child.stdout.on('data', ready);
    child.on('error', reject);
    child.on('exit', (code) => reject(Error('Server exited ' + code)));
  });
  const login = await req('login', 'POST', {
    username: 'admin',
    password: 'Test-admin-password-123!',
  });
  adminCookie = login.cookie;
});
after(() => child?.kill());
test('supervisor defaults exclude approvals and finance; explicit permissions replace defaults', () => {
  assert(can({ role: 'site_supervisor' }, 'create:daily_reports'));
  assert(!can({ role: 'site_supervisor' }, 'approve:daily_reports'));
  assert(!can({ role: 'site_supervisor' }, 'view:expenses'));
  assert(!can({ role: 'project_manager', permissions: [] }, 'approve:daily_reports'));
  assert(can({ role: 'project_manager' }, 'approve:daily_reports'));
});
test('create supervisor, enforce project scope, update permissions immediately and deactivate', async () => {
  const { data } = await req('data');
  const p = data.projects[0],
    other = data.projects[1];
  const input = {
    name: 'Test Supervisor',
    email: 'supervisor@test.example',
    password: 'Test-password-123!',
    role: 'site_supervisor',
    project_ids: [p.id],
    permissions: null,
  };
  const created = await req('users', 'POST', input);
  assert.equal(created.status, 201);
  assert(!('password_hash' in created.data));
  assert.deepEqual(created.data.effective_permissions, roleDefaults.site_supervisor);
  const login = await req('login', 'POST', { email: input.email, password: input.password });
  assert.equal(login.status, 200);
  const cookie = login.cookie;
  const scoped = await req('data', 'GET', null, cookie);
  assert.equal(scoped.data.projects.length, 1);
  assert.equal(scoped.data.projects[0].id, p.id);
  assert.equal(scoped.data.expenses.length, 0);
  const report = {
    project_id: p.id,
    report_date: '2026-10-23',
    activity: 'Supervisor work',
    quantity: 10,
    unit: 'm',
    workers: 5,
    weather: 'Clear',
  };
  const made = await req('daily_reports', 'POST', report, cookie);
  assert.equal(made.status, 201);
  assert.equal(
    (await req('daily_reports', 'POST', { ...report, project_id: other.id }, cookie)).status,
    403,
  );
  assert.equal(
    (await req('daily_reports/' + made.data.id, 'PATCH', { status: 'Approved' }, cookie)).status,
    403,
  );
  assert.equal((await req('users', 'GET', null, cookie)).status, 403);
  assert.equal(
    (
      await req(
        'users/' + created.data.id,
        'PATCH',
        { ...input, permissions: ['approve:daily_reports'] },
        cookie,
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await req('users/' + created.data.id, 'PATCH', {
        ...input,
        permissions: ['approve:daily_reports'],
      })
    ).status,
    200,
  );
  assert.equal((await req('daily_reports', 'POST', report, cookie)).status, 403);
  assert.equal(
    (await req('daily_reports/' + made.data.id, 'PATCH', { status: 'Approved' }, cookie)).status,
    403,
    'cannot approve own submission even with approval permission',
  );
  const pending = data.daily_reports.find((r) => r.project_id === p.id && r.status === 'Pending');
  assert.equal(
    (await req('daily_reports/' + pending.id, 'PATCH', { status: 'Approved' }, cookie)).status,
    200,
  );
  assert.equal(
    (await req('users/' + created.data.id, 'PATCH', { ...input, active: false })).status,
    200,
  );
  assert.equal((await req('data', 'GET', null, cookie)).status, 401);
});
test('manager assignment validates before write and duplicate email is rejected', async () => {
  const input = {
    name: 'Test Manager',
    email: 'manager@test.example',
    password: 'Test-password-123!',
    role: 'project_manager',
    project_ids: ['missing'],
    permissions: null,
  };
  assert.equal((await req('users', 'POST', input)).status, 400);
  assert(!(await req('users')).data.some((u) => u.email === input.email));
  const { data } = await req('data');
  input.project_ids = [data.projects[1].id];
  assert.equal((await req('users', 'POST', input)).status, 201);
  assert.equal((await req('users', 'POST', input)).status, 409);
  assert.equal(
    (
      await req('users', 'POST', {
        ...input,
        email: 'bad-permission@test.example',
        permissions: ['unknown'],
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await req('users', 'POST', {
        ...input,
        email: 'finance@test.example',
        permissions: ['approve:expenses'],
      })
    ).status,
    400,
  );
  const login = await req('login', 'POST', { email: input.email, password: input.password });
  const scoped = await req('data', 'GET', null, login.cookie);
  assert.equal(scoped.data.projects.length, 1);
  assert(scoped.data.expenses.length > 0);
});
