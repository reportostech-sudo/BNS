import test from 'node:test';
import assert from 'node:assert/strict';
import { createCorrespondence } from '../correspondence.js';

const project = { id: '11111111-1111-4111-8111-111111111111', name: 'Bridge Project' };
const author = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Site Engineer',
  role: 'engineer',
  permissions: ['view:correspondence', 'create:correspondence'],
};
const reviewer = {
  id: '33333333-3333-4333-8333-333333333333',
  name: 'Project Manager',
  role: 'project_manager',
  permissions: ['view:correspondence', 'review:correspondence'],
};
const documentId = '44444444-4444-4444-8444-444444444444';
const controlledDocument = () => ({
  id: documentId,
  project_id: project.id,
  title: 'Concrete mix design',
  category: 'Report',
  reference: 'MIX-35',
  version: 1,
  versions: [{ id: 'version-a', version: 1, revision_label: 'Rev A' }],
});
const memory = () => ({
  projects: [project],
  project_milestones: [],
  project_documents: [controlledDocument()],
});
const call = (service, method, body = {}, user = author, id) =>
  service.handle({ method, id, body, user, allowed: (projectId) => projectId === project.id });

test('RFI lifecycle requires independent response and retains a complete event history', async () => {
  const service = createCorrespondence({ memory: memory() });
  const draft = await call(service, 'POST', {
    project_id: project.id,
    kind: 'RFI',
    title: 'Confirm bearing detail',
    description: 'Drawing dimensions conflict.',
    priority: 'Critical',
    due_date: '2026-11-06',
    assigned_to: 'Design consultant',
    schedule_impact: true,
    delay_days: 4,
  });
  assert.equal(draft.number, 'RFI-0001');
  assert.equal(draft.status, 'Draft');
  const submitted = await call(
    service,
    'PATCH',
    { action: 'submit', revision: draft.revision },
    author,
    draft.id,
  );
  assert.equal(submitted.status, 'Submitted');
  await assert.rejects(
    call(
      service,
      'PATCH',
      { action: 'Answered', revision: submitted.revision, response: 'Use detail B.' },
      { ...author, permissions: [...author.permissions, 'review:correspondence'] },
      draft.id,
    ),
    /Independent review/,
  );
  const answered = await call(
    service,
    'PATCH',
    {
      action: 'Answered',
      revision: submitted.revision,
      response: 'Use detail B at all abutments.',
      review_note: 'Checked against revision C.',
    },
    reviewer,
    draft.id,
  );
  assert.equal(answered.status, 'Answered');
  assert.equal(answered.events.length, 3);
  await assert.rejects(
    call(service, 'PATCH', { action: 'close', revision: submitted.revision }, reviewer, draft.id),
    /changed/,
  );
  const closed = await call(
    service,
    'PATCH',
    { action: 'close', revision: answered.revision },
    reviewer,
    draft.id,
  );
  assert.equal(closed.status, 'Closed');
  assert.equal(closed.events.at(-1).action, 'close');
});

test('submittal outcomes, project scope and register exports are controlled', async () => {
  const service = createCorrespondence({ memory: memory() });
  const draft = await call(service, 'POST', {
    project_id: project.id,
    kind: 'Submittal',
    document_id: documentId,
    title: 'Concrete mix design',
    category: 'Material',
    description: 'M35 trial mix.',
    priority: 'Normal',
    due_date: '2026-11-08',
    assigned_to: 'Consultant',
  });
  assert.equal(draft.number, 'SUB-0001');
  const submitted = await call(
    service,
    'PATCH',
    { action: 'submit', revision: draft.revision },
    author,
    draft.id,
  );
  const reviewed = await call(
    service,
    'PATCH',
    {
      action: 'Approved with comments',
      revision: submitted.revision,
      response: 'Maintain water-cement ratio.',
      review_note: 'Laboratory results accepted.',
    },
    reviewer,
    draft.id,
  );
  assert.equal(reviewed.status, 'Approved with comments');
  assert.equal(reviewed.document_revision, 1);
  const listing = await call(service, 'GET', {}, reviewer);
  assert.equal(listing.records.length, 1);
  assert.equal(listing.documents[0].approval_status, 'Approved with comments');
  assert.equal(listing.documents[0].revision_label, 'Rev A');
  const pdf = await service.export('pdf', reviewer, () => true);
  const excel = await service.export('xlsx', reviewer, () => true);
  assert.equal(pdf.bytes.subarray(0, 4).toString(), '%PDF');
  assert.equal(excel.bytes.subarray(0, 2).toString(), 'PK');
  await assert.rejects(
    service.handle({ method: 'GET', user: reviewer, allowed: () => false, project_id: project.id }),
    /Project access denied/,
  );
});

test('revise and resubmit requires a newer immutable document revision', async () => {
  const state = memory(),
    service = createCorrespondence({ memory: state });
  const draft = await call(service, 'POST', {
      project_id: project.id,
      kind: 'Submittal',
      document_id: documentId,
      title: 'Foundation drawing',
      category: 'Drawing',
      priority: 'High',
      due_date: '2026-11-08',
    }),
    submitted = await call(
      service,
      'PATCH',
      { action: 'submit', revision: draft.revision },
      author,
      draft.id,
    ),
    returned = await call(
      service,
      'PATCH',
      {
        action: 'Revise and resubmit',
        revision: submitted.revision,
        response: 'Correct reinforcement lap detail.',
      },
      reviewer,
      draft.id,
    );
  assert.equal(state.project_documents[0].versions[0].approval_status, 'Revise and resubmit');
  await assert.rejects(
    call(service, 'PATCH', { action: 'resubmit', revision: returned.revision }, author, draft.id),
    /Upload a new controlled document revision/,
  );
  state.project_documents[0].version = 2;
  state.project_documents[0].versions.push({
    id: 'version-b',
    version: 2,
    revision_label: 'Rev B',
    approval_status: 'Unsubmitted',
  });
  const resubmitted = await call(
    service,
    'PATCH',
    { action: 'resubmit', revision: returned.revision },
    author,
    draft.id,
  );
  assert.equal(resubmitted.document_revision, 2);
  assert.equal(state.project_documents[0].versions[1].approval_status, 'Pending review');
  const approved = await call(
    service,
    'PATCH',
    { action: 'Approved', revision: resubmitted.revision, review_note: 'Rev B checked' },
    reviewer,
    draft.id,
  );
  assert.equal(approved.status, 'Approved');
  assert.equal(state.project_documents[0].versions[0].approval_status, 'Revise and resubmit');
  assert.equal(state.project_documents[0].versions[1].approval_status, 'Approved');
  assert.equal(state.project_documents[0].versions[1].submittal_number, 'SUB-0001');
});
