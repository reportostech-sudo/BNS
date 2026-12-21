export const activityGapMs = 15 * 60_000;
export const engineSampleGapMs = 5 * 60_000;
const dayMs = 86_400_000;
const hourMs = 3_600_000;
const nepalOffsetMs = 345 * 60_000;

export function nepalDayStart(time) {
  return Math.floor((time + nepalOffsetMs) / dayMs) * dayMs - nepalOffsetMs;
}

export function distanceKm(a, b) {
  const rad = Math.PI / 180;
  const haversine =
    Math.sin(((b.latitude - a.latitude) * rad) / 2) ** 2 +
    Math.cos(a.latitude * rad) *
      Math.cos(b.latitude * rad) *
      Math.sin(((b.longitude - a.longitude) * rad) / 2) ** 2;
  return 6371.0088 * 2 * Math.asin(Math.sqrt(Math.min(1, haversine)));
}

function validPair(previous, current) {
  return (
    previous &&
    previous.project === current.project &&
    current.time > previous.time &&
    current.time - previous.time <= activityGapMs
  );
}

export function gpsSegment(previous, current) {
  if (!validPair(previous, current)) return null;
  const elapsed = current.time - previous.time;
  const km = distanceKm(previous.point, current.point);
  const speed = km / (elapsed / hourMs);
  if (speed > 180) return null;
  const reportedMoving = previous.point.speed_kph >= 5 && current.point.speed_kph >= 5;
  const distance = km >= 0.02 || reportedMoving ? km : 0;
  const seconds = elapsed / 1000;
  return {
    gps_seconds: seconds,
    distance_km: distance,
    moving_seconds: reportedMoving || (distance > 0 && speed >= 5) ? seconds : 0,
  };
}

export function engineState(keyOn, volts, settings) {
  if (keyOn === false) return 'key_off';
  if (keyOn !== true || !settings || !Number.isFinite(volts) || volts <= 0 || volts > 100)
    return null;
  if (volts >= settings.running_min_volts) return 'running';
  if (volts <= settings.key_only_max_volts) return 'key_only';
  return null;
}

// GT06 locations can repeat an older ACC reading. Only its heartbeat pairs fresh ACC and voltage.
export function engineSample(event, settings) {
  if (event.source === 'gt06' && event.position) return undefined;
  return engineState(
    event.ignition_on ?? event.position?.ignition_on,
    event.external_voltage ?? event.position?.external_voltage,
    settings,
  );
}

export async function latestEngineRun(events, settings, currentReadingAt) {
  const current = Date.parse(currentReadingAt);
  let run;
  for await (const event of events) {
    const state = engineSample(event, settings);
    if (state === undefined) continue;
    const time = +new Date(event.at);
    if (
      run &&
      (state !== 'running' ||
        event.project_id !== run.project ||
        event.source !== run.source ||
        run.start - time > engineSampleGapMs)
    ) {
      if (run.start < run.end || run.end === current) break;
      run = null;
    }
    if (state !== 'running') continue;
    if (run) run.start = time;
    else run = { start: time, end: time, project: event.project_id, source: event.source };
  }
  if (!run || (run.start === run.end && run.end !== current)) return null;
  return {
    active: run.end === current,
    duration_seconds: (run.end - run.start) / 1000,
    last_reading_at: new Date(run.end).toISOString(),
  };
}

function emptyDay(date) {
  return {
    date,
    fixes: 0,
    gps_seconds: 0,
    distance_km: 0,
    moving_seconds: 0,
    ignition_seconds: 0,
    key_on_seconds: 0,
    engine_coverage_seconds: 0,
    engine_on_seconds: 0,
    key_only_seconds: 0,
    idle_observed_seconds: 0,
    idle_seconds: 0,
    refilled_litres: 0,
    fuel_log_litres: 0,
    measured_seconds: 0,
    measured_litres: 0,
    measured_distance_km: 0,
    measured_running_seconds: 0,
    measured_running_litres: 0,
  };
}

export async function summarizeVehicleActivity(events, fuel, start, end, engineDetection = null) {
  const rows = new Map();
  const dateAt = (time) => new Date(time + nepalOffsetMs).toISOString().slice(0, 10);
  for (let day = start; day < end; day += dayMs) {
    const date = dateAt(day);
    rows.set(date, emptyDay(date));
  }

  function allocate(a, b, readings) {
    const finish = Math.min(b, end);
    let cursor = Math.max(a, start);
    while (cursor < finish) {
      const midnight = nepalDayStart(cursor) + dayMs;
      const next = Math.min(midnight, finish);
      const share = (next - cursor) / (b - a);
      const day = rows.get(dateAt(cursor));
      for (const [key, value] of Object.entries(readings)) day[key] += value * share;
      cursor = next;
    }
  }

  let gps;
  let ignition;
  let engine;
  for await (const event of events) {
    const time = +new Date(event.at);
    const row = time >= start && time < end ? rows.get(dateAt(time)) : null;
    const project = event.project_id;
    const point = event.position;
    const state = engineSample(event, engineDetection);
    if (point) {
      if (row) row.fixes++;
      const next = { time, project, point, source: event.source };
      const metrics = gpsSegment(gps, next);
      if (metrics) {
        const usedBefore = gps.point.fuel_used_litres_total;
        const usedNow = point.fuel_used_litres_total;
        if (next.source === gps.source && Number.isFinite(usedBefore) && Number.isFinite(usedNow)) {
          const consumption = usedNow - usedBefore;
          if (consumption >= 0 && consumption / ((time - gps.time) / hourMs) <= 500) {
            metrics.measured_seconds = metrics.gps_seconds;
            metrics.measured_litres = consumption;
            metrics.measured_distance_km = metrics.distance_km;
            if (
              state === 'running' &&
              engine?.state === 'running' &&
              engine.time === gps.time &&
              time - gps.time <= engineSampleGapMs
            ) {
              metrics.measured_running_seconds = metrics.gps_seconds;
              metrics.measured_running_litres = consumption;
            }
          }
        }
        allocate(gps.time, time, metrics);
      }
      gps = next;
    }

    const on = event.ignition_on ?? (event.source === 'gt06' ? null : point?.ignition_on);
    const recentSpeed =
      gps?.project === project && time - gps.time <= 120_000 ? gps.point.speed_kph : null;
    if (typeof on === 'boolean') {
      const next = { time, project, on };
      if (validPair(ignition, next) && ignition.on === on) {
        const seconds = (time - ignition.time) / 1000;
        allocate(ignition.time, time, {
          ignition_seconds: seconds,
          key_on_seconds: on ? seconds : 0,
        });
      }
      ignition = next;
    }

    if (state === undefined) continue;
    const next = { time, project, state, speed: recentSpeed, source: event.source };
    if (
      (state === 'running' || state === 'key_only') &&
      validPair(engine, next) &&
      engine.state === state &&
      engine.source === next.source &&
      time - engine.time <= engineSampleGapMs
    ) {
      const seconds = (time - engine.time) / 1000;
      const running = state === 'running';
      const observedIdle = running && engine.speed != null && next.speed != null && seconds <= 120;
      allocate(engine.time, time, {
        engine_coverage_seconds: seconds,
        engine_on_seconds: running ? seconds : 0,
        key_only_seconds: running ? 0 : seconds,
        idle_observed_seconds: observedIdle ? seconds : 0,
        idle_seconds: observedIdle && engine.speed < 5 && next.speed < 5 ? seconds : 0,
      });
    }
    engine = next;
  }

  for (const row of fuel.requests) {
    const day = rows.get(String(row.fulfilled_date || '').slice(0, 10));
    if (day && row.status === 'Fulfilled')
      day.refilled_litres += Number(row.fulfilled_quantity || 0);
  }
  for (const row of fuel.logs) {
    const day = rows.get(String(row.log_date || '').slice(0, 10));
    if (day && row.approval_status === 'Approved')
      day.fuel_log_litres += Number(row.fuel_quantity || 0);
  }

  const days = [...rows.values()];
  const totals = emptyDay(null);
  for (const day of days)
    for (const key of Object.keys(totals)) if (key !== 'date') totals[key] += day[key];
  return { days, totals };
}
