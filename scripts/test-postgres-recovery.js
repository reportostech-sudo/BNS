import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile, mkdir, writeFile, readdir, lstat, mkdtemp, rm } from 'node:fs/promises';
import { resolve, join, relative, sep } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import { gzip, gunzip } from 'node:zlib';
import pg from '../postgres.js';
import { auditBusinessData } from '../data-readiness.js';
const bin =
    process.env.POSTGRES_BIN ||
    (process.platform === 'win32'
      ? 'C:/Program Files/PostgreSQL/18/bin'
      : '/usr/lib/postgresql/16/bin'),
  root = resolve('data/local-postgres'),
  directory = resolve('data/postgres-backups');
const zip = promisify(gzip),
  unzip = promisify(gunzip),
  mediaRoots = ['task-files', 'report-media'],
  mediaBase = resolve('data'),
  maxMediaFiles = 10_000,
  maxMediaBytes = 256 * 1024 * 1024;
const hash = (buffer) => createHash('sha256').update(buffer).digest('hex');
const safeMediaPath = (name) => {
  if (
    typeof name !== 'string' ||
    name.includes('\\') ||
    name.split('/').some((part) => !part || part === '.' || part === '..') ||
    !mediaRoots.includes(name.split('/')[0])
  )
    throw Error('Unsafe media archive path');
  return name;
};
const collectMedia = async () => {
  const files = [];
  let bytes = 0;
  const walk = async (folder) => {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      const absolute = join(folder, entry.name);
      if (entry.isSymbolicLink()) throw Error('Media archive refuses symbolic links');
      if (entry.isDirectory()) await walk(absolute);
      else if (entry.isFile()) {
        const status = await lstat(absolute);
        if (!status.isFile()) throw Error('Media changed while being archived');
        const data = await readFile(absolute),
          name = safeMediaPath(relative(mediaBase, absolute).split(sep).join('/'));
        bytes += data.length;
        if (files.length >= maxMediaFiles || bytes > maxMediaBytes)
          throw Error('Media archive safety limit exceeded');
        files.push({ name, size: data.length, sha256: hash(data), data: data.toString('base64') });
      }
    }
  };
  for (const rootName of mediaRoots) await walk(join(mediaBase, rootName));
  files.sort((a, b) => a.name.localeCompare(b.name));
  return { format: 'nirman-media-backup-v1', created_at: new Date().toISOString(), files, bytes };
};
const restoreAndVerifyMedia = async (archiveFile) => {
  const restoreRoot = await mkdtemp(join(tmpdir(), 'nirman-media-restore-'));
  try {
    const archive = JSON.parse((await unzip(await readFile(archiveFile))).toString('utf8'));
    if (archive.format !== 'nirman-media-backup-v1' || !Array.isArray(archive.files))
      throw Error('Unsupported media archive');
    let bytes = 0;
    for (const item of archive.files) {
      const name = safeMediaPath(item.name),
        data = Buffer.from(item.data, 'base64'),
        target = join(restoreRoot, ...name.split('/'));
      if (data.length !== item.size || hash(data) !== item.sha256)
        throw Error('Media archive checksum failed: ' + name);
      bytes += data.length;
      await mkdir(resolve(target, '..'), { recursive: true });
      await writeFile(target, data, { mode: 0o600 });
      const restored = await readFile(target);
      if (restored.length !== item.size || hash(restored) !== item.sha256)
        throw Error('Restored media checksum failed: ' + name);
    }
    if (bytes !== archive.bytes) throw Error('Media archive byte total differs');
    return { files: archive.files.length, bytes };
  } finally {
    assert.match(restoreRoot, /nirman-media-restore-[^/]+$/, 'Unsafe media cleanup');
    await rm(restoreRoot, { recursive: true, force: true });
  }
};
const credentials = JSON.parse(await readFile(join(root, 'credentials.json'), 'utf8')),
  config = {
    host: '127.0.0.1',
    port: 55432,
    user: 'nirman_cluster_admin',
    password: credentials.admin,
    database: 'postgres',
  };
const admin = new pg.Client(config);
await admin.connect();
await mkdir(directory, { recursive: true });
const id = randomUUID(),
  database = 'nirman_restore_' + id.replaceAll('-', ''),
  file = join(directory, id + '.dump'),
  mediaFile = join(directory, id + '.media.nbackup.gz');
const run = (name, args) => {
  const r = spawnSync(join(bin, name + (process.platform === 'win32' ? '.exe' : '')), args, {
    windowsHide: true,
    stdio: 'ignore',
    env: { ...process.env, PGPASSWORD: credentials.app },
  });
  if (r.error) throw r.error;
  if (r.status !== 0) throw Error(name + ' failed (exit ' + r.status + ').');
};
let created = false;
try {
  const source = new pg.Client({
    ...config,
    user: 'nirman_app',
    password: credentials.app,
    database: 'nirman_construction',
  });
  await source.connect();
  let tables,
    sourceData = {};
  try {
    await source.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const snapshot = (await source.query('SELECT pg_export_snapshot() AS id')).rows[0].id;
    tables = (
      await source.query(
        "SELECT table_name AS source_table FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' AND table_name NOT IN ('schema_migrations','local_migration_source')",
      )
    ).rows.map((r) => r.source_table);
    for (const t of tables) {
      if (!/^[a-z_]+$/.test(t)) throw Error('Invalid inventory table');
      sourceData[t] = (await source.query('SELECT * FROM "' + t + '"')).rows;
    }
    run('pg_dump', [
      '-h',
      '127.0.0.1',
      '-p',
      '55432',
      '-U',
      'nirman_app',
      '-d',
      'nirman_construction',
      '--snapshot=' + snapshot,
      '-Fc',
      '-f',
      file,
    ]);
    await source.query('COMMIT');
  } finally {
    await source.end();
  }
  await admin.query('CREATE DATABASE "' + database + '" OWNER nirman_app');
  created = true;
  run('pg_restore', [
    '-h',
    '127.0.0.1',
    '-p',
    '55432',
    '-U',
    'nirman_app',
    '-d',
    database,
    '--no-owner',
    '--no-privileges',
    '--exit-on-error',
    file,
  ]);
  const restored = new pg.Client({
    ...config,
    user: 'nirman_app',
    password: credentials.app,
    database,
  });
  await restored.connect();
  let targetData = {};
  try {
    for (const t of tables)
      targetData[t] = (await restored.query('SELECT * FROM "' + t + '"')).rows;
  } finally {
    await restored.end();
  }
  const inventory = tables.map((t) => ({
    table: t,
    source: sourceData[t].length,
    restored: targetData[t].length,
  }));
  if (inventory.some((r) => r.source !== r.restored)) throw Error('Restored inventory differs');
  const mediaArchive = await collectMedia();
  await writeFile(mediaFile, await zip(JSON.stringify(mediaArchive)), { mode: 0o600 });
  const restoredMedia = await restoreAndVerifyMedia(mediaFile);
  const before = auditBusinessData(sourceData, { mode: 'postgresql' }),
    after = auditBusinessData(targetData, { mode: 'postgresql' });
  if (
    after.summary.errors ||
    JSON.stringify(before.control_totals) !== JSON.stringify(after.control_totals)
  ) {
    const diagnostics = {
      database_restore_tested: false,
      archive: file,
      source_errors: before.summary.errors,
      restored_errors: after.summary.errors,
      control_totals_match:
        JSON.stringify(before.control_totals) === JSON.stringify(after.control_totals),
      source_issues: before.issues,
      restored_issues: after.issues,
      inventory,
    };
    const diagnosticFile = join(directory, id + '.failed.json');
    await writeFile(diagnosticFile, JSON.stringify(diagnostics, null, 2), { mode: 0o600 });
    console.error(
      JSON.stringify({
        source_errors: diagnostics.source_errors,
        restored_errors: diagnostics.restored_errors,
        control_totals_match: diagnostics.control_totals_match,
        diagnostics: diagnosticFile,
      }),
    );
    throw Error('Restored data validation failed; inspect the saved diagnostic report');
  }
  const result = {
    created_at: new Date().toISOString(),
    database_restore_tested: true,
    archive: file,
    inventory,
    control_totals_match: true,
    structural_errors: after.summary.errors,
    media_restoration_tested: true,
    media_archive: mediaFile,
    media_files: restoredMedia.files,
    media_bytes: restoredMedia.bytes,
  };
  await writeFile(join(directory, id + '.json'), JSON.stringify(result, null, 2), { mode: 0o600 });
  console.log(
    JSON.stringify({
      database_restore_tested: true,
      tables: tables.length,
      control_totals_match: true,
      archive: file,
      media_restoration_tested: true,
      media_files: restoredMedia.files,
      media_bytes: restoredMedia.bytes,
      media_archive: mediaFile,
    }),
  );
} finally {
  if (created) {
    assert.match(database, /^nirman_restore_[a-f0-9]{32}$/, 'Unsafe test database cleanup');
    await admin.query('DROP DATABASE "' + database + '"');
  }
  await admin.end();
}
