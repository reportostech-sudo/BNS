import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import ExcelJS from 'exceljs';
let child, admin, manager, engineer, project, item, measurement;
const base = 'http://127.0.0.1:13101/api/';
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
      PORT: '13101',
      DATABASE_URL: '',
      COMMERCE_EPHEMERAL: 'true',
      ADMIN_USERNAME: 'admin',
      ADMIN_EMAIL: 'admin@controls.test',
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
    child.once('error', reject);
    child.once('exit', (code) => reject(Error('Server exited ' + code)));
  });
  admin = (
    await req('login', 'POST', { username: 'admin', password: 'Test-admin-password-123!' }, null)
  ).cookie;
  project = (await req('data')).data.projects[0];
  for (const role of ['project_manager', 'engineer']) {
    const email = role + '@controls.test';
    await req('users', 'POST', {
      name: role,
      email,
      password: 'Test-controls-password-123!',
      role,
      project_ids: [project.id],
    });
    const cookie = (
      await req('login', 'POST', { email, password: 'Test-controls-password-123!' }, null)
    ).cookie;
    if (role === 'project_manager') manager = cookie;
    else engineer = cookie;
  }
});
after(() => child?.kill());
test('cost codes and BOQ items enforce management access and unique project numbering', async () => {
  const denied = await req(
    'project-controls/cost-codes',
    'POST',
    { project_id: project.id, code: '01', name: 'Earthwork' },
    engineer,
  );
  assert.equal(denied.status, 403);
  const code = await req('project-controls/cost-codes', 'POST', {
    project_id: project.id,
    code: '01',
    name: 'Earthwork',
    budget: 5000000,
  });
  assert.equal(code.status, 201);
  assert.equal(
    (
      await req(
        'project-controls/cost-codes',
        'POST',
        { project_id: project.id, code: '01', name: 'Duplicate' },
        manager,
      )
    ).status,
    409,
  );
  const made = await req('project-controls/boq-items', 'POST', {
    project_id: project.id,
    cost_code_id: code.data.id,
    item_no: '1.1',
    description: 'Roadway excavation',
    unit: 'm³',
    contract_quantity: 1000,
    revised_quantity: 1200,
    rate: 350,
  });
  assert.equal(made.status, 201);
  item = made.data;
});
test('measurements require independent approval and cannot exceed revised BOQ quantity', async () => {
  const made = await req(
    'project-controls/measurements',
    'POST',
    {
      boq_item_id: item.id,
      measurement_date: '2026-10-24',
      reference: 'MB-001',
      location: 'Ch 1+000 to 1+200',
      quantity: 400,
      notes: 'Joint measurement',
    },
    engineer,
  );
  assert.equal(made.status, 201);
  measurement = made.data;
  assert.equal(
    (
      await req(
        'project-controls/measurements/' + measurement.id,
        'PATCH',
        { status: 'Approved' },
        engineer,
      )
    ).status,
    403,
  );
  const approved = await req(
    'project-controls/measurements/' + measurement.id,
    'PATCH',
    { status: 'Approved' },
    manager,
  );
  assert.equal(approved.status, 200);
  assert.equal(approved.data.reviewed_by_name, 'project_manager');
  const openingPath = 'project-controls/boq-items/' + item.id;
  assert.equal((await req(openingPath, 'PATCH', { opening_quantity: 300 }, engineer)).status, 403);
  assert.equal((await req(openingPath, 'PATCH', { opening_quantity: 801 }, manager)).status, 409);
  assert.equal((await req(openingPath, 'PATCH', { opening_quantity: 300 }, manager)).status, 200);
  const overRemaining = await req(
    'project-controls/measurements',
    'POST',
    {
      boq_item_id: item.id,
      measurement_date: '2026-10-25',
      reference: 'MB-OPENING-BALANCE',
      quantity: 501,
    },
    engineer,
  );
  assert.equal(overRemaining.status, 201);
  assert.equal(
    (
      await req(
        'project-controls/measurements/' + overRemaining.data.id,
        'PATCH',
        { status: 'Approved' },
        manager,
      )
    ).status,
    409,
  );
  assert.equal((await req(openingPath, 'PATCH', { opening_quantity: 0 }, manager)).status, 200);
  const over = await req(
    'project-controls/measurements',
    'POST',
    { boq_item_id: item.id, measurement_date: '2026-10-25', reference: 'MB-002', quantity: 900 },
    engineer,
  );
  assert.equal(over.status, 201);
  assert.equal(
    (
      await req(
        'project-controls/measurements/' + over.data.id,
        'PATCH',
        { status: 'Approved' },
        manager,
      )
    ).status,
    409,
  );
});
test('BOQ rates and values are hidden without project-value permission', async () => {
  const restricted = (await req('project-controls', 'GET', null, engineer)).data;
  assert.equal(restricted.can_view_values, false);
  assert(!Object.hasOwn(restricted.boq_items[0], 'rate'));
  assert(!Object.hasOwn(restricted.cost_codes[0], 'budget'));
  const full = (await req('project-controls', 'GET', null, manager)).data;
  assert.equal(full.can_view_values, false);
  assert(!Object.hasOwn(full.boq_items[0], 'rate'));
  assert.equal(full.can_prepare_client_certificates, true);
  assert.equal(Number(full.client_certificate_candidates[0].rate), 350);
  const director = (await req('project-controls')).data;
  assert.equal(director.can_view_values, true);
  assert.equal(Number(director.boq_items[0].rate), 350);
});
test('client IPC snapshots approved measurements, calculates deductions and requires independent review', async () => {
  const made = await req(
    'project-controls/client-certificates',
    'POST',
    {
      project_id: project.id,
      certificate_no: 'IPC-001',
      period_from: '2026-10-01',
      period_to: '2026-10-31',
      measurement_ids: [measurement.id],
      retention_rate: 5,
      advance_recovery: 10000,
      other_deductions: 2000,
      tax_rate: 13,
      note: 'October client valuation',
    },
    manager,
  );
  assert.equal(made.status, 201);
  assert.equal(made.data.gross_work, 140000);
  assert.equal(made.data.retention_amount, 7000);
  assert.equal(made.data.tax_amount, 18200);
  assert.equal(made.data.net_receivable, 139200);
  assert.equal(made.data.lines[0].measurement_reference, 'MB-001');
  assert.equal(
    (
      await req(
        'project-controls/client-certificates/' + made.data.id,
        'PATCH',
        { status: 'Approved' },
        manager,
      )
    ).status,
    403,
  );
  const duplicate = await req(
    'project-controls/client-certificates',
    'POST',
    {
      project_id: project.id,
      certificate_no: 'IPC-002',
      period_from: '2026-10-01',
      period_to: '2026-10-31',
      measurement_ids: [measurement.id],
      retention_rate: 5,
      advance_recovery: 0,
      other_deductions: 0,
      tax_rate: 13,
    },
    manager,
  );
  assert.equal(duplicate.status, 409);
  const approved = await req('project-controls/client-certificates/' + made.data.id, 'PATCH', {
    status: 'Approved',
    review_note: 'Measurement book and calculation checked',
  });
  assert.equal(approved.status, 200);
  const data = (await req('project-controls')).data;
  assert.equal(data.client_certificates[0].status, 'Approved');
  assert.deepEqual(
    data.client_certificate_events.map((event) => event.action),
    ['Submitted', 'Approved'],
  );
});
test('variations record cost and time impacts with independent approval', async () => {
  const made = await req(
    'project-controls/variations',
    'POST',
    {
      project_id: project.id,
      cost_code_id: item.cost_code_id,
      variation_no: 'VO-001',
      title: 'Additional retaining wall',
      description: 'Extend wall after unstable slope was exposed',
      reason: 'Unforeseen ground condition',
      submitted_date: '2026-10-24',
      cost_impact: 750000,
      time_impact_days: 12,
    },
    manager,
  );
  assert.equal(made.status, 201);
  assert.equal(
    (
      await req(
        'project-controls/variations/' + made.data.id,
        'PATCH',
        { status: 'Approved' },
        manager,
      )
    ).status,
    403,
  );
  const approved = await req('project-controls/variations/' + made.data.id, 'PATCH', {
    status: 'Approved',
    review_note: 'Client instruction verified',
  });
  assert.equal(approved.status, 200);
  assert.equal(approved.data.reviewed_by_name, 'Administrator');
  const restricted = (await req('project-controls', 'GET', null, engineer)).data.variations[0];
  assert(!Object.hasOwn(restricted, 'cost_impact'));
  assert.equal(restricted.time_impact_days, 12);
});
test('subcontract RA bills calculate retention, advance recovery, TDS and independent approval', async () => {
  const users = (await req('users')).data,
    pm = users.find((u) => u.email === 'project_manager@controls.test');
  await req('users/' + pm.id, 'PATCH', {
    name: pm.name,
    email: pm.email,
    role: pm.role,
    active: true,
    project_ids: [project.id],
    permissions: [
      'manage:boq',
      'measure:boq',
      'approve:measurements',
      'view:project_values',
      'verify:subcontract_attendance',
    ],
  });
  const order = await req('project-controls/subcontract-orders', 'POST', {
    project_id: project.id,
    work_order_no: 'SC-WO-001',
    subcontractor_name: 'Himal Civil Works',
    subcontractor_pan: '600100200',
    scope: 'Stone masonry and retaining wall',
    start_date: '2026-10-24',
    end_date: '2027-02-28',
    contract_value: 2000000,
    retention_rate: 5,
    advance_amount: 200000,
  });
  assert.equal(order.status, 201);
  const claim = await req(
    'project-controls/subcontract-claims',
    'POST',
    {
      subcontract_order_id: order.data.id,
      claim_no: 'RA-01',
      period_end: '2026-11-30',
      work_description: 'First-stage retaining wall works',
      gross_amount: 500000,
      advance_recovery: 50000,
      tds_rate: 1.5,
    },
    manager,
  );
  assert.equal(claim.status, 201);
  assert.equal(claim.data.retention_amount, 25000);
  assert.equal(claim.data.tds_amount, 7500);
  assert.equal(claim.data.net_payable, 417500);
  assert.equal(
    (
      await req(
        'project-controls/subcontract-claims/' + claim.data.id,
        'PATCH',
        { status: 'Approved' },
        manager,
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await req('project-controls/subcontract-claims/' + claim.data.id, 'PATCH', {
        status: 'Approved',
      })
    ).status,
    200,
  );
  const over = await req(
    'project-controls/subcontract-claims',
    'POST',
    {
      subcontract_order_id: order.data.id,
      claim_no: 'RA-OVER',
      period_end: '2026-12-31',
      work_description: 'Invalid excess claim',
      gross_amount: 1600000,
      advance_recovery: 0,
      tds_rate: 1.5,
    },
    manager,
  );
  assert.equal(over.status, 409);
  const pending = [];
  for (const suffix of ['A', 'B']) {
    const result = await req(
      'project-controls/subcontract-claims',
      'POST',
      {
        subcontract_order_id: order.data.id,
        claim_no: 'RA-CONCURRENT-' + suffix,
        period_end: '2026-12-31',
        work_description: 'Pending overlapping certification',
        gross_amount: 1000000,
        advance_recovery: 100000,
        tds_rate: 0,
      },
      manager,
    );
    assert.equal(result.status, 201);
    pending.push(result.data);
  }
  const decisions = await Promise.all(
    pending.map((entry) =>
      req('project-controls/subcontract-claims/' + entry.id, 'PATCH', { status: 'Approved' }),
    ),
  );
  assert.deepEqual(decisions.map((entry) => entry.status).sort(), [200, 409]);
  const advanceOrder = await req('project-controls/subcontract-orders', 'POST', {
    project_id: project.id,
    work_order_no: 'SC-ADVANCE-CAP',
    subcontractor_name: 'Advance recovery contractor',
    scope: 'Advance recovery concurrency test',
    start_date: '2026-10-24',
    end_date: '2027-02-28',
    contract_value: 100000,
    retention_rate: 0,
    advance_amount: 20000,
  });
  assert.equal(advanceOrder.status, 201);
  const advanceClaims = [];
  for (const suffix of ['A', 'B']) {
    const result = await req(
      'project-controls/subcontract-claims',
      'POST',
      {
        subcontract_order_id: advanceOrder.data.id,
        claim_no: 'ADV-' + suffix,
        period_end: '2026-12-31',
        work_description: 'Certified work with mobilisation recovery',
        gross_amount: 20000,
        advance_recovery: 15000,
        tds_rate: 0,
      },
      manager,
    );
    assert.equal(result.status, 201);
    advanceClaims.push(result.data);
  }
  const advanceDecisions = await Promise.all(
    advanceClaims.map((entry) =>
      req('project-controls/subcontract-claims/' + entry.id, 'PATCH', { status: 'Approved' }),
    ),
  );
  assert.deepEqual(advanceDecisions.map((entry) => entry.status).sort(), [200, 409]);
  assert.match(
    JSON.stringify(advanceDecisions.find((entry) => entry.status === 409).data),
    /mobilisation advance/,
  );
  const hidden = (await req('project-controls', 'GET', null, engineer)).data;
  assert(!Object.hasOwn(hidden.subcontract_orders[0], 'contract_value'));
  assert(!Object.hasOwn(hidden.subcontract_claims[0], 'net_payable'));
});
test('subcontract workers, muster and BOQ progress remain separate from payroll and drive RA values', async () => {
  const order = await req('project-controls/subcontract-orders', 'POST', {
    project_id: project.id,
    work_order_no: 'SC-LABOUR-OPS',
    subcontractor_name: 'Labour Gang Contractor',
    subcontractor_pan: '600220011',
    contract_type: 'Labour only',
    scope: 'Excavation labour with company-supplied materials and equipment',
    material_responsibility: 'Company supplies required materials',
    equipment_responsibility: 'Company supplies excavator; contractor supplies hand tools',
    safety_requirements: 'Induction and PPE required before attendance',
    start_date: '2026-11-01',
    end_date: '2027-03-31',
    contract_value: 500000,
    retention_rate: 5,
    advance_amount: 0,
  });
  assert.equal(order.status, 201, JSON.stringify(order.data));
  assert.equal(order.data.contract_type, 'Labour only');
  const worker = await req('project-controls/subcontract-workers', 'POST', {
    subcontract_order_id: order.data.id,
    worker_code: 'SCW-001',
    name: 'Subcontract Worker One',
    trade: 'Excavation worker',
    joined_date: '2026-11-01',
    safety_inducted: true,
    ppe_issued: true,
  });
  assert.equal(worker.status, 201, JSON.stringify(worker.data));
  const stage = await req('timeline', 'POST', {
    project_id: project.id,
    title: 'Excavation section',
    start_date: '2026-11-01',
    end_date: '2026-12-30',
    progress: 0,
    weight: 1,
    planned_cost: 0,
  });
  assert.equal(stage.status, 201);
  const attendance = await req(
    'project-controls/subcontract-attendance',
    'POST',
    {
      worker_id: worker.data.id,
      work_date: '2026-11-10',
      attendance_status: 'Present',
      hours: 8,
      overtime_hours: 1,
      work_location: 'Chainage 1+100',
      work_description: 'Manual trimming after excavation',
      milestone_id: stage.data.id,
    },
    engineer,
  );
  assert.equal(attendance.status, 201, JSON.stringify(attendance.data));
  const attendancePath = 'project-controls/subcontract-attendance/' + attendance.data.id;
  assert.equal(attendance.data.milestone_id, stage.data.id);
  assert.equal(attendance.data.verification_status, 'Pending');
  assert.equal(
    (await req(attendancePath, 'PATCH', { action: 'verify', version: 1 }, engineer)).status,
    403,
  );
  const returned = await req(
    attendancePath,
    'PATCH',
    {
      action: 'return',
      version: 1,
      review_note: 'Confirm the chainage.',
    },
    manager,
  );
  assert.equal(returned.status, 200, JSON.stringify(returned.data));
  assert.equal(returned.data.verification_status, 'Returned');
  const corrected = await req(
    attendancePath,
    'PATCH',
    {
      ...attendance.data,
      action: 'correct',
      version: returned.data.version,
      work_location: 'Chainage 1+120',
    },
    engineer,
  );
  assert.equal(corrected.status, 200);
  assert.equal(corrected.data.verification_status, 'Pending');
  assert.equal(
    (await req(attendancePath, 'PATCH', { action: 'verify', version: 1 }, manager)).status,
    409,
  );
  const verified = await req(
    attendancePath,
    'PATCH',
    { action: 'verify', version: corrected.data.version },
    manager,
  );
  assert.equal(verified.status, 200);
  assert.equal(verified.data.verification_status, 'Verified');
  assert.equal(verified.data.work_location, 'Chainage 1+120');
  assert.deepEqual(
    verified.data.review_history.entries.map((row) => row.action),
    ['return', 'correct', 'verify'],
  );
  const report = await req('site-report-builder', 'POST', {
    project_id: project.id,
    report_date: '2026-11-10',
  });
  assert.equal(report.status, 201);
  const subcontractLabour = report.data.site_format.labour.find((row) =>
    row.remarks?.includes('Labour Gang Contractor'),
  );
  assert.match(subcontractLabour.remarks, /SC-LABOUR-OPS · Subcontract Worker One · 1 verified/);
  assert.ok(
    report.data.activity_lines.some(
      (row) =>
        row.activity === 'Excavation section' && row.remarks.includes('Labour Gang Contractor'),
    ),
  );
  assert.equal(
    (
      await req(
        'project-controls/subcontract-attendance',
        'POST',
        { ...attendance.data, worker_id: worker.data.id },
        engineer,
      )
    ).status,
    409,
  );
  const measured = await req(
    'project-controls/subcontract-measurements',
    'POST',
    {
      subcontract_order_id: order.data.id,
      boq_item_id: item.id,
      reference: 'SC-MB-001',
      measurement_date: '2026-11-10',
      location: 'Chainage 1+100',
      quantity: 10,
      rate: 200,
      note: 'Jointly measured labour output',
    },
    engineer,
  );
  assert.equal(measured.status, 201, JSON.stringify(measured.data));
  assert.equal(measured.data.amount, 2000);
  assert.equal(
    (
      await req(
        'project-controls/subcontract-measurements/' + measured.data.id,
        'PATCH',
        { status: 'Approved' },
        engineer,
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await req('project-controls/subcontract-measurements/' + measured.data.id, 'PATCH', {
        status: 'Approved',
      })
    ).status,
    200,
  );
  const material = await req('site-resources/materials', 'POST', {
    project_id: project.id,
    name: 'Subcontract test cement',
    category: 'Cement',
    specification: 'OPC',
    unit: 'bag',
    store_location: 'Main store',
    opening_stock: 10,
    minimum: 0,
  });
  assert.equal(material.status, 201, JSON.stringify(material.data));
  const issued = await req('site-resources/material-transactions', 'POST', {
    material_id: material.data.id,
    transaction_date: '2026-11-10',
    type: 'Issue',
    quantity: 2,
    unit_rate: 50,
    reference: 'SC-ISSUE-001',
    party: 'Labour Gang Contractor',
    destination: 'Chainage 1+100',
  });
  assert.equal(issued.status, 201, JSON.stringify(issued.data));
  const linkedMaterial = await req('project-controls/subcontract-materials', 'POST', {
    subcontract_order_id: order.data.id,
    material_transaction_id: issued.data.id,
    recoverable: true,
    recovery_rate: 50,
    note: 'Contractor-responsibility consumable issued by company',
  });
  assert.equal(linkedMaterial.status, 201, JSON.stringify(linkedMaterial.data));
  assert.equal(linkedMaterial.data.recovery_amount, 100);
  const claim = await req(
    'project-controls/subcontract-claims',
    'POST',
    {
      subcontract_order_id: order.data.id,
      measurement_ids: [measured.data.id],
      claim_no: 'SC-RA-MEASURED-01',
      period_end: '2026-11-30',
      work_description: 'Approved measured excavation labour',
      advance_recovery: 0,
      other_deductions: 0,
      tds_rate: 1.5,
    },
    manager,
  );
  assert.equal(claim.status, 201, JSON.stringify(claim.data));
  assert.equal(claim.data.gross_amount, 2000);
  assert.equal(claim.data.measurement_value, 2000);
  assert.equal(claim.data.retention_amount, 100);
  assert.equal(claim.data.tds_amount, 30);
  assert.equal(claim.data.material_recovery, 100);
  assert.equal(claim.data.net_payable, 1770);
  assert.equal(
    (
      await req(
        'project-controls/subcontract-claims',
        'POST',
        {
          subcontract_order_id: order.data.id,
          measurement_ids: [measured.data.id],
          claim_no: 'SC-RA-DUPLICATE',
          period_end: '2026-11-30',
          work_description: 'Duplicate measurement attempt',
          tds_rate: 0,
        },
        manager,
      )
    ).status,
    409,
  );
  const state = (await req('project-controls')).data;
  assert(state.subcontract_workers.some((entry) => entry.id === worker.data.id));
  assert(state.subcontract_attendance.some((entry) => entry.worker_id === worker.data.id));
  assert.equal(
    state.subcontract_claim_measurements.find((entry) => entry.claim_id === claim.data.id)
      .measurement_id,
    measured.data.id,
  );
});
test('Excel BOQ preview detects sections and bulk import preserves subcontract assignments', async () => {
  const workbook = new ExcelJS.Workbook(),
    sheet = workbook.addWorksheet('BOQ');
  sheet.addRow(['S.No.', 'Description of Works', 'Unit', 'Qty.', 'Rate', 'Amount']);
  sheet.addRow(['1. Wiring', '', '', '', '', '']);
  sheet.addRow(['', 'Light points', 'point', 10, 400, 4000]);
  sheet.addRow(['2. Fixtures', '', '', '', '', '']);
  sheet.addRow(['', 'LED panel', 'set', 5, 200, 1000]);
  sheet.addRow(['', 'Sub Total', '', '', '', 1000]);
  const buffer = await workbook.xlsx.writeBuffer(),
    content =
      'data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,' +
      Buffer.from(buffer).toString('base64');
  const preview = await req('project-controls/import-preview', 'POST', {
    filename: 'sample-boq.xlsx',
    content,
  });
  assert.equal(preview.status, 201);
  assert.equal(preview.data.sections.length, 2);
  assert.equal(preview.data.items.length, 2);
  assert.equal(preview.data.total, 5000);
  preview.data.sections[0].subcontractor_name = 'Wiring Contractor';
  preview.data.sections[0].subcontractor_pan = '600123456';
  const imported = await req('project-controls/bulk-import', 'POST', {
    project_id: project.id,
    filename: preview.data.filename,
    sections: preview.data.sections,
    items: preview.data.items,
  });
  assert.equal(imported.status, 201);
  assert.deepEqual(imported.data, { sections: 2, items: 2 });
  const state = (await req('project-controls')).data,
    section = state.cost_codes.find((c) => c.subcontractor_name === 'Wiring Contractor');
  assert(section);
  assert.equal(section.subcontractor_pan, '600123456');
  assert.equal(state.boq_items.filter((i) => i.source_file === 'sample-boq.xlsx').length, 2);
});
test('imported subcontractor PAN remains hidden without project-value access', async () => {
  const restricted = (await req('project-controls', 'GET', null, engineer)).data,
    coded = restricted.cost_codes.find((c) => c.subcontractor_name === 'Wiring Contractor');
  assert(coded);
  assert(!Object.hasOwn(coded, 'subcontractor_pan'));
});
test('work-package codes are automatic per project and concurrent saves cannot duplicate them', async () => {
  const make = (body) =>
    req('project-controls/cost-codes', 'POST', {
      project_id: project.id,
      name: 'Automatic stage',
      ...body,
    });
  const first = await make({});
  assert.equal(first.status, 201);
  assert.equal(first.data.code, 'WP-0001');
  const parallel = await Promise.all([make({ parent_code: first.data.code }), make({})]);
  assert(parallel.every((r) => r.status === 201));
  assert.deepEqual(parallel.map((r) => r.data.code).sort(), ['WP-0002', 'WP-0003']);
  assert.equal(parallel[0].data.parent_code, 'WP-0001');
  const reserved = await make({ code: 'wp-0008' });
  assert.equal(reserved.status, 201);
  assert.equal((await make({})).data.code, 'WP-0009');
  const other = (await req('data')).data.projects.find((p) => p.id !== project.id);
  assert.equal((await make({ project_id: other.id })).data.code, 'WP-0001');
});
