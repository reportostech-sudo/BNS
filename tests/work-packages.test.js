import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorkPackages } from '../work-packages.js';
process.env.COMMERCE_EPHEMERAL = 'true';
const director = { id: 'admin', name: 'Admin', role: 'director' },
  supervisor = { id: 's', name: 'Supervisor', role: 'site_supervisor' },
  driver = { id: 'd', name: 'Driver', role: 'driver' };
async function setup() {
  const memory = {
    cost_codes: [
      { id: 'a', project_id: 'p', code: '01', name: 'Foundation', budget: 500 },
      { id: 'b', project_id: 'q', code: '02', name: 'Other' },
    ],
    tasks: [
      { id: 't', project_id: 'p' },
      { id: 'other', project_id: 'q' },
    ],
    expenses: [{ id: 'e', project_id: 'p', amount: 100 }],
    equipment: [{ id: 'machine', project_id: 'p', assigned_user_id: 'someone' }],
    equipment_logs: [{ id: 'log', project_id: 'p', equipment_id: 'machine' }],
  };
  const service = await createWorkPackages({ pool: null, memory });
  return (options) =>
    service.handle({ method: 'GET', user: director, allowed: (id) => id === 'p', ...options });
}
test('work package allocation enforces same-project references and one package per record', async () => {
  const call = await setup();
  await assert.rejects(
    call({ method: 'POST', body: { entity_type: 'tasks', entity_id: 't', cost_code_id: 'b' } }),
    /same project/,
  );
  await call({ method: 'POST', body: { entity_type: 'tasks', entity_id: 't', cost_code_id: 'a' } });
  await call({ method: 'POST', body: { entity_type: 'tasks', entity_id: 't', cost_code_id: 'a' } });
  let state = await call({});
  assert.equal(state.links.length, 1);
  assert.equal(state.links[0].allocated_by_name, 'Admin');
  assert.equal(state.packages.length, 1);
  assert(!('budget' in state.packages[0]));
  await call({ method: 'DELETE', body: { entity_type: 'tasks', entity_id: 't' } });
  assert.equal((await call({})).links.length, 0);
});
test('allocation respects permissions, project scope and resource visibility', async () => {
  const call = await setup();
  await assert.rejects(
    call({
      user: supervisor,
      method: 'POST',
      body: { entity_type: 'tasks', entity_id: 't', cost_code_id: 'a' },
    }),
    /management access/,
  );
  await assert.rejects(
    call({ method: 'POST', body: { entity_type: 'tasks', entity_id: 'other', cost_code_id: 'a' } }),
    /not found/,
  );
  await call({
    method: 'POST',
    body: { entity_type: 'expenses', entity_id: 'e', cost_code_id: 'a' },
  });
  await call({
    method: 'POST',
    body: { entity_type: 'equipment', entity_id: 'log', cost_code_id: 'a' },
  });
  assert.equal(
    (await call({ user: supervisor })).links.filter((l) => l.entity_type === 'expenses').length,
    0,
  );
  assert.equal((await call({ user: driver })).links.length, 0);
});
