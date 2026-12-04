import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createSiteResources } from '../site-resources.js';
process.env.COMMERCE_EPHEMERAL = 'true';
const driver = { id: 'd', name: 'Driver', role: 'driver' };
const input = {
  equipment_id: 'e',
  log_date: '2026-10-29',
  status: 'Working',
  opening_meter: 100,
  closing_meter: 108,
  reference: 'LOG-RETRY-1',
  work_description: 'Excavation',
  submission_id: randomUUID(),
};
async function setup() {
  const memory = {
    projects: [{ id: 'p' }],
    equipment: [
      { id: 'e', project_id: 'p', assigned_user_id: 'd', ownership: 'In-house', hours: 100 },
    ],
    materials: [],
    users: [driver],
    project_members: [],
  };
  const service = await createSiteResources({ pool: null, memory });
  return {
    memory,
    call: (opts) =>
      service.handle({
        path: '/api/site-resources/equipment-logs',
        method: 'POST',
        body: input,
        user: driver,
        allowed: () => false,
        ...opts,
      }),
  };
}
test('machine log concurrent retries save one record; replay retains approval and hides restricted costs', async () => {
  const { memory, call } = await setup();
  const result = await Promise.all([call({}), call({}), call({})]);
  assert.equal(new Set(result.map((r) => r.id)).size, 1);
  assert.equal(memory.equipment_logs.length, 1);
  memory.equipment_logs[0].approval_status = 'Approved';
  memory.equipment_logs[0].fuel_cost = 999;
  const replay = await call({});
  assert.equal(replay.approval_status, 'Approved');
  assert.equal(replay.replayed, true);
  assert(!('fuel_cost' in replay));
  await assert.rejects(call({ body: { ...input, closing_meter: 109 } }), (e) => e.status === 409);
  memory.equipment[0].assigned_user_id = 'other';
  await assert.rejects(call({}), /not found|not assigned/);
});
test('failed machine log submission does not consume retry reference; new requests still enforce reference uniqueness', async () => {
  const { memory, call } = await setup();
  await assert.rejects(call({ body: { ...input, closing_meter: 90 } }), /below opening/);
  const first = await call({});
  assert(first.id);
  await assert.rejects(
    call({ body: { ...input, submission_id: randomUUID() } }),
    /reference already exists/,
  );
  assert.equal(memory.equipment_logs.length, 1);
});
