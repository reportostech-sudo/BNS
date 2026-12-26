import { waitForServer } from './server-ready.js';
import { removeTaskFiles } from '../task-files.js';
import { randomUUID } from 'node:crypto';
const stagePhotoFiles = [];
after(async () => removeTaskFiles(stagePhotoFiles));
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
let child, cookie, manager, supervisor, p, other;
const base = 'http://127.0.0.1:13090/api/';
async function req(path, method = 'GET', body, auth = cookie) {
  const r = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(auth ? { Cookie: auth } : {}) },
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
      PORT: '13090',
      DATABASE_URL: '',
      COMMERCE_EPHEMERAL: 'true',
      ADMIN_USERNAME: 'admin',
      ADMIN_EMAIL: 'admin@test.example',
      ADMIN_PASSWORD: 'Test-admin-password-123!',
    },
    stdio: 'pipe',
  });
  await waitForServer(child);
  cookie = (await req('login', 'POST', { username: 'admin', password: 'Test-admin-password-123!' }))
    .cookie;
  [p, other] = (await req('data')).data.projects;
  for (const role of ['project_manager', 'site_supervisor']) {
    const email = role + '@timeline.test';
    await req('users', 'POST', {
      name: role,
      email,
      password: 'Timeline-password-123!',
      role,
      project_ids: [p.id],
    });
    const c = (await req('login', 'POST', { email, password: 'Timeline-password-123!' })).cookie;
    if (role === 'project_manager') manager = c;
    else supervisor = c;
  }
});
after(() => child?.kill());
let stageNumber = 0;
const stage = (project = p) => ({
  project_id: project.id,
  title: 'Basement structure ' + ++stageNumber,
  start_date: project.start_date,
  end_date: project.end_date,
  progress: 25,
  weight: 2,
  planned_cost: 10000,
  notes: 'Footings and columns',
});
test('project milestones validate dates, permissions, revisions and preserve actor history', async () => {
  const made = await req('timeline', 'POST', stage(), manager);
  assert.equal(made.status, 201);
  const id = made.data.id;
  assert.equal(made.data.history[0].actor_name, 'project_manager');
  assert.equal((await req('timeline', 'POST', stage(), supervisor)).status, 403);
  assert.equal(
    (await req('timeline', 'POST', { ...stage(), start_date: 'invalid-date' })).status,
    400,
  );
  assert.equal((await req('timeline', 'POST', { ...stage(), progress: 101 })).status, 400);
  assert.equal(
    (await req('timeline/' + id, 'PATCH', { ...stage(), progress: 75, version: 1 }, manager))
      .status,
    200,
  );
  assert.equal(
    (await req('timeline/' + id, 'PATCH', { ...stage(), progress: 50, version: 1 }, manager))
      .status,
    409,
  );
  const saved = (await req('timeline')).data.find((m) => m.id === id);
  assert.equal(saved.progress, 75);
  assert.equal(saved.history[0].progress, 25);
  assert.equal(saved.history.length, 2);
});
test('linking a stage package preserves its schedule and rejects packages already used or outside the project', async () => {
  const made = (await req('timeline', 'POST', stage())).data;
  const next = (await req('timeline', 'POST', stage())).data;
  const pkg = (
    await req('project-controls/cost-codes', 'POST', { project_id: p.id, name: 'Stage parent' })
  ).data;
  const elsewhere = (
    await req('project-controls/cost-codes', 'POST', {
      project_id: other.id,
      name: 'Other project package',
    })
  ).data;
  const body = { action: 'link_package', version: made.version, cost_code_id: pkg.id };
  const path = 'timeline/' + made.id;
  assert.equal((await req(path, 'PATCH', body, supervisor)).status, 403);
  assert.equal((await req(path, 'PATCH', { ...body, cost_code_id: elsewhere.id })).status, 400);
  const linked = await req(path, 'PATCH', body);
  assert.equal(linked.status, 200);
  assert.equal(linked.data.cost_code_id, pkg.id);
  assert.equal(linked.data.start_date, made.start_date);
  assert.equal(linked.data.baseline_end, made.baseline_end);
  assert.equal(linked.data.actual_start, made.actual_start);
  assert.equal(linked.data.progress, made.progress);
  assert.equal((await req(path, 'PATCH', body)).data.version, linked.data.version);
  assert.equal(
    (await req('timeline/' + next.id, 'PATCH', { ...body, version: next.version })).status,
    409,
  );
});

test('timeline project shares are absolute, versioned and capped at 100 percent', async () => {
  const first = (await req('timeline', 'POST', { ...stage(other), project_share: '6' })).data;
  assert.equal(first.project_share, 6);
  const second = (await req('timeline', 'POST', { ...stage(other), project_share: '94' })).data;
  assert.equal(second.project_share, 94);
  const exceeding = await req('timeline/' + first.id, 'PATCH', {
    action: 'project_share',
    version: first.version,
    project_share: 7,
  });
  assert.equal(exceeding.status, 400);
  const base = (await req('data?include=projects')).data.projects.find(
    (row) => row.id === other.id,
  );
  assert.equal(base.timeline_stage_progress.allocated, 100);
  assert.equal(
    base.timeline_stage_progress.stages.find((row) => row.id === first.id).contribution,
    1.5,
  );
  const cleared = await req('timeline/' + second.id, 'PATCH', {
    action: 'project_share',
    version: second.version,
    project_share: '',
  });
  assert.equal(cleared.status, 200);
  assert.equal(cleared.data.project_share, null);
  const revised = (await req('data?include=projects')).data.projects.find(
    (row) => row.id === other.id,
  );
  assert.equal(revised.timeline_stage_progress.unallocated, 94);
  assert.equal(revised.progress, 1.5);
});

test('Gantt rescheduling preserves baseline and actual records with optimistic locking', async () => {
  const made = (
    await req(
      'timeline',
      'POST',
      {
        ...stage(),
        start_date: '2026-11-02',
        end_date: '2026-11-06',
        target_working_days: 5,
        work_calendar: 'all',
        progress: 0,
      },
      manager,
    )
  ).data;
  const moved = await req(
    'timeline/' + made.id,
    'PATCH',
    {
      action: 'reschedule',
      version: made.version,
      start_date: '2026-11-09',
      note: 'Crane availability changed',
    },
    manager,
  );
  assert.equal(moved.status, 200);
  assert.equal(moved.data.start_date, '2026-11-09');
  assert.equal(moved.data.end_date, '2026-11-13');
  assert.equal(moved.data.baseline_start, '2026-11-02');
  assert.equal(moved.data.baseline_end, '2026-11-06');
  assert.equal(moved.data.actual_start, null);
  assert.equal(moved.data.history.at(-1).action, 'Rescheduled');
  assert.equal(moved.data.history.at(-1).previous_start_date, '2026-11-02');
  assert.equal(
    (
      await req(
        'timeline/' + made.id,
        'PATCH',
        { action: 'reschedule', version: made.version, start_date: '2026-11-10' },
        manager,
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await req(
        'timeline/' + made.id,
        'PATCH',
        { action: 'reschedule', version: moved.data.version, start_date: '2026-11-10' },
        supervisor,
      )
    ).status,
    403,
  );
});
test('milestone scope and financial redaction apply to current values and history', async () => {
  const made = await req('timeline', 'POST', stage(other));
  const read = (await req('timeline', 'GET', null, supervisor)).data;
  assert(!read.some((m) => m.id === made.data.id));
  assert(!JSON.stringify(read).includes('planned_cost'));
  assert.equal(
    (await req('timeline/' + made.data.id, 'PATCH', { ...stage(other), version: 1 }, manager))
      .status,
    404,
  );
});
test('stage expenses and reports must match the project; approval and spending records stay separate', async () => {
  const m = (await req('timeline', 'POST', stage())).data,
    wrong = (await req('timeline', 'POST', stage(other))).data,
    expense = {
      project_id: p.id,
      milestone_id: m.id,
      expense_date: p.start_date,
      category: 'Materials',
      description: 'Foundation concrete',
      amount: 2500,
    };
  assert.equal(
    (await req('expenses', 'POST', { ...expense, milestone_id: wrong.id }, manager)).status,
    400,
  );
  const made = await req('expenses', 'POST', expense, manager);
  assert.equal(made.status, 201);
  assert.equal(
    (await req('expenses/' + made.data.id, 'PATCH', { status: 'Approved' }, manager)).status,
    403,
  );
  assert.equal(
    (await req('expenses/' + made.data.id, 'PATCH', { status: 'Approved' })).status,
    200,
  );
  assert.equal(
    (await req('expenses/' + made.data.id, 'PATCH', { status: 'Rejected' })).status,
    409,
  );
  const saved = (await req('data')).data.expenses.find((r) => r.id === made.data.id);
  assert.equal(saved.milestone_id, m.id);
  assert.equal(saved.status, 'Approved');
  assert.equal((await req('data', 'GET', null, supervisor)).data.expenses.length, 0);
  const report = {
    project_id: p.id,
    milestone_id: m.id,
    report_date: p.start_date,
    activity: 'Footings completed',
    quantity: 20,
    unit: 'm³',
    workers: 5,
    weather: 'Clear',
  };
  assert.equal(
    (await req('daily_reports', 'POST', { ...report, milestone_id: wrong.id }, supervisor)).status,
    400,
  );
  const r = await req('daily_reports', 'POST', report, supervisor);
  assert.equal(r.status, 201);
  assert.equal(r.data.milestone_id, m.id);
});
test('schedule dependencies, blocker accountability, baselines and actual dates are enforced', async () => {
  const a = (await req('timeline', 'POST', { ...stage(), title: 'Site clearance', progress: 0 }))
    .data;
  const b = (
    await req('timeline', 'POST', {
      ...stage(),
      title: 'Foundation',
      progress: 0,
      dependencies: [a.id],
    })
  ).data;
  assert(b.id);
  assert.equal(
    (
      await req('timeline/' + a.id, 'PATCH', {
        ...stage(),
        progress: 0,
        dependencies: [b.id],
        version: 1,
      })
    ).status,
    400,
  );
  assert.equal(
    (await req('timeline/' + b.id, 'PATCH', { ...stage(), progress: 10, version: 1 })).status,
    400,
  );
  assert.equal(
    (await req('timeline/' + a.id, 'PATCH', { ...stage(), progress: 100, version: 1 })).status,
    200,
  );
  const blocked = await req('timeline/' + b.id, 'PATCH', {
    ...stage(),
    progress: 10,
    blocker_reason: 'Drawing needed',
    blocker_owner: 'Project engineer',
    blocker_due: '2026-11-01',
    version: 1,
  });
  assert.equal(blocked.status, 200);
  assert.equal(blocked.data.baseline_start, a.start_date);
  assert.equal(blocked.data.actual_start.length, 10);
  assert.equal(
    (await req('timeline/' + b.id, 'PATCH', { ...stage(), progress: 100, version: 2 })).status,
    400,
  );
  const done = await req('timeline/' + b.id, 'PATCH', {
    ...stage(),
    progress: 100,
    blocker_reason: '',
    version: 2,
  });
  assert.equal(done.status, 200);
  assert.equal(done.data.actual_finish.length, 10);
  assert.equal(done.data.history.at(-1).blocker_reason, '');
  assert.equal(
    (await req('timeline/' + a.id, 'PATCH', { ...stage(), progress: 50, version: 2 })).status,
    400,
  );
});
test('milestones link only to same-project work packages and retain tag history', async () => {
  const pkg = (
      await req('project-controls/cost-codes', 'POST', {
        project_id: p.id,
        name: 'Foundation package',
      })
    ).data,
    foreign = (
      await req('project-controls/cost-codes', 'POST', {
        project_id: other.id,
        name: 'Other site package',
      })
    ).data;
  const made = await req('timeline', 'POST', { ...stage(), cost_code_id: pkg.id }, manager);
  assert.equal(made.status, 201);
  assert.equal(made.data.cost_code_id, pkg.id);
  assert.equal(made.data.history[0].cost_code_id, pkg.id);
  assert.equal(
    (await req('timeline', 'POST', { ...stage(), cost_code_id: foreign.id }, manager)).status,
    400,
  );
  const kept = await req('timeline/' + made.data.id, 'PATCH', { ...stage(), version: 1 }, manager);
  assert.equal(kept.status, 200);
  assert.equal(kept.data.cost_code_id, pkg.id);
  const cleared = await req(
    'timeline/' + made.data.id,
    'PATCH',
    { ...stage(), cost_code_id: '', version: 2 },
    manager,
  );
  assert.equal(cleared.status, 200);
  assert.equal(cleared.data.cost_code_id, null);
  assert.equal(cleared.data.history[0].cost_code_id, pkg.id);
  assert.equal(cleared.data.history.at(-1).cost_code_id, null);
});
test('stage times, duplicate package protection and scoped discussion', async () => {
  const pkg = (
      await req('project-controls/cost-codes', 'POST', {
        project_id: p.id,
        name: 'Time and discussion stage',
      })
    ).data,
    input = {
      ...stage(),
      cost_code_id: pkg.id,
      progress: 0,
      start_date: '2026-11-01',
      end_date: '2026-11-01',
      start_time: '08:30',
      end_time: '17:00',
    };
  const [a, b] = await Promise.all([
    req('timeline', 'POST', input, manager),
    req('timeline', 'POST', input, manager),
  ]);
  assert.deepEqual([a.status, b.status].sort(), [201, 409]);
  const m = a.status === 201 ? a.data : b.data;
  assert.equal(m.start_time, '08:30');
  assert.equal(
    (
      await req(
        'timeline',
        'POST',
        { ...input, cost_code_id: null, start_time: '18:00', end_time: '08:00' },
        manager,
      )
    ).status,
    400,
  );
  assert.equal(
    (await req('timeline', 'POST', { ...input, cost_code_id: null, start_time: '25:00' }, manager))
      .status,
    400,
  );
  assert.equal(
    (await req('timeline', 'POST', { ...input, cost_code_id: null }, manager)).status,
    201,
  );
  assert.equal(
    (await req('timeline', 'POST', { ...input, cost_code_id: null }, manager)).status,
    409,
  );
  const request_id = 'a8206617-f94c-43a2-89ac-a3b002016938',
    message = { message: 'Confirm material delivery before excavation', request_id };
  const posted = await req('timeline/' + m.id + '/messages', 'POST', message, supervisor);
  assert.equal(posted.status, 201);
  assert.equal(
    (await req('timeline/' + m.id + '/messages', 'POST', message, supervisor)).data.replayed,
    true,
  );
  assert.equal(
    (
      await req(
        'timeline/' + m.id + '/messages',
        'POST',
        { ...message, message: 'Changed retry' },
        supervisor,
      )
    ).status,
    409,
  );
  const discussion = await req('timeline/' + m.id + '/messages', 'GET', null, manager);
  assert.equal(discussion.data.total, 1);
  assert.equal(discussion.data.messages[0].actor_name, 'site_supervisor');
  const foreign = (await req('timeline', 'POST', { ...stage(other), progress: 0 })).data;
  assert.equal(
    (await req('timeline/' + foreign.id + '/messages', 'GET', null, manager)).status,
    404,
  );
});
test('working-day target calculates its own finish independently of project dates', async () => {
  const input = {
    ...stage(),
    progress: 0,
    start_date: '2029-01-01',
    target_working_days: 3,
    work_calendar: 'sat_sun',
  };
  const result = await req('timeline', 'POST', input, manager);
  assert.equal(result.status, 201);
  assert.equal(result.data.end_date, '2029-01-03');
  assert.equal(result.data.target_working_days, 3);
  assert.equal(result.data.history[0].target_working_days, 3);
  assert.equal(
    (await req('timeline', 'POST', { ...input, target_working_days: 0 }, manager)).status,
    400,
  );
  assert.equal(
    (await req('timeline', 'POST', { ...input, target_working_days: 1.5 }, manager)).status,
    400,
  );
});
test('explicit stage start records actual work without rewriting the plan and protects dependencies', async () => {
  const a = (await req('timeline', 'POST', { ...stage(), title: 'Ready to start', progress: 0 }))
      .data,
    b = (
      await req('timeline', 'POST', {
        ...stage(),
        title: 'Dependent stage',
        progress: 0,
        dependencies: [a.id],
      })
    ).data;
  assert.equal(
    (await req('timeline/' + a.id, 'PATCH', { action: 'start', version: 1 }, supervisor)).status,
    403,
  );
  assert.equal(
    (await req('timeline/' + b.id, 'PATCH', { action: 'start', version: 1 }, manager)).status,
    409,
  );
  const started = await req(
    'timeline/' + a.id,
    'PATCH',
    { action: 'start', version: 1, note: 'Crew mobilised' },
    manager,
  );
  assert.equal(started.status, 200);
  assert(started.data.actual_start);
  assert.equal(started.data.progress, 0);
  assert.equal(started.data.end_date, a.end_date);
  assert.equal(started.data.history.at(-1).action, 'Started');
  assert.equal(started.data.history.at(-1).note, 'Crew mobilised');
  assert.equal(
    (await req('timeline/' + a.id, 'PATCH', { action: 'start', version: 2 }, manager)).status,
    409,
  );
  await req(
    'timeline/' + a.id,
    'PATCH',
    { ...stage(), title: 'Ready to start', progress: 100, version: 2 },
    manager,
  );
  assert.equal(
    (await req('timeline/' + b.id, 'PATCH', { action: 'start', version: 1 }, manager)).status,
    200,
  );
  assert.equal(
    (await req('timeline/' + a.id, 'PATCH', { ...stage(), progress: 50, version: 3 }, manager))
      .status,
    400,
  );
  const blocked = (
    await req('timeline', 'POST', {
      ...stage(),
      progress: 0,
      blocker_reason: 'Drawing pending',
      blocker_owner: 'Engineer',
      blocker_due: '2026-11-10',
    })
  ).data;
  assert.equal(
    (await req('timeline/' + blocked.id, 'PATCH', { action: 'start', version: 1 }, manager)).status,
    409,
  );
});

test('completion-only updates preserve the plan, validate access and retain history', async () => {
  const input = {
      ...stage(),
      progress: 0,
      start_date: '2026-10-01',
      target_working_days: 10,
      work_calendar: 'sat',
    },
    m = (await req('timeline', 'POST', input, manager)).data;
  assert(m.id);
  const patch = (body, auth = manager) =>
    req('timeline/' + m.id, 'PATCH', { action: 'progress', version: 1, ...body }, auth);
  assert.equal((await patch({ progress: 40 }, supervisor)).status, 403);
  for (const progress of ['', null, -1, 101, 'bad'])
    assert.equal((await patch({ progress })).status, 400);
  const saved = await patch({ progress: 40, note: 'Columns cast' });
  assert.equal(saved.status, 200);
  for (const key of [
    'start_date',
    'end_date',
    'target_working_days',
    'work_calendar',
    'planned_cost',
    'notes',
    'cost_code_id',
  ])
    assert.equal(saved.data[key], m[key]);
  assert.equal(saved.data.progress, 40);
  assert(saved.data.actual_start);
  assert.equal(saved.data.history.at(-1).note, 'Columns cast');
  assert.equal(saved.data.history.at(-1).actor_name, 'project_manager');
  assert.equal((await patch({ progress: 50 })).status, 409);
  const done = await patch({ progress: 100, version: 2 });
  assert.equal(done.status, 200);
  assert(done.data.actual_finish);
  const reopened = await patch({ progress: 50, version: 3 });
  assert.equal(reopened.status, 200);
  assert.equal(reopened.data.actual_finish, null);
  const dependent = (
    await req('timeline', 'POST', { ...stage(), progress: 0, dependencies: [m.id] })
  ).data;
  assert.equal(
    (
      await req(
        'timeline/' + dependent.id,
        'PATCH',
        { action: 'progress', version: 1, progress: 10 },
        manager,
      )
    ).status,
    400,
  );
  const foreign = (await req('timeline', 'POST', { ...stage(other), progress: 0 })).data;
  assert.equal(
    (
      await req(
        'timeline/' + foreign.id,
        'PATCH',
        { action: 'progress', version: 1, progress: 10 },
        manager,
      )
    ).status,
    404,
  );
  const blocked = (
    await req('timeline', 'POST', {
      ...stage(),
      progress: 0,
      blocker_reason: 'Permit needed',
      blocker_owner: 'Engineer',
      blocker_due: '2026-11-10',
    })
  ).data;
  assert.equal(
    (
      await req(
        'timeline/' + blocked.id,
        'PATCH',
        { action: 'progress', version: 1, progress: 100 },
        manager,
      )
    ).status,
    400,
  );
});

test('explicit stage discussion permission grants scoped chat without timeline management', async () => {
  const email = 'stage-discussion@timeline.test';
  await req('users', 'POST', {
    name: 'Stage participant',
    email,
    password: 'Stage-participant-password-123!',
    role: 'driver',
    permissions: ['comment:stages'],
    project_ids: [p.id],
  });
  const participant = (
    await req('login', 'POST', { email, password: 'Stage-participant-password-123!' })
  ).cookie;
  assert(participant);
  const m = (await req('timeline', 'POST', { ...stage(), progress: 0 })).data;
  const posted = await req(
    'timeline/' + m.id + '/messages',
    'POST',
    { message: 'Stage access test', request_id: 'c8206617-f94c-43a2-89ac-a3b002016939' },
    participant,
  );
  assert.equal(posted.status, 201);
  assert.equal((await req('timeline/' + m.id + '/messages', 'GET', null, participant)).status, 200);
  assert.equal(
    (
      await req(
        'timeline/' + m.id,
        'PATCH',
        { action: 'progress', progress: 20, version: 1 },
        participant,
      )
    ).status,
    403,
  );
  const otherStage = (await req('timeline', 'POST', { ...stage(other), progress: 0 })).data;
  assert.equal(
    (await req('timeline/' + otherStage.id + '/messages', 'GET', null, participant)).status,
    404,
  );
});

test('stage chat accepts photo-only messages, protects image access and avoids duplicate attachments on retry', async () => {
  const m = (await req('timeline', 'POST', { ...stage(), progress: 0 })).data,
    attachment = {
      name: 'site-photo.png',
      data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=',
    },
    body = { message: '', attachments: [attachment], request_id: randomUUID() };
  const made = await req('timeline/' + m.id + '/messages', 'POST', body, supervisor);
  assert.equal(made.status, 201);
  assert.equal(
    (await req('timeline/' + m.id + '/messages', 'POST', body, supervisor)).data.replayed,
    true,
  );
  const read = (await req('timeline/' + m.id + '/messages', 'GET', null, manager)).data;
  assert.equal(read.total, 1);
  assert.equal(read.messages[0].message, '');
  const image = read.messages[0].attachments[0];
  stagePhotoFiles.push({ file: image.id + '.png' });
  assert.equal(image.type, 'image/png');
  assert(!('file' in image));
  const photo = await fetch(base + 'stage-chat-files/' + image.id, {
    headers: { Cookie: manager },
  });
  assert.equal(photo.status, 200);
  assert.equal(photo.headers.get('content-type'), 'image/png');
  assert.equal(
    Buffer.from(await photo.arrayBuffer())
      .subarray(0, 4)
      .toString('hex'),
    '89504e47',
  );
  assert.equal((await fetch(base + 'stage-chat-files/' + image.id)).status, 401);
  assert.equal(
    (
      await req(
        'timeline/' + m.id + '/messages',
        'POST',
        { message: '', request_id: randomUUID() },
        supervisor,
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await req(
        'timeline/' + m.id + '/messages',
        'POST',
        {
          message: 'bad file',
          attachments: [{ name: 'bad.pdf', data: Buffer.from('%PDF-1.4').toString('base64') }],
          request_id: randomUUID(),
        },
        supervisor,
      )
    ).status,
    400,
  );
  const otherMessage = await req(
    'timeline/' + m.id + '/messages',
    'POST',
    { message: 'changed', attachments: [attachment], request_id: body.request_id },
    supervisor,
  );
  assert.equal(otherMessage.status, 409);
});

test('finishing a work package starts the next ready package without starting additional parallel work', async () => {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kathmandu' }).format(new Date());
  const past = new Date(Date.parse(today) - 4 * 86400000).toISOString().slice(0, 10);
  const future = new Date(Date.parse(today) + 4 * 86400000).toISOString().slice(0, 10);
  const group = await req('project-controls/cost-codes', 'POST', {
    project_id: p.id,
    code: 'HANDOFF',
    name: 'Handoff group',
    budget: 0,
  });
  assert.equal(group.status, 201);
  const timeline = (title, cost_code_id, options = {}) =>
    req('timeline', 'POST', {
      ...stage(),
      title,
      start_date: past,
      end_date: future,
      progress: 0,
      cost_code_id,
      ...options,
    });
  const main = await timeline('Handoff main stage', group.data.id);
  assert.equal(main.status, 201);
  async function packageStage(title, options) {
    const cost = await req('project-controls/cost-codes', 'POST', {
      project_id: p.id,
      name: title,
      parent_code: group.data.code,
      budget: 0,
    });
    assert.equal(cost.status, 201);
    const scheduled = await timeline(title, cost.data.id, options);
    assert.equal(scheduled.status, 201, JSON.stringify(scheduled.data));
    return scheduled.data;
  }
  const first = await packageStage('A. Running package', { progress: 50 });
  const second = await packageStage('B. Ready package', { dependencies: [first.id] });
  const parallel = await packageStage('C. Parallel package', {});
  const deferred = await packageStage('D. Future package', { start_date: future });
  const finish = (row) =>
    req('timeline/' + row.id, 'PATCH', {
      action: 'progress',
      version: row.version,
      progress: 100,
    });
  const result = await finish(first);
  assert.equal(result.status, 200, JSON.stringify(result.data));
  assert.equal(result.data.actual_finish, today);
  assert.deepEqual(result.data.next_work_package, {
    id: second.id,
    title: second.title,
    started: true,
  });
  const get = async (row) => (await req('timeline')).data.find((stage) => stage.id === row.id);
  const running = await get(second);
  assert.equal(running.actual_start, today);
  assert.equal(Number(running.progress), 0);
  assert.equal(running.start_date, past);
  assert.match(running.history.at(-1).note, /Started after completing/);
  assert.equal((await get(parallel)).actual_start, null);

  const started = await req('timeline/' + parallel.id, 'PATCH', {
    action: 'start',
    version: parallel.version,
  });
  assert.equal(started.status, 200);
  const finished = await finish(running);
  assert.equal(finished.status, 200);
  assert.equal(finished.data.next_work_package, undefined);
  assert.equal((await get(deferred)).actual_start, null);
  const last = await finish(started.data);
  assert.deepEqual(last.data.next_work_package, {
    id: deferred.id,
    title: deferred.title,
    started: false,
  });
  assert.equal((await get(deferred)).actual_start, null);
});
