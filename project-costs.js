import { randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { can } from './access.js';
const fail = (message, status = 400) => {
  throw Object.assign(Error(message), { status });
};
const cents = (value) => Math.round(Number(value || 0) * 100),
  money = (value) => (value / 100).toFixed(2);
export function reconcileProjectCosts({
  project_id,
  bills = [],
  payments = [],
  allocations = [],
  orders = [],
  expenses = [],
  links = [],
  equipment = [],
}) {
  const scoped = (rows) => rows.filter((r) => r.project_id === project_id),
    purchases = scoped(bills).filter((b) => b.type === 'Purchase' && b.status === 'Posted'),
    cash = scoped(payments).filter((p) => p.status === 'Posted' && p.direction === 'Paid'),
    approved = scoped(expenses).filter((e) => e.status === 'Approved');
  const billRows = purchases.map((b) => {
    const paid = allocations
      .filter(
        (a) =>
          a.bill_id === b.id &&
          cash.some((p) => p.id === a.payment_id && p.party_id === b.party_id),
      )
      .reduce((n, a) => n + cents(a.amount), 0);
    return { ...b, paid: money(paid), outstanding: money(cents(b.total) - paid) };
  });
  const validLinks = links.filter(
    (l) =>
      l.project_id === project_id &&
      approved.some(
        (e) =>
          e.id === l.expense_id &&
          cents(e.amount) === cents(purchases.find((b) => b.id === l.bill_id)?.total),
      ) &&
      purchases.some((b) => b.id === l.bill_id),
  );
  const expenseRows = approved.map((e) => {
    const link = validLinks.find((l) => l.expense_id === e.id);
    return {
      ...e,
      linked_bill_id: link?.bill_id || null,
      linked_by_name: link?.linked_by_name || '',
      stale_link: links.some((l) => l.expense_id === e.id) && !link,
      candidates: link
        ? []
        : purchases
            .filter((b) => cents(b.total) === cents(e.amount))
            .map((b) => ({ id: b.id, number: b.number, bill_date: b.bill_date, total: b.total })),
    };
  });
  const orderRows = scoped(orders)
    .filter((o) => o.status !== 'Cancelled')
    .map((o) => {
      const total = Math.round(
          Number(o.quantity) * Number(o.unit_rate) * 100 * (1 + Number(o.tax_rate || 0) / 100),
        ),
        billed = purchases
          .filter((b) => b.purchase_order_id === o.id)
          .reduce((n, b) => n + cents(b.total), 0);
      return {
        ...o,
        total: money(total),
        posted_billed: money(billed),
        remaining_commitment: money(Math.max(0, total - billed)),
        variance: money(Math.max(0, billed - total)),
      };
    });
  const equipmentRows = scoped(equipment).map((e) => {
    const bill = purchases.find((b) => b.id === e.bill_id);
    return {
      ...e,
      posted_bill: !!bill,
      match_valid: !!bill && cents(e.amount) === cents(bill.total),
    };
  });
  const sum = (rows, key) => money(rows.reduce((n, r) => n + cents(r[key]), 0));
  return {
    summary: {
      posted_purchase_bills: sum(billRows, 'total'),
      bill_settlements: sum(billRows, 'paid'),
      purchase_outstanding: sum(billRows, 'outstanding'),
      cash_paid: sum(cash, 'amount'),
      unallocated_cash: money(
        cash.reduce((n, p) => n + cents(p.amount), 0) -
          billRows.reduce((n, b) => n + cents(b.paid), 0),
      ),
      remaining_po_commitments: sum(orderRows, 'remaining_commitment'),
      unreconciled_expenses: sum(
        expenseRows.filter((e) => !e.linked_bill_id),
        'amount',
      ),
    },
    bills: billRows,
    orders: orderRows,
    expenses: expenseRows,
    equipment: equipmentRows,
  };
}
export async function createProjectCosts({ pool, memory, labour }) {
  let state = { links: [], audit: [], projects: [] },
    queue = Promise.resolve();
  const local = !pool && process.env.COMMERCE_EPHEMERAL !== 'true',
    file = new URL('./data/cost-reconciliation.json', import.meta.url);
  if (local)
    try {
      state = JSON.parse(await readFile(file, 'utf8'));
      const ids = new Map(
        (state.projects || []).map((p) => [
          p.id,
          memory.projects.find((q) => q.code === p.code)?.id || p.id,
        ]),
      );
      for (const l of state.links) l.project_id = ids.get(l.project_id) || l.project_id;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  const rows = async (table, db = pool) =>
    db ? (await db.query('SELECT * FROM ' + table)).rows : memory[table] || [];
  const links = async (db = pool) =>
    db ? (await db.query('SELECT * FROM expense_bill_links')).rows : state.links;
  const persist = async () => {
    if (!local) return;
    await mkdir(new URL('./data/', import.meta.url), { recursive: true });
    await writeFile(
      new URL('./data/cost-reconciliation.tmp', import.meta.url),
      JSON.stringify({
        ...state,
        projects: memory.projects.map((p) => ({ id: p.id, code: p.code })),
      }),
    );
    await rename(new URL('./data/cost-reconciliation.tmp', import.meta.url), file);
  };
  async function transaction(fn) {
    if (pool) {
      const db = await pool.connect();
      try {
        await db.query('BEGIN');
        await db.query('SELECT pg_advisory_xact_lock(729303)');
        const result = await fn(db);
        await db.query('COMMIT');
        return result;
      } catch (error) {
        await db.query('ROLLBACK');
        throw error;
      } finally {
        db.release();
      }
    }
    let release;
    const previous = queue;
    queue = new Promise((r) => (release = r));
    await previous;
    const snapshot = structuredClone(state);
    try {
      const result = await fn();
      await persist();
      return result;
    } catch (error) {
      state = snapshot;
      throw error;
    } finally {
      release();
    }
  }
  return {
    auditRows: () => links(),
    async handle({ method, project_id, body = {}, user, allowed }) {
      if (!can(user, 'view:commerce') || !can(user, 'view:expenses'))
        fail('Accounts and expense visibility are required', 403);
      if (!allowed(project_id) || !(await rows('projects')).some((p) => p.id === project_id))
        fail('Project not found', 404);
      if (method === 'GET') {
        const scope = (rs) => rs.filter((r) => r.project_id === project_id),
          billData = scope(await rows('bills')),
          paymentData = scope(await rows('payments')),
          billIds = new Set(billData.map((b) => b.id)),
          reviews = scope(await rows('equipment_expense_reviews')),
          equipment = [];
        for (const [table, kind, status, key] of [
          ['equipment_fuel_requests', 'Fuel', 'Fulfilled', 'refill_amount'],
          ['equipment_maintenance_requests', 'Maintenance', 'Completed', 'actual_cost'],
        ])
          for (const source of scope(await rows(table)).filter((r) => r.status === status)) {
            const review = reviews.find(
              (r) => r.id === source.id && r.source_type === kind.toLowerCase(),
            );
            equipment.push({
              id: source.id,
              project_id,
              kind,
              reference: source.receipt_reference || source.id,
              amount: source[key] || 0,
              bill_id: review?.bill_id || null,
              review_status: review?.operational_status || 'Pending',
            });
          }
        const result = reconcileProjectCosts({
          project_id,
          bills: billData,
          payments: paymentData,
          allocations: (await rows('payment_allocations')).filter((a) => billIds.has(a.bill_id)),
          orders: can(user, 'view:resource_costs') ? scope(await rows('purchase_orders')) : [],
          expenses: scope(await rows('expenses')),
          links: await links(),
          equipment,
        });
        result.can_view_cost_control = can(user, 'view:project_costs');
        result.can_link = can(user, 'post:bills');
        result.can_view_commitments = can(user, 'view:resource_costs');
        if (!result.can_view_commitments) result.summary.remaining_po_commitments = null;
        if (can(user, 'view:labour') && can(user, 'view:labour_pay')) {
          const data = await labour.handle({
            path: '/api/labour',
            method: 'GET',
            user,
            allowed: (id) => id === project_id,
          });
          const earned = data.attendance
              .filter((a) => a.status === 'Recorded')
              .reduce((n, a) => n + cents(a.earned), 0),
            paid = data.payments
              .filter((p) => p.status === 'Recorded')
              .reduce((n, p) => n + cents(p.amount), 0);
          result.labour = {
            earned: money(earned),
            paid: money(paid),
            balance: money(earned - paid),
          };
        }
        return result;
      }
      if (!['POST', 'DELETE'].includes(method)) fail('Method not allowed', 405);
      if (!can(user, 'post:bills'))
        fail('Bill posting permission is required to reconcile expenses', 403);
      return transaction(async (db) => {
        const expense = (await rows('expenses', db)).find(
          (e) => e.id === body.expense_id && e.project_id === project_id,
        );
        if (!expense) fail('Expense not found', 404);
        let bill;
        if (method === 'POST') {
          if (body.confirmed !== true)
            fail('Confirm that this expense and bill represent the same transaction');
          bill = (await rows('bills', db)).find(
            (b) =>
              b.id === body.bill_id &&
              b.project_id === project_id &&
              b.type === 'Purchase' &&
              b.status === 'Posted',
          );
          if (!bill || expense.status !== 'Approved')
            fail('Match an approved expense to a posted purchase bill');
          if (cents(expense.amount) !== cents(bill.total))
            fail('Expense and bill totals must match exactly');
          if ((await links(db)).some((l) => l.bill_id === bill.id && l.expense_id !== expense.id))
            fail('This bill is already matched to another expense', 409);
        }
        const existing = (await links(db)).find((l) => l.expense_id === expense.id);
        if (existing) {
          if (db) await db.query('DELETE FROM expense_bill_links WHERE id=$1', [existing.id]);
          else state.links = state.links.filter((l) => l.id !== existing.id);
        }
        const link = bill
          ? {
              id: randomUUID(),
              project_id,
              expense_id: expense.id,
              bill_id: bill.id,
              linked_by: user.id,
              linked_by_name: user.name,
              linked_at: new Date().toISOString(),
            }
          : null;
        if (link) {
          if (db) {
            const keys = Object.keys(link);
            await db.query(
              `INSERT INTO expense_bill_links(${keys.join(',')}) VALUES(${keys.map((_, i) => '$' + (i + 1)).join(',')})`,
              Object.values(link),
            );
          } else state.links.push(link);
        }
        const action = bill ? 'cost:expense_matched' : 'cost:expense_unmatched';
        if (db)
          await db.query(
            'INSERT INTO audit_log(user_id,action,entity,entity_id) VALUES($1,$2,$3,$4)',
            [user.id, action, 'expenses', expense.id],
          );
        else
          state.audit.push({
            action,
            expense_id: expense.id,
            bill_id: bill?.id || null,
            previous_bill_id: existing?.bill_id || null,
            actor: user.name,
            at: new Date().toISOString(),
          });
        return { ok: true };
      });
    },
  };
}
