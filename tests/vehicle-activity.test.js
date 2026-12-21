import assert from 'node:assert/strict';
import { test } from 'node:test';
import { summarizeVehicleActivity } from '../vehicle-activity.js';

test('vehicle activity splits samples at Nepal midnight and skips gaps and counter resets', async () => {
  const start = Date.parse('2026-12-14T00:00:00+05:45');
  const middle = start + 86_400_000;
  const min = 60_000;
  const gps = (offset, longitude, speed, fuel, ignition) => ({
    at: new Date(middle + offset * min),
    project_id: 'site',
    source: 'nirman',
    position: {
      latitude: 27.7,
      longitude,
      speed_kph: speed,
      ignition_on: ignition,
      fuel_used_litres_total: fuel,
    },
  });
  const heartbeat = (offset, ignition_on) => ({
    at: new Date(middle + offset * min),
    project_id: 'site',
    ignition_on,
  });
  const result = await summarizeVehicleActivity(
    [
      gps(-1, 85.3, 15, 200, true),
      gps(1, 85.305, 15, 201, true),
      gps(2, 85.305, 0, 5, true),
      heartbeat(3, true),
      heartbeat(4, false),
      heartbeat(5, false),
      gps(25, 85.5, 0, 11, true),
    ],
    {
      requests: [
        { fulfilled_date: '2026-12-15', status: 'Fulfilled', fulfilled_quantity: 25 },
        { fulfilled_date: '2026-12-15', status: 'Approved', fulfilled_quantity: 50 },
      ],
      logs: [
        { log_date: '2026-12-15', approval_status: 'Approved', fuel_quantity: 12 },
        { log_date: '2026-12-15', approval_status: 'Pending', fuel_quantity: 20 },
      ],
    },
    start,
    middle + 86_400_000,
  );

  assert.equal(result.days[0].date, '2026-12-14');
  assert.equal(result.days[0].key_on_seconds, 60);
  assert.equal(result.days[1].key_on_seconds, 180);
  assert.equal(result.totals.ignition_seconds, 300);
  assert.equal(result.totals.engine_coverage_seconds, 0);
  assert.equal(result.totals.idle_seconds, 0);
  assert.equal(result.totals.moving_seconds, 120);
  assert.equal(result.days[0].distance_km, result.days[1].distance_km);
  assert.ok(result.totals.distance_km > 0.45 && result.totals.distance_km < 0.55);
  assert.equal(result.days[0].measured_litres, 0.5);
  assert.equal(result.days[1].measured_litres, 0.5);
  assert.equal(result.totals.measured_seconds, 120);
  assert.equal(result.totals.refilled_litres, 25);
  assert.equal(result.totals.fuel_log_litres, 12);
});
