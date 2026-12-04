import test from 'node:test';
import assert from 'node:assert/strict';
import { createApprovalWorkflows } from '../approval-workflows.js';

const users = [
  { id: 'director', name: 'Director', role: 'director', active: true },
  { id: 'manager', name: 'Manager', role: 'project_manager', active: true },
  { id: 'accountant', name: 'Accountant', role: 'accountant', active: true },
];
const setup = async () => {
  const memory = { users: structuredClone(users), projects: [{ id: 'project', name: 'Project' }] };
  const prior = process.env.COMMERCE_EPHEMERAL;
  process.env.COMMERCE_EPHEMERAL = 'true';
  const service = await createApprovalWorkflows({ pool: null, memory });
  if (prior === undefined) delete process.env.COMMERCE_EPHEMERAL;
  else process.env.COMMERCE_EPHEMERAL = prior;
  return { memory, service };
};
const workflow = {
  name: 'Expense control',
  entity_type: 'expenses',
  project_id: 'project',
  min_amount: 1000,
  max_amount: 10000,
  active: true,
  steps: [
    { role: 'project_manager', label: 'Manager review', deadline_hours: 24 },
    { role: 'director', label: 'Director approval', deadline_hours: 48 },
  ],
};

test('sequential workflow snapshots its version and requires the current reviewer role', async () => {
  const { service } = await setup();
  const saved = await service.handle({
    path: '/api/approval-workflows',
    method: 'POST',
    body: workflow,
    user: users[0],
  });
  const instance = await service.start({
    entity_type: 'expenses',
    entity_id: 'expense-1',
    project_id: 'project',
    amount: 2500,
    submitted_by: 'accountant',
  });
  assert.equal(instance.workflow_id, saved.id);
  assert.equal(instance.workflow_version, 1);
  await assert.rejects(
    service.review({
      entity_type: 'expenses',
      entity_id: 'expense-1',
      project_id: 'project',
      user: users[2],
      decision: 'Approved',
    }),
    (error) => error.status === 403 && /Manager review/.test(error.message),
  );
  const first = await service.review({
    entity_type: 'expenses',
    entity_id: 'expense-1',
    project_id: 'project',
    user: users[1],
    decision: 'Approved',
    note: 'Checked',
  });
  assert.equal(first.final, false);
  assert.equal(first.next_step.role, 'director');
  const decorated = await service.decorate(
    [{ id: 'expense-1', project_id: 'project', status: 'Pending' }],
    users[0],
  );
  assert.equal(decorated[0].approval_flow.step, 2);
  assert.equal(decorated[0].approval_flow.history.length, 1);
  assert.equal(decorated[0].approval_flow.can_review, true);
  const final = await service.review({
    entity_type: 'expenses',
    entity_id: 'expense-1',
    project_id: 'project',
    user: users[0],
    decision: 'Approved',
  });
  assert.deepEqual(final, { final: true, status: 'Approved', next_step: null });
});

test('delegation is time/project scoped and rejection requires a reason', async () => {
  const { service } = await setup();
  await service.handle({
    path: '/api/approval-workflows',
    method: 'POST',
    body: { ...workflow, steps: [workflow.steps[0]] },
    user: users[0],
  });
  await service.handle({
    path: '/api/approval-workflows/delegations',
    method: 'POST',
    body: {
      role: 'project_manager',
      project_id: 'project',
      delegate_user_id: 'accountant',
      starts_at: new Date(Date.now() - 3600000).toISOString(),
      ends_at: new Date(Date.now() + 3600000).toISOString(),
    },
    user: users[0],
  });
  await service.start({
    entity_type: 'expenses',
    entity_id: 'expense-2',
    project_id: 'project',
    amount: 4000,
    submitted_by: 'manager',
  });
  await assert.rejects(
    service.review({
      entity_type: 'expenses',
      entity_id: 'expense-2',
      project_id: 'project',
      user: users[2],
      decision: 'Rejected',
      note: '',
    }),
    /rejection reason/,
  );
  const result = await service.review({
    entity_type: 'expenses',
    entity_id: 'expense-2',
    project_id: 'project',
    user: users[2],
    decision: 'Rejected',
    note: 'Missing receipt',
  });
  assert.equal(result.status, 'Rejected');
});

test('active rules cannot overlap and revisions do not alter captured instances', async () => {
  const { service } = await setup();
  const first = await service.handle({
    path: '/api/approval-workflows',
    method: 'POST',
    body: workflow,
    user: users[0],
  });
  await assert.rejects(
    service.handle({
      path: '/api/approval-workflows',
      method: 'POST',
      body: { ...workflow, name: 'Overlap', min_amount: 5000 },
      user: users[0],
    }),
    (error) => error.status === 409,
  );
  const instance = await service.start({
    entity_type: 'expenses',
    entity_id: 'expense-3',
    project_id: 'project',
    amount: 6000,
  });
  const revised = await service.handle({
    path: '/api/approval-workflows/' + first.id,
    method: 'PATCH',
    body: {
      action: 'revise',
      ...workflow,
      active: true,
      steps: [{ role: 'director', label: 'Director only', deadline_hours: 12 }],
    },
    user: users[0],
  });
  assert.equal(revised.version, 2);
  assert.equal(instance.steps[0].role, 'project_manager');
});
