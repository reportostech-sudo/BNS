import { test } from 'node:test';
import assert from 'node:assert/strict';
import { maintenanceAction } from '../equipment-maintenance.js';
test('maintenance request requires independent approval and completion within budget', async () => {
  const tables = {
      equipment: [{ id: 'machine', project_id: 'project', assigned_user_id: 'driver' }],
      equipment_maintenance_requests: [],
    },
    driver = { id: 'driver', name: 'Driver', role: 'driver' },
    supervisor = { id: 'supervisor', name: 'Supervisor', role: 'site_supervisor' };
  const run = (user, method, body, id) =>
    maintenanceAction({
      method,
      id,
      body,
      user,
      allowed: (p) => user.id === 'supervisor' && p === 'project',
      rows: async (t) => tables[t],
      insert: async (t, r) => tables[t].push(r),
      patch: async (t, id, changes) =>
        Object.assign(
          tables[t].find((r) => r.id === id),
          changes,
        ),
    });
  const request = await run(driver, 'POST', {
    equipment_id: 'machine',
    request_date: '2026-10-27',
    issue: 'Hydraulic leak',
    maintenance_type: 'Repair',
    urgency: 'Stopped',
    estimated_cost: 10000,
  });
  assert.equal(request.status, 'Pending');
  await assert.rejects(
    () => run(driver, 'PATCH', { status: 'Approved', approved_amount: 10000 }, request.id),
    /approval access denied/,
  );
  await assert.rejects(
    () => run(driver, 'PATCH', { status: 'Completed' }, request.id),
    /Approve maintenance/,
  );
  await run(supervisor, 'PATCH', { status: 'Approved', approved_amount: 9000 }, request.id);
  const completion = {
    status: 'Completed',
    actual_cost: 8500,
    completed_date: '2026-10-27',
    workshop: 'Site workshop',
    work_done: 'Replaced hose and seals',
    receipt_reference: 'MNT-001',
    next_service_meter: 1500,
    invoice_photo: {
      name: 'repair.png',
      data: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0]).toString('base64'),
    },
  };
  await assert.rejects(
    () => run(driver, 'PATCH', { ...completion, actual_cost: 9500 }, request.id),
    /exceeds approved budget/,
  );
  const completed = await run(driver, 'PATCH', completion, request.id);
  assert.equal(completed.status, 'Completed');
  assert.equal(completed.actual_cost, 8500);
  assert.equal(completed.invoice_photo.type, 'image/png');
  assert.equal(completed.reviewed_by_name, 'Supervisor');
  await assert.rejects(() => run(driver, 'PATCH', completion, request.id), /Approve maintenance/);
  await assert.rejects(
    () => run({ ...driver, id: 'other' }, 'POST', { equipment_id: 'machine' }),
    /Equipment not found/,
  );
});
