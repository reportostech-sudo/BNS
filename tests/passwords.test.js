import test from 'node:test';
import assert from 'node:assert/strict';
import { scryptSync } from 'node:crypto';
import { hashPassword, verifyPassword } from '../passwords.js';
import { createSecurity } from '../security.js';

test('asynchronous password hashing preserves existing account compatibility', async () => {
  const salt = 'ab'.repeat(16),
    password = 'A-safe-passphrase-123!';
  const legacy = salt + ':' + scryptSync(password, salt, 64).toString('hex');
  assert(await verifyPassword(password, legacy));
  assert(await verifyPassword(password, await hashPassword(password)));
  assert(!(await verifyPassword('Wrong password', legacy)));
  assert(!(await verifyPassword('x'.repeat(1000), legacy)));
  for (const malformed of [null, '', 'salt:key', legacy + ':extra'])
    assert(!(await verifyPassword(password, malformed)));
});

test('a login overlapping a password change cannot acquire a session for the new credential', async () => {
  const oldPassword = 'Old-password-for-race!',
    newPassword = 'New-password-for-race!';
  const user = {
    id: 'test-user',
    role: 'director',
    username: 'race',
    email: 'race@test.invalid',
    active: true,
    password_hash: await hashPassword(oldPassword),
  };
  let release, entered;
  const verifying = new Promise((resolve) => {
    entered = resolve;
  });
  const security = await createSecurity({
    memory: { users: [user] },
    hash: hashPassword,
    verify: async (password, hash) => {
      entered();
      await new Promise((resolve) => {
        release = resolve;
      });
      return verifyPassword(password, hash);
    },
    ephemeral: true,
    persistLocalUsers: async () => {},
  });
  let cookie;
  const request = { headers: {}, socket: { remoteAddress: '127.0.0.1' } };
  const pending = security.login({ username: 'race', password: oldPassword }, request, {
    setHeader: (key, value) => {
      cookie = value.split(';')[0];
    },
  });
  await verifying;
  user.password_hash = await hashPassword(newPassword);
  release();
  await pending;
  assert.equal((await security.resolve({ ...request, headers: { cookie } })).user, undefined);
});

test('administrator password reset changes credentials, revokes sessions and records an event', async () => {
  const oldPassword = 'Member-old-password-123!',
    newPassword = 'Member-new-password-456!',
    target = {
      id: 'member-user',
      role: 'engineer',
      username: 'member',
      email: 'member@test.invalid',
      active: true,
      password_hash: await hashPassword(oldPassword),
    },
    actor = { id: 'director-user', role: 'director' },
    memory = { users: [target] };
  let persisted = 0,
    cookie;
  const security = await createSecurity({
    memory,
    hash: hashPassword,
    verify: verifyPassword,
    ephemeral: true,
    persistLocalUsers: async () => persisted++,
  });
  const request = { headers: { 'user-agent': 'Reset test' }, socket: { remoteAddress: 'test' } };
  await security.login({ username: 'member', password: oldPassword }, request, {
    setHeader: (key, value) => {
      cookie = value.split(';')[0];
    },
  });
  const authenticated = { ...request, headers: { ...request.headers, cookie } };
  assert((await security.resolve(authenticated)).user);
  await assert.rejects(
    security.resetUserPassword(
      actor,
      target,
      { new_password: 'short', confirm_password: 'short' },
      request,
    ),
    /12–128/,
  );
  await security.resetUserPassword(
    actor,
    target,
    { new_password: newPassword, confirm_password: newPassword },
    request,
  );
  assert.equal(persisted, 1);
  assert(!(await verifyPassword(oldPassword, target.password_hash)));
  assert(await verifyPassword(newPassword, target.password_hash));
  assert.equal((await security.resolve(authenticated)).user, undefined);
  cookie = '';
  await assert.rejects(
    security.login({ username: 'member', password: oldPassword }, request, {
      setHeader: () => {},
    }),
    /Invalid username or password/,
  );
  await security.login({ username: 'member', password: newPassword }, request, {
    setHeader: (key, value) => {
      cookie = value.split(';')[0];
    },
  });
  const resolved = await security.resolve({
    ...request,
    headers: { ...request.headers, cookie },
  });
  const events = await security.handle({
    path: '/api/security/events',
    method: 'GET',
    user: resolved.user,
    session: resolved.session,
    req: request,
  });
  assert(events.some((event) => event.action === 'administrator_password_reset_by:director-user'));
});
