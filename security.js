import { createAuthThrottle } from './auth-throttle.js';
import { createClientIpResolver } from './client-ip.js';
import { randomUUID, randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
const fail = (message, status = 400) => {
  throw Object.assign(Error(message), { status });
};
const digest = (v) => createHash('sha256').update(v).digest('hex');
const safeUser = (u) => {
  const { password_hash, ...safe } = u;
  return safe;
};
const ipOf = createClientIpResolver();
const agentOf = (req) => String(req.headers['user-agent'] || 'Unknown client').slice(0, 300);
export function passwordPolicy(password) {
  if (typeof password !== 'string' || password.length < 12 || password.length > 128)
    fail('Use a password of 12–128 characters.');
  if (
    /^(.)\1+$/.test(password) ||
    [
      'password1234',
      'password12345',
      '123456789012',
      'administrator',
      'qwerty123456',
      'abcdefghijkl',
    ].includes(password.toLowerCase())
  )
    fail('Choose a less predictable password.');
}
export async function createSecurity({
  pool,
  memory,
  persistLocalUsers,
  hash,
  verify,
  now = () => Date.now(),
  idleMs = 30 * 60 * 1000,
  absoluteMs = 8 * 3600000,
  ephemeral = process.env.COMMERCE_EPHEMERAL === 'true',
}) {
  const sessions = new Map(),
    throttles = createAuthThrottle({ pool, now }),
    dummy = await hash(randomBytes(32).toString('hex'));
  let events = [],
    writes = Promise.resolve();
  if (!pool && !ephemeral) {
    try {
      events = JSON.parse(
        await readFile(new URL('./data/security-events.json', import.meta.url), 'utf8'),
      );
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
  }
  const stamp = () => new Date(now()).toISOString();
  async function event(userId, action, req) {
    const row = {
      id: randomUUID(),
      user_id: userId || null,
      action,
      ip: ipOf(req),
      user_agent: agentOf(req),
      created_at: stamp(),
    };
    if (pool)
      await pool.query(
        'INSERT INTO security_events(id,user_id,action,ip,user_agent,created_at) VALUES($1,$2,$3,$4,$5,$6)',
        Object.values(row),
      );
    else {
      events.push(row);
      events = events.slice(-2000);
      if (!ephemeral) {
        const json = JSON.stringify(events);
        const write = async () => {
          await mkdir(new URL('./data/', import.meta.url), { recursive: true });
          await writeFile(new URL('./data/security-events.tmp', import.meta.url), json);
          await rename(
            new URL('./data/security-events.tmp', import.meta.url),
            new URL('./data/security-events.json', import.meta.url),
          );
        };
        writes = writes.catch(() => {}).then(write);
        await writes;
      }
    }
  }
  const cookie = (res, value, maxAge = 28800) =>
    res.setHeader(
      'Set-Cookie',
      `session=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${process.env.COOKIE_SECURE === 'true' ? '; Secure' : ''}`,
    );
  const allSessions = async (userId) =>
    pool
      ? (await pool.query('SELECT * FROM auth_sessions WHERE user_id=$1', [userId])).rows
      : [...sessions.values()].filter((s) => s.user_id === userId);
  async function findUser(id) {
    return pool
      ? (await pool.query('SELECT * FROM users WHERE id=$1 AND active=true', [id])).rows[0]
      : memory.users.find((u) => u.id === id && u.active);
  }
  async function remove(id) {
    if (pool) await pool.query('DELETE FROM auth_sessions WHERE id=$1', [id]);
    else for (const [key, s] of sessions) if (s.id === id) sessions.delete(key);
  }
  async function revokeAll(userId, except) {
    if (pool)
      await pool.query(
        'DELETE FROM auth_sessions WHERE user_id=$1 AND ($2::uuid IS NULL OR id<>$2)',
        [userId, except || null],
      );
    else
      for (const [key, s] of sessions)
        if (s.user_id === userId && s.id !== except) sessions.delete(key);
  }
  async function resetUserPassword(actor, target, body, req) {
    passwordPolicy(body.new_password);
    if (body.new_password !== body.confirm_password) fail('New passwords do not match.');
    if (!target.active) fail('Activate this account before resetting its password.');
    if (await verify(body.new_password, target.password_hash))
      fail('Choose a different password from the current password.');
    const passwordHash = await hash(body.new_password),
      changedAt = stamp();
    if (pool) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const changed = await client.query(
          'UPDATE users SET password_hash=$1,password_changed_at=$2 WHERE id=$3 AND active=true AND password_hash=$4 RETURNING id',
          [passwordHash, changedAt, target.id, target.password_hash],
        );
        if (changed.rowCount !== 1) fail('Account credentials changed. Reload and try again.', 409);
        await client.query('DELETE FROM auth_sessions WHERE user_id=$1', [target.id]);
        await client.query(
          'INSERT INTO security_events(id,user_id,action,ip,user_agent,created_at) VALUES($1,$2,$3,$4,$5,$6)',
          [
            randomUUID(),
            target.id,
            `administrator_password_reset_by:${actor.id}`,
            ipOf(req),
            agentOf(req),
            changedAt,
          ],
        );
        await client.query(
          'INSERT INTO audit_log(user_id,action,entity,entity_id) VALUES($1,$2,$3,$4)',
          [actor.id, 'reset_password', 'users', target.id],
        );
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    } else {
      const previousHash = target.password_hash,
        previousChangedAt = target.password_changed_at;
      target.password_hash = passwordHash;
      target.password_changed_at = changedAt;
      try {
        await persistLocalUsers();
      } catch (error) {
        target.password_hash = previousHash;
        target.password_changed_at = previousChangedAt;
        throw error;
      }
      await revokeAll(target.id);
      await event(target.id, `administrator_password_reset_by:${actor.id}`, req);
    }
    return { ok: true, user_id: target.id, sessions_revoked: true };
  }
  async function saveProfile(userId, patch, expectedHash) {
    if (pool) {
      const keys = Object.keys(patch),
        params = [...Object.values(patch), userId];
      const condition = expectedHash ? ' AND password_hash=$' + params.push(expectedHash) : '';
      try {
        const saved = await pool.query(
          `UPDATE users SET ${keys.map((k, i) => k + '=$' + (i + 1)).join(',')} WHERE id=$${keys.length + 1}${condition} RETURNING id`,
          params,
        );
        if (saved.rowCount !== 1) fail('Account changed. Sign in again before retrying.', 409);
      } catch (e) {
        if (e.code === '23505') fail('That username or email is already in use.', 409);
        throw e;
      }
    } else {
      const user = memory.users.find((u) => u.id === userId);
      if (expectedHash && user.password_hash !== expectedHash)
        fail('Account changed. Sign in again before retrying.', 409);
      const old = { ...user };
      Object.assign(user, patch);
      try {
        await persistLocalUsers();
      } catch (e) {
        Object.assign(user, old);
        throw e;
      }
    }
  }
  async function reauthenticate(user, body, req) {
    await throttles.check('reauth:' + user.id + ':' + ipOf(req), 5);
    const found = await findUser(user.id);
    const current = found ? { ...found } : null;
    if (!current || !(await verify(String(body.current_password || ''), current.password_hash))) {
      await event(user.id, 'reauthentication_failed', req);
      fail('Current password is incorrect.', 403);
    }
    await throttles.clear('reauth:' + user.id + ':' + ipOf(req));
    return { ...current };
  }
  return {
    async resolve(req) {
      const raw = req.headers.cookie
        ?.split(';')
        .map((s) => s.trim())
        .find((s) => s.startsWith('session='))
        ?.slice(8);
      if (!raw || !/^[a-f0-9]{64}$/.test(raw)) return {};
      const key = digest(raw);
      const s = pool
        ? (await pool.query('SELECT * FROM auth_sessions WHERE token_hash=$1', [key])).rows[0]
        : sessions.get(key);
      if (!s) return {};
      if (
        new Date(s.expires_at).getTime() <= now() ||
        new Date(s.last_seen).getTime() + idleMs <= now()
      ) {
        await remove(s.id);
        return {};
      }
      const u = await findUser(s.user_id);
      if (!u || s.credential_version !== digest(u.password_hash)) {
        await remove(s.id);
        return {};
      }
      // Limit heartbeat writes while keeping idle expiry accurate to one minute.
      if (now() - new Date(s.last_seen).getTime() >= 60000) {
        s.last_seen = stamp();
        if (pool)
          await pool.query('UPDATE auth_sessions SET last_seen=$1 WHERE id=$2', [
            s.last_seen,
            s.id,
          ]);
      }
      return { user: safeUser(u), session: s };
    },
    checkCsrf(req, session) {
      if (['POST', 'PATCH', 'DELETE'].includes(req.method) && req.headers.origin) {
        const provided = String(req.headers['x-csrf-token'] || ''),
          expected = session.csrf_token;
        if (
          !/^[a-f0-9]{64}$/.test(provided) ||
          !timingSafeEqual(Buffer.from(provided), Buffer.from(expected))
        )
          fail('Security token expired. Reload the page and try again.', 403);
      }
    },
    async login(body, req, res) {
      const identifier = String(body.username || body.email || '')
        .trim()
        .toLowerCase();
      await throttles.check('login-ip:' + ipOf(req), 20);
      await throttles.check('login-account:' + digest(identifier), 10);
      const u = pool
        ? (
            await pool.query(
              'SELECT * FROM users WHERE (lower(email)=$1 OR lower(username)=$1) AND active=true',
              [identifier],
            )
          ).rows[0]
        : memory.users.find(
            (u) =>
              (u.email.toLowerCase() === identifier || u.username?.toLowerCase() === identifier) &&
              u.active,
          );
      const credentialHash = u?.password_hash || dummy;
      const valid = await verify(String(body.password || ''), credentialHash);
      if (!u || !valid) {
        await event(u?.id, 'login_failed', req);
        fail('Invalid username or password', 401);
      }
      await throttles.clear('login-account:' + digest(identifier));
      await throttles.clear('login-ip:' + ipOf(req));
      const token = randomBytes(32).toString('hex'),
        s = {
          id: randomUUID(),
          token_hash: digest(token),
          user_id: u.id,
          csrf_token: randomBytes(32).toString('hex'),
          credential_version: digest(credentialHash),
          created_at: stamp(),
          last_seen: stamp(),
          expires_at: new Date(now() + absoluteMs).toISOString(),
          ip: ipOf(req),
          user_agent: agentOf(req),
        };
      if (pool) {
        await pool.query('DELETE FROM auth_sessions WHERE expires_at<now()');
        const keys = Object.keys(s);
        await pool.query(
          `INSERT INTO auth_sessions(${keys.join(',')}) VALUES(${keys.map((_, i) => '$' + (i + 1)).join(',')})`,
          Object.values(s),
        );
      } else {
        for (const [key, old] of sessions)
          if (
            new Date(old.expires_at).getTime() <= now() ||
            new Date(old.last_seen).getTime() + idleMs <= now()
          )
            sessions.delete(key);
        sessions.set(s.token_hash, s);
      }
      const active = (await allSessions(u.id)).sort(
        (a, b) => new Date(a.created_at) - new Date(b.created_at),
      );
      for (const old of active.slice(0, -10)) await remove(old.id);
      cookie(res, token);
      await event(u.id, 'login_succeeded', req);
      return { user: safeUser(u), csrf_token: s.csrf_token };
    },
    async logout(user, session, req, res) {
      await remove(session.id);
      cookie(res, '', 0);
      await event(user.id, 'logout', req);
      return { ok: true };
    },
    async handle({ path, method, body, user, session, req, res }) {
      if (path === '/api/profile' && method === 'GET')
        return {
          user,
          session_policy: { idle_minutes: idleMs / 60000, absolute_hours: absoluteMs / 3600000 },
        };
      if (path === '/api/profile' && method === 'PATCH') {
        const name = String(body.name || '').trim(),
          email = String(body.email || '')
            .trim()
            .toLowerCase(),
          username = String(body.username || '')
            .trim()
            .toLowerCase(),
          phone = String(body.phone || '').trim(),
          job_title = String(body.job_title || '').trim();
        if (
          !name ||
          name.length > 100 ||
          !/^\S+@\S+\.\S+$/.test(email) ||
          email.length > 254 ||
          (username && !/^[a-z0-9][a-z0-9_.-]{2,39}$/.test(username)) ||
          phone.length > 40 ||
          job_title.length > 100
        )
          fail(
            'Enter a valid name, email and username (3–40 letters, numbers, dots, dashes or underscores).',
          );
        if (email !== user.email || username !== (user.username || ''))
          await reauthenticate(user, body, req);
        const users = pool
          ? (await pool.query('SELECT id,email,username FROM users WHERE id<>$1', [user.id])).rows
          : memory.users.filter((u) => u.id !== user.id);
        if (
          users.some(
            (u) =>
              u.email.toLowerCase() === email ||
              (username && u.username?.toLowerCase() === username),
          )
        )
          fail('That username or email is already in use.', 409);
        await saveProfile(user.id, { name, email, username: username || null, phone, job_title });
        if (email !== user.email || username !== (user.username || ''))
          await revokeAll(user.id, session.id);
        await event(user.id, 'profile_updated', req);
        return { user: safeUser(await findUser(user.id)) };
      }
      if (path === '/api/security/password' && method === 'POST') {
        const current = await reauthenticate(user, body, req);
        passwordPolicy(body.new_password);
        if (body.new_password !== body.confirm_password) fail('New passwords do not match.');
        if (await verify(body.new_password, current.password_hash))
          fail('Choose a different password from your current password.');
        await saveProfile(
          user.id,
          { password_hash: await hash(body.new_password), password_changed_at: stamp() },
          current.password_hash,
        );
        await revokeAll(user.id);
        cookie(res, '', 0);
        await event(user.id, 'password_changed_all_sessions_revoked', req);
        return { ok: true, signed_out: true };
      }
      if (path === '/api/security/sessions' && method === 'GET') {
        const all = await allSessions(user.id);
        return all
          .filter(
            (s) =>
              new Date(s.expires_at).getTime() > now() &&
              new Date(s.last_seen).getTime() + idleMs > now(),
          )
          .map((s) => ({
            id: s.id,
            current: s.id === session.id,
            created_at: s.created_at,
            last_seen: s.last_seen,
            expires_at: s.expires_at,
            ip: s.ip,
            user_agent: s.user_agent,
          }));
      }
      if (path === '/api/security/sessions/revoke' && method === 'POST') {
        const owned = (await allSessions(user.id)).find((s) => s.id === body.session_id);
        if (!owned) fail('Session not found', 404);
        await remove(owned.id);
        const signed_out = owned.id === session.id;
        if (signed_out) cookie(res, '', 0);
        await event(user.id, 'session_revoked', req);
        return { ok: true, signed_out };
      }
      if (path === '/api/security/logout-others' && method === 'POST') {
        await reauthenticate(user, body, req);
        await revokeAll(user.id, session.id);
        await event(user.id, 'other_sessions_revoked', req);
        return { ok: true };
      }
      if (path === '/api/security/logout-all' && method === 'POST') {
        await reauthenticate(user, body, req);
        await revokeAll(user.id);
        cookie(res, '', 0);
        await event(user.id, 'all_sessions_revoked', req);
        return { ok: true, signed_out: true };
      }
      if (path === '/api/security/events' && method === 'GET')
        return pool
          ? (
              await pool.query(
                'SELECT id,action,ip,user_agent,created_at FROM security_events WHERE user_id=$1 ORDER BY created_at DESC LIMIT 30',
                [user.id],
              )
            ).rows
          : events
              .filter((e) => e.user_id === user.id)
              .slice(-30)
              .reverse()
              .map(({ user_id, ...event }) => event);
      fail('Not found', 404);
    },
    resetUserPassword,
    revokeAll,
  };
}
