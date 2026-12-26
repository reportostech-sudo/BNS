import {
  escapeHtml as e,
  formatNpr,
  formatQuantity,
  kathmanduToday,
  shortDate,
} from './ui-utils.js';
import { renderVehicleActivity } from './vehicle-activity-ui.js?v=engine-voltage1';
import { renderWorkSuggestions } from './equipment-work-suggestions-ui.js?v=work-evidence1';
import { mountVehicleRouteMap } from './vehicle-route-map.js?v=live-gps1';
import { fleetMapMarkup, mountFleetMap } from './vehicle-fleet-map.js?v=live-gps1';
import { mountRouteReplay, replayMarkup } from './vehicle-route-replay.js?v=day-route1';
import { trackerAlarmLabels } from './vehicle-alert-types.js?v=1';

const dailyMs = 86400000;
const sources = {
  gt06: 'Direct GT06',
  nirman: 'HTTP telemetry',
  traccar: 'Forwarded telemetry',
  snapshot: 'Saved position',
};
const litres = (value) => (value == null ? '—' : formatQuantity(value, 2) + ' L');

const routeMarkup = (showSelection = true) => `
      <div class="vehicle-route" data-history-map>
        <div class="vehicle-route-tiles" data-route-tiles aria-hidden="true"></div>
        <canvas role="img" aria-label="Map of the recorded GPS route"></canvas>
        <span class="vehicle-route-cursor" data-route-cursor hidden aria-hidden="true"></span>
        <div class="vehicle-route-controls">
          <button type="button" class="btn secondary" data-route-zoom-in aria-label="Zoom in">+</button>
          <button type="button" class="btn secondary" data-route-zoom-out aria-label="Zoom out">−</button>
          <button type="button" class="btn secondary" data-route-fit>Fit route</button>
        </div>
        <p class="vehicle-route-fallback" data-route-fallback hidden>Base map unavailable</p>
        <a class="vehicle-route-attribution" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a>
      </div>
      ${replayMarkup}
      ${showSelection ? '<p class="vehicle-route-selection" role="status" data-route-selected></p>' : ''}
`;

export function mountVehicleDetail({
  root,
  vehicle,
  initialView = 'live',
  api,
  modal,
  close,
  back,
  manage,
  refresh,
  openEquipment,
  openWorkBilling,
  openInsuranceClaims,
  mapLink,
  trackerHealth,
  gpsIndicators,
  googleMaps,
  statusBadge,
  updated,
  units,
}) {
  const end = kathmanduToday();
  let range = { from: kathmanduToday(new Date(Date.now() - 6 * dailyMs)), to: end };
  let routeDate = end;
  let view = 'live';
  let request = 0;
  let historyKind = 'day-route';
  let pageCursors = [null];
  let routeMap;
  let replay;
  let latestVehicle = vehicle;
  let readingsMarkup;

  root.innerHTML = `<button type="button" class="linkbutton vehicle-return" data-vehicle-back>← All vehicles</button>
    <div class="page-heading vehicle-detail-heading"><div><h1>${e(vehicle.name)}</h1><p class="sub">${e(vehicle.registration)} · ${e(vehicle.project_name || 'Unassigned')}</p></div>
    <div class="actions"><button type="button" class="btn secondary" data-detail-refresh>Refresh now</button>
    ${openWorkBilling ? '<button type="button" class="btn secondary" data-open-work-billing>Work billing</button>' : ''}
    ${openInsuranceClaims ? '<button type="button" class="btn secondary" data-open-insurance-claims>Insurance claims</button>' : ''}
    ${manage ? '<button type="button" class="btn secondary" data-detail-manage>Manage device</button>' : ''}</div></div>
    <p id="gps-refresh-status" class="accounts-note" role="status" hidden></p>
    <nav class="vehicle-detail-nav" aria-label="Vehicle details">
      <button type="button" data-vehicle-view="live" aria-pressed="true">Live GPS</button>
      <button type="button" data-vehicle-view="activity" aria-pressed="false">Activity</button>
      ${vehicle.meter_unit === 'Hours' ? '<button type="button" data-vehicle-view="work-suggestions" aria-pressed="false">Work suggestions</button>' : ''}
      <button type="button" data-vehicle-view="history" aria-pressed="false">GPS history</button>
      <button type="button" data-vehicle-view="alerts" aria-pressed="false">GPS alerts</button>
      <button type="button" data-vehicle-view="fuel" aria-pressed="false">Fuel</button>
    </nav>
    <section data-vehicle-live>
      ${fleetMapMarkup(true)}
      <div class="vehicle-live-grid"></div>
    </section>
    <section data-vehicle-records hidden>
      <form class="vehicle-date-filter">
        <label class="field">From<input type="date" name="from" value="${range.from}" required></label>
        <label class="field">Through<input type="date" name="to" value="${end}" required></label>
        <label class="field" data-history-kind hidden>History view<select><option value="day-route">Full day map</option><option value="journeys">Journeys</option><option value="points">GPS points</option></select></label>
        <label class="field" hidden>Date<input type="date" name="day" value="${routeDate}" required disabled></label>
        <button class="btn secondary" type="submit">Apply dates</button>
        <span class="accounts-note" data-date-note>Nepal time · up to 31 days</span>
      </form>
      <div data-vehicle-entries></div>
    </section>`;
  const live = root.querySelector('[data-vehicle-live]');
  const liveReadings = live.querySelector('.vehicle-live-grid');
  const liveMap = mountFleetMap(live.querySelector('[data-fleet-map-section]'), {
    statusBadge,
    units,
    updated,
    googleMaps,
  });
  const records = root.querySelector('[data-vehicle-records]');
  const entries = root.querySelector('[data-vehicle-entries]');
  const dates = root.querySelector('form');
  const historySelect = dates.querySelector('[data-history-kind]');
  const showingDayRoute = () => view === 'history' && historyKind === 'day-route';

  function updateDateFilters() {
    const fullDay = showingDayRoute();
    historySelect.hidden = view !== 'history';
    for (const input of dates.querySelectorAll('input[type="date"]')) {
      input.disabled = input.name === 'day' ? !fullDay : fullDay;
      input.closest('label').hidden = input.disabled;
    }
    dates.querySelector('button[type="submit"]').textContent = fullDay ? 'Show day' : 'Apply dates';
    dates.querySelector('[data-date-note]').textContent = fullDay
      ? 'Nepal time'
      : 'Nepal time · up to 31 days';
  }

  function update(row) {
    latestVehicle = row;
    root.querySelector('#gps-refresh-status').hidden = true;
    if (view !== 'live') return;
    liveMap.update([row]);
    const point = row.position;
    const engine = row.engine_reading;
    const readings = [
      ['Speed', units(point?.speed_kph, 'km/h')],
      ['Key (ACC)', engine?.key_on == null ? 'Unavailable' : engine.key_on ? 'On' : 'Off'],
      ['External supply voltage', units(engine?.external_voltage, 'V')],
      [
        'Engine estimate',
        { running: 'Likely running', key_only: 'Likely stopped', key_off: 'Key off' }[
          engine?.state
        ] || 'Unavailable',
      ],
      [
        "Today's distance",
        row.today_distance_km == null ? 'Awaiting GPS data' : units(row.today_distance_km, 'km', 2),
      ],
      ['Odometer', units(point?.odometer_km, 'km')],
      ['Reported battery voltage', units(point?.battery_voltage, 'V')],
      ['GPS satellites', formatQuantity(point?.satellites, 0)],
      [
        'Tank level',
        point?.fuel_level_percent == null
          ? 'Sensor reading unavailable'
          : units(point.fuel_level_percent, '%'),
      ],
    ];
    const time = (value) => (value ? e(updated.format(new Date(value))) : 'Awaiting update');
    const markup = `
      <section class="card vehicle-detail-card"><div class="card-head"><h2>Latest position</h2>${gpsIndicators(row)}</div>
        <div class="vehicle-detail-content"><div class="vehicle-location">${point ? mapLink(point) : 'Awaiting GPS coordinates'}</div>
        <dl class="vehicle-data-list"><div><dt>GPS fix</dt><dd>${time(row.fix_at)}</dd></div>
        <div><dt>Position received</dt><dd>${time(row.received_at)}</dd></div>
        ${row.gt06_direct ? `<div><dt>Last TCP contact</dt><dd>${time(row.gt06_contact_at)}</dd></div>` : ''}</dl></div></section>
      <section class="card vehicle-detail-card"><div class="card-head"><h2>Tracker readings</h2></div>
        <dl class="vehicle-data-list vehicle-readings">${readings
          .map(([label, value]) => `<div><dt>${label}</dt><dd>${e(value)}</dd></div>`)
          .join('')}</dl>
      ${row.gt06_direct ? `<aside class="vehicle-health-detail" aria-label="Tracker health">${trackerHealth(row)}</aside>` : ''}
      </section>`;
    if (markup !== readingsMarkup) {
      liveReadings.innerHTML = markup;
      readingsMarkup = markup;
    }
  }

  function closeReplay() {
    replay?.close();
    replay = null;
  }

  function showMap(keptMap, points, displayFix, defaultRate) {
    closeReplay();
    const picked = (index) => (replay ? replay.select(index) : displayFix?.(index));
    const target = entries.querySelector('[data-history-map]');
    if (keptMap) {
      if (target !== keptMap) target.replaceWith(keptMap);
      routeMap.update(points, picked);
    } else routeMap = mountVehicleRouteMap(target, points, picked, googleMaps);
    replay = mountRouteReplay(entries.querySelector('[data-route-replay]'), points, {
      preview: (index, next, fraction) => routeMap.preview(index, next, fraction),
      units,
      onFix: displayFix,
      defaultRate,
    });
  }

  function showDayRoute({ points }) {
    if (!points.length) {
      entries.innerHTML = `<p class="empty">No GPS positions recorded for ${e(routeDate)}.</p>`;
      return;
    }
    const first = updated.format(new Date(points.at(-1).fix_at));
    const last = updated.format(new Date(points[0].fix_at));
    entries.innerHTML = `<section class="card vehicle-detail-card">
      <div class="card-head"><div><h2>Full day route</h2><p>${e(first)}${points.length > 1 ? ' to ' + e(last) : ''} · ${formatQuantity(points.length)} GPS ${points.length === 1 ? 'fix' : 'fixes'}</p></div></div>
      ${routeMarkup(false)}
      <p class="vehicle-route-selection">${points.length === 1 ? 'Playback requires two GPS fixes.' : 'Playback skips gaps longer than 15 minutes.'}</p>
      <section data-day-fixes aria-label="Recorded GPS fixes"></section>
    </section>`;
    const fixes = entries.querySelector('[data-day-fixes]');
    const pageSize = 25;
    const pageCount = Math.ceil(points.length / pageSize);
    let page = 0;
    let selected;
    function highlight(index) {
      selected = index;
      for (const button of fixes.querySelectorAll('[data-day-fix]'))
        button.setAttribute('aria-pressed', String(Number(button.dataset.dayFix) === selected));
    }
    function drawFixes() {
      const offset = page * pageSize;
      fixes.innerHTML = `<nav class="vehicle-history-pages" aria-label="Full day GPS point pages">
        <button type="button" class="btn secondary" data-day-page="-1" ${page ? '' : 'disabled'}>Previous</button>
        <span tabindex="-1">Page ${page + 1} of ${pageCount} · Fixes ${offset + 1}–${Math.min(offset + pageSize, points.length)}</span>
        <button type="button" class="btn secondary" data-day-page="1" ${page + 1 < pageCount ? '' : 'disabled'}>Next</button>
      </nav><div class="table-wrap" data-no-pagination="true"><table>
        <thead><tr><th>GPS fix</th><th>Location</th><th>Speed</th></tr></thead>
        <tbody>${points
          .slice(offset, offset + pageSize)
          .map(
            (row, i) => `<tr>
          <td><button type="button" class="linkbutton" data-day-fix="${offset + i}" aria-pressed="false">${e(updated.format(new Date(row.fix_at)))}</button></td>
          <td>${mapLink(row.position)}</td><td>${units(row.position.speed_kph, 'km/h')}</td>
        </tr>`,
          )
          .join('')}</tbody>
      </table></div>`;
      highlight(selected);
    }
    fixes.addEventListener('click', (event) => {
      const pageButton = event.target.closest('[data-day-page]');
      const fixButton = event.target.closest('[data-day-fix]');
      if (pageButton && !pageButton.disabled) {
        page += Number(pageButton.dataset.dayPage);
        drawFixes();
        fixes.querySelector('nav span').focus({ preventScroll: true });
      } else if (fixButton) replay?.select(Number(fixButton.dataset.dayFix));
    });
    drawFixes();
    showMap(null, points, highlight, 600);
  }

  function showJourneys({ journeys, next }, page) {
    closeReplay();
    routeMap?.close();
    routeMap = null;
    if (!journeys.length) {
      entries.innerHTML =
        '<p class="empty">No GPS journeys in this date range. Choose GPS points to see individual fixes.</p>';
      return;
    }
    entries.innerHTML = `<section class="card vehicle-detail-card">
      <div class="card-head"><div><h2>Journeys</h2><p>Each row groups consecutive movement. Distances are estimated from GPS.</p></div></div>
      <nav class="vehicle-history-pages" aria-label="Journey pages">
        <button type="button" class="btn secondary" data-previous-gps ${page ? '' : 'disabled'}>Previous</button>
        <span data-gps-page tabindex="-1">Page ${page + 1} · ${formatQuantity(journeys.length)} journeys</span>
        <button type="button" class="btn secondary" data-next-gps ${next ? '' : 'disabled'}>Next</button>
      </nav>
      <div class="table-wrap journey-history-table" data-no-pagination="true"><table><thead><tr><th>Start</th><th>End</th><th>Distance</th><th>Duration</th><th>Route</th></tr></thead>
      <tbody>${journeys
        .map(
          (
            trip,
            index,
          ) => `<tr><td>${e(updated.format(new Date(trip.start_at)))}</td><td>${e(updated.format(new Date(trip.end_at)))}</td>
        <td>${units(trip.distance_km, 'km', 2)}</td><td>${formatQuantity((Date.parse(trip.end_at) - Date.parse(trip.start_at)) / 60000, 0)} min</td>
        <td><button type="button" class="linkbutton" data-journey-route="${index}" aria-expanded="false">Show route</button></td></tr>`,
        )
        .join('')}</tbody></table></div>
    </section>`;
    const routes = [...entries.querySelectorAll('[data-journey-route]')];
    const routeRow = document.createElement('tr');
    routeRow.className = 'journey-route-row';
    routeRow.hidden = true;
    routeRow.innerHTML = `<td colspan="5" class="journey-route-cell">
      <section id="journey-route-panel" class="journey-route-panel" aria-labelledby="journey-route-title">
        <header><h3 id="journey-route-title">Journey route</h3><button class="btn secondary" type="button" data-close-journey-route>Close route</button></header>
        ${routeMarkup()}
      </section></td>`;
    const panel = routeRow.querySelector('section');
    let selected;
    let expanded = false;

    function collapse(refocus) {
      replay?.pause();
      expanded = false;
      routeRow.hidden = true;
      const button = routes[selected];
      button.setAttribute('aria-expanded', 'false');
      button.textContent = 'Show route';
      if (refocus) button.focus();
    }

    function selectTrip(index) {
      if (expanded && selected === index) {
        collapse(false);
        return;
      }
      if (expanded) collapse(false);
      const trip = journeys[index];
      const button = routes[index];
      if (selected !== index) routes[selected]?.removeAttribute('aria-controls');
      button.closest('tr').after(routeRow);
      routeRow.hidden = false;
      expanded = true;
      button.setAttribute('aria-controls', panel.id);
      button.setAttribute('aria-expanded', 'true');
      button.textContent = 'Hide route';
      if (selected !== index) {
        showMap(
          routeMap ? panel.querySelector('[data-history-map]') : null,
          trip.path.slice().reverse(),
          () => {
            panel.querySelector('[data-route-selected]').textContent =
              updated.format(new Date(trip.start_at)) +
              ' to ' +
              updated.format(new Date(trip.end_at)) +
              ' · ' +
              units(trip.distance_km, 'km', 2);
          },
        );
      }
      selected = index;
      if (panel.getBoundingClientRect().bottom > window.innerHeight)
        panel.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    routes.forEach((button, index) => {
      button.onclick = () => selectTrip(index);
    });
    panel.querySelector('[data-close-journey-route]').onclick = () => collapse(true);
    entries.querySelector('[data-previous-gps]').onclick = () => load(page - 1, true);
    entries.querySelector('[data-next-gps]').onclick = () => load(page + 1, true);
    pageCursors[page + 1] = next;
  }

  function showHistory({ points, next }, page) {
    if (!points.length) {
      closeReplay();
      routeMap?.close();
      routeMap = null;
      entries.innerHTML = '<p class="empty">No GPS positions in this date range.</p>';
      return;
    }
    const keptMap = routeMap && entries.querySelector('[data-history-map]');
    entries.innerHTML = `<section class="card vehicle-detail-card">
      <div class="card-head"><div><h2>Recorded path</h2><p>Route and positions on page ${page + 1}</p></div></div>
      ${routeMarkup()}
      <nav class="vehicle-history-pages" aria-label="GPS history pages">
        <button type="button" class="btn secondary" data-previous-gps ${page ? '' : 'disabled'}>Previous</button>
        <span data-gps-page tabindex="-1">Page ${page + 1} · ${formatQuantity(points.length)} positions</span>
        <button type="button" class="btn secondary" data-next-gps ${next ? '' : 'disabled'}>Next</button>
      </nav>
      <div class="table-wrap" data-no-pagination="true"><table><thead><tr>
        <th>GPS fix</th><th>Location</th><th>Speed</th><th>Key (ACC)</th><th>Tank level</th><th>Source</th>
      </tr></thead><tbody>${points
        .map(
          (row, index) =>
            `<tr><td><button type="button" class="linkbutton" data-route-point="${index}" aria-pressed="false" aria-label="Show fix from ${e(updated.format(new Date(row.fix_at)))} on route map">${e(updated.format(new Date(row.fix_at)))}</button></td>
        <td>${mapLink(row.position)}</td><td>${units(row.position.speed_kph, 'km/h')}</td><td>${row.position.ignition_on == null ? '—' : row.position.ignition_on ? 'On' : 'Off'}</td>
        <td>${units(row.position.fuel_level_percent, '%')}</td><td>${e(sources[row.source])}</td></tr>`,
        )
        .join('')}</tbody></table></div>
    </section>`;
    const buttons = [...entries.querySelectorAll('[data-route-point]')];
    const displayFix = (index) => {
      buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
      const row = points[index];
      entries.querySelector('[data-route-selected]').textContent =
        'Selected fix · ' +
        updated.format(new Date(row.fix_at)) +
        ' · ' +
        row.position.latitude.toFixed(5) +
        ', ' +
        row.position.longitude.toFixed(5);
    };
    showMap(keptMap, points, displayFix);
    buttons.forEach((button, index) => {
      button.onclick = () => routeMap.select(index);
    });
    entries.querySelector('[data-previous-gps]').onclick = () => load(page - 1, true);
    entries.querySelector('[data-next-gps]').onclick = () => load(page + 1, true);
    pageCursors[page + 1] = next;
  }

  function showFuel({ requests, logs }) {
    const refills = requests.filter(
      (row) =>
        row.status === 'Fulfilled' &&
        shortDate(row.fulfilled_date) >= range.from &&
        shortDate(row.fulfilled_date) <= range.to,
    );
    const refillVolume = refills.reduce(
      (total, row) => total + Number(row.fulfilled_quantity || 0),
      0,
    );
    const loggedVolume = logs
      .filter((row) => row.approval_status === 'Approved')
      .reduce((total, row) => total + Number(row.fuel_quantity || 0), 0);
    const costAvailable = refills.length > 0 && refills.every((row) => row.refill_amount != null);
    const amount = (value) => (value == null ? '—' : e(formatNpr(value, 2)));
    entries.innerHTML = `<div class="resource-stats vehicle-monitoring-stats">
      <article><span>Confirmed refills</span><b>${litres(refillVolume)}</b></article>
      ${costAvailable ? `<article><span>Confirmed refill cost</span><b>${amount(refills.reduce((total, row) => total + Number(row.refill_amount), 0))}</b></article>` : ''}
      <article><span>Fuel in approved daily logs</span><b>${litres(loggedVolume)}</b></article>
    </div>
    <section class="card vehicle-detail-card">
      <div class="card-head"><div><h2>Fuel requests and refills</h2><p>From the Equipment approval workflow</p></div>
      ${openEquipment ? '<button type="button" class="btn secondary" data-open-equipment>Open Equipment fuel</button>' : ''}</div>
      ${
        requests.length
          ? `<div class="table-wrap" data-no-pagination="true"><table><thead><tr>
        <th>Requested</th><th>Purpose / source</th><th>Status</th><th>Refilled</th><th>Receipt</th>
      </tr></thead><tbody>${requests
        .map(
          (
            row,
          ) => `<tr><td>${e(shortDate(row.request_date))}<small>${litres(row.requested_quantity)} requested</small>
        ${row.approved_quantity == null ? '' : `<small>${litres(row.approved_quantity)} approved</small>`}</td>
        <td>${e(row.purpose)}<small>${e(row.destination)}</small></td>
        <td>${statusBadge(row.status)}${row.rejection_reason ? `<small>${e(row.rejection_reason)}</small>` : ''}</td>
        <td>${litres(row.fulfilled_quantity)}<small>${e(shortDate(row.fulfilled_date))}</small></td>
        <td>${e(row.receipt_reference) || '—'}${row.refill_amount == null ? '' : `<small>${amount(row.refill_amount)}</small>`}</td></tr>`,
        )
        .join('')}</tbody></table></div>`
          : '<p class="empty">No fuel requests or refills in this date range.</p>'
      }
    </section>
    <section class="card vehicle-detail-card"><div class="card-head"><div><h2>Fuel in daily equipment logs</h2><p>Daily logs may reference a refill shown above.</p></div></div>
      ${
        logs.length
          ? `<div class="table-wrap" data-no-pagination="true"><table><thead><tr>
        <th>Date</th><th>Reference</th><th>Recorded fuel</th><th>Approval</th>${logs.some((row) => row.fuel_cost != null) ? '<th>Fuel cost</th>' : ''}
      </tr></thead><tbody>${logs
        .map(
          (row) => `<tr><td>${e(shortDate(row.log_date))}</td><td>${e(row.reference)}</td>
        <td>${litres(row.fuel_quantity)}</td><td>${statusBadge(row.approval_status)}</td>
        ${row.fuel_cost == null ? '' : `<td>${amount(row.fuel_cost)}</td>`}</tr>`,
        )
        .join('')}</tbody></table></div>`
          : '<p class="empty">No daily fuel logs in this date range.</p>'
      }
    </section>`;
    entries.querySelector('[data-open-equipment]')?.addEventListener('click', openEquipment);
  }

  function showAlerts({ alerts, has_more }) {
    entries.innerHTML = `<section class="card vehicle-detail-card">
      <div class="card-head"><div><h2>GPS alerts</h2>${has_more ? '<p>Showing the latest 100 alerts. Narrow the date range to see earlier alerts.</p>' : ''}</div></div>
      ${
        alerts.length
          ? `<div class="table-wrap" data-no-pagination="true"><table>
        <thead><tr><th>Time · Nepal</th><th>Alert</th><th>Source</th><th>Location</th></tr></thead>
        <tbody>${alerts
          .map(
            (alert) => `<tr>
          <td>${e(updated.format(new Date(alert.event_at)))}</td>
          <td>${e(trackerAlarmLabels[alert.kind] ?? alert.kind)}
            ${
              alert.position?.speed_kph != null && alert.kind === 'overspeed'
                ? `<small>${units(alert.position.speed_kph, 'km/h')}${alert.limit_kph == null ? '' : ' · Limit ' + units(alert.limit_kph, 'km/h')}</small>`
                : ''
            }</td>
          <td>${alert.source === 'speed_rule' ? 'Nirman speed rule' : 'Tracker'}</td>
          <td>${mapLink(alert.position)}</td></tr>`,
          )
          .join('')}</tbody>
      </table></div>`
          : '<p class="empty">No GPS alerts recorded in this date range.</p>'
      }
    </section>`;
  }

  async function load(page = 0, paginating = false) {
    if (paginating) replay?.pause();
    else closeReplay();
    const activeRequest = ++request;
    const controls = paginating
      ? [...entries.querySelectorAll('[data-previous-gps], [data-next-gps]')]
      : [];
    const disabled = controls.map((button) => button.disabled);
    controls.forEach((button) => {
      button.disabled = true;
    });
    entries.querySelector('[data-history-error]')?.remove();
    if (!paginating) {
      routeMap?.close();
      routeMap = null;
      pageCursors = [null];
      entries.innerHTML = '<p role="status">Loading vehicle records…</p>';
    }
    const params = new URLSearchParams(
      showingDayRoute()
        ? { from: routeDate, to: routeDate, view: 'day-route' }
        : { ...range, view: view === 'history' && historyKind === 'journeys' ? 'journeys' : view },
    );
    if (pageCursors[page]) params.set('before', pageCursors[page]);
    try {
      const data = await api('vehicle-monitoring/devices/' + vehicle.id + '?' + params);
      if (activeRequest !== request || !entries.isConnected) return;
      if (view === 'fuel') showFuel(data);
      else if (view === 'alerts') showAlerts(data);
      else if (showingDayRoute()) showDayRoute(data);
      else if (view === 'activity') renderVehicleActivity(entries, data);
      else if (view === 'work-suggestions')
        renderWorkSuggestions(entries, data, {
          vehicle: latestVehicle,
          updated,
          mapLink,
          api,
          modal,
          close,
          reload: () => (view === 'work-suggestions' ? load() : null),
        });
      else {
        if (data.journeys) showJourneys(data, page);
        else showHistory(data, page);
        if (paginating) entries.querySelector('[data-gps-page]')?.focus({ preventScroll: true });
      }
    } catch (error) {
      if (activeRequest !== request || !entries.isConnected) return;
      if (paginating) {
        controls.forEach((button, index) => {
          button.disabled = disabled[index];
        });
        entries.insertAdjacentHTML(
          'beforeend',
          `<p data-history-error role="alert">${e(error.message)}</p>`,
        );
      } else entries.innerHTML = `<p class="empty" role="alert">${e(error.message)}</p>`;
    }
  }

  dates.onsubmit = (event) => {
    event.preventDefault();
    if (showingDayRoute()) routeDate = dates.elements.day.value;
    else range = { from: dates.elements.from.value, to: dates.elements.to.value };
    load();
  };
  historySelect.querySelector('select').onchange = (event) => {
    historyKind = event.target.value;
    updateDateFilters();
    load();
  };
  root.querySelector('[data-open-work-billing]')?.addEventListener('click', openWorkBilling);
  root
    .querySelector('[data-open-insurance-claims]')
    ?.addEventListener('click', openInsuranceClaims);
  const buttons = root.querySelectorAll('[data-vehicle-view]');
  buttons.forEach((button) => {
    button.onclick = () => {
      if (view === button.dataset.vehicleView) return;
      view = button.dataset.vehicleView;
      updateDateFilters();
      buttons.forEach((item) => item.setAttribute('aria-pressed', String(item === button)));
      live.hidden = view !== 'live';
      records.hidden = !live.hidden;
      if (view === 'live') {
        request++;
        closeReplay();
        routeMap?.close();
        routeMap = null;
        update(latestVehicle);
      } else load();
    };
  });
  function closeDetail() {
    liveMap.close();
    closeReplay();
    routeMap?.close();
  }
  root.querySelector('[data-vehicle-back]').onclick = () => {
    closeDetail();
    back();
  };
  root.querySelector('[data-detail-refresh]').onclick = async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      await refresh();
      if (view !== 'live' && button.isConnected) await load();
    } finally {
      button.disabled = false;
    }
  };
  if (manage) root.querySelector('[data-detail-manage]').onclick = manage;
  [...buttons].find((button) => button.dataset.vehicleView === initialView)?.click();
  update(vehicle);
  return { update, close: closeDetail, isLive: () => view === 'live' };
}
