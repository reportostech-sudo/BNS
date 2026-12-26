import { workStageOptions } from './work-stage-selection.js';
import { formatNpr, kathmanduToday } from './ui-utils.js';
import { siteManagementRoles } from './daily-site-report-format.js';
import { loadPayroll } from './payroll-ui.js?v=own-review1';
const e = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
export function workerSummary(records, id, from = '', to = '') {
  const within = (d) => (!from || date(d) >= from) && (!to || date(d) <= to),
    all = (records.attendance || []).filter((a) => a.worker_id === id),
    payments = (records.payments || []).filter((p) => p.worker_id === id),
    attendance = all.filter((a) => within(a.work_date)),
    valid = attendance.filter((a) => a.status === 'Recorded'),
    paid = payments.filter((p) => within(p.payment_date)),
    sum = (rs, key) => rs.reduce((n, r) => n + Number(r[key] || 0), 0),
    present = valid.filter((a) => ['Present', 'Half day'].includes(a.attendance_status));
  const opening =
      sum(
        all.filter((a) => a.status === 'Recorded' && from && date(a.work_date) < from),
        'earned',
      ) -
      sum(
        payments.filter((p) => p.status === 'Recorded' && from && date(p.payment_date) < from),
        'amount',
      ),
    earned = sum(valid, 'earned'),
    totalPaid = sum(
      paid.filter((p) => p.status === 'Recorded'),
      'amount',
    );
  return {
    attendance,
    payments: paid,
    attendedDays: new Set(present.map((a) => date(a.work_date))).size,
    fullDays: present.filter((a) => a.attendance_status === 'Present').length,
    halfDays: present.filter((a) => a.attendance_status === 'Half day').length,
    workingDays: new Set(
      present
        .filter((a) => ['Working', 'Completed'].includes(a.work_status))
        .map((a) => date(a.work_date)),
    ).size,
    hours: sum(valid, 'hours'),
    overtime: sum(valid, 'overtime_hours'),
    opening,
    earned,
    paid: totalPaid,
    balance: opening + earned - totalPaid,
  };
}
export function openWorkerDetail({ id, records, projects, can, modal, toast, editWorker }) {
  const w = records.workers.find((w) => w.id === id);
  if (!w || !can('view:labour')) return toast('Worker details are unavailable');
  const pay = records.can_view_pay && can('view:labour_pay'),
    site = projects.find((p) => p.id === w.project_id)?.name || 'Assigned site';
  const grid = (headers, rows) =>
    `<div class="table-wrap"><table><thead><tr>${headers.map((h) => `<th>${e(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${headers.length}" class="empty">No records in this period.</td></tr>`}</tbody></table></div>`;
  const draw = (from = '', to = '') => {
    const s = workerSummary(records, id, from, to),
      first = (records.attendance || [])
        .filter((a) => a.worker_id === id && a.status === 'Recorded')
        .map((a) => date(a.work_date))
        .sort();
    const metric = (label, value) =>
      `<div class="project-metric"><small>${e(label)}</small><strong>${e(value)}</strong></div>`;
    modal(
      `<div class="modal-header"><div><h2>${e(w.name)}</h2><p class="sub">${e(w.code)} · ${e(w.trade)} · ${e(site)}</p></div><button type="button" data-close aria-label="Close">×</button></div><div class="detail-body worker-detail">${can('manage:labour') && editWorker ? '<button type="button" class="btn secondary" id="worker-detail-edit">Edit worker / wage rate</button>' : ''}<details open><summary>Worker information</summary><p>Phone: ${e(w.phone || 'Not recorded')}<br>Account: ${e(w.active ? 'Active' : 'Inactive')}<br>First / latest recorded attendance: ${e(first[0] || 'None')} / ${e(first.at(-1) || 'None')}${pay ? `<br>Current wage basis: ${e(w.wage_basis || 'Daily')} · ${money(w.wage_basis === 'Hourly' ? w.hourly_rate : w.daily_rate)} per ${w.wage_basis === 'Hourly' ? 'hour' : 'day'}` : ''}</p></details><form id="worker-detail-period" class="labour-filters"><label>From<input type="date" name="from" value="${e(from)}"></label><label>To<input type="date" name="to" value="${e(to)}"></label><button class="btn secondary">Apply</button><button type="button" class="linkbutton" id="worker-detail-all">All dates</button></form><p class="accounts-note">${from || to ? e((from || 'Start') + ' to ' + (to || 'Today')) : 'All dates'} · Summary excludes voided records. Half days count as one attendance date and are shown separately.</p><div class="project-metrics">${metric('Days attended', s.attendedDays)}${metric('Full / half days', s.fullDays + ' / ' + s.halfDays)}${metric('Days working / completed', s.workingDays)}${metric('Regular / overtime hours', s.hours + ' / ' + s.overtime)}${pay ? metric('Earned in period', money(s.earned)) + metric('Paid incl. advances', money(s.paid)) + metric('Opening balance', money(s.opening)) + metric(s.balance < 0 ? 'Advance / credit balance' : 'Closing wages due', money(Math.abs(s.balance))) : ''}</div>${
        pay && w.rate_history?.length
          ? '<h3>Agreed rate history</h3>' +
            grid(
              ['Effective from', 'Basis', 'Daily / hourly rate', 'Changed by'],
              w.rate_history.map((r) => [
                r.effective_date === '0001-01-01' ? 'Initial rate' : e(r.effective_date),
                e(r.wage_basis),
                money(r.wage_basis === 'Hourly' ? r.hourly_rate : r.daily_rate),
                e(r.changed_by || 'Initial agreement'),
              ]),
            )
          : ''
      }<h3>Attendance & site work</h3>${grid(
        [
          'Date',
          'Attendance',
          'Work status / details',
          'Hours / OT',
          ...(pay ? ['Earned'] : []),
          'Record',
        ],
        s.attendance
          .sort((a, b) => date(b.work_date).localeCompare(date(a.work_date)))
          .map((a) => [
            e(date(a.work_date)),
            e(a.attendance_status),
            `${e(a.work_status)}<br>${e(a.stage_title || 'Stage not recorded')}<br>${e(a.work_description)}`,
            e(a.hours + ' / ' + a.overtime_hours),
            ...(pay ? [money(a.earned)] : []),
            `${e(a.status)}<br><small>Site check: ${e(a.verification_status || 'Legacy')}<br>${e(a.verified_by_name || 'Not independently checked')}<br>${e(a.void_reason || '')}</small>`,
          ]),
      )}${
        pay
          ? `<h3>Payments & advances</h3>${grid(
              ['Date', 'Type', 'Amount', 'Method / reference', 'Notes', 'Record'],
              s.payments
                .sort((a, b) => date(b.payment_date).localeCompare(date(a.payment_date)))
                .map((p) => [
                  e(date(p.payment_date)),
                  e(p.kind),
                  money(p.amount),
                  `${e(p.method)}<br>${e(p.reference)}`,
                  e(p.notes),
                  `${e(p.status)}<br><small>${e(p.void_reason || '')}</small>`,
                ]),
            )}<p class="accounts-note">Balance = opening + earned − recorded payments, including advances. Payment entries record money already paid.</p>`
          : '<p class="accounts-note">Wage rates and payment history are restricted for your account.</p>'
      }</div><div class="modal-footer"><button type="button" class="btn secondary" data-close>Close</button></div>`,
    );
    document.querySelector('#worker-detail-edit')?.addEventListener('click', () => editWorker(id));
    document.querySelector('#worker-detail-period').onsubmit = (event) => {
      event.preventDefault();
      const form = event.target,
        f = form.elements.from.value,
        t = form.elements.to.value;
      if (f && t && f > t) return toast('From date must be on or before To date');
      draw(f, t);
    };
    document.querySelector('#worker-detail-all').onclick = () => draw();
  };
  draw();
}
const money = formatNpr;
const today = () =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kathmandu',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date()),
  date = (v) => String(v || '').slice(0, 10);
let tab = 'Workers',
  projectId = '',
  workerId = '',
  from = today().slice(0, 7) + '-01',
  to = today(),
  query = '',
  filterPanelOpen = false,
  paySummaryOpen = false,
  ctx,
  notificationRecordId = '';
export function selectLabourSection(section, project, id) {
  tab = section;
  projectId = project;
  workerId = '';
  query = '';
  notificationRecordId = id;
}
const isPhone = () => Boolean(globalThis.matchMedia?.('(max-width: 750px)').matches);
const badge = (s) => `<span class="badge ${e(s.replaceAll(' ', '-'))}">${e(s)}</span>`;
const worker = (id) => ctx.records.workers.find((w) => w.id === id),
  project = (id) => ctx.projects.find((p) => p.id === id)?.name || 'Unknown project';
const scope = (r) =>
  (!projectId || r.project_id === projectId) &&
  (!workerId || (r.worker_id || r.id) === workerId) &&
  (!query ||
    JSON.stringify({
      ...r,
      worker: worker(r.worker_id)?.name,
      code: worker(r.worker_id)?.code,
      trade: worker(r.worker_id)?.trade,
    })
      .toLowerCase()
      .includes(query.toLowerCase()));
const inPeriod = (d) => (!from || date(d) >= from) && (!to || date(d) <= to),
  before = (d) => !!from && date(d) < from;
const rows = (kind) => ctx.records[kind].filter(scope);
const earned = (a) => (a.status === 'Recorded' ? Number(a.earned || 0) : 0),
  paid = (p) => (p.status === 'Recorded' ? Number(p.amount) : 0);
function totals(id) {
  const as = ctx.records.attendance.filter((a) => (!id || a.worker_id === id) && scope(a)),
    ps = ctx.records.payments.filter((p) => (!id || p.worker_id === id) && scope(p));
  const opening =
      as.filter((a) => before(a.work_date)).reduce((s, a) => s + earned(a), 0) -
      ps.filter((p) => before(p.payment_date)).reduce((s, p) => s + paid(p), 0),
    wages = as.filter((a) => inPeriod(a.work_date)).reduce((s, a) => s + earned(a), 0),
    payments = ps.filter((p) => inPeriod(p.payment_date)).reduce((s, p) => s + paid(p), 0);
  return { opening, wages, payments, closing: opening + wages - payments };
}
function table(headers, rs, kind = '') {
  return `<div class="card table-wrap labour-data-table ${kind}" data-external-date-filter="true" data-table-controls-label="Table options"><table><thead><tr>${headers.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rs.length ? rs.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${headers.length}" class="empty">No records for these filters. Add workers, then record their attendance.</td></tr>`}</tbody></table></div>`;
}
function buttons() {
  const options = [
    ctx.can('create:attendance')
      ? ['muster', 'Daily muster', 'Record the whole site team for one day']
      : null,
    ctx.can('create:attendance')
      ? ['attendance', 'Single attendance', 'Record or correct one worker']
      : null,
    ctx.can('manage:labour') ? ['worker', 'Register worker', 'Add a worker and wage basis'] : null,
    ctx.can('pay:labour')
      ? ['payment', 'Record advance', 'Wage payments are recorded from Payroll']
      : null,
  ].filter(Boolean);
  if (!options.length) return '';
  const muster = options.some(([key]) => key === 'muster');
  return `<div class="labour-actions">
    ${muster ? '<button type="button" class="btn labour-quick-muster" data-labour-add="muster">Daily muster</button>' : ''}
    <details class="record-action-menu"><summary class="btn ${muster ? 'labour-more-actions' : ''}">+ Add record</summary>
      <div class="record-action-popover">${options.map(([key, title, help]) => `<button type="button" data-labour-add="${key}" ${key === 'muster' ? 'class="labour-menu-muster"' : ''}><strong>${title}</strong><small>${help}</small></button>`).join('')}</div>
    </details>
  </div>`;
}
function labourNavigation() {
  const primary = ['Workers', 'Attendance'];
  const secondary = [
    ...(ctx.records.can_view_pay
      ? [
          ['Payments', 'Payments'],
          ['Worker ledger', 'Ledger'],
          ['Payroll', 'Payroll'],
        ]
      : []),
    ['Group summaries', 'Groups'],
  ];
  const sectionButton = (section) =>
    `<button type="button" data-labour-tab="${section}" class="${tab === section ? 'active' : ''}" aria-pressed="${tab === section}">${section}</button>`;
  return `<div class="tabbar account-tabs labour-desktop-nav" role="group" aria-label="Labour sections">${[...primary, ...secondary.map(([section]) => section)].map(sectionButton).join('')}</div>
    <div class="labour-mobile-nav" role="group" aria-label="Labour sections">
      ${primary.map(sectionButton).join('')}
      <select id="labour-section-picker" aria-label="More labour sections">
        <option value="" ${primary.includes(tab) ? 'selected' : ''} disabled>More</option>
        ${secondary.map(([section, label]) => `<option value="${section}" ${tab === section ? 'selected' : ''}>${label}</option>`).join('')}
      </select>
    </div>`;
}
function labourFilters(phone) {
  const site = projectId ? project(projectId) : 'All projects';
  const period = from === to ? from : from + ' to ' + to;
  const scopeLabel = [worker(workerId)?.name, site, period].filter(Boolean).join(' · ');
  return `<div class="labour-register-controls">
    <input type="search" id="labour-search" placeholder="Search workers or work…" aria-label="Search labour" value="${e(query)}">
    <details class="labour-filter-panel" ${!phone || filterPanelOpen ? 'open' : ''}>
      <summary>Filters</summary>
      <div class="labour-filters">
        <label>Project<select id="labour-project" aria-label="Labour project"><option value="">All assigned projects</option>${ctx.projects.map((p) => `<option value="${p.id}" ${projectId === p.id ? 'selected' : ''}>${e(p.name)}</option>`).join('')}</select></label>
        <label>Worker<select id="labour-worker" aria-label="Labour worker"><option value="">All workers</option>${ctx.records.workers
          .filter((w) => !projectId || w.project_id === projectId)
          .map(
            (w) =>
              `<option value="${w.id}" ${workerId === w.id ? 'selected' : ''}>${e(w.code)} · ${e(w.name)}</option>`,
          )
          .join('')}</select></label>
        <div class="labour-dates">
          <label>From<input id="labour-from" type="date" value="${e(from)}"></label>
          <label>To<input id="labour-to" type="date" value="${e(to)}"></label>
        </div>
      </div>
    </details>
    <small class="labour-filter-context">${e(scopeLabel)}</small>
  </div>`;
}
function labourStats(phone) {
  const recorded = rows('attendance').filter(
    (a) => inPeriod(a.work_date) && a.status === 'Recorded',
  );
  const entries = recorded.filter((a) => date(a.work_date) === to);
  const stat = (label, value, note = '') =>
    `<div class="stat"><div class="stat-label">${label}</div><div class="stat-value">${value}</div>${note ? `<div class="stat-foot">${note}</div>` : ''}</div>`;
  const t = ctx.records.can_view_pay ? totals() : null;
  return `<div class="stats labour-stats">
    ${
      tab === 'Attendance'
        ? stat(
            'Present / half day',
            entries.filter((a) => ['Present', 'Half day'].includes(a.attendance_status)).length,
            e(to),
          ) + stat('Absent', entries.filter((a) => a.attendance_status === 'Absent').length, e(to))
        : stat('Active workers', rows('workers').filter((w) => w.active).length) +
          stat('Attendance in period', recorded.length)
    }
  </div>${
    t
      ? `<details class="labour-pay-summary" ${!phone || paySummaryOpen ? 'open' : ''}>
    <summary>Wage totals for the period</summary>
    <div class="stats labour-stats">
      ${stat('Earned', money(t.wages))}
      ${stat('Paid', money(t.payments), 'Including advances')}
      ${stat('Closing net balance', money(t.closing), 'Opening ' + money(t.opening))}
    </div>
  </details>`
      : ''
  }`;
}
export function labourView(context) {
  ctx = context;
  if (notificationRecordId && tab === 'Attendance') {
    const entry = ctx.records.attendance.find((record) => record.id === notificationRecordId);
    if (entry) from = to = date(entry.work_date);
    notificationRecordId = '';
  }
  if (!ctx.can('view:labour'))
    return '<div class="summary-note">Ask a director to assign individual labour access to your account.</div>';
  if (!ctx.records.can_view_pay && ['Payments', 'Worker ledger', 'Payroll'].includes(tab))
    tab = 'Workers';
  if (tab === 'Payroll')
    return `<div class="labour-workspace"><div class="page-heading"><div><h1>Labour payroll</h1><p class="sub">Verified attendance, approvals and payment evidence.</p></div></div>${labourNavigation()}<section id="payroll-host" aria-live="polite">Loading payroll…</section></div>`;
  const phone = isPhone();
  const content =
    tab === 'Workers'
      ? workersTable()
      : tab === 'Attendance'
        ? attendanceTable()
        : tab === 'Payments'
          ? paymentsTable()
          : tab === 'Worker ledger'
            ? ledger()
            : groups();
  return `<div class="labour-workspace">
    <div class="page-heading labour-heading">
      <h1>Labour &amp; attendance</h1>
      ${buttons()}
    </div>
    ${labourNavigation()}
    ${labourFilters(phone)}
    ${labourStats(phone)}
    <h2 class="labour-register-title">${tab}</h2>
    ${content}
    <details class="labour-register-help"><summary>Attendance and wage rules</summary><p class="accounts-note">Individual attendance contributes to the worker wage ledger. Group summaries are separate estimates. Payment entries record money already paid. Pending, Returned and Legacy attendance still appear in the existing wage ledger. New wage payments require an approved batch in Payroll. Advances remain a separate flow. Negative net balances represent advances or credit.</p></details>
  </div>`;
}
function workersTable() {
  return table(
    [
      'Worker / trade',
      'Project',
      'Latest recorded work',
      ...(ctx.records.can_view_pay ? ['Wage basis / rate', 'Net balance'] : []),
      'Account',
      'Actions',
    ],
    rows('workers').map((w) => {
      const latest = ctx.records.attendance
          .filter((a) => a.worker_id === w.id && a.status === 'Recorded' && date(a.work_date) <= to)
          .sort((a, b) => date(b.work_date).localeCompare(date(a.work_date)))[0],
        t = totals(w.id);
      return [
        `<button type="button" class="report-link labour-person" data-worker-detail="${e(w.id)}">${e(w.name)}</button><small>${e(w.code)} · ${e(w.trade)}<br>${e(w.phone)}</small>`,
        e(project(w.project_id)),
        latest
          ? `${badge(latest.work_status)}<br><small>${date(latest.work_date)} · ${e(latest.work_description)}</small>`
          : badge('Not recorded'),
        ...(ctx.records.can_view_pay
          ? [
              `${money(w.wage_basis === 'Hourly' ? w.hourly_rate : w.daily_rate)} / ${w.wage_basis === 'Hourly' ? 'hour' : 'day'}`,
              money(t.closing),
            ]
          : []),
        badge(w.active ? 'Active' : 'Inactive'),
        `<div class="account-row-actions labour-row-actions">${w.active && ctx.can('create:attendance') ? `<button class="linkbutton labour-primary-action" data-worker-attend="${w.id}">Mark day</button>` : ''}${ctx.records.can_view_pay ? `<button class="linkbutton" data-worker-ledger="${w.id}">Ledger</button>` : ''}${ctx.can('manage:labour') ? `<button class="linkbutton" data-worker-edit="${w.id}">Edit</button>` : ''}${ctx.can('pay:labour') ? `<button class="linkbutton" data-worker-pay="${w.id}">Advance</button>` : ''}</div>`,
      ];
    }),
    'labour-workers-table',
  );
}
function attendanceTable() {
  return table(
    [
      'Date',
      'Worker / project',
      'Attendance',
      'Work & status',
      'Hours / OT',
      ...(ctx.records.can_view_pay ? ['Earned'] : []),
      'Record',
      'Site verification',
      'Actions',
    ],
    rows('attendance')
      .filter((a) => inPeriod(a.work_date))
      .sort((a, b) => date(b.work_date).localeCompare(date(a.work_date)))
      .map((a) => [
        `<span data-record-id="${e(a.id)}">${date(a.work_date)}</span>`,
        `<button type="button" class="report-link labour-person" data-worker-detail="${e(a.worker_id)}">${e(worker(a.worker_id)?.name)}</button><small>${e(project(a.project_id))}</small>`,
        badge(a.attendance_status),
        `${badge(a.work_status)}<br><small>${e(a.stage_title || 'Stage not recorded')}<br>${e(a.work_description)}</small>`,
        `${a.hours} h + ${a.overtime_hours} OT`,
        ...(ctx.records.can_view_pay
          ? [
              `<strong>${money(a.earned)}</strong>${Number(a.allowance) || Number(a.deduction) ? `<small>Adjustments: +${money(a.allowance)} / −${money(a.deduction)}</small>` : ''}`,
            ]
          : []),
        `${badge(a.status)}${a.void_reason ? '<br><small>' + e(a.void_reason) + '</small>' : ''}`,
        `${badge(a.verification_status || 'Legacy')}<br><small>${e(a.verified_by_name || 'Not independently checked')}<br>${e(a.verification_note || '')}</small>`,
        `<div class="account-row-actions labour-row-actions">${a.can_verify ? `<button class="linkbutton labour-primary-action" data-attendance-review="${e(a.id)}">${a.verification_status === 'Verified' ? 'Review verification' : 'Verify / return'}</button>` : ''}${!a.can_verify && a.verification_block_reason ? `<small class="attendance-block-reason">${e(a.verification_block_reason)}</small>` : ''}${(ctx.records.reviews || []).some((r) => r.attendance_id === a.id) ? `<button class="linkbutton" data-attendance-history="${e(a.id)}">Review history</button>` : ''}${a.status === 'Recorded' && ctx.can('void:labour') ? `<button class="linkbutton danger-link" data-labour-void="attendance:${a.id}">Void / correct</button>` : ''}</div>`,
      ]),
    'labour-attendance-table',
  );
}
function paymentsTable() {
  return table(
    [
      'Date / reference',
      'Worker / project',
      'Type',
      'Amount',
      'Method / notes',
      'Status',
      'Actions',
    ],
    rows('payments')
      .filter((p) => inPeriod(p.payment_date))
      .sort((a, b) => date(b.payment_date).localeCompare(date(a.payment_date)))
      .map((p) => [
        `${date(p.payment_date)}<br><small>${e(p.reference)}</small>`,
        `<button class="report-link" data-worker-detail="${e(p.worker_id)}">${e(worker(p.worker_id)?.name)}</button><small>${e(project(p.project_id))}</small>`,
        badge(p.kind),
        money(p.amount),
        `${e(p.method)}<br><small>${e(p.notes)}</small>${(p.proof || []).map((f) => `<br><a class="linkbutton" href="/api/payroll-files/${e(f.id)}" target="_blank" rel="noopener">View receipt</a>`).join('')}`,
        `${badge(p.status)}${p.void_reason ? '<br><small>' + e(p.void_reason) + '</small>' : ''}`,
        p.status === 'Recorded' && ctx.can('void:labour')
          ? `<button class="linkbutton danger-link" data-labour-void="payments:${p.id}">Void</button>`
          : '—',
      ]),
  );
}
function ledgerRows() {
  return [
    ...rows('attendance')
      .filter((a) => a.status === 'Recorded' && inPeriod(a.work_date))
      .map((a) => ({
        date: a.work_date,
        name: worker(a.worker_id)?.name,
        description: `${a.attendance_status} · ${a.work_status} · ${a.work_description}`,
        debit: Number(a.earned),
        credit: 0,
        created_at: a.created_at,
      })),
    ...rows('payments')
      .filter((p) => p.status === 'Recorded' && inPeriod(p.payment_date))
      .map((p) => ({
        date: p.payment_date,
        name: worker(p.worker_id)?.name,
        description: `${p.kind} · ${p.reference} · ${p.method}`,
        debit: 0,
        credit: Number(p.amount),
        created_at: p.created_at,
      })),
  ].sort(
    (a, b) => date(a.date).localeCompare(date(b.date)) || a.created_at.localeCompare(b.created_at),
  );
}
function ledger() {
  const t = totals();
  let balance = t.opening;
  return `<div class="summary-note">${workerId ? e(worker(workerId)?.name) : 'All filtered workers'} · Opening balance: <b>${money(t.opening)}</b> · Closing balance: <b>${money(t.closing)}</b>${workerId ? '<button class="linkbutton" id="labour-print">Print worker statement</button>' : ''}<br>Positive balances are wages due. Negative balances are advance / credit balances. Historical attendance retains the rate recorded on that day.</div>${table(
    ['Date', 'Worker', 'Record', 'Earned', 'Paid', 'Running balance'],
    ledgerRows().map((r) => {
      balance = Math.round((balance + r.debit - r.credit) * 100) / 100;
      return [
        date(r.date),
        e(r.name),
        e(r.description),
        r.debit ? money(r.debit) : '—',
        r.credit ? money(r.credit) : '—',
        money(balance),
      ];
    }),
  )}`;
}
function groups() {
  return `<div class="summary-note">These are the earlier trade/group attendance records. They are preserved for reference and do not contribute to individual worker wages. Record each worker in Attendance or Daily muster for an individual ledger.</div>${table(
    ['Date', 'Project', 'Trade', 'Workers', 'Rate / worker', 'Hours'],
    ctx.groups
      .filter((g) => (!projectId || g.project_id === projectId) && inPeriod(g.work_date))
      .map((g) => [
        date(g.work_date),
        e(project(g.project_id)),
        e(g.trade),
        g.workers,
        ctx.records.can_view_pay ? money(g.daily_rate) : 'Restricted',
        g.hours,
      ]),
  )}`;
}
const field = (name, label, value = '', type = 'text', extra = '') =>
  `<label class="field">${label}<input name="${name}" type="${type}" value="${e(value)}" required ${extra}></label>`;
const select = (name, label, options, value, required = true) =>
  `<label class="field">${label}<select name="${name}" ${required ? 'required' : ''}>${options.map(([v, l]) => `<option value="${e(v)}" ${v === value ? 'selected' : ''}>${e(l)}</option>`).join('')}</select></label>`;
function form(title, body, submit, saveLabel = 'Save record') {
  ctx.modal(
    `<form id="labour-form"><div class="modal-header"><h2>${title}</h2><button data-close type="button" aria-label="Close">×</button></div><div class="form-grid">${body}</div><p class="form-error" id="labour-error" role="alert"></p><div class="modal-footer"><button class="btn secondary" type="button" id="labour-cancel">Cancel</button><button class="btn" type="submit">${saveLabel}</button></div></form>`,
  );
  const f = document.querySelector('#labour-form');
  document.querySelector('#labour-cancel').onclick = ctx.close;
  f.onsubmit = async (ev) => {
    ev.preventDefault();
    const button = ev.submitter;
    button.disabled = true;
    try {
      const submitted = await submit(Object.fromEntries(new FormData(f)), f);
      ctx.close();
      if (submitted?.offline_queued) return;
      await ctx.refresh();
      ctx.toast('Labour record saved');
    } catch (err) {
      const target = document.querySelector('#labour-error');
      if (target) target.textContent = err.message;
      button.disabled = false;
    }
  };
  return f;
}
function workerEditor(id) {
  if (!ctx.projects.length) return ctx.toast('Assign or create a project first.');
  const w = worker(id);
  const f = form(
    w ? 'Edit worker' : 'Add worker',
    select(
      'project_id',
      'Assigned project',
      ctx.projects.map((p) => [p.id, p.name]),
      w?.project_id || projectId,
    ) +
      `<label class="field">Worker code<input value="${e(w?.code || 'Generated automatically on save')}" readonly aria-readonly="true"><small>${w ? 'Worker code stays unchanged.' : 'The system assigns a unique worker code when you save.'}</small></label>` +
      field('name', 'Full name', w?.name || '', 'text', 'maxlength="100"') +
      field('trade', 'Trade / job', w?.trade || '', 'text', 'maxlength="80"') +
      select(
        'report_designation',
        'Daily report site designation',
        [['', 'Use trade / job'], ...siteManagementRoles.map((role) => [role, role])],
        w?.report_designation || '',
        false,
      ) +
      select(
        'report_skill',
        'Daily report skill',
        [
          ['', 'Unspecified'],
          ['Skilled', 'Skilled'],
          ['Unskilled', 'Unskilled'],
        ],
        w?.report_skill || '',
        false,
      ) +
      select(
        'report_gender',
        'Daily report gender',
        [
          ['', 'Unspecified'],
          ['Male', 'Male'],
          ['Female', 'Female'],
          ['Other', 'Other'],
        ],
        w?.report_gender || '',
        false,
      ) +
      `<label class="field">Mobile / contact number<input name="phone" value="${e(w?.phone)}" maxlength="40" type="tel" autocomplete="tel" placeholder="e.g. +977 98XXXXXXXX"></label>` +
      (ctx.records.can_view_pay
        ? (w
            ? field('rate_effective_date', 'Changed wage applies from', today(), 'date') +
              '<p class="accounts-note wide">A wage change applies to attendance on or after this date. Saved attendance keeps its original rate; void and re-enter a day only when correcting it. Payment totals use each day’s saved earnings.</p>'
            : '') +
          select(
            'wage_basis',
            'Wage basis',
            [
              ['Daily', 'Daily'],
              ['Hourly', 'Hourly'],
            ],
            w?.wage_basis || 'Daily',
          ) +
          field(
            'hourly_rate',
            'Agreed hourly wage (NPR / hour)',
            w?.hourly_rate || '0',
            'number',
            'min="0" step="0.01"',
          ) +
          field(
            'daily_rate',
            'Agreed daily wage (NPR)',
            w?.daily_rate || '0',
            'number',
            'min="0" step="0.01"',
          ) +
          field(
            'standard_hours',
            'Standard hours per day',
            w?.standard_hours || 8,
            'number',
            'min="0.01" max="12" step="0.01"',
          ) +
          field(
            'overtime_rate',
            'Agreed overtime rate (NPR / hour)',
            w?.overtime_rate || '0',
            'number',
            'min="0" step="0.01"',
          )
        : '<p class="accounts-note wide">A manager, HR user, or accountant with wage access must set the agreed wage rates. New workers start with a zero rate until configured.</p>') +
      `<label class="check-row"><input name="active" type="checkbox" ${w?.active === false ? '' : 'checked'}>Active for attendance</label><p class="accounts-note wide">This is a project enrolment. Existing attendance retains its original wage rates. To move to another project, create a new enrolment; its worker code is assigned automatically.</p>`,
    (b) =>
      ctx.api('labour/workers' + (id ? '/' + id : ''), id ? 'PATCH' : 'POST', {
        ...b,
        active: !!b.active,
        project_id: w?.project_id || b.project_id,
      }),
  );
  if (w) f.elements.project_id.disabled = true;
  if (f.elements.wage_basis) {
    const update = () => {
      const hourly = f.elements.wage_basis.value === 'Hourly';
      for (const key of ['hourly_rate', 'daily_rate']) {
        const input = f.elements[key],
          visible = key === (hourly ? 'hourly_rate' : 'daily_rate');
        input.closest('label').hidden = !visible;
        input.disabled = !visible;
      }
    };
    f.elements.wage_basis.onchange = update;
    update();
  }
}
function filterAttendanceStages(form, site) {
  const input = form.elements.milestone_id;
  if (!input) return;
  const previous = input.value,
    workDate = form.elements.work_date.value,
    { stages, preferred } = workStageOptions(
      (ctx.records.attendance_stages || []).filter((stage) => stage.project_id === site),
      workDate,
      { runningOnly: true, historical: workDate < kathmanduToday() },
    );
  input.innerHTML =
    '<option value="">' +
    (stages.length ? 'Select work stage' : 'No running stage') +
    '</option>' +
    stages.map((m) => '<option value="' + e(m.id) + '">' + e(m.title) + '</option>').join('');
  input.value = stages.some((stage) => stage.id === previous)
    ? previous
    : preferred.length === 1
      ? preferred[0].id
      : '';
  input.required =
    stages.length > 0 &&
    (!form.elements.attendance_status ||
      ['Present', 'Half day'].includes(form.elements.attendance_status.value));
}
function attendanceStageField() {
  return (
    '<label class="field wide">Timeline stage<select name="milestone_id"><option value="">Automatic · running stage</option>' +
    (ctx.records.attendance_stages || [])
      .map(
        (m) =>
          '<option value="' +
          e(m.id) +
          '">' +
          e(project(m.project_id) + ' · ' + m.title) +
          '</option>',
      )
      .join('') +
    '</select><small class="attendance-stage-help">Choose the stage where this work took place.</small></label>'
  );
}
function attendanceEditor(id) {
  const workers = ctx.records.workers.filter(
    (w) => w.active && (!projectId || w.project_id === projectId),
  );
  if (!workers.length) return ctx.toast('Add an active worker first.');
  const f = form(
    'Record attendance & work',
    select(
      'worker_id',
      'Worker',
      workers.map((w) => [w.id, w.name + ' · ' + w.code]),
      id || workerId,
    ) +
      field('work_date', 'Work date', today(), 'date') +
      attendanceStageField() +
      select(
        'attendance_status',
        'Attendance',
        ['Present', 'Half day', 'Absent', 'Paid leave', 'Unpaid leave'].map((s) => [s, s]),
        'Present',
      ) +
      select(
        'work_status',
        'Working status',
        ['Working', 'Idle', 'Completed'].map((s) => [s, s]),
        'Working',
      ) +
      field('hours', 'Regular hours', 8, 'number', 'min="0" max="12" step="0.01"') +
      field('overtime_hours', 'Overtime hours', 0, 'number', 'min="0" max="24" step="0.01"') +
      (ctx.records.can_view_pay
        ? field('allowance', 'Allowance (NPR)', 0, 'number', 'min="0" step="0.01"') +
          field('deduction', 'Deduction (NPR)', 0, 'number', 'min="0" step="0.01"') +
          '<label class="field wide">Deduction reason<input name="deduction_reason" maxlength="500"></label>'
        : '') +
      '<label class="field wide">Work completed / location / remarks<textarea name="work_description" rows="3" maxlength="1000"></textarea></label><p id="attendance-estimate" class="summary-note wide"></p>',
    (b) => ctx.api('labour/attendance', 'POST', b),
  );
  function update() {
    filterAttendanceStages(f, worker(f.elements.worker_id.value)?.project_id);
    const w = workerRateOn(worker(f.elements.worker_id.value), f.elements.work_date.value),
      status = f.elements.attendance_status.value,
      noPay = ['Absent', 'Unpaid leave'].includes(status),
      leave = status.includes('leave');
    f.elements.hours.value = noPay
      ? 0
      : status === 'Half day'
        ? Number(w.standard_hours) / 2
        : w.standard_hours;
    f.elements.hours.readOnly = noPay;
    f.elements.overtime_hours.disabled = noPay || leave;
    if (noPay || leave) f.elements.overtime_hours.value = 0;
    f.elements.work_status.disabled = noPay || leave;
    estimate();
  }
  function estimate() {
    const w = workerRateOn(worker(f.elements.worker_id.value), f.elements.work_date.value);
    document.querySelector('#attendance-estimate').textContent = ctx.records.can_view_pay
      ? `${w.wage_basis === 'Hourly' ? 'Hourly rate ' + money(w.hourly_rate) + ' per regular hour.' : 'Daily rate ' + money(w.daily_rate) + ' for ' + w.standard_hours + ' hours (prorated for shorter days).'} Regular hours are limited to the agreed workday; enter additional hours as overtime. Overtime ${money(w.overtime_rate)} per hour. Wages are calculated and saved by the server.`
      : 'The server records wages using the agreed rate. Wage visibility is restricted for your account.';
  }
  f.elements.attendance_status.onchange = update;
  f.elements.worker_id.onchange = update;
  f.elements.work_date.onchange = update;
  update();
}
function paymentEditor(id) {
  if (!ctx.records.workers.length) return ctx.toast('Add a worker first.');
  const workers = ctx.records.workers.filter((w) => !projectId || w.project_id === projectId),
    selected = worker(id || workerId) || workers[0];
  if (!selected) return ctx.toast('No workers for this project.');
  const due = totals(selected.id).closing;
  const f = form(
    'Record worker advance',
    select(
      'worker_id',
      'Worker',
      workers.map((w) => [w.id, w.name + ' · ' + w.code]),
      selected.id,
    ) +
      field('payment_date', 'Paid on', today(), 'date') +
      select('kind', 'Payment type', [['Advance', 'Advance']], 'Advance') +
      field(
        'amount',
        'Amount paid (NPR)',
        due > 0 ? due.toFixed(2) : '',
        'number',
        'min="0.01" step="0.01"',
      ) +
      select(
        'method',
        'Payment method',
        ['Cash', 'Bank transfer', 'Cheque', 'Wallet'].map((s) => [s, s]),
        'Cash',
      ) +
      field('reference', 'Unique payment reference / voucher', '', 'text', 'maxlength="100"') +
      '<label class="field wide">Payment notes<textarea name="notes" rows="2" maxlength="1000"></textarea></label><p class="accounts-note wide">Payments can include advances. Amounts above earned wages create an advance / credit balance. This records a payment already made; no money is transferred by the app.</p>',
    (b) => ctx.api('labour/payments', 'POST', b),
  );
  f.elements.worker_id.onchange = () => {
    const balance = totals(f.elements.worker_id.value).closing;
    f.elements.amount.value = balance > 0 ? balance.toFixed(2) : '';
  };
}
function voidEditor(kind, id) {
  form(
    'Void ' + (kind === 'attendance' ? 'attendance' : 'payment'),
    '<p class="summary-note wide">The original entry will stay in the history and its effect will be reversed. For attendance corrections, record the same worker/date again after voiding.</p>' +
      field('reason', 'Reason for correction', '', 'text', 'maxlength="500"'),
    (b) => ctx.api('labour/' + kind + '/' + id, 'PATCH', { status: 'Voided', reason: b.reason }),
  );
}
function musterEditor() {
  if (!ctx.records.workers.some((w) => w.active)) return ctx.toast('Add active workers first.');
  const f = form(
    'Daily labour muster',
    select(
      'project_id',
      'Project',
      ctx.projects.map((p) => [p.id, p.name]),
      projectId,
    ) +
      field('work_date', 'Work date', today(), 'date') +
      attendanceStageField() +
      `<details class="wide labour-muster-note" ${isPhone() ? '' : 'open'}><summary>Work note for all workers</summary><label class="field">Work / location / notes for these entries<input name="work_description" maxlength="1000"></label></details><section class="wide muster-wrap" aria-labelledby="muster-workers-heading"><div class="labour-muster-heading"><h3 id="muster-workers-heading">Workers to record</h3><small id="muster-selection" aria-live="polite"></small></div><p class="accounts-note">Workers already recorded for this date are excluded.</p><div id="muster-rows"></div></section>`,
    (b) => {
      const entries = [...f.querySelectorAll('.muster-row')]
        .filter((r) => r.querySelector('[data-key="include"]').checked)
        .map((r) => ({
          worker_id: r.dataset.workerId,
          ...Object.fromEntries(
            [...r.querySelectorAll('[data-key]')]
              .filter((i) => i.dataset.key !== 'include')
              .map((i) => [i.dataset.key, i.value]),
          ),
          work_description: b.work_description,
          milestone_id: b.milestone_id,
        }));
      if (!entries.length) throw new Error('Select at least one worker.');
      return ctx.api('labour/muster', 'POST', { work_date: b.work_date, entries });
    },
    'Save attendance',
  );
  const roster = f.querySelector('#muster-rows');
  const selected = f.querySelector('#muster-selection');
  const updateSelection = () => {
    const count = roster.querySelectorAll('[data-key="include"]:checked').length;
    selected.textContent = `${count} selected`;
  };
  roster.addEventListener('change', (event) => {
    if (event.target.matches('[data-key="include"]')) updateSelection();
  });
  function draw() {
    filterAttendanceStages(f, f.elements.project_id.value);
    const ws = ctx.records.workers.filter(
      (w) =>
        w.active &&
        w.project_id === f.elements.project_id.value &&
        !ctx.records.attendance.some(
          (a) =>
            a.worker_id === w.id &&
            date(a.work_date) === f.elements.work_date.value &&
            a.status === 'Recorded',
        ),
    );
    roster.innerHTML = ws.length
      ? ws
          .map((original) => {
            const w = workerRateOn(original, f.elements.work_date.value);
            return `<div class="muster-row" data-worker-id="${w.id}"><label class="check-row"><input data-key="include" type="checkbox" checked><span>${e(w.name)}<small>${e(w.trade)} · ${e(w.code)} · ${e(w.wage_basis || 'Daily')}</small></span></label><label>Attendance<select data-key="attendance_status">${['Present', 'Half day', 'Absent', 'Paid leave', 'Unpaid leave'].map((s) => `<option>${s}</option>`).join('')}</select></label><label>Work status<select data-key="work_status"><option>Working</option><option>Idle</option><option>Completed</option></select></label><label>Regular hours<input data-key="hours" type="number" min="0" max="12" step="0.01" value="${w.standard_hours}"></label><label>Overtime hours<input data-key="overtime_hours" type="number" min="0" max="24" step="0.01" value="0"></label></div>`;
          })
          .join('')
      : '<p class="empty">No unmarked active workers for this project and date.</p>';
    updateSelection();
    roster.querySelectorAll('.muster-row').forEach(
      (r) =>
        (r.querySelector('[data-key="attendance_status"]').onchange = () => {
          const s = r.querySelector('[data-key="attendance_status"]').value,
            w = workerRateOn(worker(r.dataset.workerId), f.elements.work_date.value);
          r.querySelector('[data-key="hours"]').value = ['Absent', 'Unpaid leave'].includes(s)
            ? 0
            : s === 'Half day'
              ? Number(w.standard_hours) / 2
              : w.standard_hours;
          if (s.includes('leave') || s === 'Absent')
            r.querySelector('[data-key="overtime_hours"]').value = 0;
        }),
    );
  }
  f.elements.project_id.onchange = draw;
  f.elements.work_date.onchange = draw;
  draw();
}
function attendanceReview(id) {
  const a = ctx.records.attendance.find((r) => r.id === id);
  if (!a) return;
  form(
    'Review worker attendance',
    `<p class="summary-note wide">${e(worker(a.worker_id)?.name)} · ${date(a.work_date)} · ${e(a.attendance_status)} · ${e(a.work_description)}<br>${e(a.hours)} regular hours + ${e(a.overtime_hours)} overtime hours. Verification does not change the saved wage.</p>` +
      select(
        'status',
        'Review decision',
        a.verification_status === 'Verified'
          ? [['Returned', 'Return / revoke verification']]
          : [
              ['Verified', 'Verify attendance'],
              ['Returned', 'Return for correction'],
            ],
      ) +
      field('note', 'What was checked / correction required', '', 'text', 'maxlength="1000"'),
    (b) =>
      ctx.api('labour/attendance/' + id + '/verification', 'PATCH', {
        ...b,
        version: Number(a.verification_version || 1),
      }),
  );
}
function attendanceHistory(id) {
  const entries = (ctx.records.reviews || [])
    .filter((r) => r.attendance_id === id)
    .sort((a, b) => a.version - b.version);
  ctx.modal(
    `<div class="modal-header"><h2>Attendance review history</h2><button type="button" data-close>×</button></div><div style="padding:20px">${entries.map((r) => `<p><b>${e(r.previous_status)} → ${e(r.status)}</b><br>${e(r.reviewed_by_name)} · ${e(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kathmandu', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(r.created_at)))}<br>${e(r.note)}</p>`).join('')}</div>`,
  );
}
export function bindLabour() {
  if (!ctx?.can('view:labour')) return;
  document
    .querySelectorAll('[data-attendance-review]')
    .forEach((b) => (b.onclick = () => attendanceReview(b.dataset.attendanceReview)));
  document
    .querySelectorAll('[data-attendance-history]')
    .forEach((b) => (b.onclick = () => attendanceHistory(b.dataset.attendanceHistory)));
  const changeTab = (section, focusSelector) => {
    if (!section || tab === section) return;
    tab = section;
    ctx.render();
    if (focusSelector) document.querySelector(focusSelector)?.focus({ preventScroll: true });
  };
  document.querySelectorAll('[data-labour-tab]').forEach((button) => {
    button.onclick = () => {
      const section = button.dataset.labourTab;
      changeTab(section, isPhone() ? `.labour-mobile-nav [data-labour-tab="${section}"]` : '');
    };
  });
  document.querySelector('#labour-section-picker')?.addEventListener('change', (event) => {
    changeTab(event.target.value, '#labour-section-picker');
  });
  document.querySelectorAll('[data-labour-add]').forEach((button) => {
    button.onclick = () => {
      const menu = button.closest('details');
      if (menu) menu.open = false;
      const editor = {
        worker: workerEditor,
        attendance: attendanceEditor,
        payment: paymentEditor,
        muster: musterEditor,
      }[button.dataset.labourAdd];
      editor();
    };
  });
  document.querySelector('.labour-filter-panel')?.addEventListener('toggle', (event) => {
    if (isPhone()) filterPanelOpen = event.target.open;
  });
  document.querySelector('.labour-pay-summary')?.addEventListener('toggle', (event) => {
    if (isPhone()) paySummaryOpen = event.target.open;
  });
  document
    .querySelectorAll('[data-worker-edit]')
    .forEach((b) => (b.onclick = () => workerEditor(b.dataset.workerEdit)));
  document
    .querySelectorAll('[data-worker-attend]')
    .forEach((b) => (b.onclick = () => attendanceEditor(b.dataset.workerAttend)));
  document
    .querySelectorAll('[data-worker-pay]')
    .forEach((b) => (b.onclick = () => paymentEditor(b.dataset.workerPay)));
  document.querySelectorAll('[data-worker-ledger]').forEach(
    (b) =>
      (b.onclick = () => {
        workerId = b.dataset.workerLedger;
        tab = 'Worker ledger';
        ctx.render();
      }),
  );
  document
    .querySelectorAll('[data-labour-void]')
    .forEach((b) => (b.onclick = () => voidEditor(...b.dataset.labourVoid.split(':'))));
  if (tab === 'Payroll') {
    const batchId = notificationRecordId;
    notificationRecordId = '';
    return loadPayroll({
      ...ctx,
      projectId,
      batchId,
      root: document.querySelector('#payroll-host'),
    });
  }
  const pf = document.querySelector('#labour-project');
  if (!pf) return;
  pf.onchange = (ev) => {
    projectId = ev.target.value;
    workerId = '';
    ctx.render();
  };
  document.querySelector('#labour-worker').onchange = (ev) => {
    workerId = ev.target.value;
    ctx.render();
  };
  document.querySelector('#labour-search').oninput = (ev) => {
    query = ev.target.value;
    const pos = ev.target.selectionStart;
    ctx.render();
    const input = document.querySelector('#labour-search');
    input.focus();
    input.setSelectionRange(pos, pos);
  };
  for (const [id, set] of [
    ['labour-from', (v) => (from = v)],
    ['labour-to', (v) => (to = v)],
  ])
    document.getElementById(id).onchange = (ev) => {
      const value = ev.target.value;
      if (!value) return;
      if ((id === 'labour-from' && value > to) || (id === 'labour-to' && value < from)) {
        ctx.toast('From date must not be later than To date.');
        return;
      }
      set(value);
      ctx.render();
    };
  const print = document.querySelector('#labour-print');
  if (print)
    print.onclick = () => {
      ctx.modal(
        `<div class="modal-header"><h2>Worker statement</h2><button data-close aria-label="Close">×</button></div><div class="print-bill"><h1>${e(ctx.branding.company_name)}</h1><h2>${e(worker(workerId)?.name)} · ${e(worker(workerId)?.code)}</h2><p>${from} to ${to} · ${e(project(worker(workerId)?.project_id))}</p>${ledger()}</div><div class="modal-footer"><button class="btn" id="print-worker">Print / Save PDF</button></div>`,
      );
      document.querySelector('#print-worker').onclick = () => window.print();
    };
}

export function editWorkerProfile(context, id) {
  ctx = context;
  return workerEditor(id);
}

function workerRateOn(w, day) {
  const rate = (w.rate_history || [])
    .filter((r) => r.effective_date <= day)
    .sort((a, b) => a.effective_date.localeCompare(b.effective_date))
    .at(-1);
  return rate ? { ...w, ...rate } : w;
}
