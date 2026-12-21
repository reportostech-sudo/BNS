import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { decorateApprovalReminders, createApprovalReminders } from '../approval-reminders.js';
import { notificationKey } from '../public/notifications-ui.js';
import { createAttention } from '../attention.js';

test('approval reminders respect exact thresholds, unknown times, and daily unread cycles', () => {
  const now = Date.parse('2026-11-03T12:00:00Z'),
    policy = { remind_after_hours: 24, escalate_after_hours: 72 };
  const item = (hours) => ({
    id: String(hours),
    title: 'Review report',
    kind: 'report',
    review_required: true,
    created_at: new Date(now - hours * 3600000).toISOString(),
  });
  const items = decorateApprovalReminders(
    [
      item(23),
      item(24),
      item(72),
      { id: 'legacy', review_required: true, created_at: null },
      { id: 'task', kind: 'task' },
    ],
    policy,
    now,
  );
  assert.equal(items.find((item) => item.id === '23').reminder_stage, 'pending');
  assert.equal(items.find((item) => item.id === '24').reminder_stage, 'reminder');
  assert.equal(items[0].reminder_stage, 'escalated');
  assert.equal(items.find((item) => item.id === 'legacy').waiting_hours, null);
  assert.equal(items.find((item) => item.id === 'legacy').reminder_stage, 'pending');
  assert.equal(items.find((item) => item.id === 'task').reminder_stage, undefined);
  const first = decorateApprovalReminders([item(100)], policy, now)[0];
  const tomorrow = decorateApprovalReminders([item(100)], policy, now + 86400000)[0];
  assert.notEqual(notificationKey(first), notificationKey(tomorrow));
  assert.equal(notificationKey(first), notificationKey({ ...first }));
});

test('only directors can configure reminder policy and settings persist across restarts', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'nirman-reminders-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const service = await createApprovalReminders({ memory: {}, root, ephemeral: false });
  assert.deepEqual(await service.settings(), { remind_after_hours: 24, escalate_after_hours: 72 });
  await assert.rejects(
    service.save({ role: 'project_manager' }, { remind_after_hours: 1, escalate_after_hours: 2 }),
    (error) => error.status === 403,
  );
  for (const values of [
    { remind_after_hours: 0, escalate_after_hours: 2 },
    { remind_after_hours: 24, escalate_after_hours: 24 },
    { remind_after_hours: '24', escalate_after_hours: 72 },
  ])
    await assert.rejects(
      service.save({ role: 'director' }, values),
      (error) => error.status === 400,
    );
  await service.save(
    { id: 'admin', role: 'director' },
    { remind_after_hours: 8, escalate_after_hours: 48 },
  );
  const restarted = await createApprovalReminders({ memory: {}, root, ephemeral: false });
  assert.deepEqual(await restarted.settings(), { remind_after_hours: 8, escalate_after_hours: 48 });
});

test('local attendance and quality reviews use their live services and independent reviewer permissions', async () => {
  const quality = {
    handle: async () => ({
      records: [
        {
          id: 'quality',
          project_id: 'p',
          title: 'Concrete test',
          status: 'Requested',
          requested_by: 'other',
          responsible_person: 'Engineer',
          due_date: '2026-12-01',
          created_at: '2026-11-01T00:00:00Z',
        },
      ],
    }),
  };
  const labour = {
    auditData: async () => ({
      labour_attendance: [
        {
          id: 'attendance',
          project_id: 'p',
          work_date: '2026-11-01',
          status: 'Recorded',
          verification_status: 'Pending',
          created_by: 'other',
          created_at: '2026-11-01T00:00:00Z',
        },
      ],
    }),
  };
  const attention = createAttention({
    memory: {},
    records: { list: async () => [{ id: 'p', name: 'Test site' }] },
    quality,
    labour,
  });
  const items = await attention({ id: 'manager', role: 'project_manager' }, new Set(['p']));
  assert(items.find((item) => item.id === 'quality').review_required);
  assert(items.find((item) => item.id === 'attendance').review_required);
  const observer = await attention(
    { id: 'observer', role: 'engineer', permissions: ['view:quality'] },
    new Set(['p']),
  );
  assert.equal(observer.find((item) => item.id === 'quality').review_required, false);
  assert(!observer.some((item) => item.id === 'attendance'));
});

test('commercial review notifications enforce scope, independence and value permission', async () => {
  const memory = {};
  for (const [table, field] of [
    ['work_measurements', 'reference'],
    ['variation_orders', 'variation_no'],
    ['subcontract_claims', 'claim_no'],
  ])
    memory[table] = ['p', 'other'].map((project_id) => ({
      id: table + project_id,
      project_id,
      [field]: 'REF-1',
      status: 'Pending',
      submitted_by: 'author',
      submitted_at: '2026-11-01T00:00:00Z',
    }));
  const attention = createAttention({
    memory,
    records: { list: async () => [{ id: 'p', name: 'Site' }] },
  });
  const user = { id: 'reviewer', role: 'engineer', permissions: ['approve:measurements'] };
  const limited = await attention(user, new Set(['p']));
  assert.equal(limited.length, 2);
  assert(
    limited.every(
      (item) =>
        item.projectId === 'p' && item.review_required && item.target === 'Project controls',
    ),
  );
  user.permissions.push('view:project_values');
  assert.equal((await attention(user, new Set(['p']))).length, 3);
  assert.equal((await attention({ ...user, id: 'author' }, new Set(['p']))).length, 0);
});

test('pending client IPC appears only for an independent certificate reviewer', async () => {
  const memory = {
    client_progress_certificates: [
      {
        id: 'ipc',
        project_id: 'p',
        certificate_no: 'IPC-001',
        status: 'Pending',
        submitted_by: 'preparer',
        submitted_at: '2026-11-01T00:00:00Z',
      },
    ],
  };
  const attention = createAttention({
    memory,
    records: { list: async () => [{ id: 'p', name: 'Test site' }] },
  });
  const reviewer = await attention(
    {
      id: 'accountant',
      role: 'accountant',
      permissions: ['approve:client_certificates'],
    },
    new Set(['p']),
  );
  assert.equal(reviewer.find((item) => item.id === 'ipc').target, 'Project controls');
  assert.equal(reviewer.find((item) => item.id === 'ipc').review_required, true);
  const preparer = await attention(
    {
      id: 'preparer',
      role: 'accountant',
      permissions: ['approve:client_certificates'],
    },
    new Set(['p']),
  );
  assert(!preparer.some((item) => item.id === 'ipc'));
});

test('pending physical count notification opens the material count register for another reviewer', async () => {
  const memory = {
    material_stock_counts: [
      {
        id: 'count',
        project_id: 'p',
        count_no: 'PC-001',
        variance_quantity: -2,
        status: 'Pending',
        submitted_by: 'storekeeper',
        submitted_at: '2026-11-08T00:00:00Z',
      },
    ],
  };
  const attention = createAttention({
    memory,
    records: { list: async () => [{ id: 'p', name: 'Test site' }] },
  });
  const reviewer = await attention({ id: 'manager', role: 'project_manager' }, new Set(['p']));
  const item = reviewer.find((row) => row.id === 'count');
  assert.equal(item.target, 'Materials');
  assert.equal(item.kind, 'stock-count');
  assert.equal(item.review_required, true);
  assert.match(item.detail, /variance -2/);
  const author = await attention({ id: 'storekeeper', role: 'project_manager' }, new Set(['p']));
  assert(!author.some((row) => row.id === 'count'));
});

test('site material alerts identify each pending record an independent reviewer can act on', async () => {
  const pending = ['Consumed', 'Waste', 'Returned'].map((type) => ({
    id: type,
    type,
    project_id: 'p',
    status: 'Pending',
    reference: 'USE-' + type,
    note: 'Site record',
    created_by: 'author',
  }));
  const attention = createAttention({
    memory: {
      material_use_events: [
        ...pending,
        { ...pending[0], id: 'own', created_by: 'reviewer' },
        { ...pending[1], id: 'approved', status: 'Approved' },
        { ...pending[2], id: 'external', project_id: 'other' },
      ],
    },
    records: { list: async () => [{ id: 'p', name: 'Site' }] },
  });
  const scope = new Set(['p']);
  const items = await attention({ id: 'reviewer', role: 'project_manager' }, scope);
  assert.deepEqual(
    items.map((item) => item.title),
    [
      'Material consumption awaiting review',
      'Material waste awaiting review',
      'Material return awaiting review',
    ],
  );
  assert(
    items.every(
      (item) =>
        item.kind === 'material-use' &&
        item.review_required &&
        item.target === 'Materials' &&
        item.detail.includes('USE-' + item.id),
    ),
  );
  assert.deepEqual(await attention({ id: 'storekeeper', role: 'storekeeper' }, scope), []);
});
