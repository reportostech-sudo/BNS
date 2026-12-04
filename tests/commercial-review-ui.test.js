import test from 'node:test';
import assert from 'node:assert/strict';
import { controlsView } from '../public/project-controls-ui.js';

test('measurement approval actions require a known independent reviewer', () => {
  const records = {
    can_approve: true,
    measurements: [{ id: 'measurement', status: 'Pending', submitted_by: 'author' }],
    variations: [{ id: 'variation', status: 'Pending', submitted_by: 'author' }],
  };
  for (const user of [undefined, { id: 'author' }]) {
    const html = controlsView({ records, projects: [], user });
    assert.doesNotMatch(html, /data-review-measurement|data-review-variation/);
  }
  const html = controlsView({ records, projects: [], user: { id: 'reviewer' } });
  assert.match(html, /data-review-measurement="measurement:Approved"/);
  assert.doesNotMatch(
    controlsView({
      records: { ...records, can_approve: false },
      projects: [],
      user: { id: 'reviewer' },
    }),
    /data-review-measurement|data-review-variation/,
  );
});
