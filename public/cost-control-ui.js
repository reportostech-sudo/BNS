const e = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const money = (v) =>
  v == null
    ? 'Not set'
    : 'NPR ' +
      new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
        Number(v),
      );
export async function loadCostControl(context) {
  const { root, id, api, modal, close, toast, enhanceDataTables, csrf, company } = context;
  if (!root) return;
  const path = 'projects/' + encodeURIComponent(id) + '/cost-control';
  try {
    const data = await api(path);
    if (!root.isConnected) return;
    const s = data.summary;
    const commercial = data.commercial_position || {
      summary: {},
      purchase_commitments: [],
      subcontract_commitments: [],
    };
    const c = commercial.summary;
    const unresolved = data.sources.filter((source) => !source.valid && !source.automatic);
    const unresolvedTypes = [...new Set(unresolved.map((source) => source.type))];
    const visibleSources = context.onlyUnresolved ? unresolved : data.sources;
    const reviewQueue =
      '<div class="summary-note" role="status"><b>Unresolved costs</b> · ' +
      (unresolvedTypes
        .map((type) => e(type) + ': ' + unresolved.filter((source) => source.type === type).length)
        .join(' · ') || 'No unresolved sources') +
      '</div><button class="btn secondary" id="cost-review-filter">' +
      (context.onlyUnresolved ? 'Show all sources' : 'Show unresolved sources') +
      '</button>';
    const metric = (title, value) =>
        `<div class="project-metric"><small>${e(title)}</small><strong>${e(money(value))}</strong></div>`,
      table = (headers, rows) =>
        `<div class="table-wrap"><table><thead><tr>${headers.map((h) => `<th>${e(h)}</th>`).join('')}</tr></thead><tbody>${rows.join('') || `<tr><td colspan="${headers.length}">No records.</td></tr>`}</tbody></table></div>`;
    root.innerHTML = `<section class="project-section cost-control-page"><div class="card-head"><h3>Commercial position</h3>${data.can_manage ? '<button class="btn secondary" id="cost-plan-edit">Revise cost plan</button>' : ''}</div><p class="accounts-note">A single management view of approved budget changes, incurred cost, open commitments, accrual exposure, cash paid and completion forecast. The cost budget is separate from the client contract value. Source registers remain authoritative and are not posted again here.</p><div class="commercial-metrics">${metric('Base cost budget', c.base_budget)}${metric('Approved changes', c.approved_changes)}${metric('Current control budget', c.current_budget)}${metric('Reviewed actual cost', c.reviewed_actual_cost)}${metric('Open PO commitments', c.purchase_commitments)}${metric('Open subcontract commitments', c.subcontract_commitments)}${metric('Received not invoiced', c.received_not_invoiced)}${metric('Cash paid', c.cash_paid)}${metric('Estimate to complete', c.estimate_to_complete)}${metric('Uncommitted forecast allowance', c.uncommitted_forecast_allowance)}${metric('Forecast at completion', c.forecast_at_completion)}${metric('Budget less forecast', c.forecast_variance)}</div><p class="accounts-note commercial-formula" role="status"><b>${s.review_complete ? 'All currently recorded cost sources reviewed.' : 'Provisional: ' + s.unreviewed_count + ' source(s) need review; ' + s.orphaned_count + ' inactive review(s); ' + s.bill_conflicts + ' bill allocation conflict(s).'}</b><br>Current budget = base budget + approved variations. Forecast = reviewed actual cost + entered estimate to complete. Open commitments are shown inside the estimate-to-complete requirement and are not added twice. Received-not-invoiced is part of purchase commitments. Cash paid is a liquidity measure, not an additional cost.</p><div class="commercial-drilldowns"><details open><summary>Purchase commitments · ${commercial.purchase_commitments.length}</summary>${table(
      ['PO / supplier', 'Ordered', 'Invoiced', 'Open commitment', 'Received not invoiced'],
      commercial.purchase_commitments.map(
        (row) =>
          `<tr><td><strong>${e(row.reference)}</strong><small>${e(row.supplier)}</small></td><td>${e(money(row.ordered))}</td><td>${e(money(row.invoiced))}</td><td>${e(money(row.open_commitment))}</td><td>${e(money(row.received_not_invoiced))}</td></tr>`,
      ),
    )}</details><details><summary>Subcontract commitments · ${commercial.subcontract_commitments.length}</summary>${table(
      ['Work order / subcontractor', 'Order value', 'Certified', 'Open commitment'],
      commercial.subcontract_commitments.map(
        (row) =>
          `<tr><td><strong>${e(row.reference)}</strong><small>${e(row.supplier)}</small></td><td>${e(money(row.ordered))}</td><td>${e(money(row.certified))}</td><td>${e(money(row.open_commitment))}</td></tr>`,
      ),
    )}</details></div><div class="card-head cost-reconciliation-heading"><h3>Cost-source reconciliation</h3></div>${reviewQueue}<details open><summary>Source reconciliation · ${data.sources.length} records</summary><p class="accounts-note">For each source, confirm the part already included in posted bills, the extra incurred cost to recognise, and any duplicate/excluded part. Equal amounts alone do not prove a match. Subcontract sources use gross approved claims before retention, advance recovery or deductions.</p>${table(
      ['Date / type', 'Source', 'Amount', 'Review', 'Additional cost', 'Action'],
      visibleSources.map(
        (r) =>
          `<tr><td>${e(r.date)}<br>${e(r.type)}</td><td>${e(r.label)}</td><td>${e(money(r.amount))}</td><td>${e(r.state)}${r.decision ? '<br><small>' + e(r.decision.reviewed_by_name) + ' · ' + e(r.decision.note) + '</small>' : ''}</td><td>${r.valid ? e(money(r.additional_cost)) : 'Awaiting review'}</td><td>${r.automatic ? 'Managed in existing invoice workflow' : data.can_manage && r.eligible ? `<button class="linkbutton" data-cost-source="${e(r.type + ':' + r.id)}">Review</button>` : '—'}</td></tr>`,
      ),
    )}</details>${
      data.orphaned_decisions.length
        ? `<details open><summary>Inactive sources needing review</summary>${table(
            ['Type', 'Source ID', 'Action'],
            data.orphaned_decisions.map(
              (r) =>
                `<tr><td>${e(r.type)}</td><td>${e(r.id)}</td><td>${data.can_manage ? `<button class="linkbutton" data-cost-inactive="${e(r.type + ':' + r.id)}">Remove obsolete review</button>` : 'Manager review required'}</td></tr>`,
            ),
          )}</details>`
        : ''
    }<details><summary>Cost plan revisions · ${data.plans.length}</summary>${table(
      ['Version', 'Budget', 'Estimate to complete', 'Reason', 'Updated by'],
      data.plans.map(
        (p) =>
          `<tr><td>${e(p.version)}</td><td>${e(money(p.cost_budget))}</td><td>${e(money(p.remaining_estimate))}</td><td>${e(p.note)}</td><td>${e(p.created_by_name)}<br>${e(String(p.created_at).slice(0, 10))}</td></tr>`,
      ),
    )}</details><details><summary>Recent costing activity · last 100</summary>${table(
      ['Date', 'Action', 'User', 'Source'],
      (data.history || []).map(
        (h) =>
          `<tr><td>${e(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kathmandu', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(h.created_at)))}</td><td>${e(h.action)}</td><td>${e(h.actor_name)}</td><td>${e(h.source_type || 'Cost plan')}<br>${e(h.snapshot?.current?.note || h.snapshot?.note || '')}</td></tr>`,
      ),
    )}</details></section>`;
    enhanceDataTables?.({ root, csrf, company, page: 'Project costing', toast });
    const filter = root.querySelector('#cost-review-filter');
    if (filter)
      filter.onclick = () =>
        loadCostControl({ ...context, onlyUnresolved: !context.onlyUnresolved });
    const openForm = (title, fields, save) => {
      modal(
        `<form id="cost-control-form"><div class="modal-header"><h2>${e(title)}</h2><button type="button" data-close>×</button></div><div class="form-grid">${fields}<label class="field wide">Reason / evidence references<textarea name="note" maxlength="2000" required></textarea></label></div><p class="form-error" role="alert"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">Save review</button></div></form>`,
      );
      const form = document.querySelector('#cost-control-form');
      form.onsubmit = async (event) => {
        event.preventDefault();
        event.submitter.disabled = true;
        try {
          await save(form, Object.fromEntries(new FormData(form)));
          close();
          await loadCostControl(context);
          toast('Project costing updated');
        } catch (error) {
          form.querySelector('.form-error').textContent = error.message;
          event.submitter.disabled = false;
        }
      };
      return form;
    };
    const input = (name, label, value) =>
      `<label class="field">${e(label)}<input type="number" name="${e(name)}" min="0" step="0.01" value="${e(value ?? '0.00')}" required></label>`;
    const plan = root.querySelector('#cost-plan-edit');
    if (plan)
      plan.onclick = () =>
        openForm(
          'Revise project cost plan',
          input('cost_budget', 'Working cost budget', s.cost_budget) +
            input(
              'remaining_estimate',
              'All remaining costs (include commitments)',
              s.remaining_estimate,
            ) +
            '<p class="accounts-note wide">Enter the latest estimate for work still to complete. This replaces the previous estimate; it is not an amount added to it.</p>',
          async (form, body) =>
            api(path, 'POST', { ...body, action: 'plan', version: s.plan_version }),
        );
    root.querySelectorAll('[data-cost-source]').forEach(
      (button) =>
        (button.onclick = () => {
          const source = data.sources.find(
              (r) => r.type + ':' + r.id === button.dataset.costSource,
            ),
            d = source.decision;
          const fields =
            `<p class="wide">${e(source.label)} · <b>${e(money(source.amount))}</b></p><p class="accounts-note wide">Split the full source amount below. Zero bill allocations is allowed when recognising the cost separately or excluding it. Previously reviewed allocation amounts are prefilled.</p>` +
            data.bills
              .map((b) =>
                input(
                  'bill_' + b.id,
                  b.number +
                    ' · total ' +
                    money(b.total) +
                    ' · source coverage ' +
                    money(b.allocated_to_sources),
                  d?.allocations.find((a) => a.bill_id === b.id)?.amount || '0.00',
                ),
              )
              .join('') +
            input(
              'additional_cost',
              'Additional incurred cost outside bills',
              d?.additional_cost || '0.00',
            ) +
            input('excluded_cost', 'Duplicate / excluded amount', d?.excluded_cost || '0.00') +
            '<label class="check-row wide"><input type="checkbox" name="confirmed" required>I checked invoice evidence and other sources to avoid counting the same cost twice.</label>';
          const form = openForm('Review ' + source.type + ' cost', fields, async (form, body) =>
            api(path, 'POST', {
              action: 'review',
              source_type: source.type,
              source_id: source.id,
              source_hash: source.hash,
              version: d?.version || 0,
              allocations: data.bills
                .map((b) => ({ bill_id: b.id, amount: body['bill_' + b.id] }))
                .filter((a) => Number(a.amount) > 0),
              additional_cost: body.additional_cost,
              excluded_cost: body.excluded_cost,
              note: body.note,
              confirmed: form.elements.confirmed.checked,
            }),
          );
          form.elements.note.value = d?.note || '';
        }),
    );
    root.querySelectorAll('[data-cost-inactive]').forEach(
      (button) =>
        (button.onclick = () => {
          const r = data.orphaned_decisions.find(
            (r) => r.type + ':' + r.id === button.dataset.costInactive,
          );
          openForm(
            'Remove obsolete source review',
            '<p class="wide">This source is no longer eligible, for example after a void or rejection. Its earlier costing review will remain in activity history.</p>',
            async (form, body) =>
              api(path, 'POST', {
                ...body,
                action: 'remove',
                source_type: r.type,
                source_id: r.id,
                version: r.version,
              }),
          );
        }),
    );
  } catch (error) {
    if (root.isConnected) root.innerHTML = `<p class="form-error">${e(error.message)}</p>`;
  }
}
