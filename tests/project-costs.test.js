import test from 'node:test';
import assert from 'node:assert/strict';
import { reconcileProjectCosts, createProjectCosts } from '../project-costs.js';
process.env.COMMERCE_EPHEMERAL = 'true';
const bills = [
  {
    id: 'b',
    project_id: 'p',
    party_id: 'supplier',
    type: 'Purchase',
    status: 'Posted',
    total: '1000.00',
    purchase_order_id: 'po',
  },
  { id: 'd', project_id: 'p', type: 'Purchase', status: 'Draft', total: 9999 },
  { id: 'secret', project_id: 'other', type: 'Purchase', status: 'Posted', total: 9999 },
];
const expenses = [
  { id: 'e', project_id: 'p', status: 'Approved', amount: 1000 },
  { id: 'e2', project_id: 'p', status: 'Approved', amount: 1000 },
];
const fixture = {
  project_id: 'p',
  bills,
  payments: [
    {
      id: 'pay',
      project_id: 'p',
      party_id: 'supplier',
      direction: 'Paid',
      status: 'Posted',
      amount: 700,
    },
    {
      id: 'void',
      project_id: 'p',
      party_id: 'supplier',
      direction: 'Paid',
      status: 'Voided',
      amount: 999,
    },
  ],
  allocations: [
    { bill_id: 'b', payment_id: 'pay', amount: 400 },
    { bill_id: 'b', payment_id: 'void', amount: 999 },
  ],
  orders: [
    { id: 'po', project_id: 'p', quantity: 2, unit_rate: 1000, tax_rate: 0, status: 'Closed' },
  ],
  expenses,
  links: [{ project_id: 'p', expense_id: 'e', bill_id: 'b' }],
  equipment: [{ project_id: 'p', amount: 1000, bill_id: 'b' }],
};
test('cost reconciliation separates bills, cash, residual commitments and duplicate evidence', () => {
  const r = reconcileProjectCosts(fixture);
  assert.equal(r.summary.posted_purchase_bills, '1000.00');
  assert.equal(r.summary.purchase_outstanding, '600.00');
  assert.equal(r.summary.cash_paid, '700.00');
  assert.equal(r.summary.unallocated_cash, '300.00');
  assert.equal(r.summary.remaining_po_commitments, '1000.00');
  assert.equal(r.summary.unreconciled_expenses, '1000.00');
  assert.equal(r.expenses[0].linked_bill_id, 'b');
  assert.equal(r.expenses[1].candidates.length, 1);
  assert.equal(r.equipment[0].match_valid, true);
  assert.equal(r.bills.length, 1);
});
test('voided bills invalidate previous evidence links and restore unbilled commitment', () => {
  const r = reconcileProjectCosts({
    ...fixture,
    bills: bills.map((b) => ({ ...b, status: 'Voided' })),
  });
  assert.equal(r.summary.posted_purchase_bills, '0.00');
  assert.equal(r.summary.remaining_po_commitments, '2000.00');
  assert.equal(r.expenses[0].stale_link, true);
  assert.equal(r.equipment[0].match_valid, false);
});
test('source matches require confirmation, scope, exact amounts and one expense per bill', async () => {
  const memory = { projects: [{ id: 'p' }, { id: 'other' }], bills, expenses },
    labour = { handle: async () => ({ attendance: [], payments: [] }) },
    service = await createProjectCosts({ pool: null, memory, labour });
  const call = (options) =>
    service.handle({
      method: 'GET',
      project_id: 'p',
      user: { id: 'admin', name: 'Admin', role: 'director' },
      allowed: (id) => id === 'p',
      ...options,
    });
  const body = { expense_id: 'e', bill_id: 'b' };
  await assert.rejects(call({ method: 'POST', body }), /Confirm/);
  await call({ method: 'POST', body: { ...body, confirmed: true } });
  assert.equal((await call({})).expenses[0].linked_bill_id, 'b');
  await assert.rejects(
    call({ method: 'POST', body: { ...body, expense_id: 'e2', confirmed: true } }),
    /already matched/,
  );
  await assert.rejects(call({ project_id: 'other' }), /not found/);
  await assert.rejects(call({ user: { role: 'site_supervisor' } }), /visibility/);
  await assert.rejects(
    call({ method: 'POST', body: { ...body, confirmed: true }, user: { role: 'project_manager' } }),
    /posting permission/,
  );
  await call({ method: 'DELETE', body });
  assert.equal((await call({})).expenses[0].linked_bill_id, null);
});
