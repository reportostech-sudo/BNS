import test from 'node:test';
import assert from 'node:assert/strict';
import { materialUnits, issueBalance, storeUnits, createMaterialUse } from '../material-use.js';
test('issued quantity is conserved across consumption, waste reservations, returns and legacy reconciliation', () => {
  const issue = { id: 'i', quantity: '100.000000' },
    events = [
      { issue_id: 'i', type: 'Consumed', quantity: 40, status: 'Recorded' },
      { issue_id: 'i', type: 'Waste', quantity: 5, status: 'Approved' },
      { issue_id: 'i', type: 'Waste', quantity: 5, status: 'Pending' },
      { issue_id: 'i', type: 'Returned', quantity: 10, status: 'Recorded' },
      { issue_id: 'i', type: 'Legacy accounted', quantity: 20, status: 'Recorded' },
      { issue_id: 'i', type: 'Consumed', quantity: 999, status: 'Reversed' },
      { issue_id: 'other', type: 'Consumed', quantity: 999, status: 'Recorded' },
    ];
  const b = issueBalance(issue, events);
  assert.equal(b.held, '20.000000');
  assert.equal(b.consumed, '40.000000');
  assert.equal(b.pending_waste, '5.000000');
  assert.equal(b.legacy_accounted, '20.000000');
  events.find((e) => e.status === 'Pending').status = 'Rejected';
  assert.equal(issueBalance(issue, events).held, '25.000000');
});
test('pending consumption and returns reserve quantity until a decision', () => {
  const issue = { id: 'i', quantity: 50 };
  const consumed = { issue_id: 'i', type: 'Consumed', quantity: 40, status: 'Pending' };
  const returned = { issue_id: 'i', type: 'Returned', quantity: 5, status: 'Pending' };
  const waste = { issue_id: 'i', type: 'Waste', quantity: 3, status: 'Pending' };
  const events = [consumed, returned, waste];
  let balance = issueBalance(issue, events);
  assert.equal(balance.held, '2.000000');
  assert.equal(balance.consumed, '0.000000');
  assert.equal(balance.pending_consumption, '40.000000');
  assert.equal(balance.returned, '0.000000');
  assert.equal(balance.pending_return, '5.000000');
  consumed.status = 'Approved';
  returned.status = 'Approved';
  balance = issueBalance(issue, events);
  assert.equal(balance.held, '2.000000');
  assert.equal(balance.consumed, '40.000000');
  assert.equal(balance.returned, '5.000000');
  returned.status = 'Rejected';
  assert.equal(issueBalance(issue, events).held, '7.000000');
});
test('store balance changes only with stock movements and supports exact six-decimal quantities', () => {
  assert.equal(materialUnits('0.000001'), 1);
  assert.throws(() => materialUnits('-1'));
  assert.throws(() => materialUnits('1.0000001'));
  assert.equal(
    storeUnits({ id: 'm', opening_stock: 200 }, [
      { material_id: 'm', type: 'Issue', quantity: 100 },
      { material_id: 'm', type: 'Return', quantity: 20 },
      { material_id: 'm', type: 'Issue', quantity: 20 },
    ]),
    100000000,
  );
});
test('material use protects role, project scope and durable storage', async () => {
  const service = createMaterialUse({ memory: { material_transactions: [], materials: [] } }),
    call = (o) =>
      service.handle({
        method: 'GET',
        project_id: 'p',
        body: {},
        user: { role: 'director' },
        allowed: () => true,
        ...o,
      });
  await assert.rejects(call({ user: { role: 'driver' } }), (e) => e.status === 403);
  await assert.rejects(call({ allowed: () => false }), (e) => e.status === 404);
  assert.equal((await call({})).enabled, false);
  await assert.rejects(call({ method: 'POST' }), (e) => e.status === 409);
});
