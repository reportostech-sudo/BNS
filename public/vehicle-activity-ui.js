import { escapeHtml as e, formatQuantity } from './ui-utils.js';

const km = (value) => formatQuantity(value, 1) + ' km';
const litres = (value) => formatQuantity(value, 2) + ' L';
const duration = (seconds) => {
  const minutes = Math.round(seconds / 60);
  return minutes === 0 && seconds > 0
    ? '<1 min'
    : minutes < 60
      ? minutes + ' min'
      : Math.floor(minutes / 60) + ' h ' + (minutes % 60) + ' min';
};
const dayLabel = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

function chart(days, fuelSource) {
  const metric = {
    refilled_litres: 'Confirmed refills',
    fuel_log_litres: 'Approved fuel logs',
    measured_litres: 'Measured fuel use',
  }[fuelSource];
  const maxKm = Math.max(1, ...days.map((row) => row.distance_km));
  const maxL = Math.max(1, ...days.map((row) => row[fuelSource]));
  const bar = (value, max, label, style) =>
    value == null
      ? '<span class="activity-no-data">Unavailable</span>'
      : `<div class="activity-bar ${style}"><meter min="0" max="${max}" value="${value}" aria-label="${label}"></meter><span>${label}</span></div>`;
  return `<div class="activity-chart" role="group" aria-label="Daily travel and ${metric.toLowerCase()}">
    <div class="activity-chart-heading" aria-hidden="true"><span>Day</span><span>Travel · km</span><span>${metric} · L</span></div>
    ${days
      .map((row) => {
        const date = dayLabel.format(new Date(row.date));
        const distance = row.gps_seconds > 0 ? row.distance_km : null;
        const fuel =
          fuelSource === 'measured_litres' && !row.measured_seconds ? null : row[fuelSource];
        return `<div class="activity-chart-row"><time datetime="${e(row.date)}">${e(date)}</time>
        ${bar(distance, maxKm, distance == null ? '' : km(distance), 'activity-distance-bar')}
        ${bar(fuel, maxL, fuel == null ? '' : litres(fuel), 'activity-fuel-bar')}
      </div>`;
      })
      .join('')}
  </div>`;
}

export function renderVehicleActivity(root, { days, totals }) {
  const measured = totals.measured_seconds > 0;
  const efficiency =
    measured && totals.measured_litres > 0 && totals.measured_distance_km > 0
      ? formatQuantity(totals.measured_distance_km / totals.measured_litres, 2) + ' km/L'
      : 'Unavailable';
  const cards = [
    [
      'GPS travel',
      totals.gps_seconds ? km(totals.distance_km) : 'Unavailable',
      totals.gps_seconds
        ? duration(totals.gps_seconds) + ' of GPS coverage'
        : 'Awaiting consecutive GPS fixes',
    ],
    [
      'Moving time',
      totals.gps_seconds ? duration(totals.moving_seconds) : 'Unavailable',
      'From GPS distance and speed',
    ],
    [
      'Key-on time',
      totals.ignition_seconds ? duration(totals.key_on_seconds) : 'Unavailable',
      totals.ignition_seconds
        ? duration(totals.ignition_seconds) + ' of ACC coverage'
        : 'Awaiting ACC readings',
    ],
    [
      'Key on, engine likely off',
      totals.engine_coverage_seconds ? duration(totals.key_only_seconds) : 'Unavailable',
      'ACC on with voltage in the key-only range',
    ],
    [
      'Estimated engine runtime',
      totals.engine_coverage_seconds ? duration(totals.engine_on_seconds) : 'Unavailable',
      totals.engine_coverage_seconds
        ? duration(totals.engine_coverage_seconds) + ' of classified key-on time'
        : 'Requires calibrated external voltage and ACC readings',
    ],
    ['Confirmed refills', litres(totals.refilled_litres), 'Fuel recorded in Equipment'],
    [
      'Measured fuel used',
      measured ? litres(totals.measured_litres) : 'Unavailable',
      measured
        ? duration(totals.measured_seconds) + ' of fuel sensor coverage'
        : 'Requires a fuel-use counter',
    ],
    [
      'Measured efficiency',
      efficiency,
      measured ? 'Travel over the same sensor intervals' : 'Requires travel and fuel-use readings',
    ],
    [
      'Measured fuel per running hour',
      totals.measured_running_seconds
        ? litres((totals.measured_running_litres * 3600) / totals.measured_running_seconds) + '/h'
        : 'Unavailable',
      totals.measured_running_seconds
        ? duration(totals.measured_running_seconds) + ' with both engine and fuel readings'
        : 'Requires fuel-use and engine readings for the same intervals',
    ],
  ];
  root.innerHTML = `<div class="activity-summary" aria-label="Vehicle activity totals">
    ${cards.map(([label, value, note]) => `<article><span>${label}</span><strong>${e(value)}</strong><small>${e(note)}</small></article>`).join('')}
  </div>
  <section class="card vehicle-detail-card activity-panel">
    <div class="card-head"><div><h2>Travel and fuel by day</h2><p>Distance and litres use their own scales.</p></div>
      <label class="field">Fuel series<select data-activity-fuel>
        <option value="refilled_litres">Confirmed refills</option><option value="fuel_log_litres">Approved fuel logs</option>
        <option value="measured_litres">Measured fuel use</option>
      </select></label>
    </div>
    <div class="vehicle-detail-content" data-activity-chart></div>
  </section>
  <section class="card vehicle-detail-card activity-panel">
    <div class="card-head"><div><h2>Daily vehicle activity</h2><p>Engine estimates use matching ACC and voltage samples up to five minutes apart. Uncertain periods are excluded.</p></div></div>
    <div class="table-wrap" data-no-pagination="true"><table><thead><tr>
      <th>Day</th><th>GPS travel</th><th>Moving</th><th>Key on</th><th>Key only</th><th>Est. engine runtime</th><th>Possible idling</th><th>Refilled</th><th>Measured fuel used</th>
    </tr></thead><tbody>${days
      .slice()
      .reverse()
      .map(
        (row) => `<tr>
      <th scope="row">${e(dayLabel.format(new Date(row.date)))}</th>
      <td>${row.gps_seconds ? km(row.distance_km) : '—'}</td><td>${row.gps_seconds ? e(duration(row.moving_seconds)) : '—'}</td>
      <td>${row.ignition_seconds ? e(duration(row.key_on_seconds)) : '—'}</td>
      <td>${row.engine_coverage_seconds ? e(duration(row.key_only_seconds)) : '—'}</td>
      <td>${row.engine_coverage_seconds ? e(duration(row.engine_on_seconds)) : '—'}</td>
      <td>${row.idle_observed_seconds ? e(duration(row.idle_seconds)) : '—'}</td>
      <td>${litres(row.refilled_litres)}</td><td>${row.measured_seconds ? litres(row.measured_litres) : '—'}</td>
    </tr>`,
      )
      .join('')}</tbody></table></div>
    <p class="vehicle-detail-content activity-note">Possible idling uses estimated engine runtime with GPS speed below 5 km/h. Stationary equipment may be working. Measured fuel use requires a cumulative litres-used reading.</p>
  </section>`;
  const select = root.querySelector('[data-activity-fuel]');
  const chartArea = root.querySelector('[data-activity-chart]');
  const draw = () => {
    chartArea.innerHTML = chart(days, select.value);
  };
  select.onchange = draw;
  draw();
}
