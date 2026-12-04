import test from 'node:test';
import assert from 'node:assert/strict';
import { createSafety } from '../safety.js';
import { removeTaskFiles } from '../task-files.js';
process.env.COMMERCE_EPHEMERAL = 'true';
const reporter = { id: 's', name: 'Supervisor', role: 'site_supervisor' },
  reviewer = { id: 'm', name: 'Manager', role: 'project_manager' };
const input = {
  project_id: 'p',
  title: 'Unprotected excavation',
  type: 'Hazard',
  location: 'Chainage 120',
  control_plan: 'Install barriers and inspect access',
  responsible_person: 'Site engineer',
  occurred_on: '2026-10-28',
  due_date: '2026-11-05',
  likelihood: 4,
  impact: 5,
};
async function setup() {
  const service = await createSafety({
    pool: null,
    memory: {
      projects: [
        { id: 'p', code: 'P' },
        { id: 'q', code: 'Q' },
      ],
      cost_codes: [{ id: 'other', project_id: 'q' }],
    },
  });
  return {
    service,
    call: (opts) =>
      service.handle({
        method: 'GET',
        body: {},
        user: reporter,
        allowed: (id) => id === 'p',
        ...opts,
      }),
  };
}
test('safety actions require mitigation before independent closure and retain rejection history', async () => {
  const { call } = await setup(),
    r = await call({ method: 'POST', body: input });
  assert.equal(r.risk_score, 20);
  assert.equal(r.status, 'Open');
  await assert.rejects(
    call({
      method: 'PATCH',
      id: r.id,
      user: reviewer,
      body: { action: 'review', status: 'Closed', note: 'Reviewed', version: 1 },
    }),
    /awaiting review/,
  );
  await call({
    method: 'PATCH',
    id: r.id,
    body: { action: 'correct', note: 'Barriers installed', version: 1 },
  });
  await assert.rejects(
    call({
      method: 'PATCH',
      id: r.id,
      user: { ...reviewer, id: 's' },
      body: { action: 'review', status: 'Closed', note: 'Verified', version: 2 },
    }),
    /different authorized/,
  );
  await call({
    method: 'PATCH',
    id: r.id,
    user: reviewer,
    body: { action: 'review', status: 'Action required', note: 'Improve access', version: 2 },
  });
  await call({
    method: 'PATCH',
    id: r.id,
    body: { action: 'correct', note: 'Access corrected', version: 3 },
  });
  const closed = await call({
    method: 'PATCH',
    id: r.id,
    user: reviewer,
    body: { action: 'review', status: 'Closed', note: 'Controls verified', version: 4 },
  });
  assert.equal(closed.status, 'Closed');
  assert.equal(closed.history.length, 5);
  assert.equal(closed.history[2].note, 'Improve access');
});
test('safety validates project scope, score, dates and evidence access', async () => {
  const { call, service } = await setup();
  await assert.rejects(call({ method: 'POST', body: { ...input, impact: 6 } }), /between 1 and 5/);
  await assert.rejects(
    call({ method: 'POST', body: { ...input, project_id: 'q' } }),
    /Project access/,
  );
  await assert.rejects(
    call({ method: 'POST', body: { ...input, occurred_on: '2099-01-01' } }),
    /future/,
  );
  await assert.rejects(call({ user: { role: 'driver' } }), /Safety access/);
  await assert.rejects(
    call({ method: 'POST', body: { ...input, cost_code_id: 'other' } }),
    /this project/,
  );
  const record = await call({
    method: 'POST',
    body: {
      ...input,
      attachments: [
        { name: 'evidence.pdf', data: Buffer.from('%PDF-1.4\nevidence').toString('base64') },
      ],
    },
  });
  try {
    assert.equal(
      (await service.file(record.attachments[0].id, reporter, () => true)).meta.type,
      'application/pdf',
    );
    await assert.rejects(
      service.file(record.attachments[0].id, reporter, () => false),
      /not found/,
    );
    assert.equal((await call({ allowed: () => false })).records.length, 0);
  } finally {
    await removeTaskFiles(record.attachments);
  }
});
