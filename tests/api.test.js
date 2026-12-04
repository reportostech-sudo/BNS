import { waitForServer } from './server-ready.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
let child, adminCookie;
const base = 'http://127.0.0.1:13099/api/';
async function request(path, method = 'GET', body, cookie = adminCookie) {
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
      PORT: '13099',
      DATABASE_URL: '',
      COMMERCE_EPHEMERAL: 'true',
      ADMIN_EMAIL: 'admin@test.example',
      ADMIN_USERNAME: 'admin',
      ADMIN_PASSWORD: 'Test-admin-password-123!',
    },
    stdio: 'pipe',
  });
  await waitForServer(child);
  const login = await request('login', 'POST', {
    username: 'admin',
    password: 'Test-admin-password-123!',
  });
  adminCookie = login.cookie;
});
after(() => child?.kill());
test('demo is explicitly identified and portfolio totals are valid', async () => {
  const s = await request('session');
  assert.equal(s.data.mode, 'demo');
  const { data } = await request('data');
  assert.equal(data.projects.length, 6);
  assert(data.projects.every((p) => p.progress >= 0 && p.progress <= 100));
});
test('daily report creation, review, and repeated review prevention', async () => {
  const { data } = await request('data');
  const created = await request('daily_reports', 'POST', {
    project_id: data.projects[0].id,
    report_date: '2026-10-23',
    activity: 'Test compaction',
    quantity: 40,
    unit: 'm',
    workers: 12,
    weather: 'Clear',
  });
  assert.equal(created.status, 201);
  assert.equal(created.data.status, 'Pending');
  assert.equal(
    (await request('daily_reports/' + created.data.id, 'PATCH', { status: 'Approved' })).status,
    403,
  );
  await request('users', 'POST', {
    name: 'Reviewer',
    email: 'reviewer@test.example',
    password: 'Test-reviewer-password!',
    role: 'director',
    project_ids: [],
  });
  const reviewer = await request('login', 'POST', {
    email: 'reviewer@test.example',
    password: 'Test-reviewer-password!',
  });
  const approved = await request(
    'daily_reports/' + created.data.id,
    'PATCH',
    { status: 'Approved' },
    reviewer.cookie,
  );
  assert.equal(approved.status, 200);
  assert.equal(
    (await request('daily_reports/' + created.data.id, 'PATCH', { status: 'Rejected' })).status,
    409,
  );
});
test('reject invalid project access, negative amounts and fractional workers', async () => {
  assert.equal(
    (
      await request('expenses', 'POST', {
        project_id: 'unknown',
        expense_date: '2026-10-23',
        category: 'Materials',
        description: 'Test',
        amount: 10,
      })
    ).status,
    403,
  );
  const { data } = await request('data');
  const body = {
    project_id: data.projects[0].id,
    expense_date: '2026-10-23',
    category: 'Materials',
    description: 'Test',
    amount: -1,
  };
  assert.equal((await request('expenses', 'POST', body)).status, 400);
  assert.equal(
    (
      await request('attendance', 'POST', {
        project_id: data.projects[0].id,
        work_date: '2026-10-23',
        trade: 'Labour',
        workers: 1.5,
        daily_rate: 1000,
        hours: 8,
      })
    ).status,
    400,
  );
});
test('tasks follow supported status values and API rejects unknown resources', async () => {
  const { data } = await request('data');
  assert.equal(
    (await request('tasks/' + data.tasks[0].id, 'PATCH', { status: 'Done' })).status,
    200,
  );
  assert.equal(
    (await request('tasks/' + data.tasks[0].id, 'PATCH', { status: 'Invalid' })).status,
    400,
  );
  assert.equal((await request('not_a_table', 'POST', {})).status, 404);
});
test('reject cross-origin mutation', async () => {
  const r = await fetch(base + 'tasks', {
    method: 'POST',
    headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' },
    body: '{}',
  });
  assert.equal(r.status, 403);
});
test('project work packages allocate and unallocate records through authenticated API', async () => {
  const projects = (await request('data')).data.projects,
    project_id = projects[0].id;
  const code = await request('project-controls/cost-codes', 'POST', {
    project_id,
    code: 'PKG-TEST',
    name: 'Foundation package',
    budget: 0,
  });
  assert.equal(code.status, 201);
  const bad = await request('project-controls/cost-codes', 'POST', {
    project_id,
    code: 'BAD-PARENT',
    name: 'Invalid package',
    parent_code: 'MISSING',
    budget: 0,
  });
  assert.equal(bad.status, 400);
  const task = await request('tasks', 'POST', {
    project_id,
    title: 'Work package API test',
    assignee: 'Engineer',
    due_date: '2026-12-01',
    priority: 'Medium',
  });
  assert.equal(task.status, 201);
  const body = { entity_type: 'tasks', entity_id: task.data.id, cost_code_id: code.data.id };
  assert.equal((await request('work-packages', 'POST', body)).status, 200);
  const state = await request('work-packages');
  assert(
    state.data.links.some((l) => l.entity_id === task.data.id && l.cost_code_id === code.data.id),
  );
  assert(state.data.packages.some((p) => p.id === code.data.id && !('budget' in p)));
  assert.equal((await request('work-packages', 'DELETE', body)).status, 200);
  assert(!(await request('work-packages')).data.links.some((l) => l.entity_id === task.data.id));
});
test('cost reconciliation API confirms same-source expense without adding it to purchase costs', async () => {
  const project_id = (await request('data')).data.projects[0].id;
  const expense = await request('expenses', 'POST', {
    project_id,
    category: 'Equipment',
    description: 'Reconciliation test invoice',
    expense_date: '2026-10-28',
    amount: 777,
  });
  const reviewer = await request('login', 'POST', {
    email: 'reviewer@test.example',
    password: 'Test-reviewer-password!',
  });
  assert.equal(
    (await request('expenses/' + expense.data.id, 'PATCH', { status: 'Approved' }, reviewer.cookie))
      .status,
    200,
  );
  const party = (
    await request('commerce/parties', 'POST', { name: 'Reconciliation supplier', type: 'Supplier' })
  ).data;
  const bill = (
    await request('commerce/bills', 'POST', {
      project_id,
      party_id: party.id,
      type: 'Purchase',
      number: 'RECON-TEST',
      bill_date: '2026-10-28',
      due_date: '2026-11-28',
      tax_rate: 0,
      discount: 0,
      lines: [{ description: 'Same invoice', quantity: 1, unit: 'invoice', rate: 777 }],
    })
  ).data;
  assert.equal(
    (await request('commerce/bills/' + bill.id, 'PATCH', { status: 'Posted' })).status,
    200,
  );
  const path = 'projects/' + project_id + '/cost-reconciliation';
  assert.equal(
    (await request(path, 'POST', { expense_id: expense.data.id, bill_id: bill.id })).status,
    400,
  );
  assert.equal(
    (
      await request(path, 'POST', {
        expense_id: expense.data.id,
        bill_id: bill.id,
        confirmed: true,
      })
    ).status,
    200,
  );
  const data = (await request(path)).data;
  assert.equal(data.summary.posted_purchase_bills, '777.00');
  assert.equal(data.expenses.find((e) => e.id === expense.data.id).linked_bill_id, bill.id);
  assert.equal((await request(path, 'DELETE', { expense_id: expense.data.id })).status, 200);
  assert.equal(
    (await request(path)).data.expenses.find((e) => e.id === expense.data.id).linked_bill_id,
    null,
  );
});
test('quality inspections persist evidence and enforce independent acceptance via API', async () => {
  const project_id = (await request('data')).data.projects[0].id;
  const created = await request('quality', 'POST', {
    project_id,
    title: 'Concrete strength verification',
    type: 'Site test',
    location: 'Block A slab',
    acceptance_criteria: 'Review laboratory report against approved specification',
    responsible_person: 'QA engineer',
    due_date: '2026-11-05',
    attachments: [
      { name: 'test-report.pdf', data: Buffer.from('%PDF-1.4\ntest evidence').toString('base64') },
    ],
  });
  assert.equal(created.status, 201);
  const row = created.data;
  assert.equal(
    (
      await request('quality/' + row.id, 'PATCH', {
        action: 'review',
        status: 'Passed',
        note: 'Checked',
        version: 1,
      })
    ).status,
    403,
  );
  const reviewer = await request('login', 'POST', {
    email: 'reviewer@test.example',
    password: 'Test-reviewer-password!',
  });
  const result = await request(
    'quality/' + row.id,
    'PATCH',
    { action: 'review', status: 'Passed', note: 'Laboratory report checked', version: 1 },
    reviewer.cookie,
  );
  assert.equal(result.status, 200);
  assert.equal(result.data.status, 'Passed');
  const file = await fetch(base + 'quality-files/' + row.attachments[0].id, {
    headers: { Cookie: adminCookie },
  });
  assert.equal(file.status, 200);
  assert.equal(file.headers.get('content-type'), 'application/pdf');
  const { removeTaskFiles } = await import('../task-files.js');
  await removeTaskFiles(row.attachments);
});
test('safety API verifies mitigation before independent closure', async () => {
  const project_id = (await request('data')).data.projects[0].id;
  const created = await request('safety', 'POST', {
    project_id,
    title: 'Excavation edge hazard',
    type: 'Hazard',
    location: 'Chainage 200',
    control_plan: 'Install barriers and check access',
    responsible_person: 'Site engineer',
    occurred_on: '2026-10-28',
    due_date: '2026-11-05',
    likelihood: 4,
    impact: 5,
  });
  assert.equal(created.status, 201);
  assert.equal(created.data.risk_score, 20);
  const row = created.data;
  assert.equal(
    (
      await request('safety/' + row.id, 'PATCH', {
        action: 'correct',
        note: 'Barriers installed',
        version: 1,
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await request('safety/' + row.id, 'PATCH', {
        action: 'review',
        status: 'Closed',
        note: 'Checked',
        version: 2,
      })
    ).status,
    403,
  );
  const reviewer = await request('login', 'POST', {
    email: 'reviewer@test.example',
    password: 'Test-reviewer-password!',
  });
  const closed = await request(
    'safety/' + row.id,
    'PATCH',
    { action: 'review', status: 'Closed', note: 'Barrier and access verified', version: 2 },
    reviewer.cookie,
  );
  assert.equal(closed.status, 200);
  assert.equal(closed.data.status, 'Closed');
  assert.equal(closed.data.history.length, 3);
});
test('daily-report API returns existing record for retry references and rejects changed payload', async () => {
  const project_id = (await request('data')).data.projects[0].id;
  const { randomUUID } = await import('node:crypto');
  const body = {
    project_id,
    report_date: '2026-10-29',
    activity: 'Retry protected daily report',
    weather: 'Clear',
    workers: 2,
    submission_id: randomUUID(),
  };
  const results = await Promise.all([
    request('daily_reports', 'POST', body),
    request('daily_reports', 'POST', body),
  ]);
  assert(results.every((r) => r.status === 201));
  assert.equal(results[0].data.id, results[1].data.id);
  assert.equal(results.filter((r) => r.data.replayed).length, 1);
  assert.equal(
    (await request('daily_reports', 'POST', { ...body, activity: 'Changed retry' })).status,
    409,
  );
});
test('project progress rolls up automatic work-package shares and stage completion', async () => {
  const made = await request('projects', 'POST', {
    name: 'Progress rollup test',
    code: 'PROGRESS-TEST',
    type: 'Building',
    province: 'Bagmati',
    district: 'Kathmandu',
    location: 'Test site',
    client: 'Test client',
    manager: 'Test manager',
    budget: 0,
    start_date: '2026-10-01',
    end_date: '2027-12-31',
  });
  assert.equal(made.status, 201);
  const project_id = made.data.id,
    packages = [];
  for (let i = 0; i < 4; i++) {
    const p = await request('project-controls/cost-codes', 'POST', {
      project_id,
      name: 'Package ' + i,
    });
    assert.equal(p.status, 201);
    packages.push(p.data);
  }
  const stage = await request('timeline', 'POST', {
    project_id,
    cost_code_id: packages[0].id,
    title: 'First stage',
    start_date: '2026-10-01',
    end_date: '2026-12-31',
    progress: 60,
    weight: 1,
    planned_cost: 0,
  });
  assert.equal(stage.status, 201);
  let p = (await request('data')).data.projects.find((p) => p.id === project_id);
  assert.equal(p.progress, 15);
  assert.equal(p.progress_source, 'work_packages');
  assert(p.work_package_progress.packages.every((p) => p.weight === 25));
  assert.equal(
    (
      await request('project-controls/cost-codes/' + packages[0].id, 'PATCH', {
        progress_weight: 40,
        version: 0,
      })
    ).status,
    200,
  );
  p = (await request('data')).data.projects.find((p) => p.id === project_id);
  assert.equal(p.progress, 24);
  assert.equal(
    (
      await request('project-controls/cost-codes/' + packages[1].id, 'PATCH', {
        progress_weight: 70,
        version: 0,
      })
    ).status,
    400,
  );
  const list = (await request('work-packages')).data.packages.find((p) => p.id === packages[0].id);
  assert.equal(list.progress_weight, 40);
  assert.equal(list.weight_version, 1);
});

test('deployment health probes are available without authentication and contain no company data', async () => {
  for (const path of ['live', 'ready']) {
    const response = await fetch('http://127.0.0.1:13099/health/' + path);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: 'ok' });
  }
});
