import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { can } from './access.js';
import { canReportInsurance } from './equipment-insurance.js';
import { vehicleJourneys } from './vehicle-journeys.js';
import { trackerAlarmLabels } from './public/vehicle-alert-types.js';
import { equipmentWorkSuggestions, workZoneFor } from './equipment-work-suggestions.js';
import {
  activityGapMs,
  engineSampleGapMs,
  engineState,
  gpsSegment,
  latestEngineRun,
  nepalDayStart,
  summarizeVehicleActivity,
} from './vehicle-activity.js';

const historyPageSize = 25;
const dayMs = 86400000;
const gpsAlertLimit = 100;
const recentEngineRunDays = 7;

// Both telemetry paths expose the previous position through the row locked for update.
const insertSpeedAlert = `
  INSERT INTO vehicle_gps_alerts(tracker_id,project_id,event_at,kind,source,position,limit_kph)
  SELECT id,project_id,$4,'overspeed','speed_rule',$3,speed_alert_kph FROM advanced
  WHERE ($3::jsonb->>'speed_kph')::numeric > speed_alert_kph
    AND (previous_fix IS NULL OR $4::timestamptz - previous_fix > interval '15 minutes'
      OR COALESCE((previous_position->>'speed_kph')::numeric, 0) <= speed_alert_kph)
  ON CONFLICT DO NOTHING`;

const readPermission = 'view:vehicle_monitoring';
const managePermission = 'manage:vehicle_trackers';
const canRead = (user) => can(user, managePermission) || can(user, readPermission);
const canSetWorkZone = (user) =>
  canRead(user) && (can(user, managePermission) || can(user, 'approve:equipment_logs'));
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const fail = (message, status = 400) => {
  throw Object.assign(Error(message), { status });
};
function rangeDay(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '') || value < '2000-01-01')
    fail('Select a valid date.');
  const day = new Date(value + 'T00:00:00Z');
  if (!Number.isFinite(+day) || day.toISOString().slice(0, 10) !== value)
    fail('Select a valid date.');
  return +day;
}
const hashToken = (token) => createHash('sha256').update(token).digest();
const tokenPair = () => {
  const token = randomBytes(32).toString('base64url');
  return { token, tokenHash: hashToken(token).toString('hex') };
};

function metric(body, key, min, max, required = false) {
  const value = body[key];
  if (value == null && !required) return null;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max)
    fail('Invalid ' + key + '.');
  return value;
}

function positionFrom(body, receivedAt) {
  if (
    typeof body.recorded_at !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(
      body.recorded_at,
    ) ||
    body.recorded_at.slice(0, 4) < '2000' ||
    !Number.isFinite(Date.parse(body.recorded_at)) ||
    body.recorded_at.slice(0, 10) !==
      new Date(body.recorded_at.slice(0, 10) + 'T00:00:00Z').toISOString().slice(0, 10)
  )
    fail('recorded_at must be an ISO 8601 timestamp with a time zone.');
  const fixAt = new Date(body.recorded_at);
  if (fixAt.getTime() > receivedAt.getTime() + 5 * 60_000)
    fail('The GPS fix timestamp is too far in the future.');
  if (body.ignition_on != null && typeof body.ignition_on !== 'boolean')
    fail('ignition_on must be true or false.');
  return {
    fixAt: fixAt.toISOString(),
    position: {
      latitude: metric(body, 'latitude', -90, 90, true),
      longitude: metric(body, 'longitude', -180, 180, true),
      speed_kph: metric(body, 'speed_kph', 0, 400),
      ignition_on: body.ignition_on ?? null,
      heading_deg: metric(body, 'heading_deg', 0, 360),
      odometer_km: metric(body, 'odometer_km', 0, 10_000_000),
      battery_voltage: metric(body, 'battery_voltage', 0, 100),
      ...(body.external_voltage == null
        ? {}
        : { external_voltage: metric(body, 'external_voltage', 0, 100) }),
      ...(body.fuel_level_percent == null
        ? {}
        : {
            fuel_level_percent: metric(body, 'fuel_level_percent', 0, 100),
          }),
      ...(body.satellites == null ? {} : { satellites: metric(body, 'satellites', 0, 255) }),
      ...(body.fuel_used_litres_total == null
        ? {}
        : { fuel_used_litres_total: metric(body, 'fuel_used_litres_total', 0, 100_000_000) }),
    },
  };
}

function traccarPosition({ device, position }, expectedDevice) {
  if (device?.uniqueId !== expectedDevice)
    fail('The forwarded device does not match this tracker.', 403);
  if (typeof position?.valid !== 'boolean') fail('Invalid Traccar position.');
  if (!position.valid) return null;
  const { attributes } = position;
  const power = attributes?.power;
  const speed = metric(position, 'speed', 0, 400 / 1.852);
  const odometer = metric(attributes ?? {}, 'odometer', 0, 10_000_000_000);
  return {
    recorded_at: position.fixTime,
    latitude: position.latitude,
    longitude: position.longitude,
    speed_kph: speed === null ? null : speed * 1.852,
    heading_deg: position.course,
    ignition_on: attributes?.ignition,
    external_voltage: Number.isFinite(power) && power > 0 && power <= 100 ? power : null,
    odometer_km: odometer === null ? null : odometer / 1000,
  };
}

function engineReading(row, now) {
  if (!row.enabled) return null;
  const sample = row.gt06_imei
    ? row.gt06_health
    : row.position && { ...row.position, reported_at: row.fix_at };
  if (!sample?.reported_at || now - Date.parse(sample.reported_at) > engineSampleGapMs) return null;
  return {
    key_on: sample.ignition_on ?? null,
    external_voltage: sample.external_voltage ?? null,
    state: engineState(sample.ignition_on, sample.external_voltage, row.engine_detection),
    reported_at: sample.reported_at,
  };
}

function statusFor(row, now, engine) {
  if (!row.enabled) return 'Disabled';
  const cutoff = now - row.offline_after_minutes * 60_000;
  const directOnline = row.gt06_contact_at && new Date(row.gt06_contact_at).getTime() > cutoff;
  if (!row.fix_at) return directOnline ? 'Waiting for GPS fix' : 'Awaiting GPS';
  if (new Date(row.fix_at).getTime() <= cutoff)
    return directOnline ? 'GPS signal stale' : 'Offline';
  const { speed_kph, ignition_on } = row.position;
  if (speed_kph >= 5) return 'Moving';
  const keyOn = row.gt06_imei ? engine?.key_on : ignition_on;
  if (engine?.state === 'running' && speed_kph != null && now - Date.parse(row.fix_at) <= 120_000)
    return 'Possible idling';
  if (keyOn === false) return 'Parked';
  if (keyOn === true) return 'Key on';
  return 'Online';
}

export function createVehicleMonitoring({ pool, memory, now = Date.now, gt06Port = null }) {
  const trackers = (memory.vehicle_trackers ??= []);
  const history = new Map();
  const ignitionHistory = new Map();
  const alertHistory = new Map();
  const workZones = (memory.project_gps_work_zones ??= []);
  function remember(row, fix, receivedAt, source) {
    if (!fix) return;
    const project = memory.equipment.find((vehicle) => vehicle.id === row.equipment_id)?.project_id;
    if (!history.has(row.id)) history.set(row.id, new Map());
    const fixes = history.get(row.id);
    if (!fixes.has(fix.fixAt))
      fixes.set(fix.fixAt, {
        project_id: project,
        fix_at: fix.fixAt,
        received_at: receivedAt,
        position: fix.position,
        source,
      });
  }
  function rememberAlert(row, projectId, event) {
    if (!alertHistory.has(row.id)) alertHistory.set(row.id, new Map());
    const alerts = alertHistory.get(row.id);
    const key = JSON.stringify([event.event_at, event.source, event.kind]);
    if (!alerts.has(key)) alerts.set(key, { ...event, project_id: projectId });
  }

  function rememberSpeedAlert(row, fix, projectId) {
    const limit = row.speed_alert_kph;
    if (
      limit != null &&
      fix.position.speed_kph > limit &&
      (!row.fix_at ||
        Date.parse(fix.fixAt) - Date.parse(row.fix_at) > activityGapMs ||
        (row.position?.speed_kph ?? 0) <= limit)
    )
      rememberAlert(row, projectId, {
        event_at: fix.fixAt,
        kind: 'overspeed',
        source: 'speed_rule',
        position: fix.position,
        limit_kph: limit,
      });
  }
  const equipmentAllowed = (vehicle, user, scope) =>
    (scope === null || scope.has(vehicle.project_id)) &&
    (!['driver', 'equipment_operator'].includes(user.role) || vehicle.assigned_user_id === user.id);

  async function vehicles(db, scope) {
    return db
      ? (
          await db.query(
            `SELECT e.id,e.name,e.registration,e.ownership,e.project_id,e.assigned_user_id,e.active,e.meter_unit,
            CASE WHEN e.project_id IS NULL THEN 'Head Office' ELSE p.name END AS project_name
            FROM equipment e LEFT JOIN projects p ON p.id=e.project_id
           WHERE ($1::uuid[] IS NULL OR e.project_id=ANY($1) OR (e.project_id IS NULL AND array_position($1::uuid[], NULL) IS NOT NULL)) ORDER BY e.name`,
            [scope === null ? null : [...scope]],
          )
        ).rows
      : memory.equipment.map((vehicle) => ({
          ...vehicle,
          project_name:
            vehicle.project_id === null
              ? 'Head Office'
              : memory.projects.find((p) => p.id === vehicle.project_id)?.name,
        }));
  }

  async function workZonesForScope(scope, through) {
    if (pool)
      return (
        await pool.query(
          `SELECT w.project_id,w.effective_from::text,w.active,w.latitude,w.longitude,w.radius_m,
              p.name AS project_name FROM project_gps_work_zones w JOIN projects p ON p.id=w.project_id
       WHERE ($1::uuid[] IS NULL OR w.project_id=ANY($1)) AND w.effective_from <= $2
       ORDER BY w.effective_from DESC`,
          [scope === null ? null : [...scope], through],
        )
      ).rows;
    return workZones
      .filter(
        (row) => row.effective_from <= through && (scope === null || scope.has(row.project_id)),
      )
      .sort((a, b) => b.effective_from.localeCompare(a.effective_from))
      .map((row) => ({
        ...row,
        project_name: memory.projects.find((project) => project.id === row.project_id)?.name,
      }));
  }

  async function* activityEvents(id, scope, start, end, newestFirst = false) {
    const from = new Date(start - (newestFirst ? 0 : activityGapMs)).toISOString();
    const to = new Date(end + (newestFirst ? 1 : activityGapMs)).toISOString();
    if (!pool) {
      const events = [
        ...[...(history.get(id)?.values() || [])].map((row) => ({
          ...row,
          at: row.fix_at,
          kind: 0,
        })),
        ...(ignitionHistory.get(id)?.values() || []),
      ];
      yield* events
        .filter(
          (event) =>
            event.at >= from &&
            event.at < to &&
            (!newestFirst || event.source !== 'gt06') &&
            (scope === null || scope.has(event.project_id)),
        )
        .sort((a, b) => {
          const order = a.at.localeCompare(b.at) || a.kind - b.kind;
          return newestFirst ? -order : order;
        });
      return;
    }
    const limit = newestFirst ? 128 : 4000;
    const compare = newestFirst ? '<' : '>';
    const order = newestFirst ? 'DESC' : 'ASC';
    const projects = scope === null ? null : [...scope];
    let cursor = newestFirst ? to : from;
    let kind = newestFirst ? 2 : -1;
    for (;;) {
      const { rows } = await pool.query(
        `SELECT at, kind, project_id, position, source, received_at, ignition_on, external_voltage FROM (
          (SELECT fix_at AS at, 0 AS kind, project_id, position, source, received_at,
            NULL::boolean AS ignition_on, NULL::double precision AS external_voltage
          FROM vehicle_position_history
          WHERE tracker_id=$1 AND fix_at >= $2 AND fix_at < $3
            AND fix_at ${compare}= $4
            AND (fix_at, 0) ${compare} ($4::timestamptz, $5::int)
            AND ($6::uuid[] IS NULL OR project_id=ANY($6) OR (project_id IS NULL AND array_position($6::uuid[], NULL) IS NOT NULL))
            ${newestFirst ? "AND source <> 'gt06'" : ''}
          ORDER BY fix_at ${order} LIMIT $7)
          UNION ALL
          (SELECT recorded_at, 1, project_id, NULL::jsonb, NULL::text, NULL::timestamptz,
            ignition_on, external_voltage
          FROM vehicle_ignition_history
          WHERE tracker_id=$1 AND recorded_at >= $2 AND recorded_at < $3
            AND recorded_at ${compare}= $4
            AND (recorded_at, 1) ${compare} ($4::timestamptz, $5::int)
            AND ($6::uuid[] IS NULL OR project_id=ANY($6) OR (project_id IS NULL AND array_position($6::uuid[], NULL) IS NOT NULL))
          ORDER BY recorded_at ${order} LIMIT $7)
        ) events ORDER BY at ${order}, kind ${order} LIMIT $7`,
        [id, from, to, cursor, kind, projects, limit],
      );
      yield* rows;
      if (rows.length < limit) return;
      cursor = rows.at(-1).at;
      kind = rows.at(-1).kind;
    }
  }

  async function list(user, scope, setup) {
    const canManage = can(user, managePermission);
    if (!canRead(user)) fail('Vehicle monitoring access denied.', 403);
    const equipment = (await vehicles(pool, scope)).filter((vehicle) =>
      equipmentAllowed(vehicle, user, scope),
    );
    const ids = equipment.map((vehicle) => vehicle.id);
    const rows = pool
      ? (
          await pool.query(
            `SELECT id,equipment_id,device_reference,enabled,offline_after_minutes,position,fix_at,received_at,gt06_imei,gt06_contact_at,gt06_health,speed_alert_kph,gt06_alarm_types,engine_detection
           FROM vehicle_trackers WHERE equipment_id=ANY($1::uuid[])`,
            [ids],
          )
        ).rows
      : trackers.filter((row) => ids.includes(row.equipment_id));
    const byEquipment = new Map(rows.map((row) => [row.equipment_id, row]));
    const timestamp = now();
    const readings = new Map(rows.map((row) => [row.id, engineReading(row, timestamp)]));
    const [distance, runs] = setup
      ? await Promise.all([
          todayDistance(rows, scope, timestamp),
          Promise.all(
            rows
              .filter((row) => row.engine_detection)
              .map(async (row) => {
                const reading = readings.get(row.id);
                const run = await latestEngineRun(
                  activityEvents(
                    row.id,
                    scope,
                    timestamp - recentEngineRunDays * dayMs,
                    timestamp,
                    true,
                  ),
                  row.engine_detection,
                  reading?.state === 'running' ? reading.reported_at : null,
                );
                return [row.id, run];
              }),
          ).then((entries) => new Map(entries)),
        ])
      : [null, null];
    return {
      can_manage: canManage,
      can_report_insurance: canReportInsurance(user),
      gt06_port: gt06Port,
      vehicles: equipment
        .filter((vehicle) => byEquipment.has(vehicle.id))
        .map((vehicle) => {
          const {
            id,
            device_reference,
            enabled,
            offline_after_minutes,
            position,
            fix_at,
            received_at,
            gt06_imei,
            gt06_contact_at,
            gt06_health,
            speed_alert_kph,
            gt06_alarm_types,
            engine_detection,
          } = byEquipment.get(vehicle.id);
          const engine = vehicle.active === false ? null : readings.get(id);
          return {
            id,
            equipment_id: vehicle.id,
            name: vehicle.name,
            registration: vehicle.registration,
            ownership: vehicle.ownership,
            project_id: vehicle.project_id,
            project_name: vehicle.project_name,
            meter_unit: vehicle.meter_unit || 'Hours',
            device_reference,
            enabled,
            offline_after_minutes,
            position,
            fix_at,
            received_at,
            gt06_direct: Boolean(gt06_imei),
            gt06_contact_at: gt06_contact_at ?? null,
            tracker_health: gt06_health ?? null,
            engine_reading: engine,
            engine_detection: engine_detection ?? null,
            ...(runs ? { engine_run: runs.get(id) ?? null } : {}),
            ...(distance ? { today_distance_km: distance.get(id) ?? null } : {}),
            ...(setup && canManage
              ? {
                  gt06_imei,
                  speed_alert_kph: speed_alert_kph ?? null,
                  gt06_alarm_types: gt06_alarm_types ?? [],
                }
              : {}),
            status:
              vehicle.active === false
                ? 'Vehicle inactive'
                : statusFor(byEquipment.get(vehicle.id), timestamp, engine),
          };
        }),
      equipment:
        setup && canManage
          ? equipment
              .filter((vehicle) => vehicle.active !== false && !byEquipment.has(vehicle.id))
              .map(({ id, name, registration, project_name }) => ({
                id,
                name,
                registration,
                project_name,
              }))
          : [],
    };
  }

  async function todayDistance(rows, scope, timestamp) {
    const start = nepalDayStart(timestamp);
    const from = new Date(start - activityGapMs).toISOString();
    const to = new Date(timestamp).toISOString();
    const ids = rows.filter((row) => +new Date(row.fix_at) > start).map((row) => row.id);
    const result = new Map();
    const previous = new Map();
    function addPoint(id, row) {
      const last = previous.get(id);
      const next = { time: +new Date(row.fix_at), point: row.position, project: row.project_id };
      const segment = gpsSegment(last, next);
      if (segment && next.time > start) {
        const share = (next.time - Math.max(start, last.time)) / (next.time - last.time);
        result.set(id, (result.get(id) ?? 0) + segment.distance_km * share);
      }
      previous.set(id, next);
    }

    if (!pool) {
      for (const id of ids) {
        const points = [...(history.get(id)?.values() || [])]
          .filter(
            (row) =>
              row.fix_at >= from &&
              row.fix_at <= to &&
              (scope === null || scope.has(row.project_id)),
          )
          .sort((a, b) => a.fix_at.localeCompare(b.fix_at));
        for (const row of points) addPoint(id, row);
      }
    } else if (ids.length) {
      const projects = scope === null ? null : [...scope];
      const limit = 4000;
      let afterId = null;
      let afterTime = from;
      for (;;) {
        const { rows: points } = await pool.query(
          `SELECT tracker_id, fix_at, project_id, position FROM vehicle_position_history
           WHERE tracker_id=ANY($1::uuid[]) AND fix_at >= $2 AND fix_at <= $3
             AND ($4::uuid[] IS NULL OR project_id=ANY($4) OR (project_id IS NULL AND array_position($4::uuid[], NULL) IS NOT NULL))
             AND ($5::uuid IS NULL OR (tracker_id, fix_at) > ($5, $6::timestamptz))
           ORDER BY tracker_id, fix_at LIMIT $7`,
          [ids, from, to, projects, afterId, afterTime, limit],
        );
        for (const row of points) addPoint(row.tracker_id, row);
        if (points.length < limit) break;
        afterId = points.at(-1).tracker_id;
        afterTime = points.at(-1).fix_at;
      }
    }
    return result;
  }

  async function configure({ user, scope, id, body }) {
    if (!can(user, managePermission)) fail('GPS tracker management access denied.', 403);
    if (!id && !uuid.test(body.equipment_id || '')) fail('Choose a vehicle.');
    const db = pool ? await pool.connect() : null;
    try {
      if (db) await db.query('BEGIN');
      const current =
        id &&
        (db
          ? (
              await db.query(
                'SELECT id,equipment_id,gt06_imei FROM vehicle_trackers WHERE id=$1 FOR UPDATE',
                [id],
              )
            ).rows[0]
          : trackers.find((row) => row.id === id));
      if (id && !current) fail('GPS tracker not found.', 404);
      const equipmentId = current ? current.equipment_id : body.equipment_id;
      const vehicle = (await vehicles(db, scope)).find((row) => row.id === equipmentId);
      if (!vehicle || !equipmentAllowed(vehicle, user, scope)) fail('Vehicle not found.', 404);
      if (vehicle.active === false && body.action !== 'disable')
        fail('This vehicle is inactive.', 409);
      let result;
      let action;
      if (!id) {
        const deviceReference =
          typeof body.device_reference === 'string' ? body.device_reference.trim() : '';
        if (!deviceReference || deviceReference.length > 120 || deviceReference.includes('\0'))
          fail('Enter a tracker serial number or device reference up to 120 characters.');
        const timeout = body.offline_after_minutes ?? 10;
        if (!Number.isInteger(timeout) || timeout < 2 || timeout > 1440)
          fail('Offline timeout must be 2–1440 minutes.');
        const credentials = tokenPair();
        id = randomUUID();
        if (db)
          await db.query(
            `INSERT INTO vehicle_trackers(id,equipment_id,device_reference,token_hash,
            offline_after_minutes,created_by) VALUES ($1,$2,$3,$4,$5,$6)`,
            [id, vehicle.id, deviceReference, credentials.tokenHash, timeout, user.id],
          );
        else {
          if (
            trackers.some(
              (row) =>
                row.equipment_id === vehicle.id ||
                row.device_reference.toLowerCase() === deviceReference.toLowerCase(),
            )
          )
            fail('A tracker already uses that vehicle or device reference.', 409);
          trackers.push({
            id,
            equipment_id: vehicle.id,
            device_reference: deviceReference,
            token_hash: credentials.tokenHash,
            enabled: true,
            offline_after_minutes: timeout,
            position: null,
            fix_at: null,
            received_at: null,
          });
        }
        result = { id, token: credentials.token };
        action = 'register_vehicle_tracker';
      } else if (body.action === 'gt06') {
        const imei =
          body.imei === null ? null : typeof body.imei === 'string' ? body.imei.trim() : '';
        if (imei !== null && !/^\d{15}$/.test(imei))
          fail('Enter the 15-digit IMEI printed on the GPS tracker.');
        if (db)
          await db.query(
            `UPDATE vehicle_trackers SET gt06_contact_at=CASE WHEN gt06_imei IS DISTINCT FROM $2
             THEN NULL ELSE gt06_contact_at END,
             gt06_health=CASE WHEN gt06_imei IS DISTINCT FROM $2 THEN NULL ELSE gt06_health END,
             gt06_alarm_types=CASE WHEN gt06_imei IS DISTINCT FROM $2 THEN '{}' ELSE gt06_alarm_types END,
             gt06_imei=$2 WHERE id=$1`,
            [id, imei],
          );
        else {
          if (imei && trackers.some((row) => row.id !== id && row.gt06_imei === imei))
            fail('This IMEI is already linked to another vehicle.', 409);
          if (current.gt06_imei !== imei) {
            current.gt06_contact_at = null;
            current.gt06_health = null;
            current.gt06_alarm_types = [];
          }
          current.gt06_imei = imei;
        }
        result = { id, gt06_direct: Boolean(imei) };
        action = imei ? 'enable_direct_gt06' : 'remove_direct_gt06';
      } else if (body.action === 'alerts') {
        const { offline_after_minutes, speed_alert_kph, gt06_alarm_types } = body;
        if (
          !Number.isInteger(offline_after_minutes) ||
          offline_after_minutes < 2 ||
          offline_after_minutes > 1440
        )
          fail('Offline timeout must be 2–1440 minutes.');
        if (
          speed_alert_kph !== null &&
          (!Number.isInteger(speed_alert_kph) || speed_alert_kph < 1 || speed_alert_kph > 400)
        )
          fail('Enter a speed limit from 1 to 400 km/h, or leave it blank.');
        if (
          !Array.isArray(gt06_alarm_types) ||
          gt06_alarm_types.length > Object.keys(trackerAlarmLabels).length ||
          gt06_alarm_types.some(
            (kind) => typeof kind !== 'string' || !Object.hasOwn(trackerAlarmLabels, kind),
          )
        )
          fail('Choose supported tracker alarms.');
        if (gt06_alarm_types.length && !current.gt06_imei)
          fail('Connect a direct GT06 tracker first.');
        const types = [...new Set(gt06_alarm_types)];
        if (db)
          await db.query(
            `UPDATE vehicle_trackers SET offline_after_minutes=$2,speed_alert_kph=$3,gt06_alarm_types=$4
             WHERE id=$1`,
            [id, offline_after_minutes, speed_alert_kph, types],
          );
        else
          Object.assign(current, {
            offline_after_minutes,
            speed_alert_kph,
            gt06_alarm_types: types,
          });
        result = { id };
        action = 'configure_vehicle_gps_alerts';
      } else if (body.action === 'engine-detection') {
        let settings = null;
        if (body.enabled === true) {
          const keyOnly = metric(body, 'key_only_max_volts', 1, 100, true);
          const running = metric(body, 'running_min_volts', 1, 100, true);
          if (running <= keyOnly)
            fail('Engine-running voltage must be above the key-only voltage.');
          settings = { key_only_max_volts: keyOnly, running_min_volts: running };
        } else if (body.enabled !== false) fail('Choose whether to enable voltage detection.');
        if (db)
          await db.query('UPDATE vehicle_trackers SET engine_detection=$2 WHERE id=$1', [
            id,
            settings,
          ]);
        else current.engine_detection = settings;
        result = { id, engine_detection: settings };
        action = 'configure_vehicle_engine_detection';
      } else if (body.action === 'rotate') {
        const credentials = tokenPair();
        if (db)
          await db.query('UPDATE vehicle_trackers SET token_hash=$2,enabled=true WHERE id=$1', [
            id,
            credentials.tokenHash,
          ]);
        else Object.assign(current, { token_hash: credentials.tokenHash, enabled: true });
        result = { id, token: credentials.token };
        action = 'rotate_vehicle_tracker_token';
      } else if (body.action === 'disable') {
        if (db) await db.query('UPDATE vehicle_trackers SET enabled=false WHERE id=$1', [id]);
        else current.enabled = false;
        result = { id, enabled: false };
        action = 'disable_vehicle_tracker';
      } else fail('Unsupported GPS tracker action.');
      if (db) {
        await db.query(
          'INSERT INTO audit_log(user_id,action,entity,entity_id) VALUES($1,$2,$3,$4)',
          [user.id, action, 'vehicle_trackers', id],
        );
        await db.query('COMMIT');
      }
      return result;
    } catch (error) {
      if (db) await db.query('ROLLBACK');
      if (error.code === '23505')
        fail(
          body.action === 'gt06'
            ? 'This IMEI is already linked to another vehicle.'
            : 'A tracker already uses that vehicle or device reference.',
          409,
        );
      throw error;
    } finally {
      db?.release();
    }
  }

  async function authenticate(id, authorization) {
    const token = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(authorization || '')?.[1];
    if (!uuid.test(id) || !token) fail('Invalid GPS device credentials.', 401);
    const row = pool
      ? (
          await pool.query(
            `SELECT t.token_hash,t.enabled,t.fix_at,t.device_reference FROM vehicle_trackers t
          JOIN equipment e ON e.id=t.equipment_id WHERE t.id=$1 AND e.active`,
            [id],
          )
        ).rows[0]
      : trackers.find(
          (tracker) =>
            tracker.id === id &&
            memory.equipment.some(
              (vehicle) => vehicle.id === tracker.equipment_id && vehicle.active !== false,
            ),
        );
    const digest = hashToken(token);
    if (!row?.enabled || !timingSafeEqual(digest, Buffer.from(row.token_hash, 'hex')))
      fail('Invalid GPS device credentials.', 401);
    return row;
  }

  return {
    list,
    configure,
    async configureWorkZone(user, scope, projectId, body) {
      if (!canSetWorkZone(user)) fail('Work zone management access denied.', 403);
      if (!uuid.test(projectId) || (scope !== null && !scope.has(projectId)))
        fail('Project not found.', 404);
      const project = pool
        ? (await pool.query('SELECT id FROM projects WHERE id=$1', [projectId])).rows[0]
        : memory.projects.find((row) => row.id === projectId);
      if (!project) fail('Project not found.', 404);
      rangeDay(body.effective_from);
      if (typeof body.active !== 'boolean') fail('Choose whether the work zone is active.');
      const latitude = body.active ? metric(body, 'latitude', -90, 90, true) : null;
      const longitude = body.active ? metric(body, 'longitude', -180, 180, true) : null;
      const radius = body.active ? metric(body, 'radius_m', 1, 20000000, true) : null;
      if (radius != null && !Number.isInteger(radius)) fail('Enter the radius in whole metres.');
      const values = [projectId, body.effective_from, body.active, latitude, longitude, radius];
      if (pool)
        await pool.query(
          `WITH saved AS (
           INSERT INTO project_gps_work_zones(project_id,effective_from,active,latitude,longitude,radius_m,updated_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7)
           ON CONFLICT (project_id,effective_from) DO UPDATE
           SET active=EXCLUDED.active, latitude=EXCLUDED.latitude, longitude=EXCLUDED.longitude,
             radius_m=EXCLUDED.radius_m, updated_by=EXCLUDED.updated_by, updated_at=now()
           RETURNING project_id
         ) INSERT INTO audit_log(user_id,action,entity,entity_id)
           SELECT $7,'set_gps_work_zone','projects',project_id FROM saved`,
          [...values, user.id],
        );
      else {
        const existing = workZones.find(
          (row) => row.project_id === projectId && row.effective_from === body.effective_from,
        );
        const zone = {
          project_id: projectId,
          effective_from: body.effective_from,
          active: body.active,
          latitude,
          longitude,
          radius_m: radius,
        };
        if (existing) Object.assign(existing, zone);
        else workZones.push(zone);
      }
      return { ok: true };
    },
    async vehicleHistory(user, scope, id, params, fuelRecords) {
      const { vehicles } = await list(user, scope, false);
      const vehicle = vehicles.find((row) => row.id === id);
      if (!vehicle) fail('Vehicle not found.', 404);
      const view = params.get('view');
      const from = params.get('from');
      const to = params.get('to');
      const days = (rangeDay(to) - rangeDay(from)) / dayMs;
      if (days < 0 || days > 30) fail('Choose a date range of up to 31 days.');
      const fullDay = view === 'day-route';
      if (fullDay && days !== 0) fail('Choose one date for the full day map.');
      if (view === 'fuel') return fuelRecords(user, scope, vehicle.equipment_id, from, to);
      const start = from + 'T00:00:00+05:45';
      const end = new Date(Date.parse(to + 'T00:00:00+05:45') + dayMs).toISOString();
      if (view === 'alerts') {
        const startIso = new Date(start).toISOString();
        const alerts = pool
          ? (
              await pool.query(
                `SELECT event_at,kind,source,position,limit_kph FROM vehicle_gps_alerts
                 WHERE tracker_id=$1 AND event_at >= $2 AND event_at < $3
                   AND ($4::uuid[] IS NULL OR project_id=ANY($4) OR (project_id IS NULL AND array_position($4::uuid[], NULL) IS NOT NULL))
                 ORDER BY event_at DESC,source,kind LIMIT $5`,
                [id, startIso, end, scope === null ? null : [...scope], gpsAlertLimit + 1],
              )
            ).rows
          : [...(alertHistory.get(id)?.values() || [])]
              .filter(
                (event) =>
                  event.event_at >= startIso &&
                  event.event_at < end &&
                  (scope === null || scope.has(event.project_id)),
              )
              .sort(
                (a, b) =>
                  b.event_at.localeCompare(a.event_at) ||
                  a.source.localeCompare(b.source) ||
                  a.kind.localeCompare(b.kind),
              )
              .map(({ project_id, ...event }) => event);
        return { alerts: alerts.slice(0, gpsAlertLimit), has_more: alerts.length > gpsAlertLimit };
      }
      if (view === 'work-suggestions') {
        if (vehicle.meter_unit !== 'Hours')
          fail('Work suggestions are available for hour-meter equipment.');
        const timestamp = now();
        const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kathmandu' }).format(
          timestamp,
        );
        const zones = await workZonesForScope(scope, to > today ? to : today);
        const zone = workZoneFor(zones, vehicle.project_id, timestamp) ?? null;
        const fromTime = Date.parse(start);
        const untilTime = Math.min(Date.parse(end), timestamp);
        const suggestions =
          untilTime > fromTime && zones.some((item) => item.active)
            ? await equipmentWorkSuggestions(
                activityEvents(id, scope, fromTime, untilTime),
                zones,
                fromTime,
                untilTime,
                vehicle.engine_detection,
              )
            : [];
        return {
          zone,
          can_set_zone: Boolean(vehicle.project_id) && canSetWorkZone(user),
          suggestions,
          uses_voltage: Boolean(vehicle.engine_detection),
        };
      }
      if (view === 'activity') {
        const fuel = await fuelRecords(user, scope, vehicle.equipment_id, from, to);
        return summarizeVehicleActivity(
          activityEvents(id, scope, Date.parse(start), Date.parse(end)),
          fuel,
          Date.parse(start),
          Date.parse(end),
          vehicle.engine_detection,
        );
      }
      const before = fullDay ? end : params.get('before') || end;
      if (
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(before) ||
        !Number.isFinite(Date.parse(before)) ||
        Date.parse(before) < Date.parse(start) ||
        new Date(before).toISOString() !== before
      )
        fail('Invalid GPS history cursor.');
      if (view === 'journeys')
        return vehicleJourneys(
          activityEvents(id, scope, Date.parse(start), Date.parse(end)),
          Date.parse(start),
          Date.parse(end),
          before,
          20,
        );
      const limit = fullDay ? null : historyPageSize + 1;
      const records = pool
        ? (
            await pool.query(
              `SELECT fix_at, received_at, position, source FROM vehicle_position_history
           WHERE tracker_id=$1 AND fix_at >= $2 AND fix_at < $3 AND fix_at < $4
             AND ($5::uuid[] IS NULL OR project_id=ANY($5) OR (project_id IS NULL AND array_position($5::uuid[], NULL) IS NOT NULL))
           ORDER BY fix_at DESC LIMIT $6`,
              [id, start, end, before, scope === null ? null : [...scope], limit],
            )
          ).rows
        : [...(history.get(id)?.values() || [])]
            .filter(
              (row) =>
                +new Date(row.fix_at) >= Date.parse(start) &&
                row.fix_at < end &&
                row.fix_at < before &&
                (scope === null || scope.has(row.project_id)),
            )
            .sort((a, b) => b.fix_at.localeCompare(a.fix_at))
            .slice(0, limit ?? undefined)
            .map(({ project_id, ...row }) => row);
      if (fullDay)
        return {
          points: records.map(({ fix_at, position: { latitude, longitude, speed_kph } }) => ({
            fix_at,
            position: { latitude, longitude, speed_kph },
          })),
        };
      const points = records.slice(0, historyPageSize);
      return {
        points,
        next:
          records.length > historyPageSize ? new Date(points.at(-1).fix_at).toISOString() : null,
      };
    },
    async recordGt06(imei, report, ignition = null, health = null, alarm = null) {
      const receivedAt = new Date(now());
      let fix;
      if (report) {
        try {
          fix = positionFrom(report, receivedAt);
        } catch (error) {
          if (error.status !== 400) throw error;
        }
      }
      const contactedAt = receivedAt.toISOString();
      const volts = health?.external_voltage;
      const externalVoltage = Number.isFinite(volts) && volts >= 0 && volts <= 100 ? volts : null;
      const healthReading =
        ignition !== null || health
          ? {
              ...health,
              ...(volts !== undefined && { external_voltage: externalVoltage }),
              ignition_on: ignition,
              reported_at: contactedAt,
            }
          : null;
      const alarmAt = alarm && Date.parse(alarm.recorded_at);
      const validAlarm =
        alarm &&
        Number.isFinite(alarmAt) &&
        alarmAt <= +receivedAt + 5 * 60_000 &&
        Object.hasOwn(trackerAlarmLabels, alarm.kind);
      const eventAt = validAlarm ? new Date(alarmAt).toISOString() : null;
      if (pool) {
        const result = await pool.query(
          `WITH matched AS (
             SELECT t.id,e.project_id,t.fix_at AS previous_fix,t.position AS previous_position
             FROM vehicle_trackers t JOIN equipment e ON e.id=t.equipment_id
             WHERE t.gt06_imei=$1 AND t.enabled AND e.active FOR UPDATE OF t
           ), contacted AS (UPDATE vehicle_trackers t SET gt06_contact_at=GREATEST(t.gt06_contact_at, $2::timestamptz),
             gt06_health=CASE WHEN $6::jsonb IS NOT NULL AND
               (t.gt06_health IS NULL OR (t.gt06_health->>'reported_at')::timestamptz <= $2)
               THEN $6 ELSE t.gt06_health END,
             position=CASE WHEN $4::timestamptz IS NOT NULL AND (t.fix_at IS NULL OR t.fix_at < $4)
               THEN $3::jsonb WHEN $5::boolean IS NOT NULL AND t.position IS NOT NULL
               THEN jsonb_set(t.position, '{ignition_on}', to_jsonb($5::boolean)) ELSE t.position END,
             fix_at=GREATEST(t.fix_at, $4::timestamptz),
             received_at=CASE WHEN $4::timestamptz IS NOT NULL AND (t.fix_at IS NULL OR t.fix_at < $4)
               THEN $2 ELSE t.received_at END
           FROM matched WHERE t.id=matched.id
           RETURNING t.id,matched.project_id,matched.previous_fix,matched.previous_position,
             t.speed_alert_kph,t.gt06_alarm_types), advanced AS (
             SELECT * FROM contacted WHERE $4::timestamptz IS NOT NULL
               AND (previous_fix IS NULL OR previous_fix < $4)
           ), speed_alert AS (${insertSpeedAlert}), tracker_alarm AS (
             INSERT INTO vehicle_gps_alerts(tracker_id,project_id,event_at,kind,source,position)
             SELECT id,project_id,$7,$8,'wanway_s20',$3 FROM contacted
             WHERE $7::timestamptz IS NOT NULL AND $8=ANY(gt06_alarm_types)
             ON CONFLICT DO NOTHING
           ), saved AS (
             INSERT INTO vehicle_position_history(tracker_id, project_id, fix_at, received_at, position, source)
             SELECT id, project_id, $4, $2, $3, 'gt06' FROM contacted WHERE $4 IS NOT NULL
             ON CONFLICT (tracker_id, fix_at) DO NOTHING
           ), ignition_sample AS (
             INSERT INTO vehicle_ignition_history(tracker_id, project_id, recorded_at, ignition_on, external_voltage)
             SELECT id, project_id, $2, $5, $9 FROM contacted WHERE $5 IS NOT NULL
             ON CONFLICT (tracker_id, recorded_at) DO NOTHING
           ) SELECT EXISTS (SELECT 1 FROM contacted) AS matched`,
          [
            imei,
            contactedAt,
            fix ? JSON.stringify(fix.position) : null,
            fix?.fixAt ?? null,
            ignition,
            healthReading ? JSON.stringify(healthReading) : null,
            eventAt,
            validAlarm ? alarm.kind : null,
            externalVoltage,
          ],
        );
        return result.rows[0].matched;
      }
      const row = trackers.find(
        (tracker) =>
          tracker.gt06_imei === imei &&
          tracker.enabled &&
          memory.equipment.some(
            (vehicle) => vehicle.id === tracker.equipment_id && vehicle.active !== false,
          ),
      );
      if (!row) return false;
      const project = memory.equipment.find(
        (vehicle) => vehicle.id === row.equipment_id,
      )?.project_id;
      row.gt06_contact_at = contactedAt;
      if (healthReading && (!row.gt06_health || row.gt06_health.reported_at <= contactedAt))
        row.gt06_health = healthReading;
      remember(row, fix, contactedAt, 'gt06');
      if (validAlarm && row.gt06_alarm_types?.includes(alarm.kind))
        rememberAlert(row, project, {
          event_at: eventAt,
          kind: alarm.kind,
          source: 'wanway_s20',
          position: fix?.position ?? null,
          limit_kph: null,
        });
      if (ignition !== null) {
        if (!ignitionHistory.has(row.id)) ignitionHistory.set(row.id, new Map());
        ignitionHistory.get(row.id).set(contactedAt, {
          at: contactedAt,
          kind: 1,
          project_id: project,
          ignition_on: ignition,
          external_voltage: externalVoltage,
        });
      }
      if (fix && (!row.fix_at || row.fix_at < fix.fixAt)) {
        rememberSpeedAlert(row, fix, project);
        Object.assign(row, { position: fix.position, fix_at: fix.fixAt, received_at: contactedAt });
      } else if (ignition !== null && row.position)
        row.position = { ...row.position, ignition_on: ignition };
      return true;
    },
    async ingest(id, authorization, body, format = 'nirman') {
      const row = await authenticate(id, authorization);
      if (!['nirman', 'traccar'].includes(format)) fail('Unknown GPS telemetry format.');
      const report = format === 'traccar' ? traccarPosition(body, row.device_reference) : body;
      if (!report) return { accepted: false };
      const receivedAt = new Date(now());
      const { fixAt, position } = positionFrom(report, receivedAt);
      if (!pool) {
        remember(row, { fixAt, position }, receivedAt.toISOString(), format);
        if (row.fix_at && row.fix_at >= fixAt) return { accepted: false };
        const project = memory.equipment.find(
          (vehicle) => vehicle.id === row.equipment_id,
        )?.project_id;
        rememberSpeedAlert(row, { fixAt, position }, project);
        Object.assign(row, { position, fix_at: fixAt, received_at: receivedAt.toISOString() });
        return { accepted: true };
      }
      const result = await pool.query(
        `WITH matched AS (
          SELECT t.id,e.project_id,t.fix_at AS previous_fix,t.position AS previous_position
          FROM vehicle_trackers t JOIN equipment e ON e.id=t.equipment_id
          WHERE t.id=$1 AND t.token_hash=$2 AND t.enabled AND e.active FOR UPDATE OF t
        ), advanced AS (
          UPDATE vehicle_trackers t SET position=$3,fix_at=$4,received_at=$5
          FROM matched WHERE t.id=matched.id AND (t.fix_at IS NULL OR t.fix_at < $4)
          RETURNING t.id,matched.project_id,matched.previous_fix,matched.previous_position,t.speed_alert_kph
        ), speed_alert AS (${insertSpeedAlert}), saved AS (
          INSERT INTO vehicle_position_history(tracker_id, project_id, fix_at, received_at, position, source)
          SELECT id, project_id, $4, $5, $3, $6 FROM matched
          ON CONFLICT (tracker_id, fix_at) DO NOTHING
        ) SELECT EXISTS (SELECT 1 FROM matched) AS matched, EXISTS (SELECT 1 FROM advanced) AS advanced`,
        [id, row.token_hash, JSON.stringify(position), fixAt, receivedAt.toISOString(), format],
      );
      if (!result.rows[0].matched) await authenticate(id, authorization);
      return { accepted: result.rows[0].advanced };
    },
  };
}
