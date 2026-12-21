import { lstat, readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
const cents = (value) =>
    Number.isFinite(Number(value || 0)) ? Math.round(Number(value || 0) * 100) : 0,
  money = (value) => (value / 100).toFixed(2);
export function auditBusinessData(
  tables,
  { mode = 'demo', runtimeOnly = {}, extraIssues = [] } = {},
) {
  const issues = [...extraIssues],
    rows = (name) => tables[name] || [],
    maps = Object.fromEntries(
      Object.entries(tables).map(([name, rs]) => [name, new Map(rs.map((r) => [r.id, r]))]),
    );
  const add = (severity, table, id, message) =>
    issues.push({ severity, table, record_id: id || '', message });
  const reference = (table, key, parent, { optional = false, sameProject = true } = {}) => {
    for (const row of rows(table)) {
      if (!row[key] && optional) continue;
      const target = maps[parent]?.get(row[key]);
      if (!target) add('Error', table, row.id, `Missing ${parent} link (${key})`);
      else if (
        sameProject &&
        row.project_id &&
        target.project_id &&
        row.project_id !== target.project_id
      )
        add('Error', table, row.id, `Project differs from linked ${parent}`);
    }
  };
  for (const [table, rs] of Object.entries(tables)) {
    const seen = new Set();
    for (const row of rs) {
      const identity =
        table === 'project_members'
          ? row.user_id + ':' + row.project_id
          : table === 'user_dashboard_layouts'
            ? row.user_id
            : table === 'auth_throttles'
              ? row.key_hash
              : row.id;
      if (!identity) add('Error', table, '', 'Record has no identifier');
      else if (seen.has(identity)) add('Error', table, row.id, 'Duplicate record identifier');
      seen.add(identity);
      for (const key of [
        'amount',
        'total',
        'quantity',
        'accepted_quantity',
        'earned',
        'opening_meter',
        'closing_meter',
        'hours',
        'overtime_hours',
        'contract_quantity',
        'revised_quantity',
      ])
        if (row[key] != null && (!Number.isFinite(Number(row[key])) || Number(row[key]) < 0))
          add('Error', table, row.id, 'Invalid non-negative numeric field: ' + key);
      if (row.project_id && !maps.projects?.has(row.project_id))
        add('Error', table, row.id, 'Project link is missing');
    }
  }
  const unique = (table, keyOf, label) => {
    const seen = new Set();
    for (const row of rows(table)) {
      const key = keyOf(row);
      if (!key) continue;
      if (seen.has(key)) add('Error', table, row.id, 'Duplicate ' + label);
      seen.add(key);
    }
  };
  unique('projects', (r) => r.code?.toLowerCase(), 'project code');
  unique('users', (r) => r.email?.toLowerCase(), 'account email');
  unique('users', (r) => r.username?.toLowerCase(), 'username');
  unique('labour_workers', (r) => r.code?.toLowerCase(), 'worker code');
  unique('equipment', (r) => r.registration?.toLowerCase(), 'asset registration');
  unique('cost_codes', (r) => r.project_id + ':' + r.code?.toLowerCase(), 'project cost code');
  unique(
    'bills',
    (r) => r.type + ':' + (r.type === 'Purchase' ? r.party_id : '') + ':' + r.number?.toLowerCase(),
    'bill number',
  );
  unique('payments', (r) => r.reference?.toLowerCase(), 'payment reference');
  unique(
    'labour_attendance',
    (r) =>
      r.status === 'Recorded'
        ? r.worker_id +
          ':' +
          (r.work_date instanceof Date ? r.work_date.toISOString() : String(r.work_date)).slice(
            0,
            10,
          )
        : null,
    'active worker/day attendance',
  );
  for (const [table, key, parent, optional] of [
    ['store_issue_requests', 'material_id', 'materials'],
    ['material_transactions', 'store_request_id', 'store_issue_requests', true],
    ['material_stock_counts', 'material_id', 'materials'],
    ['material_stock_counts', 'adjustment_transaction_id', 'material_transactions', true],
    ['material_transactions', 'stock_count_id', 'material_stock_counts', true],
    ['equipment', 'assigned_milestone_id', 'project_milestones', true],
    ['equipment_logs', 'milestone_id', 'project_milestones', true],
    ['procurement_requests', 'milestone_id', 'project_milestones', true],
    ['material_use_events', 'milestone_id', 'project_milestones', true],
    ['project_documents', 'milestone_id', 'project_milestones', true],
    ['labour_attendance', 'milestone_id', 'project_milestones', true],
    ['milestone_messages', 'milestone_id', 'project_milestones'],
    ['milestone_messages', 'actor_id', 'users', true],
    ['project_milestones', 'cost_code_id', 'cost_codes', true],
    ['project_members', 'user_id', 'users'],
    ['user_dashboard_layouts', 'user_id', 'users'],
    ['approval_workflows', 'created_by', 'users', true],
    ['approval_instances', 'workflow_id', 'approval_workflows'],
    ['approval_instances', 'submitted_by', 'users', true],
    ['approval_decisions', 'instance_id', 'approval_instances'],
    ['approval_decisions', 'actor_id', 'users', true],
    ['approval_delegations', 'delegate_user_id', 'users'],
    ['approval_delegations', 'created_by', 'users', true],
    ['cash_forecast_revisions', 'created_by', 'users', true],
    ['site_report_packages', 'created_by', 'users', true],
    ['site_report_packages', 'reviewed_by', 'users', true],
    ['project_correspondence', 'milestone_id', 'project_milestones', true],
    ['project_correspondence', 'document_id', 'project_documents', true],
    ['project_correspondence', 'created_by', 'users', true],
    ['project_correspondence', 'reviewed_by', 'users', true],
    ['project_correspondence_events', 'correspondence_id', 'project_correspondence'],
    ['project_correspondence_events', 'actor_id', 'users', true],
    ['tasks', 'linked_report_id', 'daily_reports', true],
    ['task_messages', 'task_id', 'tasks'],
    ['task_events', 'task_id', 'tasks'],
    ['daily_report_events', 'report_id', 'daily_reports'],
    ['daily_reports', 'milestone_id', 'project_milestones', true],
    ['expenses', 'milestone_id', 'project_milestones', true],
    ['labour_attendance', 'worker_id', 'labour_workers'],
    ['labour_payments', 'worker_id', 'labour_workers'],
    ['labour_payments', 'payroll_line_id', 'payroll_lines', true],
    ['payroll_lines', 'worker_id', 'labour_workers'],
    ['payroll_lines', 'batch_id', 'payroll_batches'],
    ['payroll_attendance', 'attendance_id', 'labour_attendance'],
    ['payroll_attendance', 'line_id', 'payroll_lines'],
    ['payroll_attendance', 'batch_id', 'payroll_batches'],
    ['payroll_events', 'batch_id', 'payroll_batches'],
    ['material_use_events', 'issue_id', 'material_transactions'],
    ['material_use_events', 'material_id', 'materials'],
    ['material_use_events', 'cost_code_id', 'cost_codes', true],
    ['material_use_history', 'event_id', 'material_use_events'],
    ['material_use_events', 'stock_movement_id', 'material_transactions', true],
    ['material_transactions', 'usage_event_id', 'material_use_events', true],
    ['boq_items', 'cost_code_id', 'cost_codes', true],
    ['work_measurements', 'boq_item_id', 'boq_items'],
    ['subcontract_claims', 'subcontract_order_id', 'subcontract_orders'],
    ['subcontract_workers', 'subcontract_order_id', 'subcontract_orders'],
    ['subcontract_attendance', 'subcontract_order_id', 'subcontract_orders'],
    ['subcontract_attendance', 'worker_id', 'subcontract_workers'],
    ['subcontract_measurements', 'subcontract_order_id', 'subcontract_orders'],
    ['subcontract_measurements', 'boq_item_id', 'boq_items'],
    ['subcontract_material_issues', 'subcontract_order_id', 'subcontract_orders'],
    ['subcontract_material_issues', 'material_transaction_id', 'material_transactions'],
    ['subcontract_material_issues', 'claim_id', 'subcontract_claims', true],
    ['subcontract_claim_measurements', 'claim_id', 'subcontract_claims'],
    ['subcontract_claim_measurements', 'measurement_id', 'subcontract_measurements'],
    ['purchase_orders', 'request_id', 'procurement_requests'],
    ['procurement_rfqs', 'request_id', 'procurement_requests'],
    ['procurement_rfqs', 'recommended_quotation_id', 'procurement_quotations', true],
    ['procurement_quotations', 'rfq_id', 'procurement_rfqs'],
    ['procurement_sourcing_events', 'rfq_id', 'procurement_rfqs'],
    ['purchase_orders', 'sourcing_quotation_id', 'procurement_quotations', true],
    ['client_progress_certificate_events', 'certificate_id', 'client_progress_certificates'],
    ['goods_receipts', 'purchase_order_id', 'purchase_orders'],
    ['goods_receipts', 'material_id', 'materials'],
    ['material_transactions', 'material_id', 'materials'],
    ['equipment_logs', 'equipment_id', 'equipment'],
    ['equipment_requests', 'milestone_id', 'project_milestones', true],
    ['equipment_requests', 'equipment_id', 'equipment', true],
    ['equipment_fuel_requests', 'equipment_id', 'equipment'],
    ['equipment_fuel_requests', 'stock_movement_id', 'material_transactions', true],
    ['equipment_maintenance_requests', 'equipment_id', 'equipment'],
    ['bills', 'party_id', 'parties'],
    ['bills', 'purchase_order_id', 'purchase_orders', true],
    ['payments', 'party_id', 'parties'],
    ['project_customer_links', 'project_id', 'projects'],
    ['project_customer_links', 'party_id', 'parties'],
    ['customer_payment_plans', 'project_id', 'projects'],
    ['customer_payment_plans', 'party_id', 'parties'],
    ['customer_payment_plans', 'milestone_id', 'project_milestones', true],
    ['payment_allocations', 'bill_id', 'bills'],
    ['payment_allocations', 'payment_id', 'payments'],
    ['journal_lines', 'voucher_id', 'journal_vouchers'],
    ['journal_lines', 'account_id', 'ledger_accounts'],
    ['tds_entries', 'party_id', 'parties'],
    ['tds_entries', 'payment_id', 'payments', true],
    ['bank_statement_lines', 'payment_id', 'payments', true],
    ['fixed_assets', 'purchase_bill_id', 'bills', true],
    ['asset_depreciation', 'asset_id', 'fixed_assets'],
    ['asset_depreciation', 'journal_voucher_id', 'journal_vouchers'],
    ['accounting_adjustments', 'party_id', 'parties'],
    ['accounting_adjustments', 'original_bill_id', 'bills', true],
    ['work_package_links', 'cost_code_id', 'cost_codes'],
    ['expense_bill_links', 'expense_id', 'expenses'],
    ['expense_bill_links', 'bill_id', 'bills'],
    ['quality_inspections', 'cost_code_id', 'cost_codes', true],
    ['laboratory_tests', 'inspection_id', 'quality_inspections'],
    ['laboratory_test_events', 'test_id', 'laboratory_tests'],
    ['safety_records', 'cost_code_id', 'cost_codes', true],
  ])
    reference(table, key, parent, {
      optional: !!optional,
      sameProject: ![
        'equipment_logs',
        'equipment_fuel_requests',
        'equipment_maintenance_requests',
      ].includes(table),
    });
  unique(
    'laboratory_tests',
    (r) => r.project_id + ':' + r.sample_reference?.toLowerCase(),
    'project sample reference',
  );
  for (const row of rows('laboratory_tests')) {
    if (['Pending verification', 'Verified', 'Returned'].includes(row.status)) {
      const calculated =
        Array.isArray(row.parameters) && row.parameters.length
          ? row.parameters.every((parameter) => parameter.pass)
            ? 'Pass'
            : 'Fail'
          : null;
      if (!calculated || calculated !== row.outcome)
        add('Error', 'laboratory_tests', row.id, 'Outcome differs from parameter limits');
    }
    if (row.status === 'Verified' && row.reviewed_by === row.submitted_by)
      add('Error', 'laboratory_tests', row.id, 'Result was verified by its submitter');
  }
  for (const row of rows('project_correspondence').filter((item) => item.kind === 'Submittal')) {
    if (!row.document_id || !row.document_revision) {
      add(
        'Warning',
        'project_correspondence',
        row.id,
        'Legacy submittal is not frozen to a controlled document revision',
      );
      continue;
    }
    const document = maps.project_documents?.get(row.document_id),
      revision = document?.versions?.find(
        (item) => Number(item.version) === Number(row.document_revision),
      );
    if (!revision)
      add(
        'Error',
        'project_correspondence',
        row.id,
        'Linked controlled document revision is missing',
      );
    else if (
      [
        'Submitted',
        'Approved',
        'Approved with comments',
        'Revise and resubmit',
        'Rejected',
      ].includes(row.status) &&
      (revision.approval_status || 'Unsubmitted') !==
        (row.status === 'Submitted' ? 'Pending review' : row.status)
    )
      add(
        'Error',
        'project_correspondence',
        row.id,
        'Submittal status differs from its controlled document revision',
      );
  }
  for (const t of rows('material_transfers')) {
    for (const key of ['source_project_id', 'destination_project_id'])
      if (!maps.projects?.has(t[key]))
        add('Error', 'material_transfers', t.id, 'Transfer project is missing');
    if (maps.materials?.get(t.material_id)?.project_id !== t.source_project_id)
      add('Error', 'material_transfers', t.id, 'Source stock item differs from dispatch project');
    const received = rows('material_transfer_events')
      .filter((e) => e.transfer_id === t.id && ['Received', 'Receipt reversed'].includes(e.action))
      .reduce((n, e) => n + (e.action === 'Received' ? 1 : -1) * Number(e.quantity), 0);
    if (Math.abs(received - Number(t.received)) > 0.0000005)
      add('Error', 'material_transfers', t.id, 'Received total differs from receipt history');
    const returned = rows('material_transfer_events')
        .filter((e) => e.transfer_id === t.id && ['Returned', 'Return reversed'].includes(e.action))
        .reduce((n, e) => n + (e.action === 'Returned' ? 1 : -1) * Number(e.quantity), 0),
      lost = rows('material_transfer_losses')
        .filter((l) => l.transfer_id === t.id && l.status === 'Approved')
        .reduce((n, l) => n + Number(l.quantity), 0),
      pending = rows('material_transfer_losses')
        .filter((l) => l.transfer_id === t.id && l.status === 'Pending')
        .reduce((n, l) => n + Number(l.quantity), 0);
    if (
      Math.abs(returned - Number(t.returned || 0)) > 0.0000005 ||
      Math.abs(lost - Number(t.lost || 0)) > 0.0000005
    )
      add('Error', 'material_transfers', t.id, 'Resolution totals differ from return/loss history');
    if (received + returned + lost + pending - Number(t.quantity) > 0.0000005)
      add('Error', 'material_transfers', t.id, 'Resolved and reserved quantities exceed dispatch');
  }
  for (const ev of rows('material_transfer_events'))
    if (!maps.material_transfers?.has(ev.transfer_id))
      add('Error', 'material_transfer_events', ev.id, 'Transfer link is missing');
  // Equipment may have moved to another site; its historical logs retain their original project.
  for (const transfer of rows('equipment_transfers'))
    for (const key of ['from_project_id', 'to_project_id'])
      if (!maps.projects?.has(transfer[key]))
        add('Error', 'equipment_transfers', transfer.id, 'Transfer project is missing');
  const allocated = new Map(),
    used = new Map();
  for (const a of rows('payment_allocations')) {
    const bill = maps.bills?.get(a.bill_id),
      payment = maps.payments?.get(a.payment_id);
    if (!bill || !payment) continue;
    if (
      bill.party_id !== payment.party_id ||
      bill.project_id !== payment.project_id ||
      payment.direction !== (bill.type === 'Purchase' ? 'Paid' : 'Received')
    )
      add(
        'Error',
        'payment_allocations',
        a.id,
        'Bill and payment differ in party, project or direction',
      );
    if (payment.status === 'Posted') {
      allocated.set(bill.id, (allocated.get(bill.id) || 0) + cents(a.amount));
      used.set(payment.id, (used.get(payment.id) || 0) + cents(a.amount));
    }
  }
  for (const b of rows('bills'))
    if ((allocated.get(b.id) || 0) > cents(b.total))
      add('Error', 'bills', b.id, 'Allocated settlements exceed bill total');
  for (const p of rows('payments'))
    if ((used.get(p.id) || 0) > cents(p.amount))
      add('Error', 'payments', p.id, 'Allocations exceed payment amount');
  for (const order of rows('purchase_orders')) {
    const received = rows('goods_receipts')
      .filter((r) => r.purchase_order_id === order.id)
      .reduce((n, r) => n + Number(r.accepted_quantity), 0);
    if (received > Number(order.quantity) + 0.000001)
      add('Error', 'purchase_orders', order.id, 'Accepted receipts exceed ordered quantity');
  }
  const effect = {
    Receipt: 1,
    Issue: -1,
    Return: 1,
    'Transfer in': 1,
    'Transfer out': -1,
    'Adjustment +': 1,
    'Adjustment -': -1,
  };
  for (const material of rows('materials')) {
    let stock = Number(material.opening_stock ?? material.stock ?? 0);
    for (const movement of rows('material_transactions').filter(
      (t) => t.material_id === material.id,
    )) {
      if (!Object.hasOwn(effect, movement.type))
        add('Error', 'material_transactions', movement.id, 'Unknown stock movement type');
      else stock += effect[movement.type] * Number(movement.quantity);
    }
    if (stock < -0.000001)
      add('Error', 'materials', material.id, 'Calculated site stock is negative');
  }
  for (const row of rows('equipment_logs'))
    if (Number(row.closing_meter) < Number(row.opening_meter))
      add('Error', 'equipment_logs', row.id, 'Closing meter is below opening meter');
  const sourceTypes = {
    tasks: 'tasks',
    reports: 'daily_reports',
    materials: 'material_transactions',
    equipment: 'equipment_logs',
    expenses: 'expenses',
    requests: 'procurement_requests',
    orders: 'purchase_orders',
  };
  for (const link of rows('work_package_links')) {
    const record = maps[sourceTypes[link.entity_type]]?.get(link.entity_id);
    if (!record) add('Error', 'work_package_links', link.id, 'Allocated source record is missing');
    else if (record.project_id !== link.project_id)
      add('Error', 'work_package_links', link.id, 'Allocation source belongs to another project');
  }
  for (const link of rows('expense_bill_links')) {
    const expense = maps.expenses?.get(link.expense_id),
      bill = maps.bills?.get(link.bill_id);
    if (
      expense &&
      bill &&
      (expense.status !== 'Approved' ||
        bill.status !== 'Posted' ||
        cents(expense.amount) !== cents(bill.total))
    )
      add(
        'Warning',
        'expense_bill_links',
        link.id,
        'Expense/bill match is stale and needs reconciliation',
      );
  }
  for (const [table, count] of Object.entries(runtimeOnly))
    if (count)
      add(
        'Warning',
        table,
        '',
        `${count} records are not confirmed in normal persisted module files; capture a recovery archive before restart`,
      );
  if (mode === 'demo')
    add(
      'Warning',
      'deployment',
      '',
      'Demo mode: PostgreSQL migration and a staging restore test remain pending',
    );
  const sum = (name, predicate, key) =>
      money(
        rows(name)
          .filter(predicate)
          .reduce((n, r) => n + cents(r[key]), 0),
      ),
    errors = issues.filter((i) => i.severity === 'Error').length;
  return {
    checked_at: new Date().toISOString(),
    mode,
    status: errors ? 'Structural issues detected' : 'No structural errors detected in these checks',
    restore_tested: false,
    inventory: Object.entries(tables).map(([table, rs]) => ({ table, count: rs.length })),
    summary: { errors, warnings: issues.filter((i) => i.severity === 'Warning').length },
    control_totals: {
      posted_purchase_bills: sum(
        'bills',
        (r) => r.status === 'Posted' && r.type === 'Purchase',
        'total',
      ),
      posted_sales_bills: sum('bills', (r) => r.status === 'Posted' && r.type === 'Sale', 'total'),
      posted_cash_paid: sum(
        'payments',
        (r) => r.status === 'Posted' && r.direction === 'Paid',
        'amount',
      ),
      posted_cash_received: sum(
        'payments',
        (r) => r.status === 'Posted' && r.direction === 'Received',
        'amount',
      ),
      recorded_labour_earned: sum('labour_attendance', (r) => r.status === 'Recorded', 'earned'),
      recorded_labour_paid: sum('labour_payments', (r) => r.status === 'Recorded', 'amount'),
    },
    issues,
  };
}
const baseTables = [
  'user_dashboard_layouts',
  'approval_reminder_policy',
  'approval_workflows',
  'approval_instances',
  'approval_decisions',
  'approval_delegations',
  'project_documents',
  'projects',
  'users',
  'project_members',
  'staff',
  'attendance',
  'daily_reports',
  'tasks',
  'materials',
  'equipment',
  'expenses',
  'parties',
  'project_customer_links',
  'customer_payment_plans',
  'bills',
  'payments',
  'payment_allocations',
  'ledger_accounts',
  'journal_vouchers',
  'journal_lines',
  'accounting_periods',
  'tds_entries',
  'bank_statement_lines',
  'project_milestones',
  'cost_codes',
  'boq_items',
  'work_measurements',
  'variation_orders',
  'subcontract_orders',
  'subcontract_claims',
  'store_issue_requests',
  'procurement_requests',
  'procurement_rfqs',
  'procurement_quotations',
  'procurement_sourcing_events',
  'client_progress_certificates',
  'client_progress_certificate_events',
  'purchase_orders',
  'goods_receipts',
  'material_transactions',
  'material_stock_counts',
  'equipment_logs',
  'equipment_transfers',
  'equipment_requests',
  'equipment_fuel_requests',
  'equipment_maintenance_requests',
  'equipment_expense_reviews',
  'task_messages',
  'task_events',
  'cost_source_decisions',
  'cost_plan_revisions',
  'cost_control_events',
  'cash_forecast_revisions',
  'site_report_packages',
  'project_correspondence',
  'project_correspondence_events',
  'labour_attendance_reviews',
  'payroll_batches',
  'payroll_lines',
  'payroll_attendance',
  'payroll_events',
  'material_use_events',
  'material_use_history',
  'material_transfers',
  'material_transfer_events',
  'material_transfer_losses',
  'material_transfer_corrections',
  'milestone_messages',
];
export function createDataReadiness({
  pool,
  memory,
  root,
  gate,
  labour,
  reports,
  quality,
  laboratoryTests,
  safety,
  workPackages,
  projectCosts,
}) {
  return {
    async run(user) {
      const check = async (db) => {
        const tables = {},
          extraIssues = [];
        for (const table of baseTables) {
          const source = db
            ? (
                await db.query(
                  table === 'users'
                    ? 'SELECT id,email,username FROM users LIMIT 100001'
                    : 'SELECT * FROM ' + table + ' LIMIT 100001',
                )
              ).rows
            : memory[table] || [];
          if (source.length > 100000)
            extraIssues.push({
              severity: 'Error',
              table,
              record_id: '',
              message: 'Audit row limit reached; use an offline database audit for this table',
            });
          tables[table] = structuredClone(source.slice(0, 100000));
        }
        if (db) {
          for (const table of [
            'labour_workers',
            'labour_attendance',
            'labour_payments',
            'daily_report_events',
            'quality_inspections',
            'laboratory_tests',
            'laboratory_test_events',
            'safety_records',
            'work_package_links',
            'expense_bill_links',
          ])
            tables[table] = (await db.query('SELECT * FROM ' + table + ' LIMIT 100001')).rows;
        } else {
          Object.assign(tables, await labour.auditData());
          tables.daily_report_events = await reports.auditEvents();
          tables.quality_inspections = (
            await quality.handle({ method: 'GET', user, allowed: () => true })
          ).records;
          if (laboratoryTests) Object.assign(tables, await laboratoryTests.auditRows());
          else {
            tables.laboratory_tests = memory.laboratory_tests || [];
            tables.laboratory_test_events = memory.laboratory_test_events || [];
          }
          tables.safety_records = (
            await safety.handle({ method: 'GET', user, allowed: () => true })
          ).records;
          tables.work_package_links = await workPackages.auditRows();
          tables.expense_bill_links = await projectCosts.auditRows();
        }
        for (const [table, rs] of Object.entries(tables))
          if (rs.length > 100000) {
            extraIssues.push({
              severity: 'Error',
              table,
              record_id: '',
              message: 'Audit row limit reached; checks are incomplete for this table',
            });
            tables[table] = rs.slice(0, 100000);
          }
        const runtimeOnly = {};
        if (!db) {
          runtimeOnly.staff = tables.staff.length;
          runtimeOnly.attendance = tables.attendance.length;
          const codes = new Set();
          try {
            for (const name of await readdir(root))
              if (
                [
                  'users.json',
                  'branding.json',
                  'commerce.json',
                  'labour.json',
                  'daily-reports.json',
                  'timeline.json',
                  'site-resources.json',
                  'procurement.json',
                  'project-controls.json',
                  'work-packages.json',
                  'cost-reconciliation.json',
                  'quality.json',
                  'laboratory-tests.json',
                  'safety.json',
                ].includes(name)
              ) {
                try {
                  const saved = JSON.parse(await readFile(resolve(root, name), 'utf8'));
                  for (const p of saved.projects || []) if (p.code) codes.add(p.code);
                } catch {
                  extraIssues.push({
                    severity: 'Error',
                    table: 'local_files',
                    record_id: name,
                    message: 'Persisted module file could not be parsed',
                  });
                }
              }
          } catch {
            extraIssues.push({
              severity: 'Warning',
              table: 'local_files',
              record_id: '',
              message: 'Persisted module files could not be inventoried',
            });
          }
          runtimeOnly.projects = tables.projects.filter((p) => !codes.has(p.code)).length;
        }
        for (const row of tables.project_documents || []) {
          if (!Array.isArray(row.versions) || row.versions.length !== Number(row.version))
            extraIssues.push({
              severity: 'Error',
              table: 'project_documents',
              record_id: row.id,
              message: 'Document revision count differs from current version',
            });
        }
        const media = new Map(),
          addFiles = (files, dir, table, id) => {
            for (const meta of files || [])
              if (meta?.file) media.set(dir + '/' + meta.file, { meta, dir, table, id });
          };
        const tasks = (snapshots, table, id) => {
          for (const task of snapshots || [])
            for (const message of task.messages || [])
              addFiles(message.attachments, 'task-files', table, id);
        };
        for (const report of tables.daily_reports) {
          addFiles(report.attachments, 'report-media', 'daily_reports', report.id);
          tasks(report.task_snapshots, 'daily_reports', report.id);
        }
        for (const message of tables.milestone_messages || [])
          addFiles(message.attachments, 'task-files', 'milestone_messages', message.id);
        for (const message of tables.task_messages)
          addFiles(message.attachments, 'task-files', 'task_messages', message.id);
        for (const event of tables.daily_report_events) {
          addFiles(event.snapshot?.attachments, 'report-media', 'daily_report_events', event.id);
          tasks(event.snapshot?.completed_tasks, 'daily_report_events', event.id);
        }
        for (const doc of tables.project_documents || [])
          addFiles(doc.versions, 'task-files', 'project_documents', doc.id);
        for (const p of tables.labour_payments || [])
          addFiles(p.proof, 'task-files', 'labour_payments', p.id);
        for (const table of ['quality_inspections', 'safety_records'])
          for (const row of tables[table]) addFiles(row.attachments, 'task-files', table, row.id);
        for (const row of tables.laboratory_tests || [])
          addFiles(row.attachments, 'task-files', 'laboratory_tests', row.id);
        let checkedFiles = 0;
        for (const { meta, dir, table, id } of media.values()) {
          if (++checkedFiles > 10000) {
            extraIssues.push({
              severity: 'Error',
              table: 'media',
              record_id: '',
              message: 'Evidence audit limit reached; media checks are incomplete',
            });
            break;
          }
          try {
            if (!/^[0-9a-f-]{36}\.[a-z0-9]+$/i.test(meta.file)) throw Error();
            const directory = await lstat(resolve(root, dir));
            if (directory.isSymbolicLink() || !directory.isDirectory()) throw Error();
            const stat = await lstat(resolve(root, dir, meta.file));
            if (!stat.isFile() || stat.isSymbolicLink() || Number(meta.size) !== stat.size)
              throw Error();
          } catch {
            extraIssues.push({
              severity: 'Error',
              table,
              record_id: id,
              message: 'Referenced evidence file is missing, unsafe or has a different size',
            });
          }
        }
        return auditBusinessData(tables, {
          mode: db ? 'postgresql' : 'demo',
          runtimeOnly,
          extraIssues,
        });
      };
      if (!pool) return gate.snapshot(() => check(null));
      const db = await pool.connect();
      try {
        await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
        const result = await check(db);
        await db.query('COMMIT');
        return result;
      } catch (error) {
        await db.query('ROLLBACK');
        throw error;
      } finally {
        db.release();
      }
    },
  };
}
