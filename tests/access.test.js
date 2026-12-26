import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { can, roleDefaults } from '../access.js';
import { ownSubmissionPermission } from '../public/review-access.js';
let child, adminCookie;
const base = 'http://127.0.0.1:13098/api/';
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
      PORT: '13098',
      DATABASE_URL: '',
      COMMERCE_EPHEMERAL: 'true',
      ADMIN_EMAIL: 'admin@test.example',
      ADMIN_USERNAME: 'admin',
      ADMIN_PASSWORD: 'Test-admin-password-123!',
    },
    stdio: 'pipe',
  });
  await new Promise((resolve, reject) => {
    const ready = (chunk) => {
      if (String(chunk).includes('Nirman running')) {
        child.stdout.off('data', ready);
        resolve();
      }
    };
    child.stdout.on('data', ready);
    child.on('error', reject);
    child.on('exit', (code) => reject(Error('Server exited ' + code)));
  });
  const login = await req('login', 'POST', {
    username: 'admin',
    password: 'Test-admin-password-123!',
  });
  adminCookie = login.cookie;
});
after(() => child?.kill());
test('supervisor defaults exclude approvals and finance; explicit permissions replace defaults', () => {
  assert(can({ role: 'site_supervisor' }, 'create:daily_reports'));
  assert(!can({ role: 'site_supervisor' }, 'approve:daily_reports'));
  assert(!can({ role: 'site_supervisor' }, 'view:expenses'));
  assert(!can({ role: 'project_manager', permissions: [] }, 'approve:daily_reports'));
  assert(can({ role: 'project_manager' }, 'approve:daily_reports'));
  assert(!can({ role: 'director' }, ownSubmissionPermission));
  assert(
    can({ role: 'director', permissions: [ownSubmissionPermission] }, ownSubmissionPermission),
  );
});
test('create supervisor, enforce project scope, update permissions immediately and deactivate', async () => {
  const { data } = await req('data');
  const p = data.projects[0],
    other = data.projects[1];
  const input = {
    name: 'Test Supervisor',
    email: 'supervisor@test.example',
    password: 'Test-password-123!',
    role: 'site_supervisor',
    project_ids: [p.id],
    permissions: null,
  };
  const created = await req('users', 'POST', input);
  assert.equal(created.status, 201);
  assert(!('password_hash' in created.data));
  assert.deepEqual(created.data.effective_permissions, roleDefaults.site_supervisor);
  const login = await req('login', 'POST', { email: input.email, password: input.password });
  assert.equal(login.status, 200);
  const cookie = login.cookie;
  const scoped = await req('data', 'GET', null, cookie);
  assert.equal(scoped.data.projects.length, 1);
  assert.equal(scoped.data.projects[0].id, p.id);
  assert.equal(scoped.data.expenses.length, 0);
  const report = {
    project_id: p.id,
    report_date: '2026-10-23',
    activity: 'Supervisor work',
    quantity: 10,
    unit: 'm',
    workers: 5,
    weather: 'Clear',
  };
  const made = await req('daily_reports', 'POST', report, cookie);
  assert.equal(made.status, 201);
  assert.equal(
    (await req('daily_reports', 'POST', { ...report, project_id: other.id }, cookie)).status,
    403,
  );
  assert.equal(
    (await req('daily_reports/' + made.data.id, 'PATCH', { status: 'Approved' }, cookie)).status,
    403,
  );
  assert.equal((await req('users', 'GET', null, cookie)).status, 403);
  assert.equal(
    (
      await req(
        'users/' + created.data.id,
        'PATCH',
        { ...input, permissions: ['approve:daily_reports'] },
        cookie,
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await req('users/' + created.data.id, 'PATCH', {
        ...input,
        permissions: ['approve:daily_reports'],
      })
    ).status,
    200,
  );
  assert.equal((await req('daily_reports', 'POST', report, cookie)).status, 403);
  assert.equal(
    (await req('daily_reports/' + made.data.id, 'PATCH', { status: 'Approved' }, cookie)).status,
    403,
    'cannot approve own submission even with approval permission',
  );
  const pending = data.daily_reports.find((r) => r.project_id === p.id && r.status === 'Pending');
  assert.equal(
    (await req('daily_reports/' + pending.id, 'PATCH', { status: 'Approved' }, cookie)).status,
    200,
  );
  assert.equal(
    (
      await req('users/' + created.data.id, 'PATCH', {
        ...input,
        permissions: [ownSubmissionPermission],
      })
    ).status,
    200,
  );
  assert.equal(
    (await req('daily_reports/' + made.data.id, 'PATCH', { status: 'Approved' }, cookie)).status,
    403,
    'self-approval still requires daily report approval permission',
  );
  assert.equal(
    (
      await req('users/' + created.data.id, 'PATCH', {
        ...input,
        permissions: ['approve:daily_reports', ownSubmissionPermission],
      })
    ).status,
    200,
  );
  assert.equal(
    (await req('daily_reports/' + made.data.id, 'PATCH', { status: 'Approved' }, cookie)).status,
    200,
  );
  const approved = await req('daily_reports/' + made.data.id, 'GET', null, cookie);
  assert.equal(approved.data.report.reviewed_by, created.data.id);
  const foreign = await req('daily_reports', 'POST', { ...report, project_id: other.id });
  assert.equal(foreign.status, 201);
  assert.equal(
    (await req('daily_reports/' + foreign.data.id, 'PATCH', { status: 'Approved' }, cookie)).status,
    404,
  );
  assert.equal(
    (await req('users/' + created.data.id, 'PATCH', { ...input, active: false })).status,
    200,
  );
  assert.equal((await req('data', 'GET', null, cookie)).status, 401);
});
test('manager assignment validates before write and duplicate email is rejected', async () => {
  const input = {
    name: 'Test Manager',
    email: 'manager@test.example',
    password: 'Test-password-123!',
    role: 'project_manager',
    project_ids: ['missing'],
    permissions: null,
  };
  assert.equal((await req('users', 'POST', input)).status, 400);
  assert(!(await req('users')).data.some((u) => u.email === input.email));
  const { data } = await req('data');
  input.project_ids = [data.projects[1].id];
  assert.equal((await req('users', 'POST', input)).status, 201);
  assert.equal((await req('users', 'POST', input)).status, 409);
  assert.equal(
    (
      await req('users', 'POST', {
        ...input,
        email: 'bad-permission@test.example',
        permissions: ['unknown'],
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await req('users', 'POST', {
        ...input,
        email: 'finance@test.example',
        permissions: ['approve:expenses'],
      })
    ).status,
    400,
  );
  const login = await req('login', 'POST', { email: input.email, password: input.password });
  const scoped = await req('data', 'GET', null, login.cookie);
  assert.equal(scoped.data.projects.length, 1);
  assert(scoped.data.expenses.length > 0);
});

test('Head Office Accountant covers new sites and office books while operational access stays scoped', async () => {
  const [assigned] = (await req('data?include=projects')).data.projects;
  const credentials = {
    name: 'Head Office Accountant',
    email: 'head-office-accountant@test.example',
    password: 'Head-office-accountant-test-123!',
    role: 'accountant',
    project_ids: [assigned.id],
    head_office_accounts: true,
  };
  assert.equal((await req('users', 'POST', { ...credentials, role: 'engineer' })).status, 400);
  const user = await req('users', 'POST', credentials);
  assert.equal(user.status, 201);
  assert(user.data.effective_permissions.includes('approve:site_advances'));
  const office = (await req('login', 'POST', credentials)).cookie;
  const siteCredentials = {
    ...credentials,
    email: 'site-accountant@test.example',
    head_office_accounts: false,
  };
  assert.equal((await req('users', 'POST', siteCredentials)).status, 201);
  const site = (await req('login', 'POST', siteCredentials)).cookie;
  const project = await req('projects', 'POST', {
    name: 'New site after accountant setup',
    code: 'HQ-FUTURE-1',
    type: 'Building',
    province: assigned.province,
    district: assigned.district,
    location: 'Test site',
    client: 'Test client',
    manager: 'Test manager',
    budget: 0,
    start_date: '2025-01-01',
    end_date: '2025-12-31',
  });
  assert.equal(project.status, 201);
  const future = project.data.id;
  const accountingProjects = (
    await req('data?include=projects&context=accounts', 'GET', null, office)
  ).data.projects;
  assert(accountingProjects.some((row) => row.id === future));
  const operational = (await req('records/projects', 'GET', null, office)).data.records;
  assert.deepEqual(
    operational.map((row) => row.id),
    [assigned.id],
  );
  assert.equal((await req('users', 'GET', null, office)).status, 403);
  const party = (
    await req(
      'commerce/parties',
      'POST',
      { name: 'Head Office test supplier', type: 'Supplier' },
      office,
    )
  ).data;
  const draft = {
    project_id: 'head-office',
    party_id: party.id,
    type: 'Purchase',
    number: 'OFFICE-1',
    bill_date: '2025-02-01',
    due_date: '2025-02-28',
    discount: '0',
    tax_rate: '0',
    lines: [{ description: 'Office supplies', quantity: '1', unit: 'set', rate: '500' }],
  };
  assert.equal((await req('commerce/bills', 'POST', draft, site)).status, 403);
  const officeBill = await req('commerce/bills', 'POST', draft, office);
  assert.equal(officeBill.status, 201);
  assert.equal(officeBill.data.project_id, null);
  assert.equal(
    (
      await req(
        'commerce/bills/' + officeBill.data.id,
        'PATCH',
        { ...draft, notes: 'Updated draft' },
        office,
      )
    ).status,
    200,
  );
  const posting = await req('commerce/bills/' + officeBill.data.id, 'PATCH', { status: 'Posted' });
  assert.equal(posting.status, 200);
  const officePayment = await req(
    'commerce/payments',
    'POST',
    {
      project_id: 'head-office',
      party_id: party.id,
      direction: 'Paid',
      payment_date: '2025-02-02',
      amount: '500',
      method: 'Cash',
      reference: 'HQ-ACCESS-PAY-1',
      bill_id: officeBill.data.id,
    },
    office,
  );
  assert.equal(officePayment.status, 201);
  const futureDraft = { ...draft, project_id: future, number: 'HQ-FUTURE-1' };
  assert.equal((await req('commerce/bills', 'POST', futureDraft, site)).status, 403);
  assert.equal((await req('commerce/bills', 'POST', futureDraft, office)).status, 201);
  const officeBooks = (await req('commerce', 'GET', null, office)).data;
  assert.equal(officeBooks.bills.find((row) => row.id === officeBill.data.id).outstanding, '0.00');
  assert(
    officeBooks.journal_vouchers.some(
      (row) => row.project_id === null && row.source_type === 'Payment',
    ),
  );
  const siteBooks = (await req('commerce', 'GET', null, site)).data;
  assert(!siteBooks.bills.some((row) => row.project_id === null || row.project_id === future));
  assert(!siteBooks.payments.some((row) => row.project_id === null));
  const expenseInput = {
    project_id: 'head-office',
    expense_date: '2025-02-03',
    category: 'Office',
    description: 'Office expense test',
    amount: '100',
  };
  assert.equal((await req('expenses', 'POST', expenseInput, site)).status, 403);
  const expense = await req('expenses', 'POST', expenseInput, office);
  assert.equal(expense.status, 201);
  assert.equal(expense.data.project_id, null);
  assert.equal(
    (await req('expenses/' + expense.data.id, 'PATCH', { status: 'Approved' })).status,
    200,
  );
  assert(
    !(await req('records/expenses', 'GET', null, site)).data.records.some(
      (row) => row.id === expense.data.id,
    ),
  );
  assert.equal(
    (await req('users/' + user.data.id, 'PATCH', { ...credentials, head_office_accounts: false }))
      .status,
    200,
  );
  assert(
    !(await req('commerce', 'GET', null, office)).data.bills.some(
      (row) => row.project_id === null || row.project_id === future,
    ),
  );
});
