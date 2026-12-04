import { waitForServer } from './server-ready.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { wageCalculation, createLabour } from '../labour.js';
let child, adminCookie;
const base = 'http://127.0.0.1:13094/api/';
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
      PORT: '13094',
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
});
after(() => child?.kill());
test('wages correctly calculate regular hours, half days, overtime, leave and adjustments', () => {
  const w = { daily_rate: '1000.00', standard_hours: 8, overtime_rate: '150.00' },
    base = {
      attendance_status: 'Present',
      work_status: 'Working',
      hours: '8',
      overtime_hours: '2',
      allowance: '50',
      deduction: '100',
      deduction_reason: 'Agreed recovery',
    };
  assert.equal(wageCalculation(w, base).earned, '1250.00');
  assert.equal(
    wageCalculation(w, {
      ...base,
      attendance_status: 'Half day',
      hours: '4',
      overtime_hours: 0,
      allowance: 0,
      deduction: 0,
    }).earned,
    '500.00',
  );
  assert.equal(
    wageCalculation(w, { ...base, attendance_status: 'Absent', allowance: 0, deduction: 0 }).earned,
    '0.00',
  );
  assert.equal(
    wageCalculation(w, { ...base, attendance_status: 'Paid leave', allowance: 0, deduction: 0 })
      .earned,
    '1000.00',
  );
  assert.throws(() => wageCalculation(w, { ...base, hours: 9 }));
  assert.throws(() => wageCalculation(w, { ...base, allowance: 0, deduction: 2000 }));
  assert.throws(() => wageCalculation(w, { ...base, deduction_reason: '' }));
  assert.equal(wageCalculation(w, base, false).earned, '1300.00');
});
let workerId, secondId, projectId;
test('register worker, record unique attendance and preserve historical wage rates', async () => {
  projectId = (await req('data')).data.projects[0].id;
  const input = {
    project_id: projectId,
    code: 'LAB-001',
    name: 'Test Worker',
    trade: 'Mason',
    daily_rate: '1000',
    overtime_rate: '150',
    standard_hours: '8',
  };
  const made = await req('labour/workers', 'POST', input);
  assert.equal(made.status, 201);
  workerId = made.data.id;
  assert.match(made.data.code, /^WKR-\d{6,}$/);
  const body = {
    worker_id: workerId,
    work_date: '2026-10-23',
    attendance_status: 'Present',
    work_status: 'Working',
    hours: 8,
    overtime_hours: 2,
    work_description: 'Block masonry · Level 1',
  };
  assert.equal((await req('labour/attendance', 'POST', body)).status, 201);
  assert.equal((await req('labour/attendance', 'POST', body)).status, 409);
  assert.equal(
    (await req('labour/workers/' + workerId, 'PATCH', { ...input, daily_rate: '1200' })).status,
    200,
  );
  const state = (await req('labour')).data;
  assert.equal(state.attendance[0].daily_rate, '1000.00');
  assert.equal(state.attendance[0].earned, '1300.00');
  assert.equal(state.workers[0].daily_rate, '1200.00');
});
test('worker payments and advances persist with unique references; voids preserve records', async () => {
  const pay = {
    worker_id: workerId,
    payment_date: '2026-10-23',
    kind: 'Advance',
    amount: '500',
    method: 'Cash',
    reference: 'LAB-PAY-001',
  };
  assert.equal(
    (await req('labour/payments', 'POST', { ...pay, kind: 'Wage payment' })).status,
    409,
  );
  const created = await req('labour/payments', 'POST', pay);
  assert.equal(created.status, 201);
  assert.equal((await req('labour/payments', 'POST', pay)).status, 409);
  assert.equal(
    (
      await req('labour/payments', 'POST', {
        ...pay,
        reference: 'ADV-001',
        kind: 'Advance',
        amount: '1000',
      })
    ).status,
    201,
  );
  let state = (await req('labour')).data;
  assert.equal(
    state.attendance.reduce((s, a) => s + Number(a.earned), 0) -
      state.payments.reduce((s, p) => s + Number(p.amount), 0),
    -200,
  );
  assert.equal(
    (
      await req('labour/payments/' + created.data.id, 'PATCH', {
        status: 'Voided',
        reason: 'Duplicate cash entry',
      })
    ).status,
    200,
  );
  state = (await req('labour')).data;
  assert.equal(state.payments.find((p) => p.id === created.data.id).status, 'Voided');
  assert.equal(state.payments.length, 2);
});
test('daily muster is atomic, prevents duplicate dates and supports recorded corrections', async () => {
  secondId = (
    await req('labour/workers', 'POST', {
      project_id: projectId,
      code: 'LAB-002',
      name: 'Second Worker',
      trade: 'Labour',
      daily_rate: 800,
      overtime_rate: 100,
      standard_hours: 8,
    })
  ).data.id;
  const row = (id) => ({
    worker_id: id,
    attendance_status: 'Present',
    work_status: 'Working',
    hours: 8,
    overtime_hours: 0,
  });
  let batch = { work_date: '2026-10-23', entries: [row(secondId), row(workerId)] };
  assert.equal((await req('labour/muster', 'POST', batch)).status, 409);
  assert(
    !(await req('labour')).data.attendance.some((a) => a.worker_id === secondId),
    'partial batch is rolled back',
  );
  batch.work_date = '2026-10-24';
  assert.equal((await req('labour/muster', 'POST', batch)).data.count, 2);
  const a = (await req('labour')).data.attendance.find(
    (a) => a.worker_id === workerId && a.work_date === batch.work_date,
  );
  assert.equal(
    (
      await req('labour/attendance/' + a.id, 'PATCH', {
        status: 'Voided',
        reason: 'Half day entered as full day',
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await req('labour/attendance', 'POST', {
        ...row(workerId),
        work_date: batch.work_date,
        attendance_status: 'Half day',
        hours: 4,
      })
    ).status,
    201,
  );
});
test('supervisors are project-scoped and cannot see or change wage information or make payments', async () => {
  const projects = (await req('data')).data.projects;
  const outsider = (
    await req('labour/workers', 'POST', {
      project_id: projects[1].id,
      code: 'OTHER-001',
      name: 'Other Project Worker',
      trade: 'Fitter',
      daily_rate: 1500,
      overtime_rate: 200,
      standard_hours: 8,
    })
  ).data;
  const supervisor = {
    name: 'Test Supervisor',
    email: 'labour-supervisor@test.example',
    password: 'Supervisor-password-123!',
    role: 'site_supervisor',
    project_ids: [projectId],
    permissions: null,
  };
  assert.equal((await req('users', 'POST', supervisor)).status, 201);
  const cookie = (
    await req('login', 'POST', { email: supervisor.email, password: supervisor.password })
  ).cookie;
  const state = (await req('labour', 'GET', null, cookie)).data;
  assert.equal(state.can_view_pay, false);
  assert(
    state.workers.every(
      (w) => w.project_id === projectId && !('daily_rate' in w) && !('overtime_rate' in w),
    ),
  );
  assert(state.attendance.every((a) => !('earned' in a) && !('daily_rate' in a)));
  assert.deepEqual(state.payments, []);
  assert.equal((await req('labour/payments', 'POST', { worker_id: workerId }, cookie)).status, 403);
  assert.equal(
    (await req('labour/attendance', 'POST', { worker_id: outsider.id }, cookie)).status,
    403,
  );
  const w = state.workers.find((w) => w.id === workerId);
  await req(
    'labour/workers/' + workerId,
    'PATCH',
    { ...w, daily_rate: 99999, standard_hours: 1 },
    cookie,
  );
  const actual = (await req('labour')).data.workers.find((w) => w.id === workerId);
  assert.equal(actual.daily_rate, '1200.00');
  assert.equal(Number(actual.standard_hours), 8);
});

test('hourly wages calculate fractional hours, overtime and zero-pay absences', () => {
  const w = {
      wage_basis: 'Hourly',
      hourly_rate: '175.50',
      daily_rate: '0',
      standard_hours: 8,
      overtime_rate: '250',
    },
    a = {
      attendance_status: 'Present',
      work_status: 'Working',
      hours: '5.5',
      overtime_hours: '1.25',
      allowance: '25',
      deduction: '10',
      deduction_reason: 'Agreed recovery',
    };
  assert.equal(wageCalculation(w, a).earned, '1292.75');
  assert.equal(
    wageCalculation(w, {
      ...a,
      attendance_status: 'Half day',
      hours: 4,
      overtime_hours: 0,
      allowance: 0,
      deduction: 0,
    }).earned,
    '702.00',
  );
  assert.equal(
    wageCalculation(w, { ...a, attendance_status: 'Absent', allowance: 0, deduction: 0 }).earned,
    '0.00',
  );
  assert.throws(() => wageCalculation({ ...w, wage_basis: 'Monthly' }, a));
});
test('hourly worker basis and rates are snapshotted and remain confidential', async () => {
  const project_id = (await req('data')).data.projects[0].id,
    input = {
      project_id,
      code: 'HOURLY-001',
      name: 'Hourly worker',
      trade: 'Helper',
      wage_basis: 'Hourly',
      hourly_rate: '150',
      daily_rate: 0,
      overtime_rate: 225,
      standard_hours: 8,
    };
  const made = await req('labour/workers', 'POST', input);
  assert.equal(made.status, 201);
  const id = made.data.id,
    attendance = {
      worker_id: id,
      work_date: '2026-10-25',
      attendance_status: 'Present',
      work_status: 'Working',
      hours: 6.5,
      overtime_hours: 1,
    };
  assert.equal((await req('labour/attendance', 'POST', attendance)).status, 201);
  assert.equal(
    (
      await req('labour/workers/' + id, 'PATCH', {
        ...input,
        wage_basis: 'Daily',
        daily_rate: 1400,
        hourly_rate: 200,
        rate_effective_date: '2026-10-26',
      })
    ).status,
    200,
  );
  let state = (await req('labour')).data;
  const old = state.attendance.find((a) => a.worker_id === id);
  assert.equal(old.wage_basis, 'Hourly');
  assert.equal(old.hourly_rate, '150.00');
  assert.equal(old.earned, '1200.00');
  assert.equal(
    (
      await req('labour/muster', 'POST', {
        work_date: '2026-10-26',
        entries: [{ ...attendance, hours: 8, overtime_hours: 0 }],
      })
    ).status,
    201,
  );
  state = (await req('labour')).data;
  assert.equal(
    state.attendance.find((a) => a.worker_id === id && a.work_date === '2026-10-26').earned,
    '1400.00',
  );
  assert.equal(
    (
      await req('labour/workers', 'POST', {
        ...input,
        code: 'INVALID-BASIS',
        wage_basis: 'Monthly',
      })
    ).status,
    400,
  );
  await req('users', 'POST', {
    name: 'Hourly Supervisor',
    email: 'hourly-super@test.example',
    role: 'site_supervisor',
    project_ids: [project_id],
    password: 'Supervisor-password-123!',
  });
  const cookie = (
    await req('login', 'POST', {
      email: 'hourly-super@test.example',
      password: 'Supervisor-password-123!',
    })
  ).cookie;
  const hidden = (await req('labour', 'GET', null, cookie)).data;
  assert(!('hourly_rate' in hidden.workers.find((w) => w.id === id)));
  assert(!('hourly_rate' in hidden.attendance.find((a) => a.worker_id === id)));
  await req(
    'labour/workers/' + id,
    'PATCH',
    { ...input, wage_basis: 'Hourly', hourly_rate: 9999 },
    cookie,
  );
  state = (await req('labour')).data;
  assert.equal(state.workers.find((w) => w.id === id).wage_basis, 'Daily');
  assert.equal(state.workers.find((w) => w.id === id).hourly_rate, '200.00');
});

test('worker codes are automatic, unique under concurrent registration and immutable on edit', async () => {
  const input = {
    project_id: projectId,
    name: 'Auto worker',
    trade: 'Helper',
    daily_rate: 500,
    standard_hours: 8,
    code: 'FORGED',
  };
  const made = await Promise.all(
    Array.from({ length: 4 }, () => req('labour/workers', 'POST', input)),
  );
  assert(made.every((r) => r.status === 201));
  assert.equal(new Set(made.map((r) => r.data.code)).size, 4);
  assert(made.every((r) => /^WKR-\d{6,}$/.test(r.data.code)));
  const w = made[0].data;
  assert.equal(
    (await req('labour/workers/' + w.id, 'PATCH', { ...input, code: 'CHANGED' })).status,
    200,
  );
  assert.equal((await req('labour')).data.workers.find((r) => r.id === w.id).code, w.code);
});

test('effective wage changes preserve earlier days and backdated attendance, and worker contact is editable', async () => {
  const made = await req('labour/workers', 'POST', {
    project_id: projectId,
    name: 'Rate history worker',
    trade: 'Mason',
    daily_rate: 1000,
    standard_hours: 8,
    phone: '9800000000',
  });
  const id = made.data.id;
  const entry = (work_date) => ({
    worker_id: id,
    work_date,
    attendance_status: 'Present',
    work_status: 'Working',
    hours: 8,
    overtime_hours: 0,
  });
  await req('labour/attendance', 'POST', entry('2026-10-01'));
  const w = (await req('labour')).data.workers.find((w) => w.id === id);
  assert.equal(
    (
      await req('labour/workers/' + id, 'PATCH', {
        ...w,
        phone: '9811111111',
        daily_rate: 1200,
        rate_effective_date: '2026-10-06',
      })
    ).status,
    200,
  );
  await req('labour/attendance', 'POST', entry('2026-10-05'));
  await req('labour/attendance', 'POST', entry('2026-10-06'));
  const state = (await req('labour')).data,
    days = state.attendance.filter((a) => a.worker_id === id);
  assert.deepEqual(
    days.map((a) => Number(a.earned)),
    [1000, 1000, 1200],
  );
  const updated = state.workers.find((w) => w.id === id);
  assert.equal(updated.phone, '9811111111');
  assert.equal(updated.rate_history.length, 2);
});

test('attendance tags running stages, keeps history after completion and rejects ambiguous or foreign stages', async () => {
  const project = (await req('data')).data.projects[0],
    p = project.id,
    makeWorker = async (name) =>
      (
        await req('labour/workers', 'POST', {
          project_id: p,
          name,
          trade: 'Mason',
          daily_rate: 1000,
          standard_hours: 8,
        })
      ).data.id,
    makeStage = async (title, project_id = p) =>
      (
        await req('timeline', 'POST', {
          project_id,
          title,
          start_date: '2026-10-01',
          end_date: '2026-11-10',
          progress: 10,
          actual_start: '2026-10-01',
          weight: 1,
          planned_cost: 0,
        })
      ).data;
  const a = await makeStage('Attendance stage A');
  assert(a.id);
  const w = await makeWorker('Stage worker'),
    entry = {
      worker_id: w,
      work_date: '2026-10-02',
      attendance_status: 'Present',
      work_status: 'Working',
      hours: 8,
      overtime_hours: 0,
      work_description: 'Blockwork',
    };
  assert.equal((await req('labour/attendance', 'POST', entry)).status, 201);
  let saved = (await req('labour')).data.attendance.find((x) => x.worker_id === w);
  assert.equal(saved.milestone_id, a.id);
  assert.equal(saved.stage_title, a.title);
  const b = await makeStage('Attendance stage B');
  assert.equal(
    (await req('labour/attendance', 'POST', { ...entry, work_date: '2026-10-03' })).status,
    400,
  );
  assert.equal(
    (
      await req('labour/attendance', 'POST', {
        ...entry,
        work_date: '2026-10-03',
        milestone_id: b.id,
      })
    ).status,
    201,
  );
  const foreign = await makeStage('Other project stage', (await req('data')).data.projects[1].id);
  assert.equal(
    (
      await req('labour/attendance', 'POST', {
        ...entry,
        work_date: '2026-10-04',
        milestone_id: foreign.id,
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await req('labour/attendance', 'POST', {
        ...entry,
        work_date: '2026-09-30',
        milestone_id: a.id,
      })
    ).status,
    400,
  );
  assert.equal(
    (await req('timeline/' + a.id, 'PATCH', { action: 'progress', version: 1, progress: 100 }))
      .status,
    200,
  );
  saved = (await req('labour')).data.attendance.find(
    (x) => x.worker_id === w && x.work_date === '2026-10-02',
  );
  assert.equal(saved.milestone_id, a.id);
  assert.equal(saved.work_description, 'Blockwork');
  const w2 = await makeWorker('Muster stage worker');
  assert.equal(
    (
      await req('labour/muster', 'POST', {
        work_date: '2026-10-05',
        entries: [{ ...entry, worker_id: w2, milestone_id: b.id }],
      })
    ).status,
    201,
  );
  assert.equal(
    (await req('labour')).data.attendance.find((x) => x.worker_id === w2).milestone_id,
    b.id,
  );
});
