import test from 'node:test';
import assert from 'node:assert/strict';
import { createLabour } from '../labour.js';
process.env.COMMERCE_EPHEMERAL = 'true';
async function setup() {
  const service = await createLabour({ memory: { projects: [{ id: 'p' }] } }),
    creator = { id: 'creator', name: 'Recorder', role: 'director' },
    checker = { id: 'checker', name: 'Project manager', role: 'project_manager' };
  const call = (o) =>
    service.handle({
      path: '/api/labour',
      method: 'GET',
      body: {},
      user: creator,
      allowed: (id) => id === 'p',
      ...o,
    });
  const worker = await call({
    path: '/api/labour/workers',
    method: 'POST',
    body: {
      project_id: 'p',
      name: 'Test worker',
      trade: 'Mason',
      daily_rate: '1000',
      standard_hours: 8,
      overtime_rate: 100,
    },
  });
  const attendance = await call({
    path: '/api/labour/attendance',
    method: 'POST',
    body: {
      worker_id: worker.id,
      work_date: '2026-10-23',
      attendance_status: 'Present',
      work_status: 'Working',
      hours: 8,
      overtime_hours: 0,
    },
  });
  const review = (o) =>
    call({
      path: '/api/labour/attendance/' + attendance.id + '/verification',
      method: 'PATCH',
      user: checker,
      body: { status: 'Verified', version: 1, note: 'Checked site attendance and work log' },
      ...o,
    });
  return { call, review, attendance, creator, checker };
}
test('attendance verification is independent, versioned and preserves recorded wage snapshots', async () => {
  const { call, review, creator, attendance } = await setup();
  const before = (await call({})).attendance[0];
  assert.equal(before.verification_status, 'Pending');
  assert.equal(before.can_verify, false);
  assert.match(before.verification_block_reason, /You recorded/);
  const reviewerView = (await call({ user: { id: 'checker', role: 'project_manager' } }))
    .attendance[0];
  assert.equal(reviewerView.can_verify, true);
  assert.equal(reviewerView.verification_block_reason, '');
  await assert.rejects(review({ user: creator }), (e) => e.status === 403);
  await review({});
  const state = await call({}),
    after = state.attendance[0];
  assert.equal(after.verification_status, 'Verified');
  assert.equal(after.earned, before.earned);
  assert.equal(after.daily_rate, before.daily_rate);
  assert.equal(after.verification_version, 2);
  assert.equal(after.verified_by_name, 'Project manager');
  assert.equal(state.reviews[0].attendance_id, attendance.id);
  assert.equal(state.reviews[0].previous_status, 'Pending');
  await assert.rejects(review({}), (e) => e.status === 409);
});
test('returning verified attendance retains history and requires correction through void/re-entry', async () => {
  const { call, review } = await setup();
  await review({});
  await assert.rejects(
    review({ body: { status: 'Returned', version: 2, note: '' } }),
    /review note/,
  );
  await review({ body: { status: 'Returned', version: 2, note: 'Site hours need correction' } });
  const state = await call({});
  assert.equal(state.attendance[0].verification_status, 'Returned');
  assert.equal(state.reviews.length, 2);
  await assert.rejects(
    review({ body: { status: 'Verified', version: 3, note: 'Trying to bypass correction' } }),
    (e) => e.status === 409,
  );
});
test('attendance review protects permission, project scope and wage visibility', async () => {
  const { call, review } = await setup();
  await assert.rejects(
    review({ user: { id: 'supervisor', name: 'Supervisor', role: 'site_supervisor' } }),
    (e) => e.status === 403,
  );
  await assert.rejects(review({ allowed: () => false }), (e) => e.status === 404);
  await review({});
  const state = await call({ user: { id: 'observer', role: 'site_supervisor' } });
  assert(!Object.hasOwn(state.attendance[0], 'earned'));
  assert(!Object.hasOwn(state.attendance[0], 'daily_rate'));
  assert.equal(state.reviews[0].reviewed_by_name, 'Project manager');
  assert(!Object.hasOwn(state.reviews[0], 'earned'));
});
