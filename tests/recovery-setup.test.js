import test from 'node:test';
import assert from 'node:assert/strict';
import { applySchema } from '../schema-setup.js';
import { readdir, readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { runRecoveryDrill } from '../recovery-drill.js';
const hash = (b) => createHash('sha256').update(b).digest('hex');
test('schema setup applies all migrations, records checksums and commits', async () => {
  const calls = [];
  const result = await applySchema({
    query: async (sql, args) => {
      calls.push([sql, args]);
      return { rows: [] };
    },
  });
  const files = (await readdir(new URL('../db/migrations/', import.meta.url)))
    .filter((n) => /^\d{3}-[a-z0-9-]+\.sql$/.test(n))
    .sort();
  assert.equal(result.migrations, files.length);
  assert.equal(calls[0][0], 'BEGIN');
  assert.equal(calls.at(-1)[0], 'COMMIT');
  for (const file of files) {
    const awaitedSql = await readFile(new URL('../db/migrations/' + file, import.meta.url), 'utf8');
    assert(calls.some(([sql]) => sql === awaitedSql));
  }
  assert(files.some((f) => f.startsWith('037-')));
});
test('schema setup skips recorded migrations and rejects changed files', async () => {
  const names = (await readdir(new URL('../db/migrations/', import.meta.url))).filter((n) =>
    /^\d{3}-[a-z0-9-]+\.sql$/.test(n),
  );
  const rows = await Promise.all(
    names.map(async (name) => ({
      name,
      sha256: hash(await readFile(new URL('../db/migrations/' + name, import.meta.url))),
    })),
  );
  const calls = [];
  const client = {
    query: async (sql) => {
      calls.push(sql);
      return { rows: sql === 'SELECT name,sha256 FROM schema_migrations' ? rows : [] };
    },
  };
  assert.equal((await applySchema(client)).migrations, 0);
  rows[0].sha256 = 'changed';
  await assert.rejects(applySchema(client), /Previously applied migration changed/);
  assert.equal(calls.at(-1), 'ROLLBACK');
});
test('schema setup rolls back a failed migration', async () => {
  const calls = [];
  await assert.rejects(
    applySchema({
      query: async (sql) => {
        calls.push(sql);
        if (calls.length === 6) throw Error('migration failed');
        return { rows: [] };
      },
    }),
    /migration failed/,
  );
  assert.equal(calls.at(-1), 'ROLLBACK');
  assert(!calls.includes('COMMIT'));
});
function archive(extra = []) {
  const entries = [
    ['runtime-snapshot.json', JSON.stringify({ projects: [{ id: 'project' }], staff: [] })],
    ['data/task-files/photo.bin', 'evidence'],
    ...extra,
  ];
  return gzipSync(
    JSON.stringify({
      format: 'nirman-local-recovery-v1',
      files: entries.map(([path, data]) => {
        const bytes = Buffer.from(data);
        return { path, data: bytes.toString('base64'), size: bytes.length, sha256: hash(bytes) };
      }),
    }),
  );
}
test('recovery drill extracts and rechecks runtime and evidence in a new isolated folder', async (t) => {
  const parent = await mkdtemp(join(tmpdir(), 'nirman-drill-test-'));
  t.after(async () => {
    assert(resolve(parent).startsWith(resolve(tmpdir()) + sep));
    await rm(parent, { recursive: true, force: true });
  });
  const result = await runRecoveryDrill(archive(), { parent });
  assert(result.destination.startsWith(parent + sep));
  assert.equal(result.file_recovery_tested, true);
  assert.equal(result.application_restore_tested, false);
  assert.equal(result.database_restore_tested, false);
  assert.equal(
    await readFile(join(result.destination, 'data/task-files/photo.bin'), 'utf8'),
    'evidence',
  );
  assert.deepEqual(result.inventory, [
    { table: 'projects', count: 1 },
    { table: 'staff', count: 0 },
  ]);
});
test('recovery drill refuses unexpected and traversal paths before extracting', async () => {
  await assert.rejects(runRecoveryDrill(archive([['data/../../outside', 'bad']])));
  await assert.rejects(runRecoveryDrill(archive([['data/task-files/C:/outside', 'bad']])));
  await assert.rejects(runRecoveryDrill(archive([['data/task-files/./outside', 'bad']])));
  await assert.rejects(runRecoveryDrill(archive([['server.js', 'bad']])));
});
