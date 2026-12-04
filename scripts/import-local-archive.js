import { readFile, writeFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import pg from '../postgres.js';
import { verifyLocalArchive } from '../local-backups.js';
import { auditBusinessData } from '../data-readiness.js';
const archivePath = process.argv[2];
if (!archivePath || !process.env.DATABASE_URL)
  throw Error('Supply a recovery archive and DATABASE_URL');
const bytes = await readFile(archivePath);
await verifyLocalArchive(bytes);
const archive = JSON.parse(gunzipSync(bytes));
const source = JSON.parse(
  Buffer.from(archive.files.find((f) => f.path === 'runtime-snapshot.json').data, 'base64'),
);
const audit = auditBusinessData(source, { mode: 'staging' });
await writeFile('data/migration-source-audit.json', JSON.stringify(audit, null, 2));
if (audit.summary.errors)
  throw Error(
    'Source has ' +
      audit.summary.errors +
      ' structural errors. See data/migration-source-audit.json. No database rows were imported.',
  );
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  await client.query('BEGIN');
  await client.query('SELECT pg_advisory_xact_lock(729398)');
  const columns = (
    await client.query(
      "SELECT table_name,column_name,udt_name FROM information_schema.columns WHERE table_schema='public'",
    )
  ).rows;
  const schema = new Map();
  for (const c of columns) {
    if (!schema.has(c.table_name)) schema.set(c.table_name, new Map());
    schema.get(c.table_name).set(c.column_name, c.udt_name);
  }
  const tables = Object.keys(source).filter((t) => schema.has(t)),
    remaining = new Set(tables),
    ordered = [];
  const fks = (
    await client.query(
      "SELECT child.relname AS child,parent.relname AS parent FROM pg_constraint c JOIN pg_class child ON child.oid=c.conrelid JOIN pg_class parent ON parent.oid=c.confrelid WHERE c.contype='f' AND c.connamespace='public'::regnamespace",
    )
  ).rows;
  while (remaining.size) {
    const ready = [...remaining].filter(
      (t) => !fks.some((f) => f.child === t && f.parent !== t && remaining.has(f.parent)),
    );
    if (!ready.length) throw Error('Cyclic table dependency requires an explicit migration plan');
    for (const t of ready) {
      ordered.push(t);
      remaining.delete(t);
    }
  }
  for (const t of tables)
    if (Number((await client.query('SELECT count(*) AS n FROM "' + t + '"')).rows[0].n))
      throw Error('Import target is not empty: ' + t);
  await client.query(
    'CREATE TABLE IF NOT EXISTS local_migration_source (source_table text NOT NULL,source_id text NOT NULL,payload jsonb NOT NULL,PRIMARY KEY(source_table,source_id))',
  );
  const inventory = [],
    extras = [];
  for (const table of ordered) {
    const columnMap = schema.get(table),
      pending = [...source[table]],
      inserted = new Set();
    let count = 0;
    while (pending.length) {
      let progressed = false;
      for (let i = 0; i < pending.length;) {
        const row = pending[i];
        if (table === 'cost_codes' && row.parent_id && !inserted.has(row.parent_id)) {
          i++;
          continue;
        }
        const keys = Object.keys(row).filter((k) => columnMap.has(k) && row[k] !== undefined);
        const unknown = Object.keys(row).filter((k) => !columnMap.has(k));
        if (unknown.length) extras.push({ table, id: row.id || '', fields: unknown });
        const values = keys.map((k) =>
          ['json', 'jsonb'].includes(columnMap.get(k)) && row[k] !== null
            ? JSON.stringify(row[k])
            : row[k],
        );
        await client.query(
          'INSERT INTO "' +
            table +
            '" (' +
            keys.map((k) => '"' + k + '"').join(',') +
            ') VALUES (' +
            keys.map((_, i) => '$' + (i + 1)).join(',') +
            ')',
          values,
        );
        await client.query('INSERT INTO local_migration_source VALUES($1,$2,$3)', [
          table,
          String(
            row.id ||
              (table === 'user_dashboard_layouts'
                ? row.user_id
                : row.user_id + ':' + row.project_id),
          ),
          JSON.stringify(row),
        ]);
        inserted.add(row.id);
        pending.splice(i, 1);
        count++;
        progressed = true;
      }
      if (!progressed) throw Error('Unresolved row dependency in ' + table);
    }
    const actual = Number(
      (await client.query('SELECT count(*) AS n FROM "' + table + '"')).rows[0].n,
    );
    if (actual !== source[table].length) throw Error('Count mismatch: ' + table);
    inventory.push({ table, source: count, imported: actual });
  }
  const branding = archive.files.find((f) => f.path === 'data/branding.json');
  if (branding)
    await client.query(
      'INSERT INTO company_settings(id,settings) VALUES(1,$1) ON CONFLICT(id) DO UPDATE SET settings=excluded.settings',
      [Buffer.from(branding.data, 'base64').toString()],
    );
  const target = {};
  for (const t of tables) target[t] = (await client.query('SELECT * FROM "' + t + '"')).rows;
  const targetAudit = auditBusinessData(target, { mode: 'postgresql' });
  if (targetAudit.summary.errors) throw Error('Imported records failed structural checks');
  if (JSON.stringify(audit.control_totals) !== JSON.stringify(targetAudit.control_totals))
    throw Error('Financial control totals differ');
  await client.query('COMMIT');
  const report = {
    created_at: new Date().toISOString(),
    archive_sha256: createHash('sha256').update(bytes).digest('hex'),
    inventory,
    control_totals: targetAudit.control_totals,
    extra_fields_archived: extras,
    source_errors: audit.summary.errors,
    target_errors: targetAudit.summary.errors,
    application_acceptance_tested: false,
  };
  await writeFile('data/postgres-import-report.json', JSON.stringify(report, null, 2));
  console.log(
    JSON.stringify({
      imported_tables: inventory.length,
      imported_records: inventory.reduce((n, t) => n + t.imported, 0),
      control_totals_match: true,
      report: 'data/postgres-import-report.json',
    }),
  );
} catch (error) {
  await client.query('ROLLBACK');
  console.error('Import rolled back. ' + error.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
