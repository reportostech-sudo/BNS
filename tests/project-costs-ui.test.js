import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCostReconciliation } from '../public/cost-reconciliation-ui.js';
const data = {
  summary: {
    posted_purchase_bills: 1000,
    purchase_outstanding: 500,
    cash_paid: 500,
    unallocated_cash: 0,
    remaining_po_commitments: null,
    unreconciled_expenses: 1000,
  },
  bills: [],
  orders: [],
  equipment: [],
  expenses: [{ id: 'e', description: '<script>unsafe</script>', amount: 1000, candidates: [] }],
  can_link: false,
  can_view_commitments: false,
};
test('cost view explains separate ledgers and restricts source matching actions', async () => {
  const root = {
    isConnected: true,
    innerHTML: '',
    querySelector: () => ({}),
    querySelectorAll: () => [],
  };
  await loadCostReconciliation({
    id: 'p',
    root,
    api: async () => data,
    enhanceDataTables: () => {},
    toast: () => {},
  });
  assert.match(root.innerHTML, /All-time totals/);
  assert.match(root.innerHTML, /Restricted/);
  assert.match(root.innerHTML, /&lt;script&gt;unsafe/);
  assert.doesNotMatch(root.innerHTML, /<script>|data-cost-match=/);
  assert.match(root.innerHTML, /not extra costs/);
});
test('cost view handles inaccessible projects without exposing content', async () => {
  const root = { isConnected: true, innerHTML: '', querySelector: () => ({}) };
  await loadCostReconciliation({
    id: 'p',
    root,
    api: async () => {
      throw Error('Project not found');
    },
  });
  assert.match(root.innerHTML, /Project not found/);
  assert.match(root.innerHTML, /Retry/);
});
