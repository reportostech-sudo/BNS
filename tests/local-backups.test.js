import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep, basename } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { createLocalBackups, verifyLocalArchive } from '../local-backups.js';
import { createWriteGate } from '../write-gate.js';
async function fixture(t) {
  const base = resolve(tmpdir()),
    root = await mkdtemp(join(base, 'nirman-backup-test-'));
  t.after(async () => {
    assert(root.startsWith(base + sep) && basename(root).startsWith('nirman-backup-test-'));
    await rm(root, { recursive: true, force: true });
  });
  await mkdir(join(root, 'task-files'));
  await writeFile(join(root, 'task-files', 'photo.bin'), Buffer.from([1, 2, 3]));
  await writeFile(join(root, 'labour.json'), JSON.stringify({ workers: [{ name: 'Worker' }] }));
  await writeFile(join(root, '.env'), 'DO_NOT_INCLUDE');
  await writeFile(
    join(root, 'dashboard-layouts.json'),
    JSON.stringify([{ user_id: 'u', version: 1, widgets: [] }]),
  );
  const memory = {
    projects: [{ id: 'p' }],
    users: [{ id: 'u', password_hash: 'hashed-value' }],
    staff: [{ id: 'staff' }],
    procurement_rfqs: [{ id: 'rfq', project_id: 'p' }],
    procurement_quotations: [{ id: 'quote', rfq_id: 'rfq' }],
    procurement_sourcing_events: [{ id: 'award-event', rfq_id: 'rfq' }],
    client_progress_certificates: [{ id: 'ipc', project_id: 'p' }],
    client_progress_certificate_events: [{ id: 'ipc-event', certificate_id: 'ipc' }],
    sessions: [{ token: 'DO_NOT_INCLUDE' }],
  };
  return {
    root,
    memory,
    service: createLocalBackups({ root, memory, live: false, gate: createWriteGate() }),
  };
}
test('local recovery archives include runtime and evidence, exclude secrets/sessions and verify all files', async (t) => {
  const { service } = await fixture(t);
  const meta = await service.create();
  assert.equal(meta.integrity, 'Verified');
  assert.equal(meta.restore_tested, false);
  assert.equal((await service.status()).local_backups.length, 1);
  const { bytes } = await service.download(meta.id),
    archive = JSON.parse(gunzipSync(bytes));
  assert(archive.files.some((f) => f.path === 'data/task-files/photo.bin'));
  assert(archive.files.some((f) => f.path === 'data/labour.json'));
  assert(archive.files.some((f) => f.path === 'data/dashboard-layouts.json'));
  assert(!archive.files.some((f) => f.path.includes('.env')));
  const runtime = JSON.parse(
    Buffer.from(archive.files.find((f) => f.path === 'runtime-snapshot.json').data, 'base64'),
  );
  assert(runtime.staff.length);
  for (const table of [
    'procurement_rfqs',
    'procurement_quotations',
    'procurement_sourcing_events',
    'client_progress_certificates',
    'client_progress_certificate_events',
  ])
    assert.equal(runtime[table].length, 1, `${table} must survive recovery capture`);
  assert(!runtime.sessions);
  assert.equal((await service.verify(meta.id)).file_count, archive.files.length);
  archive.files[0].data = Buffer.from('tampered').toString('base64');
  await assert.rejects(verifyLocalArchive(gzipSync(JSON.stringify(archive))), /integrity/);
});
test('download rejects archive corruption and PostgreSQL mode does not create a misleading local database backup', async (t) => {
  const { service, root, memory } = await fixture(t);
  const meta = await service.create();
  await writeFile(join(root, 'backups', meta.id + '.nbackup.gz'), 'bad archive');
  await assert.rejects(service.download(meta.id), /checksum/);
  await assert.rejects(service.download('../outside'), /not found/);
  const pg = createLocalBackups({ root, memory, live: true, gate: createWriteGate() });
  assert.equal((await pg.status()).can_create_local, false);
  await assert.rejects(pg.create(), /only in demo/);
});
test('write gate waits for actual handler completion, blocks new mutations and resumes after capture', async () => {
  const gate = createWriteGate(),
    events = [];
  let release;
  const waiting = new Promise((r) => (release = r));
  const active = gate.wrap(async () => {
    await waiting;
    events.push('saved');
  })({ url: '/api/daily_reports', method: 'POST' }, {});
  const snapshot = gate.snapshot(async () => events.push('captured'));
  let code;
  await gate.wrap(async () => {
    throw Error('must not run');
  })({ url: '/api/tasks', method: 'POST' }, { writeHead: (value) => (code = value), end() {} });
  assert.equal(code, 503);
  release();
  await active;
  await snapshot;
  assert.deepEqual(events, ['saved', 'captured']);
  assert.equal(gate.busy, false);
  await assert.rejects(
    gate.snapshot(async () => {
      throw Error('failure');
    }),
    /failure/,
  );
  assert.equal(gate.busy, false);
});
