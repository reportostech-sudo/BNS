import test from 'node:test';
import assert from 'node:assert/strict';
import { createLaboratoryTests } from '../laboratory-tests.js';

process.env.COMMERCE_EPHEMERAL = 'true';
const submitter = { id: 'm', name: 'Project Manager', role: 'project_manager' },
  reviewer = { id: 'd', name: 'Director', role: 'director' },
  png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1]).toString('base64');

async function setup() {
  const memory = {
      projects: [{ id: 'p', code: 'P' }],
      quality_inspections: [{ id: 'i', project_id: 'p', title: 'Concrete cube test' }],
    },
    service = await createLaboratoryTests({ pool: null, memory });
  return {
    service,
    call: (options) =>
      service.handle({
        method: 'GET',
        body: {},
        user: submitter,
        allowed: (project) => project === 'p',
        ...options,
      }),
  };
}

test('laboratory results derive outcome and require independent verification', async () => {
  const { call } = await setup();
  const requested = await call({
    method: 'POST',
    body: {
      inspection_id: 'i',
      sample_reference: 'CUBE-001',
      test_name: '28-day compressive strength',
      standard: 'IS 516',
      laboratory: 'Central materials laboratory',
      sample_location: 'Block A column C4',
      sampled_date: '2026-11-01',
      due_date: '2026-11-08',
      sampled_by: 'Site engineer',
    },
  });
  assert.equal(requested.status, 'Awaiting result');
  const submitted = await call({
    method: 'PATCH',
    id: requested.id,
    body: {
      action: 'submit',
      version: 1,
      tested_date: '2026-11-08',
      report_reference: 'LAB-889',
      parameters: [
        { name: 'Strength', unit: 'MPa', result: 24, minimum: 25, maximum: '' },
        { name: 'Density', unit: 'kg/m3', result: 2410, minimum: 2300, maximum: 2500 },
      ],
      attachments: [{ name: 'signed-report.png', data: png }],
    },
  });
  assert.equal(submitted.outcome, 'Fail');
  assert.equal(submitted.status, 'Pending verification');
  assert.equal('file' in submitted.attachments[0], false);
  await assert.rejects(
    call({
      method: 'PATCH',
      id: requested.id,
      body: { action: 'review', status: 'Verified', note: 'Self review', version: 2 },
    }),
    /different authorized/,
  );
  const verified = await call({
    method: 'PATCH',
    id: requested.id,
    user: reviewer,
    body: {
      action: 'review',
      status: 'Verified',
      note: 'Limits and signed report checked',
      version: 2,
    },
  });
  assert.equal(verified.status, 'Verified');
  assert.equal(verified.events.length, 3);
  await assert.rejects(
    call({
      method: 'PATCH',
      id: requested.id,
      user: reviewer,
      body: { action: 'review', status: 'Returned', note: 'Stale', version: 2 },
    }),
    /changed/,
  );
});

test('laboratory request validates scope, unique references and chronology', async () => {
  const { call } = await setup(),
    body = {
      inspection_id: 'i',
      sample_reference: 'SOIL-01',
      test_name: 'Compaction',
      standard: 'Project specification',
      laboratory: 'Site laboratory',
      sample_location: 'Chainage 1+200',
      sampled_date: '2026-11-08',
      due_date: '2026-11-07',
      sampled_by: 'QA engineer',
    };
  await assert.rejects(call({ method: 'POST', body }), /cannot precede/);
  const made = await call({ method: 'POST', body: { ...body, due_date: '2026-11-09' } });
  await assert.rejects(
    call({ method: 'POST', body: { ...body, due_date: '2026-11-09' } }),
    /already exists/,
  );
  assert.equal(made.inspection_id, 'i');
  assert.equal((await call({ allowed: () => false })).records.length, 0);
});
