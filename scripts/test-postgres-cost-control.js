import ExcelJS from 'exceljs';
import { verifyPostgresHttp } from './verify-postgres-http.js';
import { createCommerce } from '../commerce.js';
import { createRecordStore } from '../record-store.js';
import { createAttention } from '../attention.js';
import { createAuthThrottle } from '../auth-throttle.js';
import { createProcurement } from '../procurement.js';
import { createProjectDocuments } from '../project-documents.js';
import { createTimeline } from '../timeline.js';
import { createProjectControls } from '../project-controls.js';
import { createMaterialTransfers } from '../material-transfers.js';
import { createMaterialUse } from '../material-use.js';
import { createSiteResources } from '../site-resources.js';
import { createCorrespondence } from '../correspondence.js';
import { createPayroll } from '../payroll.js';
import { removeTaskFiles } from '../task-files.js';
import { createLabour } from '../labour.js';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import pg from '../postgres.js';
import assert from 'node:assert/strict';
import { applySchema } from '../schema-setup.js';
import { createCostControl } from '../cost-control.js';
import { seed } from '../seed.js';
// TEST_DATABASE_URL must refer to an administrative connection on a disposable test cluster.
const name = 'nirman_cost_test_' + randomUUID().replaceAll('-', '');
let config, owner, admin;
if (process.env.TEST_DATABASE_URL) {
  config = { connectionString: process.env.TEST_DATABASE_URL };
  admin = new pg.Client(config);
  await admin.connect();
  owner = (await admin.query('SELECT current_user AS name')).rows[0].name;
} else {
  const secret = JSON.parse(await readFile('data/local-postgres/credentials.json', 'utf8'));
  config = {
    host: '127.0.0.1',
    port: 55432,
    user: 'nirman_cluster_admin',
    password: secret.admin,
    database: 'postgres',
  };
  admin = new pg.Client(config);
  await admin.connect();
  owner = 'nirman_app';
  config = { ...config, user: 'nirman_app', password: secret.app };
}
let pool,
  created = false;
try {
  await admin.query('CREATE DATABASE "' + name + '" OWNER "' + owner.replaceAll('"', '""') + '"');
  created = true;
  if (config.connectionString) {
    const url = new URL(config.connectionString);
    url.pathname = '/' + name;
    pool = new pg.Pool({ connectionString: url.href });
  } else pool = new pg.Pool({ ...config, database: name });
  const client = await pool.connect();
  try {
    await applySchema(client);
  } finally {
    client.release();
  }
  const project = seed().projects[0],
    user = { id: randomUUID(), name: 'Cost test administrator', role: 'director' },
    expense = randomUUID(),
    party = randomUUID(),
    bill = randomUUID();
  await pool.query('INSERT INTO users(id,name,email,password_hash,role) VALUES($1,$2,$3,$4,$5)', [
    user.id,
    user.name,
    'cost-test@test.invalid',
    'not-a-login-hash',
    user.role,
  ]);
  const keys = Object.keys(project);
  await pool.query(
    'INSERT INTO projects(' +
      keys.join(',') +
      ') VALUES(' +
      keys.map((_, i) => '$' + (i + 1)).join(',') +
      ')',
    Object.values(project),
  );
  await pool.query(
    "INSERT INTO expenses(id,project_id,expense_date,category,description,amount,status,submitted_by) VALUES($1,$2,'2026-10-29','Materials','Synthetic cost source',500,'Approved',$3)",
    [expense, project.id, user.id],
  );
  await pool.query("INSERT INTO parties(id,name,type) VALUES($1,'Synthetic supplier','Supplier')", [
    party,
  ]);
  await pool.query(
    "INSERT INTO bills(id,project_id,party_id,type,number,bill_date,due_date,lines,subtotal,discount,tax_rate,tax,total,status) VALUES($1,$2,$3,'Purchase','TEST-COST-001','2026-10-29','2026-10-29','[]',1000,0,0,0,1000,'Posted')",
    [bill, project.id, party],
  );
  const service = createCostControl({ pool, memory: {}, labour: {} }),
    call = (opts) =>
      service.handle({
        project_id: project.id,
        method: 'GET',
        user,
        allowed: (id) => id === project.id,
        ...opts,
      });
  const source = (await call({})).sources[0];
  await call({
    method: 'POST',
    body: {
      action: 'review',
      source_type: 'Expense',
      source_id: expense,
      source_hash: source.hash,
      version: 0,
      allocations: [{ bill_id: bill, amount: '300.00' }],
      additional_cost: '200.00',
      excluded_cost: '0.00',
      confirmed: true,
      note: 'Synthetic split coverage check',
    },
  });
  assert.equal((await call({})).summary.reviewed_cost, '1200.00');
  const plan = {
    action: 'plan',
    version: 0,
    cost_budget: '2000.00',
    remaining_estimate: '500.00',
    note: 'Synthetic initial plan',
  };
  const concurrency = await Promise.allSettled([
    call({ method: 'POST', body: plan }),
    call({ method: 'POST', body: plan }),
  ]);
  assert.equal(concurrency.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(concurrency.find((r) => r.status === 'rejected').reason.status, 409);
  assert.equal((await call({})).summary.forecast, '1700.00');
  const restarted = createCostControl({ pool, memory: {}, labour: {} });
  assert.equal(
    (await restarted.handle({ project_id: project.id, method: 'GET', user, allowed: () => true }))
      .summary.reviewed_cost,
    '1200.00',
  );
  await pool.query("UPDATE bills SET status='Voided' WHERE id=$1", [bill]);
  const stale = await call({});
  assert.equal(stale.summary.unreviewed_count, 1);
  assert.equal(stale.summary.reviewed_additional_cost, '0.00');
  assert.equal(stale.history.length, 2);
  await assert.rejects(
    call({ user: { id: randomUUID(), role: 'driver' } }),
    (e) => e.status === 403,
  );
  const labour = createLabour ? await createLabour({ pool, memory: {} }) : null,
    checker = { id: randomUUID(), name: 'Attendance checker', role: 'project_manager' };
  await pool.query('INSERT INTO users(id,name,email,password_hash,role) VALUES($1,$2,$3,$4,$5)', [
    checker.id,
    checker.name,
    'checker@test.invalid',
    'not-a-login-hash',
    checker.role,
  ]);
  const labourCall = (opts) =>
    labour.handle({
      path: '/api/labour',
      method: 'GET',
      body: {},
      user,
      allowed: (id) => id === project.id,
      ...opts,
    });
  const w = await labourCall({
    path: '/api/labour/workers',
    method: 'POST',
    body: {
      project_id: project.id,
      name: 'Attendance test worker',
      trade: 'Mason',
      daily_rate: '1000',
      standard_hours: 8,
      overtime_rate: 0,
    },
  });
  const a = await labourCall({
    path: '/api/labour/attendance',
    method: 'POST',
    body: {
      worker_id: w.id,
      work_date: '2026-10-23',
      attendance_status: 'Present',
      work_status: 'Working',
      hours: 8,
      overtime_hours: 0,
    },
  });
  assert.equal((await call({})).sources.find((r) => r.type === 'Labour').eligible, false);
  await labourCall({
    path: '/api/labour/attendance/' + a.id + '/verification',
    method: 'PATCH',
    user: checker,
    body: { status: 'Verified', version: 1, note: 'Checked attendance against site log' },
  });
  const verified = await labourCall({});
  assert.equal(verified.attendance[0].verification_status, 'Verified');
  assert.equal(verified.attendance[0].earned, '1000.00');
  assert.equal(verified.reviews.length, 1);
  assert.equal((await call({})).sources.find((r) => r.type === 'Labour').eligible, true);
  const payroll = createPayroll({ pool }),
    payrollCall = (opts) =>
      payroll.handle({
        method: 'GET',
        project_id: project.id,
        body: {},
        user,
        allowed: (id) => id === project.id,
        ...opts,
      });
  await labourCall({
    path: '/api/labour/payments',
    method: 'POST',
    body: {
      worker_id: w.id,
      payment_date: '2026-10-23',
      kind: 'Advance',
      amount: '100.00',
      method: 'Cash',
      reference: 'TEST-ADVANCE-001',
    },
  });
  const batch = await payrollCall({
    method: 'POST',
    body: {
      action: 'prepare',
      period_from: '2026-10-23',
      period_to: '2026-10-23',
      note: 'Synthetic payroll snapshot',
    },
  });
  let payrollData = await payrollCall({});
  const payrollLine = payrollData.lines[0];
  assert.equal(payrollLine.payable, '900.00');
  await assert.rejects(
    payrollCall({
      method: 'POST',
      body: {
        action: 'prepare',
        period_from: '2026-10-23',
        period_to: '2026-10-23',
        note: 'Duplicate reservation test',
      },
    }),
    /No unbatched/,
  );
  const payBody = {
    action: 'payment',
    batch_id: batch.id,
    line_id: payrollLine.id,
    payment_date: '2026-10-23',
    amount: '450.00',
    method: 'Cash',
    reference: 'TEST-PAYROLL-001',
    receipt_note: 'Synthetic signed receipt',
    reconciled: true,
    proof: [{ name: 'test-receipt.pdf', data: Buffer.from('%PDF-1.4\n%%EOF').toString('base64') }],
  };
  await assert.rejects(payrollCall({ method: 'POST', body: payBody }), (e) => e.status === 409);
  await assert.rejects(
    payrollCall({
      method: 'POST',
      body: { action: 'approve', batch_id: batch.id, version: 1, note: 'Self approval test' },
    }),
    (e) => e.status === 403,
  );
  await payrollCall({
    method: 'POST',
    user: checker,
    body: {
      action: 'approve',
      batch_id: batch.id,
      version: 1,
      note: 'Checked verified attendance and payroll totals',
    },
  });
  await assert.rejects(
    payrollCall({ method: 'POST', body: { ...payBody, amount: '1000.00' } }),
    /exceeds/,
  );
  const payment = await payrollCall({ method: 'POST', body: payBody });
  assert.equal((await payrollCall({ method: 'POST', body: payBody })).replayed, true);
  assert.equal((await payrollCall({})).lines[0].payable, '450.00');
  const stored = (await pool.query('SELECT * FROM labour_payments WHERE id=$1', [payment.id]))
    .rows[0];
  assert.equal(stored.proof.length, 1);
  assert.equal(
    (await payroll.file(stored.proof[0].id, user, () => true)).bytes.toString(),
    '%PDF-1.4\n%%EOF',
  );
  await assert.rejects(
    payroll.file(stored.proof[0].id, { role: 'driver' }, () => true),
    (e) => e.status === 403,
  );
  await assert.rejects(
    payrollCall({ method: 'POST', body: { ...payBody, amount: '400.00' } }),
    (e) => e.status === 409,
  );
  await assert.rejects(
    payrollCall({
      method: 'POST',
      body: {
        action: 'cancel',
        batch_id: batch.id,
        version: 2,
        note: 'Cannot cancel paid payroll',
      },
    }),
    (e) => e.status === 409,
  );
  await payrollCall({ method: 'POST', body: { ...payBody, reference: 'TEST-PAYROLL-002' } });
  assert.equal((await payrollCall({})).lines[0].payable, '0.00');
  assert.equal(
    Number(
      (
        await pool.query(
          "SELECT sum(amount) AS total FROM labour_payments WHERE worker_id=$1 AND status='Recorded'",
          [w.id],
        )
      ).rows[0].total,
    ),
    1000,
  );
  const resources = await createSiteResources({ pool, memory: {} }),
    stockCall = (body) =>
      resources.handle({
        path: '/api/site-resources/' + (body.material_id ? 'material-transactions' : 'materials'),
        method: 'POST',
        body,
        user,
        allowed: (id) => id === project.id,
      });
  const material = await stockCall({
    project_id: project.id,
    name: 'Material custody test',
    category: 'Cement',
    unit: 'bag',
    store_location: 'Test store',
    opening_stock: 200,
    minimum: 0,
  });
  const originalIssue = await stockCall({
      material_id: material.id,
      transaction_date: '2026-10-23',
      type: 'Issue',
      quantity: 100,
      reference: 'ISS-CUSTODY-1',
      party: 'Test work team',
    }),
    useService = createMaterialUse({ pool, memory: {} }),
    useCall = (opts) =>
      useService.handle({
        method: 'GET',
        project_id: project.id,
        body: {},
        user,
        allowed: (id) => id === project.id,
        ...opts,
      });
  const useBody = {
    action: 'record',
    issue_id: originalIssue.id,
    type: 'Consumed',
    quantity: '60.000000',
    event_date: '2026-10-23',
    reference: 'USE-CUSTODY-1',
    note: 'Synthetic site use',
  };
  const consume = await useCall({ method: 'POST', body: useBody });
  let useData = await useCall({});
  assert.equal(useData.issues.find((i) => i.id === originalIssue.id).held, '40.000000');
  assert.equal(useData.events.find((e) => e.id === consume.id).status, 'Pending');
  await useCall({
    method: 'POST',
    user: checker,
    body: { action: 'approve', event_id: consume.id, version: 1, note: 'Verified site use' },
  });
  const waste = await useCall({
    method: 'POST',
    body: { ...useBody, type: 'Waste', quantity: '10', reference: 'WASTE-CUSTODY-1' },
  });
  await assert.rejects(
    useCall({
      method: 'POST',
      body: { ...useBody, type: 'Returned', quantity: '31', reference: 'TOO-MUCH-RETURN' },
    }),
    (e) => e.status === 409,
  );
  await assert.rejects(
    useCall({
      method: 'POST',
      body: { action: 'approve', event_id: waste.id, version: 1, note: 'Self approval test' },
    }),
    (e) => e.status === 403,
  );
  await useCall({
    method: 'POST',
    user: checker,
    body: { action: 'approve', event_id: waste.id, version: 1, note: 'Checked damaged stock' },
  });
  const returnBody = {
      ...useBody,
      type: 'Returned',
      quantity: '20',
      reference: 'RETURN-CUSTODY-1',
    },
    returned = await useCall({ method: 'POST', body: returnBody });
  assert.equal((await useCall({ method: 'POST', body: returnBody })).replayed, true);
  const materialStock = async () =>
    Number(
      (await resources.data(user, () => true)).materials.find((m) => m.id === material.id).stock,
    );
  assert.equal(await materialStock(), 100);
  const returnApproval = {
    action: 'approve',
    event_id: returned.id,
    version: 1,
    note: 'Verified received stock',
  };
  await assert.rejects(useCall({ method: 'POST', body: returnApproval }), (e) => e.status === 403);
  await useCall({ method: 'POST', user: checker, body: returnApproval });
  await assert.rejects(
    useCall({ method: 'POST', user: checker, body: returnApproval }),
    (e) => e.status === 409,
  );
  assert.equal(await materialStock(), 120);
  await stockCall({
    material_id: material.id,
    transaction_date: '2026-10-23',
    type: 'Issue',
    quantity: 120,
    reference: 'ISS-CUSTODY-2',
    party: 'Another team',
  });
  await assert.rejects(
    useCall({
      method: 'POST',
      user: checker,
      body: {
        action: 'reverse',
        event_id: returned.id,
        version: 2,
        note: 'Insufficient stock reversal test',
      },
    }),
    (e) => e.status === 409,
  );
  await stockCall({
    material_id: material.id,
    transaction_date: '2026-10-23',
    type: 'Receipt',
    quantity: 120,
    reference: 'RECEIPT-CUSTODY-1',
  });
  await useCall({
    method: 'POST',
    user: checker,
    body: { action: 'reverse', event_id: returned.id, version: 2, note: 'Correct mistaken return' },
  });
  assert.equal(await materialStock(), 100);
  await useCall({
    method: 'POST',
    user: checker,
    body: { action: 'reverse', event_id: consume.id, version: 2, note: 'Correct consumption' },
  });
  await useCall({
    method: 'POST',
    user: checker,
    body: {
      action: 'reverse',
      event_id: waste.id,
      version: 2,
      note: 'Correct waste classification',
    },
  });
  const race = await Promise.allSettled(
    ['A', 'B'].map((ref) =>
      useCall({
        method: 'POST',
        body: { ...useBody, quantity: '70', reference: 'CONCURRENT-' + ref },
      }),
    ),
  );
  assert.equal(race.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(race.find((r) => r.status === 'rejected').reason.status, 409);
  const legacyIssue = await stockCall({
    material_id: material.id,
    transaction_date: '2026-10-23',
    type: 'Issue',
    quantity: 20,
    reference: 'ISS-LEGACY-1',
    party: 'Legacy team',
  });
  await pool.query('UPDATE material_transactions SET custody_tracked=false WHERE id=$1', [
    legacyIssue.id,
  ]);
  await assert.rejects(
    useCall({
      method: 'POST',
      body: { ...useBody, issue_id: legacyIssue.id, reference: 'LEGACY-BLOCK' },
    }),
    (e) => e.status === 409,
  );
  const baseline = await useCall({
    method: 'POST',
    user: checker,
    body: {
      action: 'baseline',
      issue_id: legacyIssue.id,
      held: '8',
      note: 'Counted eight bags after reconciling historic use and returns',
      confirmed: true,
    },
  });
  assert.equal(await materialStock(), 80);
  const legacyReturn = await useCall({
    method: 'POST',
    body: { ...returnBody, issue_id: legacyIssue.id, quantity: '8', reference: 'RETURN-LEGACY-1' },
  });
  assert.equal(await materialStock(), 80);
  await useCall({
    method: 'POST',
    user: checker,
    body: { action: 'approve', event_id: legacyReturn.id, version: 1, note: 'Verified return' },
  });
  assert.equal(await materialStock(), 88);
  await assert.rejects(
    useCall({
      method: 'POST',
      user: checker,
      body: {
        action: 'reverse',
        event_id: baseline.id,
        version: 1,
        note: 'Cannot reverse baseline while a later return is active',
      },
    }),
    (e) => e.status === 409,
  );
  await useCall({
    method: 'POST',
    user: checker,
    body: {
      action: 'reverse',
      event_id: legacyReturn.id,
      version: 2,
      note: 'Correct legacy return',
    },
  });
  await useCall({
    method: 'POST',
    user: checker,
    body: {
      action: 'reverse',
      event_id: baseline.id,
      version: 1,
      note: 'Correct legacy opening count',
    },
  });
  assert.equal(await materialStock(), 80);
  await assert.rejects(useCall({ user: { role: 'driver' } }), (e) => e.status === 403);
  await assert.rejects(useCall({ allowed: () => false }), (e) => e.status === 404);
  console.log(
    'PostgreSQL material use passed: custody balances, consumption, waste and return approvals, linked returns, replay protection, correction stock guards, concurrent use and legacy reconciliation.',
  );
  const fuelDrum = await stockCall({
    project_id: project.id,
    name: 'Excavator diesel',
    category: 'Fuel',
    unit: 'L',
    store_location: 'Drum 1',
    opening_stock: 60,
    minimum: 10,
  });
  const fuelMachine = await resources.handle({
    path: '/api/site-resources/equipment',
    method: 'POST',
    body: {
      project_id: project.id,
      name: 'Fuel stock excavator',
      category: 'Excavator',
      registration: 'DRUM-PG-01',
      ownership: 'In-house',
      opening_meter: 0,
    },
    user,
    allowed: (id) => id === project.id,
  });
  const fuelCall = (body, id, actor = user) =>
    resources.handle({
      path: '/api/site-resources/equipment-fuel-requests' + (id ? '/' + id : ''),
      method: id ? 'PATCH' : 'POST',
      body,
      user: actor,
      allowed: (projectId) => projectId === project.id,
    });
  const fuelRequests = [];
  for (const slip of ['DRUM-PG-A', 'DRUM-PG-B']) {
    const request = await fuelCall({
      equipment_id: fuelMachine.id,
      request_date: '2026-10-23',
      requested_quantity: 40,
      purpose: 'Excavation',
    });
    await fuelCall({ status: 'Approved' }, request.id, checker);
    fuelRequests.push({ request, slip });
  }
  const fuelRefills = await Promise.allSettled(
    fuelRequests.map(({ request, slip }) =>
      fuelCall(
        {
          status: 'Fulfilled',
          fulfilled_quantity: 40,
          fulfilled_date: '2026-10-23',
          receipt_reference: slip,
          fuel_stock_id: fuelDrum.id,
        },
        request.id,
      ),
    ),
  );
  assert.equal(fuelRefills.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(fuelRefills.find((r) => r.status === 'rejected').reason.status, 409);
  const filledFuel = fuelRefills.find((r) => r.status === 'fulfilled').value;
  const fuelData = await resources.data(user, (id) => id === project.id);
  assert.equal(fuelData.materials.find((m) => m.id === fuelDrum.id).stock, 20);
  assert.equal(
    fuelData.material_transactions.filter((t) => t.material_id === fuelDrum.id).length,
    1,
  );
  assert.equal(
    (await useCall({})).issues.some((issue) => issue.id === filledFuel.stock_movement_id),
    false,
  );
  console.log(
    'PostgreSQL site drum refills passed: concurrent stock deduction, linked issue and custody exclusion.',
  );
  const countMaterial = await stockCall({
      project_id: project.id,
      name: 'Physical count test material',
      category: 'Cement',
      unit: 'bag',
      store_location: 'Count test store',
      opening_stock: 40,
      minimum: 0,
    }),
    countStock = async () =>
      Number(
        (await resources.data(user, () => true)).materials.find((m) => m.id === countMaterial.id)
          .stock,
      ),
    countCall = (opts) =>
      resources.handle({
        path: '/api/site-resources/stock-counts' + (opts.id ? '/' + opts.id : ''),
        method: opts.method || 'POST',
        body: opts.body,
        user: opts.user || user,
        allowed: (id) => id === project.id,
      }),
    physical = await countCall({
      body: {
        material_id: countMaterial.id,
        count_no: 'PG-COUNT-001',
        counted_date: '2026-10-24',
        counted_quantity: 38,
        note: 'Two damaged bags found in the physical count',
      },
    });
  await assert.rejects(
    countCall({
      id: physical.id,
      method: 'PATCH',
      body: { status: 'Approved', version: 1 },
    }),
    (e) => e.status === 409,
  );
  const countRace = await Promise.allSettled(
    [1, 2].map(() =>
      countCall({
        id: physical.id,
        method: 'PATCH',
        user: checker,
        body: { status: 'Approved', version: 1, decision_note: 'Count checked at store' },
      }),
    ),
  );
  assert.equal(countRace.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(countRace.find((result) => result.status === 'rejected').reason.status, 409);
  assert.equal(await countStock(), 38);
  assert.equal(
    Number(
      (
        await pool.query(
          'SELECT count(*) AS total FROM material_transactions WHERE stock_count_id=$1',
          [physical.id],
        )
      ).rows[0].total,
    ),
    1,
  );
  const staleCount = await countCall({
    body: {
      material_id: countMaterial.id,
      count_no: 'PG-COUNT-002',
      counted_date: '2026-10-24',
      counted_quantity: 38,
    },
  });
  await stockCall({
    material_id: countMaterial.id,
    transaction_date: '2026-10-24',
    type: 'Receipt',
    quantity: 1,
    reference: 'COUNT-RACE-RECEIPT',
  });
  await assert.rejects(
    countCall({
      id: staleCount.id,
      method: 'PATCH',
      user: checker,
      body: { status: 'Approved', version: 1 },
    }),
    (e) => e.status === 409 && /Stock moved/.test(e.message),
  );
  await countCall({
    id: staleCount.id,
    method: 'PATCH',
    user: checker,
    body: { status: 'Rejected', version: 1, decision_note: 'Movement occurred after count' },
  });
  console.log(
    'PostgreSQL physical stock counts passed: independent review, one adjustment, concurrent approval guard and stale-balance rejection.',
  );
  const documentService = await createProjectDocuments({ pool, memory: {} }),
    documentCall = (opts) =>
      documentService.handle({
        method: 'GET',
        user,
        allowed: (id) => id === project.id,
        ...opts,
      }),
    drawing = await documentCall({
      method: 'POST',
      body: {
        project_id: project.id,
        title: 'PostgreSQL controlled drawing',
        category: 'Drawing',
        reference: 'PG-DWG-001',
        description: 'Controlled revision integration test',
        revision_label: 'Rev A',
        files: [
          {
            name: 'pg-controlled-drawing.pdf',
            data: Buffer.from('%PDF-1.4\n%%EOF').toString('base64'),
          },
        ],
        submission_id: randomUUID(),
      },
    }),
    correspondence = createCorrespondence({ pool, memory: {} }),
    correspondenceCall = (opts) =>
      correspondence.handle({
        method: opts.method || 'POST',
        id: opts.id,
        body: opts.body || {},
        user: opts.user || user,
        allowed: (id) => id === project.id,
      }),
    submittal = await correspondenceCall({
      body: {
        project_id: project.id,
        kind: 'Submittal',
        document_id: drawing.id,
        title: 'Submit controlled drawing',
        category: 'Drawing',
        priority: 'High',
        due_date: '2026-11-08',
      },
    }),
    firstSubmission = await correspondenceCall({
      method: 'PATCH',
      id: submittal.id,
      body: { action: 'submit', revision: 1 },
    }),
    returnedDrawing = await correspondenceCall({
      method: 'PATCH',
      id: submittal.id,
      user: checker,
      body: {
        action: 'Revise and resubmit',
        revision: firstSubmission.revision,
        review_note: 'Correct section detail',
      },
    });
  await assert.rejects(
    correspondenceCall({
      method: 'PATCH',
      id: submittal.id,
      body: { action: 'resubmit', revision: returnedDrawing.revision },
    }),
    (error) => error.status === 409,
  );
  const revisedDrawing = await documentCall({
      method: 'PATCH',
      id: drawing.id,
      body: {
        version: 1,
        revision_label: 'Rev B',
        files: [
          {
            name: 'pg-controlled-drawing-rev-b.pdf',
            data: Buffer.from('%PDF-1.4\n% revised\n%%EOF').toString('base64'),
          },
        ],
        submission_id: randomUUID(),
      },
    }),
    secondSubmission = await correspondenceCall({
      method: 'PATCH',
      id: submittal.id,
      body: { action: 'resubmit', revision: returnedDrawing.revision },
    }),
    documentApprovalRace = await Promise.allSettled(
      [1, 2].map(() =>
        correspondenceCall({
          method: 'PATCH',
          id: submittal.id,
          user: checker,
          body: {
            action: 'Approved',
            revision: secondSubmission.revision,
            review_note: 'Rev B independently checked',
          },
        }),
      ),
    );
  assert.equal(revisedDrawing.version, 2);
  assert.equal(secondSubmission.document_revision, 2);
  assert.equal(documentApprovalRace.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(
    documentApprovalRace.find((result) => result.status === 'rejected').reason.status,
    409,
  );
  const controlledVersions = (
    await pool.query('SELECT versions FROM project_documents WHERE id=$1', [drawing.id])
  ).rows[0].versions;
  assert.equal(controlledVersions[0].approval_status, 'Revise and resubmit');
  assert.equal(controlledVersions[1].approval_status, 'Approved');
  assert.equal(controlledVersions[1].submittal_number, submittal.number);
  console.log(
    'PostgreSQL controlled document submittals passed: frozen revisions, revise/resubmit gate, exact status propagation and concurrent review protection.',
  );
  const dest = {
    ...project,
    id: randomUUID(),
    code: 'TRANSFER-DEST',
    name: 'Transfer destination',
  };
  await pool.query(
    'INSERT INTO projects(' +
      keys.join(',') +
      ') VALUES(' +
      keys.map((_, i) => '$' + (i + 1)).join(',') +
      ')',
    Object.values(dest),
  );
  const destinationMaterial = await resources.handle({
    path: '/api/site-resources/materials',
    method: 'POST',
    body: {
      project_id: dest.id,
      name: material.name,
      category: 'Cement',
      unit: 'bag',
      store_location: 'Destination store',
      opening_stock: 0,
      minimum: 0,
    },
    user,
    allowed: () => true,
  });
  const transfers = createMaterialTransfers({ pool }),
    transferCall = (opts) =>
      transfers.handle({
        method: 'GET',
        body: {},
        user,
        allowed: (id) => id === project.id,
        ...opts,
      }),
    dispatch = {
      action: 'dispatch',
      request_id: randomUUID(),
      material_id: material.id,
      destination_project_id: dest.id,
      quantity: '40',
      reference: 'TRANSFER-TEST-1',
      event_date: '2026-10-29',
      note: 'Dispatched forty bags to receiving store',
    };
  const transfer = await transferCall({ method: 'POST', body: dispatch });
  assert.equal(await materialStock(), 40);
  assert.equal((await transferCall({ method: 'POST', body: dispatch })).replayed, true);
  assert.equal(await materialStock(), 40);
  const receive = {
    action: 'receive',
    request_id: randomUUID(),
    transfer_id: transfer.id,
    material_id: destinationMaterial.id,
    quantity: '15',
    event_date: '2026-10-29',
    note: 'Physically received fifteen bags',
    version: 1,
  };
  await assert.rejects(transferCall({ method: 'POST', body: receive }), (e) => e.status === 403);
  const receiver = (opts) =>
    transferCall({ user: checker, allowed: (id) => id === dest.id, ...opts });
  await receiver({ method: 'POST', body: receive });
  assert.equal((await receiver({ method: 'POST', body: receive })).replayed, true);
  let transferData = await receiver({});
  assert.equal(Number(transferData.transfers[0].remaining), 25);
  assert.equal(
    transferData.materials.some((m) => m.project_id === project.id),
    false,
  );
  assert.equal(transferData.events.length, 2);
  const receiptRace = await Promise.allSettled(
    ['A', 'B'].map((suffix) =>
      receiver({
        method: 'POST',
        body: {
          ...receive,
          request_id: randomUUID(),
          quantity: '20',
          version: 2,
          note: 'Concurrent receipt ' + suffix,
        },
      }),
    ),
  );
  assert.equal(receiptRace.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(receiptRace.find((r) => r.status === 'rejected').reason.status, 409);
  assert.equal(Number((await receiver({})).transfers[0].remaining), 5);
  await receiver({
    method: 'POST',
    body: { ...receive, request_id: randomUUID(), quantity: '5', version: 3 },
  });
  assert.equal(Number((await receiver({})).transfers[0].remaining), 0);
  const destStock = Number(
    (await pool.query('SELECT stock FROM materials WHERE id=$1', [destinationMaterial.id])).rows[0]
      .stock,
  );
  assert.equal(destStock, 40);
  assert.equal((await materialStock()) + destStock, 80);
  await assert.rejects(
    receiver({
      method: 'POST',
      body: { ...receive, request_id: randomUUID(), quantity: '1', version: 4 },
    }),
    (e) => e.status === 409,
  );
  await assert.rejects(
    transferCall({
      allowed: () => false,
      method: 'POST',
      body: { ...dispatch, request_id: randomUUID(), reference: 'NO-SCOPE' },
    }),
    (e) => e.status === 404,
  );
  await assert.rejects(
    stockCall({ ...dispatch, type: 'Transfer out', transaction_date: '2026-10-29' }),
    (e) => e.status === 409,
  );
  const dispatchRace = await Promise.allSettled(
    ['A', 'B'].map((suffix) =>
      transferCall({
        method: 'POST',
        body: {
          ...dispatch,
          request_id: randomUUID(),
          quantity: '30',
          reference: 'DISPATCH-RACE-' + suffix,
        },
      }),
    ),
  );
  assert.equal(dispatchRace.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(dispatchRace.find((r) => r.status === 'rejected').reason.status, 409);
  assert.equal(await materialStock(), 10);
  const openTransfer = (await transferCall({})).transfers.find((t) => Number(t.remaining) === 30);
  let version = openTransfer.version;
  const resolution = (action, extra = {}) => ({
    ...dispatch,
    action,
    request_id: randomUUID(),
    transfer_id: openTransfer.id,
    version,
    ...extra,
  });
  const lossRequest = resolution('request_loss', {
    quantity: '10',
    note: 'Ten bags missing on delivery; investigation reference TEST-LOSS',
  });
  await transferCall({ method: 'POST', body: lossRequest });
  assert.equal((await transferCall({ method: 'POST', body: lossRequest })).replayed, true);
  version++;
  let resolved = await transferCall({}),
    loss = resolved.losses.find((l) => l.transfer_id === openTransfer.id);
  assert.equal(Number(resolved.transfers.find((t) => t.id === openTransfer.id).remaining), 20);
  await assert.rejects(
    transferCall({ method: 'POST', body: resolution('return', { quantity: '21' }) }),
    (e) => e.status === 409,
  );
  await assert.rejects(
    receiver({ method: 'POST', body: resolution('return', { quantity: '1' }) }),
    (e) => e.status === 403,
  );
  const returnRequest = resolution('return', {
    quantity: '20',
    note: 'Twenty bags physically returned to source store',
  });
  await transferCall({ method: 'POST', body: returnRequest });
  assert.equal((await transferCall({ method: 'POST', body: returnRequest })).replayed, true);
  assert.equal(await materialStock(), 30);
  version++;
  await assert.rejects(
    transferCall({ method: 'POST', body: resolution('approve_loss', { loss_id: loss.id }) }),
    (e) => e.status === 403,
  );
  await assert.rejects(
    receiver({ method: 'POST', body: resolution('approve_loss', { loss_id: loss.id }) }),
    (e) => e.status === 403,
  );
  const approval = resolution('approve_loss', {
    loss_id: loss.id,
    note: 'Independent review confirms missing bags, delivery note TEST-LOSS',
  });
  const approvalRace = await Promise.allSettled(
    [approval, { ...approval, request_id: randomUUID() }].map((body) =>
      transferCall({ method: 'POST', user: checker, body }),
    ),
  );
  assert.equal(approvalRace.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(approvalRace.find((r) => r.status === 'rejected').reason.status, 409);
  resolved = await transferCall({});
  const closed = resolved.transfers.find((t) => t.id === openTransfer.id);
  assert.equal(Number(closed.in_transit), 0);
  assert.equal(Number(closed.returned), 20);
  assert.equal(Number(closed.lost), 10);
  assert.equal((await materialStock()) + destStock + Number(closed.lost), 80);
  const second = await transferCall({
    method: 'POST',
    body: { ...dispatch, request_id: randomUUID(), reference: 'LOSS-RELEASE-TEST', quantity: '10' },
  });
  const secondBody = (extra) => ({
    transfer_id: second.id,
    request_id: randomUUID(),
    event_date: '2026-10-29',
    note: 'Synthetic loss release check',
    ...extra,
  });
  await transferCall({
    method: 'POST',
    body: secondBody({ action: 'request_loss', quantity: '5', version: 1 }),
  });
  let secondLoss = (await transferCall({})).losses.find((l) => l.transfer_id === second.id);
  await transferCall({
    method: 'POST',
    body: secondBody({ action: 'cancel_loss', loss_id: secondLoss.id, version: 2 }),
  });
  assert.equal(
    Number((await transferCall({})).transfers.find((t) => t.id === second.id).remaining),
    10,
  );
  await transferCall({
    method: 'POST',
    body: secondBody({ action: 'request_loss', quantity: '10', version: 3 }),
  });
  secondLoss = (await transferCall({})).losses.find(
    (l) => l.transfer_id === second.id && l.status === 'Pending',
  );
  await transferCall({
    method: 'POST',
    user: checker,
    body: secondBody({ action: 'reject_loss', loss_id: secondLoss.id, version: 4 }),
  });
  await transferCall({
    method: 'POST',
    body: secondBody({ action: 'return', quantity: '10', version: 5 }),
  });
  assert.equal(await materialStock(), 30);
  let correctionData = await transferCall({});
  const receiptTarget = correctionData.events.find(
    (e) => e.transfer_id === transfer.id && e.action === 'Received' && Number(e.quantity) === 15,
  );
  const currentVersion = async (id) =>
    (await transferCall({})).transfers.find((t) => t.id === id).version;
  const correctionBody = async (id, action, extra = {}) => ({
    transfer_id: id,
    action,
    request_id: randomUUID(),
    version: await currentVersion(id),
    event_date: '2026-10-29',
    note: 'Synthetic correction after checking physical stock',
    ...extra,
  });
  const receiptRequest = await correctionBody(transfer.id, 'request_correction', {
    event_id: receiptTarget.id,
  });
  await receiver({ method: 'POST', body: receiptRequest });
  assert.equal((await receiver({ method: 'POST', body: receiptRequest })).replayed, true);
  let correction = (await receiver({})).corrections.find((c) => c.event_id === receiptTarget.id);
  await assert.rejects(
    receiver({
      method: 'POST',
      body: await correctionBody(transfer.id, 'approve_correction', {
        correction_id: correction.id,
      }),
    }),
    (e) => e.status === 403,
  );
  await assert.rejects(
    transferCall({
      method: 'POST',
      body: await correctionBody(transfer.id, 'approve_correction', {
        correction_id: correction.id,
      }),
    }),
    (e) => e.status === 403,
  );
  const approveReceipt = await correctionBody(transfer.id, 'approve_correction', {
    correction_id: correction.id,
  });
  await transferCall({ method: 'POST', allowed: () => true, body: approveReceipt });
  assert.equal(
    (await transferCall({ method: 'POST', allowed: () => true, body: approveReceipt })).replayed,
    true,
  );
  assert.equal(
    Number(
      (await pool.query('SELECT stock FROM materials WHERE id=$1', [destinationMaterial.id]))
        .rows[0].stock,
    ),
    25,
  );
  assert.equal(
    Number((await transferCall({})).transfers.find((t) => t.id === transfer.id).remaining),
    15,
  );
  await assert.rejects(
    receiver({
      method: 'POST',
      body: await correctionBody(transfer.id, 'request_correction', { event_id: receiptTarget.id }),
    }),
    (e) => e.status === 409,
  );
  const returnTarget = (await transferCall({})).events.find(
    (e) => e.transfer_id === openTransfer.id && e.action === 'Returned',
  );
  await transferCall({
    method: 'POST',
    body: await correctionBody(openTransfer.id, 'request_correction', {
      event_id: returnTarget.id,
    }),
  });
  correction = (await transferCall({})).corrections.find((c) => c.event_id === returnTarget.id);
  await transferCall({
    method: 'POST',
    user: checker,
    body: await correctionBody(openTransfer.id, 'approve_correction', {
      correction_id: correction.id,
    }),
  });
  assert.equal(await materialStock(), 10);
  const lossTarget = (await transferCall({})).events.find(
    (e) => e.transfer_id === openTransfer.id && e.action === 'Loss approved',
  );
  await transferCall({
    method: 'POST',
    body: await correctionBody(openTransfer.id, 'request_correction', { event_id: lossTarget.id }),
  });
  correction = (await transferCall({})).corrections.find((c) => c.event_id === lossTarget.id);
  const approveLossCorrection = await correctionBody(openTransfer.id, 'approve_correction', {
    correction_id: correction.id,
  });
  const correctionRace = await Promise.allSettled(
    [approveLossCorrection, { ...approveLossCorrection, request_id: randomUUID() }].map((body) =>
      transferCall({ method: 'POST', user: checker, body }),
    ),
  );
  assert.equal(correctionRace.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(correctionRace.find((r) => r.status === 'rejected').reason.status, 409);
  const correctedTransfer = (await transferCall({})).transfers.find(
    (t) => t.id === openTransfer.id,
  );
  assert.equal(Number(correctedTransfer.lost), 0);
  assert.equal(Number(correctedTransfer.remaining), 30);
  assert.equal((await transferCall({})).losses.find((l) => l.id === loss.id).status, 'Reversed');
  assert.equal((await materialStock()) + 25 + 15 + 30, 80);
  const secondReceipt = (await receiver({})).events.find(
    (e) => e.transfer_id === transfer.id && e.action === 'Received' && Number(e.quantity) === 20,
  );
  await receiver({
    method: 'POST',
    body: await correctionBody(transfer.id, 'request_correction', { event_id: secondReceipt.id }),
  });
  correction = (await receiver({})).corrections.find((c) => c.event_id === secondReceipt.id);
  await resources.handle({
    path: '/api/site-resources/material-transactions',
    method: 'POST',
    body: {
      material_id: destinationMaterial.id,
      type: 'Issue',
      quantity: 20,
      party: 'Downstream site crew',
      reference: 'CORRECTION-STOCK-GUARD',
      transaction_date: '2026-10-29',
    },
    user,
    allowed: () => true,
  });
  await assert.rejects(
    transferCall({
      method: 'POST',
      allowed: () => true,
      body: await correctionBody(transfer.id, 'approve_correction', {
        correction_id: correction.id,
      }),
    }),
    (e) => e.status === 409,
  );
  assert.equal(
    (await receiver({})).corrections.find((c) => c.id === correction.id).status,
    'Pending',
  );
  await transferCall({
    method: 'POST',
    allowed: () => true,
    body: await correctionBody(transfer.id, 'reject_correction', { correction_id: correction.id }),
  });
  await receiver({
    method: 'POST',
    body: await correctionBody(transfer.id, 'request_correction', { event_id: secondReceipt.id }),
  });
  correction = (await receiver({})).corrections.find(
    (c) => c.event_id === secondReceipt.id && c.status === 'Pending',
  );
  await receiver({
    method: 'POST',
    body: await correctionBody(transfer.id, 'cancel_correction', { correction_id: correction.id }),
  });
  assert.equal(
    Number(
      (await pool.query('SELECT stock FROM materials WHERE id=$1', [destinationMaterial.id]))
        .rows[0].stock,
    ),
    5,
  );
  const packageControls = await createProjectControls({ pool, memory: {} }),
    addPackage = (body) =>
      packageControls.handle({
        path: '/api/project-controls/cost-codes',
        method: 'POST',
        body: { project_id: project.id, name: 'Synthetic automatic work package', ...body },
        user,
        allowed: () => true,
      });
  const automaticPackages = await Promise.all([addPackage({}), addPackage({}), addPackage({})]);
  assert.deepEqual(automaticPackages.map((p) => p.code).sort(), ['WP-0001', 'WP-0002', 'WP-0003']);
  assert.equal((await addPackage({ project_id: dest.id, parent_code: '' })).code, 'WP-0001');
  const subPackage = await addPackage({ parent_code: 'WP-0001' });
  assert.equal(subPackage.code, 'WP-0004');
  assert.equal(subPackage.parent_code, 'WP-0001');
  const measurementCall = (kind, body, method = 'POST', actor = user) =>
    packageControls.handle({
      path: '/api/project-controls/' + kind,
      method,
      body,
      user: actor,
      allowed: (id) => id === project.id,
    });
  const concurrentItem = await measurementCall('boq-items', {
    project_id: project.id,
    cost_code_id: subPackage.id,
    item_no: 'PG-CONCURRENT-MB',
    description: 'Concurrent measurement approval',
    unit: 'm3',
    contract_quantity: 100,
    revised_quantity: 100,
    rate: 10,
  });
  const pendingMeasurements = [];
  for (const suffix of ['A', 'B'])
    pendingMeasurements.push(
      await measurementCall('measurements', {
        boq_item_id: concurrentItem.id,
        measurement_date: '2026-10-31',
        reference: 'PG-CONCURRENT-' + suffix,
        quantity: 60,
      }),
    );
  const measurementDecisions = await Promise.allSettled(
    pendingMeasurements.map((entry) =>
      measurementCall('measurements/' + entry.id, { status: 'Approved' }, 'PATCH', checker),
    ),
  );
  assert.equal(measurementDecisions.filter((entry) => entry.status === 'fulfilled').length, 1);
  const blockedMeasurement = measurementDecisions.find((entry) => entry.status === 'rejected');
  assert.equal(blockedMeasurement.reason.status, 409);
  assert.match(blockedMeasurement.reason.message, /revised BOQ quantity/);
  const certifiedQuantity = (
    await pool.query(
      "SELECT sum(quantity) AS total FROM work_measurements WHERE boq_item_id=$1 AND status='Approved'",
      [concurrentItem.id],
    )
  ).rows[0].total;
  assert.equal(Number(certifiedQuantity), 60);
  console.log(
    'PostgreSQL measurement concurrency passed: independent approvals cannot exceed revised BOQ quantity.',
  );
  for (const scenario of [
    { name: 'contract', gross: 60, recovery: 0, advance: 0, error: /subcontract value/ },
    { name: 'advance', gross: 30, recovery: 15, advance: 20, error: /mobilisation advance/ },
  ]) {
    const subcontract = await measurementCall('subcontract-orders', {
      project_id: project.id,
      work_order_no: 'PG-RACE-' + scenario.name,
      subcontractor_name: 'Synthetic contractor',
      scope: 'Concurrent certification test',
      start_date: '2026-10-01',
      end_date: '2026-12-31',
      contract_value: 100,
      retention_rate: 0,
      advance_amount: scenario.advance,
    });
    const claims = [];
    for (const suffix of ['A', 'B'])
      claims.push(
        await measurementCall('subcontract-claims', {
          subcontract_order_id: subcontract.id,
          claim_no: suffix,
          period_end: '2026-10-31',
          work_description: 'Measured subcontract work',
          gross_amount: scenario.gross,
          advance_recovery: scenario.recovery,
          tds_rate: 0,
        }),
      );
    const decisions = await Promise.allSettled(
      claims.map((claim) =>
        measurementCall('subcontract-claims/' + claim.id, { status: 'Approved' }, 'PATCH', {
          ...checker,
          permissions: ['approve:measurements', 'view:project_values'],
        }),
      ),
    );
    assert.equal(decisions.filter((decision) => decision.status === 'fulfilled').length, 1);
    const denied = decisions.find((decision) => decision.status === 'rejected');
    assert.equal(denied.reason.status, 409);
    assert.match(denied.reason.message, scenario.error);
    const saved = (
      await pool.query('SELECT * FROM subcontract_claims WHERE subcontract_order_id=$1', [
        subcontract.id,
      ])
    ).rows;
    assert.equal(saved.filter((claim) => claim.status === 'Pending').length, 1);
    const approved = saved.find((claim) => claim.status === 'Approved');
    assert.equal(approved.reviewed_by, checker.id);
    assert.equal(Number(approved.gross_amount), scenario.gross);
    assert.equal(Number(approved.advance_recovery), scenario.recovery);
  }
  console.log(
    'PostgreSQL subcontract concurrency passed: contract and advance caps, independent reviewer and rejected transaction persistence.',
  );
  console.log(
    'PostgreSQL automatic package numbering passed: concurrent creation, per-project sequence and parent links.',
  );
  const timeline = await createTimeline({ pool, memory: {} }),
    milestoneBody = {
      project_id: project.id,
      title: 'Linked package stage',
      start_date: project.start_date,
      end_date: project.end_date,
      progress: 0,
      weight: 1,
      planned_cost: 0,
      cost_code_id: subPackage.id,
    },
    timelineCall = (opts) =>
      timeline.handle({
        path: '/api/timeline',
        method: 'POST',
        body: milestoneBody,
        user,
        allowed: (id) => id === project.id,
        ...opts,
      });
  const linkedMilestone = await timelineCall({});
  assert.equal(linkedMilestone.cost_code_id, subPackage.id);
  assert.equal(
    (await timelineCall({ method: 'GET', body: {} })).find((m) => m.id === linkedMilestone.id)
      .cost_code_id,
    subPackage.id,
  );
  const foreignPackage = (
    await pool.query('SELECT id FROM cost_codes WHERE project_id=$1', [dest.id])
  ).rows[0].id;
  await assert.rejects(
    timelineCall({ body: { ...milestoneBody, cost_code_id: foreignPackage } }),
    (e) => e.status === 400,
  );
  await assert.rejects(
    pool.query('UPDATE project_milestones SET cost_code_id=$1 WHERE id=$2', [
      foreignPackage,
      linkedMilestone.id,
    ]),
    (e) => e.code === '23503',
  );
  const untagged = await timelineCall({
    path: '/api/timeline/' + linkedMilestone.id,
    method: 'PATCH',
    body: { ...milestoneBody, cost_code_id: '', version: 1 },
  });
  assert.equal(untagged.cost_code_id, null);
  assert.equal(untagged.history[0].cost_code_id, subPackage.id);
  console.log(
    'PostgreSQL milestone package links passed: persistence, same-project database guard and tag history.',
  );
  const timedBody = {
      ...milestoneBody,
      start_date: '2026-11-01',
      end_date: '2026-11-01',
      start_time: '08:30',
      end_time: '17:00',
    },
    timedRace = await Promise.allSettled([
      timelineCall({ body: timedBody }),
      timelineCall({ body: timedBody }),
    ]);
  assert.equal(timedRace.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(timedRace.find((r) => r.status === 'rejected').reason.status, 409);
  const timedStage = timedRace.find((r) => r.status === 'fulfilled').value;
  assert.equal(timedStage.start_time, '08:30');
  const chatBody = { request_id: randomUUID(), message: 'Synthetic stage delivery discussion' };
  await timelineCall({
    path: '/api/timeline/' + timedStage.id + '/messages',
    body: chatBody,
    user: checker,
  });
  assert.equal(
    (
      await timelineCall({
        path: '/api/timeline/' + timedStage.id + '/messages',
        body: chatBody,
        user: checker,
      })
    ).replayed,
    true,
  );
  const chat = await timelineCall({
    path: '/api/timeline/' + timedStage.id + '/messages',
    method: 'GET',
    body: {},
  });
  assert.equal(chat.total, 1);
  assert.equal(chat.messages[0].actor_name, checker.name);
  await assert.rejects(
    timelineCall({
      path: '/api/timeline/' + timedStage.id + '/messages',
      method: 'GET',
      body: {},
      allowed: () => false,
    }),
    (e) => e.status === 404,
  );
  console.log(
    'PostgreSQL stage time/discussion passed: saved times, concurrent duplicate prevention, scoped messages and retry protection.',
  );
  const workDayStage = await timelineCall({
    body: {
      ...milestoneBody,
      title: 'Working days independent stage',
      cost_code_id: null,
      progress: 0,
      start_date: '2029-01-01',
      target_working_days: 3,
      work_calendar: 'sat_sun',
    },
  });
  assert.equal(workDayStage.end_date, '2029-01-03');
  assert.equal(
    (
      await pool.query('SELECT target_working_days FROM project_milestones WHERE id=$1', [
        workDayStage.id,
      ])
    ).rows[0].target_working_days,
    3,
  );
  console.log(
    'PostgreSQL stage working-day target passed: independent stage dates, calendar calculation and persisted target.',
  );
  const stageStart = await timelineCall({
    path: '/api/timeline/' + workDayStage.id,
    method: 'PATCH',
    body: { action: 'start', version: 1, note: 'Synthetic stage start' },
  });
  assert.equal(Number(stageStart.progress), 0);
  assert(stageStart.actual_start);
  assert.equal(stageStart.end_date, workDayStage.end_date);
  assert.equal(stageStart.history.at(-1).action, 'Started');
  assert.equal(
    (await pool.query('SELECT actual_start FROM project_milestones WHERE id=$1', [workDayStage.id]))
      .rows[0].actual_start,
    stageStart.actual_start,
  );
  await assert.rejects(
    timelineCall({
      path: '/api/timeline/' + workDayStage.id,
      method: 'PATCH',
      body: { action: 'start', version: 2 },
    }),
    (e) => e.status === 409,
  );
  console.log(
    'PostgreSQL explicit stage start passed: persisted actual date, unchanged plan/progress, history and repeat protection.',
  );
  const weightedPackage = automaticPackages[1];
  const savedWeight = await packageControls.handle({
    path: '/api/project-controls/cost-codes/' + weightedPackage.id,
    method: 'PATCH',
    body: { progress_weight: 40, version: 0 },
    user,
    allowed: (id) => id === project.id,
  });
  assert.equal(savedWeight.weight_version, 1);
  assert.equal(
    Number(
      (await pool.query('SELECT progress_weight FROM cost_codes WHERE id=$1', [weightedPackage.id]))
        .rows[0].progress_weight,
    ),
    40,
  );
  await assert.rejects(
    packageControls.handle({
      path: '/api/project-controls/cost-codes/' + automaticPackages[2].id,
      method: 'PATCH',
      body: { progress_weight: 70, version: 0 },
      user,
      allowed: () => true,
    }),
    (e) => e.status === 400,
  );
  await assert.rejects(
    packageControls.handle({
      path: '/api/project-controls/cost-codes/' + weightedPackage.id,
      method: 'PATCH',
      body: { progress_weight: 30, version: 0 },
      user,
      allowed: () => true,
    }),
    (e) => e.status === 409,
  );
  console.log(
    'PostgreSQL package shares passed: persistence, invalid totals and stale edit protection.',
  );
  const attendanceWorker = (
    await pool.query('SELECT * FROM labour_workers WHERE project_id=$1 LIMIT 1', [project.id])
  ).rows[0];
  assert(attendanceWorker);
  const attendanceStage = await timelineCall({
    body: {
      ...milestoneBody,
      title: 'Attendance stage test',
      cost_code_id: null,
      progress: 10,
      actual_start: '2026-10-01',
    },
  });
  const attendanceEntry = {
    worker_id: attendanceWorker.id,
    work_date: '2026-10-04',
    attendance_status: 'Present',
    work_status: 'Working',
    hours: attendanceWorker.standard_hours,
    overtime_hours: 0,
    milestone_id: attendanceStage.id,
    work_description: 'Synthetic stage work',
  };
  await labour.handle({
    path: '/api/labour/attendance',
    method: 'POST',
    body: attendanceEntry,
    user,
    allowed: (id) => id === project.id,
  });
  const persistedAttendance = (
    await pool.query('SELECT * FROM labour_attendance WHERE worker_id=$1 AND work_date=$2', [
      attendanceWorker.id,
      attendanceEntry.work_date,
    ])
  ).rows[0];
  assert.equal(persistedAttendance.milestone_id, attendanceStage.id);
  assert.equal(persistedAttendance.stage_title, attendanceStage.title);
  await timelineCall({
    path: '/api/timeline/' + attendanceStage.id,
    method: 'PATCH',
    body: { action: 'progress', version: 1, progress: 100 },
  });
  assert.equal(
    (
      await pool.query('SELECT milestone_id FROM labour_attendance WHERE id=$1', [
        persistedAttendance.id,
      ])
    ).rows[0].milestone_id,
    attendanceStage.id,
  );
  await assert.rejects(
    pool.query('UPDATE labour_attendance SET milestone_id=$1 WHERE id=$2', [
      (
        await timelineCall({
          body: {
            ...milestoneBody,
            project_id: dest.id,
            cost_code_id: null,
            title: 'Foreign attendance stage',
          },
          allowed: () => true,
        })
      ).id,
      persistedAttendance.id,
    ]),
    (e) => e.code === '23503',
  );
  console.log(
    'PostgreSQL stage attendance passed: persisted tag, completion history and same-project database constraint.',
  );
  const documents = await createProjectDocuments({ pool, memory: {} }),
    docInput = {
      project_id: project.id,
      title: 'Synthetic drawing',
      category: 'Drawing',
      reference: 'S-01',
      milestone_id: attendanceStage.id,
      revision_label: 'Rev A',
      files: [{ name: 'drawing.pdf', data: Buffer.from('%PDF-1.4\n%%EOF').toString('base64') }],
      submission_id: randomUUID(),
    },
    docCall = (opts) =>
      documents.handle({
        method: 'POST',
        body: docInput,
        user,
        allowed: (id) => id === project.id,
        ...opts,
      }),
    doc = await docCall({});
  assert.equal(doc.version, 1);
  assert.equal((await docCall({})).replayed, true);
  const revised = await docCall({
    method: 'PATCH',
    id: doc.id,
    body: {
      version: 1,
      revision_label: 'Rev B',
      files: docInput.files,
      submission_id: randomUUID(),
    },
  });
  assert.equal(revised.version, 2);
  assert.equal(
    (await documents.file(doc.versions[0].id, user, (id) => id === project.id)).bytes.toString(),
    '%PDF-1.4\n%%EOF',
  );
  const restartedDocs = await createProjectDocuments({ pool, memory: {} });
  assert.equal(
    (
      await restartedDocs.handle({
        method: 'GET',
        user,
        allowed: (id) => id === project.id,
        project_id: project.id,
      })
    ).records.find((r) => r.id === doc.id).versions.length,
    2,
  );
  await assert.rejects(
    docCall({
      method: 'PATCH',
      id: doc.id,
      body: {
        version: 1,
        revision_label: 'Rev C',
        files: docInput.files,
        submission_id: randomUUID(),
      },
    }),
    (e) => e.status === 409,
  );
  await assert.rejects(
    pool.query('UPDATE project_documents SET milestone_id=$1 WHERE id=$2', [
      (await pool.query('SELECT id FROM project_milestones WHERE project_id=$1 LIMIT 1', [dest.id]))
        .rows[0].id,
      doc.id,
    ]),
    (e) => e.code === '23503',
  );
  console.log(
    'PostgreSQL project documents passed: revisions, persistence, retry, protected preview, stale writes and project/stage constraint.',
  );
  const stageMaterial = await useCall({
    method: 'POST',
    body: {
      ...useBody,
      quantity: '1',
      reference: 'STAGE-MATERIAL-USE',
      milestone_id: attendanceStage.id,
    },
  });
  assert.equal(
    (
      await pool.query('SELECT milestone_id FROM material_use_events WHERE id=$1', [
        stageMaterial.id,
      ])
    ).rows[0].milestone_id,
    attendanceStage.id,
  );
  const foreignStage = (
    await pool.query('SELECT id FROM project_milestones WHERE project_id=$1 LIMIT 1', [dest.id])
  ).rows[0].id;
  await assert.rejects(
    useCall({
      method: 'POST',
      body: {
        ...useBody,
        quantity: '1',
        reference: 'FOREIGN-STAGE-USE',
        milestone_id: foreignStage,
      },
    }),
    (e) => e.status === 400,
  );
  const procurementService = await createProcurement({ pool, memory: {} }),
    stageDemand = await procurementService.handle({
      path: '/api/procurement/requests',
      method: 'POST',
      body: {
        project_id: project.id,
        milestone_id: attendanceStage.id,
        request_date: '2026-10-31',
        required_date: '2026-11-01',
        item_description: 'Stage material',
        unit: 'bag',
        quantity: 2,
      },
      user,
      allowed: () => true,
    });
  assert.equal(
    (
      await pool.query('SELECT milestone_id FROM procurement_requests WHERE id=$1', [
        stageDemand.id,
      ])
    ).rows[0].milestone_id,
    attendanceStage.id,
  );
  await assert.rejects(
    pool.query('UPDATE procurement_requests SET milestone_id=$1 WHERE id=$2', [
      foreignStage,
      stageDemand.id,
    ]),
    (e) => e.code === '23503',
  );
  console.log(
    'PostgreSQL stage materials passed: usage and demand persistence, project scope and database constraints.',
  );
  const stagePhotoBody = {
    request_id: randomUUID(),
    message: '',
    attachments: [
      {
        name: 'stage.png',
        data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=',
      },
    ],
  };
  await timelineCall({
    path: '/api/timeline/' + attendanceStage.id + '/messages',
    body: stagePhotoBody,
  });
  assert.equal(
    (
      await timelineCall({
        path: '/api/timeline/' + attendanceStage.id + '/messages',
        body: stagePhotoBody,
      })
    ).replayed,
    true,
  );
  const stagePhotoMessages = await timelineCall({
      path: '/api/timeline/' + attendanceStage.id + '/messages',
      method: 'GET',
      body: {},
    }),
    stagePhoto = stagePhotoMessages.messages.at(-1).attachments[0];
  assert(stagePhoto);
  assert(!Object.hasOwn(stagePhoto, 'file'));
  assert.equal((await timeline.file(stagePhoto.id, user, () => true)).meta.type, 'image/png');
  await assert.rejects(
    timeline.file(stagePhoto.id, user, () => false),
    (e) => e.status === 404,
  );
  console.log(
    'PostgreSQL stage chat photos passed: photo-only persistence, retry safety, preview access and metadata redaction.',
  );
  const stageMachine = await resources.handle({
    path: '/api/site-resources/equipment',
    method: 'POST',
    body: {
      project_id: project.id,
      name: 'Synthetic stage JCB',
      registration: 'STAGE-JCB-PG',
      category: 'Backhoe loader',
      ownership: 'In-house',
      meter_unit: 'Hours',
      opening_meter: 0,
      assigned_milestone_id: attendanceStage.id,
    },
    user,
    allowed: () => true,
  });
  const stageLog = await resources.handle({
    path: '/api/site-resources/equipment-logs',
    method: 'POST',
    body: {
      equipment_id: stageMachine.id,
      log_date: '2026-10-31',
      status: 'Working',
      opening_meter: 0,
      closing_meter: 6.5,
      reference: 'PG-STAGE-LOG',
      work_description: 'Stage clearance',
    },
    user,
    allowed: () => true,
  });
  assert.equal(stageLog.milestone_id, attendanceStage.id);
  assert.equal(
    (await pool.query('SELECT milestone_id FROM equipment_logs WHERE id=$1', [stageLog.id])).rows[0]
      .milestone_id,
    attendanceStage.id,
  );
  await assert.rejects(
    pool.query('UPDATE equipment_logs SET milestone_id=$1 WHERE id=$2', [
      foreignStage,
      stageLog.id,
    ]),
    (e) => e.code === '23503',
  );
  await resources.handle({
    path: '/api/site-resources/equipment-transfers',
    method: 'POST',
    body: {
      equipment_id: stageMachine.id,
      to_project_id: dest.id,
      transfer_date: '2026-10-31',
      meter_reading: 6.5,
      reference: 'PG-STAGE-TRANSFER',
    },
    user,
    allowed: () => true,
  });
  assert.equal(
    (await pool.query('SELECT assigned_milestone_id FROM equipment WHERE id=$1', [stageMachine.id]))
      .rows[0].assigned_milestone_id,
    null,
  );
  assert.equal(
    (await pool.query('SELECT milestone_id FROM equipment_logs WHERE id=$1', [stageLog.id])).rows[0]
      .milestone_id,
    attendanceStage.id,
  );
  console.log(
    'PostgreSQL equipment stages passed: assignment, log persistence, same-project guard and transfer history.',
  );
  const procurementVerifier = {
      id: randomUUID(),
      name: 'Procurement verifier',
      role: 'project_manager',
    },
    procurementApprover = {
      id: randomUUID(),
      name: 'Procurement approver',
      role: 'accountant',
    };
  for (const [actor, email] of [
    [procurementVerifier, 'procurement-verifier@test.invalid'],
    [procurementApprover, 'procurement-approver@test.invalid'],
  ])
    await pool.query('INSERT INTO users(id,name,email,password_hash,role) VALUES($1,$2,$3,$4,$5)', [
      actor.id,
      actor.name,
      email,
      'not-a-login-hash',
      actor.role,
    ]);
  const poCall = (kind, body, method = 'POST', actor = user) =>
    procurementService.handle({
      path: '/api/procurement/' + kind,
      method,
      body,
      user: actor,
      allowed: (id) => id === project.id,
    });
  const partialDemand = await poCall('requests', {
    project_id: project.id,
    request_date: '2026-10-31',
    required_date: '2026-11-02',
    item_description: 'Partial delivery database test',
    unit: 'bag',
    quantity: 30,
  });
  await poCall(
    'requests/' + partialDemand.id,
    { action: 'verify', quantity: 30 },
    'PATCH',
    procurementVerifier,
  );
  await poCall(
    'requests/' + partialDemand.id,
    { action: 'approve', quantity: 30 },
    'PATCH',
    procurementApprover,
  );
  const sourcingRfq = await poCall('rfqs', {
    request_id: partialDemand.id,
    rfq_no: 'PG-RFQ-001',
    issue_date: '2026-10-31',
    quotation_due_date: '2026-11-01',
    minimum_quotes: 2,
  });
  const sourcingQuote = await poCall('quotations', {
    rfq_id: sourcingRfq.id,
    supplier_name: 'Synthetic partial supplier',
    quotation_reference: 'PG-Q-001',
    quotation_date: '2026-10-31',
    quantity: 30,
    unit_rate: 95,
    tax_rate: 0,
    delivery_days: 2,
    technically_compliant: true,
  });
  const updatedQuote = await poCall('quotations/' + sourcingQuote.id, { unit_rate: 100 }, 'PATCH');
  assert.equal(updatedQuote.id, sourcingQuote.id);
  assert.equal(Number(updatedQuote.total_amount), 3000);
  await assert.rejects(
    poCall('purchase-orders', { request_id: partialDemand.id }),
    /Complete and approve supplier sourcing/,
  );
  await assert.rejects(
    poCall(
      'rfqs/' + sourcingRfq.id,
      { action: 'recommend', quotation_id: sourcingQuote.id },
      'PATCH',
    ),
    /Explain why fewer/,
  );
  await poCall(
    'rfqs/' + sourcingRfq.id,
    {
      action: 'recommend',
      quotation_id: sourcingQuote.id,
      note: 'Only available compliant supplier',
    },
    'PATCH',
  );
  await assert.rejects(
    poCall('quotations/' + sourcingQuote.id, { unit_rate: 1 }, 'PATCH'),
    /closed for quotation edits/,
  );
  await poCall(
    'rfqs/' + sourcingRfq.id,
    { action: 'approve', note: 'Exception reviewed by director' },
    'PATCH',
  );
  const persistedAward = (
    await pool.query('SELECT * FROM procurement_rfqs WHERE id=$1', [sourcingRfq.id])
  ).rows[0];
  assert.equal(persistedAward.status, 'Awarded');
  assert.equal(persistedAward.reviewed_by, persistedAward.recommended_by);
  assert.equal(persistedAward.recommended_quotation_id, sourcingQuote.id);
  const awardEvents = (
    await pool.query('SELECT * FROM procurement_sourcing_events WHERE rfq_id=$1', [sourcingRfq.id])
  ).rows;
  assert.equal(awardEvents.length, 5);
  const quoteEvent = awardEvents.find((event) => event.action === 'Supplier quotation recorded');
  assert.equal(quoteEvent.snapshot.quotation.id, sourcingQuote.id);
  assert.equal(Number(quoteEvent.snapshot.quotation.unit_rate), 95);
  const editedQuoteEvent = awardEvents.find(
    (event) => event.action === 'Supplier quotation updated',
  );
  assert.equal(Number(editedQuoteEvent.snapshot.previous_quotation.unit_rate), 95);
  assert.equal(Number(editedQuoteEvent.snapshot.quotation.unit_rate), 100);
  assert(
    awardEvents.some((event) => event.snapshot.review_note === 'Exception reviewed by director'),
  );
  const partialOrder = await poCall('purchase-orders', {
    request_id: partialDemand.id,
    sourcing_quotation_id: sourcingQuote.id,
    po_date: '2026-10-31',
    delivery_date: '2026-11-02',
    supplier_name: 'Tampered supplier',
    quantity: 1,
    unit_rate: 1,
  });
  const sourcedOrder = (
    await pool.query('SELECT * FROM purchase_orders WHERE id=$1', [partialOrder.id])
  ).rows[0];
  assert.equal(sourcedOrder.supplier_name, 'Synthetic partial supplier');
  assert.equal(Number(sourcedOrder.quantity), 30);
  assert.equal(Number(sourcedOrder.unit_rate), 100);
  assert.equal(sourcedOrder.sourcing_quotation_id, sourcingQuote.id);
  console.log(
    'PostgreSQL sourcing passed: pending PO gate, quotation exception, director award, audit snapshots and locked PO values.',
  );
  const partialBody = {
    purchase_order_id: partialOrder.id,
    material_id: material.id,
    grn_no: 'PG-PARTIAL-25',
    receipt_date: '2026-11-02',
    received_quantity: 25,
    accepted_quantity: 25,
    rejected_quantity: 0,
    remaining_action: 'Pending',
    remaining_note: 'Five bags later',
    expected_delivery_date: '2026-11-03',
  };
  await poCall('goods-receipts', partialBody);
  const persistedPartial = (
    await pool.query('SELECT * FROM goods_receipts WHERE purchase_order_id=$1', [partialOrder.id])
  ).rows[0];
  assert.equal(persistedPartial.remaining_action, 'Pending');
  assert.equal(String(persistedPartial.expected_delivery_date).slice(0, 10), '2026-11-03');
  assert.equal(
    (await pool.query('SELECT status FROM purchase_orders WHERE id=$1', [partialOrder.id])).rows[0]
      .status,
    'Issued',
  );
  const closeAttempts = await Promise.allSettled(
    ['A', 'B'].map((key) =>
      poCall('goods-receipts', {
        ...partialBody,
        grn_no: 'PG-PARTIAL-CLOSE-' + key,
        received_quantity: 3,
        accepted_quantity: 3,
        remaining_action: 'Cancel',
        remaining_note: 'Two bags out of stock',
      }),
    ),
  );
  assert.equal(closeAttempts.filter((r) => r.status === 'fulfilled').length, 1);
  const closedPartial = (
    await pool.query('SELECT * FROM purchase_orders WHERE id=$1', [partialOrder.id])
  ).rows[0];
  assert.equal(Number(closedPartial.quantity), 30);
  assert.equal(Number(closedPartial.cancelled_quantity), 2);
  assert.equal(closedPartial.status, 'Closed');
  assert.equal(
    Number(
      (
        await pool.query(
          'SELECT sum(accepted_quantity) AS n FROM goods_receipts WHERE purchase_order_id=$1',
          [partialOrder.id],
        )
      ).rows[0].n,
    ),
    28,
  );
  console.log(
    'PostgreSQL partial purchase delivery passed: pending balance, expected date, cancellation, original quantity and concurrent closure.',
  );
  const storeRequester = {
    ...user,
    id: randomUUID(),
    name: 'Synthetic site supervisor',
    role: 'site_supervisor',
  };
  await pool.query('INSERT INTO users(id,name,email,password_hash,role) VALUES($1,$2,$3,$4,$5)', [
    storeRequester.id,
    storeRequester.name,
    'store-request@test.invalid',
    'not-a-login-hash',
    storeRequester.role,
  ]);
  const storeStage = await timelineCall({
    body: { ...milestoneBody, title: 'Store stock work stage', cost_code_id: '' },
  });
  const storeInput = {
    material_id: material.id,
    milestone_id: storeStage.id,
    request_date: '2026-10-31',
    required_date: '2026-11-02',
    quantity: 10,
    purpose: 'Synthetic footing work',
    recipient: 'Footing crew',
  };
  const storeCall = (body, id, actor = user) =>
    procurementService.handle({
      path: '/api/procurement/store-requests' + (id ? '/' + id : ''),
      method: id ? 'PATCH' : 'POST',
      body,
      user: actor,
      allowed: (projectId) => projectId === project.id,
    });
  const storeRequest = await storeCall(storeInput, null, storeRequester),
    stockBeforeRequest = await materialStock();
  await assert.rejects(
    storeCall(
      {
        action: 'issue',
        quantity: 1,
        transaction_date: '2026-10-31',
        reference: 'STORE-NOT-ALLOWED',
      },
      storeRequest.id,
      storeRequester,
    ),
    (e) => e.status === 403,
  );
  const storeAttempts = await Promise.allSettled(
    ['A', 'B'].map((key) =>
      storeCall(
        {
          action: 'issue',
          quantity: 6,
          transaction_date: '2026-10-31',
          reference: 'PG-STORE-' + key,
        },
        storeRequest.id,
      ),
    ),
  );
  assert.equal(storeAttempts.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(await materialStock(), stockBeforeRequest - 6);
  const persistedStore = (
    await pool.query('SELECT * FROM store_issue_requests WHERE id=$1', [storeRequest.id])
  ).rows[0];
  assert.equal(persistedStore.status, 'Partially issued');
  assert.equal(persistedStore.milestone_id, storeStage.id);
  assert.equal(persistedStore.stage_title, storeStage.title);
  const storeMovement = (
    await pool.query('SELECT * FROM material_transactions WHERE store_request_id=$1', [
      storeRequest.id,
    ])
  ).rows[0];
  assert.equal(storeMovement.custody_tracked, true);
  assert.equal(storeMovement.party, 'Footing crew');
  assert.equal(Number(storeMovement.quantity), 6);
  await storeCall(
    { action: 'cancel', note: 'Remaining four bags no longer needed' },
    storeRequest.id,
    storeRequester,
  );
  assert.equal(await materialStock(), stockBeforeRequest - 6);
  await assert.rejects(
    storeCall(
      {
        action: 'issue',
        quantity: 1,
        transaction_date: '2026-10-31',
        reference: 'PG-STORE-CLOSED',
      },
      storeRequest.id,
    ),
    (e) => e.status === 409,
  );
  await pool.query('DELETE FROM project_milestones WHERE id=$1', [storeStage.id]);
  const {
    rows: [archivedStore],
  } = await pool.query('SELECT milestone_id, stage_title FROM store_issue_requests WHERE id=$1', [
    storeRequest.id,
  ]);
  assert.equal(archivedStore.milestone_id, null);
  assert.equal(archivedStore.stage_title, storeStage.title);
  console.log(
    'PostgreSQL store requests passed: role separation, scoped stock, partial handover, concurrent issue guard, cancellation and custody persistence.',
  );
  const commerce = await createCommerce({ pool, memory: {} });
  const journalBill = await commerce.handle({
    path: '/api/commerce/bills',
    method: 'POST',
    body: {
      project_id: project.id,
      party_id: party,
      type: 'Purchase',
      number: 'PG-JOURNAL-BILL-001',
      bill_date: '2026-11-01',
      due_date: '2026-11-30',
      lines: [{ description: 'Journal schema check', quantity: 2, unit: 'item', rate: 100 }],
      discount: 0,
      tax_rate: 13,
      vat_category: 'Taxable',
      input_tax_claimable: 100,
    },
    user,
    allowed: () => true,
  });
  await commerce.handle({
    path: '/api/commerce/bills/' + journalBill.id,
    method: 'PATCH',
    body: { status: 'Posted' },
    user,
    allowed: () => true,
  });
  const automaticJournal = await pool.query(
    "SELECT j.status,count(l.id)::int AS line_count FROM journal_vouchers j JOIN journal_lines l ON l.voucher_id=j.id WHERE j.source_type='Bill' AND j.source_id=$1 GROUP BY j.status",
    [journalBill.id],
  );
  assert.deepEqual(automaticJournal.rows, [{ status: 'Posted', line_count: 3 }]);
  console.log(
    'PostgreSQL supplier invoice posting passed: automatic journal and timestamped ledger lines.',
  );
  const pay = (reference) =>
    commerce.handle({
      path: '/api/commerce/payments',
      method: 'POST',
      body: {
        project_id: project.id,
        party_id: party,
        bill_id: bill,
        direction: 'Paid',
        payment_date: '2026-11-01',
        amount: '700.00',
        method: 'Cash',
        reference,
      },
      user,
      allowed: () => true,
    });
  await pool.query("UPDATE bills SET status='Posted' WHERE id=$1", [bill]);
  const settlements = await Promise.allSettled([pay('CONCURRENT-PAY-A'), pay('CONCURRENT-PAY-B')]);
  assert.equal(settlements.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(
    Number(
      (
        await pool.query('SELECT sum(amount) AS n FROM payment_allocations WHERE bill_id=$1', [
          bill,
        ])
      ).rows[0].n,
    ),
    700,
  );
  const store = createRecordStore({ pool, memory: {} });
  const scoped = await store.page('projects', { scope: new Set([project.id]), limit: 1 });
  assert.equal(scoped.total, 1);
  assert.equal(scoped.records[0].id, project.id);
  assert.equal((await store.page('projects', { scope: new Set(), limit: 1 })).total, 0);
  const notifications = await createAttention({
    pool,
    memory: {},
    records: store,
    commerce,
    materialTransfers: createMaterialTransfers({ pool }),
  })(user, new Set([project.id]));
  assert(notifications.every((item) => item.projectId === project.id));
  assert(!JSON.stringify(notifications).includes('password_hash'));
  const treasuryCall = (route, body, actor = user, method = 'POST') =>
    commerce.handle({
      path: '/api/commerce/' + route,
      method,
      body,
      user: actor,
      allowed: () => true,
    });
  const bank = await treasuryCall('bank-accounts', {
    bank_name: 'Test Bank',
    nickname: 'Postgres test operating',
    account_number: '001234560250',
  });
  const bankLedger = (
    await pool.query('SELECT id,type FROM ledger_accounts WHERE id=$1', [bank.ledger_account_id])
  ).rows[0];
  assert.equal(bankLedger.type, 'Asset');
  assert.equal(bank.last_four, '0250');
  assert(!('account_number' in bank));
  const storedNumber = await treasuryCall('bank-accounts/' + bank.id, {}, user, 'GET');
  assert.equal(storedNumber.account_number, '001234560250');
  const bankPayment = await treasuryCall('payments', {
    project_id: project.id,
    party_id: party,
    direction: 'Received',
    payment_date: '2027-01-05',
    method: 'Bank transfer',
    bank_account_id: bank.id,
    amount: '250.00',
    reference: 'PG-TREASURY-001',
  });
  const bankEntry = (
    await pool.query(
      "SELECT jl.id FROM journal_lines jl JOIN journal_vouchers j ON jl.voucher_id=j.id WHERE j.source_type='Payment' AND j.source_id=$1 AND jl.account_id=$2",
      [bankPayment.id, bankLedger.id],
    )
  ).rows[0];
  const spreadsheet = new ExcelJS.Workbook();
  const statementSheet = spreadsheet.addWorksheet('Bank statement');
  statementSheet.addRow(['statement_date', 'reference', 'debit', 'credit']);
  statementSheet.addRow([new Date('2027-01-05T00:00:00Z'), 'BNK-250', 0, 250]);
  const statementBytes = Buffer.from(await spreadsheet.xlsx.writeBuffer());
  const imported = await treasuryCall('bank-import', {
    bank_account_id: bank.id,
    file: { name: 'local-bank-test.xlsx', data: statementBytes.toString('base64') },
  });
  assert.deepEqual(imported, { inserted: 1, duplicates: 0 });
  const statement = (
    await pool.query(
      'SELECT id,statement_import_id FROM bank_statement_lines WHERE bank_account_id=$1',
      [bank.id],
    )
  ).rows[0];
  await treasuryCall(
    'bank-transactions/' + statement.id,
    {
      allocations: [{ journal_line_id: bankEntry.id, amount: '250.00' }],
    },
    user,
    'PATCH',
  );
  const reconciliation = await treasuryCall('bank-reconciliations', {
    bank_account_id: bank.id,
    period_from: '2027-01-01',
    period_to: '2027-01-31',
    statement_opening: '0.00',
    statement_closing: '250.00',
  });
  const treasuryReviewer = { id: randomUUID(), role: 'director' };
  await pool.query('INSERT INTO users(id,name,email,password_hash,role) VALUES($1,$2,$3,$4,$5)', [
    treasuryReviewer.id,
    'Treasury reviewer',
    'treasury-reviewer@test.invalid',
    'unused-hash',
    'director',
  ]);
  await treasuryCall(
    'bank-reconciliations/' + reconciliation.id,
    { action: 'approve' },
    treasuryReviewer,
    'PATCH',
  );
  const archive = await commerce.bankStatementFile(statement.statement_import_id, user);
  assert.deepEqual(archive.bytes, statementBytes);
  const reviews = await pool.query(
    "SELECT action,snapshot->>'book_closing' AS balance FROM bank_reconciliation_events WHERE reconciliation_id=$1 ORDER BY created_at",
    [reconciliation.id],
  );
  assert.deepEqual(reviews.rows, [
    { action: 'Submit', balance: '250.00' },
    { action: 'Approve', balance: '250.00' },
  ]);
  console.log(
    'PostgreSQL treasury passed: named ledger, XLSX import, statement archive and reconciliation history.',
  );
  const throttleA = createAuthThrottle({ pool }),
    throttleB = createAuthThrottle({ pool });
  await throttleA.check('integration:shared', 1);
  await assert.rejects(throttleB.check('integration:shared', 1), (e) => e.status === 429);
  await throttleA.clear('integration:shared');
  await throttleB.check('integration:shared', 1);
  if (process.env.TEST_DATABASE_URL) await verifyPostgresHttp(process.env.TEST_DATABASE_URL, name);
  console.log(
    'PostgreSQL payment concurrency, scoped pagination, attention summary and shared login throttles passed.',
  );
  console.log(
    'PostgreSQL transfer corrections passed: receipt/return/loss reversal, independent affected-project review, stock guards, concurrent approval, replay, duplicate protection, rejection and cancellation.',
  );
  console.log(
    'PostgreSQL transfer resolutions passed: physical return, loss reservation, independent review, rejection/cancellation release, replay, concurrent approval and conservation.',
  );
  console.log(
    'PostgreSQL material transfers passed: dispatch conservation, scoped destination receipt, partial deliveries, idempotent replay, concurrent receipt, over-receipt and legacy endpoint gates.',
  );
  console.log(
    'PostgreSQL payroll passed: verified reservations, independent approval, advance offset, partial payment caps, evidence access and idempotent replay.',
  );
  console.log(
    'PostgreSQL attendance verification passed, including persisted history and wage preservation.',
  );
  console.log(
    'PostgreSQL costing passed: source split, no duplicate cost, concurrent plan conflict, persistence, stale bill detection, audit history and permission checks.',
  );
} finally {
  if (pool) {
    const proofRows = await pool
      .query('SELECT proof FROM labour_payments WHERE payroll_line_id IS NOT NULL')
      .then((r) => r.rows)
      .catch(() => []);
    await removeTaskFiles(proofRows.flatMap((r) => r.proof || []));
    const docs = await pool
      .query('SELECT versions FROM project_documents')
      .then((r) => r.rows)
      .catch(() => []);
    await removeTaskFiles(docs.flatMap((r) => r.versions || []));
    const chats = await pool
      .query('SELECT attachments FROM milestone_messages')
      .then((r) => r.rows)
      .catch(() => []);
    await removeTaskFiles(chats.flatMap((r) => r.attachments || []));
  }
  await pool?.end();
  if (created) {
    assert.match(name, /^nirman_cost_test_[a-f0-9]{32}$/, 'Unsafe test database cleanup');
    await admin.query('DROP DATABASE "' + name + '"');
  }
  await admin.end();
}
