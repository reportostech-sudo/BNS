import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCostControl } from '../public/cost-control-ui.js';
const summary = {
  cost_budget: 1000,
  posted_purchase_cost: 100,
  reviewed_additional_cost: 0,
  reviewed_cost: 100,
  remaining_estimate: 200,
  forecast: 300,
  forecast_variance: 700,
  unreviewed_count: 1,
  orphaned_count: 0,
  bill_conflicts: 0,
  review_complete: false,
};
test('cost UI shows provisional forecasts, escaped source descriptions and permission-aware controls', async () => {
  const root = {
    isConnected: true,
    innerHTML: '',
    querySelector: () => null,
    querySelectorAll: () => [],
  };
  await loadCostControl({
    id: 'p',
    root,
    api: async () => ({
      summary,
      sources: [
        {
          id: 's',
          type: 'Expense',
          label: '<unsafe>',
          amount: 500,
          state: 'Unreviewed',
          eligible: true,
        },
      ],
      bills: [],
      plans: [],
      orphaned_decisions: [],
      can_manage: false,
    }),
  });
  assert.match(root.innerHTML, /Provisional/);
  assert.match(root.innerHTML, /&lt;unsafe&gt;/);
  assert.match(root.innerHTML, /Forecast = reviewed actual cost/);
  assert.doesNotMatch(root.innerHTML, /data-cost-source=|cost-plan-edit/);
  assert.match(root.innerHTML, /contract value/);
});
test('cost UI protects inaccessible project responses', async () => {
  const root = { isConnected: true, innerHTML: '' };
  await loadCostControl({
    id: 'p',
    root,
    api: async () => {
      throw Error('Project not found');
    },
  });
  assert.match(root.innerHTML, /Project not found/);
  assert.doesNotMatch(root.innerHTML, /cost-plan-edit/);
});
