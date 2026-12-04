import test from 'node:test';
import assert from 'node:assert/strict';
import { createQuality } from '../quality.js';
process.env.COMMERCE_EPHEMERAL = 'true';
const supervisor = { id: 's', name: 'Site Supervisor', role: 'site_supervisor' },
  manager = { id: 'm', name: 'Manager', role: 'project_manager' };
const input = {
  project_id: 'p',
  title: 'Basement reinforcement',
  type: 'Work inspection',
  location: 'Basement B1',
  acceptance_criteria: 'Check against drawing S-03 revision B',
  drawing_reference: 'S-03 B',
  responsible_person: 'Site engineer',
  due_date: '2026-11-05',
};
async function setup() {
  const service = await createQuality({
    pool: null,
    memory: {
      projects: [
        { id: 'p', code: 'P' },
        { id: 'other', code: 'O' },
      ],
      cost_codes: [{ id: 'wrong', project_id: 'other' }],
    },
  });
  return (options) =>
    service.handle({
      method: 'GET',
      body: {},
      user: supervisor,
      allowed: (id) => id === 'p',
      ...options,
    });
}
test('quality workflow enforces independent review, corrective work and revision checks', async () => {
  const call = await setup(),
    made = await call({ method: 'POST', body: input });
  assert.equal(made.status, 'Requested');
  await assert.rejects(
    call({
      method: 'PATCH',
      id: made.id,
      user: { ...manager, id: 's' },
      body: { action: 'review', status: 'Passed', note: 'Checked', version: 1 },
    }),
    /different authorized/,
  );
  const rejected = await call({
    method: 'PATCH',
    id: made.id,
    user: manager,
    body: { action: 'review', status: 'Rework required', note: 'Increase lap length', version: 1 },
  });
  assert.equal(rejected.status, 'Rework required');
  await assert.rejects(
    call({ method: 'PATCH', id: made.id, body: { action: 'correct', note: 'Fixed', version: 1 } }),
    /changed/,
  );
  const corrected = await call({
    method: 'PATCH',
    id: made.id,
    body: { action: 'correct', note: 'Lap lengths corrected', version: 2 },
  });
  assert.equal(corrected.status, 'Ready for reinspection');
  const passed = await call({
    method: 'PATCH',
    id: made.id,
    user: manager,
    body: { action: 'review', status: 'Passed', note: 'Verified revised work', version: 3 },
  });
  assert.equal(passed.history.length, 4);
  assert.equal(passed.history[1].actor_name, 'Manager');
  assert.equal(passed.status, 'Passed');
  await assert.rejects(
    call({
      method: 'PATCH',
      id: made.id,
      body: { action: 'correct', note: 'Another change', version: 4 },
    }),
    /Only rejected/,
  );
});
test('quality protects project scope, packages, required criteria and view permissions', async () => {
  const call = await setup();
  await assert.rejects(
    call({ method: 'POST', body: { ...input, project_id: 'other' } }),
    /Project access/,
  );
  await assert.rejects(
    call({ method: 'POST', body: { ...input, cost_code_id: 'wrong' } }),
    /same project|this project/,
  );
  await assert.rejects(
    call({ method: 'POST', body: { ...input, acceptance_criteria: '' } }),
    /acceptance criteria/,
  );
  await assert.rejects(call({ user: { role: 'driver' } }), /Quality access/);
  const made = await call({ method: 'POST', body: input });
  assert.equal((await call({ allowed: () => false })).records.length, 0);
  await assert.rejects(
    call({ method: 'PATCH', id: made.id, user: manager, allowed: () => false, body: {} }),
    /not found/,
  );
});
