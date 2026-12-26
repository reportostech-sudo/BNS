import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMaterialUse } from '../public/material-use-ui.js';
test('site use UI separates quantities, legacy openings and safe role controls', async () => {
  const root = {
    isConnected: true,
    innerHTML: '',
    querySelector: () => ({ addEventListener() {} }),
    querySelectorAll: () => [],
  };
  await loadMaterialUse({
    root,
    projects: [{ id: 'p', name: 'Site' }],
    api: async () => ({
      enabled: true,
      can_record: false,
      can_return: false,
      legacy_returns: 1,
      issues: [
        {
          id: 'i',
          tracked: false,
          reference: 'ISS-1',
          material_name: '<cement>',
          party: 'Team',
          issued: 100,
          held: 100,
        },
      ],
      events: ['Consumed', 'Waste', 'Returned'].map((type) => ({
        id: type,
        issue_id: 'i',
        type,
        status: 'Pending',
        can_review: true,
      })),
      history: [],
      packages: [],
    }),
  });
  assert.match(root.innerHTML, /not reconciled/);
  assert.match(root.innerHTML, /&lt;cement&gt;/);
  assert.match(root.innerHTML, /without deducting store stock a second time/);
  assert.doesNotMatch(root.innerHTML, /data-use-issue=|data-use-baseline=/);
  for (const type of ['Consumed', 'Waste', 'Returned']) {
    assert(root.innerHTML.includes(`data-use-action="approve:${type}"`));
    assert(root.innerHTML.includes(`data-use-action="reject:${type}"`));
  }
});
test('site use UI does not retain inaccessible project data', async () => {
  const root = { isConnected: true, innerHTML: '' };
  await loadMaterialUse({
    root,
    projects: [{ id: 'p', name: 'Site' }],
    api: async () => {
      throw Error('Project not found');
    },
  });
  assert.match(root.innerHTML, /Project not found/);
});
