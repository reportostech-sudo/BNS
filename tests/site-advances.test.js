import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { waitForServer } from './server-ready.js';

let child;
const base = 'http://127.0.0.1:13297/api/';
const password = 'Site-advances-test-123!';
const receipt = Buffer.from('%PDF-1.4\nSite expense receipt\n');

async function request(path, actor, method = 'GET', body) {
  const response = await fetch(base + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(actor ? { Cookie: actor.cookie, 'X-CSRF-Token': actor.csrf } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const json = response.headers.get('content-type').startsWith('application/json');
  return {
    status: response.status,
    data: json ? await response.json() : Buffer.from(await response.arrayBuffer()),
    cookie: response.headers.get('set-cookie')?.split(';')[0],
    headers: response.headers,
  };
}

async function login(email) {
  const response = await request('login', null, 'POST', { email, password });
  assert.equal(response.status, 200);
  return { cookie: response.cookie, csrf: response.data.csrf_token, id: response.data.user.id };
}

before(async () => {
  child = spawn(process.execPath, ['server.js'], {
    env: {
      ...process.env,
      PORT: '13297',
      HOST: '127.0.0.1',
      DATABASE_URL: '',
      COMMERCE_EPHEMERAL: 'true',
      ADMIN_EMAIL: 'advances-admin@test.example',
      ADMIN_PASSWORD: password,
    },
    stdio: 'pipe',
  });
  await waitForServer(child);
});
after(() => child?.kill());

test('site advance reservations, independent review, and approved expense recording', async () => {
  const admin = await login('advances-admin@test.example');
  const { data } = await request('data?include=projects', admin);
  const [project, otherProject] = data.projects;

  async function createActor(name, role, projectIds, permissions = null, headOffice = false) {
    const email = name + '@test.example';
    const response = await request('users', admin, 'POST', {
      name,
      role,
      email,
      password,
      project_ids: projectIds,
      permissions,
      head_office_accounts: headOffice,
    });
    assert.equal(response.status, 201);
    return login(email);
  }

  const [manager, reviewer, outsider, headOffice] = await Promise.all([
    createActor('advance-manager', 'project_manager', [project.id]),
    createActor('advance-reviewer', 'accountant', [project.id], ['approve:site_advances']),
    createActor('advance-outsider', 'accountant', [otherProject.id], ['approve:site_advances']),
    createActor('advance-head-office', 'accountant', [], null, true),
  ]);
  const disbursement = {
    project_id: project.id,
    manager_id: manager.id,
    reviewer_id: reviewer.id,
    issued_on: '2025-01-02',
    amount: '200000.00',
    disbursement_reference: 'CASH-001',
    submission_id: randomUUID(),
  };
  assert.equal((await request('site-advances', manager, 'POST', disbursement)).status, 403);
  const outOfScope = await request('site-advances', admin, 'POST', {
    ...disbursement,
    reviewer_id: outsider.id,
  });
  assert.equal(outOfScope.status, 400);
  const issued = await request('site-advances', admin, 'POST', disbursement);
  assert.equal(issued.status, 201);
  assert.deepEqual((await request('site-advances', admin, 'POST', disbursement)).data, issued.data);
  const path = 'site-advances/' + issued.data.id;
  const readBalance = async () => (await request('site-advances', manager)).data.records[0];
  assert.equal((await readBalance()).balance_minor, 20_000_000);
  assert.deepEqual((await request('site-advances', outsider)).data.records, []);

  const bill = {
    expense_date: '2025-01-03',
    amount: '125000.25',
    project_id: project.id,
    category: 'Materials',
    payee: 'Site Supplier',
    bill_reference: 'INV-1',
    description: 'Site materials',
    attachment: { name: 'invoice.pdf', data: receipt.toString('base64') },
    submission_id: randomUUID(),
  };
  assert.equal(
    (await request(path + '/claims', manager, 'POST', { ...bill, attachment: undefined })).status,
    400,
  );
  assert.equal(
    (await request(path + '/claims', manager, 'POST', { ...bill, amount: '25.001' })).status,
    400,
  );
  assert.equal((await request(path + '/claims', reviewer, 'POST', bill)).status, 403);
  const concurrent = await Promise.all([
    request(path + '/claims', manager, 'POST', bill),
    request(path + '/claims', manager, 'POST', {
      ...bill,
      bill_reference: 'INV-2',
      submission_id: randomUUID(),
    }),
  ]);
  assert.deepEqual(concurrent.map((r) => r.status).sort(), [201, 409]);
  const claim = concurrent.find((response) => response.status === 201).data;
  const pending = await readBalance();
  const billReference = pending.claims[0].bill_reference;
  const findBill = 'search?type=site-advances&q=' + encodeURIComponent(billReference);
  assert.equal((await request(findBill, manager)).data.results[0].id, claim.id);
  assert.equal((await request(findBill, reviewer)).data.results[0].id, claim.id);
  assert.deepEqual((await request(findBill, outsider)).data.results, []);
  assert(
    (await request('attention', reviewer)).data.some(
      (item) => item.id === claim.id && item.kind === 'site-advance-bill' && item.review_required,
    ),
  );
  assert(!(await request('attention', outsider)).data.some((item) => item.id === claim.id));
  assert.equal(pending.balance_minor, 20_000_000);
  assert.equal(pending.pending_minor, 12_500_025);
  assert.equal(pending.available_minor, 7_499_975);
  assert.equal(pending.claims[0].attachment_bytes, undefined);
  const matchingExpenses = 'records/expenses?project_id=' + project.id + '&limit=1';
  const funding = async () => (await request(matchingExpenses, manager)).data.funding_totals;
  assert.equal(Number((await funding()).advance_pending), 125_000.25);
  assert.equal(
    (await request('expenses/' + claim.id, admin, 'PATCH', { status: 'Approved' })).status,
    403,
  );
  const claimPath = path + '/claims/' + claim.id;
  const attachment = await request(claimPath + '/attachment', reviewer);
  assert.equal(attachment.headers.get('content-type'), 'application/pdf');
  assert.match(attachment.headers.get('content-disposition'), /^attachment/);
  assert.deepEqual(attachment.data, receipt);
  assert.equal((await request(claimPath + '/attachment', outsider)).status, 404);
  for (const actor of [admin, reviewer]) {
    const preview = await request(claimPath + '/attachment?preview=1', actor);
    assert.equal(preview.status, 200);
    assert.equal(preview.headers.get('content-type'), 'application/pdf');
    assert.match(preview.headers.get('content-disposition'), /^inline/);
    assert.equal(preview.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.equal(preview.headers.get('cache-control'), 'private, no-store');
    assert.deepEqual(preview.data, receipt);
  }
  assert.equal((await request(claimPath + '/attachment?preview=1', outsider)).status, 404);
  for (const actor of [admin, manager]) {
    assert.equal(
      (await request(claimPath + '/review', actor, 'PATCH', { status: 'Approved' })).status,
      403,
    );
  }
  assert.equal(
    (await request(claimPath + '/review', reviewer, 'PATCH', { status: 'Rejected' })).status,
    400,
  );
  const rejected = await request(claimPath + '/review', reviewer, 'PATCH', {
    status: 'Rejected',
    note: 'Please clarify the purchase.',
  });
  assert.equal(rejected.status, 200);
  assert(!(await request('attention', reviewer)).data.some((item) => item.id === claim.id));
  assert.equal((await readBalance()).available_minor, 20_000_000);

  const corrected = {
    ...bill,
    bill_reference: pending.claims[0].bill_reference,
    amount: '50000.25',
    submission_id: randomUUID(),
  };
  const resubmitted = await request(path + '/claims', manager, 'POST', corrected);
  assert.equal(resubmitted.status, 201);
  assert.deepEqual(
    (await request(path + '/claims', manager, 'POST', corrected)).data,
    resubmitted.data,
  );
  const reviewPath = path + '/claims/' + resubmitted.data.id + '/review';
  const approvals = await Promise.all([
    request(reviewPath, reviewer, 'PATCH', { status: 'Approved' }),
    request(reviewPath, reviewer, 'PATCH', { status: 'Approved' }),
  ]);
  assert(approvals.every((response) => response.status === 200));
  const approved = await readBalance();
  assert.equal(approved.approved_minor, 5_000_025);
  assert.equal(approved.pending_minor, 0);
  assert.equal(approved.balance_minor, 14_999_975);
  const expenses = (await request('data?include=expenses', admin)).data.expenses;
  const posted = expenses.filter((row) => row.id === approvals[0].data.expense_id);
  assert.equal(posted.length, 1);
  assert.equal(posted[0].status, 'Approved');
  assert.equal(Number(posted[0].amount), 50_000.25);
  assert.equal(posted[0].category, 'Materials');
  assert.equal(posted[0].funding_source, 'site_advance');
  assert.equal(posted[0].paid_on, corrected.expense_date);
  assert.equal(Number((await funding()).advance_paid), 50_000.25);

  const paymentRequest = {
    project_id: project.id,
    expense_date: '2025-01-04',
    category: 'Office',
    description: 'Order needed at the site',
    amount: '1234.56',
    funding_source: 'head_office',
    payment_recipient: 'Site Supplier',
    submission_id: randomUUID(),
  };
  const requested = await request('expenses', manager, 'POST', paymentRequest);
  assert.equal(requested.status, 201);
  assert.equal(
    (await request('expenses', manager, 'POST', paymentRequest)).data.id,
    requested.data.id,
  );
  assert.equal(Number((await funding()).office_pending), 1_234.56);
  const expensePath = 'expenses/' + requested.data.id;
  assert(
    (await request('attention', headOffice)).data.some(
      (item) =>
        item.id === requested.data.id &&
        item.kind === 'head-office-expense' &&
        item.review_required,
    ),
  );
  const searchRequest = await request('search?type=expenses&q=Site%20Supplier', headOffice);
  assert(searchRequest.data.results.some((item) => item.id === requested.data.id));
  const directRecord = await request('records/expenses?record_id=' + requested.data.id, headOffice);
  assert.deepEqual(
    directRecord.data.records.map(({ id }) => id),
    [requested.data.id],
  );
  const payment = { action: 'record_payment', paid_on: '2025-01-05', payment_reference: 'HQ-01' };
  assert.equal((await request(expensePath, headOffice, 'PATCH', payment)).status, 409);
  assert.equal((await request(expensePath, manager, 'PATCH', payment)).status, 403);
  assert.equal((await request(expensePath, manager, 'PATCH', { status: 'Approved' })).status, 403);
  assert.equal((await request(expensePath, reviewer, 'PATCH', { status: 'Approved' })).status, 403);
  assert.equal(
    (await request(expensePath, headOffice, 'PATCH', { status: 'Approved' })).status,
    200,
  );
  assert.equal(Number((await funding()).office_to_pay), 1_234.56);
  assert(
    (await request('attention', headOffice)).data.some(
      (item) => item.id === requested.data.id && !item.review_required,
    ),
  );
  assert.equal(Number((await funding()).office_paid), 0);
  const payments = await Promise.all([
    request(expensePath, headOffice, 'PATCH', payment),
    request(expensePath, headOffice, 'PATCH', payment),
  ]);
  assert(payments.every((response) => response.status === 200));
  assert.equal(
    (await request(expensePath, headOffice, 'PATCH', { ...payment, payment_reference: 'HQ-02' }))
      .status,
    409,
  );
  assert.equal(Number((await funding()).office_to_pay), 0);
  assert.equal(Number((await funding()).office_paid), 1_234.56);
  assert(
    !(await request('attention', headOffice)).data.some((item) => item.id === requested.data.id),
  );
  assert.equal((await readBalance()).balance_minor, approved.balance_minor);

  assert.equal((await request('site-advances', headOffice)).data.records[0].id, issued.data.id);
  assert.equal((await request(claimPath + '/attachment?preview=1', headOffice)).status, 200);
  assert.equal(
    (await request(reviewPath, headOffice, 'PATCH', { status: 'Approved' })).status,
    403,
  );
  const reassigned = await request(path + '/reviewer', admin, 'PATCH', {
    reviewer_id: headOffice.id,
  });
  assert.equal(reassigned.status, 200);
  assert.equal((await request(claimPath + '/attachment', reviewer)).status, 404);
  assert.equal((await readBalance()).reviewer_id, headOffice.id);
  assert.equal((await request('site-advances', headOffice)).data.records[0].can_review, true);
});

test('a site advance manager can review their bill only when assigned and granted self-approval', async () => {
  const admin = await login('advances-admin@test.example');
  const {
    data: {
      projects: [project],
    },
  } = await request('data?include=projects', admin);
  const input = {
    name: 'Self reviewing site manager',
    email: 'own-site-advances@test.example',
    password,
    role: 'project_manager',
    project_ids: [project.id],
    permissions: ['approve:site_advances'],
  };
  const created = await request('users', admin, 'POST', input);
  assert.equal(created.status, 201);
  const manager = await login(input.email);
  const disbursement = {
    project_id: project.id,
    manager_id: manager.id,
    reviewer_id: manager.id,
    issued_on: '2025-01-02',
    amount: '5000.00',
    disbursement_reference: 'CASH-SELF-01',
    submission_id: randomUUID(),
  };
  assert.equal((await request('site-advances', admin, 'POST', disbursement)).status, 400);
  const grant = { ...input, permissions: ['approve:site_advances', 'approve:own_submissions'] };
  const user = 'users/' + manager.id;
  assert.equal((await request(user, admin, 'PATCH', grant)).status, 200);
  const issued = await request('site-advances', admin, 'POST', disbursement);
  assert.equal(issued.status, 201);
  const claims = 'site-advances/' + issued.data.id + '/claims';
  const made = await request(claims, manager, 'POST', {
    expense_date: '2025-01-03',
    amount: '500.00',
    project_id: project.id,
    category: 'Materials',
    payee: 'Site Supplier',
    bill_reference: 'SELF-INV-1',
    description: 'Site work materials',
    attachment: { name: 'invoice.pdf', data: receipt.toString('base64') },
    submission_id: randomUUID(),
  });
  assert.equal(made.status, 201);
  const claim = claims + '/' + made.data.id + '/review';
  assert.equal((await request(user, admin, 'PATCH', input)).status, 200);
  assert.equal((await request(claim, manager, 'PATCH', { status: 'Approved' })).status, 403);
  assert.equal((await request(user, admin, 'PATCH', grant)).status, 200);
  const approved = await request(claim, manager, 'PATCH', { status: 'Approved' });
  assert.equal(approved.status, 200);
  const records = (await request('site-advances', manager)).data.records;
  assert.equal(
    records.find((advance) => advance.id === issued.data.id).claims[0].reviewed_by,
    manager.id,
  );
});
