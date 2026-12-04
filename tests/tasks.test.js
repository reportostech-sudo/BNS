import { waitForServer } from './server-ready.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
let child,
  adminCookie,
  reporterCookie,
  managerCookie,
  readonlyCookie,
  projectId,
  otherId,
  reporterId;
const base = 'http://127.0.0.1:13091/api/';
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
      PORT: '13091',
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
  for (const [name, email, role, permissions] of [
    ['Site Reporter', 'task-reporter@test.example', 'site_supervisor', null],
    ['Project Manager', 'task-manager@test.example', 'project_manager', null],
    ['Read Only', 'task-reader@test.example', 'engineer', []],
  ]) {
    const u = await req('users', 'POST', {
      name,
      email,
      password: 'Task-password-123!',
      role,
      permissions,
      project_ids: [projectId],
    });
    if (name === 'Site Reporter') reporterId = u.data.id;
    const cookie = (await req('login', 'POST', { email, password: 'Task-password-123!' })).cookie;
    if (name === 'Site Reporter') reporterCookie = cookie;
    else if (name === 'Project Manager') managerCookie = cookie;
    else readonlyCookie = cookie;
  }
});
after(() => child?.kill());
const today = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kathmandu',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
const task = (p = projectId) => ({
  project_id: p,
  title: 'Inspect pipe trench',
  description: 'Confirm bedding and depth',
  assignee: 'Site Engineer',
  due_date: today(),
  priority: 'High',
});
const report = (p = projectId) => ({
  project_id: p,
  report_date: today(),
  activity: 'Site works',
  quantity: 10,
  unit: 'm',
  workers: 5,
  weather: 'Clear',
});
async function makeDone(p = projectId) {
  const r = await req('tasks', 'POST', task(p));
  assert.equal(r.status, 201);
  assert.equal(
    (await req('tasks/' + r.data.id, 'PATCH', { status: 'Done', version: 1 })).status,
    200,
  );
  return r.data.id;
}
test('task history and discussion record authenticated actors and enforce project permissions', async () => {
  const c = await req('tasks', 'POST', { ...task(), created_by: 'forged' }, reporterCookie);
  assert.equal(c.status, 201);
  const id = c.data.id;
  assert.equal(c.data.created_by, reporterId);
  assert.equal(
    (
      await req(
        'tasks/' + id + '/messages',
        'POST',
        { body: 'Check trench depth', author_name: 'Forged' },
        reporterCookie,
      )
    ).status,
    201,
  );
  assert.equal(
    (await req('tasks/' + id + '/messages', 'POST', { body: 'Approved depth' }, managerCookie))
      .status,
    201,
  );
  assert.equal(
    (await req('tasks/' + id + '/messages', 'POST', { body: 'No permission' }, readonlyCookie))
      .status,
    403,
  );
  assert.equal(
    (await req('tasks/' + id + '/messages', 'POST', { body: ' '.repeat(5) })).status,
    400,
  );
  assert.equal(
    (await req('tasks/' + id, 'PATCH', { status: 'In progress', version: 1 }, managerCookie))
      .status,
    200,
  );
  assert.equal(
    (await req('tasks/' + id, 'PATCH', { status: 'Done', version: 1 }, managerCookie)).status,
    409,
  );
  assert.equal(
    (await req('tasks/' + id, 'PATCH', { status: 'Done', version: 2 }, managerCookie)).status,
    200,
  );
  const d = (await req('tasks/' + id, 'GET', null, reporterCookie)).data;
  assert.equal(d.task.completed_by_name, 'Project Manager');
  assert.equal(d.messages[0].author_name, 'Site Reporter');
  assert.equal(d.messages[1].author_name, 'Project Manager');
  assert(Number.isFinite(Date.parse(d.messages[0].created_at)));
  assert.deepEqual(
    d.history.map((h) => h.action),
    ['Created', 'Started', 'Completed'],
  );
  assert(!JSON.stringify(d).includes('password_hash'));
  const other = await req('tasks', 'POST', task(otherId));
  assert.equal((await req('tasks/' + other.data.id, 'GET', null, reporterCookie)).status, 404);
  assert.equal(
    (await req('tasks/' + other.data.id + '/messages', 'POST', { body: 'Hidden' }, reporterCookie))
      .status,
    404,
  );
});
test('completion attaches a frozen discussion to daily report and prevents duplicate attachment', async () => {
  const id = await makeDone();
  await req('tasks/' + id + '/messages', 'POST', { body: 'Before report' }, reporterCookie);
  const r = await req('daily_reports', 'POST', report(), reporterCookie);
  assert.equal(r.status, 201);
  const saved = r.data.task_snapshots.find((t) => t.id === id);
  assert.equal(saved.messages[0].body, 'Before report');
  assert.equal(saved.status, 'Done');
  assert.equal((await req('tasks/' + id, 'PATCH', { status: 'To do' })).status, 409);
  await req('tasks/' + id + '/messages', 'POST', { body: 'After report' }, managerCookie);
  const detail = (await req('daily_reports/' + r.data.id)).data;
  assert.equal(detail.report.task_snapshots.find((t) => t.id === id).messages.length, 1);
  assert.equal((await req('tasks/' + id)).data.messages.length, 2);
  assert.equal(
    (
      await req(
        'daily_reports/' + r.data.id,
        'PATCH',
        { status: 'Approved', version: 1 },
        managerCookie,
      )
    ).status,
    200,
  );
  const again = await req('daily_reports', 'POST', report(), reporterCookie);
  assert(!(again.data.task_snapshots || []).some((t) => t.id === id));
  assert.equal(
    (await req('daily_reports/' + r.data.id + '/tasks', 'POST', { task_ids: [id], version: 2 }))
      .status,
    409,
  );
});
test('manual attachment has revision history and rejected reports can be resubmitted with a fresh snapshot', async () => {
  const r = await req('daily_reports', 'POST', report(), reporterCookie),
    id = await makeDone();
  const a = await req(
    'daily_reports/' + r.data.id + '/tasks',
    'POST',
    { task_ids: [id], version: 1 },
    managerCookie,
  );
  assert.equal(a.status, 201);
  let d = (await req('daily_reports/' + r.data.id)).data;
  assert.equal(d.report.version, 2);
  assert.equal(d.report.updated_by_name, 'Project Manager');
  assert.equal(d.history.at(-1).action, 'Tasks attached');
  assert.equal(
    (
      await req(
        'daily_reports/' + r.data.id + '/tasks',
        'POST',
        { task_ids: [id], version: 1 },
        managerCookie,
      )
    ).status,
    409,
  );
  assert.equal(
    (await req('daily_reports/' + r.data.id, 'PATCH', { status: 'Rejected', version: 2 })).status,
    200,
  );
  await req(
    'tasks/' + id + '/messages',
    'POST',
    { body: 'Rectification discussion' },
    reporterCookie,
  );
  const fresh = await req('daily_reports', 'POST', report(), reporterCookie);
  assert(
    fresh.data.task_snapshots.some(
      (t) => t.id === id && t.messages.some((m) => m.body === 'Rectification discussion'),
    ),
  );
  assert(
    !(await req('daily_reports/' + r.data.id)).data.report.task_snapshots.find((t) => t.id === id)
      .messages.length,
  );
});
test('invalid attachments roll back the report and task links together; dates cannot precede completion', async () => {
  const id = await makeDone(),
    other = await makeDone(otherId);
  const before = (await req('data')).data.daily_reports.length;
  assert.equal(
    (await req('daily_reports', 'POST', { ...report(), task_ids: [id, other] }, reporterCookie))
      .status,
    409,
  );
  assert.equal((await req('data')).data.daily_reports.length, before);
  assert(!(await req('tasks/' + id)).data.task.linked_report_id);
  const bad = await req(
    'daily_reports',
    'POST',
    { ...report(), report_date: '2000-01-01', task_ids: [id] },
    reporterCookie,
  );
  assert.equal(bad.status, 400);
  const good = await req('daily_reports', 'POST', { ...report(), task_ids: [id] }, reporterCookie);
  assert.equal(good.status, 201);
  assert.equal(
    (
      await req(
        'daily_reports/' + good.data.id + '/content',
        'PATCH',
        { ...report(), report_date: '2000-01-01', version: 1 },
        reporterCookie,
      )
    ).status,
    400,
  );
});
test('discussion accepts file-only PDF and photo, protects file access, and snapshots attachments', async () => {
  const c = await req('tasks', 'POST', task());
  const id = c.data.id;
  const file = { name: 'site-proof.pdf', data: Buffer.from('%PDF-1.4\nproof').toString('base64') };
  const sent = await req(
    'tasks/' + id + '/messages',
    'POST',
    { body: '', attachments: [file] },
    reporterCookie,
  );
  assert.equal(sent.status, 201);
  const meta = sent.data.attachments[0];
  const download = await fetch(base + 'task-files/' + meta.id, {
    headers: { Cookie: reporterCookie },
  });
  assert.equal(download.status, 200);
  assert.match(download.headers.get('content-type'), /pdf/);
  assert.equal(
    (
      await req(
        'tasks/' + id + '/messages',
        'POST',
        {
          attachments: [
            { name: 'bad.html', data: Buffer.from('<script>bad</script>').toString('base64') },
          ],
        },
        reporterCookie,
      )
    ).status,
    400,
  );
  assert.equal(
    (await req('tasks/' + id + '/messages', 'POST', { attachments: [file] }, readonlyCookie))
      .status,
    403,
  );
  await req('tasks/' + id, 'PATCH', { status: 'Done' });
  const r = await req('daily_reports', 'POST', { ...report(), task_ids: [id] }, reporterCookie);
  assert.equal(r.status, 201);
  assert.equal(
    r.data.task_snapshots.find((t) => t.id === id).messages[0].attachments[0].id,
    meta.id,
  );
});
