import { waitForServer } from './server-ready.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { scryptSync, randomBytes } from 'node:crypto';
import { createSecurity } from '../security.js';
let child;
const base = 'http://127.0.0.1:13095/api/',
  initial = 'Test-admin-password-123!';
async function req(path, method = 'GET', body, cookie, headers = {}) {
  const r = await fetch(base + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(cookie ? { Cookie: cookie } : {}),
      ...headers,
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return {
    status: r.status,
    data: await r.json(),
    cookie: r.headers.get('set-cookie')?.split(';')[0],
    headers: r.headers,
  };
}
const login = (password = initial, username = 'admin') =>
  req('login', 'POST', { username, password });
before(async () => {
  child = spawn(process.execPath, ['server.js'], {
    env: {
      ...process.env,
      PORT: '13095',
      DATABASE_URL: '',
      COMMERCE_EPHEMERAL: 'true',
      ADMIN_USERNAME: 'admin',
      ADMIN_EMAIL: 'admin@test.example',
      ADMIN_PASSWORD: initial,
    },
    stdio: 'pipe',
  });
  await waitForServer(child);
});
after(() => child?.kill());
test('profile edits exclude role injection and login changes require password reauthentication', async () => {
  const a = await login();
  const p = (await req('profile', 'GET', null, a.cookie)).data.user;
  assert.equal(
    (
      await req(
        'profile',
        'PATCH',
        { ...p, name: 'Updated Admin', phone: '9800000000', job_title: 'Director', role: 'hr' },
        a.cookie,
      )
    ).status,
    200,
  );
  const updated = (await req('session', 'GET', null, a.cookie)).data.user;
  assert.equal(updated.name, 'Updated Admin');
  assert.equal(updated.role, 'director');
  assert.equal(updated.phone, '9800000000');
  assert.equal(
    (await req('profile', 'PATCH', { ...p, email: 'new@test.example' }, a.cookie)).status,
    403,
  );
  const b = await login();
  assert.equal(
    (
      await req(
        'profile',
        'PATCH',
        { ...p, name: 'Updated Admin', email: 'new@test.example', current_password: initial },
        a.cookie,
      )
    ).status,
    200,
  );
  assert.equal((await req('data', 'GET', null, b.cookie)).status, 401);
  assert.equal((await req('data', 'GET', null, a.cookie)).status, 200);
});
test('browser mutations require CSRF token; plain form submissions are rejected', async () => {
  const a = await login(),
    s = (await req('session', 'GET', null, a.cookie)).data;
  const headers = { Origin: 'http://127.0.0.1:13095' };
  assert.equal((await req('logout', 'POST', {}, a.cookie, headers)).status, 403);
  assert.equal(
    (await req('logout', 'POST', {}, a.cookie, { ...headers, 'X-CSRF-Token': 'é'.repeat(64) }))
      .status,
    403,
  );
  assert.equal(
    (await req('logout', 'POST', {}, a.cookie, { ...headers, 'X-CSRF-Token': s.csrf_token }))
      .status,
    200,
  );
  const r = await fetch(base + 'login', {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    body: '{}',
  });
  assert.equal(r.status, 415);
});
test('session revocation is owned, logout others preserves current session, all devices logout revokes all', async () => {
  const a = await login(),
    b = await login();
  let sessions = (await req('security/sessions', 'GET', null, a.cookie)).data;
  assert(sessions.some((s) => s.current));
  assert(sessions.every((s) => !s.token_hash && !s.csrf_token));
  const other = sessions.find((s) => !s.current);
  assert.equal(
    (await req('security/sessions/revoke', 'POST', { session_id: other.id }, a.cookie)).status,
    200,
  );
  assert.equal(
    (await req('security/sessions/revoke', 'POST', { session_id: 'not-owned' }, a.cookie)).status,
    404,
  );
  await req('security/logout-others', 'POST', { current_password: initial }, a.cookie);
  assert.equal((await req('data', 'GET', null, b.cookie)).status, 401);
  assert.equal((await req('data', 'GET', null, a.cookie)).status, 200);
  const c = await login();
  assert.equal(
    (await req('security/logout-all', 'POST', { current_password: initial }, a.cookie)).status,
    200,
  );
  assert.equal((await req('data', 'GET', null, a.cookie)).status, 401);
  assert.equal((await req('data', 'GET', null, c.cookie)).status, 401);
});
test('password changes enforce policy, prevent reuse, log out all sessions and invalidate old password', async () => {
  const a = await login(),
    b = await login();
  assert.equal(
    (
      await req(
        'security/password',
        'POST',
        { current_password: initial, new_password: 'short', confirm_password: 'short' },
        a.cookie,
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await req(
        'security/password',
        'POST',
        { current_password: initial, new_password: initial, confirm_password: initial },
        a.cookie,
      )
    ).status,
    400,
  );
  const next = 'New-safe-passphrase-2026!';
  assert.equal(
    (
      await req(
        'security/password',
        'POST',
        { current_password: initial, new_password: next, confirm_password: next },
        a.cookie,
      )
    ).status,
    200,
  );
  assert.equal((await req('data', 'GET', null, a.cookie)).status, 401);
  assert.equal((await req('data', 'GET', null, b.cookie)).status, 401);
  assert.equal((await login()).status, 401);
  const c = await login(next);
  assert.equal(c.status, 200);
  const events = (await req('security/events', 'GET', null, c.cookie)).data;
  assert(events.some((e) => e.action === 'password_changed_all_sessions_revoked'));
  assert(!JSON.stringify(events).includes(next));
  assert.equal(c.headers.get('x-frame-options'), 'DENY');
  assert.equal(c.headers.get('referrer-policy'), 'same-origin');
});
test('inactivity and absolute session deadlines are enforced with a controlled clock', async () => {
  let time = Date.now();
  const hash = (p) => {
      const salt = randomBytes(16).toString('hex');
      return salt + ':' + scryptSync(p, salt, 64).toString('hex');
    },
    verify = (p, h) => {
      const [salt, key] = h.split(':');
      return scryptSync(p, salt, 64).toString('hex') === key;
    };
  const memory = {
    users: [
      {
        id: 'local-test',
        name: 'Test',
        email: 'clock@test.example',
        username: 'clock',
        active: true,
        role: 'director',
        password_hash: hash(initial),
      },
    ],
  };
  const security = await createSecurity({
    memory,
    persistLocalUsers: async () => {},
    hash,
    verify,
    now: () => time,
    idleMs: 120000,
    absoluteMs: 300000,
    ephemeral: true,
  });
  let cookie;
  const req = { headers: {}, socket: { remoteAddress: 'test' } },
    res = { setHeader: (k, v) => (cookie = v.split(';')[0]) };
  await security.login({ username: 'clock', password: initial }, req, res);
  const authenticated = { ...req, headers: { cookie } };
  assert((await security.resolve(authenticated)).user);
  time += 120001;
  assert(!(await security.resolve(authenticated)).user);
  await security.login({ username: 'clock', password: initial }, req, res);
  authenticated.headers.cookie = cookie;
  for (let i = 0; i < 4; i++) {
    time += 60001;
    assert((await security.resolve(authenticated)).user);
  }
  time += 60001;
  assert(!(await security.resolve(authenticated)).user);
});
test('one user cannot revoke another user’s session, and login throttling blocks repeated guesses', async () => {
  const admin = await login('New-safe-passphrase-2026!');
  const sessions = (await req('security/sessions', 'GET', null, admin.cookie)).data;
  assert.equal(
    (
      await req(
        'users',
        'POST',
        {
          name: 'Security Test',
          email: 'security-user@test.example',
          password: 'Secure-user-password-123!',
          role: 'site_supervisor',
          project_ids: [],
        },
        admin.cookie,
      )
    ).status,
    201,
  );
  const member = await req('login', 'POST', {
    email: 'security-user@test.example',
    password: 'Secure-user-password-123!',
  });
  assert.equal(
    (
      await req(
        'security/sessions/revoke',
        'POST',
        { session_id: sessions.find((s) => s.current).id },
        member.cookie,
      )
    ).status,
    404,
  );
  assert.equal((await req('data', 'GET', null, admin.cookie)).status, 200);
  for (let i = 0; i < 10; i++)
    assert.equal((await login('Wrong-password', 'missing-user')).status, 401);
  assert.equal((await login('Wrong-password', 'missing-user')).status, 429);
});
test('only one concurrent password change using the old password can succeed', async () => {
  const current = 'New-safe-passphrase-2026!',
    a = await login(current),
    b = await login(current);
  const results = await Promise.all(
    ['Concurrent-passphrase-A!', 'Concurrent-passphrase-B!'].map((p, i) =>
      req(
        'security/password',
        'POST',
        { current_password: current, new_password: p, confirm_password: p },
        i ? a.cookie : b.cookie,
      ),
    ),
  );
  assert.equal(results.filter((r) => r.status === 200).length, 1);
  assert(results.some((r) => [401, 403, 409].includes(r.status)));
  assert.equal((await req('data', 'GET', null, a.cookie)).status, 401);
  assert.equal((await req('data', 'GET', null, b.cookie)).status, 401);
});
