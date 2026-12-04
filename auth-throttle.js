import { createHash } from 'node:crypto';

export function createAuthThrottle({ pool, now = () => Date.now() }) {
  let checks = 0;
  const entries = new Map(),
    windowMs = 15 * 60 * 1000;
  const keyHash = (key) => createHash('sha256').update(key).digest('hex');
  return {
    async check(key, max = 10) {
      let count;
      if (pool) {
        if (++checks % 128 === 0)
          await pool.query(
            'DELETE FROM auth_throttles WHERE key_hash IN (SELECT key_hash FROM auth_throttles WHERE expires_at<=now() LIMIT 1000)',
          );
        const result = await pool.query(
          `
          INSERT INTO auth_throttles(key_hash, attempts, expires_at)
          VALUES($1, 1, now() + interval '15 minutes')
          ON CONFLICT(key_hash) DO UPDATE SET
            attempts=CASE WHEN auth_throttles.expires_at<=now() THEN 1 ELSE auth_throttles.attempts+1 END,
            expires_at=CASE WHEN auth_throttles.expires_at<=now() THEN now()+interval '15 minutes' ELSE auth_throttles.expires_at END
          RETURNING attempts`,
          [keyHash(key)],
        );
        count = result.rows[0].attempts;
      } else {
        for (const [k, value] of entries) if (value.until <= now()) entries.delete(k);
        if (!entries.has(key) && entries.size >= 10000)
          throw Object.assign(Error('Please try again later.'), { status: 429 });
        const entry = entries.get(key) || { count: 0, until: now() + windowMs };
        entries.set(key, entry);
        count = ++entry.count;
      }
      if (count > max)
        throw Object.assign(Error('Too many attempts. Try again in 15 minutes.'), { status: 429 });
    },
    async clear(key) {
      if (pool) await pool.query('DELETE FROM auth_throttles WHERE key_hash=$1', [keyHash(key)]);
      else entries.delete(key);
    },
  };
}
