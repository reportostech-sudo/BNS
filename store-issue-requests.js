import { canReviewSubmission } from './public/review-access.js';
import { randomUUID } from 'node:crypto';
import { can } from './access.js';
import { nextMaterialRequestNumber } from './material-request-number.js';
import { storeUnits, materialUnits } from './material-use.js';
const fail = (message, status = 400) => {
  throw Object.assign(Error(message), { status });
};
const text = (v, label, max = 1000) => {
  if (typeof v !== 'string' || !v.trim() || v.length > max) fail('Enter ' + label);
  return v.trim();
};
const day = (v) => {
  if (
    typeof v !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(v) ||
    !Number.isFinite(Date.parse(v)) ||
    new Date(v).toISOString().slice(0, 10) !== v
  )
    fail('Choose a valid date');
  return v;
};
export const canRequestStore = (user) =>
  can(user, 'request:stock_use') ||
  (['director', 'project_manager', 'site_supervisor'].includes(user.role) &&
    can(user, 'create:procurement'));
export const canIssueStore = (user) =>
  can(user, 'issue:stock_use') ||
  (['director', 'storekeeper'].includes(user.role) && can(user, 'create:materials'));
export async function storeRequestAction({ id, body, user, allowed, rows, insert, update, db }) {
  if (!id) {
    if (!canRequestStore(user)) fail('Site stock request permission required', 403);
    const material = (await rows('materials', db)).find(
      (m) => m.id === body.material_id && allowed(m.project_id),
    );
    if (!material) fail('Stock item not found', 404);
    const date = day(body.request_date),
      required = day(body.required_date);
    if (required < date) fail('Required date cannot precede request date');
    const stageId = body.milestone_id;
    const stage =
      stageId && stageId !== 'general'
        ? (await rows('project_milestones', db)).find(
            (m) => m.id === stageId && m.project_id === material.project_id,
          )
        : null;
    if (stageId && stageId !== 'general' && !stage)
      fail('Choose a work stage from the stock item’s project');
    const units = materialUnits(body.quantity);
    if (!units) fail('Enter a positive quantity');
    const project = (await rows('projects', db)).find((p) => p.id === material.project_id),
      requests = await rows('store_issue_requests', db);
    const request_no = nextMaterialRequestNumber(
      project,
      date,
      requests.map((r) => ({ ...r, request_no: r.request_no.replace(/^SR-/, 'MR-') })),
    ).replace(/^MR-/, 'SR-');
    const row = {
      id: randomUUID(),
      project_id: material.project_id,
      material_id: material.id,
      milestone_id: stage?.id || null,
      stage_title: stage?.title || (stageId === 'general' ? 'General site work' : ''),
      request_no,
      request_date: date,
      required_date: required,
      quantity: units / 1e6,
      purpose: text(body.purpose, 'work location / activity'),
      recipient: text(body.recipient, 'receiving team / responsible person', 200),
      status: 'Pending',
      requested_by: user.id,
      requested_by_name: user.name,
      created_at: new Date().toISOString(),
      decision_note: '',
    };
    await insert('store_issue_requests', row, db);
    return row;
  }
  const request = (await rows('store_issue_requests', db)).find(
    (r) => r.id === id && allowed(r.project_id),
  );
  if (!request) fail('Site stock request not found', 404);
  if (!['Pending', 'Partially issued'].includes(request.status))
    fail('This stock request is already closed', 409);
  const note = String(body.note || '')
    .trim()
    .slice(0, 1000);
  if (body.action === 'cancel' || body.action === 'reject') {
    if (
      body.action === 'cancel'
        ? request.requested_by !== user.id && user.role !== 'director'
        : !canIssueStore(user)
    )
      fail('Request review permission required', 403);
    if (!note) fail('Enter a reason');
    const changes = {
      status: body.action === 'cancel' ? 'Cancelled' : 'Rejected',
      decision_note: note,
      decided_by_name: user.name,
      decided_at: new Date().toISOString(),
    };
    await update('store_issue_requests', id, changes, db);
    return { ...request, ...changes };
  }
  if (body.action !== 'issue') fail('Choose a valid store request action');
  if (!canIssueStore(user)) fail('Storekeeper issue permission required', 403);
  if (user.role !== 'director' && !canReviewSubmission(user, request.requested_by))
    fail('A different storekeeper must issue the requested material', 403);
  if (db) await db.query('SELECT id FROM materials WHERE id=$1 FOR UPDATE', [request.material_id]);
  const material = (await rows('materials', db)).find(
    (m) => m.id === request.material_id && m.project_id === request.project_id,
  );
  if (!material) fail('Stock item not found', 404);
  const transactions = await rows('material_transactions', db),
    previous = transactions
      .filter((t) => t.store_request_id === id && t.type === 'Issue')
      .reduce((n, t) => n + materialUnits(t.quantity), 0),
    units = materialUnits(body.quantity);
  if (!units || units > materialUnits(request.quantity) - previous)
    fail('Issue exceeds the requested balance', 409);
  const stock = storeUnits(material, transactions);
  if (units > stock) fail('Insufficient store stock. Receive or transfer material first', 409);
  const date = day(body.transaction_date);
  if (date < day(request.request_date)) fail('Issue date cannot precede request date');
  const reference = text(body.reference, 'issue slip number', 100);
  if (
    transactions.some(
      (t) =>
        t.project_id === request.project_id &&
        t.reference.toLowerCase() === reference.toLowerCase(),
    )
  )
    fail('Issue slip already exists', 409);
  const rate =
    transactions
      .filter((t) => t.material_id === material.id && t.type === 'Receipt')
      .sort((a, b) => String(b.transaction_date).localeCompare(String(a.transaction_date)))[0]
      ?.unit_rate || 0;
  const movement = {
    id: randomUUID(),
    project_id: request.project_id,
    material_id: material.id,
    store_request_id: id,
    type: 'Issue',
    custody_tracked: true,
    transaction_date: date,
    quantity: units / 1e6,
    unit_rate: Number(rate),
    reference,
    party: request.recipient,
    destination: request.purpose,
    remarks:
      request.request_no +
      ' · Requested by ' +
      request.requested_by_name +
      (note ? ' · ' + note : ''),
    created_by: user.id,
    created_by_name: user.name,
    created_at: new Date().toISOString(),
  };
  await insert('material_transactions', movement, db);
  await update('materials', material.id, { stock: (stock - units) / 1e6 }, db);
  const changes = {
    status: previous + units === materialUnits(request.quantity) ? 'Issued' : 'Partially issued',
    decision_note: note,
    decided_by_name: user.name,
    decided_at: new Date().toISOString(),
  };
  await update('store_issue_requests', id, changes, db);
  return { request: { ...request, ...changes }, movement };
}
