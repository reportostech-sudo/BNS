import test from 'node:test';
import assert from 'node:assert/strict';
import { auditBusinessData, createDataReadiness } from '../data-readiness.js';
import { createWriteGate } from '../write-gate.js';
import { tmpdir } from 'node:os';
const base = () => ({
  projects: [{ id: 'p', code: 'P' }],
  users: [{ id: 'u', email: 'user@example.test' }],
  project_members: [{ user_id: 'u', project_id: 'p' }],
  parties: [{ id: 'supplier' }],
  bills: [
    {
      id: 'b',
      project_id: 'p',
      party_id: 'supplier',
      type: 'Purchase',
      number: 'B1',
      status: 'Posted',
      total: 100,
    },
  ],
  payments: [
    {
      id: 'pay',
      project_id: 'p',
      party_id: 'supplier',
      direction: 'Paid',
      status: 'Posted',
      amount: 50,
    },
  ],
  payment_allocations: [{ id: 'a', bill_id: 'b', payment_id: 'pay', amount: 50 }],
});
test('migration audit checks sourcing and client certificate history relationships', () => {
  const tables = base();
  tables.projects.push({ id: 'q', code: 'Q' });
  tables.procurement_requests = [{ id: 'r', project_id: 'p' }];
  tables.procurement_rfqs = [{ id: 'rfq', project_id: 'p', request_id: 'r' }];
  tables.procurement_quotations = [{ id: 'quote', project_id: 'q', rfq_id: 'rfq' }];
  tables.procurement_sourcing_events = [{ id: 'event', project_id: 'p', rfq_id: 'missing' }];
  tables.client_progress_certificate_events = [
    { id: 'ipc-event', project_id: 'p', certificate_id: 'missing' },
  ];
  const result = auditBusinessData(tables);
  for (const id of ['quote', 'event', 'ipc-event'])
    assert(result.issues.some((issue) => issue.record_id === id && issue.severity === 'Error'));
});
test('migration audit validates the exact controlled revision behind a submittal decision', () => {
  const tables = base();
  tables.project_documents = [
    {
      id: 'document',
      project_id: 'p',
      version: 2,
      versions: [
        { version: 1, approval_status: 'Revise and resubmit' },
        { version: 2, approval_status: 'Approved' },
      ],
    },
  ];
  tables.project_correspondence = [
    {
      id: 'submittal',
      project_id: 'p',
      kind: 'Submittal',
      document_id: 'document',
      document_revision: 2,
      status: 'Approved',
    },
  ];
  assert.equal(auditBusinessData(tables).summary.errors, 0);
  tables.project_correspondence[0].status = 'Rejected';
  assert(
    auditBusinessData(tables).issues.some((issue) =>
      issue.message.includes('status differs from its controlled document revision'),
    ),
  );
  tables.project_correspondence[0].document_revision = 3;
  assert(
    auditBusinessData(tables).issues.some((issue) =>
      issue.message.includes('controlled document revision is missing'),
    ),
  );
});
test('migration audit reports inventory and control totals without treating composite memberships as missing IDs', () => {
  const tables = base();
  tables.auth_throttles = [
    { key_hash: 'hash-a', attempts: 2, expires_at: '2026-11-08T00:00:00Z' },
    { key_hash: 'hash-b', attempts: 1, expires_at: '2026-11-08T00:00:00Z' },
  ];
  const result = auditBusinessData(tables, { mode: 'postgresql' });
  assert.equal(result.summary.errors, 0);
  assert.equal(result.control_totals.posted_purchase_bills, '100.00');
  assert.equal(result.control_totals.posted_cash_paid, '50.00');
  assert(result.inventory.some((i) => i.table === 'users' && i.count === 1));
  assert.equal(result.restore_tested, false);
});
test('migration audit detects duplicate shared throttle keys', () => {
  const tables = base();
  tables.auth_throttles = [
    { key_hash: 'same', attempts: 1 },
    { key_hash: 'same', attempts: 2 },
  ];
  const result = auditBusinessData(tables);
  assert(
    result.issues.some(
      (issue) => issue.table === 'auth_throttles' && issue.message.includes('Duplicate'),
    ),
  );
});
test('migration audit finds broken links, duplicate identifiers, over-allocation and invalid stock', () => {
  const tables = base();
  tables.payment_allocations[0].amount = 150;
  tables.tasks = [
    { id: 't', project_id: 'missing' },
    { id: 't', project_id: 'p' },
  ];
  tables.labour_workers = [];
  tables.labour_attendance = [
    {
      id: 'l',
      project_id: 'p',
      worker_id: 'missing',
      status: 'Recorded',
      work_date: '2026-10-29',
      earned: 25,
    },
  ];
  tables.materials = [{ id: 'mat', project_id: 'p', stock: 0 }];
  tables.material_transactions = [
    { id: 'move', project_id: 'p', material_id: 'mat', type: 'Issue', quantity: 3 },
  ];
  const result = auditBusinessData(tables);
  assert(result.issues.some((i) => i.message.includes('Duplicate record')));
  assert(result.issues.some((i) => i.message.includes('labour_workers')));
  assert(result.issues.some((i) => i.message.includes('exceed bill')));
  assert(result.issues.some((i) => i.message.includes('stock is negative')));
});
test('historical equipment logs remain valid after equipment transfers', () => {
  const tables = base();
  tables.projects.push({ id: 'q', code: 'Q' });
  tables.equipment = [{ id: 'machine', project_id: 'q' }];
  tables.equipment_logs = [
    { id: 'log', project_id: 'p', equipment_id: 'machine', opening_meter: 10, closing_meter: 20 },
  ];
  assert.equal(auditBusinessData(tables, { mode: 'postgresql' }).summary.errors, 0);
});
test('live collector includes private labour rows and missing evidence checks without disclosing passwords', async () => {
  const memory = {
    ...base(),
    staff: [{ id: 'staff', project_id: 'p' }],
    daily_reports: [
      {
        id: 'r',
        project_id: 'p',
        attachments: [{ file: '00000000-0000-4000-8000-000000000000.jpg', size: 10 }],
      },
    ],
  };
  memory.users[0].password_hash = 'SECRET_HASH';
  const get = { handle: async () => ({ records: [] }) };
  const service = createDataReadiness({
    memory,
    root: tmpdir(),
    gate: createWriteGate(),
    labour: {
      auditData: async () => ({
        labour_workers: [],
        labour_attendance: [
          { id: 'orphan', project_id: 'p', worker_id: 'absent', earned: 30, status: 'Recorded' },
        ],
        labour_payments: [],
      }),
    },
    reports: { auditEvents: () => [] },
    quality: get,
    safety: get,
    workPackages: { auditRows: () => [] },
    projectCosts: { auditRows: () => [] },
  });
  const result = await service.run({ role: 'director' });
  assert(result.issues.some((i) => i.message.includes('evidence file')));
  assert(result.issues.some((i) => i.table === 'staff' && i.severity === 'Warning'));
  assert(!JSON.stringify(result).includes('SECRET_HASH'));
  assert.equal(result.control_totals.recorded_labour_earned, '30.00');
});

test('dashboard layouts use their account identity in backup and migration audits', () => {
  const tables = base();
  tables.user_dashboard_layouts = [{ user_id: 'u', version: 1, widgets: [] }];
  assert.equal(auditBusinessData(tables, { mode: 'postgresql' }).summary.errors, 0);
  tables.user_dashboard_layouts.push({ user_id: 'missing', version: 1, widgets: [] });
  assert(
    auditBusinessData(tables, { mode: 'postgresql' }).issues.some(
      (issue) =>
        issue.table === 'user_dashboard_layouts' && issue.message.includes('Missing users link'),
    ),
  );
});
