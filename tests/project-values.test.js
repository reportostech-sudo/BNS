import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { projectForUser, roleDefaults } from '../access.js';
let child, adminCookie;
const base = 'http://127.0.0.1:13093/api/';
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
      PORT: '13093',
      DATABASE_URL: '',
      COMMERCE_EPHEMERAL: 'true',
      ADMIN_USERNAME: 'admin',
      ADMIN_EMAIL: 'admin@test.example',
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
  adminCookie = (
    await req('login', 'POST', { username: 'admin', password: 'Test-admin-password-123!' })
  ).cookie;
});
after(() => child?.kill());
test('project values are opt-in and redaction does not alter source records', () => {
  const p = { id: 'example', budget: 100000, spent: 1000, progress: 50 };
  assert(!roleDefaults.project_manager.includes('view:project_values'));
  const safe = projectForUser({ role: 'site_supervisor' }, p);
  assert(!('budget' in safe));
  assert(!('spent' in safe));
  assert.equal(p.budget, 100000);
  assert.equal(projectForUser({ role: 'director' }, p).budget, 100000);
  assert.equal(
    projectForUser({ role: 'project_manager', permissions: ['view:project_values'] }, p).budget,
    100000,
  );
});
test('admin can grant and revoke contract visibility for a manager without changing project assignments', async () => {
  const ps = (await req('data')).data.projects,
    baseUser = {
      name: 'Restricted Manager',
      email: 'value-manager@test.example',
      password: 'Manager-password-123!',
      role: 'project_manager',
      project_ids: [ps[0].id, ps[1].id],
      permissions: null,
    };
  const created = await req('users', 'POST', baseUser);
  assert.equal(created.status, 201);
  const cookie = (
    await req('login', 'POST', { email: baseUser.email, password: baseUser.password })
  ).cookie;
  let result = (await req('data', 'GET', null, cookie)).data;
  assert.equal(result.projects.length, 2);
  assert(result.projects.every((p) => !Object.hasOwn(p, 'budget')));
  assert(
    result.projects.every((p) => Object.hasOwn(p, 'spent')),
    'expense visibility remains a separate permission',
  );
  const enabled = {
    ...baseUser,
    permissions: [...roleDefaults.project_manager, 'view:project_values'],
  };
  assert.equal((await req('users/' + created.data.id, 'PATCH', enabled)).status, 200);
  result = (await req('data', 'GET', null, cookie)).data;
  assert.equal(Number(result.projects.find((p) => p.id === ps[0].id).budget), Number(ps[0].budget));
  assert.equal(
    result.projects.reduce((s, p) => s + Number(p.budget), 0),
    Number(ps[0].budget) + Number(ps[1].budget),
  );
  assert.equal(
    (
      await req('users/' + created.data.id, 'PATCH', {
        ...baseUser,
        permissions: roleDefaults.project_manager,
      })
    ).status,
    200,
  );
  result = (await req('data', 'GET', null, cookie)).data;
  assert(result.projects.every((p) => !Object.hasOwn(p, 'budget')));
  assert.equal(
    (await req('users/' + created.data.id, 'PATCH', enabled, cookie)).status,
    403,
    'manager cannot grant themselves project value access',
  );
  assert((await req('data')).data.projects.every((p) => Object.hasOwn(p, 'budget')));
});
