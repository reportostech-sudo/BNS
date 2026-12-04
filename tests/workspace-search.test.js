import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorkspaceSearch } from '../workspace-search.js';

const memory = {
  projects: [
    { id: 'p', name: 'River site', code: 'RV' },
    { id: 'other', name: 'Hidden site', code: 'SECRET' },
  ],
  tasks: [
    {
      id: 't',
      project_id: 'p',
      title: 'Find concrete task',
      description: 'Slab inspection',
      status: 'To do',
    },
    { id: 'hidden', project_id: 'other', title: 'Find SECRET task' },
  ],
  daily_reports: [
    {
      id: 'r',
      project_id: 'p',
      activity: 'Find daily report',
      notes: 'PRIVATE NOTES',
      status: 'Pending',
    },
  ],
  labour_workers: [
    {
      id: 'w',
      project_id: 'p',
      name: 'Find worker',
      code: 'W1',
      trade: 'Mason',
      daily_rate: 999999,
      phone: 'PRIVATE PHONE',
    },
  ],
  equipment: [
    {
      id: 'e',
      project_id: 'p',
      name: 'Find machine',
      assigned_user_id: 'driver',
      rental_rate: 99999,
    },
    { id: 'no', project_id: 'p', name: 'Find other machine', assigned_user_id: 'other-driver' },
  ],
  materials: [{ id: 'm', project_id: 'p', name: 'Find cement', unit: 'bag' }],
  project_documents: [
    {
      id: 'd',
      project_id: 'p',
      title: 'Find drawing',
      category: 'Drawing',
      versions: [{ file: 'PRIVATE PATH' }],
    },
  ],
  parties: [{ id: 'party', name: 'Find supplier' }],
  bills: [
    {
      id: 'b',
      project_id: 'p',
      party_id: 'party',
      number: 'INV-123',
      type: 'Purchase',
      status: 'Posted',
      total: 999999,
    },
  ],
  expenses: [{ id: 'x', project_id: 'p', description: 'Find expense', amount: 99999 }],
};

test('global search scopes every category and strips financial fields, private paths and contacts', async () => {
  const search = createWorkspaceSearch({ memory });
  const result = await search({
    user: { id: 'admin', role: 'director' },
    scope: new Set(['p']),
    q: 'Find',
  });
  assert(result.results.some((item) => item.type === 'bills'));
  assert(result.results.every((item) => item.project_id === 'p'));
  assert(!JSON.stringify(result).includes('SECRET'));
  assert(!JSON.stringify(result).includes('PRIVATE'));
  assert(!JSON.stringify(result).includes('99999'));
  const limited = await search({
    user: { role: 'director' },
    scope: new Set(['p']),
    q: 'find',
    limit: 1,
  });
  assert.equal(limited.results.length, 1);
  assert(limited.has_more);
});

test('search respects explicit permissions and equipment assignment restrictions', async () => {
  const search = createWorkspaceSearch({ memory });
  const supervisor = await search({
    user: { role: 'site_supervisor' },
    scope: new Set(['p']),
    q: 'find',
  });
  assert(!supervisor.types.some((type) => ['bills', 'expenses'].includes(type.id)));
  assert(
    (
      await search({
        user: { role: 'project_manager', permissions: [] },
        scope: new Set(['p']),
        q: 'find',
      })
    ).results.length === 0,
  );
  const driver = await search({
    user: { id: 'driver', role: 'driver' },
    scope: new Set(),
    q: 'find',
  });
  assert.deepEqual(
    driver.results.map((item) => item.id),
    ['e'],
  );
  assert.deepEqual(
    (
      await search({
        user: { id: 'driver', role: 'driver' },
        scope: new Set(),
        q: 'find',
        projectId: 'other',
      })
    ).results,
    [],
  );
});

test('search validates input and binds literal SQL searches and authorization filters', async () => {
  const calls = [];
  const search = createWorkspaceSearch({
    pool: {
      query: async (sql, params) => {
        calls.push({ sql, params });
        return { rows: [] };
      },
    },
    memory: {},
  });
  await search({ user: { role: 'director' }, scope: new Set(), q: "%' OR true --", type: 'tasks' });
  assert.equal(calls.length, 1);
  assert(calls[0].sql.includes('t.project_id=ANY($1::uuid[])'));
  assert(!calls[0].sql.includes('OR true --'));
  assert(calls[0].params.some((value) => typeof value === 'string' && value.includes('\\%')));
  await assert.rejects(
    search({ user: { role: 'director' }, q: 'x'.repeat(101) }),
    (error) => error.status === 400,
  );
  await assert.rejects(
    search({ user: { role: 'director' }, q: 'task', type: 'users;DROP' }),
    (error) => error.status === 400,
  );
  assert.deepEqual((await search({ user: { role: 'director' }, q: '' })).results, []);
});
