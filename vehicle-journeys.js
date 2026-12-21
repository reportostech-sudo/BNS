import { gpsSegment } from './vehicle-activity.js';

const stopMs = 5 * 60_000;
const minimumKm = 0.05;
const maxPathPoints = 120;

export async function vehicleJourneys(events, start, end, before, limit) {
  let previous;
  let trip;
  let stride = 1;
  let samples = 0;
  const newest = [];

  function finish() {
    if (trip && trip.distance_km >= minimumKm && trip.start_at < before) {
      if (trip.path.at(-1).fix_at !== trip.last.fix_at) trip.path.push(trip.last);
      const { last, ...summary } = trip;
      newest.push(summary);
      if (newest.length > limit + 1) newest.shift();
    }
    trip = null;
  }

  for await (const event of events) {
    if (!event.position) continue;
    const time = +new Date(event.at);
    if (time < start || time >= end) continue;
    const next = {
      time,
      project: event.project_id,
      point: event.position,
      fix: {
        fix_at: new Date(time).toISOString(),
        position: {
          latitude: event.position.latitude,
          longitude: event.position.longitude,
          speed_kph: event.position.speed_kph ?? null,
        },
      },
    };
    const segment = gpsSegment(previous, next);
    if (
      !segment ||
      (trip && next.time - Date.parse(trip.end_at) >= stopMs && segment.distance_km === 0) ||
      (trip && previous.time - Date.parse(trip.end_at) >= stopMs)
    )
      finish();
    if (segment?.distance_km > 0) {
      if (!trip) {
        trip = {
          start_at: previous.fix.fix_at,
          path: [previous.fix],
          distance_km: 0,
          moving_seconds: 0,
        };
        stride = 1;
        samples = 0;
      }
      trip.distance_km += segment.distance_km;
      trip.moving_seconds += segment.moving_seconds;
      trip.end_at = next.fix.fix_at;
      trip.last = next.fix;
      if (++samples % stride === 0) trip.path.push(next.fix);
      if (trip.path.length >= maxPathPoints) {
        trip.path = trip.path.filter((_, index) => index % 2 === 0);
        stride *= 2;
      }
    }
    previous = next;
  }
  finish();
  newest.reverse();
  return {
    journeys: newest.slice(0, limit),
    next: newest.length > limit ? newest[limit - 1].start_at : null,
  };
}
