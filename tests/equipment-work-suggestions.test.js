import assert from 'node:assert/strict';
import { test } from 'node:test';
import { equipmentWorkSuggestions } from '../equipment-work-suggestions.js';

const start = Date.parse('2026-12-15T08:00:00+05:45');
const minute = 60_000;
const end = start + 180 * minute;
const settings = { key_only_max_volts: 13, running_min_volts: 13.5 };
const zone = {
  project_id: 'job',
  project_name: 'Riverside site',
  effective_from: '2026-12-15',
  active: true,
  latitude: 27.7,
  longitude: 85.3,
  radius_m: 100,
};
const gps = (minutes, position = {}, source = 'nirman') => ({
  at: new Date(start + minutes * minute),
  received_at: new Date(start + minutes * minute),
  project_id: 'job',
  source,
  position: {
    latitude: 27.7,
    longitude: 85.3,
    ignition_on: true,
    speed_kph: 0,
    external_voltage: 14.1,
    ...position,
  },
});
const heartbeat = (minutes, external_voltage) => ({
  at: new Date(start + minutes * minute),
  project_id: 'job',
  ignition_on: true,
  external_voltage,
});

test('work evidence separates slow on-site movement, stationary review, travel and key-on time', async () => {
  const rows = await equipmentWorkSuggestions(
    [
      gps(0, { speed_kph: 1 }),
      gps(1, { speed_kph: 1, longitude: 85.3002 }),
      gps(2, { speed_kph: 1, longitude: 85.3004 }),
      gps(3, { speed_kph: 0, longitude: 85.30041 }),
      gps(4, { speed_kph: 0, longitude: 85.3004 }),
      gps(5, { speed_kph: 10, longitude: 85.3015 }),
      gps(6, { speed_kph: 15, longitude: 85.303 }),
      gps(13, { external_voltage: 12.6 }),
      gps(14, { longitude: 85.3004, external_voltage: 13.2 }),
    ],
    [zone],
    start,
    end,
    settings,
  );

  assert.deepEqual(
    rows.map(({ kind, duration_seconds, gps_fixes }) => [kind, duration_seconds, gps_fixes]),
    [
      ['key_only', 60, 2],
      ['travel', 120, 3],
      ['review', 120, 3],
      ['suggested', 120, 3],
    ],
  );
  assert.ok(rows.at(-1).distance_km > 0.039 && rows.at(-1).distance_km < 0.041);
});

test('gaps, disabled work zones, and ACC-only data never generate suggested hours', async () => {
  const events = [
    gps(0, { speed_kph: 1 }),
    gps(3, { speed_kph: 1, longitude: 85.3002 }),
    gps(10, { speed_kph: 1, longitude: 85.3004 }),
  ];
  const run = (zones, calibration) =>
    equipmentWorkSuggestions(events, zones, start, end, calibration);
  assert.deepEqual(
    (await run([zone], settings)).map(({ kind }) => kind),
    ['review'],
  );
  assert.deepEqual(
    (await run([zone], null)).map(({ kind }) => kind),
    ['key_only'],
  );
  assert.deepEqual(
    (await run([{ ...zone, active: false }], settings)).map(({ kind }) => kind),
    ['travel'],
  );
});

test('GT06 needs recent voltage heartbeats and splits a run across an ambiguous heartbeat', async () => {
  const point = (minutes, longitude) => gps(minutes, { longitude, speed_kph: 1 }, 'gt06');
  const rows = await equipmentWorkSuggestions(
    [
      heartbeat(0, 14.1),
      point(0.5, 85.3),
      point(1.5, 85.3002),
      heartbeat(2, 13.2),
      heartbeat(3, 14.1),
      point(3.5, 85.3004),
      point(4.5, 85.3006),
    ],
    [zone],
    start,
    end,
    settings,
  );
  assert.deepEqual(
    rows.map(({ kind, duration_seconds }) => [kind, duration_seconds]),
    [
      ['suggested', 60],
      ['key_only', 120],
      ['suggested', 60],
    ],
  );
});
