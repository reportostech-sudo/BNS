import { escapeHtml as e, formatQuantity, kathmanduToday } from './ui-utils.js';

const pageSize = 25;
const categories = {
  suggested: 'Suggested work',
  review: 'On-site time to review',
  travel: 'Travel',
  key_only: 'Key on, engine unconfirmed',
};
function duration(seconds) {
  const minutes = Math.round(seconds / 60);
  return minutes < 60
    ? minutes + ' min'
    : Math.floor(minutes / 60) + ' h ' + (minutes % 60) + ' min';
}

export function renderWorkSuggestions(
  root,
  report,
  { vehicle, updated, mapLink, api, modal, close, reload },
) {
  const { suggestions, zone, can_set_zone: canSetZone } = report;
  const totals = Object.fromEntries(Object.keys(categories).map((kind) => [kind, 0]));
  for (const item of suggestions) totals[item.kind] += item.duration_seconds;
  let page = 0;
  root.innerHTML = `<section class="card vehicle-detail-card gps-work-review">
    <div class="card-head"><div><h2>GPS work evidence</h2>
      <p>${report.uses_voltage ? 'Suggested hours use estimated engine runtime and slow movement inside the work zone.' : 'Enable Engine detection to calculate suggested work hours. ACC shows when the key was on.'}</p></div>
      ${canSetZone ? '<button type="button" class="btn secondary" data-edit-work-zone>Set work zone</button>' : ''}
    </div>
    <div class="vehicle-detail-content">
      ${
        zone?.active
          ? `<p><strong>${e(zone.project_name)}</strong> · ${formatQuantity(zone.radius_m, 0)} m radius · Effective ${e(zone.effective_from)}</p><p>${mapLink(zone)}</p>`
          : '<p>The current project needs an active work zone for its GPS readings to qualify.</p>'
      }
      <div class="activity-summary" aria-label="GPS work evidence totals">
        ${Object.entries(categories)
          .map(
            ([
              kind,
              label,
            ]) => `<article><span>${label}</span><strong>${duration(totals[kind])}</strong>
          ${kind === 'suggested' ? `<small>${formatQuantity(totals[kind] / 3600, 3)} hr suggested</small>` : ''}</article>`,
          )
          .join('')}
      </div>
      <p class="accounts-note">Suggested time uses fixes up to 2 minutes apart, at least 10 m of movement, and reported speeds from 0.5 to below 5 km/h. Review stationary work, such as crane lifts, against the operator log or meter. Use approved equipment log hours for billing.</p>
    </div>
    <div data-gps-suggestions-table></div>
  </section>`;
  const table = root.querySelector('[data-gps-suggestions-table]');

  function draw() {
    if (!suggestions.length) {
      table.innerHTML = '<p class="empty">No qualifying GPS intervals in this date range.</p>';
      return;
    }
    const pages = Math.ceil(suggestions.length / pageSize);
    table.innerHTML = `<div class="table-wrap" data-no-pagination="true">
      <table><thead><tr><th>Job site</th><th>From</th><th>To</th><th>Evidence</th><th>Duration</th><th>Distance</th><th>GPS fixes</th></tr></thead>
      <tbody>${suggestions
        .slice(page * pageSize, (page + 1) * pageSize)
        .map(
          (row) => `<tr>
        <td>${e(row.project_name || '—')}</td><td>${e(updated.format(new Date(row.start_at)))}</td>
        <td>${e(updated.format(new Date(row.end_at)))}</td>
        <td>${categories[row.kind]}</td><td>${duration(row.duration_seconds)}</td><td>${row.kind === 'key_only' ? '—' : formatQuantity(row.distance_km * 1000, 0) + ' m'}</td>
        <td>${formatQuantity(row.gps_fixes, 0)}</td>
      </tr>`,
        )
        .join('')}</tbody></table></div>
      ${
        pages > 1
          ? `<nav class="vehicle-history-pages" aria-label="Work suggestion pages">
       <button type="button" class="btn secondary" data-work-prev ${page ? '' : 'disabled'}>Previous</button>
       <span>Page ${page + 1} of ${pages}</span>
       <button type="button" class="btn secondary" data-work-next ${page + 1 < pages ? '' : 'disabled'}>Next</button></nav>`
          : ''
      }`;
    function turnPage(delta) {
      page += delta;
      draw();
      const next = table.querySelector(delta < 0 ? '[data-work-prev]' : '[data-work-next]');
      if (next.disabled)
        table.querySelector(delta < 0 ? '[data-work-next]' : '[data-work-prev]').focus();
      else next.focus();
    }
    table.querySelector('[data-work-prev]')?.addEventListener('click', () => turnPage(-1));
    table.querySelector('[data-work-next]')?.addEventListener('click', () => turnPage(1));
  }
  draw();

  root.querySelector('[data-edit-work-zone]')?.addEventListener('click', () => {
    modal(`<form id="gps-work-zone-form">
      <div class="modal-header"><div><h2>Set work zone</h2><p>${e(vehicle.project_name)}</p></div><button type="button" data-close aria-label="Close">×</button></div>
      <div class="form-grid">
        <label class="field">Effective from<input name="effective_from" type="date" value="${kathmanduToday()}" required></label>
        <label class="field">Work zone<select name="active"><option value="true">Active</option><option value="false" ${zone && !zone.active ? 'selected' : ''}>Inactive</option></select></label>
        <label class="field" data-zone-coordinate>Latitude<input name="latitude" type="number" step="any" min="-90" max="90" value="${e(zone?.latitude)}"></label>
        <label class="field" data-zone-coordinate>Longitude<input name="longitude" type="number" step="any" min="-180" max="180" value="${e(zone?.longitude)}"></label>
        <label class="field" data-zone-coordinate>Radius in metres<input name="radius_m" type="number" step="1" min="1" max="20000000" value="${e(zone?.radius_m ?? 100)}"></label>
        ${vehicle.position ? '<div class="wide" data-zone-coordinate><button type="button" class="btn secondary" data-use-vehicle-point>Use last vehicle position</button><p class="accounts-note">Use this when the last GPS position is at the job site.</p></div>' : ''}
      </div>
      <p class="form-error" role="alert"></p>
      <div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button type="submit" class="btn">Save work zone</button></div>
    </form>`);
    const form = document.querySelector('#gps-work-zone-form');
    function updateFields() {
      const active = form.elements.active.value === 'true';
      for (const field of form.querySelectorAll('[data-zone-coordinate]')) field.hidden = !active;
      for (const key of ['latitude', 'longitude', 'radius_m']) {
        form.elements[key].required = active;
        form.elements[key].disabled = !active;
      }
    }
    form.elements.active.onchange = updateFields;
    form.querySelector('[data-use-vehicle-point]')?.addEventListener('click', () => {
      form.elements.latitude.value = vehicle.position.latitude;
      form.elements.longitude.value = vehicle.position.longitude;
    });
    form.onsubmit = async (event) => {
      event.preventDefault();
      event.submitter.disabled = true;
      try {
        await api('vehicle-monitoring/work-zones/' + vehicle.project_id, 'PATCH', {
          effective_from: form.elements.effective_from.value,
          active: form.elements.active.value === 'true',
          latitude: form.elements.latitude.valueAsNumber,
          longitude: form.elements.longitude.valueAsNumber,
          radius_m: form.elements.radius_m.valueAsNumber,
        });
        if (form.isConnected) close();
        if (root.isConnected) await reload();
      } catch (error) {
        form.querySelector('.form-error').textContent = error.message;
        event.submitter.disabled = false;
      }
    };
    updateFields();
  });
}
