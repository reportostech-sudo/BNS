import { randomUUID } from 'node:crypto';
import { can } from './access.js';

const DAY = 86400000;
const cents = (value) => Math.round(Number(value || 0) * 100);
const money = (value) => (value / 100).toFixed(2);
const day = (value) => String(value || '').slice(0, 10);
const fail = (message, status = 400) => {
  throw Object.assign(Error(message), { status });
};
const addDays = (value, count) =>
  new Date(Date.parse(day(value) + 'T00:00:00Z') + count * DAY).toISOString().slice(0, 10);
const monthOf = (value) => day(value).slice(0, 7);
const monthSequence = (asOf, count = 12) => {
  const start = new Date(monthOf(asOf) + '-01T00:00:00Z');
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + index, 1));
    return date.toISOString().slice(0, 7);
  });
};

export function buildCashForecast({
  as_of,
  bills = [],
  payments = [],
  allocations = [],
  purchase_orders = [],
  payroll_batches = [],
  payroll_lines = [],
  labour_payments = [],
  subcontract_claims = [],
  manual_rows = [],
}) {
  const postedPayments = new Set(
      payments.filter((payment) => payment.status === 'Posted').map((payment) => payment.id),
    ),
    postedBills = bills.filter((bill) => bill.type === 'Purchase' && bill.status === 'Posted'),
    billEvents = postedBills
      .map((bill) => {
        const paid = allocations
          .filter(
            (allocation) =>
              allocation.bill_id === bill.id && postedPayments.has(allocation.payment_id),
          )
          .reduce((sum, allocation) => sum + cents(allocation.amount), 0);
        return {
          kind: 'Purchase bill',
          id: bill.id,
          label: bill.number,
          due_date: day(bill.due_date || bill.bill_date),
          amount: Math.max(0, cents(bill.total) - paid),
        };
      })
      .filter((event) => event.amount > 0),
    poEvents = purchase_orders
      .filter((order) => order.status !== 'Cancelled')
      .map((order) => {
        const total = Math.round(
            Number(order.quantity) *
              Number(order.unit_rate) *
              100 *
              (1 + Number(order.tax_rate || 0) / 100),
          ),
          billed = postedBills
            .filter((bill) => bill.purchase_order_id === order.id)
            .reduce((sum, bill) => sum + cents(bill.total), 0);
        return {
          kind: 'Unbilled purchase order',
          id: order.id,
          label: order.po_no + ' · ' + order.supplier_name,
          due_date: day(order.delivery_date),
          amount: Math.max(0, total - billed),
        };
      })
      .filter((event) => event.amount > 0),
    activePayroll = payroll_batches.filter((batch) => batch.status === 'Approved'),
    payrollEvents = activePayroll
      .map((batch) => {
        const lines = payroll_lines.filter((line) => line.batch_id === batch.id),
          earned = lines.reduce((sum, line) => sum + cents(line.earned), 0),
          lineIds = new Set(lines.map((line) => line.id)),
          paid = labour_payments
            .filter(
              (payment) =>
                payment.status === 'Recorded' &&
                payment.payroll_line_id &&
                lineIds.has(payment.payroll_line_id),
            )
            .reduce((sum, payment) => sum + cents(payment.amount), 0);
        return {
          kind: 'Approved payroll',
          id: batch.id,
          label: batch.number,
          due_date: day(batch.period_to),
          amount: Math.max(0, earned - paid),
        };
      })
      .filter((event) => event.amount > 0),
    manualEvents = manual_rows.map((row, index) => ({
      kind: 'Other planned cash',
      id: 'manual-' + index,
      label: row.category,
      due_date: row.month + '-01',
      amount: cents(row.amount),
    })),
    subcontractEvents = subcontract_claims
      .filter((claim) => claim.status === 'Approved' && cents(claim.net_payable) > 0)
      .map((claim) => ({
        kind: 'Provisional subcontract exposure',
        id: claim.id,
        label: claim.claim_no + ' · ' + claim.work_description,
        due_date: day(claim.period_end),
        amount: cents(claim.net_payable),
      })),
    core = [...billEvents, ...poEvents, ...payrollEvents, ...manualEvents],
    months = monthSequence(as_of),
    actualPayments = payments.filter(
      (payment) => payment.status === 'Posted' && payment.direction === 'Paid',
    );
  const buckets = months.map((month, index) => {
    const planned = core
        .filter((event) =>
          index === 0 ? event.due_date < months[1] + '-01' : monthOf(event.due_date) === month,
        )
        .reduce((sum, event) => sum + event.amount, 0),
      provisional = subcontractEvents
        .filter((event) =>
          index === 0 ? event.due_date < months[1] + '-01' : monthOf(event.due_date) === month,
        )
        .reduce((sum, event) => sum + event.amount, 0),
      actual = actualPayments
        .filter((payment) => monthOf(payment.payment_date) === month)
        .reduce((sum, payment) => sum + cents(payment.amount), 0);
    return {
      month,
      planned: money(planned),
      provisional: money(provisional),
      actual: money(actual),
    };
  });
  const dueBy = (days, source = core) => {
    const limit = addDays(as_of, days);
    return source
      .filter((event) => event.due_date <= limit)
      .reduce((sum, event) => sum + event.amount, 0);
  };
  const sum = (events) => money(events.reduce((total, event) => total + event.amount, 0));
  return {
    as_of,
    summary: {
      posted_invoiced: money(postedBills.reduce((total, bill) => total + cents(bill.total), 0)),
      accounts_paid: money(
        actualPayments.reduce((total, payment) => total + cents(payment.amount), 0),
      ),
      purchase_outstanding: sum(billEvents),
      unbilled_po_commitments: sum(poEvents),
      approved_payroll_due: sum(payrollEvents),
      other_planned_cash: sum(manualEvents),
      core_requirement: sum(core),
      provisional_subcontract_due: sum(subcontractEvents),
      requirement_30: money(dueBy(30)),
      requirement_60: money(dueBy(60)),
      requirement_90: money(dueBy(90)),
      subcontract_30: money(dueBy(30, subcontractEvents)),
      subcontract_60: money(dueBy(60, subcontractEvents)),
      subcontract_90: money(dueBy(90, subcontractEvents)),
    },
    months: buckets,
    events: [...core, ...subcontractEvents]
      .sort((a, b) => a.due_date.localeCompare(b.due_date) || a.kind.localeCompare(b.kind))
      .map((event) => ({ ...event, amount: money(event.amount), overdue: event.due_date < as_of })),
  };
}

export function createCashForecast({ pool, memory, costControl }) {
  memory.cash_forecast_revisions ??= [];
  let queue = Promise.resolve();
  const rows = async (table, projectId, db = pool) => {
    const source = db
      ? (
          await db.query(
            table === 'payment_allocations'
              ? `SELECT a.* FROM payment_allocations a JOIN bills b ON b.id=a.bill_id WHERE b.project_id=$1`
              : table === 'payroll_lines'
                ? `SELECT l.* FROM payroll_lines l WHERE l.project_id=$1`
                : `SELECT * FROM ${table} WHERE project_id=$1`,
            [projectId],
          )
        ).rows
      : memory[table] || [];
    return db
      ? source
      : source.filter((row) => row.project_id === projectId || table === 'payment_allocations');
  };
  const getProject = async (projectId) =>
    pool
      ? (await pool.query('SELECT id,name,code FROM projects WHERE id=$1', [projectId])).rows[0]
      : memory.projects.find((project) => project.id === projectId);
  const build = async (project, user, allowed, db = pool) => {
    const revisions = await rows('cash_forecast_revisions', project.id, db),
      latest = [...revisions].sort((a, b) => Number(b.version) - Number(a.version))[0] || null,
      forecast = buildCashForecast({
        as_of: new Date(Date.now() + 20700000).toISOString().slice(0, 10),
        bills: await rows('bills', project.id, db),
        payments: await rows('payments', project.id, db),
        allocations: await rows('payment_allocations', project.id, db),
        purchase_orders: await rows('purchase_orders', project.id, db),
        payroll_batches: await rows('payroll_batches', project.id, db),
        payroll_lines: await rows('payroll_lines', project.id, db),
        labour_payments: await rows('labour_payments', project.id, db),
        subcontract_claims: await rows('subcontract_claims', project.id, db),
        manual_rows: latest?.rows || [],
      });
    let cost = null;
    try {
      cost = await costControl.handle({ method: 'GET', project_id: project.id, user, allowed });
    } catch (error) {
      if (error.status !== 403) throw error;
    }
    return {
      project: { id: project.id, name: project.name, code: project.code },
      ...forecast,
      cost_forecast: cost?.summary || null,
      revision: latest,
      revisions: revisions.sort((a, b) => Number(b.version) - Number(a.version)),
      can_manage: can(user, 'manage:project_costs') && !!pool,
    };
  };
  return {
    async handle({ method, project_id, body = {}, user, allowed }) {
      if (!can(user, 'view:project_costs')) fail('Project costing visibility required', 403);
      if (method === 'GET' && !project_id) {
        const projects = pool
          ? (await pool.query('SELECT id,name,code FROM projects ORDER BY name')).rows
          : memory.projects;
        const visible = projects.filter((project) => allowed(project.id));
        const details = [];
        for (const project of visible) details.push(await build(project, user, allowed));
        const sum = (key) =>
          money(details.reduce((total, item) => total + cents(item.summary[key]), 0));
        return {
          portfolio: true,
          as_of: new Date(Date.now() + 20700000).toISOString().slice(0, 10),
          summary: Object.fromEntries(
            [
              'posted_invoiced',
              'accounts_paid',
              'purchase_outstanding',
              'unbilled_po_commitments',
              'approved_payroll_due',
              'other_planned_cash',
              'core_requirement',
              'provisional_subcontract_due',
              'requirement_30',
              'requirement_60',
              'requirement_90',
            ].map((key) => [key, sum(key)]),
          ),
          projects: details.map(({ events, revisions, ...item }) => item),
        };
      }
      if (!project_id || !allowed(project_id)) fail('Project not found', 404);
      const project = await getProject(project_id);
      if (!project) fail('Project not found', 404);
      if (method === 'GET') return build(project, user, allowed);
      if (method !== 'POST') fail('Method not allowed', 405);
      if (!can(user, 'manage:project_costs')) fail('Cost management permission required', 403);
      if (!pool) fail('Cash forecast revisions require PostgreSQL persistence', 409);
      if (!Array.isArray(body.rows) || body.rows.length > 60)
        fail('Enter up to 60 monthly cash plan rows');
      const planned = body.rows.map((row) => {
        const category = String(row.category || '')
            .trim()
            .slice(0, 160),
          amount = Number(row.amount);
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(row.month) || !category)
          fail('Each cash row needs a valid month and category');
        if (!Number.isFinite(amount) || amount <= 0 || Math.round(amount * 100) > 99999999999999)
          fail('Enter valid positive cash plan amounts');
        return { month: row.month, category, amount: money(cents(amount)) };
      });
      const note = String(body.note || '')
        .trim()
        .slice(0, 2000);
      if (!note) fail('Enter a forecast revision reason');
      let release;
      const previous = queue;
      queue = new Promise((resolve) => (release = resolve));
      await previous;
      try {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
            'cash-forecast:' + project_id,
          ]);
          const current = await rows('cash_forecast_revisions', project_id, client);
          const version = current.reduce((max, row) => Math.max(max, Number(row.version)), 0);
          if (Number(body.version || 0) !== version)
            fail('Cash forecast changed. Refresh and retry.', 409);
          const record = {
            id: randomUUID(),
            project_id,
            version: version + 1,
            rows: planned,
            note,
            created_by: user.id,
            created_by_name: user.name,
            created_at: new Date().toISOString(),
          };
          await client.query(
            'INSERT INTO cash_forecast_revisions(id,project_id,version,rows,note,created_by,created_by_name,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
            [
              record.id,
              record.project_id,
              record.version,
              JSON.stringify(record.rows),
              record.note,
              record.created_by,
              record.created_by_name,
              record.created_at,
            ],
          );
          await client.query(
            "INSERT INTO audit_log(user_id,action,entity,entity_id) VALUES($1,'revise_cash_forecast','cash_forecast_revisions',$2)",
            [user.id, record.id],
          );
          await client.query('COMMIT');
          return record;
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        } finally {
          client.release();
        }
      } finally {
        release();
      }
    },
  };
}
