import { waitForServer } from './server-ready.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { calculateBill, receivedPOQueue } from '../commerce.js';
let child, adminCookie;
const base = 'http://127.0.0.1:13097/api/';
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
      PORT: '13097',
      DATABASE_URL: '',
      COMMERCE_EPHEMERAL: 'true',
      ADMIN_EMAIL: 'admin@test.example',
      ADMIN_USERNAME: 'admin',
      ADMIN_PASSWORD: 'Test-admin-password-123!',
    },
    stdio: 'pipe',
  });
  await waitForServer(child);
  const login = await req('login', 'POST', {
    username: 'admin',
    password: 'Test-admin-password-123!',
  });
  adminCookie = login.cookie;
});
after(() => child?.kill());

test('project customers and payment plans follow timeline changes without posting transactions', async () => {
  const [project, other] = (await req('data')).data.projects;
  const projectLink = 'commerce/project-customers/' + project.id;
  const link = await req(projectLink, 'PATCH', { party_id: null });
  assert.equal(link.status, 200, JSON.stringify(link.data));
  const partyId = link.data.party_id;
  assert.equal((await req(projectLink, 'PATCH', { party_id: null })).data.party_id, partyId);
  const stageBody = {
    title: 'Payment milestone',
    start_date: '2026-11-01',
    end_date: '2026-11-15',
    progress: 0,
    weight: 1,
  };
  const stage = await req('timeline', 'POST', { ...stageBody, project_id: project.id });
  const otherStage = await req('timeline', 'POST', { ...stageBody, project_id: other.id });
  assert.equal(stage.status, 201, JSON.stringify(stage.data));
  assert.equal(otherStage.status, 201, JSON.stringify(otherStage.data));
  const endpoint = 'commerce/customer-payment-plans';
  const input = {
    project_id: project.id,
    party_id: partyId,
    description: 'Interim work payment',
    trigger_type: 'Milestone',
    milestone_id: stage.data.id,
    offset_days: 5,
    expected_amount: '25000.00',
  };
  assert.equal(
    (await req(endpoint, 'POST', { ...input, milestone_id: otherStage.data.id })).status,
    400,
  );
  assert.equal((await req(endpoint, 'POST', { ...input, party_id: other.id })).status, 409);
  const plan = await req(endpoint, 'POST', input);
  assert.equal(plan.status, 201, JSON.stringify(plan.data));
  const readPlan = async () =>
    (await req('commerce')).data.customer_payment_plans.find((row) => row.id === plan.data.id);
  assert.equal((await readPlan()).target_date, '2026-11-20');
  assert.equal((await readPlan()).estimated, true);
  const moved = await req('timeline/' + stage.data.id, 'PATCH', {
    action: 'reschedule',
    start_date: '2026-11-05',
    version: stage.data.version,
  });
  assert.equal(moved.status, 200, JSON.stringify(moved.data));
  assert.equal((await readPlan()).target_date, '2026-11-24');
  const completed = await req('timeline/' + stage.data.id, 'PATCH', {
    action: 'progress',
    progress: 100,
    version: moved.data.version,
  });
  assert.equal(completed.status, 200, JSON.stringify(completed.data));
  const expected = new Date(Date.parse(completed.data.actual_finish) + 5 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  assert.equal((await readPlan()).target_date, expected);
  assert.equal((await readPlan()).estimated, false);
  assert.equal(
    (await req(endpoint + '/' + plan.data.id, 'PATCH', { ...input, status: 'Closed' })).status,
    200,
  );
  assert.equal((await readPlan()).status, 'Closed');
  const { bills, payments } = (await req('commerce')).data;
  assert.equal(
    bills.some((row) => row.party_id === partyId),
    false,
  );
  assert.equal(
    payments.some((row) => row.party_id === partyId),
    false,
  );
});

test('line rounding, discount and tax are calculated on server; invalid amounts rejected', () => {
  const b = calculateBill({
    lines: [{ description: 'Concrete', quantity: '1.005', unit: 'm³', rate: '1.00' }],
    tax_rate: '0',
    discount: '0',
  });
  assert.equal(b.total, '1.01');
  const c = calculateBill({
    lines: [{ description: 'Cement', quantity: '10', unit: 'bags', rate: '1000' }],
    discount: '100',
    tax_rate: '13',
  });
  assert.equal(c.subtotal, '10000.00');
  assert.equal(c.tax, '1287.00');
  assert.equal(c.total, '11187.00');
  const precise = calculateBill({
    lines: [{ description: 'Aggregate', quantity: '1.125', unit: 'm³', rate: '10.005' }],
    tax_rate: '13.125',
  });
  assert.equal(precise.lines[0].rate, '10.005');
  assert.equal(precise.subtotal, '11.26');
  assert.equal(precise.tax_rate, '13.125');
  assert.equal(precise.tax, '1.48');
  assert.equal(precise.total, '12.74');
  assert.throws(() => calculateBill({ lines: [], tax_rate: 0 }));
  assert.throws(() =>
    calculateBill({ lines: [{ description: 'Bad', quantity: '-1', unit: 'm', rate: '100' }] }),
  );
  assert.throws(() =>
    calculateBill({
      lines: [{ description: 'Bad', quantity: '1', unit: 'm', rate: '100' }],
      discount: '101',
    }),
  );
});
test('purchase lifecycle supports partial payments, advance allocation and reversible voids', async () => {
  const project = (await req('data')).data.projects[0];
  const party = (
    await req('commerce/parties', 'POST', {
      name: 'API Test Supplier',
      type: 'Supplier',
      pan: 'TEST-001',
    })
  ).data;
  const input = {
    project_id: project.id,
    party_id: party.id,
    type: 'Purchase',
    number: 'PUR-TEST-001',
    bill_date: '2026-10-23',
    due_date: '2026-11-23',
    discount: '0',
    tax_rate: '0',
    lines: [{ description: 'Aggregate', quantity: '10', unit: 'm³', rate: '1000' }],
    total: '1',
  };
  const created = await req('commerce/bills', 'POST', input);
  assert.equal(created.status, 201);
  assert.equal(created.data.total, '10000.00');
  const bill = created.data;
  assert.equal(
    (await req('commerce/bills/' + bill.id, 'PATCH', { ...input, notes: 'Reviewed draft' })).status,
    200,
  );
  const payment = {
    project_id: project.id,
    party_id: party.id,
    direction: 'Paid',
    payment_date: '2026-10-23',
    amount: '4000',
    method: 'Cash',
    reference: 'TEST-PAY-01',
    bill_id: bill.id,
  };
  assert.equal(
    (await req('commerce/payments', 'POST', payment)).status,
    400,
    'cannot settle draft',
  );
  assert.equal(
    (await req('commerce')).data.payments.length,
    0,
    'failed settlement rolls back payment',
  );
  assert.equal((await req('commerce/bills/' + bill.id, 'PATCH', { status: 'Posted' })).status, 200);
  assert.equal(
    (await req('commerce/bills/' + bill.id, 'PATCH', { ...input, notes: 'Attempted posted edit' }))
      .status,
    409,
  );
  assert.equal((await req('commerce/payments', 'POST', payment)).status, 201);
  let state = (await req('commerce')).data;
  assert.equal(state.bills.find((b) => b.id === bill.id).outstanding, '6000.00');
  assert.equal(
    (await req('commerce/payments', 'POST', payment)).status,
    409,
    'reference cannot be reused',
  );
  assert.equal(
    (
      await req('commerce/payments', 'POST', {
        ...payment,
        reference: 'OVERPAY',
        amount: '6000.01',
      })
    ).status,
    400,
    'overpayment rejected',
  );
  const advance = await req('commerce/payments', 'POST', {
    ...payment,
    bill_id: '',
    reference: 'ADV-01',
    amount: '7000',
  });
  assert.equal(advance.status, 201);
  assert.equal(
    (
      await req('commerce/allocations', 'POST', {
        payment_id: advance.data.id,
        bill_id: bill.id,
        amount: '6000',
      })
    ).status,
    201,
  );
  state = (await req('commerce')).data;
  assert.equal(state.bills.find((b) => b.id === bill.id).outstanding, '0.00');
  assert.equal(state.payments.find((p) => p.id === advance.data.id).unallocated, '1000.00');
  assert.equal(
    (await req('commerce/bills/' + bill.id, 'PATCH', { status: 'Voided', reason: 'Correction' }))
      .status,
    409,
    'cannot void settled bill',
  );
  assert.equal(
    (
      await req('commerce/payments/' + advance.data.id, 'PATCH', {
        status: 'Voided',
        reason: 'Entered wrong payment',
      })
    ).status,
    200,
  );
  state = (await req('commerce')).data;
  assert.equal(state.bills.find((b) => b.id === bill.id).outstanding, '6000.00');
});
test('journal vouchers require balanced lines and independent posting', async () => {
  const project = (await req('data')).data.projects[0],
    createdUser = await req('users', 'POST', {
      name: 'Journal Preparer',
      email: 'journal-preparer@example.test',
      password: 'Test-journal-password-123!',
      role: 'accountant',
      permissions: ['view:commerce', 'create:journals'],
      project_ids: [project.id],
    });
  assert.equal(createdUser.status, 201);
  const login = await req(
      'login',
      'POST',
      { email: 'journal-preparer@example.test', password: 'Test-journal-password-123!' },
      null,
    ),
    state = await req('commerce'),
    cash = state.data.ledger_accounts.find((account) => account.system_key === 'cash'),
    equity = state.data.ledger_accounts.find((account) => account.system_key === 'equity');
  assert(cash && equity);
  const unbalanced = await req(
    'commerce/journals',
    'POST',
    {
      project_id: project.id,
      voucher_no: 'JV-TEST-BAD',
      voucher_date: '2026-11-10',
      description: 'Unbalanced opening test',
      lines: [
        { account_id: cash.id, debit: 100, credit: 0 },
        { account_id: equity.id, debit: 0, credit: 90 },
      ],
    },
    login.cookie,
  );
  assert.equal(unbalanced.status, 400);
  const draft = await req(
    'commerce/journals',
    'POST',
    {
      project_id: project.id,
      voucher_no: 'JV-TEST-001',
      voucher_date: '2026-11-10',
      description: 'Opening cash introduced',
      lines: [
        { account_id: cash.id, debit: 1000, credit: 0, memo: 'Cash opening' },
        { account_id: equity.id, debit: 0, credit: 1000, memo: 'Opening equity' },
      ],
    },
    login.cookie,
  );
  assert.equal(draft.status, 201, JSON.stringify(draft.data));
  assert.equal(
    (await req('commerce/journals/' + draft.data.id, 'PATCH', { status: 'Posted' }, login.cookie))
      .status,
    403,
  );
  assert.equal(
    (await req('commerce/journals/' + draft.data.id, 'PATCH', { status: 'Posted' })).status,
    200,
  );
  const posted = await req('commerce');
  assert.equal(
    posted.data.journal_vouchers.find((voucher) => voucher.id === draft.data.id).status,
    'Posted',
  );
});
test('period locking, TDS filing references and bank reconciliation are controlled', async () => {
  const project = (await req('data')).data.projects[0],
    party = (
      await req('commerce/parties', 'POST', {
        name: 'Control Test Party',
        type: 'Supplier',
        pan: 'CTRL-001',
      })
    ).data,
    period = await req('commerce/periods', 'POST', {
      name: 'Closed control period',
      period_from: '2025-01-01',
      period_to: '2025-01-31',
    });
  assert.equal(period.status, 201);
  assert.equal(
    (
      await req('commerce/periods/' + period.data.id, 'PATCH', {
        status: 'Closed',
        note: 'Month reviewed and closed',
      })
    ).status,
    200,
  );
  const closedBill = await req('commerce/bills', 'POST', {
    project_id: project.id,
    party_id: party.id,
    type: 'Purchase',
    number: 'CLOSED-PUR-001',
    bill_date: '2025-01-15',
    due_date: '2025-01-31',
    lines: [{ description: 'Closed item', quantity: 1, unit: 'nos', rate: 100 }],
  });
  assert.equal(closedBill.status, 409);

  const tds = await req('commerce/tds', 'POST', {
    project_id: project.id,
    party_id: party.id,
    reference: 'TDS-CTRL-001',
    transaction_date: '2026-11-10',
    category: 'Contract payment',
    gross_amount: 10000,
    rate: 1.5,
  });
  assert.equal(tds.status, 201);
  assert.equal(tds.data.tax_amount, '150.00');
  assert.equal(
    (
      await req('commerce/tds/' + tds.data.id, 'PATCH', {
        status: 'Deposited',
        voucher_no: 'TDS-V-001',
        voucher_date: '2026-11-11',
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await req('commerce/tds/' + tds.data.id, 'PATCH', {
        status: 'Filed',
        submission_no: 'SUB-001',
        transaction_no: 'TXN-001',
      })
    ).status,
    200,
  );

  const payment = await req('commerce/payments', 'POST', {
    project_id: project.id,
    party_id: party.id,
    direction: 'Paid',
    payment_date: '2026-11-10',
    amount: 500,
    method: 'Bank transfer',
    reference: 'BANK-PAY-CTRL-001',
  });
  assert.equal(payment.status, 201);
  const bankLine = await req('commerce/bank-lines', 'POST', {
    project_id: project.id,
    account_name: 'Main bank',
    statement_date: '2026-11-10',
    reference: 'BANK-STMT-CTRL-001',
    description: 'Supplier payment',
    debit: 500,
    credit: 0,
  });
  assert.equal(bankLine.status, 201);
  assert.equal(
    (
      await req('commerce/bank-lines/' + bankLine.data.id, 'PATCH', {
        payment_id: payment.data.id,
      })
    ).status,
    200,
  );
});
test('fixed assets post depreciation and adjustment notes require independent posting', async () => {
  const project = (await req('data')).data.projects[0];
  const asset = await req('commerce/assets', 'POST', {
    project_id: project.id,
    asset_code: 'FA-TEST-001',
    name: 'Concrete mixer',
    category: 'Plant',
    purchase_date: '2026-11-01',
    cost: 120000,
    residual_value: 12000,
    useful_life_months: 36,
    location: 'Main site',
    custodian: 'Site supervisor',
  });
  assert.equal(asset.status, 201, JSON.stringify(asset.data));
  assert.equal(
    (
      await req('commerce/assets/' + asset.data.id, 'PATCH', {
        action: 'Depreciate',
        depreciation_date: '2026-11-30',
      })
    ).status,
    200,
  );
  let state = (await req('commerce')).data;
  assert.equal(
    state.fixed_assets.find((item) => item.id === asset.data.id).accumulated_depreciation,
    '3000.00',
  );
  assert(
    state.journal_vouchers.some(
      (voucher) => voucher.source_type === 'Depreciation' && voucher.status === 'Posted',
    ),
  );

  const party = (
      await req('commerce/parties', 'POST', {
        name: 'Adjustment Test Supplier',
        type: 'Supplier',
        pan: 'ADJ-001',
      })
    ).data,
    user = await req('users', 'POST', {
      name: 'Adjustment Preparer',
      email: 'adjustment-preparer@example.test',
      password: 'Test-adjustment-password-123!',
      role: 'accountant',
      permissions: ['view:commerce', 'manage:accounting_adjustments'],
      project_ids: [project.id],
    });
  assert.equal(user.status, 201);
  const login = await req(
      'login',
      'POST',
      { email: 'adjustment-preparer@example.test', password: 'Test-adjustment-password-123!' },
      null,
    ),
    note = await req(
      'commerce/adjustments',
      'POST',
      {
        project_id: project.id,
        party_id: party.id,
        adjustment_type: 'Credit note',
        transaction_type: 'Purchase',
        note_number: 'PCN-TEST-001',
        note_date: '2026-11-30',
        net_amount: 1000,
        tax_amount: 130,
        reason: 'Supplier rate correction',
      },
      login.cookie,
    );
  assert.equal(note.status, 201, JSON.stringify(note.data));
  assert.equal(
    (await req('commerce/adjustments/' + note.data.id, 'PATCH', { status: 'Posted' }, login.cookie))
      .status,
    403,
  );
  assert.equal(
    (await req('commerce/adjustments/' + note.data.id, 'PATCH', { status: 'Posted' })).status,
    200,
  );
  state = (await req('commerce')).data;
  assert.equal(
    state.accounting_adjustments.find((item) => item.id === note.data.id).status,
    'Posted',
  );
  assert(state.journal_vouchers.some((voucher) => voucher.source_id === note.data.id));
});
test('sales receipts must match direction, party, project; concurrent settlements cannot overpay', async () => {
  const projects = (await req('data')).data.projects;
  const party = (await req('commerce/parties', 'POST', { name: 'API Test Client', type: 'Client' }))
    .data;
  const created = await req('commerce/bills', 'POST', {
    project_id: projects[1].id,
    party_id: party.id,
    type: 'Sale',
    number: 'SALE-TEST-01',
    bill_date: '2026-10-23',
    due_date: '2026-10-30',
    lines: [{ description: 'Certified work', quantity: '1', unit: 'LS', rate: '100' }],
  });
  const bill = created.data;
  assert.equal(created.status, 201);
  await req('commerce/bills/' + bill.id, 'PATCH', { status: 'Posted' });
  const payment = {
    project_id: projects[1].id,
    party_id: party.id,
    direction: 'Received',
    payment_date: '2026-10-23',
    amount: '75',
    method: 'Bank transfer',
    reference: 'RECEIPT-01',
    bill_id: bill.id,
  };
  assert.equal(
    (await req('commerce/payments', 'POST', { ...payment, direction: 'Paid' })).status,
    400,
  );
  assert.equal(
    (await req('commerce/payments', 'POST', { ...payment, project_id: projects[0].id })).status,
    400,
  );
  const outcomes = await Promise.all([
    req('commerce/payments', 'POST', payment),
    req('commerce/payments', 'POST', { ...payment, reference: 'RECEIPT-02' }),
  ]);
  assert.deepEqual(outcomes.map((r) => r.status).sort(), [201, 400]);
  assert.equal(
    (await req('commerce')).data.bills.find((b) => b.id === bill.id).outstanding,
    '25.00',
  );
});
test('accounts enforce permissions, assigned project scope and approval actions', async () => {
  const projects = (await req('data')).data.projects;
  const manager = {
    name: 'Accounts Manager',
    email: 'accounts.manager@test.example',
    password: 'Test-password-123!',
    role: 'project_manager',
    project_ids: [projects[0].id],
    permissions: null,
  };
  assert.equal((await req('users', 'POST', manager)).status, 201);
  const login = await req('login', 'POST', { email: manager.email, password: manager.password });
  const cookie = login.cookie;
  const state = (await req('commerce', 'GET', null, cookie)).data;
  assert(state.bills.every((b) => b.project_id === projects[0].id));
  assert(state.payments.every((p) => p.project_id === projects[0].id));
  assert(!state.allocations.some((a) => !state.payments.some((p) => p.id === a.payment_id)));
  const sale = (await req('commerce')).data.bills.find((b) => b.type === 'Sale');
  assert.equal(
    (await req('commerce/bills/' + sale.id, 'PATCH', { status: 'Posted' }, cookie)).status,
    403,
  );
  assert.equal((await req('commerce/payments', 'POST', {}, cookie)).status, 403);
  const supervisor = {
    ...manager,
    name: 'Supervisor',
    email: 'accounts.supervisor@test.example',
    role: 'site_supervisor',
  };
  await req('users', 'POST', supervisor);
  const s = await req('login', 'POST', { email: supervisor.email, password: supervisor.password });
  assert.equal((await req('commerce', 'GET', null, s.cookie)).status, 403);
  const directory = await req('commerce/parties', 'GET', null, s.cookie);
  assert.equal(directory.status, 200);
  assert(directory.data.some((party) => party.type === 'Supplier'));
  assert(directory.data.every((party) => !('pan' in party) && !('phone' in party)));
  assert.equal(
    (
      await req(
        'commerce/parties',
        'POST',
        {
          name: 'Unauthorized supplier',
          type: 'Supplier',
        },
        s.cookie,
      )
    ).status,
    403,
  );
});

test('PAN is unique across suppliers and customers on create and edit, including concurrent submissions', async () => {
  const first = await req('commerce/parties', 'POST', {
    name: 'PAN Unique Supplier',
    type: 'Supplier',
    pan: '610273528',
  });
  assert.equal(first.status, 201);
  const duplicate = await req('commerce/parties', 'POST', {
    name: 'PAN Duplicate Supplier',
    type: 'Supplier',
    pan: ' 610 273528 ',
  });
  assert.equal(duplicate.status, 409);
  assert.match(duplicate.data.error, /PAN/);
  const customer = await req('commerce/parties', 'POST', {
    name: 'PAN Customer',
    type: 'Client',
    pan: 'VAT-610273528',
  });
  assert.equal(customer.status, 201);
  assert.equal(
    (
      await req('commerce/parties', 'POST', {
        name: 'PAN Duplicate Cross-Type Supplier',
        type: 'Supplier',
        pan: ' vat-610 273528 ',
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await req('commerce/parties/' + customer.data.id, 'PATCH', {
        name: 'PAN Customer',
        type: 'Client',
        pan: '610273528',
      })
    ).status,
    409,
  );
  const second = await req('commerce/parties', 'POST', {
    name: 'PAN Other Supplier',
    type: 'Supplier',
    pan: '610273529',
  });
  assert.equal(second.status, 201);
  assert.equal(
    (
      await req('commerce/parties/' + second.data.id, 'PATCH', {
        name: 'PAN Other Supplier',
        type: 'Supplier',
        pan: '610273528',
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await req('commerce/parties/' + first.data.id, 'PATCH', {
        name: 'PAN Unique Supplier Edited',
        type: 'Supplier',
        pan: '610273528',
      })
    ).status,
    200,
  );
  const results = await Promise.all(
    ['Supplier', 'Client'].map((type) =>
      req('commerce/parties', 'POST', {
        name: 'Concurrent PAN ' + type,
        type,
        pan: '610273530',
      }),
    ),
  );
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  for (const type of ['Supplier', 'Client'])
    assert.equal(
      (
        await req('commerce/parties', 'POST', {
          name: 'Blank PAN ' + type,
          type,
          pan: '',
        })
      ).status,
      201,
    );
});

test('received PO queue excludes unreceived orders and follows invoice, verification and payment stages', () => {
  const order = {
      id: 'po',
      project_id: 'p',
      request_id: 'r',
      quantity: 30,
      unit_rate: 100,
      tax_rate: 13,
      supplier_name: 'Supplier',
    },
    receipt = {
      purchase_order_id: 'po',
      grn_no: 'GRN-1',
      receipt_date: '2026-11-02',
      accepted_quantity: 25,
      rejected_quantity: 2,
      received_by_name: 'Storekeeper',
    };
  assert.deepEqual(receivedPOQueue({ orders: [order] }), []);
  let queue = receivedPOQueue({
    orders: [order],
    receipts: [receipt],
    requests: [{ id: 'r', item_description: 'Cement', unit: 'bag' }],
  });
  assert.equal(queue[0].stage, 'Awaiting invoice');
  assert.equal(queue[0].accepted_quantity, 25);
  assert.equal(queue[0].expected_total, 2825);
  assert.equal(queue[0].remaining_quantity, 5);
  assert.equal(queue[0].verified_by_name, 'Storekeeper');
  const bill = {
    id: 'b',
    type: 'Purchase',
    purchase_order_id: 'po',
    status: 'Draft',
    lines: [{ quantity: 25 }],
    outstanding: '0',
  };
  assert.equal(
    receivedPOQueue({ orders: [order], receipts: [receipt], bills: [bill] })[0].stage,
    'Invoice verification',
  );
  assert.equal(
    receivedPOQueue({
      orders: [order],
      receipts: [receipt],
      bills: [{ ...bill, status: 'Posted', outstanding: '2825' }],
    })[0].stage,
    'Payment pending',
  );
  assert.equal(
    receivedPOQueue({
      orders: [order],
      receipts: [receipt],
      bills: [{ ...bill, status: 'Posted', outstanding: '0' }],
    })[0].stage,
    'Paid',
  );
  assert.equal(
    receivedPOQueue({
      orders: [order],
      receipts: [receipt, { ...receipt, accepted_quantity: 5 }],
      bills: [{ ...bill, status: 'Posted' }],
    })[0].stage,
    'Receipt changed · review',
  );
  assert.equal(
    receivedPOQueue({
      orders: [order],
      receipts: [receipt],
      bills: [{ ...bill, status: 'Voided' }],
    })[0].stage,
    'Awaiting invoice',
  );
});

test('named bank accounts post to their own ledger and reconcile split receipts with independent review', async () => {
  const [site] = (await req('data')).data.projects;
  const office = {
    name: 'Treasury Reviewer',
    email: 'treasury-reviewer@example.test',
    password: 'Test-treasury-password-123!',
    role: 'accountant',
    head_office_accounts: true,
    project_ids: [site.id],
  };
  assert.equal((await req('users', 'POST', office)).status, 201);
  const reviewer = (await req('login', 'POST', { email: office.email, password: office.password }))
    .cookie;
  assert(reviewer);
  const ledger = await req('commerce/accounts', 'POST', {
    code: '1011',
    name: 'Treasury test bank',
    type: 'Asset',
  });
  assert.equal(ledger.status, 201, JSON.stringify(ledger.data));
  const bank = await req('commerce/bank-accounts', 'POST', {
    bank_name: 'Test Bank',
    branch: 'Test branch',
    nickname: 'Operating',
    last_four: '0024',
    ledger_account_id: ledger.data.id,
  });
  assert.equal(bank.status, 201, JSON.stringify(bank.data));
  const numberPath = 'commerce/bank-accounts/' + bank.data.id;
  assert.deepEqual((await req(numberPath)).data, { account_number: null });
  assert.equal((await req(numberPath, 'PATCH', { account_number: 'bad0031' })).status, 400);
  const savedNumber = await req(
    numberPath,
    'PATCH',
    { account_number: '0012-3456 0031' },
    reviewer,
  );
  assert.equal(savedNumber.status, 200);
  assert.equal(savedNumber.data.last_four, '0031');
  assert(!('account_number' in savedNumber.data));
  assert.deepEqual((await req(numberPath, 'GET', null, reviewer)).data, {
    account_number: '001234560031',
  });
  const customer = await req('commerce/parties', 'POST', {
    name: 'Treasury test client',
    type: 'Client',
  });
  assert.equal(customer.status, 201, JSON.stringify(customer.data));
  const receipt = {
    project_id: site.id,
    party_id: customer.data.id,
    direction: 'Received',
    payment_date: '2027-01-02',
    amount: '100.000',
    method: 'Bank transfer',
    reference: 'TREASURY-R1',
  };
  assert.equal((await req('commerce/payments', 'POST', receipt)).status, 400);
  const payment = await req('commerce/payments', 'POST', {
    ...receipt,
    bank_account_id: bank.data.id,
  });
  assert.equal(payment.status, 201, JSON.stringify(payment.data));
  const state = (await req('commerce')).data;
  const voucher = state.journal_vouchers.find(
    (row) => row.source_type === 'Payment' && row.source_id === payment.data.id,
  );
  const bankLine = state.journal_lines.find(
    (line) => line.voucher_id === voucher.id && line.account_id === ledger.data.id,
  );
  assert(bankLine);
  assert.equal(bankLine.debit, '100.00');

  const importBody = {
    bank_account_id: bank.data.id,
    file: {
      name: 'statement.csv',
      data: Buffer.from(
        'Date,Reference,Withdrawal,Deposit\n2027-01-03,001,0,40\n2027-01-04,002,0,60\n',
      ).toString('base64'),
    },
    columns: {
      statement_date: 'Date',
      reference: 'Reference',
      debit: 'Withdrawal',
      credit: 'Deposit',
    },
  };
  const preview = await req('commerce/bank-import', 'POST', { ...importBody, preview: true });
  assert.equal(preview.status, 201, JSON.stringify(preview.data));
  assert.deepEqual(
    preview.data.records.map((line) => line.reference),
    ['001', '002'],
  );
  assert.equal(
    (await req('commerce')).data.bank_statement_lines.filter(
      (line) => line.bank_account_id === bank.data.id,
    ).length,
    0,
  );
  assert.deepEqual((await req('commerce/bank-import', 'POST', importBody)).data, {
    inserted: 2,
    duplicates: 0,
  });
  assert.deepEqual((await req('commerce/bank-import', 'POST', importBody)).data, {
    inserted: 0,
    duplicates: 2,
  });

  const entries = (await req('commerce')).data.bank_statement_lines.filter(
    (line) => line.bank_account_id === bank.data.id,
  );
  const match = (entry, value) =>
    req('commerce/bank-transactions/' + entry.id, 'PATCH', {
      allocations: [{ journal_line_id: bankLine.id, amount: value }],
    });
  assert.equal((await match(entries[0], '41.00')).status, 409);
  assert.equal((await match(entries[0], '40.00')).status, 200);
  assert.equal((await match(entries[1], '60.00')).status, 200);

  const reconciliation = await req('commerce/bank-reconciliations', 'POST', {
    bank_account_id: bank.data.id,
    period_from: '2027-01-01',
    period_to: '2027-01-31',
    statement_opening: '0.00',
    statement_closing: '100.00',
  });
  assert.equal(reconciliation.status, 201, JSON.stringify(reconciliation.data));
  const reviewPath = 'commerce/bank-reconciliations/' + reconciliation.data.id;
  assert.equal((await req(reviewPath, 'PATCH', { action: 'approve' })).status, 409);
  assert.equal((await req(reviewPath, 'PATCH', { action: 'approve' }, reviewer)).status, 200);
  assert.equal(
    (await req('commerce/bank-transactions/' + entries[0].id, 'PATCH', { unmatch: true })).status,
    409,
  );
  assert.equal(
    (
      await req('commerce/payments/' + payment.data.id, 'PATCH', {
        status: 'Voided',
        reason: 'Test void',
      })
    ).status,
    409,
  );
  assert.deepEqual((await req('commerce/bank-import', 'POST', importBody)).data, {
    inserted: 0,
    duplicates: 2,
  });

  const scoped = await req('login', 'POST', {
    email: 'accounts.manager@test.example',
    password: 'Test-password-123!',
  });
  const scopedData = (await req('commerce', 'GET', null, scoped.cookie)).data;
  assert(scopedData.bank_accounts.some((row) => row.id === bank.data.id));
  assert(!scopedData.bank_accounts.some((row) => 'account_number' in row));
  assert.equal((await req(numberPath, 'GET', null, scoped.cookie)).status, 403);
  assert.equal(
    (await req(numberPath, 'PATCH', { account_number: '12345678' }, scoped.cookie)).status,
    403,
  );
  assert(!scopedData.bank_statement_lines.some((row) => row.bank_account_id === bank.data.id));
  assert.equal(scopedData.bank_match_allocations.length, 0);
});

test('finance instruments track independent LC deadlines, revisions and in-app reminders', async () => {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kathmandu' });
  const input = {
    project_id: 'head-office',
    kind: 'Letter of credit',
    bank_name: 'Test Bank',
    reference: 'LC-001',
    purpose: 'Equipment import',
    currency: 'USD',
    face_amount: '1000.00',
    owner: 'Treasury Reviewer',
    issued_on: today,
    expires_on: today,
    latest_shipment_on: today,
    status: 'Active',
    rule_set: 'UCP 600',
  };
  const created = await req('commerce/finance-instruments', 'POST', input);
  assert.equal(created.status, 201, JSON.stringify(created.data));
  assert.equal(created.data.terms.settlement_due_on, null);
  const path = 'commerce/finance-instruments/' + created.data.id;
  const amended = await req(path, 'PATCH', { ...input, revision: 1, note: 'Amendment received' });
  assert.equal(amended.status, 200, JSON.stringify(amended.data));
  assert.equal(amended.data.revision, 2);
  assert.equal((await req(path, 'PATCH', { ...input, revision: 1 })).status, 409);
  const revisions = (await req('commerce')).data.finance_instrument_revisions;
  assert.deepEqual(
    revisions.filter((row) => row.instrument_id === created.data.id).map((row) => row.revision),
    [1, 2],
  );
  const attention = (await req('attention')).data;
  assert(
    attention.some(
      (row) => row.kind === 'finance-deadline' && row.id.startsWith(created.data.id + ':'),
    ),
  );
  assert.equal((await req(path, 'PATCH', { ...input, revision: 2, status: 'Closed' })).status, 200);
  assert(!(await req('attention')).data.some((row) => row.id.startsWith(created.data.id + ':')));
});
