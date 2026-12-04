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
});

test('supplier PAN rejects duplicate creates, updates and concurrent submissions while allowing blank PAN', async () => {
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
    ['A', 'B'].map((label) =>
      req('commerce/parties', 'POST', {
        name: 'Concurrent PAN Supplier ' + label,
        type: 'Supplier',
        pan: '610273530',
      }),
    ),
  );
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  for (const label of ['A', 'B'])
    assert.equal(
      (
        await req('commerce/parties', 'POST', {
          name: 'Blank PAN Supplier ' + label,
          type: 'Supplier',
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
