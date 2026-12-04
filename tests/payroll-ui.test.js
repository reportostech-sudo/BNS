import test from 'node:test';
import assert from 'node:assert/strict';
import { loadPayroll } from '../public/payroll-ui.js';
const root = () => ({
  isConnected: true,
  innerHTML: '',
  querySelector: () => ({}),
  querySelectorAll: () => [],
});
test('payroll UI shows stale attendance and escapes financial evidence text', async () => {
  const r = root();
  await loadPayroll({
    root: r,
    projects: [{ id: 'p', name: 'Site' }],
    api: async () => ({
      enabled: true,
      can_prepare: false,
      batches: [
        {
          id: 'b',
          number: 'PAY-001',
          status: 'Approved',
          period_from: '2026-10-01',
          period_to: '2026-10-23',
          created_by_name: 'Recorder',
        },
      ],
      lines: [
        {
          id: 'l',
          batch_id: 'b',
          worker_name: '<worker>',
          worker_code: 'WKR-1',
          earned: 1000,
          paid: 100,
          batch_remaining: 900,
          ledger_available: 500,
          payable: 500,
          current: false,
          can_pay: false,
          attendance_snapshot: [],
          payments: [
            {
              reference: 'P-1',
              amount: 100,
              status: 'Recorded',
              proof: [{ id: 'file', name: '<proof>' }],
              receipt_note: '<unsafe>',
            },
          ],
        },
      ],
      events: [],
    }),
  });
  assert.match(r.innerHTML, /payment blocked/);
  assert.match(r.innerHTML, /&lt;worker&gt;/);
  assert.match(r.innerHTML, /&lt;proof&gt;/);
  assert.match(r.innerHTML, /&lt;unsafe&gt;/);
  assert.doesNotMatch(r.innerHTML, /data-payroll-pay=|id="payroll-prepare"/);
  assert.match(r.innerHTML, /previous|advances/);
});
test('payroll UI distinguishes unsupported storage and denies inaccessible projects', async () => {
  const r = root();
  await loadPayroll({
    root: r,
    projects: [{ id: 'p', name: 'Site' }],
    api: async () => ({ enabled: false, can_prepare: false, batches: [], lines: [], events: [] }),
  });
  assert.match(r.innerHTML, /require PostgreSQL/);
  await loadPayroll({
    root: r,
    projects: [{ id: 'p', name: 'Site' }],
    api: async () => {
      throw Error('Project not found');
    },
  });
  assert.match(r.innerHTML, /Project not found/);
  assert.doesNotMatch(r.innerHTML, /PAY-001/);
});
