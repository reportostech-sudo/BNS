import { canIssueStore } from './store-issue-requests.js';
import { randomUUID } from 'node:crypto';
import { can } from './access.js';
const fail = (message, status = 400) => {
  throw Object.assign(Error(message), { status });
};
export async function issueDemandStock({ body, user, allowed, rows, insert, update, db }) {
  if (!canIssueStore(user)) fail('Stock issue permission required', 403);
  const request = (await rows('procurement_requests', db)).find((r) => r.id === body.request_id);
  if (!request || !allowed(request.project_id)) fail('Material request not found', 404);
  if (request.status !== 'Approved') fail('Approve the material demand before issuing stock', 409);
  if (db) await db.query('SELECT id FROM materials WHERE id=$1 FOR UPDATE', [body.material_id]);
  const material = (await rows('materials', db)).find(
    (m) => m.id === body.material_id && m.project_id === request.project_id,
  );
  if (!material) fail('Choose material from the same project');
  if (String(material.unit).trim().toLowerCase() !== String(request.unit).trim().toLowerCase())
    fail('Stock and request units must match; convert units before issuing');
  const quantity = Number(body.quantity);
  if (!Number.isFinite(quantity) || quantity <= 0) fail('Enter a positive quantity');
  const transactions = await rows('material_transactions', db),
    prior = transactions
      .filter((t) => t.request_id === request.id && t.type === 'Issue')
      .reduce((n, t) => n + Number(t.quantity), 0);
  if (prior + quantity > Number(request.approved_quantity ?? request.quantity) + 0.000001)
    fail('Issue exceeds the approved demand balance', 409);
  const effects = {
    Receipt: 1,
    Issue: -1,
    Return: 1,
    'Transfer in': 1,
    'Transfer out': -1,
    'Adjustment +': 1,
    'Adjustment -': -1,
  };
  const stock = transactions
    .filter((t) => t.material_id === material.id)
    .reduce(
      (n, t) => n + (effects[t.type] || 0) * Number(t.quantity),
      Number(material.opening_stock ?? material.stock ?? 0),
    );
  if (quantity > stock) fail('Insufficient stock. Receive goods or transfer stock first', 409);
  const reference = String(body.reference || '').trim();
  if (!reference || reference.length > 100) fail('Enter an issue slip reference');
  if (
    transactions.some(
      (t) =>
        t.project_id === request.project_id &&
        t.reference.toLowerCase() === reference.toLowerCase(),
    )
  )
    fail('Issue slip already exists', 409);
  const date = String(body.transaction_date || '');
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !Number.isFinite(Date.parse(date)) ||
    new Date(date).toISOString().slice(0, 10) !== date
  )
    fail('Enter a valid issue date');
  const recipient = String(body.recipient || '').trim();
  if (!recipient || recipient.length > 200) fail('Enter the receiving person or work team');
  const lastRate =
    transactions
      .filter((t) => t.material_id === material.id && t.type === 'Receipt')
      .sort((a, b) => String(b.transaction_date).localeCompare(String(a.transaction_date)))[0]
      ?.unit_rate || 0;
  const row = {
    id: randomUUID(),
    project_id: request.project_id,
    material_id: material.id,
    request_id: request.id,
    type: 'Issue',
    custody_tracked: true,
    transaction_date: date,
    quantity,
    unit_rate: Number(lastRate),
    reference,
    party: recipient,
    destination: request.work_reference || request.purpose || '',
    remarks: `Demand ${request.request_no} · ${request.item_description}`,
    created_by: user.id,
    created_by_name: user.name,
    created_at: new Date().toISOString(),
  };
  await insert('material_transactions', row, db);
  await update('materials', material.id, { stock: stock - quantity }, db);
  return row;
}
