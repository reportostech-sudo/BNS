import { canReviewSubmission } from './public/review-access.js';
import { randomUUID } from 'node:crypto';
import { can } from './access.js';
const fail = (message, status = 400) => {
  throw Object.assign(Error(message), { status });
};
export async function reviewEquipmentExpense({
  body,
  id,
  user,
  allowed,
  rows,
  insert,
  patch,
  audit,
  db,
}) {
  const kind = body.source_type;
  if (!['fuel', 'maintenance'].includes(kind)) fail('Select fuel or maintenance');
  const source = (
    await rows(kind === 'fuel' ? 'equipment_fuel_requests' : 'equipment_maintenance_requests', db)
  ).find((r) => r.id === id);
  if (!source || !allowed(source.project_id)) fail('Expense not found', 404);
  if (source.status !== (kind === 'fuel' ? 'Fulfilled' : 'Completed'))
    fail('Complete the refill or repair first', 409);
  if (kind === 'fuel' && source.stock_movement_id)
    fail('Site drum refills are recorded in the stock ledger', 409);
  const existing = (await rows('equipment_expense_reviews', db)).find((r) => r.id === id),
    review = existing || {
      id,
      source_type: kind,
      project_id: source.project_id,
      operational_status: 'Pending',
      review_note: '',
    };
  const action = body.action;
  if (['verify', 'return'].includes(action)) {
    if (!can(user, 'approve:equipment_logs'))
      fail('Equipment verification permission required', 403);
    if (!canReviewSubmission(user, source.requested_by, source.fulfilled_by, source.completed_by))
      fail('Another person must verify this expense', 403);
    if (review.bill_id) fail('This expense is already linked to a bill', 409);
    if (review.operational_status === 'Verified') fail('This expense is already verified', 409);
    if (!String(body.note || '').trim() && action === 'return') fail('Enter the return reason');
    const changes = {
      operational_status: action === 'verify' ? 'Verified' : 'Returned',
      verified_by: user.id,
      verified_by_name: user.name,
      verified_at: new Date().toISOString(),
      review_note: String(body.note || '')
        .trim()
        .slice(0, 1000),
    };
    if (existing) await patch('equipment_expense_reviews', id, changes, db);
    else await insert('equipment_expense_reviews', { ...review, ...changes }, db);
    await audit(db, user, action + '_equipment_expense', 'equipment_expense_reviews', id);
    return { ...review, ...changes };
  }
  if (!can(user, 'view:commerce') || !can(user, 'create:bills'))
    fail('Accounts and bill creation permission required', 403);
  if (review.operational_status !== 'Verified')
    fail('A supervisor or project manager must verify this expense first', 409);
  if (review.bill_id) fail('This expense already has a linked bill', 409);
  const amount = Number(kind === 'fuel' ? source.refill_amount : source.actual_cost);
  if (!Number.isFinite(amount) || amount <= 0) fail('A positive invoice amount is required');
  if (!source.invoice_photo) fail('Attach invoice proof before linking an accounts bill');
  let bill;
  if (action === 'link') {
    bill = (await rows('bills', db)).find((r) => r.id === body.bill_id);
    if (
      !bill ||
      bill.project_id !== source.project_id ||
      bill.type !== 'Purchase' ||
      bill.status === 'Voided'
    )
      fail('Choose a purchase bill from the same project');
    if (Math.round(Number(bill.total) * 100) !== Math.round(amount * 100))
      fail('Bill total must match the recorded invoice amount');
  } else if (action === 'create') {
    const party = (await rows('parties', db)).find((r) => r.id === body.party_id);
    if (!party) fail('Select a supplier');
    const number = String(body.number || source.receipt_reference || '').trim();
    if (!number || number.length > 80) fail('Enter invoice number');
    if (
      (await rows('bills', db)).some(
        (b) =>
          b.type === 'Purchase' &&
          b.party_id === party.id &&
          b.number.toLowerCase() === number.toLowerCase(),
      )
    )
      fail('This invoice already exists; link the existing bill', 409);
    const date = String(kind === 'fuel' ? source.fulfilled_date : source.completed_date).slice(
      0,
      10,
    );
    bill = {
      id: randomUUID(),
      project_id: source.project_id,
      party_id: party.id,
      type: 'Purchase',
      number,
      bill_date: date,
      due_date: date,
      notes: `Equipment ${kind} invoice · source ${id}`,
      lines: [
        {
          description:
            kind === 'fuel'
              ? 'Fuel refill · ' + source.fulfilled_quantity + ' L'
              : source.work_done,
          quantity: '1',
          unit: 'invoice',
          rate: amount.toFixed(2),
          total: amount.toFixed(2),
        },
      ],
      subtotal: amount.toFixed(2),
      discount: '0.00',
      tax_rate: '0.00',
      tax: '0.00',
      total: amount.toFixed(2),
      status: 'Draft',
      created_by: user.id,
    };
    await insert('bills', bill, db);
  } else fail('Unsupported expense action');
  if (
    (await rows('equipment_expense_reviews', db)).some((r) => r.id !== id && r.bill_id === bill.id)
  )
    fail('This bill is already linked to another expense', 409);
  const changes = {
    bill_id: bill.id,
    accounted_by: user.id,
    accounted_by_name: user.name,
    accounted_at: new Date().toISOString(),
  };
  await patch('equipment_expense_reviews', id, changes, db);
  await audit(db, user, 'link_equipment_invoice', 'equipment_expense_reviews', id);
  return { ...review, ...changes };
}
