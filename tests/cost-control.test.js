import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCommercialPosition,
  buildCostControl,
  sourceHash,
  createCostControl,
} from '../cost-control.js';
process.env.COMMERCE_EPHEMERAL = 'true';
const source = { type: 'Labour', id: 'w', amount: '500.00', label: 'Worker day', eligible: true },
  bill = { id: 'b', type: 'Purchase', status: 'Posted', total: '1000.00' };
const decision = {
  source_type: 'Labour',
  source_id: 'w',
  source_hash: sourceHash(source),
  allocations: [{ bill_id: 'b', amount: '300.00' }],
  additional_cost: '150.00',
  excluded_cost: '50.00',
  version: 1,
};
test('cost review counts bills once, adds only reviewed additional costs and forecasts separately from contract values', () => {
  const r = buildCostControl({
    sources: [source],
    bills: [bill],
    decisions: [decision],
    plans: [{ version: 1, cost_budget: '2000.00', remaining_estimate: '500.00' }],
  });
  assert.equal(r.summary.reviewed_cost, '1150.00');
  assert.equal(r.summary.forecast, '1650.00');
  assert.equal(r.summary.forecast_variance, '350.00');
  assert(r.summary.review_complete);
  assert.equal(r.bills[0].allocated_to_sources, '300.00');
});
test('changed, voided and overallocated bill sources cannot quietly contribute extra costs', () => {
  const changed = buildCostControl({
    sources: [{ ...source, amount: '600.00' }],
    bills: [bill],
    decisions: [decision],
  });
  assert.equal(changed.summary.reviewed_additional_cost, '0.00');
  assert.equal(changed.summary.unreviewed_count, 1);
  const voided = buildCostControl({
    sources: [source],
    bills: [{ ...bill, status: 'Voided' }],
    decisions: [decision],
  });
  assert.equal(voided.summary.reviewed_cost, '0.00');
  assert(!voided.summary.review_complete);
  const d = {
    ...decision,
    allocations: [{ bill_id: 'b', amount: 500 }],
    additional_cost: 0,
    excluded_cost: 0,
  };
  const sources = [source, { ...source, id: 'w2' }];
  const ds = [d, { ...d, source_id: 'w2', source_hash: sourceHash(sources[1]) }];
  const conflict = buildCostControl({ sources, bills: [{ ...bill, total: 600 }], decisions: ds });
  assert.equal(conflict.summary.bill_conflicts, 1);
  assert.equal(conflict.summary.unreviewed_count, 2);
});
test('commercial position separates commitments, accrual exposure, actual cost and cash without double counting', () => {
  const result = buildCommercialPosition({
    purchaseOrders: [
      {
        id: 'po',
        po_no: 'PO-1',
        supplier_name: 'Supplier',
        quantity: 100,
        cancelled_quantity: 10,
        unit_rate: 10,
        tax_rate: 10,
        status: 'Issued',
      },
    ],
    goodsReceipts: [{ purchase_order_id: 'po', accepted_quantity: 60 }],
    bills: [
      {
        id: 'bill',
        purchase_order_id: 'po',
        type: 'Purchase',
        status: 'Posted',
        total: '440.00',
      },
    ],
    subcontractOrders: [
      {
        id: 'sub',
        work_order_no: 'WO-1',
        subcontractor_name: 'Trade team',
        contract_value: '1000.00',
        status: 'Active',
      },
    ],
    subcontractClaims: [
      { subcontract_order_id: 'sub', status: 'Approved', gross_amount: '300.00' },
    ],
    variations: [{ status: 'Approved', cost_impact: '100.00' }],
    payments: [{ status: 'Posted', direction: 'Paid', amount: '250.00' }],
    labourPayments: [{ status: 'Recorded', amount: '50.00' }],
    reviewedCost: '800.00',
    baseBudget: '2500.00',
    estimateToComplete: '1400.00',
  });
  assert.equal(result.summary.current_budget, '2600.00');
  assert.equal(result.summary.purchase_commitments, '550.00');
  assert.equal(result.summary.subcontract_commitments, '700.00');
  assert.equal(result.summary.open_commitments, '1250.00');
  assert.equal(result.summary.received_not_invoiced, '220.00');
  assert.equal(result.summary.uncommitted_forecast_allowance, '150.00');
  assert.equal(result.summary.forecast_at_completion, '2200.00');
  assert.equal(result.summary.forecast_variance, '400.00');
  assert.equal(result.summary.cash_paid, '300.00');
});
test('legacy links consume bill coverage and missing/operationally unverified sources remain visible', () => {
  const r = buildCostControl({
    sources: [source, { type: 'Fuel', id: 'f', amount: 100, eligible: false }],
    bills: [{ ...bill, total: 500 }],
    legacy: [{ type: 'Labour', source_id: 'w', bill_id: 'b' }],
    decisions: [{ ...decision, source_id: 'deleted' }],
  });
  assert(r.sources[0].automatic);
  assert.equal(r.sources[1].state, 'Awaiting verification');
  assert.equal(r.summary.orphaned_count, 1);
  assert(!r.summary.review_complete);
});
function setup() {
  const memory = {
      projects: [{ id: 'p' }, { id: 'other' }],
      bills: [{ ...bill, project_id: 'p' }],
      expenses: [
        { id: 'e', project_id: 'p', amount: 500, status: 'Approved', description: 'Expense' },
      ],
    },
    labour = { auditData: async () => ({ labour_attendance: [], labour_workers: [] }) },
    service = createCostControl({ memory, labour });
  const call = (opts) =>
    service.handle({
      project_id: 'p',
      method: 'GET',
      user: { id: 'admin', name: 'Admin', role: 'director' },
      allowed: (id) => id === 'p',
      ...opts,
    });
  return { memory, call };
}
test('review service enforces scope, permission, amount coverage, optimistic versions and bill capacity', async () => {
  const { call, memory } = setup();
  await assert.rejects(call({ project_id: 'other' }), /not found/);
  await assert.rejects(call({ user: { role: 'driver' } }), /visibility/);
  let r = await call({});
  const s = r.sources[0];
  const body = {
    action: 'review',
    source_type: s.type,
    source_id: s.id,
    source_hash: s.hash,
    version: 0,
    allocations: [{ bill_id: 'b', amount: '300.00' }],
    additional_cost: '150.00',
    excluded_cost: '50.00',
    confirmed: true,
    note: 'Checked receipt and excluded a duplicate',
  };
  await assert.rejects(call({ method: 'POST', body: { ...body, confirmed: false } }), /Confirm/);
  await assert.rejects(
    call({ method: 'POST', body: { ...body, additional_cost: '150.001' } }),
    /two decimals/,
  );
  await assert.rejects(
    call({ method: 'POST', body: { ...body, additional_cost: '149.00' } }),
    /equal the source/,
  );
  await call({ method: 'POST', body });
  assert.equal((await call({})).summary.reviewed_cost, '1150.00');
  await assert.rejects(call({ method: 'POST', body }), /changed/);
  await assert.rejects(
    call({
      method: 'POST',
      body: { ...body, version: 1 },
      user: { role: 'accountant', permissions: ['view:project_costs'] },
    }),
    /management permission/,
  );
  memory.expenses[0].status = 'Rejected';
  r = await call({});
  assert.equal(r.summary.orphaned_count, 1);
  await call({
    method: 'POST',
    body: {
      action: 'remove',
      source_type: 'Expense',
      source_id: 'e',
      version: 1,
      note: 'Original expense rejected',
    },
  });
  assert.equal((await call({})).summary.orphaned_count, 0);
  assert.equal(memory.cost_control_events.length, 2);
});
test('cost plans keep revisions and refuse stale concurrent updates', async () => {
  const { call, memory } = setup();
  const body = {
    action: 'plan',
    version: 0,
    cost_budget: '2000.00',
    remaining_estimate: '500.00',
    note: 'Initial working cost plan',
  };
  await call({ method: 'POST', body });
  await assert.rejects(call({ method: 'POST', body }), /changed/);
  await call({
    method: 'POST',
    body: {
      ...body,
      version: 1,
      remaining_estimate: '600.00',
      note: 'Revised remaining work estimate',
    },
  });
  assert.equal(memory.cost_plan_revisions.length, 2);
  assert.equal((await call({})).summary.forecast, '1600.00');
});
