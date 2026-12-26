import { workStageCatalogue } from './work-stage-catalogue.js';
import { canReviewSubmission } from './public/review-access.js';
import { storeRequestAction, canRequestStore, canIssueStore } from './store-issue-requests.js';
import { nextMaterialRequestNumber } from './material-request-number.js';
import { nextRfqNumber } from './rfq-number.js';
import { issueDemandStock } from './material-demand.js';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { can } from './access.js';
const fail = (message, status = 400) => {
  throw Object.assign(Error(message), { status });
};
const text = (v, label, max = 1000) => {
  if (typeof v !== 'string' || !v.trim() || v.trim().length > max) fail('Enter a valid ' + label);
  return v.trim();
};
const optional = (v, max = 2000) =>
  String(v || '')
    .trim()
    .slice(0, max);
const number = (v, label, min = 0) => {
  const n = Number(v);
  if (v == null || v === '' || !Number.isFinite(n) || n < min) fail('Enter a valid ' + label);
  return n;
};
const day = (v) => {
  if (
    typeof v !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(v) ||
    new Date(v).toISOString().slice(0, 10) !== v
  )
    fail('Enter a valid date');
  return v;
};
export async function createProcurement({ pool, memory, siteResources }) {
  for (const key of [
    'procurement_requests',
    'purchase_orders',
    'goods_receipts',
    'material_transactions',
    'parties',
    'store_issue_requests',
    'procurement_rfqs',
    'procurement_quotations',
    'procurement_sourcing_events',
  ])
    memory[key] ??= [];
  let queue = Promise.resolve();
  const local = !pool && process.env.COMMERCE_EPHEMERAL !== 'true';
  if (local)
    try {
      const saved = JSON.parse(
          await readFile(new URL('./data/procurement.json', import.meta.url), 'utf8'),
        ),
        map = new Map();
      for (const p of saved.projects || []) {
        const current = memory.projects.find((x) => x.code === p.code);
        if (current) map.set(p.id, current.id);
      }
      for (const key of [
        'procurement_requests',
        'purchase_orders',
        'goods_receipts',
        'store_issue_requests',
        'procurement_rfqs',
        'procurement_quotations',
        'procurement_sourcing_events',
      ])
        if (saved[key]) {
          memory[key] = saved[key];
          for (const row of memory[key]) row.project_id = map.get(row.project_id) || row.project_id;
        }
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
  for (const request of memory.procurement_requests) {
    if (request.status === 'Pending') request.status = 'Pending Verification';
    if (request.status === 'Approved') {
      request.verified_quantity ??= request.quantity;
      request.approved_quantity ??= request.quantity;
    }
  }
  const tables = {
    store_issue_requests: 'store_issue_requests',
    parties: 'parties',
    projects: 'projects',
    project_milestones: 'project_milestones',
    materials: 'materials',
    material_transactions: 'material_transactions',
    procurement_requests: 'procurement_requests',
    purchase_orders: 'purchase_orders',
    goods_receipts: 'goods_receipts',
    bills: 'bills',
    payments: 'payments',
    payment_allocations: 'payment_allocations',
    procurement_rfqs: 'procurement_rfqs',
    procurement_quotations: 'procurement_quotations',
    procurement_sourcing_events: 'procurement_sourcing_events',
  };
  const rows = async (kind, db = pool) =>
    db
      ? (await db.query('SELECT * FROM ' + tables[kind])).rows.map((r) => {
          for (const k of [
            'start_date',
            'end_date',
            'request_date',
            'required_date',
            'po_date',
            'delivery_date',
            'receipt_date',
            'expected_delivery_date',
            'issue_date',
            'quotation_due_date',
            'quotation_date',
          ])
            if (r[k] instanceof Date) r[k] = r[k].toISOString().slice(0, 10);
          return r;
        })
      : memory[kind] || [];
  async function savedSupplierFields(id, db) {
    const supplier = (await rows('parties', db)).find(
      (party) => party.id === id && party.type === 'Supplier',
    );
    if (!supplier) fail('Select a valid saved supplier');
    return { supplier_name: supplier.name, supplier_pan: supplier.pan || '' };
  }
  async function persist() {
    if (!local) return;
    await mkdir(new URL('./data/', import.meta.url), { recursive: true });
    await writeFile(
      new URL('./data/procurement.tmp', import.meta.url),
      JSON.stringify({
        projects: memory.projects,
        procurement_requests: memory.procurement_requests,
        purchase_orders: memory.purchase_orders,
        goods_receipts: memory.goods_receipts,
        store_issue_requests: memory.store_issue_requests,
        procurement_rfqs: memory.procurement_rfqs,
        procurement_quotations: memory.procurement_quotations,
        procurement_sourcing_events: memory.procurement_sourcing_events,
      }),
    );
    await rename(
      new URL('./data/procurement.tmp', import.meta.url),
      new URL('./data/procurement.json', import.meta.url),
    );
  }
  async function insert(kind, row, db) {
    if (db) {
      const keys = Object.keys(row);
      await db.query(
        `INSERT INTO ${tables[kind]}(${keys.join(',')}) VALUES(${keys.map((_, i) => '$' + (i + 1)).join(',')})`,
        Object.entries(row).map(([key, value]) =>
          key === 'snapshot' ? JSON.stringify(value) : value,
        ),
      );
    } else memory[kind].push(row);
  }
  async function update(kind, id, changes, db) {
    if (db) {
      const keys = Object.keys(changes);
      await db.query(
        `UPDATE ${tables[kind]} SET ${keys.map((k, i) => k + '=$' + (i + 1)).join(',')} WHERE id=$${keys.length + 1}`,
        [...Object.values(changes), id],
      );
    } else
      Object.assign(
        memory[kind].find((r) => r.id === id),
        changes,
      );
  }
  async function transaction(lock, fn) {
    if (pool) {
      const db = await pool.connect();
      try {
        await db.query('BEGIN');
        await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [lock]);
        const result = await fn(db);
        await db.query('COMMIT');
        return result;
      } catch (e) {
        await db.query('ROLLBACK');
        if (e.code === '23505')
          fail('Request, RFQ, quotation, purchase order or GRN number already exists', 409);
        throw e;
      } finally {
        db.release();
      }
    }
    let release;
    const before = queue;
    queue = new Promise((r) => (release = r));
    await before;
    const snapshot = structuredClone({
      procurement_requests: memory.procurement_requests,
      purchase_orders: memory.purchase_orders,
      goods_receipts: memory.goods_receipts,
      store_issue_requests: memory.store_issue_requests,
      procurement_rfqs: memory.procurement_rfqs,
      procurement_quotations: memory.procurement_quotations,
      procurement_sourcing_events: memory.procurement_sourcing_events,
      materials: memory.materials,
      material_transactions: memory.material_transactions,
    });
    try {
      const result = await fn();
      await persist();
      await siteResources?.persistShared();
      return result;
    } catch (e) {
      Object.assign(memory, snapshot);
      throw e;
    } finally {
      release();
    }
  }
  async function data(user, allowed, db = pool) {
    const requests = (await rows('procurement_requests', db)).filter((r) => allowed(r.project_id)),
      orders = (await rows('purchase_orders', db)).filter((r) => allowed(r.project_id)),
      receipts = (await rows('goods_receipts', db)).filter((r) => allowed(r.project_id)),
      cost = can(user, 'view:resource_costs');
    const sourcingAccess =
        cost &&
        (can(user, 'manage:sourcing') ||
          can(user, 'approve:sourcing') ||
          can(user, 'issue:purchase_orders')),
      rfqs = sourcingAccess
        ? (await rows('procurement_rfqs', db)).filter((r) => allowed(r.project_id))
        : [],
      quotations = sourcingAccess
        ? (await rows('procurement_quotations', db)).filter((r) => allowed(r.project_id))
        : [],
      sourcingEvents = sourcingAccess
        ? (await rows('procurement_sourcing_events', db)).filter((r) => allowed(r.project_id))
        : [];
    const bills = can(user, 'view:commerce')
        ? (await rows('bills', db)).filter((b) => allowed(b.project_id) && b.purchase_order_id)
        : [],
      payments = can(user, 'view:commerce') ? await rows('payments', db) : [],
      allocations = can(user, 'view:commerce') ? await rows('payment_allocations', db) : [];
    const supplierBills = bills.map((b) => {
      const settled = allocations
        .filter(
          (a) =>
            a.bill_id === b.id &&
            payments.some((p) => p.id === a.payment_id && p.status === 'Posted'),
        )
        .reduce((n, a) => n + Number(a.amount), 0);
      return {
        id: b.id,
        purchase_order_id: b.purchase_order_id,
        project_id: b.project_id,
        number: b.number,
        total: b.total,
        status: b.status,
        settled,
        outstanding: b.status === 'Posted' ? Math.max(0, Number(b.total) - settled) : null,
      };
    });
    const stockIssues = (await rows('material_transactions', db)).filter(
      (t) => t.request_id && allowed(t.project_id),
    );
    const suppliers =
      cost && (can(user, 'issue:purchase_orders') || can(user, 'manage:sourcing'))
        ? (await rows('parties', db))
            .filter((p) => p.type === 'Supplier')
            .map(({ id, name, pan }) => ({ id, name, pan }))
        : [];
    const storeRequests = (await rows('store_issue_requests', db)).filter((r) =>
        allowed(r.project_id),
      ),
      storeMovements = (await rows('material_transactions', db)).filter(
        (r) => r.store_request_id && allowed(r.project_id),
      );
    const storeStages = canRequestStore(user)
      ? (await workStageCatalogue(db, memory)).filter((stage) => allowed(stage.project_id))
      : [];
    return {
      store_requests: storeRequests,
      store_stages: storeStages,
      store_issues: storeMovements.map(({ unit_rate, ...r }) => r),
      can_request_store: canRequestStore(user),
      can_issue_store: canIssueStore(user),
      suppliers,
      supplier_bills: supplierBills,
      stock_issues: cost ? stockIssues : stockIssues.map(({ unit_rate, ...r }) => r),
      can_issue: can(user, 'create:materials'),
      requests,
      purchase_orders: cost ? orders : orders.map(({ unit_rate, tax_rate, ...r }) => r),
      goods_receipts: receipts,
      can_view_cost: cost,
      can_request: can(user, 'create:procurement'),
      can_verify: can(user, 'verify:procurement'),
      can_approve: can(user, 'approve:procurement'),
      can_order: can(user, 'issue:purchase_orders'),
      can_receive: can(user, 'receive:goods'),
      rfqs,
      quotations,
      sourcing_events: sourcingEvents,
      can_manage_sourcing: cost && can(user, 'manage:sourcing'),
      can_approve_sourcing: cost && can(user, 'approve:sourcing'),
    };
  }
  await persist();
  return {
    data,
    async handle({ path, method, body, user, allowed }) {
      if (method === 'GET' && path === '/api/procurement') return data(user, allowed);
      if (!['POST', 'PATCH'].includes(method)) fail('Method not allowed', 405);
      const parts = path.split('/'),
        kind = parts[3],
        id = parts[4];
      return transaction('site-material-stock', async (db) => {
        if (kind === 'store-requests')
          return storeRequestAction({ id, body, user, allowed, rows, insert, update, db });
        if (kind === 'stock-issues' && method === 'POST')
          return issueDemandStock({ body, user, allowed, rows, insert, update, db });
        if (kind === 'rfqs' && method === 'POST') {
          if (!can(user, 'manage:sourcing') || !can(user, 'view:resource_costs'))
            fail('Supplier sourcing access denied', 403);
          const request = (await rows('procurement_requests', db)).find(
            (row) => row.id === body.request_id,
          );
          if (!request || !allowed(request.project_id)) fail('Approved request not found', 404);
          if (request.status !== 'Approved')
            fail('RFQ requires a Head Office approved request', 409);
          if (
            (await rows('purchase_orders', db)).some(
              (order) => order.request_id === request.id && order.status !== 'Cancelled',
            )
          )
            fail('This request already has an active purchase order', 409);
          if (
            (await rows('procurement_rfqs', db)).some(
              (rfq) =>
                rfq.request_id === request.id && !['Rejected', 'Cancelled'].includes(rfq.status),
            )
          )
            fail('This request already has an active RFQ', 409);
          const issueDate = day(body.issue_date),
            dueDate = day(body.quotation_due_date);
          if (dueDate < issueDate) fail('Quotation due date cannot be before RFQ issue date');
          const minimumQuotes = number(body.minimum_quotes ?? 3, 'minimum quotations', 1);
          if (!Number.isInteger(minimumQuotes) || minimumQuotes > 5)
            fail('Minimum quotations must be a whole number between 1 and 5');
          const project = (await rows('projects', db)).find(
              (item) => item.id === request.project_id,
            ),
            existingRfqs = await rows('procurement_rfqs', db);
          if (!project) fail('Project not found', 404);
          const row = {
            id: randomUUID(),
            project_id: request.project_id,
            request_id: request.id,
            rfq_no: body.rfq_no
              ? text(body.rfq_no, 'RFQ number', 100)
              : nextRfqNumber(project, issueDate, existingRfqs),
            issue_date: issueDate,
            quotation_due_date: dueDate,
            terms: optional(body.terms),
            minimum_quotes: minimumQuotes,
            status: 'Open',
            recommended_quotation_id: null,
            recommendation_note: '',
            recommended_by: null,
            recommended_by_name: null,
            recommended_at: null,
            created_by: user.id,
            created_by_name: user.name,
            created_at: new Date().toISOString(),
            reviewed_by: null,
            reviewed_by_name: null,
            reviewed_at: null,
            review_note: '',
          };
          if (
            existingRfqs.some(
              (existing) =>
                existing.project_id === row.project_id &&
                existing.rfq_no.toLowerCase() === row.rfq_no.toLowerCase(),
            )
          )
            fail('RFQ number already exists for this project', 409);
          await insert('procurement_rfqs', row, db);
          await insert(
            'procurement_sourcing_events',
            {
              id: randomUUID(),
              project_id: row.project_id,
              rfq_id: row.id,
              action: 'RFQ opened',
              actor_id: user.id,
              actor_name: user.name,
              snapshot: row,
              created_at: row.created_at,
            },
            db,
          );
          return row;
        }
        if (kind === 'quotations' && (method === 'POST' || method === 'PATCH')) {
          if (!can(user, 'manage:sourcing') || !can(user, 'view:resource_costs'))
            fail('Supplier sourcing access denied', 403);
          const existingQuotes = await rows('procurement_quotations', db);
          const editing = method === 'PATCH',
            existing = editing ? existingQuotes.find((quote) => quote.id === id) : null;
          if (editing && (!existing || !allowed(existing.project_id)))
            fail('Supplier quotation not found', 404);
          const previous = existing ? { ...existing } : null,
            rfqId = previous ? previous.rfq_id : body.rfq_id,
            rfq = (await rows('procurement_rfqs', db)).find((row) => row.id === rfqId);
          if (!rfq || !allowed(rfq.project_id)) fail('RFQ not found', 404);
          if (!['Open', 'Evaluation'].includes(rfq.status))
            fail(
              editing
                ? 'This RFQ is closed for quotation edits'
                : 'RFQ is not accepting quotations',
              409,
            );
          if (previous) body = { ...previous, ...body };
          if (body.saved_supplier_id)
            body = { ...body, ...(await savedSupplierFields(body.saved_supplier_id, db)) };
          const request = (await rows('procurement_requests', db)).find(
              (row) => row.id === rfq.request_id,
            ),
            quantity = number(body.quantity, 'quoted quantity', 0.001),
            unitRate = number(body.unit_rate, 'unit rate'),
            taxRate = number(body.tax_rate ?? 0, 'tax rate');
          if (quantity > Number(request.approved_quantity ?? request.quantity))
            fail('Quoted quantity cannot exceed the approved request quantity', 409);
          if (taxRate > 100) fail('Tax rate cannot exceed 100%');
          for (const [value, scale, label] of [
            [quantity, 1000, 'Quoted quantity'],
            [unitRate, 100, 'Unit rate'],
            [taxRate, 1000, 'Tax rate'],
          ]) {
            if (
              !Number.isSafeInteger(Math.round(value * scale)) ||
              Math.abs(value * scale - Math.round(value * scale)) > 0.000001
            )
              fail(label + ' has too many decimal places or exceeds the supported range');
          }
          const deliveryDays = number(body.delivery_days, 'delivery days');
          if (!Number.isInteger(deliveryDays) || deliveryDays > 2147483647)
            fail('Delivery days must be a whole number within the supported range');
          const totalAmount = Math.round(quantity * unitRate * (1 + taxRate / 100) * 100);
          if (!Number.isSafeInteger(totalAmount))
            fail('Quotation total exceeds the supported range');
          const changes = {
            supplier_name: text(body.supplier_name, 'supplier name', 200),
            supplier_pan: optional(body.supplier_pan, 50),
            quotation_reference: text(body.quotation_reference, 'quotation reference', 100),
            quotation_date: day(body.quotation_date),
            quantity,
            unit_rate: unitRate,
            tax_rate: taxRate,
            delivery_days: deliveryDays,
            technically_compliant:
              body.technically_compliant === true || body.technically_compliant === 'true',
            commercial_note: optional(body.commercial_note),
            total_amount: totalAmount / 100,
          };
          if (
            existingQuotes.some(
              (quote) =>
                quote.rfq_id === rfq.id &&
                quote.id !== previous?.id &&
                (quote.supplier_name.toLowerCase() === changes.supplier_name.toLowerCase() ||
                  quote.quotation_reference.toLowerCase() ===
                    changes.quotation_reference.toLowerCase()),
            )
          )
            fail('This supplier or quotation reference is already recorded for the RFQ', 409);
          const now = new Date().toISOString(),
            row = previous
              ? { ...previous, ...changes }
              : {
                  id: randomUUID(),
                  project_id: rfq.project_id,
                  rfq_id: rfq.id,
                  ...changes,
                  created_by: user.id,
                  created_by_name: user.name,
                  created_at: now,
                };
          if (previous) await update('procurement_quotations', row.id, changes, db);
          else await insert('procurement_quotations', row, db);
          if (rfq.status === 'Open')
            await update('procurement_rfqs', rfq.id, { status: 'Evaluation' }, db);
          await insert(
            'procurement_sourcing_events',
            {
              id: randomUUID(),
              project_id: rfq.project_id,
              rfq_id: rfq.id,
              action: previous ? 'Supplier quotation updated' : 'Supplier quotation recorded',
              actor_id: user.id,
              actor_name: user.name,
              snapshot: {
                ...rfq,
                status: 'Evaluation',
                quotation: row,
                ...(previous ? { previous_quotation: previous } : {}),
              },
              created_at: now,
            },
            db,
          );
          return row;
        }
        if (kind === 'rfqs' && method === 'PATCH') {
          const rfq = (await rows('procurement_rfqs', db)).find((row) => row.id === id);
          if (!rfq || !allowed(rfq.project_id)) fail('RFQ not found', 404);
          if (body.action === 'recommend') {
            if (!can(user, 'manage:sourcing') || !can(user, 'view:resource_costs'))
              fail('Supplier sourcing access denied', 403);
            if (!['Open', 'Evaluation'].includes(rfq.status))
              fail('RFQ is not ready for evaluation', 409);
            const quotes = (await rows('procurement_quotations', db)).filter(
                (quote) => quote.rfq_id === rfq.id,
              ),
              selected = quotes.find((quote) => quote.id === body.quotation_id);
            if (!selected || !selected.technically_compliant)
              fail('Select a technically compliant quotation');
            const eligible = quotes.filter((quote) => quote.technically_compliant).length,
              note = optional(body.note, 1000);
            if (eligible < Number(rfq.minimum_quotes) && !note)
              fail('Explain why fewer than the required quotations were evaluated');
            const changes = {
              status: 'Pending Award',
              recommended_quotation_id: selected.id,
              recommendation_note: note,
              recommended_by: user.id,
              recommended_by_name: user.name,
              recommended_at: new Date().toISOString(),
            };
            await update('procurement_rfqs', rfq.id, changes, db);
            await insert(
              'procurement_sourcing_events',
              {
                id: randomUUID(),
                project_id: rfq.project_id,
                rfq_id: rfq.id,
                action: 'Supplier award recommended',
                actor_id: user.id,
                actor_name: user.name,
                snapshot: { ...rfq, ...changes },
                created_at: changes.recommended_at,
              },
              db,
            );
            return { ...rfq, ...changes };
          }
          if (body.action === 'cancel') {
            if (!can(user, 'manage:sourcing') || !can(user, 'view:resource_costs'))
              fail('Supplier sourcing access denied', 403);
            if (!['Open', 'Evaluation', 'Pending Award'].includes(rfq.status))
              fail('Only an unawarded active RFQ can be cancelled', 409);
            const note = text(body.note, 'RFQ cancellation reason', 1000);
            const changes = {
              status: 'Cancelled',
              review_note: note,
              reviewed_by: user.id,
              reviewed_by_name: user.name,
              reviewed_at: new Date().toISOString(),
            };
            await update('procurement_rfqs', rfq.id, changes, db);
            await insert(
              'procurement_sourcing_events',
              {
                id: randomUUID(),
                project_id: rfq.project_id,
                rfq_id: rfq.id,
                action: 'RFQ cancelled',
                actor_id: user.id,
                actor_name: user.name,
                snapshot: { ...rfq, ...changes },
                created_at: changes.reviewed_at,
              },
              db,
            );
            return { ...rfq, ...changes };
          }
          if (body.action === 'approve' || body.action === 'reject') {
            if (!can(user, 'approve:sourcing') || !can(user, 'view:resource_costs'))
              fail('Supplier award approval access denied', 403);
            if (rfq.status !== 'Pending Award') fail('RFQ is not awaiting award approval', 409);
            if (user.role !== 'director' && !canReviewSubmission(user, rfq.recommended_by))
              fail('A different authorized user must approve the supplier award', 403);
            const note = optional(body.note, 1000);
            if (body.action === 'reject' && !note) fail('Enter an award rejection reason');
            const changes = {
              status: body.action === 'approve' ? 'Awarded' : 'Rejected',
              reviewed_by: user.id,
              reviewed_by_name: user.name,
              reviewed_at: new Date().toISOString(),
              review_note: note,
            };
            await update('procurement_rfqs', rfq.id, changes, db);
            await insert(
              'procurement_sourcing_events',
              {
                id: randomUUID(),
                project_id: rfq.project_id,
                rfq_id: rfq.id,
                action:
                  changes.status === 'Awarded'
                    ? 'Supplier award approved'
                    : 'Supplier award rejected',
                actor_id: user.id,
                actor_name: user.name,
                snapshot: { ...rfq, ...changes },
                created_at: changes.reviewed_at,
              },
              db,
            );
            return { ...rfq, ...changes };
          }
          fail('Choose a valid RFQ action');
        }
        if (kind === 'requests' && method === 'POST') {
          if (!can(user, 'create:procurement')) fail('Procurement request access denied', 403);
          if (
            !allowed(body.project_id) ||
            (await rows('projects', db)).every((p) => p.id !== body.project_id)
          )
            fail('Project access denied', 403);
          if (body.milestone_id) {
            const stages = db
              ? (
                  await db.query('SELECT id,project_id FROM project_milestones WHERE id=$1', [
                    body.milestone_id,
                  ])
                ).rows
              : memory.project_milestones || [];
            if (!stages.some((m) => m.id === body.milestone_id && m.project_id === body.project_id))
              fail('Choose a stage from this project');
          }
          const requests = await rows('procurement_requests', db),
            project = (await rows('projects', db)).find((p) => p.id === body.project_id),
            request_date = day(body.request_date),
            required_date = day(body.required_date),
            batch_no = nextMaterialRequestNumber(project, request_date, requests),
            batch_id = randomUUID();
          if (required_date < request_date) fail('Required date cannot be before request date');
          let items = body.items;
          if (typeof items === 'string') {
            try {
              items = JSON.parse(items);
            } catch {
              fail('Material items are invalid');
            }
          }
          if (!Array.isArray(items)) items = [body];
          if (!items.length || items.length > 50) fail('Add between 1 and 50 material items');
          const submitted_at = new Date().toISOString(),
            created = [];
          for (const [index, item] of items.entries()) {
            const row = {
              id: randomUUID(),
              batch_id,
              batch_no,
              line_no: index + 1,
              project_id: body.project_id,
              milestone_id: body.milestone_id || null,
              request_no:
                items.length === 1 ? batch_no : `${batch_no}-${String(index + 1).padStart(2, '0')}`,
              request_date,
              required_date,
              item_description: text(item.item_description, 'item description'),
              specification: optional(item.specification, 500),
              unit: text(item.unit, 'unit', 30),
              quantity: number(item.quantity, 'quantity', 0.001),
              purpose: optional(item.purpose || body.purpose),
              priority: ['Normal', 'Urgent', 'Work stopped'].includes(
                item.priority ?? body.priority,
              )
                ? (item.priority ?? body.priority)
                : 'Normal',
              work_reference: optional(item.work_reference || body.work_reference, 300),
              status: 'Pending Verification',
              submitted_by: user.id,
              submitted_by_name: user.name,
              submitted_at,
              reviewed_by: null,
              reviewed_by_name: null,
              reviewed_at: null,
              review_note: '',
              verified_quantity: null,
              verified_by: null,
              verified_by_name: null,
              verified_at: null,
              verification_note: '',
              approved_quantity: null,
            };
            await insert('procurement_requests', row, db);
            created.push(row);
          }
          return created.length === 1 ? created[0] : { batch_id, batch_no, requests: created };
        }
        if (kind === 'requests' && method === 'PATCH') {
          const row = (await rows('procurement_requests', db)).find((r) => r.id === id);
          if (!row || !allowed(row.project_id)) fail('Request not found', 404);
          if (user.role !== 'director' && !canReviewSubmission(user, row.submitted_by))
            fail('A different authorized user must review this request', 403);
          const action = body.action;
          let changes;
          if (action === 'verify') {
            if (!can(user, 'verify:procurement')) fail('Project verification access denied', 403);
            if (row.status !== 'Pending Verification')
              fail('Request is not awaiting project verification', 409);
            const verified = number(body.quantity, 'verified quantity', 0.001),
              note = optional(body.note, 1000);
            if (verified !== Number(row.quantity) && !note)
              fail('Explain why the verified quantity differs from the requested quantity');
            changes = {
              status: 'Head Office Review',
              verified_quantity: verified,
              verified_by: user.id,
              verified_by_name: user.name,
              verified_at: new Date().toISOString(),
              verification_note: note,
            };
          } else if (action === 'approve') {
            if (!can(user, 'approve:procurement')) fail('Head Office approval access denied', 403);
            if (row.status !== 'Head Office Review')
              fail('Project Manager verification is required before Head Office approval', 409);
            if (user.role !== 'director' && !canReviewSubmission(user, row.verified_by))
              fail('Head Office approval must be completed by a different user', 403);
            const approved = number(body.quantity, 'approved quantity', 0.001),
              note = optional(body.note, 1000);
            if (approved !== Number(row.verified_quantity) && !note)
              fail('Explain why the approved quantity differs from the verified quantity');
            changes = {
              status: 'Approved',
              approved_quantity: approved,
              reviewed_by: user.id,
              reviewed_by_name: user.name,
              reviewed_at: new Date().toISOString(),
              review_note: note,
            };
          } else if (action === 'reject') {
            const projectStage = row.status === 'Pending Verification';
            if (
              (projectStage && !can(user, 'verify:procurement')) ||
              (!projectStage && !can(user, 'approve:procurement'))
            )
              fail('Procurement review access denied', 403);
            if (!['Pending Verification', 'Head Office Review'].includes(row.status))
              fail('Request already reviewed', 409);
            const note = optional(body.note, 1000);
            if (!note) fail('Enter a rejection reason');
            changes = {
              status: 'Rejected',
              reviewed_by: user.id,
              reviewed_by_name: user.name,
              reviewed_at: new Date().toISOString(),
              review_note: note,
            };
          } else fail('Choose a valid review action');
          await update('procurement_requests', id, changes, db);
          return { ...row, ...changes };
        }
        if (kind === 'purchase-orders' && method === 'POST') {
          if (!can(user, 'issue:purchase_orders') || !can(user, 'view:resource_costs'))
            fail('Purchase order access denied', 403);
          if (body.saved_supplier_id)
            body = { ...body, ...(await savedSupplierFields(body.saved_supplier_id, db)) };
          const request = (await rows('procurement_requests', db)).find(
            (r) => r.id === body.request_id,
          );
          if (!request || !allowed(request.project_id)) fail('Approved request not found', 404);
          if (request.status !== 'Approved')
            fail('Purchase order requires an approved request', 409);
          const requestRfqs = (await rows('procurement_rfqs', db)).filter(
              (rfq) => rfq.request_id === request.id,
            ),
            activeRfq = requestRfqs.find((rfq) => !['Rejected', 'Cancelled'].includes(rfq.status)),
            awardedRfq = requestRfqs.find((rfq) => rfq.status === 'Awarded');
          if (activeRfq && activeRfq.status !== 'Awarded')
            fail('Complete and approve supplier sourcing before issuing the purchase order', 409);
          let awardedQuote;
          if (awardedRfq) {
            awardedQuote = (await rows('procurement_quotations', db)).find(
              (quote) =>
                quote.id === awardedRfq.recommended_quotation_id &&
                quote.id === body.sourcing_quotation_id,
            );
            if (!awardedQuote) fail('Create the PO from the approved supplier award', 409);
            body = {
              ...body,
              supplier_name: awardedQuote.supplier_name,
              supplier_pan: awardedQuote.supplier_pan,
              quantity: awardedQuote.quantity,
              unit_rate: awardedQuote.unit_rate,
              tax_rate: awardedQuote.tax_rate,
            };
          }
          if (
            (await rows('purchase_orders', db)).some(
              (o) => o.request_id === request.id && o.status !== 'Cancelled',
            )
          )
            fail('An active purchase order already exists for this request', 409);
          const orders = await rows('purchase_orders', db),
            project = (await rows('projects', db)).find((p) => p.id === request.project_id),
            po_date = day(body.po_date),
            po_no = body.po_no?.trim()
              ? text(body.po_no, 'purchase order number', 100)
              : nextMaterialRequestNumber(
                  project,
                  po_date,
                  orders.map((o) => ({
                    ...o,
                    request_no: String(o.po_no).replace(/^PO-/i, 'MR-'),
                  })),
                ).replace(/^MR-/, 'PO-');
          if (
            orders.some(
              (o) =>
                o.project_id === request.project_id &&
                o.po_no.toLowerCase() === po_no.toLowerCase(),
            )
          )
            fail('Purchase order number already exists', 409);
          const quantity = number(body.quantity, 'order quantity', 0.001);
          if (number(body.tax_rate ?? 0, 'tax rate') > 100) fail('Tax rate cannot exceed 100');
          if (quantity > Number(request.approved_quantity ?? request.quantity))
            fail('Order quantity cannot exceed the approved request quantity', 409);
          const row = {
            id: randomUUID(),
            project_id: request.project_id,
            request_id: request.id,
            po_no,
            po_date: day(body.po_date),
            supplier_name: text(body.supplier_name, 'supplier name', 200),
            supplier_pan: optional(body.supplier_pan, 50),
            quantity,
            unit_rate: number(body.unit_rate, 'unit rate'),
            tax_rate: number(body.tax_rate ?? 0, 'tax rate'),
            delivery_date: day(body.delivery_date),
            terms: optional(body.terms),
            status: 'Issued',
            issued_by: user.id,
            issued_by_name: user.name,
            issued_at: new Date().toISOString(),
            sourcing_quotation_id: awardedQuote?.id || null,
          };
          await insert('purchase_orders', row, db);
          return row;
        }
        if (kind === 'goods-receipts' && method === 'POST') {
          if (!can(user, 'receive:goods')) fail('Goods receipt access denied', 403);
          const order = (await rows('purchase_orders', db)).find(
            (o) => o.id === body.purchase_order_id,
          );
          if (!order || !allowed(order.project_id) || order.status !== 'Issued')
            fail('Active purchase order not found', 404);
          const request = (await rows('procurement_requests', db)).find(
            (r) => r.id === order.request_id,
          );
          let material;
          if (body.material_id === 'new') {
            if (!request) fail('Purchase request not found', 404);
            const name = text(
                body.new_material_name || request.item_description,
                'new stock item name',
                200,
              ),
              store = text(body.store_location, 'store / yard location', 200);
            const duplicate = (await rows('materials', db)).find(
              (m) =>
                m.project_id === order.project_id &&
                m.name.trim().toLowerCase() === name.toLowerCase() &&
                String(m.unit).trim().toLowerCase() === String(request.unit).trim().toLowerCase() &&
                String(m.store_location || '')
                  .trim()
                  .toLowerCase() === store.toLowerCase(),
            );
            if (duplicate)
              fail(
                'This stock item already exists at this site. Select it from the stock item list',
                409,
              );
            material = {
              id: randomUUID(),
              project_id: order.project_id,
              name,
              category: optional(body.new_material_category, 100) || 'Other',
              specification: request.specification || '',
              unit: request.unit,
              store_location: store,
              stock: 0,
              opening_stock: 0,
              minimum: 0,
              active: true,
            };
            await insert('materials', material, db);
          } else
            material = (await rows('materials', db)).find(
              (m) => m.id === body.material_id && m.project_id === order.project_id,
            );
          if (!material) fail('Select a stock item from the same project');
          if (
            body.material_id !== 'new' &&
            body.store_location &&
            String(body.store_location).trim().toLowerCase() !==
              String(material.store_location || '')
                .trim()
                .toLowerCase()
          )
            fail('Select or create a stock item for the receiving store location');
          if (!body.store_location)
            body = { ...body, store_location: material.store_location || '' };
          if (
            request &&
            String(request.unit).trim().toLowerCase() !== String(material.unit).trim().toLowerCase()
          )
            fail('Stock item unit must match the purchase order unit');
          const receipts = await rows('goods_receipts', db),
            grn_no = text(body.grn_no, 'GRN number', 100);
          if (
            receipts.some(
              (r) =>
                r.project_id === order.project_id &&
                r.grn_no.toLowerCase() === grn_no.toLowerCase(),
            )
          )
            fail('GRN number already exists', 409);
          const received = number(body.received_quantity, 'received quantity', 0.001),
            accepted = number(body.accepted_quantity, 'accepted quantity'),
            rejected = number(body.rejected_quantity ?? received - accepted, 'rejected quantity');
          if (Math.abs(accepted + rejected - received) > 0.000001)
            fail('Accepted and rejected quantities must equal received quantity');
          const prior = receipts
            .filter((r) => r.purchase_order_id === order.id)
            .reduce((n, r) => n + Number(r.accepted_quantity), 0);
          const remaining =
            Math.round(
              (Number(order.quantity) - Number(order.cancelled_quantity || 0) - prior - accepted) *
                1000,
            ) / 1000;
          if (remaining < 0)
            fail('Accepted quantity would exceed the remaining purchase order balance', 409);
          const choice = body.remaining_action || 'Pending';
          if (!['Pending', 'Cancel'].includes(choice))
            fail('Choose whether the remaining quantity will arrive later or be cancelled');
          const remainingNote = optional(body.remaining_note, 1000);
          if (remaining > 0 && body.remaining_action && !remainingNote)
            fail('Enter remarks for the remaining quantity');
          const expected = body.expected_delivery_date ? day(body.expected_delivery_date) : null;
          if (
            remaining > 0 &&
            choice === 'Pending' &&
            expected &&
            expected < day(body.receipt_date)
          )
            fail('Expected delivery cannot be before the receipt date');
          const cancelled = remaining > 0 && choice === 'Cancel' ? remaining : 0;
          const now = new Date().toISOString(),
            row = {
              id: randomUUID(),
              project_id: order.project_id,
              purchase_order_id: order.id,
              material_id: material.id,
              grn_no,
              receipt_date: day(body.receipt_date),
              challan_no: optional(body.challan_no, 100),
              received_quantity: received,
              accepted_quantity: accepted,
              rejected_quantity: rejected,
              store_location: optional(body.store_location, 200),
              inspection_note: optional(body.inspection_note),
              remaining_action: remaining === 0 ? 'Complete' : choice,
              remaining_note: remainingNote,
              expected_delivery_date: remaining > 0 && choice === 'Pending' ? expected : null,
              cancelled_quantity: cancelled,
              received_by: user.id,
              received_by_name: user.name,
              received_at: now,
            };
          await insert('goods_receipts', row, db);
          if (accepted > 0)
            await insert(
              'material_transactions',
              {
                id: randomUUID(),
                project_id: order.project_id,
                material_id: material.id,
                transaction_date: row.receipt_date,
                type: 'Receipt',
                quantity: accepted,
                unit_rate: Number(order.unit_rate),
                reference: 'GRN:' + grn_no,
                party: order.supplier_name,
                destination: row.store_location,
                remarks:
                  'PO ' + order.po_no + (row.challan_no ? ' · Challan ' + row.challan_no : ''),
                created_by: user.id,
                created_by_name: user.name,
                created_at: now,
              },
              db,
            );
          if (cancelled > 0)
            await update(
              'purchase_orders',
              order.id,
              {
                status: 'Closed',
                cancelled_quantity: Number(order.cancelled_quantity || 0) + cancelled,
                balance_note: remainingNote,
                balance_closed_by_name: user.name,
                balance_closed_at: now,
              },
              db,
            );
          else if (remaining === 0)
            await update('purchase_orders', order.id, { status: 'Closed' }, db);
          return row;
        }
        fail('Not found', 404);
      });
    },
  };
}
