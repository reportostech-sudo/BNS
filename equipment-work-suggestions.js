import {
  activityGapMs,
  distanceKm,
  engineSample,
  engineSampleGapMs,
  gpsSegment,
  nepalDayStart,
} from './vehicle-activity.js';

const siteSpeed = 5;
const minimumMovementKm = 0.01;
const minimumMovementSpeed = 0.5;
const workFixGapMs = 120_000;
const zoneKey = (time) => new Date(nepalDayStart(time) + 86_400_000).toISOString().slice(0, 10);

export function workZoneFor(zones, project, time) {
  const date = zoneKey(time);
  return zones.find((zone) => zone.project_id === project && zone.effective_from <= date);
}

function evidence(previous, next) {
  const elapsed = next.time - previous.time;
  if (
    previous.day !== next.day ||
    previous.source !== next.source ||
    elapsed > engineSampleGapMs ||
    !gpsSegment(previous, next)
  )
    return null;

  const inside = previous.inside && next.inside && previous.zone === next.zone;
  if (!previous.running || !next.running || previous.time < next.runningSince)
    return inside && previous.keyOn && next.keyOn ? { kind: 'key_only', km: 0 } : null;

  const km = distanceKm(previous.point, next.point);
  const moving = km >= minimumMovementKm;
  const speeds = [previous.point.speed_kph, next.point.speed_kph];
  const fast =
    speeds.some((speed) => speed >= siteSpeed) || (km * 3_600_000) / elapsed >= siteSpeed;
  if (moving && (fast || !inside)) return { kind: 'travel', km };
  if (!inside) return null;

  const supportedMovement =
    moving &&
    !fast &&
    elapsed <= workFixGapMs &&
    speeds.every((speed) => speed >= minimumMovementSpeed);
  return { kind: supportedMovement ? 'suggested' : 'review', km: moving ? km : 0 };
}

export async function equipmentWorkSuggestions(events, zones, start, end, engineDetection = null) {
  const suggestions = [];
  const byProject = new Map();
  for (const zone of zones) {
    if (!byProject.has(zone.project_id)) byProject.set(zone.project_id, []);
    byProject.get(zone.project_id).push(zone);
  }
  let previous;
  let heartbeat;
  let period;

  function finish() {
    if (!period) return;
    suggestions.push({
      project_id: period.project,
      project_name: period.projectName,
      start_at: new Date(period.start).toISOString(),
      end_at: new Date(period.end).toISOString(),
      duration_seconds: (period.end - period.start) / 1000,
      distance_km: period.km,
      kind: period.kind,
      gps_fixes: period.fixes,
    });
    period = null;
  }

  for await (const event of events) {
    const time = +new Date(event.at);
    if (time < start || time >= end) continue;
    const project = event.project_id;
    const state = engineSample(event, engineDetection);
    if (!event.position) {
      const running = state === 'running';
      const continuous =
        running &&
        heartbeat?.running &&
        heartbeat.project === project &&
        time - heartbeat.time <= engineSampleGapMs;
      heartbeat = {
        project,
        time,
        running,
        keyOn: event.ignition_on === true,
        runningSince: continuous ? heartbeat.runningSince : time,
      };
      continue;
    }

    const zone = workZoneFor(byProject.get(project) || [], project, time);
    const point = event.position;
    const direct = event.source === 'gt06';
    const fresh =
      direct &&
      heartbeat?.project === project &&
      time - heartbeat.time <= engineSampleGapMs &&
      +new Date(event.received_at) - time <= activityGapMs;
    const next = {
      time,
      project,
      point,
      zone,
      source: event.source,
      day: nepalDayStart(time),
      inside: Boolean(zone?.active && distanceKm(point, zone) * 1000 <= zone.radius_m),
      running: direct ? Boolean(fresh && heartbeat.running) : state === 'running',
      keyOn: direct ? Boolean(fresh && heartbeat.keyOn) : point.ignition_on === true,
      runningSince: direct && fresh ? heartbeat.runningSince : -Infinity,
    };
    const result = previous && evidence(previous, next);
    if (!result || period?.kind !== result.kind) finish();
    if (result) {
      period ??= {
        project,
        projectName: zone?.project_name,
        kind: result.kind,
        start: previous.time,
        km: 0,
        fixes: 1,
      };
      period.end = time;
      period.km += result.km;
      period.fixes++;
    }
    previous = next;
  }
  finish();
  return suggestions.reverse();
}
