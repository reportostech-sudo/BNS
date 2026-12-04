import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createReports } from '../reports.js';
import { submissionReference } from '../submission-reference.js';
process.env.COMMERCE_EPHEMERAL = 'true';
const user = { id: 'user', name: 'Supervisor', role: 'site_supervisor' };
const input = {
  project_id: 'p',
  report_date: '2026-10-29',
  activity: 'Drainage work',
  workers: 3,
  weather: 'Clear',
  notes: 'Site notes',
  submission_id: randomUUID(),
};
async function setup() {
  const memory = {
    projects: [{ id: 'p', code: 'P' }],
    users: [user],
    daily_reports: [],
    tasks: [],
  };
  const service = await createReports({ pool: null, memory });
  return {
    memory,
    call: (opts) =>
      service.handle({
        path: '/api/daily_reports',
        method: 'POST',
        body: input,
        user,
        allowed: (id) => id === 'p',
        ...opts,
      }),
  };
}
test('canonical references ignore key order but detect changed payload and invalid keys', () => {
  assert.equal(
    submissionReference(input).hash,
    submissionReference(Object.fromEntries(Object.entries(input).reverse())).hash,
  );
  assert.notEqual(
    submissionReference(input).hash,
    submissionReference({ ...input, activity: 'Changed' }).hash,
  );
  assert.throws(
    () => submissionReference({ ...input, submission_id: 'invalid' }),
    /Invalid submission/,
  );
});
test('concurrent identical daily-report retries return one persisted report and one submission event', async () => {
  const { memory, call } = await setup();
  const results = await Promise.all(Array.from({ length: 4 }, () => call({})));
  assert.equal(new Set(results.map((r) => r.id)).size, 1);
  assert.equal(results.filter((r) => r.replayed).length, 3);
  assert.equal(memory.daily_reports.length, 1);
  const detail = await call({ path: '/api/daily_reports/' + results[0].id, method: 'GET' });
  assert.equal(detail.history.filter((h) => h.action === 'Submitted').length, 1);
  await assert.rejects(
    call({ body: { ...input, activity: 'Different work' } }),
    (e) => e.status === 409,
  );
});
test('failed writes do not consume reference; references remain user scoped', async () => {
  const { memory, call } = await setup();
  await assert.rejects(
    call({ body: { ...input, attachments: [{ name: 'bad.txt', data: 'YmFk' }] } }),
  );
  const made = await call({});
  assert(made.id);
  const second = await call({ user: { ...user, id: 'other', name: 'Other supervisor' } });
  assert.notEqual(second.id, made.id);
  assert.equal(memory.daily_reports.length, 2);
});
