import assert from 'node:assert/strict';
import { test } from 'node:test';
import { vehicleJourneys } from '../vehicle-journeys.js';

test('journeys group movement, split at a stop and paginate by start time', async () => {
  const start = Date.parse('2026-12-15T00:00:00+05:45');
  const minute = 60000;
  const events = [
    [0, 85.3, 0],
    [1, 85.303, 20],
    [2, 85.306, 20],
    [3, 85.306, 0],
    [8, 85.306, 0],
    [9, 85.309, 20],
    [10, 85.312, 20],
  ].map(([offset, longitude, speed_kph]) => ({
    at: new Date(start + offset * minute),
    project_id: 'site',
    position: { latitude: 27.7, longitude, speed_kph },
  }));
  const end = start + 24 * 60 * minute;
  const first = await vehicleJourneys(events, start, end, new Date(end).toISOString(), 1);
  assert.equal(first.journeys.length, 1);
  assert.equal(first.journeys[0].path.length, 3);
  assert.equal(first.journeys[0].start_at, events[4].at.toISOString());
  assert.ok(first.journeys[0].distance_km > 0.5);
  const second = await vehicleJourneys(events, start, end, first.next, 1);
  assert.equal(second.journeys[0].start_at, events[0].at.toISOString());
  assert.equal(second.journeys[0].end_at, events[2].at.toISOString());
  assert.equal(second.next, null);
});
