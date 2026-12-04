const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character],
  );
const money = (value) =>
  'NPR ' +
  new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value || 0));
const monthLabel = (value) =>
  new Date(value + '-01T00:00:00Z').toLocaleDateString('en-GB', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
const metric = (label, value, note = '') =>
  `<article><span>${esc(label)}</span><b>${money(value)}</b><small>${esc(note)}</small></article>`;

export async function loadCashForecast({
  root,
  api,
  modal,
  close,
  toast,
  enhanceDataTables,
  csrf,
  company,
}) {
  if (!root) return;
  let selected = '';
  const load = async () => {
    root.innerHTML = '<div class="card"><div class="empty">Building cash forecast…</div></div>';
    try {
      const data = await api(
        'cash-forecast' + (selected ? '?project_id=' + encodeURIComponent(selected) : ''),
      );
      if (!root.isConnected) return;
      if (data.portfolio) drawPortfolio(data);
      else drawProject(data);
    } catch (error) {
      if (root.isConnected) root.innerHTML = `<p class="form-error">${esc(error.message)}</p>`;
    }
  };
  const header = (data, project = null) =>
    `<div class="page-heading"><div><h1>Cash-flow forecasting</h1><p class="sub">${project ? esc(project.name + ' · ' + project.code) : 'Portfolio requirements and project completion outlook'} · as of ${esc(data.as_of)}</p></div><div class="actions">${project ? '<button class="btn secondary" id="cash-portfolio">Portfolio view</button>' : ''}${project && data.can_manage ? '<button class="btn" id="cash-plan-revise">Revise other cash plan</button>' : ''}</div></div>`;
  const summary = (data) =>
    `<div class="cash-metrics">${metric('30-day requirement', data.summary.requirement_30, 'Core scheduled cash')}${metric('60-day requirement', data.summary.requirement_60, 'Cumulative')}${metric('90-day requirement', data.summary.requirement_90, 'Cumulative')}${metric('Total core requirement', data.summary.core_requirement, 'Bills + PO balances + payroll + explicit other plan')}${metric('Purchase bills outstanding', data.summary.purchase_outstanding)}${metric('Unbilled PO commitments', data.summary.unbilled_po_commitments)}${metric('Approved payroll due', data.summary.approved_payroll_due)}${metric('Provisional subcontract exposure', data.summary.provisional_subcontract_due, 'Shown separately to avoid hidden invoice duplication')}</div>`;
  const drawPortfolio = (data) => {
    root.innerHTML = `${header(data)}${summary(data)}<div class="summary-note"><b>Core cash requirement excludes subcontract claims from its total.</b> Subcontract claims are shown separately until reconciled with supplier or subcontractor invoices. Actual cash is based on posted Accounts payments.</div><section class="card cash-project-table"><div class="card-head"><div><h2>Project cash outlook</h2><p>Open a project for its monthly schedule and revision history</p></div></div><div class="table-wrap"><table><thead><tr><th>Project</th><th>30 days</th><th>90 days</th><th>Core requirement</th><th>Forecast at completion</th><th>Budget variance</th><th></th></tr></thead><tbody>${
      data.projects
        .map((item) => {
          const variance = item.cost_forecast?.forecast_variance;
          return `<tr><td><strong>${esc(item.project.name)}</strong><small>${esc(item.project.code)}</small></td><td>${money(item.summary.requirement_30)}</td><td>${money(item.summary.requirement_90)}</td><td>${money(item.summary.core_requirement)}</td><td>${item.cost_forecast?.forecast == null ? 'Cost plan not set' : money(item.cost_forecast.forecast)}</td><td class="${Number(variance) < 0 ? 'cash-negative' : ''}">${variance == null ? '—' : money(variance)}${Number(variance) < 0 ? '<small>Forecast over budget</small>' : ''}</td><td><button class="linkbutton" data-cash-project="${esc(item.project.id)}">Open forecast</button></td></tr>`;
        })
        .join('') || '<tr><td colspan="7" class="empty">No assigned projects.</td></tr>'
    }</tbody></table></div></section>`;
    root.querySelectorAll('[data-cash-project]').forEach(
      (button) =>
        (button.onclick = () => {
          selected = button.dataset.cashProject;
          load();
        }),
    );
    enhanceDataTables?.({ root, csrf, company, page: 'Portfolio cash forecast', toast });
  };
  const drawProject = (data) => {
    const maximum = Math.max(
      1,
      ...data.months.flatMap((row) => [
        Number(row.planned),
        Number(row.provisional),
        Number(row.actual),
      ]),
    );
    root.innerHTML = `${header(data, data.project)}${summary(data)}${data.cost_forecast ? `<div class="cash-cost-strip">${metric('Working cost budget', data.cost_forecast.cost_budget)}${metric('Forecast at completion', data.cost_forecast.forecast)}${metric('Budget less forecast', data.cost_forecast.forecast_variance, Number(data.cost_forecast.forecast_variance) < 0 ? 'Over budget warning' : 'Available variance')}</div>` : ''}<div class="summary-note">Core forecast includes authoritative outstanding purchase bills, unbilled PO balances, unpaid approved payroll and director/manager-entered other cash rows. Provisional subcontract claims remain separate because the same obligation may later appear as a posted bill.</div><section class="card cash-chart-card"><div class="card-head"><div><h2>12-month cash schedule</h2><p>Planned core cash, provisional subcontract exposure and posted Accounts cash</p></div></div><div class="cash-chart" role="img" aria-label="Monthly cash forecast">${data.months
      .map(
        (row) =>
          `<div class="cash-chart-month"><div class="cash-chart-bars"><i class="planned" style="height:${(Number(row.planned) / maximum) * 100}%" title="Planned ${money(row.planned)}"></i><i class="provisional" style="height:${(Number(row.provisional) / maximum) * 100}%" title="Provisional subcontract ${money(row.provisional)}"></i><i class="actual" style="height:${(Number(row.actual) / maximum) * 100}%" title="Actual ${money(row.actual)}"></i></div><b>${esc(monthLabel(row.month))}</b><small>${money(row.planned)}</small></div>`,
      )
      .join(
        '',
      )}</div><div class="cash-legend"><span class="planned">Core planned</span><span class="provisional">Provisional subcontract</span><span class="actual">Actual Accounts cash</span></div></section><section class="card"><div class="card-head"><div><h2>Scheduled requirements</h2><p>Overdue items remain in the first month and 30-day requirement</p></div></div><div class="table-wrap"><table><thead><tr><th>Due date</th><th>Source</th><th>Reference</th><th>Amount</th><th>Timing</th></tr></thead><tbody>${data.events.map((event) => `<tr><td>${esc(event.due_date)}</td><td>${esc(event.kind)}</td><td>${esc(event.label)}</td><td>${money(event.amount)}</td><td>${event.overdue ? '<span class="badge Overdue">Overdue</span>' : 'Scheduled'}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">No scheduled cash requirements.</td></tr>'}</tbody></table></div></section><details class="card cash-revisions"><summary>Other cash plan revisions · ${data.revisions.length}</summary><div class="table-wrap"><table><thead><tr><th>Version</th><th>Reason</th><th>Rows</th><th>Updated by</th></tr></thead><tbody>${data.revisions.map((revision) => `<tr><td>v${revision.version}</td><td>${esc(revision.note)}</td><td>${revision.rows.length}</td><td>${esc(revision.created_by_name)}<small>${esc(String(revision.created_at).slice(0, 10))}</small></td></tr>`).join('') || '<tr><td colspan="4" class="empty">No explicit other-cash plan has been entered.</td></tr>'}</tbody></table></div></details>`;
    root.querySelector('#cash-portfolio').onclick = () => {
      selected = '';
      load();
    };
    root.querySelector('#cash-plan-revise')?.addEventListener('click', () => revise(data));
    enhanceDataTables?.({ root, csrf, company, page: data.project.name + ' cash forecast', toast });
  };
  const revise = (data) => {
    const existing = data.revision?.rows || [];
    modal(
      `<form id="cash-plan-form"><div class="modal-header"><h2>Revise other planned cash</h2><button data-close aria-label="Close">×</button></div><div class="form-grid"><p class="accounts-note wide">Add only expected cash requirements not already represented by purchase bills, purchase orders or approved payroll. Saving creates a new immutable revision.</p><div class="wide" id="cash-plan-rows"></div><button type="button" class="btn secondary wide" id="cash-plan-add">+ Add monthly row</button><label class="field wide">Revision reason<textarea name="note" maxlength="2000" required></textarea></label></div><p class="form-error" id="cash-plan-error" role="alert"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">Save revision</button></div></form>`,
    );
    const holder = document.querySelector('#cash-plan-rows');
    const add = (row = {}) => {
      const element = document.createElement('div');
      element.className = 'cash-plan-row';
      element.innerHTML = `<label class="field">Month<input type="month" data-cash-month value="${esc(row.month || data.as_of.slice(0, 7))}" required></label><label class="field">Category / purpose<input data-cash-category maxlength="160" value="${esc(row.category || '')}" required></label><label class="field">Amount (NPR)<input data-cash-amount type="number" min="0.01" step="0.01" value="${esc(row.amount || '')}" required></label><button type="button" class="linkbutton danger" aria-label="Remove cash row">Remove</button>`;
      element.querySelector('button').onclick = () => element.remove();
      holder.append(element);
    };
    existing.forEach(add);
    if (!existing.length) add();
    document.querySelector('#cash-plan-add').onclick = () => add();
    document.querySelector('#cash-plan-form').onsubmit = async (event) => {
      event.preventDefault();
      event.submitter.disabled = true;
      const rows = [...holder.querySelectorAll('.cash-plan-row')].map((row) => ({
        month: row.querySelector('[data-cash-month]').value,
        category: row.querySelector('[data-cash-category]').value,
        amount: row.querySelector('[data-cash-amount]').value,
      }));
      try {
        await api('cash-forecast?project_id=' + encodeURIComponent(data.project.id), 'POST', {
          version: data.revision?.version || 0,
          rows,
          note: event.target.elements.note.value,
        });
        close();
        await load();
        toast('Cash forecast revision saved');
      } catch (error) {
        document.querySelector('#cash-plan-error').textContent = error.message;
        event.submitter.disabled = false;
      }
    };
  };
  await load();
}
