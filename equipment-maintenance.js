import { canReviewSubmission } from './public/review-access.js';
import { randomUUID } from 'node:crypto';
import { can } from './access.js';
import { validateFuelInvoice } from './fuel-invoice.js';
import { canReportInsurance, newInsuranceClaim } from './equipment-insurance.js';
import { submissionReference } from './submission-reference.js';
const fail = (message, status = 400) => {
  throw Object.assign(Error(message), { status });
};
const text = (v, label) => {
  if (typeof v !== 'string' || !v.trim() || v.length > 1500) fail('Enter ' + label);
  return v.trim();
};
const money = (v, label) => {
  if (v == null || v === '' || !Number.isFinite(Number(v)) || Number(v) < 0)
    fail('Enter a valid ' + label);
  return Math.round(Number(v) * 100) / 100;
};
const day = (v) => {
  if (
    typeof v !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(v) ||
    !Number.isFinite(Date.parse(v)) ||
    new Date(v).toISOString().slice(0, 10) !== v
  )
    fail('Enter a valid date');
  return v;
};
export async function maintenanceAction({
  method,
  id,
  body,
  user,
  allowed,
  db,
  rows,
  insert,
  patch,
}) {
  const field = ['driver', 'equipment_operator'].includes(user.role),
    submit = can(user, 'submit:equipment_logs') || can(user, 'create:equipment');
  if (method === 'POST') {
    if (!submit) fail('Maintenance request access denied', 403);
    const equipment = (await rows('equipment', db)).find((e) => e.id === body.equipment_id);
    if (
      !equipment ||
      (field ? equipment.assigned_user_id !== user.id : !allowed(equipment.project_id))
    )
      fail('Equipment not found', 404);
    if (
      !['Service', 'Repair', 'Breakdown', 'Inspection'].includes(body.maintenance_type) ||
      !['Normal', 'Urgent', 'Stopped'].includes(body.urgency)
    )
      fail('Select maintenance type and urgency');
    const row = {
      id: randomUUID(),
      equipment_id: equipment.id,
      project_id: equipment.project_id,
      request_date: day(body.request_date),
      issue: text(body.issue, 'problem / service details'),
      maintenance_type: body.maintenance_type,
      urgency: body.urgency,
      estimated_cost: money(body.estimated_cost, 'estimated cost'),
      status: 'Pending',
      requested_by: user.id,
      requested_by_name: user.name,
      created_at: new Date().toISOString(),
    };
    let claim;
    if (body.insurance_incident != null) {
      if (!canReportInsurance(user) || equipment.ownership !== 'In-house')
        fail('Insurance incidents can only be reported for company equipment', 403);
      const submission = submissionReference(body);
      if (submission) {
        const existing = (await rows('equipment_insurance_claims', db)).find(
          (record) => record.id === submission.id,
        );
        if (existing) {
          if (
            existing.reported_by !== user.id ||
            existing.submission_hash !== submission.hash ||
            !existing.maintenance_request_id
          )
            fail('This incident submission was already used', 409);
          const request = (await rows('equipment_maintenance_requests', db)).find(
            (record) => record.id === existing.maintenance_request_id,
          );
          if (!request || (!field && !allowed(request.project_id)))
            fail('Maintenance request not found', 404);
          return { id: request.id, insurance_claim_id: existing.id };
        }
      }
      const incident = { ...body.insurance_incident, description: row.issue };
      claim = {
        ...newInsuranceClaim(incident, equipment, user),
        id: submission?.id || randomUUID(),
        submission_hash: submission?.hash ?? null,
        maintenance_request_id: row.id,
      };
    }
    await insert('equipment_maintenance_requests', row, db);
    if (!claim) return row;
    await insert('equipment_insurance_claims', claim, db);
    return { ...row, insurance_claim_id: claim.id };
  }
  const request = (await rows('equipment_maintenance_requests', db)).find((r) => r.id === id),
    equipment = request && (await rows('equipment', db)).find((e) => e.id === request.equipment_id);
  const reviewing = ['Approved', 'Rejected'].includes(body.status);
  if (
    !request ||
    !equipment ||
    (field && !reviewing
      ? equipment.assigned_user_id !== user.id
      : !allowed(request.project_id) && !(field && equipment.assigned_user_id === user.id))
  )
    fail('Maintenance request not found', 404);
  let changes;
  if (reviewing) {
    if (!can(user, 'approve:equipment_logs') || !allowed(request.project_id))
      fail('Maintenance approval access denied', 403);
    if (body.status === 'Rejected' && !canReviewSubmission(user, request.requested_by))
      fail('A requester cannot reject their own maintenance request', 403);
    if (request.status !== 'Pending') fail('Only pending requests can be reviewed', 409);
    changes = {
      status: body.status,
      approved_amount:
        body.status === 'Approved' ? money(body.approved_amount, 'approved budget') : null,
      reviewed_by: user.id,
      reviewed_by_name: user.name,
      reviewed_at: new Date().toISOString(),
      rejection_reason:
        body.status === 'Rejected' ? text(body.rejection_reason, 'rejection reason') : '',
    };
  } else if (body.status === 'Completed') {
    if (!submit) fail('Maintenance completion access denied', 403);
    if (request.status !== 'Approved') fail('Approve maintenance before recording completion', 409);
    const actual = money(body.actual_cost, 'actual cost');
    if (actual > Number(request.approved_amount))
      fail(
        'Actual cost exceeds approved budget; obtain additional approval before completion',
        409,
      );
    const photo = validateFuelInvoice(body.invoice_photo);
    changes = {
      status: 'Completed',
      actual_cost: actual,
      completed_date: day(body.completed_date),
      workshop: text(body.workshop, 'workshop / mechanic'),
      work_done: text(body.work_done, 'work completed'),
      receipt_reference: text(body.receipt_reference, 'receipt reference'),
      invoice_photo: photo ? JSON.stringify(photo) : null,
      next_service_date: body.next_service_date ? day(body.next_service_date) : null,
      next_service_meter:
        body.next_service_meter == null || body.next_service_meter === ''
          ? null
          : money(body.next_service_meter, 'next service meter'),
      completed_by: user.id,
      completed_by_name: user.name,
    };
  } else fail('Unsupported maintenance action');
  await patch('equipment_maintenance_requests', id, changes, db);
  return {
    ...request,
    ...changes,
    invoice_photo:
      typeof changes.invoice_photo === 'string'
        ? JSON.parse(changes.invoice_photo)
        : changes.invoice_photo,
  };
}
