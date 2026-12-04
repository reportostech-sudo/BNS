import { waitForServer } from './server-ready.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
let child, adminCookie, reporterCookie, managerCookie, projectId, otherId, reporterId;
const base = 'http://127.0.0.1:13092/api/';
async function req(path, method = 'GET', body, cookie = adminCookie) {
  const r = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return {
    status: r.status,
    data: await r.json(),
    cookie: r.headers.get('set-cookie')?.split(';')[0],
  };
}
before(async () => {
  child = spawn(process.execPath, ['server.js'], {
    env: {
      ...process.env,
      PORT: '13092',
      DATABASE_URL: '',
      COMMERCE_EPHEMERAL: 'true',
      ADMIN_USERNAME: 'admin',
      ADMIN_EMAIL: 'admin@test.example',
      ADMIN_PASSWORD: 'Test-admin-password-123!',
    },
    stdio: 'pipe',
  });
  await waitForServer(child);
  adminCookie = (
    await req('login', 'POST', { username: 'admin', password: 'Test-admin-password-123!' })
  ).cookie;
  const ps = (await req('data')).data.projects;
  projectId = ps[0].id;
  otherId = ps[1].id;
  reporterId = (
    await req('users', 'POST', {
      name: 'Site Reporter',
      email: 'reporter@test.example',
      password: 'Reporter-password-123!',
      role: 'site_supervisor',
      project_ids: [projectId],
    })
  ).data.id;
  await req('users', 'POST', {
    name: 'Project Manager',
    email: 'report-manager@test.example',
    password: 'Manager-password-123!',
    role: 'project_manager',
    project_ids: [projectId],
  });
  reporterCookie = (
    await req('login', 'POST', {
      email: 'reporter@test.example',
      password: 'Reporter-password-123!',
    })
  ).cookie;
  managerCookie = (
    await req('login', 'POST', {
      email: 'report-manager@test.example',
      password: 'Manager-password-123!',
    })
  ).cookie;
});
after(() => child?.kill());
const report = () => ({
  project_id: projectId,
  report_date: '2026-10-23',
  activity: 'Road compaction',
  quantity: 100,
  unit: 'm',
  workers: 12,
  weather: 'Clear',
  notes: 'Section A completed',
});
test('report details preserve submission, edit and approval identities and timestamps', async () => {
  const created = await req(
    'daily_reports',
    'POST',
    { ...report(), submitted_by: 'forged' },
    reporterCookie,
  );
  assert.equal(created.status, 201);
  assert.equal(created.data.submitted_by, reporterId);
  let detail = (await req('daily_reports/' + created.data.id, 'GET', null, managerCookie)).data;
  assert.equal(detail.report.submitted_by_name, 'Site Reporter');
  assert.equal(detail.history[0].action, 'Submitted');
  assert.equal(detail.history[0].actor_role, 'site_supervisor');
  assert(Number.isFinite(Date.parse(detail.report.created_at)));
  assert.equal(detail.can_review, true);
  assert.equal(
    (
      await req(
        'daily_reports/' + created.data.id + '/content',
        'PATCH',
        { ...report(), quantity: 120, notes: 'Section A and B completed', version: 1 },
        reporterCookie,
      )
    ).status,
    200,
  );
  detail = (await req('daily_reports/' + created.data.id)).data;
  assert.equal(detail.report.updated_by_name, 'Site Reporter');
  assert.equal(detail.history[1].changes.quantity.after, 120);
  assert.equal(detail.report.version, 2);
  assert.equal(
    (
      await req(
        'daily_reports/' + created.data.id,
        'PATCH',
        { status: 'Approved', version: 2 },
        managerCookie,
      )
    ).status,
    200,
  );
  detail = (await req('daily_reports/' + created.data.id)).data;
  assert.equal(detail.report.reviewed_by_name, 'Project Manager');
  assert(Number.isFinite(Date.parse(detail.report.reviewed_at)));
  assert.deepEqual(
    detail.history.map((h) => h.action),
    ['Submitted', 'Updated', 'Approved'],
  );
  assert.equal(detail.can_edit, false);
  assert.equal(
    (
      await req(
        'daily_reports/' + created.data.id + '/content',
        'PATCH',
        { ...report(), version: 3 },
        reporterCookie,
      )
    ).status,
    409,
  );
  assert(!JSON.stringify(detail).includes('password_hash'));
  assert(!JSON.stringify(detail).includes('reporter@test.example'));
});
test('project scope, editing ownership, self-review and stale revisions are enforced', async () => {
  const c = await req('daily_reports', 'POST', report(), reporterCookie),
    id = c.data.id;
  assert.equal(
    (await req('daily_reports/' + id, 'PATCH', { status: 'Approved' }, reporterCookie)).status,
    403,
  );
  const edit = { ...report(), notes: 'Changed notes', version: 1 };
  assert.equal(
    (await req('daily_reports/' + id + '/content', 'PATCH', edit, managerCookie)).status,
    200,
  );
  assert.equal(
    (await req('daily_reports/' + id + '/content', 'PATCH', edit, reporterCookie)).status,
    409,
  );
  assert.equal(
    (await req('daily_reports/' + id, 'PATCH', { status: 'Approved', version: 2 }, managerCookie))
      .status,
    403,
    'latest editor cannot review their own changes',
  );
  assert.equal(
    (await req('daily_reports/' + id, 'PATCH', { status: 'Approved', version: 2 })).status,
    200,
  );
  const other = await req('daily_reports', 'POST', { ...report(), project_id: otherId });
  assert.equal(
    (await req('daily_reports/' + other.data.id, 'GET', null, managerCookie)).status,
    404,
  );
  assert.equal(
    (await req('daily_reports/' + other.data.id + '/content', 'PATCH', edit, reporterCookie))
      .status,
    404,
  );
});
test('simultaneous review produces one decision and one audit entry', async () => {
  const c = await req('daily_reports', 'POST', report(), reporterCookie);
  const results = await Promise.all([
    req('daily_reports/' + c.data.id, 'PATCH', { status: 'Approved', version: 1 }, managerCookie),
    req('daily_reports/' + c.data.id, 'PATCH', { status: 'Rejected', version: 1 }),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  const detail = (await req('daily_reports/' + c.data.id)).data;
  assert.equal(detail.history.filter((h) => ['Approved', 'Rejected'].includes(h.action)).length, 1);
});

test('reports allow notes without measured quantities and require units only for quantities', async () => {
  const input = report();
  delete input.quantity;
  delete input.unit;
  input.notes = 'Inspection and site clearance completed; no measured quantity today.';
  const r = await req('daily_reports', 'POST', input, reporterCookie);
  assert.equal(r.status, 201);
  assert.equal(r.data.quantity, null);
  assert.equal(r.data.unit, null);
  assert.equal(
    (await req('daily_reports', 'POST', { ...input, quantity: 10 }, reporterCookie)).status,
    400,
  );
  assert.equal(
    (await req('daily_reports', 'POST', { ...input, quantity: 0, unit: 'm' }, reporterCookie))
      .status,
    201,
  );
});
test('report photos are validated, access scoped, retained in revisions and locked after review', async () => {
  const png =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aK1sAAAAASUVORK5CYII=',
    input = { ...report(), attachments: [{ name: 'site-photo.png', data: png }] };
  const r = await req('daily_reports', 'POST', input, reporterCookie);
  assert.equal(r.status, 201);
  const media = r.data.attachments[0];
  assert.equal(media.type, 'image/png');
  assert(!media.data);
  const url = 'http://127.0.0.1:13092/api/report-media/' + media.id;
  assert.equal((await fetch(url)).status, 401);
  let response = await fetch(url, { headers: { Cookie: managerCookie } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'image/png');
  assert.equal((await response.arrayBuffer()).byteLength, Buffer.from(png, 'base64').length);
  const other = await req('daily_reports', 'POST', { ...input, project_id: otherId });
  assert.equal(
    (
      await fetch('http://127.0.0.1:13092/api/report-media/' + other.data.attachments[0].id, {
        headers: { Cookie: managerCookie },
      })
    ).status,
    404,
  );
  assert.equal(
    (
      await req(
        'daily_reports/' + r.data.id + '/content',
        'PATCH',
        { ...report(), version: 1, attachments: [{ name: 'second.png', data: png }] },
        reporterCookie,
      )
    ).status,
    200,
  );
  const detail = (await req('daily_reports/' + r.data.id)).data;
  assert.equal(detail.report.attachments.length, 2);
  assert.equal(detail.history[0].snapshot.attachments.length, 1);
  assert.equal(detail.history[1].changes.attachments.after, 2);
  assert.equal(
    (
      await req(
        'daily_reports/' + r.data.id,
        'PATCH',
        { status: 'Approved', version: 2 },
        managerCookie,
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await req(
        'daily_reports/' + r.data.id + '/content',
        'PATCH',
        { ...input, version: 3 },
        reporterCookie,
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await req(
        'daily_reports',
        'POST',
        {
          ...input,
          attachments: [
            { name: 'fake.png', data: Buffer.from('<script>bad</script>').toString('base64') },
          ],
        },
        reporterCookie,
      )
    ).status,
    400,
  );
});

test('report video endpoints support byte ranges and reject invalid ranges', async () => {
  const video = Buffer.from('000000186674797069736f6d0000020069736f6d6d703432', 'hex');
  const r = await req(
    'daily_reports',
    'POST',
    { ...report(), attachments: [{ name: 'site.mp4', data: video.toString('base64') }] },
    reporterCookie,
  );
  assert.equal(r.status, 201);
  assert.equal(r.data.attachments[0].type, 'video/mp4');
  const url = 'http://127.0.0.1:13092/api/report-media/' + r.data.attachments[0].id;
  const part = await fetch(url, { headers: { Cookie: managerCookie, Range: 'bytes=0-7' } });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), 'bytes 0-7/' + video.length);
  assert.deepEqual(Buffer.from(await part.arrayBuffer()), video.subarray(0, 8));
  assert.equal(
    (await fetch(url, { headers: { Cookie: managerCookie, Range: 'bytes=1000-2000' } })).status,
    416,
  );
  assert.equal(
    (
      await req(
        'daily_reports',
        'POST',
        {
          ...report(),
          attachments: Array(7).fill({ name: 'site.mp4', data: video.toString('base64') }),
        },
        reporterCookie,
      )
    ).status,
    400,
  );
});
