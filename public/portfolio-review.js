import { mountPlanning } from './portfolio-planning.js';
const escape = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch],
  );
const show = (value) => (value == null || value === '' ? '—' : escape(value));
const button = (label, action) =>
  `<button type="button" class="linkbutton" ${action}>${escape(label)}</button>`;
let sort = 'priority',
  asOf = '';
export async function mountPortfolio(
  host,
  { api, openProject, openSource, toast, search, filter, context },
) {
  if (!host) return;
  let data;
  const load = async () => {
    data = await api('portfolio' + (asOf ? '?as_of=' + encodeURIComponent(asOf) : ''));
    if (!asOf) context.updateSummary(data);
    draw();
  };
  function draw() {
    if (!host.isConnected) return;
    const review = new Map(data.reviews.map((r) => [r.project_id, r]));
    const priorities = new Map();
    data.items.forEach((i, n) => {
      if (!i.archived && !priorities.has(i.projectId)) priorities.set(i.projectId, n);
    });
    const rows = data.rows
      .filter(
        (r) =>
          (!filter || filter === r.id) &&
          (!search ||
            [r.name, r.manager, context.projects.find((p) => p.id === r.id)?.code]
              .join(' ')
              .toLowerCase()
              .includes(search.toLowerCase())),
      )
      .map((r) => ({ ...r, display: asOf ? review.get(r.id)?.metrics : r }))
      .sort((a, b) =>
        sort === 'name'
          ? a.name.localeCompare(b.name)
          : sort === 'slip'
            ? (b.display?.slip ?? -Infinity) - (a.display?.slip ?? -Infinity)
            : asOf
              ? a.name.localeCompare(b.name)
              : (priorities.get(a.id) ?? Infinity) - (priorities.get(b.id) ?? Infinity),
      );
    host.innerHTML = `<div class="card-head"><div><h2>Portfolio review</h2><p>${asOf ? 'Showing the latest saved review on or before the selected date.' : 'Current schedule and site evidence across assigned projects.'}</p></div></div>
    <div class="filter-row"><label>Review as of <input data-date type="date" value="${escape(asOf)}"></label>${asOf ? button('Return to current', 'data-current') : ''}<label>Sort by <select data-sort>${[
      ['priority', 'Decision priority'],
      ['slip', 'Schedule slip'],
      ['name', 'Project name'],
    ]
      .map(([v, t]) => `<option value="${v}" ${sort === v ? 'selected' : ''}>${t}</option>`)
      .join('')}</select></label></div>
    <div class="table-wrap"><table><thead><tr><th>Project / manager</th><th>Physical progress</th><th>Next milestone</th><th>Schedule finish / baseline</th><th>Last site report</th><th>${asOf ? 'Captured' : 'Priority decision'}</th><th>Review</th></tr></thead><tbody>${
      rows
        .map((r) => {
          const d = r.display,
            last = review.get(r.id),
            idx = priorities.get(r.id),
            item = data.items[idx];
          const delta =
            d && !asOf && last && d.progress != null && last.metrics.progress != null
              ? Number(d.progress) - Number(last.metrics.progress)
              : null;
          return `<tr><td>${button(d?.name || r.name, `data-project="${escape(r.id)}" data-detail="${escape(r.id)}"`)}<small>${show(d?.manager)}</small></td><td>${d?.progress == null ? '—' : escape(Number(d.progress).toFixed(1)) + '%'}<small>${delta == null ? '' : escape(delta.toFixed(1)) + ' points since ' + escape(last.review_date)}</small></td><td>${d?.next ? button(d.next.title, `data-stage="${escape(d.next.id)}" data-parent="${escape(r.id)}"`) : '—'}<small>${show(d?.next?.end_date)}</small></td><td>${show(d?.finish)}<small>Baseline ${show(d?.baseline)} · ${d?.slip == null ? 'Unknown variance' : escape(d.slip) + ' days'}</small></td><td>${show(d?.last_report)}<small>${d?.last_report && (Date.parse(d.local_day) - Date.parse(d.last_report)) / 86400000 > Number(d.settings?.cadence_days || 7) ? 'Site update overdue' : ''}</small></td><td>${asOf ? show(last?.review_date) : item ? button(item.title, `data-source="${idx}"`) : 'No open signal'}<small>${asOf ? '' : escape(item?.priority_reason || '')}</small></td><td>${last ? button('View review', `data-review="${escape(r.id)}"`) : 'No saved review'} ${!asOf && data.edit ? button('Capture today', `data-capture="${escape(r.id)}"`) : ''}</td></tr>`;
        })
        .join('') || '<tr><td colspan="7">No matching projects.</td></tr>'
    }</tbody></table></div><div data-review-detail></div>
    ${!asOf ? `<details><summary>Decision follow-up</summary>${data.items.map((i, n) => (rows.some((r) => r.id === i.projectId) ? `<article class="summary-note">${i.archived ? escape(i.title) + ' · Source cleared' : button(i.title, `data-source="${n}"`)} · ${show(i.detail)}<br>${show(i.priority_reason || i.reviewer)} · Due ${show(i.due_date)} ${i.history.length ? ' · ' + escape(i.history[0].state) + ' · ' + escape(i.history[0].owner_name) : ''} ${button('Follow-up', `data-follow="${n}"`)}</article>` : '')).join('') || '<p>No open decisions.</p>'}<div data-follow-form></div></details>` : ''}`;
    const headers = [...host.querySelectorAll('thead th')];
    for (const row of host.querySelectorAll('tbody tr'))
      [...row.cells].forEach((cell, n) => (cell.dataset.label = headers[n]?.textContent || ''));
    if (data.edit && !asOf) {
      const planning = document.createElement('section');
      host.append(planning);
      mountPlanning(planning, {
        api,
        projects: context.projects,
        toast,
        can: context.can,
        refresh: context.refresh,
        escape,
      });
    }
    host.querySelector('[data-sort]').onchange = (e) => {
      sort = e.target.value;
      draw();
    };
    host.querySelector('[data-date]').onchange = (e) => {
      asOf = e.target.value;
      load().catch((e) => toast(e.message));
    };
  }
  host.onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const a = b.dataset,
      detail = host.querySelector('[data-review-detail]');
    try {
      if ('current' in a) {
        asOf = '';
        await load();
      }
      if (a.project) openProject(a.project, 'Overview');
      if (a.stage) openProject(a.parent, 'Stage:' + a.stage + ':Overview');
      if (a.source != null) openSource(data.items[Number(a.source)]);
      if (a.capture) {
        b.disabled = true;
        await api('portfolio/reviews', 'POST', { project_id: a.capture });
        await load();
        toast('Review captured');
      }
      if (a.review) {
        const r = data.reviews.find((r) => r.project_id === a.review),
          c = r.commercial;
        const settings = r.metrics.settings || {},
          cur = settings.currency || 'NPR',
          rate = Number(settings.exchange_rate || 1);
        const currency = (v) =>
          v == null
            ? 'Incomplete'
            : new Intl.NumberFormat(settings.locale || 'en-IN', {
                style: 'currency',
                currency: cur,
                trailingZeroDisplay: 'stripIfInteger',
              }).format(Number(v) * rate);
        detail.innerHTML = `<section class="summary-note"><h3>${escape(r.metrics.name)} · ${escape(r.review_date)}</h3><p>Schedule finish ${show(r.metrics.finish)} · Original baseline ${show(r.metrics.baseline)}</p>${data.financial ? `<p>Approved budget ${escape(currency(c?.current_budget))} · Reviewed cost ${escape(currency(c?.reviewed_actual_cost))} · Estimate to complete ${escape(currency(c?.estimate_to_complete))} · Forecast final cost ${escape(currency(c?.forecast_at_completion))} · Budget less forecast ${escape(currency(c?.forecast_variance))}</p><p>${cur === 'NPR' ? '' : escape('1 NPR = ' + rate + ' ' + cur + ' on ' + settings.rate_date + '. Original forecast (NPR): ' + (c?.forecast_at_completion || 'Incomplete'))} ${escape(c?.plan_note || '')}</p><p>${c?.forecast_at_completion != null && r.previous_commercial?.forecast_at_completion != null ? 'Change since previous review: ' + escape(currency(Number(c.forecast_at_completion) - Number(r.previous_commercial.forecast_at_completion))) : 'Previous comparable forecast unavailable.'} ${c?.review_complete === false ? 'Cost reconciliation incomplete.' : ''}</p>` : ''}</section>`;
        detail.scrollIntoView({ block: 'start' });
      }
      if (a.follow != null) {
        const i = data.items[Number(a.follow)],
          latest = i.history[0],
          target = host.querySelector('[data-follow-form]');
        target.innerHTML = `<h3>${escape(i.title)}</h3>${i.history.map((h) => `<p>${show(h.updated_at)} · ${show(h.owner_name)} · ${show(h.state)} · ${show(h.outcome)}</p>`).join('')}${data.edit ? `<form><label>Accountable person <input name="owner_name" required maxlength="160" value="${escape(latest?.owner_name)}"></label><label>Decision deadline <input name="due_date" type="date" required value="${escape(latest?.due_date || i.due_date)}"></label><label>Status <select name="state">${['Open', 'Decided', 'Verified'].map((s) => `<option ${latest?.state === s ? 'selected' : ''}>${s}</option>`).join('')}</select></label><label>Action or verified outcome <textarea name="outcome" required maxlength="2000"></textarea></label><button class="btn">Save follow-up</button></form>` : ''}`;
        target.scrollIntoView({ block: 'nearest' });
        const form = target.querySelector('form');
        if (form)
          form.onsubmit = async (event) => {
            event.preventDefault();
            const submit = form.querySelector('button');
            submit.disabled = true;
            try {
              await api('portfolio/followups', 'POST', {
                ...Object.fromEntries(new FormData(form)),
                project_id: i.projectId,
                source_id: i.id,
                source_kind: i.kind,
                revision: latest?.revision || 0,
              });
              await load();
              toast('Follow-up recorded');
            } catch (error) {
              toast(error.message);
            } finally {
              submit.disabled = false;
            }
          };
      }
    } catch (error) {
      toast(error.message);
      b.disabled = false;
    }
  };
  try {
    if (!asOf && context.summary) {
      data = context.summary;
      draw();
    } else await load();
  } catch (error) {
    host.textContent = 'Portfolio review unavailable. ' + error.message;
  }
}
