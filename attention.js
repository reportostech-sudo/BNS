import { canReviewSubmission } from './public/review-access.js';
import { canIssueStore } from './store-issue-requests.js';
import { formatQuantity } from './public/ui-utils.js';
import { can, equipmentAccessScope, hasCompanyAccountingScope } from './access.js';
import { canManageInsurance } from './equipment-insurance.js';

const day = (value) => String(value || '').slice(0, 10);
const timestamp = (value) =>
  value && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
const equipmentTables = new Set([
  'equipment',
  'equipment_logs',
  'equipment_fuel_requests',
  'equipment_maintenance_requests',
  'equipment_insurance_claims',
]);
function insuranceDeadline(expiry, today) {
  const days = (Date.parse(expiry) - Date.parse(today)) / 86400000;
  if (!days) return 'Expires today';
  const count = Math.abs(days);
  return `${count} ${count === 1 ? 'day' : 'days'} ${days > 0 ? 'remaining' : 'overdue'}`;
}
export function createAttention({
  pool,
  memory,
  records,
  commerce,
  materialTransfers,
  labour,
  quality,
  laboratoryTests,
  safety,
  siteAdvances,
}) {
  return async function attention(user, scope) {
    const accountingScope = hasCompanyAccountingScope(user) ? null : scope;
    const equipmentScope = equipmentAccessScope(user, scope);
    const officeCanReview = hasCompanyAccountingScope(user);
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kathmandu' }).format(
      new Date(),
    );
    const labourData =
      !pool && labour && can(user, 'verify:attendance') && can(user, 'view:labour')
        ? await labour.auditData()
        : null;
    const projects = await records.list('projects', { scope: accountingScope });
    const name = (id) =>
      id === null
        ? 'Head Office'
        : projects.find((project) => project.id === id)?.name || 'Assigned project';
    const allowed = (id) => !scope || scope.has(id);
    const items = [];
    const add = (row, title, detail, target, kind, reviewer, due) =>
      items.push({
        id: row.id,
        projectId: row.project_id,
        title,
        detail: name(row.project_id) + ' · ' + detail,
        target,
        kind,
        reviewer,
        priority_reason:
          kind === 'safety' && Number(row.risk_score) >= 15
            ? 'High-risk safety item'
            : row.schedule_impact || row.blocker_reason
              ? 'Schedule impact recorded'
              : null,
        review_required: Boolean(row.review_required),
        created_at: timestamp(row.created_at || row.submitted_at),
        due_date: due || null,
        overdue: Boolean(due && day(due) < today),
        ...(row.deadline_label ? { deadline_label: row.deadline_label } : {}),
      });
    async function rows(
      table,
      columns,
      condition,
      predicate,
      rowScope = table === 'expenses'
        ? accountingScope
        : equipmentTables.has(table)
          ? equipmentScope
          : scope,
    ) {
      if (!pool && table === 'quality_inspections' && quality)
        return (await quality.handle({ method: 'GET', user, allowed })).records.filter(predicate);
      if (!pool && table === 'safety_records' && safety)
        return (await safety.handle({ method: 'GET', user, allowed })).records.filter(predicate);
      if (!pool && table === 'laboratory_tests' && laboratoryTests)
        return (await laboratoryTests.handle({ method: 'GET', user, allowed })).records.filter(
          predicate,
        );
      if (!pool)
        return (labourData?.[table] || memory[table] || []).filter(
          (row) => (!rowScope || rowScope.has(row.project_id)) && predicate(row),
        );
      const params = rowScope ? [[...rowScope]] : [];
      const scoped = rowScope
        ? ` AND (project_id=ANY($1::uuid[])${rowScope.has(null) ? ' OR project_id IS NULL' : ''})`
        : '';
      return (
        await pool.query(`SELECT ${columns} FROM ${table} WHERE ${condition}${scoped}`, params)
      ).rows;
    }
    const jobs = [];
    function review(
      permission,
      table,
      fields,
      condition,
      predicate,
      title,
      label,
      target,
      kind,
      actor = 'submitted_by',
      reviewer = 'Authorized project reviewer',
    ) {
      if (!can(user, permission)) return;
      jobs.push(
        rows(
          table,
          'id,project_id,' +
            ([
              'procurement_requests',
              'client_progress_certificates',
              'work_measurements',
              'variation_orders',
              'subcontract_claims',
              'material_stock_counts',
              'equipment_requests',
            ].includes(table)
              ? table === 'equipment_requests'
                ? 'requested_at AS created_at'
                : 'submitted_at AS created_at'
              : 'created_at') +
            ',' +
            fields,
          condition,
          predicate,
        ).then((list) => {
          for (const row of list)
            if (
              ((user.role === 'director' &&
                ['procurement_requests', 'procurement_rfqs'].includes(table)) ||
                canReviewSubmission(user, ...[].concat(actor).map((field) => row[field]))) &&
              canReviewSubmission(user, row.updated_by)
            )
              add(
                { ...row, review_required: true },
                typeof title === 'function' ? title(row) : title,
                label(row),
                target,
                kind,
                reviewer,
                row.due_date,
              );
        }),
      );
    }
    review(
      'approve:quality',
      'laboratory_tests',
      'sample_reference,outcome,submitted_by,updated_by,due_date',
      "status='Pending verification'",
      (row) => row.status === 'Pending verification',
      'Laboratory result awaiting verification',
      (row) => row.sample_reference + ' · ' + row.outcome,
      'Quality & inspections',
      'lab-test',
    );
    review(
      'approve:daily_reports',
      'daily_reports',
      'activity,submitted_by,updated_by',
      "status='Pending'",
      (r) => r.status === 'Pending',
      'Report awaiting review',
      (r) => r.activity,
      'Approvals',
      'report',
    );
    if (can(user, 'verify:site_reports') || can(user, 'approve:daily_reports'))
      jobs.push(
        rows(
          'site_report_packages',
          'id,project_id,report_date,version,status,created_at,submitted_at,created_by,verified_by',
          "status IN ('Draft', 'Pending')",
          (row) => ['Draft', 'Pending'].includes(row.status),
        ).then((list) => {
          for (const row of list) {
            const draft = row.status === 'Draft';
            const actionable = draft
              ? can(user, 'verify:site_reports')
              : can(user, 'approve:daily_reports') &&
                canReviewSubmission(user, row.created_by, row.verified_by);
            if (actionable)
              add(
                { ...row, created_at: row.submitted_at || row.created_at, review_required: true },
                draft
                  ? 'Daily site report awaiting verification'
                  : 'Daily site report awaiting approval',
                day(row.report_date) + ' · Version ' + row.version,
                'Site report builder',
                draft ? 'site-report-verification' : 'site-report-approval',
                draft ? 'Authorized project verifier' : 'Authorized report approver',
              );
          }
        }),
      );
    review(
      'approve:expenses',
      'expenses',
      'description,submitted_by',
      "status='Pending' AND funding_source IS NULL",
      (r) => r.status === 'Pending' && !r.funding_source,
      'Expense awaiting approval',
      (r) => r.description,
      'Approvals',
      'approval:expenses',
    );
    if (siteAdvances && can(user, 'approve:site_advances'))
      jobs.push(
        siteAdvances.pendingReviews(user, accountingScope).then((pending) => {
          for (const row of pending)
            add(
              { ...row, review_required: true },
              'Site advance bill awaiting your review',
              row.bill_reference + ' · ' + row.payee,
              'Site advances',
              'site-advance-bill',
              'Assigned Head Office reviewer',
            );
        }),
      );
    const canPayOffice =
      officeCanReview && can(user, 'create:payments') && can(user, 'view:expenses');
    const canApproveOffice =
      officeCanReview && can(user, 'approve:expenses') && can(user, 'view:expenses');
    if (canPayOffice || canApproveOffice)
      jobs.push(
        rows(
          'expenses',
          'id,project_id,description,payment_recipient,status,submitted_by,created_at,reviewed_at',
          "funding_source='head_office' AND (status='Pending' OR (status='Approved' AND paid_on IS NULL))",
          (row) =>
            row.funding_source === 'head_office' &&
            (row.status === 'Pending' || (row.status === 'Approved' && !row.paid_on)),
        ).then((entries) => {
          for (const row of entries) {
            const pending = row.status === 'Pending';
            if (
              pending
                ? !canApproveOffice || !canReviewSubmission(user, row.submitted_by)
                : !canPayOffice
            )
              continue;
            add(
              {
                ...row,
                review_required: pending,
                created_at: pending ? row.created_at : row.reviewed_at,
              },
              pending
                ? 'Head Office payment request awaiting approval'
                : 'Head Office expense ready for payment',
              row.description + ' · ' + row.payment_recipient,
              'Finance',
              pending ? 'head-office-expense' : 'head-office-payment',
              pending ? 'Head Office approver' : 'Head Office accounts',
            );
          }
        }),
      );
    review(
      'approve:client_certificates',
      'client_progress_certificates',
      'certificate_no,submitted_by',
      "status='Pending'",
      (r) => r.status === 'Pending',
      'Client IPC awaiting independent approval',
      (r) => r.certificate_no,
      'Project controls',
      'client_certificate',
    );
    for (const [table, field, title, kind] of [
      ['work_measurements', 'reference', 'Work measurement awaiting approval', 'measurement'],
      ['variation_orders', 'variation_no', 'Variation awaiting approval', 'variation'],
      [
        'subcontract_claims',
        'claim_no',
        'Subcontract claim awaiting approval',
        'subcontract_claim',
      ],
    ]) {
      if (table === 'subcontract_claims' && !can(user, 'view:project_values')) continue;
      review(
        'approve:measurements',
        table,
        field + ',submitted_by',
        "status='Pending'",
        (row) => row.status === 'Pending',
        title,
        (row) => row[field],
        'Project controls',
        kind,
      );
    }
    review(
      'allocate:equipment',
      'equipment_requests',
      'request_no,machine_type,requested_by,required_from AS due_date',
      "status='Pending'",
      (r) => r.status === 'Pending',
      'Machine request awaiting allocation',
      (r) => r.request_no + ' · ' + r.machine_type,
      'Equipment',
      'equipment-request',
      'requested_by',
      'Authorized equipment allocator',
    );
    review(
      'approve:equipment_logs',
      'equipment_logs',
      'work_description,created_by',
      "approval_status='Pending'",
      (r) => r.approval_status === 'Pending',
      'Equipment log awaiting review',
      (r) => r.work_description || 'Daily log',
      'Approvals',
      'approval:equipment_logs',
      'created_by',
    );
    review(
      'approve:equipment_logs',
      'equipment_fuel_requests',
      'purpose',
      "status='Pending'",
      (r) => r.status === 'Pending',
      'Fuel request awaiting approval',
      (r) => r.purpose,
      'Approvals',
      'approval:fuel_requests',
      [],
    );
    review(
      'approve:equipment_logs',
      'equipment_maintenance_requests',
      'issue',
      "status='Pending'",
      (r) => r.status === 'Pending',
      'Maintenance awaiting approval',
      (r) => r.issue,
      'Approvals',
      'approval:maintenance_requests',
      [],
    );
    review(
      'verify:procurement',
      'procurement_requests',
      'request_no,item_description,submitted_by',
      "status='Pending Verification'",
      (r) => r.status === 'Pending Verification',
      'Material request awaiting project verification',
      (r) => r.request_no + ' · ' + r.item_description,
      'Procurement',
      'procurement',
      'submitted_by',
    );
    review(
      'approve:procurement',
      'procurement_requests',
      'request_no,item_description,submitted_by,verified_by',
      "status='Head Office Review'",
      (r) => r.status === 'Head Office Review',
      'Verified material request awaiting Head Office approval',
      (r) => r.request_no + ' · ' + r.item_description,
      'Procurement',
      'procurement',
      ['submitted_by', 'verified_by'],
    );
    if (can(user, 'view:resource_costs'))
      review(
        'approve:sourcing',
        'procurement_rfqs',
        'rfq_no,recommended_by',
        "status='Pending Award'",
        (r) => r.status === 'Pending Award',
        'Supplier award awaiting approval',
        (r) => r.rfq_no,
        'Procurement',
        'sourcing_award',
        'recommended_by',
      );
    if (can(user, 'approve:payroll') && can(user, 'view:labour_pay'))
      review(
        'approve:payroll',
        'payroll_batches',
        'number,created_by',
        "status='Pending'",
        (r) => r.status === 'Pending',
        'Payroll awaiting independent approval',
        (r) => r.number,
        'Labour & attendance',
        'payroll',
        'created_by',
      );
    if (can(user, 'verify:attendance') && can(user, 'view:labour'))
      review(
        'verify:attendance',
        'labour_attendance',
        'work_date,created_by',
        "status='Recorded' AND verification_status IN ('Pending','Legacy')",
        (r) =>
          r.status === 'Recorded' &&
          ['Pending', 'Legacy'].includes(r.verification_status || 'Legacy'),
        'Attendance awaiting site verification',
        (r) => day(r.work_date),
        'Labour & attendance',
        'attendance',
        'created_by',
      );
    for (const [table, permission, closed, target, kind] of [
      ['safety_records', 'view:safety', 'Closed', 'Safety & risks', 'safety'],
      ['quality_inspections', 'view:quality', 'Passed', 'Quality & inspections', 'quality'],
    ])
      if (can(user, permission))
        jobs.push(
          rows(
            table,
            'id,project_id,title,status,responsible_person,due_date,created_at,requested_by,updated_by' +
              (kind === 'safety' ? ',risk_score' : ''),
            `status<>'${closed}'`,
            (r) => r.status !== closed,
          ).then((list) => {
            for (const row of list)
              add(
                {
                  ...row,
                  review_required:
                    can(user, 'approve:' + kind) &&
                    canReviewSubmission(user, row.requested_by, row.updated_by) &&
                    (kind === 'safety'
                      ? row.status === 'Ready for closure'
                      : ['Requested', 'Ready for reinspection'].includes(row.status)),
                },
                kind === 'safety' ? 'Safety: ' + row.title : 'Quality: ' + row.title,
                row.status + ' · ' + row.responsible_person + ' · Due ' + day(row.due_date),
                target,
                kind,
                row.responsible_person || 'Authorized project reviewer',
                row.due_date,
              );
          }),
        );
    if (can(user, 'create:tasks') || can(user, 'comment:tasks'))
      jobs.push(
        rows(
          'tasks',
          'id,project_id,title,assignee,due_date,created_at',
          `status<>'Done' AND due_date<'${today}'`,
          (r) => r.status !== 'Done' && day(r.due_date) < today,
        ).then((list) => {
          for (const row of list)
            add(
              row,
              'Overdue task: ' + row.title,
              'Due ' + day(row.due_date),
              'Tasks',
              'task',
              row.assignee,
              row.due_date,
            );
        }),
      );
    if (can(user, 'manage:timeline'))
      jobs.push(
        rows(
          'project_milestones',
          'id,project_id,title,progress,end_date,blocker_reason,blocker_owner,blocker_due,NULL::timestamptz AS created_at',
          `progress<100 AND (end_date<'${today}' OR blocker_reason<>'')`,
          (r) => Number(r.progress) < 100 && (day(r.end_date) < today || r.blocker_reason),
        ).then((list) => {
          for (const row of list)
            add(
              row,
              (row.blocker_reason ? 'Blocked stage: ' : 'Overdue milestone: ') + row.title,
              row.blocker_reason || row.progress + '% complete',
              'Projects',
              'stage',
              row.blocker_owner || 'Project manager',
              row.blocker_due || row.end_date,
            );
        }),
      );
    if (can(user, 'create:materials') || can(user, 'receive:goods'))
      jobs.push(
        rows(
          'materials',
          'id,project_id,name,stock,unit,minimum',
          'stock<minimum AND active=true',
          (r) => r.active !== false && Number(r.stock) < Number(r.minimum),
        ).then((list) => {
          for (const row of list)
            add(
              row,
              'Low stock: ' + row.name,
              row.stock + ' ' + row.unit + ' available · Minimum ' + row.minimum,
              'Materials',
              'stock',
              'Store team',
            );
        }),
      );
    if (canIssueStore(user))
      jobs.push(
        rows(
          'store_issue_requests',
          'id,project_id,request_no,purpose,required_date,created_at',
          "status IN ('Pending','Partially issued')",
          (r) => ['Pending', 'Partially issued'].includes(r.status),
        ).then((list) => {
          for (const row of list)
            add(
              row,
              'Stock handover requested',
              row.request_no + ' · ' + row.purpose,
              'Materials',
              'store',
              'Store team',
              row.required_date,
            );
        }),
      );
    if (can(user, 'view:commerce'))
      jobs.push(
        (async () => {
          const [orders, receipts, bills] = await Promise.all([
            rows(
              'purchase_orders',
              'id,project_id,po_no,supplier_name',
              'true',
              () => true,
              accountingScope,
            ),
            rows(
              'goods_receipts',
              'id,project_id,purchase_order_id,accepted_quantity',
              'true',
              () => true,
              accountingScope,
            ),
            rows(
              'bills',
              'id,project_id,purchase_order_id,status,lines',
              "type='Purchase' AND status<>'Voided'",
              (r) => r.type === 'Purchase' && r.status !== 'Voided',
              accountingScope,
            ),
          ]);
          for (const order of orders) {
            const accepted = receipts
              .filter((r) => r.purchase_order_id === order.id)
              .reduce((n, r) => n + Number(r.accepted_quantity), 0);
            if (accepted <= 0) continue;
            const bill = bills.find((b) => b.purchase_order_id === order.id);
            const stage = !bill
              ? 'Awaiting invoice'
              : bill.status === 'Draft'
                ? 'Invoice verification'
                : Math.abs(
                      (bill.lines || []).reduce((n, l) => n + Number(l.quantity), 0) - accepted,
                    ) > 0.000001
                  ? 'Receipt changed · review'
                  : '';
            if (stage)
              add(
                order,
                'Received PO · ' + stage,
                order.po_no + ' · ' + order.supplier_name,
                'Accounts',
                'invoice',
                'Accounts team',
              );
          }
        })(),
      );
    if (
      pool &&
      can(user, 'create:materials') &&
      (can(user, 'approve:transfer_corrections') || can(user, 'approve:transfer_losses'))
    )
      jobs.push(
        materialTransfers.handle({ method: 'GET', user, allowed }).then((data) => {
          for (const [key, title] of [
            ['corrections', 'Transfer correction awaiting review'],
            ['losses', 'Transfer loss awaiting review'],
          ])
            for (const row of data[key] || [])
              if (row.can_review)
                add(
                  {
                    ...row,
                    project_id:
                      row.project_id ||
                      data.transfers.find((transfer) => transfer.id === row.transfer_id)
                        ?.source_project_id,
                  },
                  title,
                  row.note,
                  'Materials',
                  'transfer',
                  'Independent project reviewer',
                );
        }),
      );
    review(
      'manage:material_use',
      'material_use_events',
      'type,reference,note,created_by',
      "status='Pending'",
      (row) => row.status === 'Pending',
      (row) =>
        ({
          Consumed: 'Material consumption awaiting review',
          Waste: 'Material waste awaiting review',
          Returned: 'Material return awaiting review',
        })[row.type] || 'Material use awaiting review',
      (row) => row.reference + ' · ' + row.note,
      'Materials',
      'material-use',
      'created_by',
      'Independent project reviewer',
    );
    review(
      'approve:stock_counts',
      'material_stock_counts',
      'count_no,variance_quantity,submitted_by',
      "status='Pending'",
      (r) => r.status === 'Pending',
      'Physical stock count awaiting review',
      (r) =>
        `${r.count_no} · variance ${Number(r.variance_quantity) > 0 ? '+' : ''}${formatQuantity(r.variance_quantity)}`,
      'Materials',
      'stock-count',
    );
    if (can(user, 'view:correspondence'))
      jobs.push(
        rows(
          'project_correspondence',
          'id,project_id,kind,number,title,status,due_date,assigned_to,schedule_impact,created_by,submitted_at AS created_at',
          "status NOT IN ('Closed','Approved','Approved with comments','Rejected')",
          (r) => !['Closed', 'Approved', 'Approved with comments', 'Rejected'].includes(r.status),
        ).then((list) => {
          for (const row of list) {
            if (
              row.status === 'Submitted' &&
              can(user, 'review:correspondence') &&
              canReviewSubmission(user, row.created_by)
            )
              add(
                row,
                `${row.kind} awaiting response: ${row.number}`,
                row.title,
                'RFIs & submittals',
                'correspondence',
                'Technical reviewer',
                row.due_date,
              );
            else if (row.schedule_impact || day(row.due_date) <= today)
              add(
                row,
                `${row.kind} ${day(row.due_date) < today ? 'overdue' : 'may affect programme'}: ${row.number}`,
                row.title,
                'RFIs & submittals',
                'correspondence',
                row.assigned_to || 'Responsible person',
                row.due_date,
              );
          }
        }),
      );
    if (
      can(user, 'create:equipment') ||
      can(user, 'submit:equipment_logs') ||
      can(user, 'approve:equipment_logs')
    )
      jobs.push(
        rows(
          'equipment',
          'id,project_id,name,registration,insurance_expiry,tax_expiry,fitness_expiry,NULL::date AS next_service_date',
          'active=true',
          (r) => r.active !== false,
        ).then((list) => {
          const horizon = new Date(today + 'T12:00:00Z');
          horizon.setUTCDate(horizon.getUTCDate() + 30);
          for (const row of list)
            for (const [key, label] of [
              ['insurance_expiry', 'Insurance'],
              ['tax_expiry', 'Tax renewal'],
              ['fitness_expiry', 'Fitness renewal'],
              ['next_service_date', 'Service'],
            ])
              if (row[key] && day(row[key]) <= horizon.toISOString().slice(0, 10)) {
                const expiry = day(row[key]);
                add(
                  {
                    ...row,
                    id: row.id + ':' + key,
                    deadline_label:
                      key === 'insurance_expiry' ? insuranceDeadline(expiry, today) : undefined,
                  },
                  label + ' ' + (expiry < today ? 'overdue' : 'due soon') + ': ' + row.name,
                  row.registration || row.name,
                  'Equipment',
                  'equipment',
                  'Equipment team',
                  expiry,
                );
              }
        }),
      );
    if (canManageInsurance(user))
      jobs.push(
        rows(
          'equipment_insurance_claims',
          'id,project_id,equipment_name,registration,status,created_at,filing_deadline,follow_up_date,owner_name',
          "status IN ('To file', 'Submitted', 'Under review', 'Approved')",
          (row) => ['To file', 'Submitted', 'Under review', 'Approved'].includes(row.status),
        ).then((claims) => {
          for (const claim of claims) {
            const deadline = claim.status === 'To file' ? day(claim.filing_deadline) : '';
            const followUp = day(claim.follow_up_date);
            if (claim.status !== 'To file' && (!followUp || followUp > today)) continue;
            const due = [deadline, followUp].filter(Boolean).sort()[0];
            const action =
              deadline && deadline < today
                ? 'Insurance filing deadline missed'
                : claim.status === 'To file'
                  ? 'Insurance claim to file'
                  : 'Insurance claim follow-up due';
            const detail = [
              claim.registration,
              deadline && 'File by ' + deadline,
              followUp && 'Follow up ' + followUp,
            ]
              .filter(Boolean)
              .join(' · ');
            add(
              claim,
              action + ' · ' + claim.equipment_name,
              detail,
              'Equipment',
              'insurance-claim',
              claim.owner_name || 'Equipment team',
              due,
            );
          }
        }),
      );
    if (commerce?.financeDeadlines)
      jobs.push(
        commerce
          .financeDeadlines(user, (id) => !accountingScope || accountingScope.has(id), today)
          .then((list) => {
            for (const row of list)
              add(
                row,
                row.label + ' · ' + row.reference,
                row.bank_name + ' · ' + row.owner,
                'Accounts',
                'finance-deadline',
                row.owner,
                row.due,
              );
          }),
      );
    await Promise.all(jobs);
    return items
      .map((item) => ({
        ...item,
        review_required:
          item.review_required ||
          [
            'report',
            'procurement',
            'payroll',
            'attendance',
            'transfer',
            'material-use',
            'correspondence',
          ].includes(item.kind) ||
          item.kind.startsWith('approval:'),
      }))
      .sort(
        (a, b) =>
          Number(b.priority_reason === 'High-risk safety item') -
            Number(a.priority_reason === 'High-risk safety item') ||
          Number(Boolean(b.priority_reason)) - Number(Boolean(a.priority_reason)) ||
          Number(b.overdue) - Number(a.overdue) ||
          String(a.due_date || '9999').localeCompare(String(b.due_date || '9999')) ||
          String(a.created_at || '').localeCompare(String(b.created_at || '')),
      );
  };
}
