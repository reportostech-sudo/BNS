import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createVehicleMonitoring } from '../vehicle-monitoring.js';

test('tracker credentials, project scope, status and late GPS fixes', async () => {
  const project = randomUUID(),
    otherProject = randomUUID(),
    equipmentId = randomUUID();
  const director = { id: randomUUID(), role: 'director' };
  const manager = { id: randomUUID(), role: 'project_manager' };
  const driver = { id: randomUUID(), role: 'driver', permissions: ['view:vehicle_monitoring'] };
  const scoped = new Set([project]);
  let now = Date.parse('2026-12-15T10:00:00Z');
  const monitoring = createVehicleMonitoring({
    now: () => now,
    memory: {
      projects: [
        { id: project, name: 'Site A' },
        { id: otherProject, name: 'Site B' },
      ],
      equipment: [
        {
          id: equipmentId,
          project_id: project,
          name: 'Tipper',
          registration: 'BA TEST',
          active: true,
        },
      ],
    },
  });
  const registration = {
    equipment_id: equipmentId,
    device_reference: 'GPS-TEST',
    offline_after_minutes: 10,
  };
  const configure = (body, id) => monitoring.configure({ user: director, scope: null, id, body });
  const device = await configure(registration);
  const fix = (updates = {}) => ({
    recorded_at: new Date(now).toISOString(),
    latitude: 27.7,
    longitude: 85.3,
    speed_kph: 25,
    ignition_on: true,
    ...updates,
  });
  const overview = async () => (await monitoring.list(manager, scoped, true)).vehicles[0];

  assert.equal((await overview()).status, 'Awaiting GPS');
  assert.equal((await monitoring.list(manager, new Set([otherProject]), false)).vehicles.length, 0);
  assert.equal((await monitoring.list(driver, scoped, false)).vehicles.length, 0);
  assert(!JSON.stringify(await overview()).includes(device.token));
  await assert.rejects(monitoring.configure({ user: manager, scope: scoped, body: registration }), {
    status: 403,
  });
  await assert.rejects(configure(registration), { status: 409 });
  await assert.rejects(monitoring.ingest(device.id, 'Bearer ' + 'a'.repeat(43), fix()), {
    status: 401,
  });
  await assert.rejects(
    monitoring.ingest(device.id, 'Bearer ' + device.token, fix({ latitude: 91 })),
    { status: 400 },
  );
  await assert.rejects(
    monitoring.ingest(
      device.id,
      'Bearer ' + device.token,
      fix({ recorded_at: '2026-02-29T10:00:00Z' }),
    ),
    { status: 400 },
  );

  assert.deepEqual(await monitoring.ingest(device.id, 'Bearer ' + device.token, fix()), {
    accepted: true,
  });
  assert.equal((await overview()).status, 'Moving');
  assert.deepEqual(
    await monitoring.ingest(
      device.id,
      'Bearer ' + device.token,
      fix({ recorded_at: '2026-12-15T09:59:00Z', latitude: 28 }),
    ),
    { accepted: false },
  );
  assert.equal((await overview()).position.latitude, 27.7);
  const params = new URLSearchParams({ from: '2026-12-15', to: '2026-12-15' });
  const lateFix = fix({ recorded_at: '2026-12-15T09:59:00Z', latitude: 29 });
  assert.deepEqual(await monitoring.ingest(device.id, 'Bearer ' + device.token, lateFix), {
    accepted: false,
  });
  const { points } = await monitoring.vehicleHistory(manager, scoped, device.id, params);
  assert.deepEqual(
    points.map((point) => point.position.latitude),
    [27.7, 28],
  );
  await assert.rejects(
    monitoring.vehicleHistory(manager, new Set([otherProject]), device.id, params),
    { status: 404 },
  );
  now += 60_000;
  await monitoring.ingest(device.id, 'Bearer ' + device.token, fix({ speed_kph: 0 }));
  assert.equal((await overview()).status, 'Key on');
  now += 60_000;
  await monitoring.ingest(
    device.id,
    'Bearer ' + device.token,
    fix({ speed_kph: 0, ignition_on: false }),
  );
  assert.equal((await overview()).status, 'Parked');
  now += 10 * 60_000;
  assert.equal((await overview()).status, 'Offline');

  await configure({ action: 'disable' }, device.id);
  assert.equal((await overview()).status, 'Disabled');
  await assert.rejects(monitoring.ingest(device.id, 'Bearer ' + device.token, fix()), {
    status: 401,
  });
  const rotated = await configure({ action: 'rotate' }, device.id);
  await assert.rejects(monitoring.ingest(device.id, 'Bearer ' + device.token, fix()), {
    status: 401,
  });
  await monitoring.ingest(
    device.id,
    'Bearer ' + rotated.token,
    fix({ speed_kph: null, ignition_on: null }),
  );
  assert.equal((await overview()).status, 'Online');

  now += 60_000;
  const forwarded = {
    device: { uniqueId: registration.device_reference },
    position: {
      valid: true,
      fixTime: new Date(now).toISOString(),
      latitude: 27.8,
      longitude: 85.2,
      speed: 10,
      course: 90,
      attributes: { ignition: true, odometer: 12_300 },
    },
  };
  const bearer = 'Bearer ' + rotated.token;
  await assert.rejects(
    monitoring.ingest(
      device.id,
      bearer,
      { ...forwarded, device: { uniqueId: 'other' } },
      'traccar',
    ),
    { status: 403 },
  );
  assert.deepEqual(
    await monitoring.ingest(
      device.id,
      bearer,
      {
        ...forwarded,
        position: { ...forwarded.position, valid: false },
      },
      'traccar',
    ),
    { accepted: false },
  );
  assert.deepEqual(await monitoring.ingest(device.id, bearer, forwarded, 'traccar'), {
    accepted: true,
  });
  const updated = await overview();
  assert.equal(updated.status, 'Moving');
  assert.equal(updated.position.speed_kph, 18.52);
  assert.equal(updated.position.odometer_km, 12.3);

  now = Date.parse('2026-12-15T18:16:00Z');
  await monitoring.ingest(
    device.id,
    bearer,
    fix({
      recorded_at: '2026-12-15T18:14:00Z',
      longitude: 85.3,
    }),
  );
  await monitoring.ingest(device.id, bearer, fix({ longitude: 85.31 }));
  const today = (await overview()).today_distance_km;
  assert.ok(today > 0.48 && today < 0.5);
  now = Date.parse('2026-12-16T18:15:00Z');
  assert.equal((await overview()).today_distance_km, null);
});

test('engine detection pairs ACC with external voltage from GT06 and forwarded telemetry', async () => {
  const project = randomUUID();
  const director = { id: randomUUID(), role: 'director' };
  const equipmentId = randomUUID();
  const imei = '123456789012345';
  const base = Date.parse('2026-12-15T05:00:00Z');
  let now = base;
  const monitoring = createVehicleMonitoring({
    now: () => now,
    memory: {
      projects: [{ id: project, name: 'Site' }],
      equipment: [{ id: equipmentId, project_id: project, name: 'Machine' }],
    },
  });
  const { id, token } = await monitoring.configure({
    user: director,
    scope: null,
    body: { equipment_id: equipmentId, device_reference: imei },
  });
  const configure = (body) => monitoring.configure({ user: director, scope: null, id, body });
  await configure({ action: 'gt06', imei });
  await assert.rejects(
    configure({
      action: 'engine-detection',
      enabled: true,
      key_only_max_volts: 14,
      running_min_volts: 13,
    }),
    { status: 400 },
  );
  await configure({
    action: 'engine-detection',
    enabled: true,
    key_only_max_volts: 12.9,
    running_min_volts: 13.5,
  });
  for (const [minute, volts] of [
    [0, 12.6],
    [1, 12.6],
    [2, 13.2],
    [3, 14.1],
    [4, 14.1],
    [5, null],
    [6, 14.1],
    [12, 14.1],
  ]) {
    now = base + minute * 60_000;
    await monitoring.recordGt06(imei, null, true, { external_voltage: volts });
  }
  const live = (await monitoring.list(director, null, false)).vehicles[0];
  assert.equal(live.engine_reading.state, 'running');
  assert.equal(live.engine_reading.external_voltage, 14.1);
  const activity = () =>
    monitoring.vehicleHistory(
      director,
      null,
      id,
      new URLSearchParams({ view: 'activity', from: '2026-12-15', to: '2026-12-15' }),
      async () => ({ logs: [], requests: [] }),
    );
  let report = await activity();
  assert.equal(report.totals.key_on_seconds, 720);
  assert.equal(report.totals.key_only_seconds, 60);
  assert.equal(report.totals.engine_on_seconds, 60);
  assert.equal(report.totals.engine_coverage_seconds, 120);
  for (const minute of [14, 15]) {
    now = base + minute * 60_000;
    await monitoring.ingest(
      id,
      'Bearer ' + token,
      {
        device: { uniqueId: imei },
        position: {
          valid: true,
          fixTime: new Date(now).toISOString(),
          latitude: 27.7,
          longitude: 85.3,
          attributes: { ignition: true, power: 14.2 },
        },
      },
      'traccar',
    );
  }
  report = await activity();
  assert.equal(report.totals.engine_on_seconds, 120);
  const fleetRun = async () => (await monitoring.list(director, null, true)).vehicles[0].engine_run;
  assert.deepEqual(await fleetRun(), {
    active: false,
    duration_seconds: 60,
    last_reading_at: new Date(base + 15 * 60_000).toISOString(),
  });
  now += 60_000;
  await monitoring.recordGt06(imei, null, true, { external_voltage: 14.1 });
  assert.equal((await fleetRun()).active, true);
  assert.equal((await fleetRun()).duration_seconds, 0);
  for (let minute = 20; minute <= 80; minute += 4) {
    now = base + minute * 60_000;
    await monitoring.recordGt06(imei, null, true, { external_voltage: 14.1 });
  }
  assert.equal((await fleetRun()).duration_seconds, 64 * 60);
  now += 6 * 60_000;
  assert.equal((await fleetRun()).active, false);
  assert.equal((await fleetRun()).duration_seconds, 64 * 60);
});

test('day route returns all scoped fixes within one Nepal calendar day', async () => {
  const project = randomUUID();
  const otherProject = randomUUID();
  const equipment = { id: randomUUID(), project_id: project, active: true };
  const director = { id: randomUUID(), role: 'director' };
  const monitoring = createVehicleMonitoring({
    now: () => Date.parse('2026-12-17T00:00:00Z'),
    memory: {
      equipment: [equipment],
      projects: [{ id: project }, { id: otherProject }],
    },
  });
  const tracker = await monitoring.configure({
    user: director,
    scope: null,
    body: { equipment_id: equipment.id, device_reference: 'DAY-ROUTE' },
  });
  const start = Date.parse('2026-12-16T00:00:00+05:45');
  const fixAt = (offset) => new Date(start + offset).toISOString();
  async function save(offset) {
    await monitoring.ingest(tracker.id, 'Bearer ' + tracker.token, {
      recorded_at: fixAt(offset),
      latitude: 27.7,
      longitude: 85.3,
      speed_kph: 20,
    });
  }
  await save(-1000);
  for (let i = 0; i < 30; i++) await save(i * 60_000);
  equipment.project_id = otherProject;
  await save(60 * 60_000);
  equipment.project_id = project;
  await save(86_399_000);
  await save(86_400_000);

  const params = new URLSearchParams({
    from: '2026-12-16',
    to: '2026-12-16',
    view: 'day-route',
  });
  const scope = new Set([project]);
  const { points } = await monitoring.vehicleHistory(director, scope, tracker.id, params);
  assert.deepEqual(
    points.map((point) => point.fix_at),
    [fixAt(86_399_000), ...Array.from({ length: 30 }, (_, i) => fixAt((29 - i) * 60_000))],
  );
  assert.deepEqual(points[0].position, { latitude: 27.7, longitude: 85.3, speed_kph: 20 });
  params.delete('view');
  const page = await monitoring.vehicleHistory(director, scope, tracker.id, params);
  assert.equal(page.points.length, 25);
  assert.ok(page.next);
  params.set('view', 'day-route');
  params.set('to', '2026-12-17');
  await assert.rejects(monitoring.vehicleHistory(director, scope, tracker.id, params), {
    status: 400,
  });
});

test('GPS settings log speed crossings and selected hardware alarms once', async () => {
  const project = randomUUID();
  const equipment = { id: randomUUID(), project_id: project, active: true };
  const director = { id: randomUUID(), role: 'director' };
  const manager = { id: randomUUID(), role: 'project_manager' };
  const scope = new Set([project]);
  const first = Date.parse('2026-12-16T00:00:00Z');
  const monitoring = createVehicleMonitoring({
    now: () => first + 600_000,
    memory: { equipment: [equipment], projects: [{ id: project }] },
  });
  const credentials = await monitoring.configure({
    user: director,
    scope,
    body: { equipment_id: equipment.id, device_reference: 'GPS-ALERTS' },
  });
  const { id } = credentials;
  const imei = '353413532150362';
  const configure = (body, user = director) => monitoring.configure({ id, user, scope, body });
  const settings = {
    action: 'alerts',
    offline_after_minutes: 15,
    speed_alert_kph: 50,
    gt06_alarm_types: ['collision', 'sharp_turn'],
  };
  await assert.rejects(configure(settings, manager), { status: 403 });
  await assert.rejects(configure(settings), { status: 400 });
  await configure({ action: 'gt06', imei });
  await configure(settings);
  const configured = (await monitoring.list(director, scope, true)).vehicles[0];
  assert.equal(configured.offline_after_minutes, 15);
  assert.equal(configured.speed_alert_kph, 50);
  assert.deepEqual(configured.gt06_alarm_types, settings.gt06_alarm_types);
  assert.equal(
    (await monitoring.list(manager, scope, true)).vehicles[0].speed_alert_kph,
    undefined,
  );
  const fixAt = (offset) => new Date(first + offset * 1000).toISOString();
  const fix = (seconds, speed) => ({
    recorded_at: fixAt(seconds),
    speed_kph: speed,
    latitude: 27.7,
    longitude: 85.3,
  });
  const send = (seconds, speed) =>
    monitoring.ingest(id, 'Bearer ' + credentials.token, fix(seconds, speed));
  await send(10, 49);
  await send(20, 51);
  await send(30, 55);
  await send(15, 60);
  await monitoring.recordGt06(imei, fix(40, 30));
  await monitoring.recordGt06(imei, fix(50, 61));
  const alarm = (kind) =>
    monitoring.recordGt06(imei, null, null, null, {
      kind,
      recorded_at: fixAt(60),
    });
  await alarm('collision');
  await alarm('collision');
  await alarm('sharp_turn');
  await alarm('sos');
  const params = new URLSearchParams({ from: '2026-12-16', to: '2026-12-16', view: 'alerts' });
  const { alerts } = await monitoring.vehicleHistory(manager, scope, id, params);
  assert.deepEqual(
    alerts.map(({ event_at, kind, source, limit_kph }) => [event_at, kind, source, limit_kph]),
    [
      [fixAt(60), 'collision', 'wanway_s20', null],
      [fixAt(60), 'sharp_turn', 'wanway_s20', null],
      [fixAt(50), 'overspeed', 'speed_rule', 50],
      [fixAt(20), 'overspeed', 'speed_rule', 50],
    ],
  );
  await assert.rejects(monitoring.vehicleHistory(manager, new Set([randomUUID()]), id, params), {
    status: 404,
  });
  await configure({ action: 'gt06', imei: null });
  assert.deepEqual((await monitoring.list(director, scope, true)).vehicles[0].gt06_alarm_types, []);
});
