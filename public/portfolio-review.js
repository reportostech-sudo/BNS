import { mountPlanning } from './portfolio-planning.js';
const escape = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch],
  );
const show = (value) => (value == null || value === '' ? '—' : escape(value));
const button = (label, action, style = 'linkbutton') =>
  `<button type="button" class="${style}" ${action}>${escape(label)}</button>`;
const reviewDate = (value, fallback = '—') =>
  value ? `<time datetime="${escape(value)}">${escape(value)}</time>` : fallback;
const percent = (value) =>
  value == null ? '—' : Number(value).toFixed(1).replace(/\.0$/, '') + '%';
const variance = (value) =>
  value == null
    ? 'Baseline unavailable'
    : Number(value) === 0
      ? 'On baseline'
      : Math.abs(Number(value)) +
        (Math.abs(Number(value)) === 1 ? ' day ' : ' days ') +
        (value > 0 ? 'late' : 'early');
let sort = 'priority',
  asOf = '';
export async function mountPortfolio(
  host,
  { api, openProject, openSource, toast, projectIds, context },
) {
  if (!host) return;
  let data,
    request = 0;
  const load = async (date = asOf) => {
    const generation = ++request;
    const result = await api('portfolio' + (date ? '?as_of=' + encodeURIComponent(date) : ''));
    if (!host.isConnected || generation !== request) return;
    asOf = date;
    data = result;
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
      .filter((row) => projectIds.has(row.id))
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
    const decisions = data.items
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => projectIds.has(item.projectId));
    const cards = rows.map((r) => {
      const metrics = r.display;
      const saved = review.get(r.id);
      const decisionIndex = priorities.get(r.id);
      const decision = data.items[decisionIndex];
      const reportDate = metrics?.last_report;
      const overdue =
        reportDate &&
        (Date.parse(metrics.local_day) - Date.parse(reportDate)) / 86400000 >
          Number(metrics.settings?.cadence_days || 7);
      const delta =
        metrics?.progress != null && !asOf && saved?.metrics.progress != null
          ? Number(metrics.progress) - Number(saved.metrics.progress)
          : null;
      const progress = Number(metrics?.progress);
      const canCapture = !asOf && data.edit;
      const detailId = 'portfolio-saved-' + escape(r.id);
      return `<article class="portfolio-review-card" aria-labelledby="portfolio-name-${escape(r.id)}">
        <header class="portfolio-review-card-head">
          <div>
            <h3 id="portfolio-name-${escape(r.id)}">${button(metrics?.name || r.name, `data-project="${escape(r.id)}" data-detail="${escape(r.id)}"`, 'report-link')}</h3>
            ${metrics?.manager || r.manager ? `<p>${escape(metrics?.manager || r.manager)}</p>` : ''}
          </div>
          ${
            asOf
              ? `<span class="review-indicator">${saved ? 'Captured ' + reviewDate(saved.review_date) : 'No saved review'}</span>`
              : metrics?.slip != null
                ? `<span class="review-indicator ${metrics.slip > 0 ? 'is-warning' : ''}">${escape(variance(metrics.slip))}</span>`
                : ''
          }
        </header>
        <div class="portfolio-review-progress">
          <div class="portfolio-progress"><span><strong>${percent(metrics?.progress)}</strong> actual</span><span>${percent(metrics?.planned)} planned</span></div>
          ${metrics?.progress != null && Number.isFinite(progress) ? `<div class="portfolio-progress-track" aria-hidden="true"><span style="width:${Math.min(100, Math.max(0, progress))}%"></span></div>` : ''}
          ${delta == null ? '' : `<small>${delta > 0 ? '+' : ''}${delta.toFixed(1)} pts since ${reviewDate(saved.review_date)}</small>`}
        </div>
        <dl class="portfolio-review-card-facts">
          <div><dt>Next milestone</dt><dd>${
            metrics?.next
              ? button(
                  metrics.next.title,
                  `data-stage="${escape(metrics.next.id)}" data-parent="${escape(r.id)}"`,
                )
              : '—'
          }</dd>${metrics?.next?.end_date ? `<dd class="portfolio-review-muted">Due ${reviewDate(metrics.next.end_date)}</dd>` : ''}</div>
          <div><dt>Schedule finish</dt><dd>${reviewDate(metrics?.finish)}</dd><dd class="portfolio-review-muted">${metrics?.baseline ? 'Baseline ' + reviewDate(metrics.baseline) : 'Baseline unavailable'}</dd></div>
          <div><dt>Last site report</dt><dd>${reviewDate(reportDate, 'Unavailable')}</dd>${overdue ? '<dd><span class="review-indicator is-warning">Update overdue</span></dd>' : ''}</div>
        </dl>
        ${
          !asOf && decision
            ? `<section class="portfolio-review-priority"><h4>Priority decision</h4>${button(decision.title, `data-source="${decisionIndex}"`)}
          ${decision.priority_reason ? `<small>${escape(decision.priority_reason)}</small>` : ''}</section>`
            : ''
        }
        ${
          saved || canCapture
            ? `<footer class="portfolio-review-actions">
          ${canCapture ? button('Capture today', `data-capture="${escape(r.id)}"`, 'btn') : ''}
          ${saved ? button('View review', `data-review="${escape(r.id)}" aria-expanded="false" aria-controls="${detailId}"`, 'btn secondary') : '<span>No saved review</span>'}
        </footer>`
            : ''
        }
        ${saved ? `<div id="${detailId}" data-review-detail hidden></div>` : ''}
      </article>`;
    });
    host.innerHTML = `<div class="portfolio-panel-head"><div><h2>Portfolio review</h2>
      <p>${asOf ? 'Saved reviews on or before ' + escape(asOf) : 'Schedule, progress, site reports and decisions'}</p></div>
      <span>${rows.length} project${rows.length === 1 ? '' : 's'}</span></div>
    <div class="portfolio-review-tools">
      <label>Review as of<input data-date type="date" value="${escape(asOf)}"></label>
      <label>Sort by<select data-sort>${[
        ['priority', asOf ? 'Project name (saved reviews)' : 'Decision priority'],
        ['slip', 'Schedule slip'],
        ['name', 'Project name'],
      ]
        .map(
          ([value, label]) =>
            `<option value="${value}" ${sort === value ? 'selected' : ''}>${label}</option>`,
        )
        .join('')}</select></label>
      ${asOf ? button('Return to current', 'data-current', 'btn secondary') : ''}
    </div>
    <div class="portfolio-review-grid">${cards.join('') || '<p class="empty">No projects match your filters.</p>'}</div>
    ${
      !asOf
        ? `<details class="portfolio-disclosure"><summary>Decision follow-up<span>${decisions.filter(({ item }) => !item.archived).length} open</span></summary>
      <div class="portfolio-decisions">${
        decisions
          .map(
            ({ item, index }) =>
              `<article><div><strong>${item.archived ? escape(item.title) : button(item.title, `data-source="${index}"`)}</strong><p>${show(item.detail)}</p>
        <small>${show(item.priority_reason || item.reviewer)} · Due ${show(item.due_date)}${item.archived ? ' · Source cleared' : ''}${item.history.length ? ' · ' + escape(item.history[0].state) + ' · ' + escape(item.history[0].owner_name) : ''}</small></div>
        ${button('Follow-up', `data-follow="${index}"`, 'btn secondary')}</article>`,
          )
          .join('') || '<p>No decisions for the selected projects.</p>'
      }</div>
      <div data-follow-form></div>
    </details>`
        : ''
    }`;
    if (data.edit && !asOf) {
      const planning = document.createElement('section');
      planning.className = 'portfolio-planning';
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
      host.querySelector('[data-sort]')?.focus({ preventScroll: true });
    };
    host.querySelector('[data-date]').onchange = (event) => {
      load(event.target.value).catch((error) => {
        event.target.value = asOf;
        toast(error.message);
      });
    };
  }
  host.onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const a = b.dataset;
    try {
      if ('current' in a) {
        await load('');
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
        const detail = b.closest('article').querySelector('[data-review-detail]');
        const wasOpen = !detail.hidden;
        const open = host.querySelector('[data-review][aria-expanded="true"]');
        if (open) {
          open.setAttribute('aria-expanded', 'false');
          open.closest('article').querySelector('[data-review-detail]').hidden = true;
        }
        if (wasOpen) return;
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
        const schedule = [
          ['Schedule finish', r.metrics.finish],
          ['Original baseline', r.metrics.baseline],
        ];
        const costs = [
          ['Approved budget', c?.current_budget],
          ['Reviewed cost', c?.reviewed_actual_cost],
          ['Estimate to complete', c?.estimate_to_complete],
          ['Forecast final cost', c?.forecast_at_completion],
          ['Budget less forecast', c?.forecast_variance],
        ];
        const facts = (pairs) =>
          `<dl class="portfolio-review-facts">${pairs
            .map(([label, value]) => `<div><dt>${label}</dt><dd>${show(value)}</dd></div>`)
            .join('')}</dl>`;
        const previousForecast = r.previous_commercial?.forecast_at_completion;
        const comparison =
          c?.forecast_at_completion != null && previousForecast != null
            ? 'Change since previous review: ' +
              currency(Number(c.forecast_at_completion) - Number(previousForecast))
            : 'Previous comparable forecast unavailable.';
        detail.innerHTML = `<section class="portfolio-saved-review" tabindex="-1">
          <h3>${escape(r.metrics.name)} · ${escape(r.review_date)}</h3>
          ${facts(schedule)}
          ${
            data.financial
              ? `${facts(costs.map(([label, value]) => [label, currency(value)]))}
            ${cur === 'NPR' ? '' : `<p>${escape('1 NPR = ' + rate + ' ' + cur + ' on ' + settings.rate_date + '. Original forecast (NPR): ' + (c?.forecast_at_completion ?? 'Incomplete'))}</p>`}
            ${c?.plan_note ? `<p>${escape(c.plan_note)}</p>` : ''}
            <p>${escape(comparison)} ${c?.review_complete === false ? 'Cost reconciliation incomplete.' : ''}</p>`
              : ''
          }
        </section>`;
        detail.hidden = false;
        b.setAttribute('aria-expanded', 'true');
        detail.firstElementChild.focus({ preventScroll: true });
        detail.scrollIntoView({ block: 'nearest' });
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
