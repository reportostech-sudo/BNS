import test from 'node:test';
import assert from 'node:assert/strict';
import { loadSafety } from '../public/safety-ui.js';
test('safety register filters by project and excludes passed rows in open view', async () => {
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
      title: 'Excavation hazard',
      type: 'Hazard',
      risk_score: 20,
      status: 'Open',
      location: 'B1',
      responsible_person: 'Engineer',
      due_date: '2026-11-01',
      attachments: [],
    },
    { id: 'b', project_id: 'other', title: 'OTHER SECRET', status: 'Open', attachments: [] },
    { id: 'c', project_id: 'p', title: 'CLOSED HIDDEN', status: 'Closed', attachments: [] },
  ];
  await loadSafety({
    root,
    projectId: 'p',
    projects: [{ id: 'p', name: 'Project P' }],
    packages: [],
    api: async () => ({ records, can_submit: false, can_review: false }),
    enhanceDataTables: () => {},
    user: { id: 'u' },
  });
  assert.match(root.innerHTML, /Excavation hazard/);
  assert.doesNotMatch(root.innerHTML, /OTHER SECRET|CLOSED HIDDEN|id="safety-new"/);
});
test('safety register handles access errors without rendering records', async () => {
  const root = { isConnected: true, innerHTML: '' };
  await loadSafety({
    root,
    api: async () => {
      throw Error('Safety access denied');
    },
  });
  assert.match(root.innerHTML, /Safety access denied/);
});
