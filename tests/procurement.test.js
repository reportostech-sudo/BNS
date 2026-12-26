import { waitForServer } from './server-ready.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import ExcelJS from 'exceljs';

let child, admin, accountant, manager, supervisor, storekeeper, project, material, request, order;
const base = 'http://127.0.0.1:13102/api/';
async function req(path, method = 'GET', body, auth = admin) {
  const response = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(auth ? { Cookie: auth } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return {
    status: response.status,
    data: await response.json(),
    cookie: response.headers.get('set-cookie')?.split(';')[0],
  };
}

before(async () => {
  child = spawn(process.execPath, ['server.js'], {
    env: {
      ...process.env,
      PORT: '13102',
      DATABASE_URL: '',
      COMMERCE_EPHEMERAL: 'true',
      ADMIN_USERNAME: 'admin',
      ADMIN_EMAIL: 'admin@procurement.test',
      ADMIN_PASSWORD: 'Test-admin-password-123!',
    },
    stdio: 'pipe',
  });
  await waitForServer(child);
  admin = (
    await req('login', 'POST', { username: 'admin', password: 'Test-admin-password-123!' }, null)
  ).cookie;
  project = (await req('data')).data.projects[0];
  for (const role of ['project_manager', 'site_supervisor', 'storekeeper', 'accountant']) {
    const email = role + '@procurement.test';
    await req('users', 'POST', {
      name: role,
      email,
      password: 'Test-procurement-password-123!',
      role,
      project_ids: [project.id],
    });
    const cookie = (
      await req('login', 'POST', { email, password: 'Test-procurement-password-123!' }, null)
    ).cookie;
    if (role === 'accountant') accountant = cookie;
    if (role === 'project_manager') manager = cookie;
    if (role === 'site_supervisor') supervisor = cookie;
    if (role === 'storekeeper') storekeeper = cookie;
  }
  material = (
    await req('site-resources/materials', 'POST', {
      project_id: project.id,
      name: 'OPC Cement',
      category: 'Cement',
      specification: '53 grade',
      unit: 'bag',
      store_location: 'Main store',
      opening_stock: 100,
      minimum: 25,
    })
  ).data;
});
after(() => child?.kill());
async function approveDemand(id) {
  const state = await req('procurement');
  const demand = state.data.requests.find((row) => row.id === id);
  const verified = await req(
    'procurement/requests/' + id,
    'PATCH',
    { action: 'verify', quantity: demand.quantity },
    manager,
  );
  assert.equal(verified.status, 200, JSON.stringify(verified.data));
  return req(
    'procurement/requests/' + id,
    'PATCH',
    { action: 'approve', quantity: demand.quantity },
    accountant,
  );
}

test('request numbers are generated per project and remain unique on concurrent submissions', async () => {
  const body = {
    project_id: project.id,
    request_date: '2030-01-02',
    required_date: '2030-01-03',
    item_description: 'Auto-numbered item',
    unit: 'piece',
    quantity: 2,
    purpose: 'Numbering check',
  };
  const [first, second] = await Promise.all([
    req('procurement/requests', 'POST', body, supervisor),
    req('procurement/requests', 'POST', { ...body, request_no: 'CLIENT-SUPPLIED' }, supervisor),
  ]);
  assert.equal(first.status, 201);
  assert.equal(second.status, 201);
  assert.notEqual(first.data.request_no, second.data.request_no);
  assert.notEqual(second.data.request_no, 'CLIENT-SUPPLIED');
  const prefix =
    'MR-' +
    project.code
      .toUpperCase()
      .replace(/[^A-Z0-9-]/g, '')
      .slice(0, 55) +
    '-2030-';
  assert(first.data.request_no.startsWith(prefix));
  assert(second.data.request_no.startsWith(prefix));
  assert.deepEqual([first.data.request_no.slice(-4), second.data.request_no.slice(-4)].sort(), [
    '0001',
    '0002',
  ]);
  const another = (await req('data')).data.projects.find((p) => p.id !== project.id),
    third = await req('procurement/requests', 'POST', { ...body, project_id: another.id });
  assert.equal(third.status, 201);
  assert(third.data.request_no.endsWith('-0001'));
  assert.notEqual(third.data.request_no, first.data.request_no);
});

test('receiving a new ordered item creates site stock atomically with accepted quantity', async () => {
  const demand = await req('procurement/requests', 'POST', {
    project_id: project.id,
    request_no: 'MR-NEW-ITEM',
    request_date: '2026-10-27',
    required_date: '2026-10-28',
    item_description: 'HDPE elbow 90 mm',
    specification: 'PN16',
    unit: 'piece',
    quantity: 10,
    purpose: 'Water supply installation',
  });
  await approveDemand(demand.data.id);
  const po = await req('procurement/purchase-orders', 'POST', {
    request_id: demand.data.id,
    po_no: 'PO-NEW-ITEM',
    po_date: '2026-10-27',
    delivery_date: '2026-10-28',
    supplier_name: 'Pipe Supplier',
    quantity: 10,
    unit_rate: 500,
    tax_rate: 13,
  });
  assert.equal(po.status, 201);
  const body = {
    purchase_order_id: po.data.id,
    material_id: 'new',
    new_material_name: 'HDPE elbow 90 mm',
    new_material_category: 'Plumbing',
    store_location: 'Site store B',
    grn_no: 'GRN-NEW-ITEM',
    receipt_date: '2026-10-27',
    received_quantity: 6,
    accepted_quantity: 5,
    rejected_quantity: 1,
    challan_no: 'CH-NEW-001',
  };
  assert.equal(
    (
      await req(
        'procurement/goods-receipts',
        'POST',
        { ...body, received_quantity: 12, accepted_quantity: 11, rejected_quantity: 1 },
        storekeeper,
      )
    ).status,
    409,
  );
  assert(
    !(await req('site-resources')).data.materials.some((m) => m.name === body.new_material_name),
  );
  const received = await req('procurement/goods-receipts', 'POST', body, storekeeper);
  assert.equal(received.status, 201, JSON.stringify(received.data));
  const data = (await req('site-resources')).data,
    item = data.materials.find((m) => m.id === received.data.material_id);
  assert.equal(item.stock, 5);
  assert.equal(item.unit, 'piece');
  assert.equal(item.project_id, project.id);
  assert.equal(item.store_location, 'Site store B');
  assert.equal(item.specification, 'PN16');
  assert.equal(data.material_transactions.filter((t) => t.material_id === item.id).length, 1);
  assert.equal((await req('procurement/goods-receipts', 'POST', body, storekeeper)).status, 409);
});

test('a director can take their own material request from submission through stock issue', async () => {
  const created = await req('procurement/requests', 'POST', {
    project_id: project.id,
    request_no: 'MR-ADMIN-001',
    request_date: '2026-10-27',
    required_date: '2026-10-28',
    item_description: 'Aggregate',
    unit: 'm3',
    quantity: 10,
    purpose: 'Road base',
  });
  assert.equal(created.status, 201);
  const pendingReminders = await req('reminders');
  assert(pendingReminders.data.items.some((item) => item.id === created.data.id));
  const requestPath = 'procurement/requests/' + created.data.id;
  const earlyApproval = await req(requestPath, 'PATCH', { action: 'approve', quantity: 10 });
  assert.equal(earlyApproval.status, 409);
  const verified = await req(requestPath, 'PATCH', { action: 'verify', quantity: 10 });
  assert.equal(verified.status, 200, JSON.stringify(verified.data));
  assert.equal(verified.data.verified_by, created.data.submitted_by);
  const approved = await req(requestPath, 'PATCH', { action: 'approve', quantity: 10 });
  assert.equal(approved.status, 200, JSON.stringify(approved.data));
  assert.equal(approved.data.reviewed_by, created.data.submitted_by);

  const rfq = await req('procurement/rfqs', 'POST', {
    request_id: created.data.id,
    issue_date: '2026-10-27',
    quotation_due_date: '2026-10-28',
    minimum_quotes: 1,
  });
  assert.equal(rfq.status, 201, JSON.stringify(rfq.data));
  const quote = await req('procurement/quotations', 'POST', {
    rfq_id: rfq.data.id,
    supplier_name: 'Aggregate supplier',
    quotation_reference: 'DIRECTOR-Q-001',
    quotation_date: '2026-10-27',
    quantity: 10,
    unit_rate: 100,
    delivery_days: 1,
    technically_compliant: true,
  });
  assert.equal(quote.status, 201, JSON.stringify(quote.data));
  const rfqPath = 'procurement/rfqs/' + rfq.data.id;
  const recommended = await req(rfqPath, 'PATCH', {
    action: 'recommend',
    quotation_id: quote.data.id,
  });
  assert.equal(recommended.status, 200, JSON.stringify(recommended.data));
  const sourcingReminders = await req('reminders');
  assert(sourcingReminders.data.items.some((item) => item.id === rfq.data.id));
  const awarded = await req(rfqPath, 'PATCH', { action: 'approve' });
  assert.equal(awarded.status, 200, JSON.stringify(awarded.data));
  assert.equal(awarded.data.reviewed_by, recommended.data.recommended_by);

  const order = await req('procurement/purchase-orders', 'POST', {
    request_id: created.data.id,
    sourcing_quotation_id: quote.data.id,
    po_date: '2026-10-27',
    delivery_date: '2026-10-28',
  });
  assert.equal(order.status, 201, JSON.stringify(order.data));
  const received = await req('procurement/goods-receipts', 'POST', {
    purchase_order_id: order.data.id,
    material_id: 'new',
    grn_no: 'DIRECTOR-GRN-001',
    receipt_date: '2026-10-28',
    store_location: 'Aggregate yard',
    received_quantity: 10,
    accepted_quantity: 10,
  });
  assert.equal(received.status, 201, JSON.stringify(received.data));
  assert.equal(received.data.received_by, created.data.submitted_by);

  const issued = await req('procurement/stock-issues', 'POST', {
    request_id: created.data.id,
    material_id: received.data.material_id,
    transaction_date: '2026-10-28',
    quantity: 10,
    reference: 'DIRECTOR-ISSUE-001',
    recipient: 'Road works team',
  });
  assert.equal(issued.status, 201, JSON.stringify(issued.data));
  assert.equal(issued.data.created_by, created.data.submitted_by);
});

test('site material demand issues approved stock with traceable work references', async () => {
  const material = (
    await req('site-resources/materials', 'POST', {
      project_id: project.id,
      name: 'Dedicated demand test cement',
      category: 'Cement',
      unit: 'bag',
      store_location: 'Test store',
      opening_stock: 100,
      minimum: 0,
    })
  ).data;
  const body = {
    project_id: project.id,
    request_no: 'MR-WORK-001',
    request_date: '2026-10-27',
    required_date: '2026-10-28',
    item_description: 'OPC Cement',
    unit: 'bag',
    quantity: 40,
    purpose: 'Basement concrete',
    priority: 'Urgent',
    work_reference: 'Basement / DPR-014',
  };
  const demand = await req('procurement/requests', 'POST', body, supervisor);
  assert.equal(demand.status, 201);
  const issue = {
    request_id: demand.data.id,
    material_id: material.id,
    quantity: 20,
    transaction_date: '2026-10-27',
    reference: 'ISS-WORK-001',
    recipient: 'Concrete team',
  };
  assert.equal((await req('procurement/stock-issues', 'POST', issue, storekeeper)).status, 409);
  assert.equal((await approveDemand(demand.data.id)).status, 200);
  const issued = await req('procurement/stock-issues', 'POST', issue, storekeeper);
  assert.equal(issued.status, 201, JSON.stringify(issued.data));
  assert.equal(issued.data.request_id, demand.data.id);
  assert.equal(issued.data.destination, 'Basement / DPR-014');
  assert.equal((await req('procurement/stock-issues', 'POST', issue, storekeeper)).status, 409);
  assert.equal(
    (
      await req(
        'procurement/stock-issues',
        'POST',
        { ...issue, reference: 'ISS-OVER', quantity: 21 },
        storekeeper,
      )
    ).status,
    409,
  );
  const resources = (await req('site-resources')).data;
  assert.equal(resources.materials.find((m) => m.id === material.id).stock, 80);
  const procurement = (await req('procurement', 'GET', null, supervisor)).data;
  assert.equal(procurement.stock_issues.find((t) => t.id === issued.data.id).quantity, 20);
  assert.equal(procurement.requests.find((r) => r.id === demand.data.id).priority, 'Urgent');
  // Unlinked returns must not increase store stock; the linked return path is covered by PostgreSQL integration tests.
  assert.equal(
    (
      await req('site-resources/material-transactions', 'POST', {
        material_id: material.id,
        transaction_date: '2026-10-27',
        type: 'Return',
        quantity: 20,
        reference: 'RETURN-WORK-001',
        party: 'Concrete team',
      })
    ).status,
    409,
  );
});

test('material requests require project access, approval and independent review', async () => {
  const body = {
    project_id: project.id,
    request_no: 'MR-001',
    request_date: '2026-10-24',
    required_date: '2026-10-28',
    item_description: 'OPC Cement',
    specification: '53 grade',
    unit: 'bag',
    quantity: 500,
    purpose: 'First floor slab',
  };
  const made = await req('procurement/requests', 'POST', body, supervisor);
  assert.equal(made.status, 201);
  request = made.data;
  assert.equal(
    (
      await req(
        'procurement/purchase-orders',
        'POST',
        {
          request_id: request.id,
          po_no: 'PO-EARLY',
          po_date: '2026-10-24',
          supplier_name: 'Supplier',
          quantity: 500,
          unit_rate: 850,
          delivery_date: '2026-10-28',
        },
        accountant,
      )
    ).status,
    409,
  );
  assert.equal(
    (await req('procurement/requests/' + request.id, 'PATCH', { status: 'Approved' }, supervisor))
      .status,
    403,
  );
  const reviewed = await approveDemand(request.id);
  assert.equal(reviewed.status, 200);
  assert.equal(reviewed.data.reviewed_by_name, 'accountant');
});

test('an approved request becomes a controlled purchase order', async () => {
  const made = await req(
    'procurement/purchase-orders',
    'POST',
    {
      request_id: request.id,
      po_no: 'PO-001',
      po_date: '2026-10-24',
      supplier_name: 'Nepal Cement Supplier',
      supplier_pan: '600000001',
      quantity: 500,
      unit_rate: 850,
      tax_rate: 13,
      delivery_date: '2026-10-28',
      terms: 'Deliver to main store',
    },
    accountant,
  );
  assert.equal(made.status, 201);
  order = made.data;
  assert.equal(
    (
      await req(
        'procurement/purchase-orders',
        'POST',
        {
          request_id: request.id,
          po_no: 'PO-002',
          po_date: '2026-10-24',
          supplier_name: 'Other Supplier',
          quantity: 100,
          unit_rate: 800,
          delivery_date: '2026-10-28',
        },
        accountant,
      )
    ).status,
    409,
  );
  const restricted = (await req('procurement', 'GET', null, storekeeper)).data;
  assert.equal(restricted.can_view_cost, false);
  assert(!Object.hasOwn(restricted.purchase_orders[0], 'unit_rate'));
  assert(!Object.hasOwn(restricted.purchase_orders[0], 'tax_rate'));
});

test('goods receipt posts accepted quantity once to the site stock ledger', async () => {
  const receipt = {
    purchase_order_id: order.id,
    material_id: material.id,
    grn_no: 'GRN-PO-001',
    receipt_date: '2026-10-27',
    challan_no: 'CH-55',
    received_quantity: 205,
    accepted_quantity: 200,
    rejected_quantity: 5,
    store_location: 'Main store',
    inspection_note: 'Five damaged bags rejected',
  };
  assert.equal((await req('procurement/goods-receipts', 'POST', receipt, storekeeper)).status, 201);
  assert.equal((await req('procurement/goods-receipts', 'POST', receipt, storekeeper)).status, 409);
  assert.equal(
    (
      await req(
        'procurement/goods-receipts',
        'POST',
        {
          ...receipt,
          grn_no: 'GRN-BAD',
          received_quantity: 20,
          accepted_quantity: 15,
          rejected_quantity: 2,
        },
        storekeeper,
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await req(
        'procurement/goods-receipts',
        'POST',
        {
          ...receipt,
          grn_no: 'GRN-OVER',
          received_quantity: 301,
          accepted_quantity: 301,
          rejected_quantity: 0,
        },
        storekeeper,
      )
    ).status,
    409,
  );
  const resources = (await req('site-resources')).data;
  assert.equal(resources.materials.find((item) => item.id === material.id).stock, 300);
  const movement = resources.material_transactions.find(
    (item) => item.reference === 'GRN:GRN-PO-001',
  );
  assert.equal(movement.quantity, 200);
  assert.equal(movement.unit_rate, 850);
  assert.equal(movement.created_by_name, 'storekeeper');
  const queue = (await req('commerce')).data.received_po_queue,
    received = queue.find((r) => r.id === order.id);
  assert(received);
  assert.equal(received.stage, 'Awaiting invoice');
  assert.equal(received.verified_by_name, 'storekeeper');
  assert.equal(received.accepted_quantity, 200);
  assert.equal(received.grns[0].grn_no, 'GRN-PO-001');
});

test('accounts performs three-way matching before posting a supplier bill', async () => {
  const party = (
    await req('commerce/parties', 'POST', {
      name: 'Nepal Cement Supplier',
      type: 'Supplier',
      pan: '600000001',
    })
  ).data;
  const draft = await req('commerce/bills', 'POST', {
    project_id: project.id,
    party_id: party.id,
    type: 'Purchase',
    purchase_order_id: order.id,
    number: 'INV-CEMENT-001',
    bill_date: '2026-10-27',
    due_date: '2026-11-10',
    lines: [{ description: 'OPC Cement', quantity: '199', unit: 'bag', rate: '850' }],
    discount: '0',
    tax_rate: '13',
  });
  assert.equal(draft.status, 201);
  assert.equal(draft.data.match_status, 'Quantity variance');
  assert.equal(
    (await req('commerce/bills/' + draft.data.id, 'PATCH', { status: 'Posted' })).status,
    409,
  );
  const corrected = {
    project_id: project.id,
    party_id: party.id,
    type: 'Purchase',
    purchase_order_id: order.id,
    number: 'INV-CEMENT-001',
    bill_date: '2026-10-27',
    due_date: '2026-11-10',
    lines: [{ description: 'OPC Cement', quantity: '200', unit: 'bag', rate: '850' }],
    discount: '0',
    tax_rate: '13',
  };
  assert.equal((await req('commerce/bills/' + draft.data.id, 'PATCH', corrected)).status, 200);
  const matched = (await req('commerce')).data.bills.find((b) => b.id === draft.data.id);
  assert.equal(matched.match_status, 'Matched');
  assert.equal(
    (await req('commerce/bills/' + draft.data.id, 'PATCH', { status: 'Posted' })).status,
    200,
  );
  assert.equal(
    (await req('commerce/bills', 'POST', { ...corrected, number: 'INV-CEMENT-002' })).status,
    409,
  );
});

test('purchase order documents download actual PDF and Excel and enforce cost access', async () => {
  const path = base + 'procurement/purchase-orders/' + order.id + '/document';
  const pdf = await fetch(path + '?format=pdf', { headers: { Cookie: accountant } });
  assert.equal(pdf.status, 200);
  assert.equal(pdf.headers.get('content-type'), 'application/pdf');
  assert.match(pdf.headers.get('content-disposition'), /PO-001.pdf/);
  assert.equal(
    Buffer.from(await pdf.arrayBuffer())
      .subarray(0, 4)
      .toString(),
    '%PDF',
  );
  const excel = await fetch(path + '?format=xlsx', { headers: { Cookie: accountant } });
  assert.equal(excel.status, 200);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(await excel.arrayBuffer());
  const sheet = book.getWorksheet('Purchase order');
  assert.equal(sheet.getCell('A3').value, 'PURCHASE ORDER');
  assert.equal(sheet.getCell('A8').value, 'VENDOR');
  assert.equal(sheet.getCell('D8').value, 'SHIP TO');
  assert.equal(sheet.getCell('C13').value, Number(order.quantity));
  assert.equal(sheet.getCell('E13').value, Number(order.unit_rate));
  assert.equal(
    sheet.getCell('F19').value,
    Math.round(
      Number(order.quantity) * Number(order.unit_rate) * (1 + Number(order.tax_rate) / 100) * 100,
    ) / 100,
  );
  const preview = await fetch(path + '?format=pdf&preview=1', { headers: { Cookie: accountant } });
  assert.equal(preview.status, 200);
  assert.match(preview.headers.get('content-disposition'), /^inline/);
  await preview.arrayBuffer();
  assert.equal(
    (await fetch(path + '?format=pdf', { headers: { Cookie: storekeeper } })).status,
    403,
  );
  assert.equal(
    (await fetch(path + '?format=exe', { headers: { Cookie: accountant } })).status,
    400,
  );
});

test('purchase order email requires issue and cost access and a single recipient', async () => {
  const path = 'procurement/purchase-orders/' + order.id + '/document';
  const body = { to: 'customer@example.test', message: 'Please find the PO attached.' };
  assert.equal((await req(path, 'POST', body, storekeeper)).status, 403);
  assert.equal(
    (await req(path, 'POST', { ...body, to: 'first@example.test,second@example.test' })).status,
    400,
  );
  assert.equal(
    (
      await req(
        'procurement/purchase-orders/00000000-0000-4000-8000-000000000000/document',
        'POST',
        body,
      )
    ).status,
    404,
  );
});

test('PO numbers generate per project and year under concurrent creation', async () => {
  const demands = [];
  for (let i = 0; i < 2; i++) {
    const made = await req(
      'procurement/requests',
      'POST',
      {
        project_id: project.id,
        request_date: '2031-01-02',
        required_date: '2031-01-03',
        item_description: 'Auto PO ' + i,
        unit: 'piece',
        quantity: 2,
      },
      supervisor,
    );
    assert.equal(made.status, 201);
    assert.equal((await approveDemand(made.data.id)).status, 200);
    demands.push(made.data);
  }
  const orders = await Promise.all(
    demands.map((r) =>
      req(
        'procurement/purchase-orders',
        'POST',
        {
          request_id: r.id,
          po_date: '2031-01-02',
          delivery_date: '2031-01-03',
          supplier_name: 'Auto supplier',
          quantity: 2,
          unit_rate: 50,
          tax_rate: 0,
        },
        accountant,
      ),
    ),
  );
  assert.deepEqual(
    orders.map((o) => o.status),
    [201, 201],
  );
  const prefix =
    'PO-' +
    String(project.code || project.id)
      .toUpperCase()
      .replace(/[^A-Z0-9-]/g, '')
      .slice(0, 55) +
    '-2031-';
  assert.deepEqual(orders.map((o) => o.data.po_no).sort(), [prefix + '0001', prefix + '0002']);
  assert.equal(
    (
      await req(
        'procurement/purchase-orders',
        'POST',
        {
          request_id: demands[0].id,
          po_date: '2031-01-02',
          delivery_date: '2031-01-03',
          supplier_name: 'Duplicate',
          quantity: 2,
          unit_rate: 50,
        },
        accountant,
      )
    ).status,
    409,
  );
});

test('material requests link to a stage only in their own project', async () => {
  const stage = (
    await req('timeline', 'POST', {
      project_id: project.id,
      title: 'Procurement stage scope test',
      start_date: '2026-10-01',
      end_date: '2026-12-01',
      progress: 0,
      weight: 1,
      planned_cost: 0,
    })
  ).data;
  assert(stage.id);
  const input = {
    project_id: project.id,
    milestone_id: stage.id,
    request_date: '2026-10-31',
    required_date: '2026-11-01',
    item_description: 'Stage concrete',
    quantity: 3,
    unit: 'm3',
  };
  const made = await req('procurement/requests', 'POST', input);
  assert.equal(made.status, 201);
  assert.equal(made.data.milestone_id, stage.id);
  const other = (await req('data')).data.projects.find((p) => p.id !== project.id);
  assert.equal(
    (await req('procurement/requests', 'POST', { ...input, project_id: other.id })).status,
    400,
  );
  assert.equal(
    (await req('procurement')).data.requests.find((r) => r.id === made.data.id).milestone_id,
    stage.id,
  );
});

test('saved supplier directory is limited to PO issuers and fills authoritative PO details', async () => {
  const created = await req('commerce/parties', 'POST', {
    name: 'Saved PO Supplier',
    type: 'Supplier',
    pan: '123456789',
    phone: 'private-contact',
  });
  assert.equal(created.status, 201);
  const suppliers = (await req('procurement', 'GET', null, accountant)).data.suppliers;
  const supplier = suppliers.find((s) => s.name === 'Saved PO Supplier');
  assert(supplier);
  assert.equal(supplier.pan, '123456789');
  assert.equal(Object.hasOwn(supplier, 'phone'), false);
  assert.deepEqual((await req('procurement', 'GET', null, storekeeper)).data.suppliers, []);
  const demand = await req(
    'procurement/requests',
    'POST',
    {
      project_id: project.id,
      request_date: '2026-10-31',
      required_date: '2026-11-02',
      item_description: 'Saved supplier test',
      unit: 'bag',
      quantity: 5,
    },
    supervisor,
  );
  await approveDemand(demand.data.id);
  const body = {
    request_id: demand.data.id,
    po_date: '2026-10-31',
    delivery_date: '2026-11-02',
    quantity: 5,
    unit_rate: 100,
    tax_rate: 13,
    saved_supplier_id: supplier.id,
    supplier_name: 'Wrong name',
    supplier_pan: 'Wrong PAN',
  };
  const made = await req('procurement/purchase-orders', 'POST', body, accountant);
  assert.equal(made.status, 201);
  assert.equal(made.data.supplier_name, 'Saved PO Supplier');
  assert.equal(made.data.supplier_pan, '123456789');
  assert.equal(
    (
      await req(
        'procurement/purchase-orders',
        'POST',
        { ...body, saved_supplier_id: '00000000-0000-4000-8000-000000000000' },
        accountant,
      )
    ).status,
    400,
  );
});

test('partial PO delivery can remain pending or close with cancelled balance and preserves original quantity', async () => {
  async function makeOrder() {
    const r = await req(
      'procurement/requests',
      'POST',
      {
        project_id: project.id,
        request_date: '2026-10-31',
        required_date: '2026-11-02',
        item_description: 'Partial delivery cement',
        unit: 'bag',
        quantity: 30,
      },
      supervisor,
    );
    await approveDemand(r.data.id);
    const po = await req(
      'procurement/purchase-orders',
      'POST',
      {
        request_id: r.data.id,
        po_date: '2026-10-31',
        delivery_date: '2026-11-02',
        supplier_name: 'Partial Supplier',
        quantity: 30,
        unit_rate: 100,
      },
      accountant,
    );
    assert.equal(po.status, 201);
    return po.data;
  }
  const pending = await makeOrder(),
    receipt = {
      purchase_order_id: pending.id,
      material_id: material.id,
      grn_no: 'PARTIAL-25',
      receipt_date: '2026-11-02',
      received_quantity: 25,
      accepted_quantity: 25,
      rejected_quantity: 0,
      remaining_action: 'Pending',
      remaining_note: 'Five bags follow tomorrow',
      expected_delivery_date: '2026-11-03',
    };
  assert.equal(
    (
      await req(
        'procurement/goods-receipts',
        'POST',
        { ...receipt, remaining_note: '' },
        storekeeper,
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await req(
        'procurement/goods-receipts',
        'POST',
        { ...receipt, expected_delivery_date: '2026-11-01' },
        storekeeper,
      )
    ).status,
    400,
  );
  const saved = await req('procurement/goods-receipts', 'POST', receipt, storekeeper);
  assert.equal(saved.status, 201);
  assert.equal(saved.data.remaining_action, 'Pending');
  assert.equal(saved.data.expected_delivery_date, '2026-11-03');
  let po = (await req('procurement')).data.purchase_orders.find((o) => o.id === pending.id);
  assert.equal(po.status, 'Issued');
  assert.equal(Number(po.quantity), 30);
  assert.equal(
    (
      await req(
        'procurement/goods-receipts',
        'POST',
        { ...receipt, grn_no: 'PARTIAL-OVER', received_quantity: 6, accepted_quantity: 6 },
        storekeeper,
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await req(
        'procurement/goods-receipts',
        'POST',
        {
          ...receipt,
          grn_no: 'PARTIAL-FINAL',
          received_quantity: 5,
          accepted_quantity: 5,
          receipt_date: '2026-11-03',
        },
        storekeeper,
      )
    ).status,
    201,
  );
  assert.equal(
    (await req('procurement')).data.purchase_orders.find((o) => o.id === pending.id).status,
    'Closed',
  );
  const cancelled = await makeOrder(),
    cancelReceipt = {
      ...receipt,
      purchase_order_id: cancelled.id,
      grn_no: 'PARTIAL-CANCEL',
      remaining_action: 'Cancel',
      remaining_note: 'Supplier out of stock; close five bags',
    };
  const cancellation = await req('procurement/goods-receipts', 'POST', cancelReceipt, storekeeper);
  assert.equal(cancellation.status, 201);
  assert.equal(cancellation.data.cancelled_quantity, 5);
  assert.equal(cancellation.data.expected_delivery_date, null);
  po = (await req('procurement')).data.purchase_orders.find((o) => o.id === cancelled.id);
  assert.equal(po.status, 'Closed');
  assert.equal(Number(po.quantity), 30);
  assert.equal(Number(po.cancelled_quantity), 5);
  assert.equal(po.balance_closed_by_name, 'storekeeper');
  assert.equal(
    (
      await req(
        'procurement/goods-receipts',
        'POST',
        { ...cancelReceipt, grn_no: 'CANCEL-EXTRA' },
        storekeeper,
      )
    ).status,
    404,
  );
  const resources = (await req('site-resources')).data;
  assert.equal(
    resources.material_transactions.filter((t) => t.reference === 'GRN:PARTIAL-CANCEL').length,
    1,
  );
  assert.equal(
    resources.material_transactions.find((t) => t.reference === 'GRN:PARTIAL-CANCEL').quantity,
    25,
  );
});

test('site work stock requests require storekeeper handover, track partial issues and retain custody history', async () => {
  const projects = (await req('data')).data.projects;
  const otherProject = projects.find((entry) => entry.id !== project.id);
  const stageInput = {
    title: 'Foundation reinforcement',
    start_date: '2026-10-30',
    end_date: '2026-11-08',
    progress: 0,
    weight: 1,
    planned_cost: 0,
  };
  const stage = await req('timeline', 'POST', { ...stageInput, project_id: project.id });
  const otherStage = await req('timeline', 'POST', { ...stageInput, project_id: otherProject.id });
  assert.equal(stage.status, 201);
  assert.equal(otherStage.status, 201);
  const input = {
    material_id: material.id,
    milestone_id: stage.data.id,
    request_date: '2026-10-31',
    required_date: '2026-11-02',
    quantity: 10,
    purpose: 'Foundation steel fixing',
    recipient: 'Foundation crew',
  };
  assert.equal((await req('procurement/store-requests', 'POST', input, storekeeper)).status, 403);
  assert.equal(
    (
      await req(
        'procurement/store-requests',
        'POST',
        {
          ...input,
          milestone_id: otherStage.data.id,
        },
        manager,
      )
    ).status,
    400,
  );
  assert(
    !(await req('procurement', 'GET', null, manager)).data.store_stages.some(
      (row) => row.id === otherStage.data.id,
    ),
  );
  const made = await req('procurement/store-requests', 'POST', input, manager);
  assert.equal(made.status, 201);
  assert.match(made.data.request_no, /^SR-/);
  assert.equal(made.data.stage_title, stageInput.title);
  const issue = {
    action: 'issue',
    quantity: 6,
    transaction_date: '2026-10-31',
    reference: 'STORE-WORK-6',
    note: 'Six bags handed to foreman',
  };
  assert.equal(
    (await req('procurement/store-requests/' + made.data.id, 'PATCH', issue, manager)).status,
    403,
  );
  const issued = await req(
    'procurement/store-requests/' + made.data.id,
    'PATCH',
    issue,
    storekeeper,
  );
  assert.equal(issued.status, 200);
  assert.equal(issued.data.request.status, 'Partially issued');
  assert.equal(issued.data.request.milestone_id, stage.data.id);
  assert.equal(issued.data.movement.store_request_id, made.data.id);
  assert.equal(issued.data.movement.party, 'Foundation crew');
  assert.equal(issued.data.movement.custody_tracked, true);
  assert.equal(
    (
      await req(
        'procurement/store-requests/' + made.data.id,
        'PATCH',
        { ...issue, reference: 'STORE-OVER', quantity: 5 },
        storekeeper,
      )
    ).status,
    409,
  );
  assert.equal(
    (await req('procurement/store-requests/' + made.data.id, 'PATCH', issue, storekeeper)).status,
    409,
  );
  const final = await req(
    'procurement/store-requests/' + made.data.id,
    'PATCH',
    { ...issue, reference: 'STORE-FINAL', quantity: 4 },
    storekeeper,
  );
  assert.equal(final.status, 200);
  assert.equal(final.data.request.status, 'Issued');
  assert.equal(
    (
      await req(
        'procurement/store-requests/' + made.data.id,
        'PATCH',
        { ...issue, reference: 'STORE-CLOSED' },
        storekeeper,
      )
    ).status,
    409,
  );
  const data = (await req('procurement', 'GET', null, storekeeper)).data;
  assert(data.can_issue_store);
  assert.equal(data.can_request_store, false);
  assert.equal(
    data.store_issues
      .filter((t) => t.store_request_id === made.data.id)
      .reduce((n, t) => n + Number(t.quantity), 0),
    10,
  );
  assert.equal(
    data.store_requests.find((r) => r.id === made.data.id).requested_by_name,
    'project_manager',
  );
  const custody = (await req('projects/' + project.id + '/material-use', 'GET', null, manager))
    .data;
  assert(custody.issues.some((i) => i.reference === 'STORE-WORK-6'));
  const cancelled = await req(
    'procurement/store-requests',
    'POST',
    { ...input, milestone_id: undefined },
    supervisor,
  );
  assert.equal(cancelled.data.milestone_id, null);
  assert.equal(
    (
      await req(
        'procurement/store-requests/' + cancelled.data.id,
        'PATCH',
        { action: 'cancel', note: 'Activity postponed' },
        supervisor,
      )
    ).status,
    200,
  );
  assert.equal(
    (await req('procurement/store-requests/' + cancelled.data.id, 'PATCH', issue, storekeeper))
      .status,
    409,
  );
  const concurrent = await req('procurement/store-requests', 'POST', input, manager);
  const results = await Promise.all(
    ['A', 'B'].map((key) =>
      req(
        'procurement/store-requests/' + concurrent.data.id,
        'PATCH',
        { ...issue, reference: 'STORE-CONCURRENT-' + key },
        storekeeper,
      ),
    ),
  );
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
});

test('payment allocation stops if new delivery quantities no longer match the posted supplier invoice', async () => {
  const supplier = (
    await req('commerce/parties', 'POST', {
      name: 'Receipt Change Supplier',
      type: 'Supplier',
      pan: 'RECEIPT-CHANGE',
    })
  ).data;
  const demand = (
    await req('procurement/requests', 'POST', {
      project_id: project.id,
      request_date: '2026-10-31',
      required_date: '2026-11-02',
      item_description: 'Receipt change cement',
      unit: 'bag',
      quantity: 30,
    })
  ).data;
  await approveDemand(demand.id);
  const po = (
    await req('procurement/purchase-orders', 'POST', {
      request_id: demand.id,
      po_date: '2026-10-31',
      delivery_date: '2026-11-02',
      supplier_name: 'Receipt Change Supplier',
      supplier_pan: 'RECEIPT-CHANGE',
      quantity: 30,
      unit_rate: 100,
      tax_rate: 0,
    })
  ).data;
  const receipt = {
    purchase_order_id: po.id,
    material_id: material.id,
    receipt_date: '2026-11-02',
    grn_no: 'QUEUE-PARTIAL',
    received_quantity: 25,
    accepted_quantity: 25,
    rejected_quantity: 0,
    remaining_action: 'Pending',
    remaining_note: 'Five follow later',
  };
  assert.equal((await req('procurement/goods-receipts', 'POST', receipt, storekeeper)).status, 201);
  const bill = (
    await req('commerce/bills', 'POST', {
      project_id: project.id,
      party_id: supplier.id,
      type: 'Purchase',
      purchase_order_id: po.id,
      number: 'QUEUE-INVOICE-1',
      bill_date: '2026-11-02',
      due_date: '2026-11-10',
      lines: [{ description: 'Cement', quantity: '25', unit: 'bag', rate: '100' }],
      tax_rate: '0',
    })
  ).data;
  assert.equal((await req('commerce/bills/' + bill.id, 'PATCH', { status: 'Posted' })).status, 200);
  assert.equal(
    (
      await req(
        'procurement/goods-receipts',
        'POST',
        { ...receipt, grn_no: 'QUEUE-FINAL', received_quantity: 5, accepted_quantity: 5 },
        storekeeper,
      )
    ).status,
    201,
  );
  const queue = (await req('commerce')).data.received_po_queue;
  assert.equal(queue.find((r) => r.id === po.id).stage, 'Receipt changed · review');
  const payment = await req('commerce/payments', 'POST', {
    project_id: project.id,
    party_id: supplier.id,
    bill_id: bill.id,
    direction: 'Paid',
    payment_date: '2026-11-03',
    amount: '100',
    method: 'Cash',
    reference: 'QUEUE-BLOCKED-PAYMENT',
  });
  assert.equal(payment.status, 409);
  assert.match(payment.data.error, /current received goods/);
  assert(
    !(await req('commerce')).data.payments.some((p) => p.reference === 'QUEUE-BLOCKED-PAYMENT'),
  );
});

test('purchase-to-payment reconciles rejected goods, cancelled balance, invoice matching and concurrent settlement', async () => {
  const stockBefore = Number(
    (await req('site-resources')).data.materials.find((row) => row.id === material.id).stock,
  );
  const supplier = await req('commerce/parties', 'POST', {
    name: 'End to End Supplier',
    type: 'Supplier',
    pan: 'E2E-PURCHASE-001',
  });
  assert.equal(supplier.status, 201);
  const demand = await req(
    'procurement/requests',
    'POST',
    {
      project_id: project.id,
      request_date: '2026-11-01',
      required_date: '2026-11-02',
      item_description: 'Lifecycle cement',
      unit: 'bag',
      quantity: 30,
      purpose: 'Complete purchasing workflow verification',
    },
    supervisor,
  );
  assert.equal(demand.status, 201);
  assert.equal((await approveDemand(demand.data.id)).status, 200);
  const issued = await req(
    'procurement/purchase-orders',
    'POST',
    {
      request_id: demand.data.id,
      saved_supplier_id: supplier.data.id,
      po_date: '2026-11-01',
      delivery_date: '2026-11-02',
      quantity: 30,
      unit_rate: 100,
      tax_rate: 13,
    },
    accountant,
  );
  assert.equal(issued.status, 201);
  const po = issued.data;
  const state = () => req('commerce', 'GET', null, accountant).then((response) => response.data);
  assert(!(await state()).received_po_queue.some((row) => row.id === po.id));
  const receipt = {
    purchase_order_id: po.id,
    material_id: material.id,
    grn_no: 'E2E-GRN-001',
    receipt_date: '2026-11-02',
    received_quantity: 26,
    accepted_quantity: 25,
    rejected_quantity: 1,
    inspection_note: 'One damaged bag rejected',
    remaining_action: 'Cancel',
    remaining_note: 'Five-bag outstanding balance no longer needed',
  };
  assert.equal((await req('procurement/goods-receipts', 'POST', receipt, storekeeper)).status, 201);
  assert.equal(
    (await req('procurement/goods-receipts', 'POST', receipt, storekeeper)).status,
    404,
    'a closed order is no longer available for receiving',
  );
  const closed = (await req('procurement')).data.purchase_orders.find((row) => row.id === po.id);
  assert.equal(closed.status, 'Closed');
  assert.equal(Number(closed.quantity), 30);
  assert.equal(Number(closed.cancelled_quantity), 5);
  assert.equal(
    (await state()).received_po_queue.find((row) => row.id === po.id).stage,
    'Awaiting invoice',
  );
  const invoice = {
    project_id: project.id,
    party_id: supplier.data.id,
    purchase_order_id: po.id,
    type: 'Purchase',
    number: 'E2E-INV-001',
    bill_date: '2026-11-02',
    due_date: '2026-11-10',
    lines: [{ description: 'Lifecycle cement', quantity: '30', unit: 'bag', rate: '100' }],
    discount: '0',
    tax_rate: '13',
  };
  const draft = await req('commerce/bills', 'POST', invoice, accountant);
  assert.equal(draft.status, 201);
  assert.equal(draft.data.match_status, 'Quantity variance');
  assert.equal(
    (await req('commerce/bills/' + draft.data.id, 'PATCH', { status: 'Posted' })).status,
    409,
  );
  const payment = {
    project_id: project.id,
    party_id: supplier.data.id,
    bill_id: draft.data.id,
    direction: 'Paid',
    payment_date: '2026-11-03',
    amount: '1000',
    method: 'Cash',
    reference: 'E2E-PAY-001',
  };
  assert.equal((await req('commerce/payments', 'POST', payment, accountant)).status, 400);
  assert(!(await state()).payments.some((row) => row.reference === payment.reference));
  const corrected = { ...invoice, lines: [{ ...invoice.lines[0], quantity: '25' }] };
  const matched = await req('commerce/bills/' + draft.data.id, 'PATCH', corrected, accountant);
  assert.equal(matched.status, 200);
  assert.equal((await state()).bills.find((row) => row.id === draft.data.id).total, '2825.00');
  assert.equal(
    (await state()).received_po_queue.find((row) => row.id === po.id).stage,
    'Invoice verification',
  );
  assert.equal(
    (await req('commerce/bills/' + draft.data.id, 'PATCH', { status: 'Posted' })).status,
    200,
  );
  assert.equal(
    (await req('commerce/bills', 'POST', { ...corrected, number: 'E2E-DUPLICATE' }, accountant))
      .status,
    409,
  );
  assert.equal((await req('commerce/payments', 'POST', payment, storekeeper)).status, 403);
  assert.equal((await req('commerce/payments', 'POST', payment, accountant)).status, 201);
  assert.equal((await req('commerce/payments', 'POST', payment, accountant)).status, 409);
  let accounts = await state();
  assert.equal(accounts.bills.find((row) => row.id === draft.data.id).outstanding, '1825.00');
  assert.equal(accounts.received_po_queue.find((row) => row.id === po.id).stage, 'Payment pending');
  const settlements = await Promise.all(
    ['A', 'B'].map((suffix) =>
      req(
        'commerce/payments',
        'POST',
        {
          ...payment,
          amount: '1825',
          reference: 'E2E-FINAL-' + suffix,
        },
        accountant,
      ),
    ),
  );
  assert.deepEqual(settlements.map((response) => response.status).sort(), [201, 400]);
  accounts = await state();
  assert.equal(accounts.bills.find((row) => row.id === draft.data.id).outstanding, '0.00');
  assert.equal(accounts.received_po_queue.find((row) => row.id === po.id).stage, 'Paid');
  assert.equal(
    accounts.payments
      .filter((row) => row.party_id === supplier.data.id)
      .reduce((sum, row) => sum + Number(row.amount), 0),
    2825,
  );
  const resources = (await req('site-resources')).data;
  assert.equal(
    Number(resources.materials.find((row) => row.id === material.id).stock),
    stockBefore + 25,
  );
  assert.equal(
    resources.material_transactions.filter((row) => row.reference === 'GRN:E2E-GRN-001').length,
    1,
  );
});

test('a user granted self-approval can verify and approve their own procurement request in sequence', async () => {
  const input = {
    name: 'Combined procurement reviewer',
    email: 'combined-reviewer@procurement.test',
    password: 'Test-procurement-password-123!',
    role: 'project_manager',
    project_ids: [project.id],
    permissions: ['create:procurement', 'verify:procurement', 'approve:procurement'],
  };
  const created = await req('users', 'POST', input);
  assert.equal(created.status, 201);
  const { cookie } = await req(
    'login',
    'POST',
    { email: input.email, password: input.password },
    null,
  );
  const made = await req(
    'procurement/requests',
    'POST',
    {
      project_id: project.id,
      request_date: '2030-01-02',
      required_date: '2030-01-03',
      item_description: 'Self reviewed supplies',
      unit: 'piece',
      quantity: 2,
      purpose: 'Site work',
    },
    cookie,
  );
  assert.equal(made.status, 201);
  const url = 'procurement/requests/' + made.data.id;
  const verify = { action: 'verify', quantity: 2 };
  const approve = { action: 'approve', quantity: 2 };
  assert.equal((await req(url, 'PATCH', verify, cookie)).status, 403);
  const user = 'users/' + created.data.id;
  assert.equal(
    (
      await req(user, 'PATCH', {
        ...input,
        permissions: [...input.permissions, 'approve:own_submissions'],
      })
    ).status,
    200,
  );
  assert.equal(
    (await req(url, 'PATCH', approve, cookie)).status,
    409,
    'verification step is still required',
  );
  assert.equal((await req(url, 'PATCH', verify, cookie)).status, 200);
  assert.equal((await req(user, 'PATCH', input)).status, 200);
  assert.equal(
    (await req(url, 'PATCH', approve, cookie)).status,
    403,
    'revocation takes effect before the next decision',
  );
  assert.equal(
    (
      await req(user, 'PATCH', {
        ...input,
        permissions: [...input.permissions, 'approve:own_submissions'],
      })
    ).status,
    200,
  );
  const result = await req(url, 'PATCH', approve, cookie);
  assert.equal(result.status, 200);
  assert.equal(result.data.verified_by, created.data.id);
  assert.equal(result.data.reviewed_by, created.data.id);
});
