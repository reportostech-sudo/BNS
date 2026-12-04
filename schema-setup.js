import { readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
export async function applySchema(client, { directory = new URL('./db/', import.meta.url) } = {}) {
  const migrations = new URL('migrations/', directory),
    names = (await readdir(migrations))
      .filter((name) => /^\d{3}-[a-z0-9-]+\.sql$/.test(name))
      .sort();
  await client.query('BEGIN');
  try {
    await client.query('SELECT pg_advisory_xact_lock(729399)');
    await client.query(
      'CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY,sha256 text NOT NULL,applied_at timestamptz NOT NULL DEFAULT now())',
    );
    const applied = new Map(
      (await client.query('SELECT name,sha256 FROM schema_migrations')).rows.map((r) => [
        r.name,
        r.sha256,
      ]),
    );
    await client.query(await readFile(new URL('schema.sql', directory), 'utf8'));
    let count = 0;
    for (const name of names) {
      const sql = await readFile(new URL(name, migrations), 'utf8'),
        digest = createHash('sha256').update(sql).digest('hex');
      if (applied.has(name)) {
        if (applied.get(name) !== digest)
          throw Error('Previously applied migration changed: ' + name);
        continue;
      }
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations(name,sha256) VALUES($1,$2)', [
        name,
        digest,
      ]);
      count++;
    }
    await client.query('COMMIT');
    return { migrations: count, total: names.length };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}
