import { readFile, writeFile, rename } from 'node:fs/promises';
import { randomBytes, createHash } from 'node:crypto';
import pg from '../postgres.js';
import { hashPassword } from '../passwords.js';

// Operator recovery: no unauthenticated reset endpoint and no password in argv/logs.
const email = process.argv[2]?.trim().toLowerCase();
if (!email || !/^\S+@\S+\.\S+$/.test(email))
  throw Error('Usage: node --env-file=.env scripts/reset-password.js user@example.com');
const password = 'Nirman!' + randomBytes(24).toString('base64url');
const hash = await hashPassword(password);
if (process.env.DATABASE_URL) {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(
      'UPDATE users SET password_hash=$1,password_changed_at=now() WHERE lower(email)=$2 AND active=true RETURNING id',
      [hash, email],
    );
    if (result.rowCount !== 1)
      throw Error('Exactly one active account must match; no password changed.');
    await client.query('DELETE FROM auth_sessions WHERE user_id=$1', [result.rows[0].id]);
    await client.query(
      "INSERT INTO security_events(id,user_id,action,ip,user_agent) VALUES(gen_random_uuid(),$1,'operator_password_reset','local','Recovery command')",
      [result.rows[0].id],
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
} else {
  const path = new URL('../data/users.json', import.meta.url);
  const bytes = await readFile(path),
    saved = JSON.parse(bytes);
  const users = saved.users.filter((u) => u.email.toLowerCase() === email && u.active);
  if (users.length !== 1)
    throw Error('Exactly one active account must match; no password changed.');
  users[0].password_hash = hash;
  users[0].password_changed_at = new Date().toISOString();
  const current = await readFile(path);
  if (
    createHash('sha256').update(current).digest('hex') !==
    createHash('sha256').update(bytes).digest('hex')
  )
    throw Error('Accounts changed. Retry recovery.');
  const temp = new URL('../data/users-recovery.tmp', import.meta.url);
  await writeFile(temp, JSON.stringify(saved), { mode: 0o600 });
  await rename(temp, path);
  console.error('Restart the local demo server before using this password.');
}
console.log('Temporary password (shown once): ' + password);
console.error('Deliver privately to the account owner and have them change it in Profile.');
