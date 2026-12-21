import test from 'node:test';
import assert from 'node:assert/strict';
import { createProcurement } from '../procurement.js';
import { can, effectivePermissions } from '../access.js';

// These service tests must never read or write the workspace's persisted demo data.
process.env.COMMERCE_EPHEMERAL = 'true';

const project = { id: 'project-1', code: 'P1' };
const requester = { id: 'requester', name: 'Site Store', role: 'storekeeper' };
const manager = { id: 'manager', name: 'Project Manager', role: 'project_manager' };
const headOffice = { id: 'accounts', name: 'Head Office', role: 'accountant' };
const director = { id: 'director', name: 'Director', role: 'director' };
const allowed = (id) => id === project.id;

test('unawarded RFQ cancellation requires authority and reason and retains its audit trail', async () => {
  const memory = {
    projects: [project],
    materials: [],
    procurement_requests: [
      { id: 'approved', project_id: project.id, status: 'Approved', quantity: 10 },
    ],
  };
  const service = await createProcurement({
    memory,
    siteResources: { persistShared: async () => {} },
  });
  const call = (path, body, user = headOffice, method = 'PATCH') =>
    service.handle({ path: '/api/procurement/' + path, method, body, user, allowed });
  const input = {
    request_id: 'approved',
    rfq_no: 'CANCEL-1',
    issue_date: '2026-11-01',
    quotation_due_date: '2026-11-10',
  };
  const rfq = await call('rfqs', input, headOffice, 'POST');
  await assert.rejects(
    call('rfqs/' + rfq.id, { action: 'cancel', note: 'Changed scope' }, requester),
    /access denied/,
  );
  await assert.rejects(call('rfqs/' + rfq.id, { action: 'cancel' }), /cancellation reason/);
  const cancelled = await call('rfqs/' + rfq.id, { action: 'cancel', note: 'Changed scope' });
  assert.equal(cancelled.status, 'Cancelled');
  assert.equal(memory.procurement_sourcing_events.at(-1).snapshot.review_note, 'Changed scope');
  await assert.rejects(
    call('rfqs/' + rfq.id, { action: 'cancel', note: 'Repeat' }),
    /unawarded active/,
  );
  const replacement = await call('rfqs', { ...input, rfq_no: 'CANCEL-2' }, headOffice, 'POST');
  assert.equal(replacement.status, 'Open');
  memory.procurement_rfqs.find((row) => row.id === replacement.id).status = 'Awarded';
  await assert.rejects(
    call('rfqs/' + replacement.id, { action: 'cancel', note: 'Cannot undo award' }),
    /unawarded active/,
  );
});

test('material request requires project verification then independent Head Office quantity approval', async () => {
  assert(can(requester, 'create:procurement'));
  assert(can({ role: 'site_supervisor' }, 'create:procurement'));
  assert(can(headOffice, 'create:procurement'));
  assert(can(manager, 'verify:procurement'));
  assert(!can(manager, 'approve:procurement'));
  assert(can(headOffice, 'approve:procurement'));
  const memory = {
    projects: [project],
    procurement_requests: [],
    purchase_orders: [],
    goods_receipts: [],
    material_transactions: [],
    parties: [],
    materials: [],
    bills: [],
    payments: [],
    payment_allocations: [],
    store_issue_requests: [],
  };
  const service = await createProcurement({
    memory,
    siteResources: { persistShared: async () => {} },
  });
  const created = await service.handle({
    path: '/api/procurement/requests',
    method: 'POST',
    body: {
      project_id: project.id,
      request_date: '2026-11-06',
      required_date: '2026-11-10',
      item_description: 'OPC cement',
      unit: 'bag',
      quantity: 100,
      purpose: 'Slab concrete',
    },
    user: requester,
    allowed,
  });
  assert.equal(created.status, 'Pending Verification');
  await assert.rejects(
    service.handle({
      path: `/api/procurement/requests/${created.id}`,
      method: 'PATCH',
      body: { action: 'verify', quantity: 100 },
      user: { ...requester, permissions: ['verify:procurement'] },
      allowed,
    }),
    /different authorized user/,
  );
  await assert.rejects(
    service.handle({
      path: `/api/procurement/requests/${created.id}`,
      method: 'PATCH',
      body: { action: 'approve', quantity: 90 },
      user: headOffice,
      allowed,
    }),
    /Project Manager verification is required/,
  );
  const verified = await service.handle({
    path: `/api/procurement/requests/${created.id}`,
    method: 'PATCH',
    body: { action: 'verify', quantity: 95, note: 'Adjusted to current programme' },
    user: manager,
    allowed,
  });
  assert.equal(verified.status, 'Head Office Review');
  assert.equal(verified.verified_quantity, 95);
  await assert.rejects(
    service.handle({
      path: `/api/procurement/requests/${created.id}`,
      method: 'PATCH',
      body: { action: 'approve', quantity: 95 },
      user: { ...manager, permissions: ['approve:procurement'] },
      allowed,
    }),
    /different user/,
  );
  await assert.rejects(
    service.handle({
      path: `/api/procurement/requests/${created.id}`,
      method: 'PATCH',
      body: { action: 'approve', quantity: 90, note: 'Final budget quantity' },
      user: manager,
      allowed,
    }),
    /Head Office approval access denied/,
  );
  const approved = await service.handle({
    path: `/api/procurement/requests/${created.id}`,
    method: 'PATCH',
    body: { action: 'approve', quantity: 90, note: 'Final budget quantity' },
    user: headOffice,
    allowed,
  });
  assert.equal(approved.status, 'Approved');
  assert.equal(approved.quantity, 100);
  assert.equal(approved.verified_quantity, 95);
  assert.equal(approved.approved_quantity, 90);
  await assert.rejects(
    service.handle({
      path: '/api/procurement/purchase-orders',
      method: 'POST',
      body: {
        request_id: created.id,
        po_date: '2026-11-07',
        delivery_date: '2026-11-10',
        supplier_name: 'Supplier',
        quantity: 91,
        unit_rate: 800,
      },
      user: headOffice,
      allowed,
    }),
    /cannot exceed the approved request quantity/,
  );
  const order = await service.handle({
    path: '/api/procurement/purchase-orders',
    method: 'POST',
    body: {
      request_id: created.id,
      po_date: '2026-11-07',
      delivery_date: '2026-11-10',
      supplier_name: 'Supplier',
      quantity: 90,
      unit_rate: 800,
    },
    user: headOffice,
    allowed,
  });
  assert.equal(order.quantity, 90);
});

test('one material submission creates an atomic batch of independently controlled lines', async () => {
  const memory = {
    projects: [project],
    procurement_requests: [],
    purchase_orders: [],
    goods_receipts: [],
    material_transactions: [],
    parties: [],
    materials: [],
    bills: [],
    payments: [],
    payment_allocations: [],
    store_issue_requests: [],
  };
  const service = await createProcurement({
    memory,
    siteResources: { persistShared: async () => {} },
  });
  const batch = await service.handle({
    path: '/api/procurement/requests',
    method: 'POST',
    body: {
      project_id: project.id,
      request_date: '2026-11-07',
      required_date: '2026-11-12',
      purpose: 'First-floor works',
      items: [
        { item_description: 'Cement', quantity: 100, unit: 'bag', priority: 'Urgent' },
        { item_description: 'Rebar', specification: '16 mm', quantity: 2, unit: 'tonne' },
      ],
    },
    user: requester,
    allowed,
  });
  assert.equal(batch.requests.length, 2);
  assert.equal(batch.requests[0].batch_id, batch.requests[1].batch_id);
  assert.equal(batch.requests[0].batch_no, batch.batch_no);
  assert.equal(batch.requests[0].request_no, `${batch.batch_no}-01`);
  assert.equal(batch.requests[1].request_no, `${batch.batch_no}-02`);
  assert.equal(batch.requests[0].purpose, 'First-floor works');
  assert.equal(batch.requests[1].line_no, 2);
  const savedBeforeInvalidBatch = memory.procurement_requests.length;
  await assert.rejects(
    service.handle({
      path: '/api/procurement/requests',
      method: 'POST',
      body: {
        project_id: project.id,
        request_date: '2026-11-07',
        required_date: '2026-11-12',
        items: [
          { item_description: 'Sand', quantity: 10, unit: 'm3' },
          { item_description: '', quantity: 5, unit: 'm3' },
        ],
      },
      user: requester,
      allowed,
    }),
    /item description/,
  );
  assert.equal(memory.procurement_requests.length, savedBeforeInvalidBatch);
});

test('RFQ compares supplier quotations and locks the PO to an independently approved award', async () => {
  const memory = {
    projects: [project],
    procurement_requests: [],
    purchase_orders: [],
    goods_receipts: [],
    material_transactions: [],
    parties: [],
    materials: [],
    bills: [],
    payments: [],
    payment_allocations: [],
    store_issue_requests: [],
  };
  const service = await createProcurement({
    memory,
    siteResources: { persistShared: async () => {} },
  });
  const call = (path, method, body, user) => service.handle({ path, method, body, user, allowed });
  const request = await call(
    '/api/procurement/requests',
    'POST',
    {
      project_id: project.id,
      request_date: '2026-11-07',
      required_date: '2026-11-20',
      item_description: 'Reinforcement steel',
      specification: 'Fe500D, 16 mm',
      quantity: 10,
      unit: 'tonne',
    },
    requester,
  );
  await call(
    `/api/procurement/requests/${request.id}`,
    'PATCH',
    { action: 'verify', quantity: 10 },
    manager,
  );
  await call(
    `/api/procurement/requests/${request.id}`,
    'PATCH',
    { action: 'approve', quantity: 10 },
    headOffice,
  );
  const rfq = await call(
    '/api/procurement/rfqs',
    'POST',
    {
      request_id: request.id,
      issue_date: '2026-11-08',
      quotation_due_date: '2026-11-12',
      minimum_quotes: 2,
      terms: 'Delivered to project store',
    },
    headOffice,
  );
  assert.equal(rfq.rfq_no, 'RFQ-P1-2026-0001');
  const quote = async (supplier, reference, rate, compliant = true) =>
    call(
      '/api/procurement/quotations',
      'POST',
      {
        rfq_id: rfq.id,
        supplier_name: supplier,
        quotation_reference: reference,
        quotation_date: '2026-11-11',
        quantity: 10,
        unit_rate: rate,
        tax_rate: 13,
        delivery_days: 5,
        technically_compliant: compliant,
      },
      headOffice,
    );
  for (const invalid of [{ unit_rate: 1.001 }, { quantity: 1.0001 }, { delivery_days: 1.5 }]) {
    await assert.rejects(
      call(
        '/api/procurement/quotations',
        'POST',
        {
          rfq_id: rfq.id,
          supplier_name: 'Invalid precision',
          quotation_reference: 'INVALID',
          quotation_date: '2026-11-11',
          quantity: 10,
          unit_rate: 100,
          tax_rate: 13,
          delivery_days: 5,
          technically_compliant: true,
          ...invalid,
        },
        headOffice,
      ),
      /decimal places|whole number/,
    );
  }
  const selected = await quote('Steel Nepal', 'SN-01', 90000);
  await quote('Second Steel', 'SS-01', 92000);
  const recommended = await call(
    `/api/procurement/rfqs/${rfq.id}`,
    'PATCH',
    { action: 'recommend', quotation_id: selected.id, note: 'Lowest compliant evaluated offer' },
    headOffice,
  );
  assert.equal(recommended.status, 'Pending Award');
  await assert.rejects(
    call(
      `/api/procurement/rfqs/${rfq.id}`,
      'PATCH',
      { action: 'approve' },
      {
        ...headOffice,
        permissions: [...effectivePermissions(headOffice), 'approve:sourcing'],
      },
    ),
    /different authorized user/,
  );
  const awarded = await call(
    `/api/procurement/rfqs/${rfq.id}`,
    'PATCH',
    { action: 'approve', note: 'Comparison checked' },
    director,
  );
  assert.equal(awarded.status, 'Awarded');
  await assert.rejects(
    call(
      '/api/procurement/purchase-orders',
      'POST',
      {
        request_id: request.id,
        po_date: '2026-11-13',
        delivery_date: '2026-11-20',
        supplier_name: 'Different supplier',
        quantity: 10,
        unit_rate: 1,
      },
      headOffice,
    ),
    /approved supplier award/,
  );
  const order = await call(
    '/api/procurement/purchase-orders',
    'POST',
    {
      request_id: request.id,
      sourcing_quotation_id: selected.id,
      po_date: '2026-11-13',
      delivery_date: '2026-11-20',
      supplier_name: 'Ignored',
      quantity: 1,
      unit_rate: 1,
    },
    headOffice,
  );
  assert.equal(order.supplier_name, 'Steel Nepal');
  assert.equal(order.unit_rate, 90000);
  assert.equal(order.quantity, 10);
  assert.equal(order.sourcing_quotation_id, selected.id);
});
