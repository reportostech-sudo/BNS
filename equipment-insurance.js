import { kathmanduToday } from './public/ui-utils.js';
import { can } from './access.js';

export const insuranceFieldUser = (user) => ['driver', 'equipment_operator'].includes(user.role);
export const canManageInsurance = (user) =>
  !insuranceFieldUser(user) &&
  (can(user, 'create:equipment') || can(user, 'approve:equipment_logs'));
export const canReportInsurance = (user) =>
  canManageInsurance(user) || can(user, 'submit:equipment_logs');

function fail(message) {
  throw Object.assign(Error(message), { status: 400 });
}

function claimText(value = '', label, limit, required = false) {
  if (typeof value !== 'string' || value.trim().length > limit || (required && !value.trim()))
    fail('Enter a valid ' + label);
  return value.trim();
}

function claimDate(value, label, min, max) {
  if (value == null || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    fail('Enter a valid ' + label);
  const date = new Date(value);
  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value ||
    value < min ||
    (max && value > max)
  )
    fail('Enter a valid ' + label);
  return value;
}

function claimAmount(value, label) {
  if (value == null || value === '') return null;
  if (!['string', 'number'].includes(typeof value) || !/^\d{1,12}(\.\d{1,2})?$/.test(value))
    fail('Enter a valid ' + label);
  return Number(value);
}

export function newInsuranceClaim(body, equipment, user) {
  if (!['Accident', 'Damage', 'Theft', 'Other'].includes(body.incident_type))
    fail('Select an incident type');
  const today = kathmanduToday();
  const incidentDate = claimDate(body.incident_date, 'incident date', '0001-01-01', today);
  if (!incidentDate) fail('Enter the incident date');
  return {
    project_id: equipment.project_id ?? null,
    equipment_id: equipment.id,
    equipment_name: equipment.name,
    registration: equipment.registration,
    incident_date: incidentDate,
    incident_type: body.incident_type,
    incident_location: claimText(body.incident_location, 'incident location', 250, true),
    description: claimText(body.description, 'incident description', 3000, true),
    reported_by: user.id,
    reported_by_name: user.name,
    created_at: new Date().toISOString(),
    insurer: equipment.insurer || '',
    policy_number: equipment.insurance_policy || '',
    document_references: claimText(body.document_references, 'document references', 2000),
    filing_deadline: claimDate(body.filing_deadline, 'filing deadline', incidentDate),
    follow_up_date: today,
    owner_name: '',
    status: 'To file',
    claim_number: '',
    submitted_date: null,
    claimed_amount: null,
    settlement_amount: null,
    settled_date: null,
    activity: { updates: [] },
    version: 1,
  };
}

export function insuranceClaimUpdate(body, current, user) {
  const values = { ...current, ...body };
  const { status } = values;
  const closed = ['Settled', 'Rejected', 'Not claimed'].includes(status);
  const filed = ['Submitted', 'Under review', 'Approved', 'Settled', 'Rejected'].includes(status);
  if (!filed && !['To file', 'Not claimed'].includes(status)) fail('Select a claim status');
  const today = kathmanduToday();
  const closedWithoutPayment = status === 'Rejected' || status === 'Not claimed';
  const note = claimText(
    body.note,
    'update note',
    2000,
    closedWithoutPayment && status !== current.status,
  );
  const incidentDate = current.incident_date;
  const submittedDate = claimDate(values.submitted_date, 'submission date', incidentDate, today);
  const claimNumber = claimText(values.claim_number, 'insurer claim number', 150);
  if (filed && !submittedDate) fail('Enter the submission date');
  const followUpDate = closed
    ? null
    : claimDate(values.follow_up_date, 'next follow-up date', incidentDate);
  if (!closed && !followUpDate) fail('Enter the next follow-up date');
  const settledDate =
    status === 'Settled'
      ? claimDate(values.settled_date, 'settlement date', submittedDate, today)
      : null;
  const settlementAmount =
    status === 'Settled' ? claimAmount(values.settlement_amount, 'settlement amount') : null;
  if (status === 'Settled' && (!settledDate || settlementAmount === null))
    fail('Enter the settlement date and amount');
  return {
    status,
    insurer: claimText(values.insurer, 'insurer', 200, filed),
    policy_number: claimText(values.policy_number, 'policy number', 150),
    claim_number: filed ? claimNumber : '',
    submitted_date: filed ? submittedDate : null,
    filing_deadline: claimDate(values.filing_deadline, 'filing deadline', incidentDate),
    follow_up_date: followUpDate,
    owner_name: claimText(values.owner_name, 'claim owner', 150, !closed),
    document_references: claimText(values.document_references, 'document references', 2000),
    claimed_amount: claimAmount(values.claimed_amount, 'claim amount'),
    settled_date: settledDate,
    settlement_amount: settlementAmount,
    activity: {
      updates: [
        ...current.activity.updates,
        { status, note, updated_at: new Date().toISOString(), updated_by_name: user.name },
      ],
    },
    version: current.version + 1,
  };
}

export function insuranceClaimForUser(row, user) {
  const { submission_hash, ...claim } = row;
  if (canManageInsurance(user)) return { ...claim, can_manage: true };
  const { activity, policy_number, claim_number, claimed_amount, settlement_amount, ...summary } =
    claim;
  return summary;
}
