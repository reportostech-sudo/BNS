import { waitForServer } from './server-ready.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
let child;
const base = 'http://127.0.0.1:13096/api/';
async function req(path, method = 'GET', body, cookie) {
  const r = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: r.status, data: await r.json(), cookie: r.headers.get('set-cookie') };
}
before(async () => {
  child = spawn(process.execPath, ['server.js'], {
    env: {
      ...process.env,
      PORT: '13096',
      DATABASE_URL: '',
      COMMERCE_EPHEMERAL: 'true',
      ADMIN_USERNAME: 'admin',
      ADMIN_EMAIL: 'admin@test.example',
      ADMIN_PASSWORD: 'Test-admin-password-123!',
    },
    stdio: 'pipe',
  });
  await waitForServer(child);
});
after(() => child?.kill());
test('anonymous visitors cannot access project, financial or account data', async () => {
  assert.equal((await req('session')).data.user, null);
  for (const path of ['data', 'commerce', 'users', 'settings'])
    assert.equal((await req(path)).status, 401);
  assert.equal((await req('data', 'GET', null, 'session=forged')).status, 401);
});
test('username and email login work, passwords stay hidden, logout invalidates the session', async () => {
  assert.equal((await req('login', 'POST', { username: 'admin', password: 'wrong' })).status, 401);
  const login = await req('login', 'POST', {
    username: 'admin',
    password: 'Test-admin-password-123!',
  });
  assert.equal(login.status, 200);
  assert(!('password_hash' in login.data.user));
  assert.match(login.cookie, /HttpOnly/);
  assert.match(login.cookie, /SameSite=Strict/);
  const cookie = login.cookie.split(';')[0];
  assert.equal((await req('data', 'GET', null, cookie)).status, 200);
  assert.equal((await req('logout', 'POST', {}, cookie)).status, 200);
  assert.equal((await req('data', 'GET', null, cookie)).status, 401);
  assert.equal((await req('session', 'GET', null, cookie)).data.user, null);
  assert.equal(
    (
      await req('login', 'POST', {
        email: 'admin@test.example',
        password: 'Test-admin-password-123!',
      })
    ).status,
    200,
  );
});
