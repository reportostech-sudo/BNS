import { formatQuantity } from './ui-utils.js';
import { loadStageChat } from './stage-chat.js?v=stagephotos2';
import { newSubmissionId } from './field-drafts.js?v=machineretry1';
const e = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const date = (v) => String(v || '').slice(0, 10),
  stamp = (v) =>
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kathmandu',
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(v));
const grid = (headers, rows) =>
  '<div class="table-wrap"><table><thead><tr>' +
  headers.map((h) => '<th>' + e(h) + '</th>').join('') +
  '</tr></thead><tbody>' +
  (rows.map((r) => '<tr>' + r.map((c) => '<td>' + c + '</td>').join('') + '</tr>').join('') ||
    '<tr><td colspan="' + headers.length + '" class="empty">No linked records yet.</td></tr>') +
  '</tbody></table></div>';
const field = (name, label, type = 'text', value = '', extra = '') =>
  '<label class="field">' +
  e(label) +
  '<input name="' +
  name +
  '" type="' +
  type +
  '" value="' +
  e(value) +
  '" ' +
  extra +
  ' required></label>';
export function stageWorkspaceTabs(can) {
  return [
    'Overview',
    ...([
      'comment:stages',
      'manage:timeline',
      'create:daily_reports',
      'approve:daily_reports',
      'create:tasks',
      'comment:tasks',
    ].some(can)
      ? ['Discussion']
      : []),
    'Work',
    ...([
      'create:equipment',
      'submit:equipment_logs',
      'approve:equipment_logs',
      'view:resource_costs',
    ].some(can)
      ? ['Equipment']
      : []),
    ...(can('view:labour') ? ['Workers'] : []),
    ...([
      'create:materials',
      'record:material_use',
      'manage:material_use',
      'create:procurement',
    ].some(can)
      ? ['Materials']
      : []),
    ...(can('view:expenses') ? ['Expenses'] : []),
  ];
}
export async function loadStageWorkspace(ctx) {
  const { root, stage: m, project: p, can, api, modal, close, refresh, toast, day, money } = ctx;
  if (!root || m.project_id !== p.id) return;
  const tabs = stageWorkspaceTabs(can),
    tab = tabs.includes(ctx.tab) ? ctx.tab : 'Overview',
    scope = (rs) => (rs || []).filter((r) => r.project_id === p.id && r.milestone_id === m.id),
    reports = scope(ctx.data.daily_reports),
    workers = scope(ctx.labour.attendance),
    expenses = scope(ctx.data.expenses),
    requests = scope(ctx.procurement.requests);
  root.innerHTML = `<div class="project-dashboard-page stage-workspace"><button class="linkbutton" id="stage-back">← Project timeline</button><div class="page-heading"><div><h1>${e(m.title)}</h1><p class="sub">${e(p.name)} · Stage workspace</p></div><strong class="badge">${e(m.progress)}% complete</strong></div><details class="stage-workspace-facts"><summary>Stage plan & details · ${date(m.start_date)} → ${date(m.end_date)}</summary><p>Target: ${e(m.target_working_days || 'Not set')} working days<br>Actual: ${date(m.actual_start) || 'Not started'} → ${date(m.actual_finish) || 'Not finished'}<br>${e(m.notes)}</p>${m.blocker_reason ? '<p class="form-error">Blocker: ' + e(m.blocker_reason) + ' · ' + e(m.blocker_owner) + '</p>' : ''}<div class="actions">${can('manage:timeline') ? '<button class="btn secondary" id="stage-plan">Edit plan / blockers</button>' : ''}</div></details><nav class="project-tabs" aria-label="Stage workspace tabs">${tabs.map((t) => '<button data-stage-tab="' + t + '" class="' + (t === tab ? 'active' : '') + '" aria-pressed="' + (t === tab) + '">' + t + '</button>').join('')}</nav><section id="stage-workspace-content" class="project-section" aria-live="polite"></section></div>`;
  root.querySelector('#stage-back').onclick = ctx.onBack;
  root.querySelector('#stage-plan')?.addEventListener('click', ctx.onPlan);
  root
    .querySelectorAll('[data-stage-tab]')
    .forEach((b) => (b.onclick = () => ctx.onTab(b.dataset.stageTab)));
  const content = root.querySelector('#stage-workspace-content');
  const enhance = () =>
    ctx.enhanceDataTables({
      root: content,
      csrf: ctx.csrf,
      company: ctx.company,
      page: m.title + ' · ' + tab,
      toast,
    });
  const form = (title, body, save) => {
    modal(
      '<form id="stage-entry-form"><div class="modal-header"><h2>' +
        e(title) +
        '</h2><button type="button" data-close>×</button></div><div class="form-grid">' +
        body +
        '</div><p class="form-error" role="alert"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">Save record</button></div></form>',
    );
    const f = document.querySelector('#stage-entry-form');
    f.onsubmit = async (event) => {
      event.preventDefault();
      event.submitter.disabled = true;
      try {
        const submitted = await save(Object.fromEntries(new FormData(f)));
        close();
        if (submitted?.offline_queued) return;
        await refresh();
        toast('Stage record saved');
      } catch (error) {
        f.querySelector('.form-error').textContent = error.message;
        event.submitter.disabled = false;
      }
    };
  };
  if (tab === 'Overview') {
    content.innerHTML = `<div class="actions">${can('manage:timeline') ? '<button class="btn" id="stage-progress">Update completion</button>' + (!m.actual_start && Number(m.progress) < 100 ? '<button class="btn secondary" id="stage-start">Start stage</button>' : '') : ''}</div><div class="project-metrics"><div class="project-metric"><small>Work reports</small><strong>${reports.length}</strong></div>${can('view:labour') ? '<div class="project-metric"><small>Workers recorded</small><strong>' + new Set(workers.filter((a) => a.status === 'Recorded').map((a) => a.worker_id)).size + '</strong></div>' : ''}${can('view:expenses') ? '<div class="project-metric"><small>Approved stage expenses</small><strong>' + e(money(expenses.filter((a) => a.status === 'Approved').reduce((n, a) => n + Number(a.amount), 0))) + '</strong></div>' : ''}</div><p class="accounts-note">Use the tabs to discuss work, record progress, mark attendance and track stage materials and expenses. Only explicitly linked records appear here; earlier untagged records remain in their original project sections.</p><details><summary>Stage change history · ${(m.history || []).length}</summary>${[
      ...(m.history || []),
    ]
      .reverse()
      .map(
        (h) =>
          '<p><strong>' +
          e(h.action) +
          ' · ' +
          e(h.actor_name) +
          '</strong><br><small>' +
          e(stamp(h.at)) +
          '</small><br>' +
          e(h.progress) +
          '% · ' +
          e(h.note || h.notes || '') +
          '</p>',
      )
      .join('')}</details>`;
    content.querySelector('#stage-progress')?.addEventListener('click', ctx.onProgress);
    content.querySelector('#stage-start')?.addEventListener('click', ctx.onStart);
  }
  if (tab === 'Work') {
    content.innerHTML =
      (can('create:daily_reports')
        ? '<button class="btn" id="stage-new-report">+ Daily work report</button>'
        : '') +
      grid(
        ['Date / activity', 'Status', 'Work notes'],
        reports
          .sort((a, b) => date(b.report_date).localeCompare(date(a.report_date)))
          .map((r) => [
            date(r.report_date) +
              '<br><button class="report-link" data-report="' +
              e(r.id) +
              '">' +
              e(r.activity) +
              '</button>',
            e(r.status),
            e(r.notes),
          ]),
      );
    content.querySelector('#stage-new-report')?.addEventListener('click', ctx.onReport);
    content
      .querySelectorAll('[data-report]')
      .forEach((b) => (b.onclick = () => ctx.onViewReport(b.dataset.report)));
    enhance();
  }
  if (tab === 'Workers') {
    content.innerHTML =
      (can('create:attendance')
        ? '<button class="btn" id="stage-attendance">+ Mark today’s attendance</button>'
        : '') +
      '<p class="accounts-note">Attendance remains linked after stage completion. To correct an entry, use the existing void-and-re-enter process in Labour.</p>' +
      grid(
        [
          'Date',
          'Worker',
          'Attendance / work',
          'Hours / OT',
          ...(can('view:labour_pay') ? ['Earned'] : []),
        ],
        workers
          .sort((a, b) => date(b.work_date).localeCompare(date(a.work_date)))
          .map((a) => [
            date(a.work_date),
            '<button class="report-link" data-worker="' +
              e(a.worker_id) +
              '">' +
              e(ctx.labour.workers.find((w) => w.id === a.worker_id)?.name || 'Worker') +
              '</button>',
            e(a.attendance_status) + ' · ' + e(a.status) + '<br>' + e(a.work_description),
            e(a.hours) + ' / ' + e(a.overtime_hours),
            ...(can('view:labour_pay') ? [e(money(a.earned))] : []),
          ]),
      );
    content.querySelector('#stage-attendance')?.addEventListener('click', ctx.onAttendance);
    content
      .querySelectorAll('[data-worker]')
      .forEach((b) => (b.onclick = () => ctx.onViewWorker(b.dataset.worker)));
    enhance();
  }
  if (tab === 'Equipment') {
    const resources = ctx.resources || { equipment: [], equipment_logs: [] },
      machines = (resources.equipment || []).filter((x) => x.project_id === p.id),
      logs = scope(resources.equipment_logs),
      costs = can('view:resource_costs');
    content.innerHTML =
      (can('create:equipment') || can('submit:equipment_logs')
        ? '<button class="btn" id="stage-machine-log">+ Record machine work</button>'
        : '') +
      '<p class="accounts-note">Approved and pending logs are shown separately by status. Hours are closing meter minus opening meter. Rental charges remain manually recorded; this does not automatically create a supplier bill.</p><h3>Machines assigned to this stage</h3>' +
      grid(
        ['Machine', 'Ownership / supplier', 'Operator'],
        machines
          .filter((x) => x.assigned_milestone_id === m.id)
          .map((x) => [
            e(x.name) + '<br>' + e(x.registration),
            e(x.ownership) + '<br>' + e(x.owner_supplier),
            e(x.operator_name),
          ]),
      ) +
      '<h3>Stage machine logs</h3>' +
      grid(
        [
          'Date',
          'Machine / operator',
          'Hours / meter usage',
          'Work',
          'Approval',
          ...(costs ? ['Hired-in charge'] : []),
        ],
        logs.map((l) => {
          const machine = (resources.equipment || []).find((x) => x.id === l.equipment_id);
          return [
            date(l.log_date),
            e(machine?.name || l.equipment_name || 'Equipment') + '<br>' + e(l.operator_name),
            e(Number(l.closing_meter) - Number(l.opening_meter)) +
              ' ' +
              e(machine?.meter_unit || l.meter_unit_snapshot || 'meter units') +
              '<br>' +
              e(l.opening_meter) +
              ' → ' +
              e(l.closing_meter),
            e(l.work_description),
            e(l.approval_status || 'Approved'),
            ...(costs ? [e(money(l.rental_charge))] : []),
          ];
        }),
      );
    content.querySelector('#stage-machine-log')?.addEventListener('click', () => {
      if (!machines.length)
        return toast(
          'No equipment is available for this project. Register or transfer a machine first.',
        );
      const submissionId = newSubmissionId();
      form(
        'Machine work · ' + m.title,
        '<label class="field wide">Machine<select name="equipment_id" required>' +
          machines
            .map(
              (x) =>
                '<option value="' +
                e(x.id) +
                '">' +
                e(x.name + ' · ' + x.registration) +
                '</option>',
            )
            .join('') +
          '</select></label>' +
          field('log_date', 'Log date', 'date', day) +
          '<label class="field">Status<select name="status"><option>Working</option><option>Idle</option><option>Breakdown</option><option>Maintenance</option><option>Mobilized</option><option>Demobilized</option></select></label>' +
          field('opening_meter', 'Opening meter', 'number', '0', 'min="0" step="0.01"') +
          field('closing_meter', 'Closing meter', 'number', '0', 'min="0" step="0.01"') +
          field('operator_name', 'Operator', 'text', ctx.user?.name || '') +
          (costs
            ? field('rental_charge', 'Hired-in charge (NPR)', 'number', '0', 'min="0" step="0.01"')
            : '') +
          '<label class="field wide">Work details<textarea name="work_description" maxlength="1000" rows="3" required></textarea></label><p class="accounts-note wide">This log is linked to ' +
          e(m.title) +
          '. Normal equipment log approval is still required.</p>',
        (body) =>
          api('site-resources/equipment-logs', 'POST', {
            ...body,
            milestone_id: m.id,
            reference: 'LOG-' + submissionId,
            submission_id: submissionId,
          }),
      );
      const f = document.querySelector('#stage-entry-form'),
        update = () => {
          const machine = machines.find((x) => x.id === f.elements.equipment_id.value),
            meter = Math.max(
              Number(machine?.hours || 0),
              ...(resources.equipment_logs || [])
                .filter((l) => l.equipment_id === machine?.id && l.approval_status !== 'Rejected')
                .map((l) => Number(l.closing_meter)),
            );
          f.elements.opening_meter.value = meter;
          f.elements.closing_meter.value = meter;
        };
      f.elements.equipment_id.onchange = update;
      update();
    });
    enhance();
  }
  if (tab === 'Expenses') {
    content.innerHTML =
      (can('create:expenses')
        ? '<button class="btn" id="stage-expense">+ Record stage expense</button>'
        : '') +
      '<p class="accounts-note">Expenses follow the existing approval process. Labour wages, supplier bills and these expense entries are separate ledgers and are not added together here.</p>' +
      grid(
        ['Date', 'Description', 'Category', 'Amount', 'Status'],
        expenses.map((a) => [
          date(a.expense_date),
          e(a.description),
          e(a.category),
          e(money(a.amount)),
          e(a.status),
        ]),
      );
    content.querySelector('#stage-expense')?.addEventListener('click', ctx.onExpense);
    enhance();
  }
  if (tab === 'Discussion') {
    await loadStageChat({ root: content, stage: m, api, user: ctx.user, modal });
  }
  if (tab === 'Materials')
    try {
      const materialAccess = [
          'create:materials',
          'record:material_use',
          'manage:material_use',
        ].some(can),
        use = materialAccess
          ? await api('projects/' + p.id + '/material-use')
          : { events: [], issues: [], can_record: false, can_return: false },
        events = scope(use.events),
        orders = (ctx.procurement.purchase_orders || []).filter((o) =>
          requests.some((r) => r.id === o.request_id),
        ),
        receipts = (ctx.procurement.goods_receipts || []).filter((r) =>
          orders.some((o) => o.id === r.purchase_order_id),
        );
      if (!content.isConnected) return;
      content.innerHTML =
        '<div class="actions">' +
        (can('create:procurement')
          ? '<button class="btn" id="stage-request">+ Request material</button>'
          : '') +
        (use.can_record || use.can_return
          ? '<button class="btn secondary" id="stage-use">Record consumption / return</button>'
          : '') +
        '</div><p class="accounts-note">Requests, accepted deliveries and actual consumption are tracked separately. Record use against an existing issue slip so store stock is not deducted twice.</p><h3>Stage material requests</h3>' +
        grid(
          ['Request', 'Item / quantity', 'Required', 'Status'],
          requests.map((r) => [
            e(r.request_no),
            e(r.item_description) + '<br>' + formatQuantity(r.quantity) + ' ' + e(r.unit),
            date(r.required_date),
            e(r.status),
          ]),
        ) +
        '<h3>Accepted site receipts</h3>' +
        grid(
          ['Receipt', 'Date', 'Accepted / rejected'],
          receipts.map((r) => [
            e(r.grn_no),
            date(r.receipt_date),
            formatQuantity(r.accepted_quantity) + ' / ' + formatQuantity(r.rejected_quantity),
          ]),
        ) +
        '<h3>Stage material usage</h3>' +
        grid(
          ['Date', 'Material / issue', 'Type / quantity', 'Work notes', 'Status'],
          events.map((v) => {
            const issue = use.issues.find((i) => i.id === v.issue_id);
            return [
              date(v.event_date),
              e(issue?.material_name || 'Material') + '<br>' + e(issue?.reference),
              e(v.type) + ' · ' + formatQuantity(v.quantity) + ' ' + e(issue?.unit),
              e(v.note),
              e(v.status),
            ];
          }),
        );
      content.querySelector('#stage-request')?.addEventListener('click', () =>
        form(
          'Request material · ' + m.title,
          field('request_date', 'Request date', 'date', day) +
            field('required_date', 'Required by', 'date', day) +
            field('item_description', 'Material / service', 'text', '', 'maxlength="1000"') +
            field('quantity', 'Quantity', 'number', '', 'min="0.001" step="0.001"') +
            field('unit', 'Unit', 'text', '', 'maxlength="30"') +
            '<label class="field wide">Specification<textarea name="specification" maxlength="500"></textarea></label><label class="field wide">Purpose / work location<textarea name="purpose" maxlength="2000" required></textarea></label>',
          (body) =>
            api('procurement/requests', 'POST', {
              ...body,
              project_id: p.id,
              milestone_id: m.id,
              work_reference: m.title,
              priority: 'Normal',
            }),
        ),
      );
      content.querySelector('#stage-use')?.addEventListener('click', () => {
        const issues = use.issues.filter((i) => i.tracked && Number(i.held) > 0);
        if (!issues.length)
          return toast(
            'No tracked material is held against an issue slip. Receive and issue stock first, or reconcile a legacy issue in Materials.',
          );
        const ref = 'USE-' + newSubmissionId();
        form(
          'Record material use · ' + m.title,
          '<label class="field wide">Existing issue slip<select name="issue_id" required>' +
            issues
              .map(
                (i) =>
                  '<option value="' +
                  e(i.id) +
                  '">' +
                  e(
                    i.material_name +
                      ' · ' +
                      i.reference +
                      ' · Held ' +
                      i.held +
                      ' ' +
                      i.unit +
                      ' · ' +
                      i.party,
                  ) +
                  '</option>',
              )
              .join('') +
            '</select></label><label class="field">Type<select name="type">' +
            (use.can_record ? '<option>Consumed</option><option>Waste</option>' : '') +
            (use.can_return ? '<option>Returned</option>' : '') +
            '</select></label>' +
            field('quantity', 'Quantity', 'number', '', 'min="0.000001" step="0.000001"') +
            field('event_date', 'Work date', 'date', day, 'max="' + day + '"') +
            '<label class="field wide">Work location / reason<textarea name="note" maxlength="1000" required></textarea></label><p class="accounts-note wide">Waste requires independent review. Record a return only when goods have physically returned to the store.</p>',
          (body) =>
            api('projects/' + p.id + '/material-use', 'POST', {
              ...body,
              action: 'record',
              reference: ref,
              milestone_id: m.id,
              cost_code_id: m.cost_code_id || null,
            }),
        );
      });
      enhance();
    } catch (error) {
      if (content.isConnected)
        content.innerHTML = '<p class="form-error">' + e(error.message) + '</p>';
    }
}
