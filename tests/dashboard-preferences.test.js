import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDashboardPreferences } from '../dashboard-preferences.js';
import { normalizeDashboardLayout, moveDashboardWidget } from '../public/dashboard-layout.js';

test('dashboard preferences persist per user and reject stale/concurrent saves', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'nirman-dashboard-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const service = await createDashboardPreferences({ root, ephemeral: false });
  const initial = await service.get('first');
  assert.equal(initial.version, 0);
  const widgets = moveDashboardWidget(initial.widgets, 'attention', 'summary');
  widgets.find((widget) => widget.id === 'expenses').visible = false;
  widgets[0].width = 'half';
  const results = await Promise.allSettled([
    service.save('first', { version: 0, widgets }),
    service.save('first', { version: 0, widgets }),
  ]);
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(results.find((result) => result.status === 'rejected').reason.status, 409);
  const restarted = await createDashboardPreferences({ root, ephemeral: false });
  const saved = await restarted.get('first');
  assert.equal(saved.widgets[0].id, 'attention');
  assert.equal(saved.widgets[0].width, 'half');
  assert.equal(saved.widgets.find((widget) => widget.id === 'expenses').visible, false);
  assert.equal((await restarted.get('second')).version, 0);
  assert((await restarted.get('second')).widgets.every((widget) => widget.visible));
  const reset = await restarted.save('first', { version: saved.version, widgets: [] });
  assert.equal(reset.widgets[0].id, 'summary');
  assert(reset.widgets.every((widget) => widget.visible));
});

test('dashboard layout accepts only known, unique sections with valid sizes and visibility', async () => {
  const service = await createDashboardPreferences({ ephemeral: true });
  for (const widgets of [
    null,
    {},
    [{ id: 'unknown', visible: true, width: 'full' }],
    [{ id: 'summary', visible: 'yes', width: 'full' }],
    [{ id: 'summary', visible: true, width: 'giant' }],
    [
      { id: 'summary', visible: true, width: 'full' },
      { id: 'summary', visible: true, width: 'full' },
    ],
  ])
    await assert.rejects(
      service.save('user', { version: 0, widgets }),
      (error) => error.status === 400,
    );
  await assert.rejects(service.save('user', { widgets: [] }), (error) => error.status === 400);
  assert.equal((await service.get('user')).version, 0);
  assert.equal(
    normalizeDashboardLayout([{ id: 'attention', visible: false, width: 'full' }])[0].id,
    'attention',
  );
});
