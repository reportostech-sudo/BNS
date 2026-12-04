import test from 'node:test';
import assert from 'node:assert/strict';
import { createRecordStore } from '../record-store.js';
import { publicRecord, overviewData } from '../overview-data.js';

test('pagination preserves project scope, filters before slicing and searches literal text', async () => {
  const memory = {
    expenses: [
      {
        id: 'a',
        project_id: 'p',
        expense_date: '2026-11-01',
        description: 'Cement 10%',
        amount: 10,
      },
      { id: 'b', project_id: 'p', expense_date: '2026-11-02', description: 'Steel', amount: 20 },
      {
        id: 'c',
        project_id: 'other',
        expense_date: '2026-11-02',
        description: 'Secret',
        amount: 30,
      },
    ],
  };
  const store = createRecordStore({ memory });
  const page = await store.page('expenses', { scope: new Set(['p']), limit: 1, offset: 1 });
  assert.equal(page.total, 2);
  assert.equal(page.records[0].id, 'b');
  assert.equal((await store.page('expenses', { scope: new Set(), projectId: 'other' })).total, 0);
  assert.equal((await store.page('expenses', { scope: new Set(['p']), search: '10%' })).total, 1);
  assert.equal(
    (await store.page('expenses', { from: '2026-11-02', to: '2026-11-02', scope: new Set(['p']) }))
      .total,
    1,
  );
  for (const options of [
    { limit: 201 },
    { offset: -1 },
    { from: '2026-02-30' },
    { from: '2026-11-03', to: '2026-11-01' },
  ])
    await assert.rejects(store.page('expenses', options), (error) => error.status === 400);
});

test('SQL filters bind scope and search parameters and cannot interpolate table names', async () => {
  const calls = [],
    pool = {
      query: async (sql, params) => {
        calls.push({ sql, params });
        return { rows: sql.startsWith('SELECT count') ? [{ total: '0' }] : [] };
      },
    };
  const store = createRecordStore({ pool });
  await store.page('expenses', { scope: new Set(), search: "%' OR true --", limit: 25 });
  assert(calls.every((call) => call.sql.includes('project_id=ANY($1::uuid[])')));
  assert(calls.every((call) => !call.sql.includes('OR true --')));
  await assert.rejects(store.list('expenses; DROP TABLE users'));
});

test('public registers strip private attachment paths, retry hashes and unauthorized wage values', () => {
  const user = { role: 'site_supervisor' };
  const row = publicRecord(
    'daily_reports',
    {
      attachments: [{ id: 'x', file: '/private/path' }],
      submission_hash: 'secret',
      task_snapshots: [{ attachments: [{ file: '/private/nested' }] }],
    },
    user,
  );
  assert(!JSON.stringify(row).includes('/private/'));
  assert(!JSON.stringify(row).includes('secret'));
  assert(!('daily_rate' in publicRecord('attendance', { daily_rate: 1000 }, user)));
  assert(!('budget' in publicRecord('projects', { budget: 1000 }, user)));
});

test('selective overview avoids loading unrelated services', async () => {
  const records = {
    list: async (table) => (table === 'projects' ? [{ id: 'p', progress: 0 }] : []),
  };
  const unexpected = () => {
    throw Error('Unrelated service loaded');
  };
  const result = await overviewData({
    records,
    scope: null,
    user: { role: 'director' },
    include: 'projects',
    siteResources: { data: unexpected },
    timelineService: { expenses: unexpected },
    taskService: { list: unexpected },
  });
  assert.equal(result.projects.length, 1);
  assert.deepEqual(result.tasks, []);
});
