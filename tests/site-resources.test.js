import { waitForServer } from './server-ready.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { kathmanduToday } from '../public/ui-utils.js';
let child, admin, supervisor, project;
const base = 'http://127.0.0.1:13100/api/';
async function req(path, method = 'GET', body, auth = admin) {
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
      PORT: '13100',
      DATABASE_URL: '',
      COMMERCE_EPHEMERAL: 'true',
      ADMIN_USERNAME: 'admin',
      ADMIN_EMAIL: 'admin@resources.test',
      ADMIN_PASSWORD: 'Test-admin-password-123!',
    },
    stdio: 'pipe',
  });
  await waitForServer(child);
  admin = (
    await req('login', 'POST', { username: 'admin', password: 'Test-admin-password-123!' }, null)
  ).cookie;
  project = (await req('data')).data.projects[0];
  await req('users', 'POST', {
    name: 'Site Supervisor',
    email: 'site@resources.test',
    password: 'Test-site-password-123!',
    role: 'site_supervisor',
    project_ids: [project.id],
  });
  supervisor = (
    await req(
      'login',
      'POST',
      { email: 'site@resources.test', password: 'Test-site-password-123!' },
      null,
    )
  ).cookie;
});
after(() => child?.kill());

test('Head Office insurance claims surface missed deadlines and stop reminding after settlement', async () => {
  const machine = await req('site-resources/equipment', 'POST', {
    project_id: 'head-office',
    name: 'Insurance fleet pickup',
    category: 'Pickup',
    registration: 'CLAIM-PICKUP-01',
    ownership: 'In-house',
    meter_unit: 'Kilometres',
    insurer: 'Fleet insurance',
    insurance_policy: 'POL-123',
  });
  assert.equal(machine.status, 201);
  const date = (days) => kathmanduToday(new Date(Date.now() + days * 86400000));
  const endpoint = 'site-resources/equipment-insurance-claims';
  const incident = {
    equipment_id: machine.data.id,
    incident_type: 'Damage',
    incident_date: date(-3),
    incident_location: 'Office yard',
    description: 'Rear windscreen damaged',
    filing_deadline: date(-1),
    submission_id: randomUUID(),
  };
  assert.equal((await req(endpoint, 'POST', incident, supervisor)).status, 404);
  const reported = await req(endpoint, 'POST', incident);
  assert.equal(reported.status, 201);
  const claim = reported.data;
  assert.equal(claim.status, 'To file');
  assert.equal(claim.policy_number, 'POL-123');
  assert.equal((await req(endpoint, 'POST', incident)).data.id, claim.id);

  const findNotice = async (auth) =>
    (await req('attention', 'GET', undefined, auth)).data.find((item) => item.id === claim.id);
  assert.equal((await findNotice(admin)).overdue, true);
  assert.equal((await findNotice(admin)).due_date, incident.filing_deadline);
  assert.equal(await findNotice(supervisor), undefined);
  const claims = (await req('site-resources', 'GET', undefined, supervisor)).data
    .equipment_insurance_claims;
  assert.ok(!claims.some((row) => row.id === claim.id));

  const path = endpoint + '/' + claim.id;
  const submission = {
    version: claim.version,
    status: 'Submitted',
    owner_name: 'Fleet manager',
    follow_up_date: date(5),
    submitted_date: date(0),
    claimed_amount: '50000.25',
    note: 'Submitted repair estimate',
  };
  assert.equal((await req(path, 'PATCH', submission, supervisor)).status, 404);
  assert.equal(
    (await req(path, 'PATCH', { ...submission, submitted_date: '2026-13-01' })).status,
    400,
  );
  const submitted = await req(path, 'PATCH', submission);
  assert.equal(submitted.status, 200);
  assert.equal(await findNotice(admin), undefined);
  assert.equal((await req(path, 'PATCH', submission)).status, 409);
  const due = await req(path, 'PATCH', {
    version: submitted.data.version,
    follow_up_date: date(0),
  });
  assert.equal(due.status, 200);
  assert.equal(
    (await findNotice(admin)).title,
    'Insurance claim follow-up due · Insurance fleet pickup',
  );
  const settled = await req(path, 'PATCH', {
    version: due.data.version,
    status: 'Settled',
    settled_date: date(0),
    settlement_amount: '45000.25',
    note: 'Payment received',
  });
  assert.equal(settled.status, 200);
  assert.equal(settled.data.settlement_amount, 45000.25);
  assert.equal(settled.data.activity.updates.length, 3);
  assert.equal(settled.data.follow_up_date, null);
  assert.equal(await findNotice(admin), undefined);
});

test('an accident repair request opens one linked insurance claim and validates both records together', async () => {
  const { data: machine } = await req('site-resources/equipment', 'POST', {
    project_id: 'head-office',
    name: 'Accident repair pickup',
    category: 'Pickup',
    registration: 'CLAIM-REPAIR-01',
    ownership: 'In-house',
    meter_unit: 'Kilometres',
    insurer: 'Fleet insurance',
  });
  const today = kathmanduToday();
  const endpoint = 'site-resources/equipment-maintenance-requests';
  const request = {
    equipment_id: machine.id,
    request_date: today,
    maintenance_type: 'Repair',
    urgency: 'Normal',
    issue: 'Replace the damaged bumper',
    estimated_cost: 25000,
    insurance_incident: { incident_type: 'Accident', incident_date: today },
    submission_id: randomUUID(),
  };
  assert.equal((await req(endpoint, 'POST', request)).status, 400);
  const before = (await req('site-resources')).data;
  assert.ok(!before.equipment_maintenance_requests.some((row) => row.equipment_id === machine.id));
  assert.ok(!before.equipment_insurance_claims.some((row) => row.equipment_id === machine.id));

  request.insurance_incident.incident_location = 'Office yard';
  const saved = await req(endpoint, 'POST', request);
  assert.equal(saved.status, 201);
  assert.equal(saved.data.status, 'Pending');
  assert.deepEqual((await req(endpoint, 'POST', request)).data, {
    id: saved.data.id,
    insurance_claim_id: saved.data.insurance_claim_id,
  });
  assert.equal(
    (await req(endpoint, 'POST', { ...request, issue: 'A different issue' })).status,
    409,
  );
  const records = (await req('site-resources')).data;
  assert.equal(
    records.equipment_maintenance_requests.filter((row) => row.equipment_id === machine.id).length,
    1,
  );
  const claims = records.equipment_insurance_claims.filter(
    (row) => row.equipment_id === machine.id,
  );
  assert.equal(claims.length, 1);
  assert.equal(claims[0].id, saved.data.insurance_claim_id);
  assert.equal(claims[0].maintenance_request_id, saved.data.id);
  assert.equal(claims[0].description, request.issue);
  assert.equal(claims[0].status, 'To file');
  assert.ok((await req('attention')).data.some((item) => item.id === claims[0].id));
});

test('site supervisor requests a machine and an independent allocator assigns it', async () => {
  const machine = await req('site-resources/equipment', 'POST', {
    project_id: project.id,
    name: 'Request workflow excavator',
    category: 'Excavator',
    registration: 'REQ-EX-01',
    ownership: 'In-house',
    meter_unit: 'Hours',
    opening_meter: 25,
  });
  assert.equal(machine.status, 201);
  const requested = await req(
    'site-resources/equipment-requests',
    'POST',
    {
      project_id: project.id,
      request_no: 'ER-TEST-001',
      machine_type: '20-ton excavator',
      work_description: 'Excavate the foundation and load spoil',
      site_location: 'Block B foundation',
      required_from: '2026-11-11',
      required_to: '2026-11-14',
      priority: 'Urgent',
      operator_required: true,
    },
    supervisor,
  );
  assert.equal(requested.status, 201);
  assert.equal(requested.data.status, 'Pending');
  assert.equal(requested.data.operator_required, true);

  const unauthorized = await req(
    'site-resources/equipment-requests/' + requested.data.id,
    'PATCH',
    { status: 'Approved', equipment_id: machine.data.id, version: 1, decision_note: 'Self' },
    supervisor,
  );
  assert.equal(unauthorized.status, 403);

  const approved = await req(
    'site-resources/equipment-requests/' + requested.data.id,
    'PATCH',
    {
      status: 'Approved',
      equipment_id: machine.data.id,
      transfer_date: '2026-11-11',
      meter_reading: 25,
      version: 1,
      decision_note: 'Machine is available and suitable for the planned excavation',
    },
    admin,
  );
  assert.equal(approved.status, 200);
  assert.equal(approved.data.status, 'Approved');
  assert.equal(approved.data.equipment_id, machine.data.id);

  const data = await req('site-resources', 'GET', undefined, supervisor);
  const visible = data.data.equipment_requests.find((item) => item.id === requested.data.id);
  assert.equal(visible.status, 'Approved');
  assert.equal(visible.can_review, false);
});

test('completed equipment invoice is independently verified, billed once, and settled', async () => {
  const user = await req('users', 'POST', {
    name: 'Expense Driver',
    email: 'expense-driver@resources.test',
    password: 'Test-expense-driver-123!',
    role: 'driver',
    project_ids: [],
  });
  const machine = await req('site-resources/equipment', 'POST', {
    project_id: project.id,
    assigned_user_id: user.data.id,
    name: 'Expense truck',
    category: 'Tipper / truck',
    registration: 'EXPENSE-TR-01',
    ownership: 'In-house',
    meter_unit: 'Kilometres',
    opening_meter: 1000,
  });
  const driver = (
    await req(
      'login',
      'POST',
      { email: 'expense-driver@resources.test', password: 'Test-expense-driver-123!' },
      null,
    )
  ).cookie;
  const source = await req(
    'site-resources/equipment-fuel-requests',
    'POST',
    {
      equipment_id: machine.data.id,
      request_date: '2026-10-27',
      requested_quantity: 100,
      purpose: 'Site haulage',
    },
    driver,
  );
  await req(
    'site-resources/equipment-fuel-requests/' + source.data.id,
    'PATCH',
    { status: 'Approved', approved_quantity: 100 },
    supervisor,
  );
  await req(
    'site-resources/equipment-fuel-requests/' + source.data.id,
    'PATCH',
    {
      status: 'Fulfilled',
      fulfilled_quantity: 100,
      refill_amount: 15000,
      fulfilled_date: '2026-10-27',
      receipt_reference: 'EXP-FUEL-001',
      invoice_photo: {
        name: 'invoice.png',
        data: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0]).toString('base64'),
      },
    },
    driver,
  );
  const endpoint = 'commerce/equipment-expenses/' + source.data.id;
  assert.equal(
    (await req(endpoint, 'PATCH', { source_type: 'fuel', action: 'verify' }, driver)).status,
    404,
  );
  const party = await req('commerce/parties', 'POST', {
    name: 'Expense fuel supplier',
    type: 'Supplier',
  });
  assert.equal(
    (
      await req(endpoint, 'PATCH', {
        source_type: 'fuel',
        action: 'create',
        party_id: party.data.id,
        number: 'EXP-FUEL-001',
      })
    ).status,
    409,
  );
  const verify = await req(
    endpoint,
    'PATCH',
    { source_type: 'fuel', action: 'verify', note: 'Fuel and invoice checked' },
    supervisor,
  );
  assert.equal(verify.status, 200, JSON.stringify(verify.data));
  const repeated = await req(
    endpoint,
    'PATCH',
    { source_type: 'fuel', action: 'verify' },
    supervisor,
  );
  assert.equal(repeated.status, 409);
  assert.equal(repeated.data.error, 'This expense is already verified');
  const bill = await req(endpoint, 'PATCH', {
    source_type: 'fuel',
    action: 'create',
    party_id: party.data.id,
    number: 'EXP-FUEL-001',
  });
  assert.equal(bill.status, 200, JSON.stringify(bill.data));
  assert.equal(
    (
      await req(endpoint, 'PATCH', {
        source_type: 'fuel',
        action: 'create',
        party_id: party.data.id,
        number: 'EXP-FUEL-001',
      })
    ).status,
    409,
  );
  const billId = bill.data.bill_id;
  assert.equal((await req('commerce/bills/' + billId, 'PATCH', { status: 'Posted' })).status, 200);
  assert.equal(
    (
      await req('commerce/payments', 'POST', {
        project_id: project.id,
        party_id: party.data.id,
        direction: 'Paid',
        payment_date: '2026-10-27',
        amount: 5000,
        method: 'Cash',
        reference: 'EXP-PAY-001',
        bill_id: billId,
      })
    ).status,
    201,
  );
  const accounts = (await req('commerce')).data,
    linked = accounts.bills.find((b) => b.id === billId);
  assert.equal(Number(linked.settled), 5000);
  assert.equal(Number(linked.outstanding), 10000);
  assert.equal(accounts.equipment_expense_reviews.filter((r) => r.id === source.data.id).length, 1);
});
test('material ledger calculates stock and blocks invalid or duplicate issues', async () => {
  const made = await req('site-resources/materials', 'POST', {
    project_id: project.id,
    name: 'TMT reinforcement steel',
    category: 'Steel',
    specification: 'Fe500D 16 mm',
    unit: 'kg',
    store_location: 'Main yard',
    opening_stock: 1000,
    minimum: 200,
  });
  assert.equal(made.status, 201);
  const material = made.data;
  const receipt = {
    material_id: material.id,
    transaction_date: '2026-10-24',
    type: 'Receipt',
    quantity: 500,
    unit_rate: 92,
    reference: 'GRN-001',
    party: 'Steel supplier',
  };
  assert.equal((await req('site-resources/material-transactions', 'POST', receipt)).status, 201);
  assert.equal(
    (await req('site-resources/material-transactions', 'POST', { ...receipt, type: 'Issue' }))
      .status,
    409,
  );
  assert.equal(
    (
      await req('site-resources/material-transactions', 'POST', {
        ...receipt,
        type: 'Issue',
        quantity: 1600,
        reference: 'ISS-OVER',
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await req('site-resources/material-transactions', 'POST', {
        ...receipt,
        type: 'Issue',
        quantity: 300,
        reference: 'ISS-001',
        party: 'Basement reinforcement',
      })
    ).status,
    201,
  );
  const data = (await req('site-resources')).data;
  assert.equal(data.materials.find((x) => x.id === material.id).stock, 1200);
  assert.equal(
    data.material_transactions.find((x) => x.reference === 'GRN-001').created_by_name,
    'Administrator',
  );
});
test('physical stock count requires independent approval and posts one audited adjustment', async () => {
  const made = await req('site-resources/materials', 'POST', {
    project_id: project.id,
    name: 'Stock-count cement',
    category: 'Cement',
    specification: 'OPC 43 grade',
    unit: 'bags',
    store_location: 'Count test store',
    opening_stock: 100,
    minimum: 20,
  });
  const submitted = await req(
    'site-resources/stock-counts',
    'POST',
    {
      material_id: made.data.id,
      count_no: 'SC-TEST-001',
      counted_date: '2026-10-25',
      counted_quantity: 96,
      note: 'Four damaged bags found during bin count',
    },
    supervisor,
  );
  assert.equal(submitted.status, 201, JSON.stringify(submitted.data));
  assert.equal(submitted.data.system_quantity, 100);
  assert.equal(submitted.data.variance_quantity, -4);
  assert.equal(
    (
      await req(
        'site-resources/stock-counts/' + submitted.data.id,
        'PATCH',
        { status: 'Approved', version: 1 },
        supervisor,
      )
    ).status,
    403,
  );
  const approved = await req('site-resources/stock-counts/' + submitted.data.id, 'PATCH', {
    status: 'Approved',
    version: 1,
    decision_note: 'Physical count and damage checked',
  });
  assert.equal(approved.status, 200, JSON.stringify(approved.data));
  const data = (await req('site-resources')).data,
    count = data.material_stock_counts.find((row) => row.id === submitted.data.id),
    movements = data.material_transactions.filter((row) => row.stock_count_id === count.id);
  assert.equal(count.status, 'Approved');
  assert.equal(count.reviewed_by_name, 'Administrator');
  assert.equal(movements.length, 1);
  assert.equal(movements[0].type, 'Adjustment -');
  assert.equal(movements[0].quantity, 4);
  assert.equal(data.materials.find((row) => row.id === made.data.id).stock, 96);
  assert.equal(
    (
      await req('site-resources/stock-counts/' + submitted.data.id, 'PATCH', {
        status: 'Approved',
        version: 1,
      })
    ).status,
    409,
  );
});
test('resource costs are hidden without the dedicated permission', async () => {
  const data = (await req('site-resources', 'GET', null, supervisor)).data;
  assert.equal(data.can_view_cost, false);
  assert(
    !Object.hasOwn(
      data.material_transactions.find((x) => x.reference === 'GRN-001'),
      'unit_rate',
    ),
  );
});
test('owned and rented machines retain usage, costs and status rules', async () => {
  const rented = await req('site-resources/equipment', 'POST', {
    project_id: project.id,
    name: 'Hydraulic excavator',
    category: 'Excavator',
    make_model: 'CAT 320',
    registration: 'RENT-EX-01',
    ownership: 'Rented',
    owner_supplier: 'Himal Equipment Hire',
    rental_basis: 'Hourly',
    rental_rate: 6500,
    operator_name: 'Ram Operator',
    deployed_date: '2026-10-24',
    meter_unit: 'Hours',
    opening_meter: 250,
  });
  assert.equal(rented.status, 201);
  assert.equal(
    (
      await req('site-resources/equipment', 'POST', {
        ...rented.data,
        registration: 'RENT-EX-01',
        opening_meter: 250,
      })
    ).status,
    409,
  );
  const log = {
    equipment_id: rented.data.id,
    log_date: '2026-10-24',
    status: 'Working',
    opening_meter: 250,
    closing_meter: 258.5,
    fuel_quantity: 62,
    fuel_cost: 10540,
    rental_charge: 55250,
    maintenance_cost: 0,
    operator_name: 'Ram Operator',
    work_description: 'Basement excavation',
    reference: 'EQL-001',
  };
  const submitted = await req('site-resources/equipment-logs', 'POST', log);
  assert.equal(submitted.status, 201);
  assert.equal(submitted.data.approval_status, 'Pending');
  assert.equal(
    (
      await req('site-resources/equipment-logs', 'POST', {
        ...log,
        reference: 'EQL-002',
        opening_meter: 200,
        closing_meter: 201,
      })
    ).status,
    409,
  );
  assert.equal((await req('site-resources/equipment-logs', 'POST', log)).status, 409);
  assert.equal(
    (
      await req(
        'site-resources/equipment-logs/' + submitted.data.id,
        'PATCH',
        { approval_status: 'Approved' },
        admin,
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await req(
        'site-resources/equipment-logs/' + submitted.data.id,
        'PATCH',
        { approval_status: 'Approved' },
        supervisor,
      )
    ).status,
    200,
  );
  const data = (await req('site-resources')).data;
  assert.equal(data.equipment.find((x) => x.id === rented.data.id).hours, 258.5);
  assert.equal(data.equipment_logs.find((x) => x.reference === 'EQL-001').rental_charge, 55250);
  const redacted = (await req('site-resources', 'GET', null, supervisor)).data;
  assert(
    !Object.hasOwn(
      redacted.equipment.find((x) => x.id === rented.data.id),
      'rental_rate',
    ),
  );
  assert(
    !Object.hasOwn(
      redacted.equipment_logs.find((x) => x.reference === 'EQL-001'),
      'fuel_cost',
    ),
  );
});

test('driver sees assigned equipment, submits logs, and requires supervisor approval', async () => {
  const unassigned = await req('users', 'POST', {
    name: 'Relief Operator',
    email: 'operator-unassigned@resources.test',
    password: 'Test-operator-password-123!',
    role: 'equipment_operator',
    project_ids: [],
  });
  assert.equal(unassigned.status, 201);
  const candidates = (await req('site-resources')).data.operators;
  assert(candidates.some((x) => x.id === unassigned.data.id && x.project_id === null));
  const narrowMachine = await req('site-resources/equipment', 'POST', {
    project_id: project.id,
    assigned_user_id: unassigned.data.id,
    name: 'Relief crane',
    category: 'Crane',
    registration: 'NARROW-CR-01',
    ownership: 'In-house',
    meter_unit: 'Hours',
    opening_meter: 10,
  });
  assert.equal(narrowMachine.status, 201);
  const unassignedCookie = (
    await req(
      'login',
      'POST',
      { email: 'operator-unassigned@resources.test', password: 'Test-operator-password-123!' },
      null,
    )
  ).cookie;
  const narrowView = (await req('site-resources', 'GET', null, unassignedCookie)).data;
  assert(narrowView.equipment.some((x) => x.id === narrowMachine.data.id));
  assert.equal(
    narrowView.equipment.find((x) => x.id === narrowMachine.data.id).project_name,
    project.name,
  );
  const created = await req('users', 'POST', {
    name: 'Truck Driver',
    email: 'driver@resources.test',
    password: 'Test-driver-password-123!',
    role: 'driver',
    project_ids: [project.id],
  });
  assert.equal(created.status, 201);
  const machine = await req('site-resources/equipment', 'POST', {
    project_id: project.id,
    assigned_user_id: created.data.id,
    name: 'Site tipper',
    category: 'Tipper / truck',
    registration: 'TIP-DR-01',
    ownership: 'In-house',
    meter_unit: 'Kilometres',
    opening_meter: 5000,
  });
  assert.equal(machine.status, 201);
  const other = await req('site-resources/equipment', 'POST', {
    project_id: project.id,
    name: 'Unassigned roller',
    category: 'Compactor / roller',
    registration: 'ROL-02',
    ownership: 'In-house',
    meter_unit: 'Hours',
    opening_meter: 100,
  });
  assert.equal(other.status, 201);
  const driver = (
    await req(
      'login',
      'POST',
      { email: 'driver@resources.test', password: 'Test-driver-password-123!' },
      null,
    )
  ).cookie;
  const visible = (await req('site-resources', 'GET', null, driver)).data;
  assert.deepEqual(
    visible.equipment.map((x) => x.id),
    [machine.data.id],
  );
  assert.equal(visible.materials.length, 0);
  const claimsEndpoint = 'site-resources/equipment-insurance-claims';
  const incident = {
    incident_type: 'Accident',
    incident_date: kathmanduToday(),
    incident_location: 'Loading area',
    description: 'Damaged bumper during a delivery',
  };
  assert.equal(
    (await req(claimsEndpoint, 'POST', { ...incident, equipment_id: other.data.id }, driver))
      .status,
    404,
  );
  const reported = await req(
    claimsEndpoint,
    'POST',
    { ...incident, equipment_id: machine.data.id },
    driver,
  );
  assert.equal(reported.status, 201);
  assert.equal(reported.data.status, 'To file');
  assert.equal(
    (await req(claimsEndpoint + '/' + reported.data.id, 'PATCH', { status: 'Settled' }, driver))
      .status,
    403,
  );
  const operatorClaims = (await req('site-resources', 'GET', null, unassignedCookie)).data
    .equipment_insurance_claims;
  assert.ok(!operatorClaims.some((row) => row.id === reported.data.id));
  const workspace = (await req('data', 'GET', null, driver)).data;
  assert.deepEqual(workspace.daily_reports, []);
  assert.deepEqual(workspace.tasks, []);
  assert.deepEqual(workspace.expenses, []);
  assert.deepEqual(workspace.staff, []);
  const payload = {
    equipment_id: machine.data.id,
    log_date: '2026-10-26',
    status: 'Working',
    opening_meter: 5000,
    closing_meter: 5075,
    fuel_quantity: 28,
    work_description: 'Delivered aggregate from crusher to site',
    reference: 'DRV-LOG-01',
  };
  const log = await req('site-resources/equipment-logs', 'POST', payload, driver);
  assert.equal(log.status, 201);
  assert.equal(log.data.approval_status, 'Pending');
  assert.equal(
    (
      await req(
        'site-resources/equipment-logs',
        'POST',
        { ...payload, equipment_id: other.data.id, reference: 'DRV-LOG-02' },
        driver,
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await req(
        'site-resources/equipment-logs/' + log.data.id,
        'PATCH',
        { approval_status: 'Approved' },
        driver,
      )
    ).status,
    403,
  );
  const approved = await req(
    'site-resources/equipment-logs/' + log.data.id,
    'PATCH',
    { approval_status: 'Approved' },
    supervisor,
  );
  assert.equal(approved.status, 200);
  assert.equal(approved.data.reviewed_by_name, 'Site Supervisor');
  const refreshed = (await req('site-resources')).data;
  assert.equal(refreshed.equipment.find((x) => x.id === machine.data.id).hours, 5075);
});
test('in-house equipment can be rented out with insurance and renewal details', async () => {
  const made = await req('site-resources/equipment', 'POST', {
    project_id: project.id,
    name: 'Company tipper',
    category: 'Tipper / truck',
    registration: 'OWN-TIP-01',
    ownership: 'In-house',
    meter_unit: 'Kilometres',
    opening_meter: 12000,
  });
  assert.equal(made.status, 201);
  const update = {
    ...made.data,
    project_id: project.id,
    ownership: 'In-house',
    usage_mode: 'Rented out',
    renter_name: 'Himal Road JV',
    rental_basis: 'Daily',
    rental_rate: 18000,
    engine_no: 'ENG-7788',
    chassis_no: 'CH-9900',
    insurer: 'Nepal Insurance',
    insurance_policy: 'POL-2026-44',
    insurance_expiry: '2027-01-15',
    tax_expiry: '2027-02-10',
    fitness_expiry: '2027-03-01',
    meter_unit: 'Kilometres',
  };
  const changed = await req('site-resources/equipment/' + made.data.id, 'PATCH', update);
  assert.equal(changed.status, 200);
  assert.equal(changed.data.usage_mode, 'Rented out');
  assert.equal(changed.data.renter_name, 'Himal Road JV');
  const current = (await req('site-resources')).data.equipment.find((x) => x.id === made.data.id);
  assert.equal(current.insurance_policy, 'POL-2026-44');
  assert.equal(current.insurance_expiry, '2027-01-15');
  const log = await req('site-resources/equipment-logs', 'POST', {
    equipment_id: made.data.id,
    log_date: '2026-10-25',
    status: 'Maintenance',
    opening_meter: 12000,
    closing_meter: 12000,
    fuel_quantity: 0,
    fuel_cost: 0,
    rental_charge: 0,
    rental_income: 18000,
    maintenance_cost: 4500,
    maintenance_details: 'Changed engine oil and filters',
    next_service_date: '2027-01-25',
    next_service_meter: 15000,
    reference: 'OWN-MNT-01',
  });
  assert.equal(log.status, 201);
  assert.equal(log.data.rental_income, 18000);
  assert.equal(log.data.maintenance_cost, 4500);
  assert.equal(log.data.next_service_meter, 15000);
});

test('equipment transfer preserves project and driver handover history', async () => {
  const projects = (await req('data')).data.projects,
    destination = projects.find((p) => p.id !== project.id);
  const oldUser = await req('users', 'POST', {
      name: 'Old Driver',
      email: 'old-driver@resources.test',
      password: 'Test-old-driver-123!',
      role: 'driver',
      project_ids: [project.id],
    }),
    newUser = await req('users', 'POST', {
      name: 'New Operator',
      email: 'new-operator@resources.test',
      password: 'Test-new-operator-123!',
      role: 'equipment_operator',
      project_ids: [destination.id],
    });
  const machine = await req('site-resources/equipment', 'POST', {
    project_id: project.id,
    assigned_user_id: oldUser.data.id,
    name: 'Transfer excavator',
    category: 'Excavator',
    registration: 'MOVE-EX-01',
    ownership: 'In-house',
    meter_unit: 'Hours',
    opening_meter: 700,
  });
  const moved = await req('site-resources/equipment-transfers', 'POST', {
    equipment_id: machine.data.id,
    to_project_id: destination.id,
    to_assigned_user_id: newUser.data.id,
    transfer_date: '2026-10-26',
    meter_reading: 705,
    reference: 'ET-001',
    reason: 'Excavation work completed at previous site',
  });
  assert.equal(moved.status, 201);
  assert.equal(moved.data.from_project_id, project.id);
  assert.equal(moved.data.to_project_id, destination.id);
  const resources = (await req('site-resources')).data,
    current = resources.equipment.find((x) => x.id === machine.data.id);
  assert.equal(current.project_id, destination.id);
  assert.equal(current.assigned_user_id, newUser.data.id);
  assert.equal(
    resources.equipment_transfers.find((x) => x.id === moved.data.id).from_assigned_user_id,
    oldUser.data.id,
  );
  const oldCookie = (
      await req(
        'login',
        'POST',
        { email: 'old-driver@resources.test', password: 'Test-old-driver-123!' },
        null,
      )
    ).cookie,
    newCookie = (
      await req(
        'login',
        'POST',
        { email: 'new-operator@resources.test', password: 'Test-new-operator-123!' },
        null,
      )
    ).cookie;
  assert(
    !(await req('site-resources', 'GET', null, oldCookie)).data.equipment.some(
      (x) => x.id === machine.data.id,
    ),
  );
  assert(
    (await req('site-resources', 'GET', null, newCookie)).data.equipment.some(
      (x) => x.id === machine.data.id,
    ),
  );
});

test('fuel request requires an authorized approval before actual refill is recorded', async () => {
  const driverUser = await req('users', 'POST', {
      name: 'Fuel Driver',
      email: 'fuel-driver@resources.test',
      password: 'Test-fuel-driver-123!',
      role: 'driver',
      project_ids: [],
    }),
    machine = await req('site-resources/equipment', 'POST', {
      project_id: project.id,
      assigned_user_id: driverUser.data.id,
      name: 'Fuel test truck',
      category: 'Tipper / truck',
      registration: 'FUEL-TR-01',
      ownership: 'In-house',
      meter_unit: 'Kilometres',
      opening_meter: 9000,
    }),
    driver = (
      await req(
        'login',
        'POST',
        { email: 'fuel-driver@resources.test', password: 'Test-fuel-driver-123!' },
        null,
      )
    ).cookie;
  const request = await req(
    'site-resources/equipment-fuel-requests',
    'POST',
    {
      equipment_id: machine.data.id,
      request_date: '2026-10-26',
      requested_quantity: 200,
      purpose: 'Aggregate hauling for the next shift',
      destination: 'Approved fuel station',
    },
    driver,
  );
  assert.equal(request.status, 201);
  assert.equal(request.data.status, 'Pending');
  assert.equal(
    (await req('site-resources', 'GET', null, driver)).data.equipment_fuel_requests.find(
      (row) => row.id === request.data.id,
    )?.can_approve,
    false,
  );
  assert(
    (await req('site-resources')).data.equipment_fuel_requests.some(
      (x) => x.id === request.data.id,
    ),
  );
  assert.equal(
    (
      await req(
        'site-resources/equipment-fuel-requests/' + request.data.id,
        'PATCH',
        { status: 'Approved', approved_quantity: 180 },
        driver,
      )
    ).status,
    403,
  );
  const approved = await req(
    'site-resources/equipment-fuel-requests/' + request.data.id,
    'PATCH',
    { status: 'Approved', approved_quantity: 180 },
    supervisor,
  );
  assert.equal(approved.status, 200, JSON.stringify(approved));
  assert.equal(approved.data.approved_quantity, 180);
  assert.equal(
    (
      await req(
        'site-resources/equipment-fuel-requests/' + request.data.id,
        'PATCH',
        {
          status: 'Fulfilled',
          fulfilled_quantity: 200,
          fulfilled_date: '2026-10-26',
          receipt_reference: 'FUEL-SLIP-01',
        },
        driver,
      )
    ).status,
    409,
  );
  const refillPath = 'site-resources/equipment-fuel-requests/' + request.data.id;
  const refill = {
    status: 'Fulfilled',
    fulfilled_quantity: 175,
    refill_amount: 28000,
    fulfilled_date: '2026-10-26',
    receipt_reference: 'FUEL-SLIP-01',
  };
  const missing = await req(refillPath, 'PATCH', refill, driver);
  assert.equal(missing.status, 400);
  assert.match(missing.data.error, /fuel bill or payment receipt/);
  const invalid = await req(
    refillPath,
    'PATCH',
    {
      ...refill,
      invoice_photo: { name: 'receipt.png', data: 'aGVsbG8=' },
    },
    driver,
  );
  assert.equal(invalid.status, 400);
  assert.equal(
    (await req('site-resources')).data.equipment_fuel_requests.find(
      (row) => row.id === request.data.id,
    )?.status,
    'Approved',
  );
  const fulfilled = await req(
    refillPath,
    'PATCH',
    {
      ...refill,
      invoice_photo: {
        name: 'invoice.png',
        data: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0]).toString('base64'),
      },
    },
    driver,
  );
  assert.equal(fulfilled.status, 200);
  assert.equal(fulfilled.data.status, 'Fulfilled');
  assert.equal(fulfilled.data.fulfilled_quantity, 175);
  assert.equal(fulfilled.data.refill_amount, 28000);
  assert.equal(fulfilled.data.invoice_photo.type, 'image/png');
  const saved = (await req('site-resources')).data.equipment_fuel_requests.find(
    (x) => x.id === request.data.id,
  );
  assert.equal(saved.refill_amount, 28000);
  assert.equal(saved.invoice_photo.name, 'invoice.png');
  const accounts = (await req('commerce')).data;
  const linked = accounts.fuel_expenses.filter((x) => x.id === request.data.id);
  assert.equal(linked.length, 1);
  assert.equal(linked[0].refill_amount, 28000);
  assert.equal(linked[0].invoice_photo.name, 'invoice.png');
});

test('a storekeeper refills approved equipment from site fuel stock using a slip', async () => {
  const email = 'drum-storekeeper@resources.test';
  const password = 'Test-drum-storekeeper-123!';
  const staff = await req('users', 'POST', {
    name: 'Fuel Storekeeper',
    email,
    password,
    role: 'storekeeper',
    project_ids: [project.id],
  });
  assert.equal(staff.status, 201, JSON.stringify(staff.data));
  const storekeeper = (await req('login', 'POST', { email, password }, null)).cookie;
  const machine = await req('site-resources/equipment', 'POST', {
    project_id: project.id,
    name: 'Site crane',
    category: 'Crane',
    registration: 'CRANE-DRUM-01',
    ownership: 'In-house',
    opening_meter: 0,
  });
  const stock = await req(
    'site-resources/materials',
    'POST',
    {
      project_id: project.id,
      name: 'Diesel',
      category: 'Fuel',
      unit: 'litres',
      store_location: 'Drum 1',
      opening_stock: 60,
      minimum: 10,
    },
    storekeeper,
  );
  assert.equal(stock.status, 201, JSON.stringify(stock.data));
  const request = await req('site-resources/equipment-fuel-requests', 'POST', {
    equipment_id: machine.data.id,
    request_date: '2026-10-26',
    requested_quantity: 70,
    purpose: 'Crane work',
    destination: 'Site drum',
  });
  assert.equal(request.status, 201, JSON.stringify(request.data));
  const path = 'site-resources/equipment-fuel-requests/' + request.data.id;
  const refill = {
    status: 'Fulfilled',
    fulfilled_quantity: 45.75,
    fulfilled_date: '2026-10-26',
    receipt_reference: 'DRUM-SLIP-01',
    fuel_stock_id: stock.data.id,
  };
  assert.equal((await req(path, 'PATCH', refill, storekeeper)).status, 409);
  assert.equal((await req(path, 'PATCH', { status: 'Approved' }, supervisor)).status, 200);
  const approved = (
    await req('site-resources', 'GET', null, storekeeper)
  ).data.equipment_fuel_requests.find((r) => r.id === request.data.id);
  assert.equal(approved.can_fulfil_station, false);
  assert.deepEqual(approved.fuel_stock_options, [
    { id: stock.data.id, label: 'Diesel · Drum 1', stock: 60 },
  ]);
  assert.equal(
    (await req(path, 'PATCH', { ...refill, fulfilled_quantity: 61 }, storekeeper)).status,
    409,
  );
  assert.equal(
    (await req(path, 'PATCH', { ...refill, fuel_stock_id: machine.data.id }, storekeeper)).status,
    404,
  );
  const results = await Promise.all([
    req(path, 'PATCH', refill, storekeeper),
    req(path, 'PATCH', refill, storekeeper),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  const fulfilled = results.find((r) => r.status === 200).data;
  assert.equal(fulfilled.status, 'Fulfilled');
  assert.equal(fulfilled.invoice_photo, null);
  const records = (await req('site-resources')).data;
  assert.equal(records.materials.find((m) => m.id === stock.data.id).stock, 14.25);
  assert.equal(
    records.equipment_fuel_requests.find((r) => r.id === request.data.id).stock_source,
    'Diesel · Drum 1',
  );
  const moves = records.material_transactions.filter((m) => m.material_id === stock.data.id);
  assert.equal(moves.length, 1);
  assert.equal(moves[0].id, fulfilled.stock_movement_id);
  assert.equal(moves[0].quantity, 45.75);
  assert.equal(moves[0].destination, 'CRANE-DRUM-01');
  const receipt = await req(
    'site-resources/material-transactions',
    'POST',
    {
      material_id: stock.data.id,
      type: 'Receipt',
      transaction_date: '2026-10-27',
      quantity: 25.75,
      reference: 'DRUM-SUPPLY-01',
    },
    storekeeper,
  );
  assert.equal(receipt.status, 201, JSON.stringify(receipt.data));
  const updatedDrum = (await req('site-resources', 'GET', null, storekeeper)).data.materials.find(
    (m) => m.id === stock.data.id,
  );
  assert.equal(updatedDrum.project_id, project.id);
  assert.equal(updatedDrum.stock, 40);
  assert.equal(updatedDrum.is_fuel_stock, true);
  assert(!(await req('commerce')).data.fuel_expenses.some((r) => r.id === request.data.id));
  assert(
    !(await req('projects/' + project.id + '/material-use')).data.issues.some(
      (r) => r.id === moves[0].id,
    ),
  );
});

test('authorized reviewers can approve their own and other users’ fuel and maintenance requests', async () => {
  const machine = await req('site-resources/equipment', 'POST', {
    project_id: project.id,
    name: 'Supervisor approval truck',
    category: 'Truck',
    registration: 'SUP-APPROVAL-01',
    ownership: 'In-house',
    opening_meter: 0,
  });
  assert.equal(machine.status, 201);
  const reviewer = {
    email: 'request-reviewer@resources.test',
    password: 'Test-request-reviewer-123!',
  };
  const reviewerUser = await req('users', 'POST', {
    ...reviewer,
    name: 'Assigned fuel and maintenance reviewer',
    role: 'driver',
    permissions: ['approve:equipment_logs'],
    project_ids: [project.id],
  });
  assert.equal(reviewerUser.status, 201, JSON.stringify(reviewerUser.data));
  const reviewerAuth = (await req('login', 'POST', reviewer, null)).cookie;
  const shared = { equipment_id: machine.data.id, request_date: '2026-12-16' };
  for (const [kind, body, approval, recordKey, attentionKind] of [
    [
      'equipment-fuel-requests',
      { requested_quantity: 30, purpose: 'Transport' },
      { approved_quantity: 25 },
      'equipment_fuel_requests',
      'fuel_requests',
    ],
    [
      'equipment-maintenance-requests',
      {
        issue: 'Routine service',
        maintenance_type: 'Service',
        urgency: 'Normal',
        estimated_cost: 4500,
      },
      { approved_amount: 4000 },
      'equipment_maintenance_requests',
      'maintenance_requests',
    ],
  ]) {
    const path = 'site-resources/' + kind;
    const request = await req(path, 'POST', { ...shared, ...body }, supervisor);
    assert.equal(request.status, 201, JSON.stringify(request.data));
    const records = (await req('site-resources', 'GET', null, supervisor)).data;
    assert.equal(records[recordKey].find((row) => row.id === request.data.id)?.can_approve, true);
    const attention = (await req('attention', 'GET', null, supervisor)).data;
    assert.ok(
      attention.some(
        (item) => item.id === request.data.id && item.kind === 'approval:' + attentionKind,
      ),
    );
    const decision = await req(
      path + '/' + request.data.id,
      'PATCH',
      { ...approval, status: 'Approved' },
      supervisor,
    );
    assert.equal(decision.status, 200, JSON.stringify(decision.data));
    assert.equal(decision.data.status, 'Approved');
    assert.equal(decision.data.reviewed_by, request.data.requested_by);

    const other = await req(path, 'POST', { ...shared, ...body }, supervisor);
    assert.equal(other.status, 201);
    const reviewerRecords = (await req('site-resources', 'GET', null, reviewerAuth)).data;
    assert.equal(
      reviewerRecords[recordKey].find((row) => row.id === other.data.id)?.can_approve,
      true,
    );
    const otherDecision = await req(
      path + '/' + other.data.id,
      'PATCH',
      { ...approval, status: 'Approved' },
      reviewerAuth,
    );
    assert.equal(otherDecision.status, 200, JSON.stringify(otherDecision.data));
    assert.equal(otherDecision.data.reviewed_by, reviewerUser.data.id);
  }
});

test('machine log API replays identical submission references without duplicate work records', async () => {
  const machine = (
    await req('site-resources/equipment', 'POST', {
      project_id: project.id,
      name: 'Retry excavator',
      category: 'Excavator',
      registration: 'RETRY-EXC-1',
      ownership: 'In-house',
      meter_unit: 'Hours',
      opening_meter: 0,
    })
  ).data;
  const { randomUUID } = await import('node:crypto');
  const body = {
    equipment_id: machine.id,
    log_date: '2026-10-29',
    status: 'Working',
    opening_meter: 0,
    closing_meter: 8,
    reference: 'RETRY-LOG-001',
    work_description: 'Excavation',
    submission_id: randomUUID(),
  };
  const results = await Promise.all([
    req('site-resources/equipment-logs', 'POST', body, supervisor),
    req('site-resources/equipment-logs', 'POST', body, supervisor),
  ]);
  assert(results.every((r) => r.status === 201));
  assert.equal(results[0].data.id, results[1].data.id);
  assert.equal(results.filter((r) => r.data.replayed).length, 1);
  assert.equal(
    (await req('site-resources/equipment-logs', 'POST', { ...body, closing_meter: 9 }, supervisor))
      .status,
    409,
  );
  const rows = (await req('site-resources')).data.equipment_logs.filter(
    (r) => r.equipment_id === machine.id,
  );
  assert.equal(rows.length, 1);
});

test('equipment assignment and logs retain stage links across project transfers', async () => {
  const other = (await req('data')).data.projects.find((p) => p.id !== project.id),
    makeStage = async (title, project_id = project.id) =>
      (
        await req('timeline', 'POST', {
          project_id,
          title,
          start_date: '2026-10-01',
          end_date: '2026-12-01',
          actual_start: '2026-10-01',
          progress: 20,
          weight: 1,
          planned_cost: 0,
        })
      ).data,
    a = await makeStage('Equipment clearance'),
    foreign = await makeStage('Other equipment stage', other.id),
    input = {
      project_id: project.id,
      name: 'Stage JCB',
      registration: 'STAGE-JCB-TEST',
      category: 'Backhoe loader',
      ownership: 'In-house',
      meter_unit: 'Hours',
      opening_meter: 0,
    };
  const machine = (await req('site-resources/equipment', 'POST', input)).data;
  assert.equal(machine.assigned_milestone_id, a.id);
  const entry = {
    equipment_id: machine.id,
    log_date: '2026-10-31',
    status: 'Working',
    opening_meter: 0,
    closing_meter: 2,
    reference: 'STAGE-LOG-TEST',
    work_description: 'Clearance work',
  };
  const log = await req('site-resources/equipment-logs', 'POST', entry);
  assert.equal(log.status, 201);
  assert.equal(log.data.milestone_id, a.id);
  assert.equal(log.data.stage_title, a.title);
  assert.equal(
    (
      await req('site-resources/equipment-logs', 'POST', {
        ...entry,
        opening_meter: 2,
        closing_meter: 3,
        reference: 'FOREIGN-STAGE-TEST',
        milestone_id: foreign.id,
      })
    ).status,
    400,
  );
  await makeStage('Equipment foundation');
  const second = (
    await req('site-resources/equipment', 'POST', { ...input, registration: 'STAGE-JCB-SECOND' })
  ).data;
  assert.equal(second.assigned_milestone_id, null);
  assert.equal(
    (
      await req('site-resources/equipment-logs', 'POST', {
        ...entry,
        equipment_id: second.id,
        reference: 'AMBIGUOUS-STAGE-TEST',
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await req('site-resources/equipment-logs', 'POST', {
        ...entry,
        equipment_id: second.id,
        reference: 'EXPLICIT-STAGE-TEST',
        milestone_id: a.id,
      })
    ).status,
    201,
  );
  const transfer = await req('site-resources/equipment-transfers', 'POST', {
    equipment_id: machine.id,
    to_project_id: other.id,
    meter_reading: 2,
    transfer_date: '2026-10-31',
    reference: 'STAGE-TRANSFER-TEST',
    reason: 'Next site',
  });
  assert.equal(transfer.status, 201);
  const state = (await req('site-resources')).data;
  assert.equal(state.equipment.find((e) => e.id === machine.id).assigned_milestone_id, null);
  assert.equal(state.equipment_logs.find((l) => l.id === log.data.id).milestone_id, a.id);
  const sourceView = (await req('site-resources', 'GET', null, supervisor)).data;
  assert.equal(sourceView.equipment_logs.find((l) => l.id === log.data.id).milestone_id, a.id);
  assert(!sourceView.equipment.some((e) => e.id === machine.id));
  const next = await req('site-resources/equipment-logs', 'POST', {
    ...entry,
    opening_meter: 2,
    closing_meter: 4,
    reference: 'NEW-SITE-STAGE-TEST',
  });
  assert.equal(next.status, 201);
  assert.equal(next.data.milestone_id, foreign.id);
});
