import { escapeHtml as e } from './ui-utils.js';
import { mountVehicleDetail } from './vehicle-detail-ui.js?v=live-gps1';
import { fleetMapMarkup, mountFleetMap } from './vehicle-fleet-map.js?v=live-gps1';
import { trackerAlarmLabels } from './vehicle-alert-types.js?v=1';

const endpoint = 'vehicle-monitoring';
const liveRefreshMs = 5000;
const fullRefreshMs = 30000;
const updated = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'medium',
  timeZone: 'Asia/Kathmandu',
});
const units = (value, suffix, digits = 1) =>
  value == null
    ? '—'
    : new Intl.NumberFormat('en-IN', { maximumFractionDigits: digits }).format(value) +
      ' ' +
      suffix;
const signalLabels = ['No signal', 'Very weak', 'Weak', 'Good', 'Strong'];
const batteryLabels = [
  'No power',
  'Extremely low',
  'Very low',
  'Low',
  'Medium',
  'High',
  'Very high',
];

function statusBadge(status) {
  const tone =
    {
      Moving: 'Approved',
      Approved: 'Approved',
      Pending: 'Pending',
      Rejected: 'Rejected',
      Fulfilled: 'Done',
      Online: 'Approved',
      'Possible idling': 'Pending',
      'Key on': 'Pending',
      Parked: 'Done',
      Offline: 'Rejected',
      Disabled: 'Rejected',
      'Awaiting GPS': 'Pending',
      'Waiting for GPS fix': 'Pending',
      'GPS signal stale': 'Pending',
      'Vehicle inactive': 'Rejected',
    }[status] || '';
  return `<span class="badge ${tone}">${e(status)}</span>`;
}

function metrics(vehicles) {
  const count = (...statuses) =>
    vehicles.filter((vehicle) => statuses.includes(vehicle.status)).length;
  return `<div class="resource-stats vehicle-monitoring-stats">${[
    ['Tracked vehicles', vehicles.length],
    ['Moving', count('Moving')],
    ['Parked or key on', count('Parked', 'Key on', 'Possible idling')],
    [
      'Offline or awaiting GPS',
      count('Offline', 'Awaiting GPS', 'Waiting for GPS fix', 'GPS signal stale'),
    ],
  ]
    .map(([label, value]) => `<article><span>${label}</span><b>${value}</b></article>`)
    .join('')}</div>`;
}

function mapLink(position) {
  if (!position) return '—';
  const { latitude, longitude } = position;
  const maps = new URL('https://www.google.com/maps/search/');
  maps.searchParams.set('api', '1');
  maps.searchParams.set('query', `${latitude},${longitude}`);
  return `<a href="${e(maps.href)}" target="_blank" rel="noopener noreferrer">Open map</a><small>${latitude.toFixed(5)}, ${longitude.toFixed(5)}</small>`;
}

function trackerHealth(row) {
  const health = row.tracker_health;
  return `<div class="tracker-health"><dl>
    <div><dt>SIM signal</dt><dd>${signalLabels[health?.signal_level] ?? 'Awaiting reading'}</dd></div>
    <div><dt>Internal battery</dt><dd>${batteryLabels[health?.battery_level] ?? 'Awaiting reading'}</dd></div>
    ${health?.external_voltage == null ? '' : `<div><dt>External supply</dt><dd>${units(health.external_voltage, 'V')}</dd></div>`}
    </dl>${health ? `<p>${health.charging ? 'Charging · ' : ''}Reported ${e(updated.format(new Date(health.reported_at)))}</p>` : ''}
  </div>`;
}

function gpsIndicators(row) {
  const health = row.tracker_health;
  const signal = signalLabels[health?.signal_level] ?? 'Awaiting reading';
  const battery = batteryLabels[health?.battery_level] ?? 'Awaiting reading';
  const charging = health?.charging === true;
  const readingTime = health ? ' · Reported ' + updated.format(new Date(health.reported_at)) : '';
  const batteryStatus = `Internal battery: ${battery}${charging ? ' · Charging' : ''}`;
  return `<div class="vehicle-gps-indicators">
    ${statusBadge(row.status)}
    ${
      row.gt06_direct
        ? `<div class="tracker-status-bar" role="group" aria-label="Tracker network and battery">
      <span class="tracker-status-item" title="${e('SIM signal: ' + signal + readingTime)}">
        <span class="tracker-signal-icon" role="img" aria-label="${e('SIM signal: ' + signal)}">${Array.from(
          { length: 4 },
          (_, index) => `<i class="${index < (health?.signal_level ?? 0) ? 'filled' : ''}"></i>`,
        ).join('')}</span>
        <span aria-hidden="true">${e(health ? signal : 'Signal —')}</span>
      </span>
      <span class="tracker-status-item" title="${e(batteryStatus + readingTime)}">
        <span class="tracker-battery-icon" role="img" aria-label="${e(batteryStatus)}"
          style="--battery-fill:${Math.round(((health?.battery_level ?? 0) / 6) * 100)}%">
          ${charging ? '<i class="tracker-charge-icon" aria-hidden="true"></i>' : ''}
        </span>
        <span aria-hidden="true">${e(charging ? 'Charging' : health?.battery_level == null ? 'Battery —' : battery)}</span>
      </span>
    </div>
    ${health?.external_voltage == null ? '' : `<span class="tracker-supply" title="${e('External supply' + readingTime)}">${units(health.external_voltage, 'V')} supply</span>`}`
        : ''
    }
  </div>`;
}

function vehicleCard(row, canManage) {
  const point = row.position;
  const time = (value, empty) =>
    value
      ? `<time datetime="${e(new Date(value).toISOString())}">${e(updated.format(new Date(value)))}</time>`
      : empty;
  const engine = row.engine_reading;
  const engineStatus =
    {
      running: 'Likely running',
      key_only: 'Likely stopped',
      key_off: 'Key off',
    }[engine?.state] || (row.engine_detection ? 'Unknown' : 'Detection off');
  const run = row.engine_run;
  const running = engine?.state === 'running';
  const showRun = running ? run?.active : Boolean(run);
  const minutes = Math.floor((run?.duration_seconds ?? 0) / 60);
  const duration =
    minutes >= 60
      ? Math.floor(minutes / 60) + ' hr' + (minutes % 60 ? ' ' + (minutes % 60) + ' min' : '')
      : minutes > 0
        ? minutes + ' min'
        : '<1 min';
  const runText =
    showRun && run.duration_seconds > 0
      ? duration
      : running
        ? 'Awaiting more readings'
        : row.engine_detection
          ? 'No measured run in the last 7 days'
          : '—';
  const name = e(row.name);
  return `<article class="vehicle-fleet-card" aria-labelledby="vehicle-name-${e(row.id)}">
    <header class="vehicle-fleet-card-header">
      <div class="vehicle-identity">
        <h3 id="vehicle-name-${e(row.id)}">${name}</h3>
        <p class="vehicle-registration">${e(row.registration)}</p>
        <p>${e(row.project_name || 'Unassigned')}</p>
      </div>
      ${gpsIndicators(row)}
    </header>
    <div class="vehicle-card-body">
      <dl class="vehicle-card-readings">
        <div class="vehicle-card-location"><dt>Last location</dt><dd>${point ? mapLink(point) : 'Awaiting GPS position'}</dd></div>
        <div><dt>Speed</dt><dd class="vehicle-card-speed">${units(point?.speed_kph, 'km/h')}</dd></div>
        <div><dt>Key (ACC)</dt><dd>${row.engine_reading?.key_on == null ? 'Unavailable' : row.engine_reading.key_on ? 'On' : 'Off'}</dd></div>
        <div><dt>Engine status</dt><dd>${e(engineStatus)}</dd></div>
        <div><dt>${running ? 'Current run' : 'Last detected run'}</dt><dd>${e(runText)}
          ${!running && showRun ? `<small>Last reading ${time(run.last_reading_at, '')}</small>` : ''}</dd></div>
        <div><dt>Today's distance</dt><dd>${row.today_distance_km == null ? 'Awaiting GPS data' : units(row.today_distance_km, 'km', 2)}</dd></div>
        ${point?.odometer_km == null ? '' : `<div><dt>Odometer</dt><dd>${units(point.odometer_km, 'km')}</dd></div>`}
        ${point?.battery_voltage == null ? '' : `<div><dt>Reported voltage</dt><dd>${units(point.battery_voltage, 'V')}</dd></div>`}
      </dl>
      <dl class="vehicle-card-times">
        <div><dt>Last GPS fix</dt><dd>${time(row.fix_at, 'Awaiting GPS fix')}</dd></div>
        ${row.gt06_direct ? `<div><dt>Last TCP contact</dt><dd>${time(row.gt06_contact_at, 'Awaiting TCP contact')}</dd></div>` : ''}
        ${row.received_at ? `<div><dt>Position received</dt><dd>${time(row.received_at, '')}</dd></div>` : ''}
      </dl>
      <p class="vehicle-card-tracker"><span>${row.gt06_direct ? 'Direct GT06 tracker' : 'Tracker reference'}</span><span class="vehicle-tracker-reference">${e(row.device_reference)}</span></p>
    </div>
    <footer class="vehicle-card-actions">
      <button class="btn" type="button" data-gps-details="${e(row.id)}" data-gps-tab="live" aria-label="View details for ${name}">View details</button>
      <button class="btn secondary" type="button" data-gps-details="${e(row.id)}" data-gps-tab="activity" aria-label="Activity for ${name}">Activity</button>
      <button class="btn secondary" type="button" data-gps-details="${e(row.id)}" data-gps-tab="history" aria-label="GPS history for ${name}">GPS history</button>
      <button class="btn secondary" type="button" data-gps-details="${e(row.id)}" data-gps-tab="fuel" aria-label="Fuel for ${name}">Fuel</button>
      ${canManage ? `<button class="btn secondary vehicle-manage-button" type="button" data-gps-manage="${e(row.id)}" aria-label="Manage device for ${name}">Manage device</button>` : ''}
    </footer>
  </article>`;
}

export async function mountVehicleMonitoring({
  root,
  api,
  modal,
  close,
  toast,
  openEquipmentSection,
  dashboard = false,
}) {
  if (!root) return;
  let data;
  let project = '';
  let status = '';
  let search = '';
  let selected;
  let selectedTab;
  let detail;
  let fleetView = 'cards';
  let fleetMap;
  let controlsMarkup;
  let refreshRequest;
  let fetchingLiveOnly;
  let nextFullRefresh = 0;

  function openDetail(id, tab) {
    fleetMap?.close();
    fleetMap = null;
    selected = id;
    selectedTab = tab;
    draw();
    root.querySelector('[data-vehicle-back]')?.focus();
  }

  function draw() {
    if (!root.isConnected) return;
    if (dashboard) {
      root.innerHTML = `<section class="card security-card"><div class="card-head"><h2>Vehicle monitoring</h2>
        <a class="linkbutton" href="#vehicle-monitoring">Open vehicle monitoring</a></div>
        <div class="vehicle-dashboard-metrics">${metrics(data.vehicles)}</div></section>`;
      return;
    }
    const { vehicles, can_manage: canManage } = data;
    if (selected) {
      const vehicle = vehicles.find((row) => row.id === selected);
      if (vehicle) {
        if (detail) detail.update(vehicle);
        else
          detail = mountVehicleDetail({
            root,
            vehicle,
            initialView: selectedTab,
            api,
            modal,
            close,
            mapLink,
            trackerHealth,
            gpsIndicators,
            googleMaps: data.google_maps,
            statusBadge,
            updated,
            units,
            refresh: load,
            back: () => {
              const previous = selected;
              selected = detail = null;
              draw();
              if (fleetView === 'map') fleetMap?.focusVehicle(previous);
              else
                root
                  .querySelector(`[data-gps-details="${previous}"][data-gps-tab="${selectedTab}"]`)
                  ?.focus();
            },
            manage: canManage
              ? () => manage(data.vehicles.find((row) => row.id === selected))
              : null,
            openEquipment: openEquipmentSection
              ? () => openEquipmentSection(vehicle.equipment_id, 'fuel')
              : null,
            openWorkBilling: openEquipmentSection
              ? () => openEquipmentSection(vehicle.equipment_id, 'billing')
              : null,
            openInsuranceClaims:
              openEquipmentSection && data.can_report_insurance && vehicle.ownership === 'In-house'
                ? () => openEquipmentSection(vehicle.equipment_id, 'insurance')
                : null,
          });
        return;
      }
      detail?.close();
      selected = detail = null;
    }
    const searchInput = root.querySelector('[data-gps-search]');
    const caret =
      searchInput && document.activeElement === searchInput ? searchInput.selectionStart : null;
    const projects = new Map(
      vehicles.map((row) => [row.project_id || 'unassigned', row.project_name || 'Unassigned']),
    );
    const statuses = [...new Set(vehicles.map((row) => row.status))].sort();
    if (project && !projects.has(project)) project = '';
    if (status && !statuses.includes(status)) status = '';
    const visible = vehicles.filter(
      (row) =>
        (!project || project === (row.project_id || 'unassigned')) &&
        (!status || row.status === status) &&
        [row.name, row.registration, row.device_reference, row.project_name].some((value) =>
          String(value || '')
            .toLowerCase()
            .includes(search.trim().toLowerCase()),
        ),
    );
    const options = (pairs, selected) =>
      Array.from(
        pairs,
        ([key, label]) =>
          `<option value="${e(key)}" ${key === selected ? 'selected' : ''}>${e(label)}</option>`,
      ).join('');
    const markup = `<div class="page-heading"><div><h1>Vehicle monitoring</h1><p class="sub">Live maps check for new tracker positions every 5 seconds.</p></div>
      <div class="actions"><button type="button" class="btn secondary" data-gps-refresh>Refresh now</button>
      ${canManage ? '<button type="button" class="btn" data-gps-register>Add GPS device</button>' : ''}</div></div>
    <p id="gps-refresh-status" class="accounts-note" role="status" hidden></p>
    ${metrics(visible)}
    ${
      vehicles.length
        ? `<div class="vehicle-filters">
      <label class="field">Search vehicles<input type="search" data-gps-search value="${e(search)}" placeholder="Name, registration or tracker"></label>
      <label class="field">Location<select data-gps-project><option value="">All permitted locations</option>${options(projects, project)}</select></label>
      <label class="field">Status<select data-gps-status><option value="">All statuses</option>${options(
        statuses.map((value) => [value, value]),
        status,
      )}</select></label>
    </div>`
        : ''
    }
    <div class="fleet-view-switch" role="group" aria-label="Fleet view">
      <button type="button" class="btn secondary" data-fleet-view="cards" aria-pressed="${fleetView === 'cards'}">Vehicle cards</button>
      <button type="button" class="btn secondary" data-fleet-view="map" aria-pressed="${fleetView === 'map'}">Fleet map</button>
    </div>`;
    if (fleetView === 'map') {
      if (!fleetMap) {
        root.innerHTML = `<div data-fleet-controls></div>${fleetMapMarkup()}`;
        fleetMap = mountFleetMap(root.querySelector('[data-fleet-map-section]'), {
          openVehicle: (id) => openDetail(id, 'live'),
          statusBadge,
          units,
          updated,
          googleMaps: data.google_maps,
        });
        controlsMarkup = undefined;
      }
      fleetMap.update(visible);
      if (markup === controlsMarkup) {
        root.querySelector('#gps-refresh-status').hidden = true;
        return;
      }
      root.querySelector('[data-fleet-controls]').innerHTML = markup;
      controlsMarkup = markup;
    } else
      root.innerHTML =
        markup +
        `<section class="vehicle-fleet" aria-labelledby="vehicle-fleet-title">
    <div class="vehicle-fleet-heading"><h2 id="vehicle-fleet-title">Fleet status</h2><span>${visible.length} of ${vehicles.length} vehicles</span></div>
    ${
      visible.length
        ? `<div class="vehicle-fleet-grid">${visible.map((row) => vehicleCard(row, canManage)).join('')}</div>`
        : `<p class="accounts-note">${vehicles.length ? 'No vehicles match these filters.' : 'No GPS devices are linked to your vehicles yet.'}</p>`
    }
    </section>`;
    root.querySelectorAll('[data-fleet-view]').forEach((button) => {
      button.onclick = () => {
        if (fleetView === button.dataset.fleetView) return;
        fleetView = button.dataset.fleetView;
        if (fleetView === 'cards') {
          fleetMap?.close();
          fleetMap = null;
        }
        draw();
        root.querySelector(`[data-fleet-view="${fleetView}"]`).focus();
      };
    });
    const newSearch = root.querySelector('[data-gps-search]');
    if (caret !== null && newSearch) {
      newSearch.focus();
      newSearch.setSelectionRange(caret, caret);
    }
    newSearch?.addEventListener('input', (event) => {
      if (event.isComposing) return;
      search = event.target.value;
      draw();
    });
    newSearch?.addEventListener('compositionend', (event) => {
      search = event.target.value;
      draw();
    });
    const retainFocus = (attribute) => root.querySelector(`[${attribute}]`)?.focus();
    root.querySelector('[data-gps-project]')?.addEventListener('change', (event) => {
      project = event.target.value;
      draw();
      retainFocus('data-gps-project');
    });
    root.querySelector('[data-gps-status]')?.addEventListener('change', (event) => {
      status = event.target.value;
      draw();
      retainFocus('data-gps-status');
    });
    root.querySelector('[data-gps-refresh]').onclick = async (event) => {
      event.currentTarget.disabled = true;
      await load();
      const button = root.querySelector('[data-gps-refresh]');
      if (button) {
        button.disabled = false;
        button.focus();
      }
    };
    root
      .querySelector('[data-gps-register]')
      ?.addEventListener('click', () => register(data.equipment));
    root.querySelectorAll('[data-gps-manage]').forEach((button) => {
      button.onclick = () => manage(vehicles.find((row) => row.id === button.dataset.gpsManage));
    });
    root.querySelectorAll('[data-gps-details]').forEach((button) => {
      button.onclick = () => openDetail(button.dataset.gpsDetails, button.dataset.gpsTab);
    });
  }

  function credentials(result) {
    const url = window.location.origin + '/api/vehicle-monitoring/telemetry/' + result.id;
    const sample = JSON.stringify(
      {
        recorded_at: new Date().toISOString(),
        latitude: 27.7172,
        longitude: 85.324,
        speed_kph: 0,
        ignition_on: false,
      },
      null,
      2,
    );
    modal(`<div class="modal-header"><h2>GPS device connection</h2><button type="button" data-close aria-label="Close">×</button></div>
      <div class="form-grid"><p class="wide">Copy the token now and store it securely. Set your device or GPS provider to POST JSON to a reachable Nirman server address.</p>
      <label class="field wide">Telemetry endpoint<input readonly value="${e(url)}"></label>
      <label class="field wide">Authorization header<input readonly value="Bearer ${e(result.token)}"></label>
      <label class="field wide">Example JSON body<textarea readonly rows="7">${e(sample)}</textarea></label>
      <p class="accounts-note wide">Send Content-Type application/json and the actual GPS fix time. Speed and ignition can be omitted when the tracker does not report them.</p></div>
      <div class="modal-footer"><button type="button" class="btn secondary" data-close>Done</button></div>`);
  }

  function register(equipment) {
    if (!equipment.length) {
      modal(
        '<div class="modal-header"><h2>Add GPS device</h2><button type="button" data-close aria-label="Close">×</button></div><div class="form-grid"><p class="wide">Add the vehicle in Equipment first, or use Manage device to reconnect a vehicle already linked to a tracker.</p></div><div class="modal-footer"><a class="btn secondary" href="#equipment">Open Equipment</a></div>',
      );
      return;
    }
    modal(`<form id="gps-device-form"><div class="modal-header"><h2>Add GPS device</h2><button type="button" data-close aria-label="Close">×</button></div><div class="form-grid">
      <label class="field wide">Vehicle<select name="equipment_id" required><option value="">Select vehicle</option>${equipment
        .map(
          (row) =>
            `<option value="${e(row.id)}">${e(row.name)} · ${e(row.registration)} · ${e(row.project_name || 'Unassigned')}</option>`,
        )
        .join('')}</select></label>
      <label class="field wide">Tracker serial number or device reference<input name="device_reference" maxlength="120" required></label>
      <label class="field">Offline after (minutes)<input name="offline_after_minutes" type="number" min="2" max="1440" value="10" required></label></div>
      <p class="form-error" role="alert"></p><div class="modal-footer"><button class="btn secondary" type="button" data-close>Cancel</button><button class="btn" type="submit">Register device</button></div></form>`);
    const form = document.querySelector('#gps-device-form');
    form.onsubmit = async (event) => {
      event.preventDefault();
      event.submitter.disabled = true;
      const fields = Object.fromEntries(new FormData(form));
      try {
        const result = await api(endpoint + '/devices', 'POST', {
          ...fields,
          offline_after_minutes: Number(fields.offline_after_minutes),
        });
        if (form.isConnected) credentials(result);
        await load();
      } catch (error) {
        form.querySelector('.form-error').textContent = error.message;
        event.submitter.disabled = false;
      }
    };
  }

  function manage(vehicle) {
    modal(`<div class="modal-header"><div><h2>Manage GPS device</h2><p>${e(vehicle.name)} · ${e(vehicle.device_reference)}</p></div><button type="button" data-close aria-label="Close">×</button></div>
      <div class="form-grid"><div class="wide actions"><button type="button" class="btn secondary" data-gps-direct>${vehicle.gt06_direct ? 'Edit direct GT06' : 'Set up direct GT06'}</button>
      <button type="button" class="btn secondary" data-gps-alert-settings>GPS alert settings</button>
      <button type="button" class="btn secondary" data-gps-engine-settings>Engine detection</button>
      ${vehicle.gt06_direct ? '<button type="button" class="btn secondary" data-gps-action="remove-gt06">Remove direct GT06</button>' : ''}</div>
      <p class="wide">If you replace the HTTP telemetry token, update it on the system that sends HTTP reports.</p><p class="form-error wide" data-gps-error role="alert"></p></div>
      <div class="modal-footer">${vehicle.enabled ? '<button type="button" class="btn secondary" data-gps-action="disable">Disable device</button>' : ''}
      <button type="button" class="btn" data-gps-action="rotate">${vehicle.enabled ? 'Replace token' : 'Enable with new token'}</button></div>`);
    const directButton = document.querySelector('[data-gps-direct]');
    directButton.onclick = () => direct(vehicle);
    const settingsButton = document.querySelector('[data-gps-alert-settings]');
    settingsButton.onclick = () => alertSettings(vehicle);
    const engineButton = document.querySelector('[data-gps-engine-settings]');
    engineButton.onclick = () => engineSettings(vehicle);
    const errorMessage = document.querySelector('[data-gps-error]');
    const actions = [...document.querySelectorAll('[data-gps-action]')];
    const controls = [directButton, settingsButton, engineButton, ...actions];
    actions.forEach((button) => {
      button.onclick = async () => {
        controls.forEach((action) => (action.disabled = true));
        const action = button.dataset.gpsAction;
        try {
          const result = await api(
            endpoint + '/devices/' + vehicle.id,
            'PATCH',
            action === 'remove-gt06' ? { action: 'gt06', imei: null } : { action },
          );
          if (button.isConnected) {
            if (result.token) credentials(result);
            else {
              close();
              toast(action === 'remove-gt06' ? 'Direct GT06 removed.' : 'GPS device disabled.');
            }
          }
          await load();
        } catch (error) {
          errorMessage.textContent = error.message;
          controls.forEach((action) => (action.disabled = false));
        }
      };
    });
  }

  function engineSettings(vehicle) {
    const settings = vehicle.engine_detection;
    const volts = vehicle.engine_reading?.external_voltage;
    modal(`<form id="gps-engine-settings">
      <div class="modal-header"><div><h2>Engine detection</h2><p>${e(vehicle.name)}</p></div><button type="button" data-close aria-label="Close">×</button></div>
      <div class="form-grid">
        <label class="wide"><input type="checkbox" name="enabled" ${settings ? 'checked' : ''}> Estimate engine runtime from external supply voltage</label>
        <label class="field">Maximum key-only voltage (V)<input name="key_only" type="number" min="1" max="100" step="0.01" value="${e(settings?.key_only_max_volts ?? '')}" required></label>
        <label class="field">Minimum engine-running voltage (V)<input name="running" type="number" min="1" max="100" step="0.01" value="${e(settings?.running_min_volts ?? '')}" required></label>
        <p class="accounts-note wide">Check Tracker readings with the key on and the engine stopped, then with the engine running. Set limits for this vehicle using those readings. Voltages between the limits count as uncertain.</p>
        <p class="wide">Recent external supply voltage ${volts == null ? 'unavailable' : e(volts) + ' V'}</p>
        <p class="form-error wide" role="alert"></p>
      </div>
      <div class="modal-footer"><button type="button" class="btn secondary" data-gps-engine-back>Back</button><button type="submit" class="btn">Save engine settings</button></div>
    </form>`);
    const form = document.querySelector('#gps-engine-settings');
    const { enabled, key_only: keyOnly, running } = form.elements;
    const update = () => {
      keyOnly.disabled = running.disabled = !enabled.checked;
    };
    enabled.onchange = update;
    update();
    const back = form.querySelector('[data-gps-engine-back]');
    back.onclick = () => manage(vehicle);
    form.onsubmit = async (event) => {
      event.preventDefault();
      event.submitter.disabled = back.disabled = true;
      try {
        await api(endpoint + '/devices/' + vehicle.id, 'PATCH', {
          action: 'engine-detection',
          enabled: enabled.checked,
          ...(enabled.checked && {
            key_only_max_volts: keyOnly.valueAsNumber,
            running_min_volts: running.valueAsNumber,
          }),
        });
        if (form.isConnected) {
          close();
          toast('Engine detection settings saved.');
        }
        await load();
      } catch (error) {
        form.querySelector('.form-error').textContent = error.message;
        event.submitter.disabled = back.disabled = false;
      }
    };
  }

  function alertSettings(vehicle) {
    const selected = new Set(vehicle.gt06_alarm_types);
    modal(`<form id="gps-alert-settings"><div class="modal-header">
      <div><h2>GPS alert settings</h2><p>${e(vehicle.name)}</p></div>
      <button type="button" data-close aria-label="Close">×</button></div>
      <div class="form-grid">
        <label class="field">Speed limit (km/h)<input name="speed" type="number" min="1" max="400" value="${e(vehicle.speed_alert_kph ?? '')}"><small>Leave blank to turn off Nirman’s speed alert.</small></label>
        <label class="field">Offline after (minutes)<input name="offline" type="number" min="2" max="1440" value="${e(vehicle.offline_after_minutes)}" required><small>Changes the offline status shown in Vehicle monitoring.</small></label>
        ${
          vehicle.gt06_direct
            ? `
          <div class="wide"><label><input type="checkbox" name="wanway" ${selected.size ? 'checked' : ''}> Receive alarms from a WanWay S20-compatible tracker</label>
          <p class="accounts-note">Confirm the model on the tracker label or with the installer. Select the alarms Nirman should log when the tracker reports them.</p></div>
          <fieldset class="wide" data-tracker-alarms ${selected.size ? '' : 'disabled'}><legend>Tracker-reported alarms</legend>
            <div class="gps-alarm-options">${Object.entries(trackerAlarmLabels)
              .map(
                ([kind, label]) =>
                  `<label><input type="checkbox" name="alarm" value="${kind}" ${selected.has(kind) ? 'checked' : ''}> ${label}</label>`,
              )
              .join('')}</div>
          </fieldset>`
            : ''
        }
        <p class="accounts-note wide">Vehicle details → GPS alerts shows recorded alerts. Configure the tracker’s onboard alarm thresholds in its own settings.</p>
        <p class="form-error wide" role="alert"></p>
      </div>
      <div class="modal-footer"><button type="button" class="btn secondary" data-gps-settings-back>Back</button><button type="submit" class="btn">Save alert settings</button></div></form>`);
    const form = document.querySelector('#gps-alert-settings');
    const profile = form.elements.wanway;
    const alarms = form.querySelector('[data-tracker-alarms]');
    if (profile) profile.onchange = () => (alarms.disabled = !profile.checked);
    const back = form.querySelector('[data-gps-settings-back]');
    back.onclick = () => manage(vehicle);
    form.onsubmit = async (event) => {
      event.preventDefault();
      const fields = new FormData(form);
      event.submitter.disabled = back.disabled = true;
      try {
        await api(endpoint + '/devices/' + vehicle.id, 'PATCH', {
          action: 'alerts',
          offline_after_minutes: Number(fields.get('offline')),
          speed_alert_kph: fields.get('speed') === '' ? null : Number(fields.get('speed')),
          gt06_alarm_types: fields.getAll('alarm'),
        });
        if (form.isConnected) {
          close();
          toast('GPS alert settings saved.');
        }
        await load();
      } catch (error) {
        form.querySelector('.form-error').textContent = error.message;
        event.submitter.disabled = back.disabled = false;
      }
    };
  }

  function direct(vehicle) {
    const imei =
      vehicle.gt06_imei ||
      (/^[0-9]{15}$/.test(vehicle.device_reference) ? vehicle.device_reference : '');
    const port = data.gt06_port;
    modal(`<form id="gps-direct-form"><div class="modal-header"><h2>Direct GT06 connection</h2><button type="button" data-close aria-label="Close">×</button></div>
      <div class="form-grid"><label class="field wide">Tracker IMEI<input name="imei" inputmode="numeric" pattern="[0-9]{15}" maxlength="15" value="${e(imei)}" required></label>
      <p class="accounts-note wide">Use the 15-digit IMEI printed on the tracker. ${port ? `Point the tracker to the reachable Nirman host on TCP port ${e(port)}.` : 'Ask the server administrator to enable the TCP receiver.'}</p></div>
      <p class="form-error" role="alert"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button type="submit" class="btn">Save IMEI</button></div></form>`);
    const form = document.querySelector('#gps-direct-form');
    form.onsubmit = async (event) => {
      event.preventDefault();
      event.submitter.disabled = true;
      try {
        await api(endpoint + '/devices/' + vehicle.id, 'PATCH', {
          action: 'gt06',
          imei: new FormData(form).get('imei'),
        });
        if (form.isConnected) {
          close();
          toast('Direct GT06 settings saved.');
        }
        await load();
      } catch (error) {
        form.querySelector('.form-error').textContent = error.message;
        event.submitter.disabled = false;
      }
    };
  }

  async function fetchFleet(liveOnly) {
    try {
      const result = await api(endpoint + (dashboard || liveOnly ? '' : '?setup=1'));
      if (liveOnly) {
        const previous = new Map(data.vehicles.map((row) => [row.id, row]));
        data = {
          ...data,
          can_manage: result.can_manage,
          vehicles: result.vehicles.map((row) => ({ ...previous.get(row.id), ...row })),
        };
      } else data = result;
      draw();
    } catch (error) {
      if (!root.isConnected) return;
      if (data && !dashboard) {
        const status = root.querySelector('#gps-refresh-status');
        if (status) {
          status.hidden = false;
          status.textContent = 'Could not refresh GPS data. ' + error.message;
        }
      } else if (dashboard) {
        root.textContent = 'Vehicle monitoring is temporarily unavailable.';
      } else {
        root.innerHTML = `<div class="page-heading"><h1>Vehicle monitoring</h1></div><p role="status">${e(error.message)}</p><button type="button" class="btn secondary">Retry</button>`;
        root.querySelector('button').onclick = () => load();
      }
    }
  }

  async function load(liveOnly = false) {
    if (!root.isConnected) return;
    if (refreshRequest) {
      const needsFullRefresh = !liveOnly && fetchingLiveOnly;
      await refreshRequest;
      if (needsFullRefresh) await load();
      return;
    }
    if (!liveOnly) nextFullRefresh = Date.now() + fullRefreshMs;
    fetchingLiveOnly = liveOnly;
    refreshRequest = fetchFleet(liveOnly);
    try {
      await refreshRequest;
    } finally {
      refreshRequest = null;
    }
  }

  async function poll() {
    if (!root.isConnected) {
      fleetMap?.close();
      detail?.close();
      return;
    }
    if (!document.hidden) {
      if (Date.now() >= nextFullRefresh) await load();
      else if (data && !dashboard && (detail?.isLive() ?? fleetView === 'map')) await load(true);
    }
    setTimeout(poll, dashboard ? fullRefreshMs : liveRefreshMs);
  }
  await load();
  if (root.isConnected) setTimeout(poll, dashboard ? fullRefreshMs : liveRefreshMs);
}
