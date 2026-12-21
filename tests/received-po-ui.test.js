import test from 'node:test';
import assert from 'node:assert/strict';
import { commerceView, selectAccountSection } from '../public/commerce-ui.js';
test('Accounts advertises received PO processing without creating bills or exposing it without access', () => {
  const context = {
    can: (p) => p === 'view:commerce',
    projects: [],
    records: {
      parties: [],
      bills: [],
      payments: [],
      allocations: [],
      received_po_queue: [{ id: 'po', stage: 'Awaiting invoice' }],
    },
  };
  const html = commerceView(context);
  assert.match(html, /data-account-receipts/);
  assert.match(html, /Received POs · 1/);
  assert.match(html, /1 received PO to process/);
  assert.doesNotMatch(html, /Your accounts workflow/);
  assert.doesNotMatch(html, /data-account-add="purchase"/);
  assert.doesNotMatch(
    commerceView({ ...context, can: () => false }),
    /data-account-receipts|Received POs/,
  );
});

test('received PO uses correct supplier-invoice terminology and review actions', () => {
  selectAccountSection('Received POs');
  const row = {
    id: 'po-1',
    project_id: 'project-1',
    po_no: 'PO-001',
    supplier_name: 'Supplier',
    item_description: 'Cement',
    quantity: 100,
    accepted_quantity: 80,
    remaining_quantity: 20,
    cancelled_quantity: 0,
    unit: 'bag',
    verified_date: '2026-11-11',
    verified_by_name: 'Storekeeper',
    grns: [{ grn_no: 'GRN-001' }],
    expected_total: 90400,
    outstanding: 0,
    stage: 'Awaiting invoice',
  };
  const context = {
    can: (permission) => ['view:commerce', 'create:bills'].includes(permission),
    projects: [{ id: 'project-1', name: 'Project' }],
    records: {
      parties: [],
      bills: [],
      payments: [],
      allocations: [],
      received_po_queue: [row],
    },
  };
  const html = commerceView(context);
  assert.match(html, /Review PO & GRN/);
  assert.match(html, /Record supplier invoice/);
  assert.match(html, /Supplier invoice not recorded/);
  assert.match(html, /aria-label="Received purchase orders" data-export-layout="register"/);
  assert.match(html, /<dd data-export-line="Storekeeper">Storekeeper<\/dd>/);
  assert.match(html, /<dd data-export-line="GRN">GRN-001<\/dd>/);
  assert.match(html, /<dd data-export-line="Accepted">80 bag<\/dd>/);
  assert.match(html, /<dd data-export-line="Pending">20 bag<\/dd>/);
  assert.doesNotMatch(html, /data-export-line="Cancelled"/);
  assert.doesNotMatch(html, /Prepare supplier invoice/);
  const pending = commerceView({
    ...context,
    can: (permission) => ['view:commerce', 'create:payments'].includes(permission),
    records: {
      ...context.records,
      received_po_queue: [
        {
          ...row,
          bill_id: 'bill-1',
          bill_number: 'INV-320',
          bill_status: 'Posted',
          outstanding: 19775,
          stage: 'Payment pending',
        },
      ],
    },
  });
  assert.match(pending, /<dd data-export-line="Invoice">INV-320<\/dd>/);
  assert.match(pending, /<dd data-export-line="Outstanding">NPR 19,775<\/dd>/);
  assert.match(pending, /data-bill-pay="bill-1">Record payment/);
  selectAccountSection('Overview');
});

test('Accounts includes the controlled day-to-day expense register', () => {
  selectAccountSection('Day-to-day expenses');
  const html = commerceView({
    user: { id: 'reviewer' },
    can: (permission) =>
      ['view:commerce', 'view:expenses', 'create:expenses', 'approve:expenses'].includes(
        permission,
      ),
    projects: [{ id: 'project-1', name: 'Project' }],
    records: {
      parties: [],
      bills: [],
      payments: [],
      allocations: [],
      received_po_queue: [],
      expenses: [
        {
          id: 'expense-1',
          project_id: 'project-1',
          expense_date: '2026-11-11',
          category: 'Office',
          description: 'Site stationery',
          amount: 1250,
          status: 'Pending',
          submitted_by: 'submitter',
          submitted_by_name: 'Site administrator',
        },
      ],
    },
  });
  assert.match(html, /Day-to-day expense register/);
  assert.match(html, /Record expense/);
  assert.match(html, /Site stationery/);
  assert.match(html, /data-day-expense-review="expense-1:Approved"/);
  assert.match(html, /Awaiting independent review/);
  assert.doesNotMatch(html, /independent approval or rejection → accounting reconciliation/);
  selectAccountSection('Overview');
});
