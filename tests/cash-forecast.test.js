import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCashForecast, createCashForecast } from '../cash-forecast.js';

test('cash forecast separates invoices, unbilled commitments, payroll and provisional subcontracts', () => {
  const result = buildCashForecast({
    as_of: '2026-11-03',
    bills: [
      {
        id: 'bill',
        type: 'Purchase',
        status: 'Posted',
        number: 'B-1',
        total: 1000,
        due_date: '2026-11-01',
        purchase_order_id: 'po',
      },
    ],
    payments: [
      { id: 'paid', status: 'Posted', direction: 'Paid', amount: 400, payment_date: '2026-11-02' },
      { id: 'void', status: 'Voided', direction: 'Paid', amount: 500, payment_date: '2026-11-02' },
    ],
    allocations: [
      { bill_id: 'bill', payment_id: 'paid', amount: 400 },
      { bill_id: 'bill', payment_id: 'void', amount: 500 },
    ],
    purchase_orders: [
      {
        id: 'po',
        status: 'Issued',
        po_no: 'PO-1',
        supplier_name: 'Supplier',
        quantity: 10,
        unit_rate: 100,
        tax_rate: 20,
        delivery_date: '2027-01-10',
      },
    ],
    payroll_batches: [
      { id: 'payroll', status: 'Approved', number: 'PAY-1', period_to: '2026-11-30' },
    ],
    payroll_lines: [{ id: 'line', batch_id: 'payroll', earned: 500 }],
    labour_payments: [
      { payroll_line_id: 'line', status: 'Recorded', amount: 100 },
      { payroll_line_id: 'line', status: 'Voided', amount: 300 },
    ],
    subcontract_claims: [
      {
        id: 'claim',
        status: 'Approved',
        claim_no: 'RA-1',
        work_description: 'Structure',
        net_payable: 700,
        period_end: '2026-11-15',
      },
    ],
    manual_rows: [{ month: '2026-12', category: 'Insurance renewal', amount: 300 }],
  });
  assert.equal(result.summary.posted_invoiced, '1000.00');
  assert.equal(result.summary.accounts_paid, '400.00');
  assert.equal(result.summary.purchase_outstanding, '600.00');
  assert.equal(result.summary.unbilled_po_commitments, '200.00');
  assert.equal(result.summary.approved_payroll_due, '400.00');
  assert.equal(result.summary.other_planned_cash, '300.00');
  assert.equal(result.summary.core_requirement, '1500.00');
  assert.equal(result.summary.provisional_subcontract_due, '700.00');
  assert.equal(result.summary.requirement_30, '1300.00');
  assert.equal(result.summary.requirement_90, '1500.00');
  assert.equal(result.summary.subcontract_30, '700.00');
  assert.equal(result.months[0].actual, '400.00');
  assert(result.events.find((event) => event.id === 'bill').overdue);
});

test('portfolio forecast respects project scope and cost visibility', async () => {
  const memory = {
    projects: [
      { id: 'visible', name: 'Visible', code: 'V' },
      { id: 'hidden', name: 'Hidden', code: 'H' },
    ],
    bills: [
      {
        id: 'bill-visible',
        project_id: 'visible',
        type: 'Purchase',
        status: 'Posted',
        total: 100,
        due_date: '2026-11-01',
      },
      {
        id: 'bill-hidden',
        project_id: 'hidden',
        type: 'Purchase',
        status: 'Posted',
        total: 999,
        due_date: '2026-11-01',
      },
    ],
  };
  const service = createCashForecast({
    pool: null,
    memory,
    costControl: {
      handle: async ({ project_id }) => ({
        summary: { forecast: project_id === 'visible' ? '150.00' : '999.00' },
      }),
    },
  });
  const user = {
    id: 'manager',
    role: 'project_manager',
    permissions: ['view:project_costs'],
  };
  const result = await service.handle({ method: 'GET', user, allowed: (id) => id === 'visible' });
  assert.equal(result.projects.length, 1);
  assert.equal(result.projects[0].project.id, 'visible');
  assert.equal(result.summary.posted_invoiced, '100.00');
  await assert.rejects(
    service.handle({
      method: 'GET',
      project_id: 'hidden',
      user,
      allowed: (id) => id === 'visible',
    }),
    (error) => error.status === 404,
  );
  await assert.rejects(
    service.handle({
      method: 'GET',
      user: { ...user, permissions: [] },
      allowed: () => true,
    }),
    (error) => error.status === 403,
  );
});
