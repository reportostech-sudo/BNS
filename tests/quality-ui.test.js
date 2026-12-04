import test from 'node:test';
import assert from 'node:assert/strict';
import { loadQuality } from '../public/quality-ui.js';
test('quality register filters by project and excludes passed rows in open view', async () => {
  const root = {
    isConnected: true,
    innerHTML: '',
    querySelector: () => null,
    querySelectorAll: () => [],
  };
  const records = [
    {
      id: 'a',
      project_id: 'p',
      title: 'Slab check',
      type: 'Work inspection',
      status: 'Requested',
      location: 'B1',
      responsible_person: 'Engineer',
      due_date: '2026-11-01',
      attachments: [],
    },
    { id: 'b', project_id: 'other', title: 'OTHER SECRET', status: 'Requested', attachments: [] },
    { id: 'c', project_id: 'p', title: 'PASSED HIDDEN', status: 'Passed', attachments: [] },
  ];
  await loadQuality({
    root,
    projectId: 'p',
    projects: [{ id: 'p', name: 'Project P' }],
    packages: [],
    api: async () => ({ records, can_submit: false, can_review: false }),
    enhanceDataTables: () => {},
    user: { id: 'u' },
  });
  assert.match(root.innerHTML, /Slab check/);
  assert.doesNotMatch(root.innerHTML, /OTHER SECRET|PASSED HIDDEN|id="quality-new"/);
});
test('quality register handles access errors without rendering records', async () => {
  const root = { isConnected: true, innerHTML: '' };
  await loadQuality({
    root,
    api: async () => {
      throw Error('Quality access denied');
    },
  });
  assert.match(root.innerHTML, /Quality access denied/);
});
