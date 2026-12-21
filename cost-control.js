import { randomUUID, createHash } from 'node:crypto';
import { can } from './access.js';
const fail = (message, status = 400) => {
  throw Object.assign(Error(message), { status });
};
const cents = (v) => Math.round(Number(v || 0) * 100),
  money = (n) => (n / 100).toFixed(2);
export const sourceHash = (s) =>
  createHash('sha256')
    .update(JSON.stringify([s.type, s.id, money(cents(s.amount)), s.eligible !== false]))
    .digest('hex');
export function buildCommercialPosition({
  purchaseOrders = [],
  goodsReceipts = [],
  bills = [],
  subcontractOrders = [],
  subcontractClaims = [],
  variations = [],
  payments = [],
  labourPayments = [],
  reviewedCost = 0,
  baseBudget = null,
  estimateToComplete = null,
}) {
  const postedBills = bills.filter((row) => row.type === 'Purchase' && row.status === 'Posted');
  const purchase_commitments = purchaseOrders
    .filter((row) => row.status !== 'Cancelled')
    .map((row) => {
      const effectiveQuantity = Math.max(
        0,
        Number(row.quantity) - Number(row.cancelled_quantity || 0),
      );
      const ordered = Math.round(
        effectiveQuantity * Number(row.unit_rate) * 100 * (1 + Number(row.tax_rate || 0) / 100),
      );
      const acceptedQuantity = goodsReceipts
        .filter((receipt) => receipt.purchase_order_id === row.id)
        .reduce((sum, receipt) => sum + Number(receipt.accepted_quantity || 0), 0);
      const received = Math.min(
        ordered,
        Math.round(
          acceptedQuantity * Number(row.unit_rate) * 100 * (1 + Number(row.tax_rate || 0) / 100),
        ),
      );
      const invoiced = postedBills
        .filter((bill) => bill.purchase_order_id === row.id)
        .reduce((sum, bill) => sum + cents(bill.total), 0);
      return {
        id: row.id,
        reference: row.po_no,
        supplier: row.supplier_name,
        ordered: money(ordered),
        invoiced: money(invoiced),
        open_commitment: money(Math.max(0, ordered - invoiced)),
        received_not_invoiced: money(Math.max(0, received - invoiced)),
      };
    });
  const approvedClaims = subcontractClaims.filter((row) => row.status === 'Approved');
  const subcontract_commitments = subcontractOrders
    .filter((row) => row.status !== 'Cancelled')
    .map((row) => {
      const certified = approvedClaims
        .filter((claim) => claim.subcontract_order_id === row.id)
        .reduce((sum, claim) => sum + cents(claim.gross_amount), 0);
      return {
        id: row.id,
        reference: row.work_order_no,
        supplier: row.subcontractor_name,
        ordered: money(cents(row.contract_value)),
        certified: money(certified),
        open_commitment: money(Math.max(0, cents(row.contract_value) - certified)),
      };
    });
  const poOpen = purchase_commitments.reduce((sum, row) => sum + cents(row.open_commitment), 0);
  const subcontractOpen = subcontract_commitments.reduce(
    (sum, row) => sum + cents(row.open_commitment),
    0,
  );
  const accrual = purchase_commitments.reduce(
    (sum, row) => sum + cents(row.received_not_invoiced),
    0,
  );
  const approvedChanges = variations
    .filter((row) => row.status === 'Approved')
    .reduce((sum, row) => sum + cents(row.cost_impact), 0);
  const budget = baseBudget == null ? null : cents(baseBudget);
  const currentBudget = budget == null ? null : budget + approvedChanges;
  const actual = cents(reviewedCost);
  const remaining = estimateToComplete == null ? null : cents(estimateToComplete);
  const forecast = remaining == null ? null : actual + remaining;
  const open = poOpen + subcontractOpen;
  const cashPaid =
    payments
      .filter((row) => row.status === 'Posted' && row.direction === 'Paid')
      .reduce((sum, row) => sum + cents(row.amount), 0) +
    labourPayments
      .filter((row) => row.status === 'Recorded')
      .reduce((sum, row) => sum + cents(row.amount), 0);
  return {
    purchase_commitments,
    subcontract_commitments,
    summary: {
      base_budget: budget == null ? null : money(budget),
      approved_changes: money(approvedChanges),
      current_budget: currentBudget == null ? null : money(currentBudget),
      reviewed_actual_cost: money(actual),
      purchase_commitments: money(poOpen),
      subcontract_commitments: money(subcontractOpen),
      open_commitments: money(open),
      received_not_invoiced: money(accrual),
      estimate_to_complete: remaining == null ? null : money(remaining),
      uncommitted_forecast_allowance:
        remaining == null ? null : money(Math.max(0, remaining - open)),
      forecast_at_completion: forecast == null ? null : money(forecast),
      forecast_variance:
        currentBudget == null || forecast == null ? null : money(currentBudget - forecast),
      cash_paid: money(cashPaid),
    },
  };
}
function amount(v, label) {
  if (
    (typeof v !== 'string' && typeof v !== 'number') ||
    !/^\d+(\.\d{1,2})?$/.test(String(v)) ||
    !Number.isSafeInteger(cents(v)) ||
    cents(v) > 99999999999999
  )
    fail('Enter a non-negative amount with at most two decimals for ' + label);
  return money(cents(v));
}
export function buildCostControl({
  sources = [],
  bills = [],
  decisions = [],
  legacy = [],
  plans = [],
}) {
  const posted = bills.filter((b) => b.type === 'Purchase' && b.status === 'Posted'),
    billMap = new Map(posted.map((b) => [b.id, b]));
  const used = new Map(),
    rows = sources.map((s) => {
      const old = legacy.find((l) => l.type === s.type && l.source_id === s.id),
        decision = decisions.find((d) => d.source_type === s.type && d.source_id === s.id),
        automatic =
          old &&
          billMap.has(old.bill_id) &&
          cents(billMap.get(old.bill_id).total) === cents(s.amount),
        allocations = automatic
          ? [{ bill_id: old.bill_id, amount: s.amount }]
          : decision?.allocations || [];
      let valid =
        automatic ||
        (!!decision &&
          decision.source_hash === sourceHash(s) &&
          cents(decision.additional_cost) +
            cents(decision.excluded_cost) +
            allocations.reduce((n, a) => n + cents(a.amount), 0) ===
            cents(s.amount));
      valid =
        valid &&
        s.eligible !== false &&
        allocations.every((a) => billMap.has(a.bill_id) && cents(a.amount) > 0) &&
        new Set(allocations.map((a) => a.bill_id)).size === allocations.length;
      if (valid)
        for (const a of allocations)
          used.set(a.bill_id, (used.get(a.bill_id) || 0) + cents(a.amount));
      return {
        ...s,
        hash: sourceHash(s),
        decision,
        automatic,
        allocations,
        valid,
        state:
          s.eligible === false
            ? 'Awaiting verification'
            : valid
              ? 'Reviewed'
              : decision || old
                ? 'Needs review again'
                : 'Unreviewed',
        additional_cost: automatic ? '0.00' : decision?.additional_cost || '0.00',
      };
    });
  const over = new Set(
    [...used].filter(([id, n]) => n > cents(billMap.get(id).total)).map(([id]) => id),
  );
  for (const row of rows)
    if (row.valid && row.allocations.some((a) => over.has(a.bill_id))) {
      row.valid = false;
      row.state = 'Bill allocation conflict';
    }
  const orphaned = decisions.filter(
    (d) => !sources.some((s) => s.type === d.source_type && s.id === d.source_id),
  );
  const purchase = posted.reduce((n, b) => n + cents(b.total), 0),
    additional = rows.filter((r) => r.valid).reduce((n, r) => n + cents(r.additional_cost), 0),
    latest = [...plans].sort((a, b) => b.version - a.version)[0] || null;
  return {
    sources: rows,
    bills: posted.map((b) => ({ ...b, allocated_to_sources: money(used.get(b.id) || 0) })),
    plans: [...plans].sort((a, b) => b.version - a.version),
    orphaned_decisions: orphaned.map((d) => ({
      type: d.source_type,
      id: d.source_id,
      version: d.version,
    })),
    summary: {
      posted_purchase_cost: money(purchase),
      reviewed_additional_cost: money(additional),
      reviewed_cost: money(purchase + additional),
      unreviewed_count: rows.filter((r) => !r.valid).length,
      orphaned_count: orphaned.length,
      bill_conflicts: over.size,
      review_complete: rows.every((r) => r.valid) && !orphaned.length,
      cost_budget: latest?.cost_budget ?? null,
      remaining_estimate: latest?.remaining_estimate ?? null,
      forecast: latest ? money(purchase + additional + cents(latest.remaining_estimate)) : null,
      forecast_variance: latest
        ? money(
            cents(latest.cost_budget) - purchase - additional - cents(latest.remaining_estimate),
          )
        : null,
      plan_version: latest?.version || 0,
    },
  };
}
export function createCostControl({ pool, memory, labour }) {
  memory.cost_source_decisions ??= [];
  memory.cost_plan_revisions ??= [];
  memory.cost_control_events ??= [];
  let queue = Promise.resolve();
  const get = async (table, project, db) =>
    db
      ? (await db.query('SELECT * FROM ' + table + ' WHERE project_id=$1', [project])).rows
      : (memory[table] || []).filter((r) => r.project_id === project);
  const insert = async (table, row, db) => {
    if (db) {
      const keys = Object.keys(row);
      await db.query(
        'INSERT INTO ' +
          table +
          '(' +
          keys.join(',') +
          ') VALUES(' +
          keys.map((_, i) => '$' + (i + 1)).join(',') +
          ')',
        keys.map((k) =>
          ['allocations', 'snapshot'].includes(k) ? JSON.stringify(row[k]) : row[k],
        ),
      );
    } else memory[table].push(row);
  };
  async function capture(project, db) {
    const sources = [],
      add = (type, r, value, label, date, eligible = true) => {
        if (cents(value) > 0)
          sources.push({
            type,
            id: r.id,
            amount: money(cents(value)),
            label,
            date:
              date instanceof Date
                ? date.toISOString().slice(0, 10)
                : String(date || '').slice(0, 10),
            eligible,
          });
      };
    const wages = db
        ? await get('labour_attendance', project, db)
        : (await labour.auditData()).labour_attendance.filter((r) => r.project_id === project),
      workers = db
        ? await get('labour_workers', project, db)
        : (await labour.auditData()).labour_workers;
    for (const r of wages.filter((r) => r.status === 'Recorded'))
      add(
        'Labour',
        r,
        r.earned,
        (workers.find((w) => w.id === r.worker_id)?.name || 'Worker') +
          ' · ' +
          (r.work_description || ''),
        r.work_date,
        !r.verification_status || ['Legacy', 'Verified'].includes(r.verification_status),
      );
    for (const r of (await get('subcontract_claims', project, db)).filter(
      (r) => r.status === 'Approved',
    ))
      add('Subcontract', r, r.gross_amount, r.claim_no + ' · ' + r.work_description, r.period_end);
    for (const r of (await get('expenses', project, db)).filter((r) => r.status === 'Approved'))
      add('Expense', r, r.amount, r.description, r.expense_date);
    const reviews = await get('equipment_expense_reviews', project, db),
      legacy = (await get('expense_bill_links', project, db)).map((l) => ({
        type: 'Expense',
        source_id: l.expense_id,
        bill_id: l.bill_id,
      }));
    for (const [table, type, status, key, date] of [
      ['equipment_fuel_requests', 'Fuel', 'Fulfilled', 'refill_amount', 'fulfilled_date'],
      [
        'equipment_maintenance_requests',
        'Maintenance',
        'Completed',
        'actual_cost',
        'completed_date',
      ],
    ])
      for (const r of (await get(table, project, db)).filter(
        (r) => r.status === status && !r.stock_movement_id,
      )) {
        const review = reviews.find((v) => v.id === r.id && v.source_type === type.toLowerCase());
        add(
          type,
          r,
          r[key],
          r.receipt_reference || r.work_done || type,
          r[date],
          review?.operational_status === 'Verified',
        );
        if (review?.bill_id) legacy.push({ type, source_id: r.id, bill_id: review.bill_id });
      }
    const subcontractOrders = (await get('subcontract_orders', project, db)).filter(
        (o) => o.status !== 'Cancelled',
      ),
      claims = (await get('subcontract_claims', project, db)).filter(
        (c) => c.status === 'Approved',
      );
    const unclaimed = subcontractOrders.reduce(
      (n, o) =>
        n +
        Math.max(
          0,
          cents(o.contract_value) -
            claims
              .filter((c) => c.subcontract_order_id === o.id)
              .reduce((v, c) => v + cents(c.gross_amount), 0),
        ),
      0,
    );
    const result = buildCostControl({
      sources,
      bills: await get('bills', project, db),
      decisions: await get('cost_source_decisions', project, db),
      legacy,
      plans: await get('cost_plan_revisions', project, db),
    });
    result.summary.unclaimed_subcontract_value = money(unclaimed);
    const labourData = db
      ? await get('labour_payments', project, db)
      : (await labour.auditData()).labour_payments;
    result.commercial_position = buildCommercialPosition({
      purchaseOrders: await get('purchase_orders', project, db),
      goodsReceipts: await get('goods_receipts', project, db),
      bills: await get('bills', project, db),
      subcontractOrders,
      subcontractClaims: claims,
      variations: await get('variation_orders', project, db),
      payments: await get('payments', project, db),
      labourPayments: labourData || [],
      reviewedCost: result.summary.reviewed_cost,
      baseBudget: result.summary.cost_budget,
      estimateToComplete: result.summary.remaining_estimate,
    });
    return result;
  }
  async function transact(project, fn) {
    if (pool) {
      const db = await pool.connect();
      try {
        await db.query('SELECT pg_advisory_lock(hashtext($1))', ['cost-control:' + project]);
        await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
        const result = await fn(db);
        await db.query('COMMIT');
        return result;
      } catch (e) {
        await db.query('ROLLBACK');
        if (e.code === '40001') fail('Records changed during review. Refresh and retry.', 409);
        throw e;
      } finally {
        try {
          await db.query('SELECT pg_advisory_unlock(hashtext($1))', ['cost-control:' + project]);
        } finally {
          db.release();
        }
      }
    }
    let release;
    const previous = queue;
    queue = new Promise((r) => (release = r));
    await previous;
    const saved = structuredClone([
      memory.cost_source_decisions,
      memory.cost_plan_revisions,
      memory.cost_control_events,
    ]);
    try {
      return await fn();
    } catch (e) {
      [memory.cost_source_decisions, memory.cost_plan_revisions, memory.cost_control_events] =
        saved;
      throw e;
    } finally {
      release();
    }
  }
  return {
    async handle({ method, project_id, body = {}, user, allowed }) {
      if (!can(user, 'view:project_costs')) fail('Project costing visibility required', 403);
      if (!allowed(project_id)) fail('Project not found', 404);
      const projects = pool
        ? (await pool.query('SELECT id FROM projects WHERE id=$1', [project_id])).rows
        : memory.projects;
      if (!projects.some((p) => p.id === project_id)) fail('Project not found', 404);
      if (method === 'GET')
        return transact(project_id, async (db) => ({
          ...(await capture(project_id, db)),
          history: (await get('cost_control_events', project_id, db))
            .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
            .slice(0, 100),
          can_manage: can(user, 'manage:project_costs') && !!pool,
          persistent: !!pool,
        }));
      if (method !== 'POST') fail('Method not allowed', 405);
      if (!can(user, 'manage:project_costs'))
        fail('Project cost management permission required', 403);
      if (!pool && process.env.COMMERCE_EPHEMERAL !== 'true')
        fail('Project cost review requires PostgreSQL persistence', 409);
      return transact(project_id, async (db) => {
        const current = await capture(project_id, db),
          stamp = new Date().toISOString();
        let event;
        const note = String(body.note || '').trim();
        if (!note || note.length > 2000) fail('Enter a review reason of up to 2000 characters');
        if (body.action === 'plan') {
          if (Number(body.version) !== current.summary.plan_version)
            fail('Cost plan changed. Refresh and retry.', 409);
          const row = {
            id: randomUUID(),
            project_id,
            version: current.summary.plan_version + 1,
            cost_budget: amount(body.cost_budget, 'cost budget'),
            remaining_estimate: amount(body.remaining_estimate, 'remaining estimate'),
            note,
            created_by: user.id,
            created_by_name: user.name,
            created_at: stamp,
          };
          await insert('cost_plan_revisions', row, db);
          event = { action: 'Plan revised', snapshot: row };
        } else if (body.action === 'remove') {
          const old = (await get('cost_source_decisions', project_id, db)).find(
            (d) => d.source_type === body.source_type && d.source_id === body.source_id,
          );
          if (!old || old.version !== Number(body.version))
            fail('Review changed. Refresh and retry.', 409);
          if (current.sources.some((s) => s.type === old.source_type && s.id === old.source_id))
            fail('An active source must be reviewed rather than removed');
          if (db) await db.query('DELETE FROM cost_source_decisions WHERE id=$1', [old.id]);
          else
            memory.cost_source_decisions = memory.cost_source_decisions.filter(
              (r) => r.id !== old.id,
            );
          event = {
            action: 'Inactive source review removed',
            source_type: old.source_type,
            source_id: old.source_id,
            snapshot: { previous: old, note },
          };
        } else if (body.action === 'review') {
          const s = current.sources.find(
            (r) => r.type === body.source_type && r.id === body.source_id,
          );
          if (!s) fail('Cost source is no longer active', 409);
          if (!s.eligible)
            fail('Verify the attendance or equipment expense before reviewing its cost', 409);
          if (s.automatic)
            fail('Manage this source in its existing expense or equipment invoice workflow', 409);
          if (
            s.hash !== body.source_hash ||
            Number(body.version) !== Number(s.decision?.version || 0)
          )
            fail('Source or review changed. Refresh and retry.', 409);
          if (body.confirmed !== true)
            fail('Confirm that invoice evidence and duplicate sources were checked');
          if (!Array.isArray(body.allocations) || body.allocations.length > 100)
            fail('Select up to 100 bill allocations');
          const allocations = body.allocations.map((a) => ({
              bill_id: String(a.bill_id),
              amount: amount(a.amount, 'bill allocation'),
            })),
            additional = amount(body.additional_cost, 'additional cost'),
            excluded = amount(body.excluded_cost, 'excluded cost');
          if (
            new Set(allocations.map((a) => a.bill_id)).size !== allocations.length ||
            allocations.some(
              (a) => !current.bills.some((b) => b.id === a.bill_id) || cents(a.amount) <= 0,
            )
          )
            fail('Choose unique posted purchase bills from this project');
          if (
            allocations.reduce((n, a) => n + cents(a.amount), 0) +
              cents(additional) +
              cents(excluded) !==
            cents(s.amount)
          )
            fail(
              'Bill allocations, additional cost and excluded amount must equal the source total',
            );
          const row = {
            id: s.decision?.id || randomUUID(),
            project_id,
            source_type: s.type,
            source_id: s.id,
            source_hash: s.hash,
            allocations,
            additional_cost: additional,
            excluded_cost: excluded,
            note,
            version: Number(s.decision?.version || 0) + 1,
            reviewed_by: user.id,
            reviewed_by_name: user.name,
            reviewed_at: stamp,
          };
          const other = current.sources.filter(
            (r) => r.valid && !(r.type === s.type && r.id === s.id),
          );
          for (const a of allocations) {
            const used = other.reduce(
              (n, r) =>
                n +
                r.allocations
                  .filter((v) => v.bill_id === a.bill_id)
                  .reduce((k, v) => k + cents(v.amount), 0),
              0,
            );
            if (used + cents(a.amount) > cents(current.bills.find((b) => b.id === a.bill_id).total))
              fail('Bill allocation exceeds its remaining source coverage', 409);
          }
          if (s.decision) {
            if (db)
              await db.query('DELETE FROM cost_source_decisions WHERE id=$1', [s.decision.id]);
            else
              memory.cost_source_decisions = memory.cost_source_decisions.filter(
                (r) => r.id !== s.decision.id,
              );
          }
          await insert('cost_source_decisions', row, db);
          event = {
            action: 'Source reviewed',
            source_type: s.type,
            source_id: s.id,
            snapshot: { previous: s.decision || null, current: row },
          };
        } else fail('Unsupported cost control action');
        await insert(
          'cost_control_events',
          {
            id: randomUUID(),
            project_id,
            ...event,
            actor_id: user.id,
            actor_name: user.name,
            created_at: stamp,
          },
          db,
        );
        return { ok: true };
      });
    },
  };
}
