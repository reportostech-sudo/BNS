export function mountPlanning(host, { api, projects, toast, can, escape, refresh }) {
  const opts = (list, selected) =>
    list
      .map(
        ([k, v]) =>
          `<option value="${escape(k)}" ${k === selected ? 'selected' : ''}>${escape(v)}</option>`,
      )
      .join('');
  const projectOptions = opts(projects.map((p) => [p.id, p.name]));
  if (!projects.length) return;
  host.innerHTML = `<details><summary>Two-week resource plan</summary><label>Window starts <input type="date" data-from></label><div data-schedule></div></details>${can('create:projects') ? `<details><summary>Project setup and templates</summary><label>Configure project <select data-target>${projectOptions}</select></label><div data-settings></div></details>` : ''}`;
  const from = host.querySelector('[data-from]'),
    schedule = host.querySelector('[data-schedule]');
  from.value = new Date().toISOString().slice(0, 10);
  async function load() {
    const plan = await api('portfolio/planning?from=' + from.value);
    const project = (id) => projects.find((p) => p.id === id)?.name || 'Assigned site';
    const asset = (id, type) =>
      plan.assets.find((r) => r.id === id && r.type === type)?.name || 'Assigned resource';
    schedule.innerHTML = `<div class="table-wrap"><table><thead><tr><th>Resource</th><th>Project and work</th><th>Work dates</th><th>Travel / status</th></tr></thead><tbody>${plan.bookings.map((r) => `<tr><td>${escape(asset(r.resource_id, r.resource_type))}</td><td>${escape(project(r.project_id))} · ${escape(r.purpose)}</td><td>${escape(r.starts_on)} → ${escape(r.ends_on)}</td><td>${escape(r.travel_days)} travel days <button class="linkbutton" data-move="${escape(r.id)}">Preview move</button> <button class="linkbutton" data-cancel="${escape(r.id)}">Release</button></td></tr>`).join('')}${plan.requests.map((r) => `<tr><td>${escape(r.equipment_id ? asset(r.equipment_id, 'Equipment') : r.machine_type)}</td><td>${escape(project(r.project_id))} · ${escape(r.work_description)}</td><td>${escape(r.required_from)} → ${escape(r.required_to)}</td><td>${escape(r.status)}</td></tr>`).join('') || ''}</tbody></table></div>${!plan.requests.length && !plan.bookings.length ? '<p>No bookings or requests in this window.</p>' : ''}<form class="form-grid"><label>Project <select name="project_id">${projectOptions}</select></label><label>Crew and equipment <select name="resource" multiple size="4" required>${opts(plan.assets.map((r) => [r.type + ':' + r.id, r.name + ' · ' + r.type + ' · ' + project(r.project_id)]))}</select></label><label>From <input type="date" name="starts_on" value="${escape(from.value)}" required></label><label>Through <input type="date" name="ends_on" value="${escape(from.value)}" required></label><label>Travel days before start <input type="number" name="travel_days" min="0" max="30" value="0" required></label><label>Activity or maintenance window <input name="purpose" maxlength="500" required></label><button class="btn">Preview availability</button></form><div data-preview></div>`;
    const form = schedule.querySelector('form'),
      preview = schedule.querySelector('[data-preview]');
    form.oninput = () => {
      preview.replaceChildren();
    };
    form.onsubmit = async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(form));
      body.resources = new FormData(form).getAll('resource').map((value) => {
        const [type, id] = value.split(':');
        return { type, id };
      });
      body.resource_type = body.resources[0].type;
      body.move_id = form.dataset.move || null;
      try {
        const r = await api('portfolio/booking-preview', 'POST', body);
        preview.innerHTML = r.available
          ? '<p>Available for this work and travel window.</p><button class="btn">Confirm booking</button>'
          : '<p>Unavailable during this window: ' + escape(r.conflicts.join(', ')) + '.</p>';
        const confirm = preview.querySelector('button');
        if (confirm)
          confirm.onclick = async () => {
            confirm.disabled = true;
            try {
              await api('portfolio/book', 'POST', body);
              await load();
            } catch (e) {
              toast(e.message);
            }
          };
      } catch (e) {
        toast(e.message);
      }
    };
    for (const b of schedule.querySelectorAll('[data-move]'))
      b.onclick = () => {
        const r = plan.bookings.find((r) => r.id === b.dataset.move);
        form.dataset.move = r.id;
        for (const key of ['project_id', 'starts_on', 'ends_on', 'travel_days', 'purpose'])
          form.elements[key].value = r[key];
        form.elements.resource.value = r.resource_type + ':' + r.resource_id;
        preview.textContent = 'Preview new dates or a different site before moving this booking.';
        form.scrollIntoView({ block: 'nearest' });
        form.elements.starts_on.focus();
      };
    for (const b of schedule.querySelectorAll('[data-cancel]'))
      b.onclick = async () => {
        const r = plan.bookings.find((r) => r.id === b.dataset.cancel);
        try {
          await api('portfolio/cancel-booking', 'POST', { project_id: r.project_id, id: r.id });
          await load();
        } catch (e) {
          toast(e.message);
        }
      };
  }
  host.querySelector('details').ontoggle = (e) => {
    if (e.target.open) load().catch((e) => toast(e.message));
  };
  from.onchange = () => load().catch((e) => toast(e.message));
  const target = host.querySelector('[data-target]');
  if (!target) return;
  function settings() {
    const p = projects.find((p) => p.id === target.value),
      s = p.review_settings || {},
      out = host.querySelector('[data-settings]');
    const field = (label, key, value, type = 'text') =>
      `<label>${label} <input name="${key}" type="${type}" value="${escape(value)}" ${key === 'exchange_rate' ? 'step="any"' : ''}></label>`;
    out.innerHTML = `<form class="form-grid">${field('Time zone', 'time_zone', s.time_zone || 'Asia/Kathmandu')}${field('Number locale', 'locale', s.locale || 'en-IN')}${field('Review display currency', 'currency', s.currency || 'NPR')}${field('Display units per NPR', 'exchange_rate', s.exchange_rate || 1, 'number')}${field('Exchange rate date', 'rate_date', s.rate_date || '', 'date')}<label>Workweek <select name="calendar">${opts(
      [
        ['all', 'Every day'],
        ['sat', 'Saturday off'],
        ['sat_sun', 'Saturday and Sunday off'],
      ],
      s.calendar || 'all',
    )}</select></label>${field('Holidays (YYYY-MM-DD, comma separated)', 'holidays', (s.holidays || []).join(', '))}<label>Preferred units <select name="units">${opts(
      [
        ['metric', 'Metric'],
        ['US customary', 'US customary'],
      ],
      s.units,
    )}</select></label>${field('Site report interval in days', 'cadence_days', s.cadence_days || 7, 'number')}<label>Required documents <textarea name="documents">${escape(s.documents)}</textarea></label><button class="btn">Save project settings</button></form>${can('manage:boq') && projects.length > 1 ? `<label>Use setup from <select data-template>${opts(projects.filter((o) => o.id !== p.id).map((o) => [o.id, o.name]))}</select></label><button class="btn secondary" data-preview-template>Preview template</button><div data-template-detail></div>` : ''}`;
    out.querySelector('form').onsubmit = async (e) => {
      e.preventDefault();
      const settings = Object.fromEntries(new FormData(e.target));
      settings.holidays = settings.holidays
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      try {
        await api('portfolio/region', 'POST', { project_id: p.id, settings });
        await refresh();
        toast('Project settings saved');
      } catch (e) {
        toast(e.message);
      }
    };
    const selector = out.querySelector('[data-template]');
    if (!selector) return;
    const detail = out.querySelector('[data-template-detail]');
    selector.onchange = () => detail.replaceChildren();
    out.querySelector('[data-preview-template]').onclick = async () => {
      const body = { project_id: p.id, source_id: selector.value };
      try {
        const r = await api('portfolio/template-preview', 'POST', body);
        detail.innerHTML = `<p>Apply to ${escape(p.name)}</p><p>Work packages: ${escape(r.packages.map((x) => x.code + ' ' + x.name).join(', ') || 'None')}</p><p>Inactive approval definitions: ${escape(r.workflows.map((x) => x.name).join(', ') || 'None')}</p><pre>${escape(JSON.stringify(r.settings, null, 2))}</pre><button class="btn">Apply this setup</button>`;
        const b = detail.querySelector('button');
        b.onclick = async () => {
          b.disabled = true;
          try {
            await api('portfolio/template-apply', 'POST', { ...body, hash: r.hash });
            await refresh();
            toast('Template applied');
          } catch (e) {
            toast(e.message);
          }
        };
      } catch (e) {
        toast(e.message);
      }
    };
  }
  target.onchange = settings;
  settings();
}
