import test from 'node:test';
import assert from 'node:assert/strict';
import { loadSystemBackups } from '../public/system-backups-ui.js';
test('data protection panel distinguishes demo archives from restore verification', async () => {
  const root = {
    isConnected: true,
    innerHTML: '',
    querySelector: () => ({}),
    querySelectorAll: () => [],
  };
  await loadSystemBackups({
    root,
    api: async () => ({
      mode: 'demo',
      can_create_local: true,
      busy: false,
      source_limit_mb: 64,
      local_backups: [],
      notes: 'Local only',
    }),
  });
  assert.match(root.innerHTML, /PostgreSQL migration pending/);
  assert.match(root.innerHTML, /not encrypted/);
  assert.match(root.innerHTML, /does not test restoration/);
  assert.match(root.innerHTML, /No local recovery archives/);
});
test('PostgreSQL mode does not offer an enabled local archive action', async () => {
  const root = {
    isConnected: true,
    innerHTML: '',
    querySelector: () => ({}),
    querySelectorAll: () => [],
  };
  await loadSystemBackups({
    root,
    api: async () => ({
      mode: 'postgresql',
      can_create_local: false,
      busy: false,
      source_limit_mb: 64,
      local_backups: [],
      notes: 'Database backup separate',
    }),
  });
  assert.match(root.innerHTML, /id="system-create-backup" disabled/);
});
test('migration audit renders structural findings and inventory without declaring restore completion', async () => {
  const { readinessHtml } = await import('../public/system-backups-ui.js');
  const html = readinessHtml({
    checked_at: '2026-10-29T00:00:00Z',
    mode: 'demo',
    status: 'Issues found',
    summary: { errors: 1, warnings: 1 },
    inventory: [{ table: 'tasks', count: 2 }],
    control_totals: { posted_cash_paid: '50.00' },
    issues: [{ severity: 'Error', table: 'tasks', record_id: 't', message: '<unsafe>' }],
  });
  assert.match(html, /&lt;unsafe&gt;/);
  assert.match(html, /Records scanned/);
  assert.match(html, /do not prove production readiness/);
});
