import pg from '../postgres.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { attendanceSnapshot, lineIsCurrent, payrollPayable, createPayroll } from '../payroll.js';
const attendance = [
  {
    id: 'a',
    worker_id: 'w',
    work_date: '2026-10-23',
    earned: '1000.00',
    verification_version: 2,
    verification_status: 'Verified',
    status: 'Recorded',
  },
  {
    id: 'pending',
    worker_id: 'w',
    work_date: '2026-10-24',
    earned: '5000.00',
    verification_status: 'Pending',
    status: 'Recorded',
  },
  {
    id: 'future',
    worker_id: 'w',
    work_date: '2026-11-01',
    earned: '2000.00',
    verification_status: 'Verified',
    status: 'Recorded',
  },
];
const line = {
  id: 'l',
  worker_id: 'w',
  earned: '1000.00',
  attendance_snapshot: [attendanceSnapshot(attendance[0])],
};
test('payroll snapshots compare values regardless of PostgreSQL JSONB key order and detect changes', () => {
  const s = line.attendance_snapshot[0];
  const reordered = {
    verification_version: s.verification_version,
    earned: s.earned,
    work_date: s.work_date,
    worker_id: s.worker_id,
    id: s.id,
  };
  assert(lineIsCurrent({ ...line, attendance_snapshot: [reordered] }, attendance));
  assert(
    !lineIsCurrent(
      line,
      attendance.map((a) => (a.id === 'a' ? { ...a, verification_status: 'Returned' } : a)),
    ),
  );
  assert(
    !lineIsCurrent(
      line,
      attendance.map((a) => (a.id === 'a' ? { ...a, earned: '1001.00' } : a)),
    ),
  );
});
test('payroll payment cap accounts for advances, partial payments, voids, pending attendance and period end', () => {
  const payments = [
    { worker_id: 'w', amount: '100.00', status: 'Recorded', kind: 'Advance' },
    { worker_id: 'w', payroll_line_id: 'l', amount: '400.00', status: 'Recorded' },
    { worker_id: 'w', payroll_line_id: 'l', amount: '9999.00', status: 'Voided' },
  ];
  const r = payrollPayable(line, attendance, payments, '2026-10-31');
  assert.equal(r.payable, '500.00');
  assert.equal(r.batch_remaining, '600.00');
  assert.equal(r.eligible_earned, '1000.00');
  assert.equal(r.all_payments, '500.00');
  assert.equal(
    payrollPayable(
      line,
      attendance,
      [...payments, { worker_id: 'w', amount: '800.00', status: 'Recorded' }],
      '2026-10-31',
    ).payable,
    '0.00',
  );
});
test('payroll endpoints require wage visibility and project scope, and cannot silently use nonpersistent storage', async () => {
  const service = createPayroll({ pool: null }),
    call = (o) =>
      service.handle({
        method: 'GET',
        project_id: 'p',
        body: {},
        user: { role: 'director' },
        allowed: () => true,
        ...o,
      });
  await assert.rejects(call({ user: { role: 'site_supervisor' } }), (e) => e.status === 403);
  await assert.rejects(call({ allowed: () => false }), (e) => e.status === 404);
  assert.equal((await call({})).enabled, false);
  await assert.rejects(
    call({ method: 'POST', body: { action: 'prepare' } }),
    (e) => e.status === 409,
  );
});

test('SQL DATE values stay calendar-day strings rather than timezone-shifted Date objects', () => {
  const parse = pg.types.getTypeParser(1082, 'text');
  for (const day of ['2026-10-23', '2024-02-29', '2026-01-01']) {
    assert.equal(parse(day), day);
    assert.equal(typeof parse(day), 'string');
  }
});
