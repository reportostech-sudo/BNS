import { waitForServer } from './server-ready.js';
import { spawn } from 'node:child_process';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createProjectDocuments } from '../project-documents.js';
import { removeTaskFiles } from '../task-files.js';
process.env.COMMERCE_EPHEMERAL = 'true';
const p = randomUUID(),
  other = randomUUID(),
  stage = randomUUID(),
  memory = {
    projects: [{ id: p }, { id: other }],
    project_milestones: [{ id: stage, project_id: p }],
  },
  service = await createProjectDocuments({ memory }),
  manager = { id: randomUUID(), name: 'Project manager', role: 'project_manager' },
  viewer = {
    id: randomUUID(),
    name: 'Document viewer',
    role: 'engineer',
    permissions: ['view:documents'],
  };
const call = (opts) =>
    service.handle({ method: 'GET', user: manager, allowed: (id) => id === p, ...opts }),
  file = {
    name: 'foundation-drawing.pdf',
    data: Buffer.from('%PDF-1.4\n%%EOF').toString('base64'),
  },
  body = () => ({
    project_id: p,
    title: 'Foundation drawings',
    category: 'Drawing',
    reference: 'S-01',
    description: 'Use current approved drawing',
    milestone_id: stage,
    revision_label: 'Rev A',
    files: [file],
    submission_id: randomUUID(),
  });
after(async () => {
  await removeTaskFiles(memory.project_documents.flatMap((r) => r.versions));
});
test('upload stores scoped document metadata, file proof and safe list', async () => {
  const input = body(),
    made = await call({ method: 'POST', body: input });
  assert.equal(made.version, 1);
  assert.equal(made.versions[0].uploaded_by_name, manager.name);
  assert.equal(made.versions[0].approval_status, 'Unsubmitted');
  assert.equal(made.milestone_id, stage);
  assert(!JSON.stringify(made).includes('request_hash'));
  assert(!Object.hasOwn(made.versions[0], 'file'));
  assert.equal((await call({ method: 'POST', body: input })).replayed, true);
  const read = await service.file(made.versions[0].id, viewer, (id) => id === p);
  assert.equal(read.bytes.toString(), '%PDF-1.4\n%%EOF');
  assert.equal(read.meta.type, 'application/pdf');
  assert.equal((await call({ project_id: p })).records.length, 1);
  await assert.rejects(
    service.file(made.versions[0].id, viewer, () => false),
    (e) => e.status === 404,
  );
});
test('new revisions preserve old files, actor and metadata and detect stale or duplicate uploads', async () => {
  const made = await call({ method: 'POST', body: body() }),
    input = { revision_label: 'Rev B', version: 1, files: [file], submission_id: randomUUID() },
    next = await call({ method: 'PATCH', id: made.id, body: input });
  assert.equal(next.version, 2);
  assert.equal(next.versions.length, 2);
  assert.equal(next.versions[0].revision_label, 'Rev A');
  assert.equal(next.versions[1].approval_status, 'Unsubmitted');
  assert.equal(next.reference, 'S-01');
  assert.equal((await call({ method: 'PATCH', id: made.id, body: input })).replayed, true);
  await assert.rejects(
    call({ method: 'PATCH', id: made.id, body: { ...input, submission_id: randomUUID() } }),
    (e) => e.status === 409,
  );
  await assert.rejects(
    call({
      method: 'PATCH',
      id: made.id,
      body: { ...input, version: 2, submission_id: randomUUID() },
    }),
    (e) => e.status === 409,
  );
  const prior = await service.file(next.versions[0].id, manager, () => true);
  assert(prior.bytes.length);
});
test('document permissions, project membership, stage scope and file limits are enforced', async () => {
  await assert.rejects(
    call({ user: { id: randomUUID(), role: 'driver' } }),
    (e) => e.status === 403,
  );
  await assert.rejects(
    call({ method: 'POST', body: body(), user: viewer }),
    (e) => e.status === 403,
  );
  await assert.rejects(
    call({ method: 'POST', body: { ...body(), project_id: other } }),
    (e) => e.status === 403,
  );
  await assert.rejects(call({ project_id: other }), (e) => e.status === 403);
  const foreign = randomUUID();
  memory.project_milestones.push({ id: foreign, project_id: other });
  await assert.rejects(
    call({ method: 'POST', body: { ...body(), milestone_id: foreign } }),
    (e) => e.status === 400,
  );
  await assert.rejects(
    call({
      method: 'POST',
      body: {
        ...body(),
        files: [
          {
            name: 'bad.html',
            data: Buffer.from('<html>not an allowed file</html>').toString('base64'),
          },
        ],
      },
    }),
    (e) => e.status === 400,
  );
  await assert.rejects(
    call({ method: 'POST', body: { ...body(), files: [file, file] } }),
    (e) => e.status === 400,
  );
  await assert.rejects(
    call({
      method: 'POST',
      body: {
        ...body(),
        files: [{ ...file, data: Buffer.alloc(5 * 1024 * 1024 + 1).toString('base64') }],
      },
    }),
    (e) => e.status === 400,
  );
});
test('simultaneous uploads of one revision save a single version', async () => {
  const made = await call({ method: 'POST', body: body() }),
    input = { revision_label: 'Rev B', version: 1, files: [file], submission_id: randomUUID() },
    results = await Promise.all([
      call({ method: 'PATCH', id: made.id, body: input }),
      call({ method: 'PATCH', id: made.id, body: input }),
    ]);
  assert(results.some((r) => r.replayed));
  assert.equal(memory.project_documents.find((r) => r.id === made.id).versions.length, 2);
  const different = { ...input, revision_label: 'Rev C', version: 2 };
  await assert.rejects(
    call({ method: 'PATCH', id: made.id, body: different }),
    (e) => e.status === 409,
  );
});

test('document HTTP routes support authenticated inline preview and explicit download', async () => {
  const child = spawn(process.execPath, ['server.js'], {
    env: {
      ...process.env,
      PORT: '13244',
      DATABASE_URL: '',
      COMMERCE_EPHEMERAL: 'true',
      ADMIN_USERNAME: 'admin',
      ADMIN_EMAIL: 'docs@test.invalid',
      ADMIN_PASSWORD: 'Documents-test-password-123!',
    },
    stdio: 'pipe',
  });
  let uploaded;
  try {
    await waitForServer(child);
    const base = 'http://127.0.0.1:13244/',
      login = await fetch(base + 'api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'admin', password: 'Documents-test-password-123!' }),
      }),
      cookie = login.headers.get('set-cookie')?.split(';')[0];
    assert(cookie);
    const headers = { Cookie: cookie, 'Content-Type': 'application/json' },
      projects = await fetch(base + 'api/data', { headers }).then((r) => r.json()),
      r = await fetch(base + 'api/project-documents', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          ...body(),
          project_id: projects.projects[0].id,
          milestone_id: null,
        }),
      });
    assert.equal(r.status, 201);
    uploaded = await r.json();
    const url = base + 'api/project-document-files/' + uploaded.versions[0].id,
      preview = await fetch(url, { headers });
    assert.equal(preview.status, 200);
    assert.equal(preview.headers.get('content-type'), 'application/pdf');
    assert.match(preview.headers.get('content-disposition'), /^inline/);
    assert.equal(await preview.text(), '%PDF-1.4\n%%EOF');
    const download = await fetch(url + '?download=1', { headers });
    assert.match(download.headers.get('content-disposition'), /^attachment/);
    assert.equal((await fetch(url)).status, 401);
    assert.equal((await fetch(base + 'project-documents-ui.js')).status, 200);
  } finally {
    child.kill();
    if (uploaded) await removeTaskFiles(uploaded.versions.map((v) => ({ file: v.id + '.pdf' })));
  }
});
