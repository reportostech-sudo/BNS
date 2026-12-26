import test from 'node:test';
import assert from 'node:assert/strict';
import {
  transferBalance,
  transferCompatible,
  createMaterialTransfers,
} from '../material-transfers.js';
import { siteResourcesView } from '../public/site-resources-ui.js';
test('transfer receipt requires exact material identity, specification and unit', () => {
  const a = { material_name: 'Steel', unit: 'kg', specification: '16mm' };
  assert.equal(transferCompatible(a, { name: ' steel ', unit: 'KG', specification: '16mm' }), true);
  for (const b of [
    { name: 'Cement', unit: 'kg', specification: '16mm' },
    { name: 'Steel', unit: 'ton', specification: '16mm' },
    { name: 'Steel', unit: 'kg', specification: '12mm' },
  ])
    assert.equal(transferCompatible(a, b), false);
});
test('drivers cannot access transfer directory or write records', async () => {
  const service = createMaterialTransfers({
    pool: {
      query() {
        throw Error('Must not query');
      },
    },
  });
  for (const method of ['GET', 'POST'])
    await assert.rejects(
      service.handle({ method, user: { role: 'driver' }, allowed: () => true }),
      (e) => e.status === 403,
    );
});
test('materials page renders controlled transfer host for authorised store users', () => {
  const html = siteResourcesView({
    page: 'Materials',
    materialSection: 'transfers',
    records: { materials: [], material_transactions: [] },
    projects: [],
    can: (p) => p === 'create:materials',
    user: { role: 'storekeeper' },
  });
  assert.match(html, /id="material-transfers-host"/);
  assert.doesNotMatch(html, /\$\{can/);
});

test('pending loss reserves transit stock; only approved losses close it', () => {
  const t = { id: 't', quantity: '100', received: '40', returned: '10', lost: '5' };
  assert.deepEqual(
    transferBalance(t, [
      { transfer_id: 't', status: 'Pending', quantity: '15' },
      { transfer_id: 't', status: 'Rejected', quantity: '99' },
      { transfer_id: 'other', status: 'Pending', quantity: '5' },
    ]),
    { in_transit: '45.000000', pending_loss: '15.000000', remaining: '30.000000' },
  );
});
import { loadMaterialTransfers } from '../public/material-transfers-ui.js';
test('transfer correction panel shows reviewer actions and escapes submitted reasons', async () => {
  const root = {
    isConnected: true,
    innerHTML: '',
    querySelector: () => ({}),
    querySelectorAll: () => [],
  };
  await loadMaterialTransfers({
    root,
    projects: [],
    api: async () => ({
      projects: [],
      materials: [],
      transfers: [{ id: 't', reference: 'TR-1', quantity: 5, remaining: 0, in_transit: 0 }],
      events: [
        {
          id: 'ev',
          transfer_id: 't',
          action: 'Received',
          quantity: 5,
          event_date: '2026-10-29',
          can_correct: false,
        },
      ],
      losses: [],
      corrections: [
        {
          id: 'c',
          transfer_id: 't',
          event_id: 'ev',
          quantity: 5,
          status: 'Pending',
          note: '<script>bad</script>',
          can_review: true,
        },
      ],
    }),
  });
  assert.match(root.innerHTML, /Approve reversal/);
  assert.match(root.innerHTML, /&lt;script&gt;/);
  assert.doesNotMatch(root.innerHTML, /<script>/);
  assert.doesNotMatch(root.innerHTML, /data-request-correction="ev"/);
});
