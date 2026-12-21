import { createHash, randomUUID } from 'node:crypto';
import { can } from './access.js';
const fail = (message, status = 400) => {
  throw Object.assign(Error(message), { status });
};
const date = (v) =>
  typeof v === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  Number.isFinite(Date.parse(v)) &&
  new Date(v).toISOString().slice(0, 10) === v;
export const regionDefaults = {
  time_zone: 'Asia/Kathmandu',
  locale: 'en-IN',
  currency: 'NPR',
  exchange_rate: 1,
  rate_date: '',
  calendar: 'all',
  holidays: [],
  units: 'metric',
  cadence_days: 7,
  documents: '',
};
export function regionSettings(input) {
  const s = { ...regionDefaults, ...input };
  try {
    new Intl.DateTimeFormat(s.locale, { timeZone: s.time_zone }).format();
  } catch {
    fail('Invalid locale or time zone');
  }
  if (
    !Intl.supportedValuesOf('currency').includes(s.currency) ||
    !(Number(s.exchange_rate) > 0) ||
    !Number.isFinite(Number(s.exchange_rate)) ||
    (s.currency !== 'NPR' && !date(s.rate_date))
  )
    fail('Supply a currency and dated positive exchange rate');
  if (
    !['all', 'sat', 'sat_sun'].includes(s.calendar) ||
    !['metric', 'US customary'].includes(s.units) ||
    !Number.isInteger(+s.cadence_days) ||
    +s.cadence_days < 1 ||
    +s.cadence_days > 90
  )
    fail('Invalid project calendar or reporting cadence');
  if (
    !Array.isArray(s.holidays) ||
    s.holidays.length > 366 ||
    !s.holidays.every(date) ||
    typeof s.documents !== 'string' ||
    s.documents.length > 2000
  )
    fail('Invalid holidays or document requirements');
  return Object.fromEntries(
    Object.keys(regionDefaults).map((k) => [
      k,
      k === 'exchange_rate' ? (s.currency === 'NPR' ? 1 : Number(s.exchange_rate)) : s[k],
    ]),
  );
}
export function createPlanning(pool) {
  return async ({ action, method, user, scope, body, query }) => {
    const authorized = can(user, 'manage:timeline') || can(user, 'create:projects');
    if (!authorized || !pool)
      fail('Project planning requires project management access and PostgreSQL', 403);
    const ids = scope ? [...scope] : null,
      allowed = (id) => !scope || scope.has(id);
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      let result;
      if (method === 'GET' && action === 'planning') {
        const from = query.get('from') || new Date().toISOString().slice(0, 10);
        if (!date(from)) fail('Invalid planning date');
        const window = [ids, from],
          restrict = '($1::uuid[] IS NULL OR project_id=ANY($1))';
        const assets = (
          await db.query(
            "SELECT id,project_id,name,'Equipment' AS type,status FROM equipment WHERE " +
              restrict +
              " UNION ALL SELECT id,project_id,name,'Staff','' FROM staff WHERE " +
              restrict,
            [ids],
          )
        ).rows;
        const bookings = (
          await db.query(
            'SELECT id,project_id,resource_type,resource_id,starts_on,ends_on,travel_days,purpose FROM resource_reservations WHERE cancelled_at IS NULL AND ' +
              restrict +
              ' AND starts_on-travel_days< $2::date+14 AND ends_on >= $2::date ORDER BY starts_on',
            window,
          )
        ).rows;
        const requests = (
          await db.query(
            "SELECT id,project_id,equipment_id,required_from,required_to,machine_type,work_description,status FROM equipment_requests WHERE status IN ('Approved','Pending') AND " +
              restrict +
              ' AND required_from<$2::date+14 AND required_to>=$2::date ORDER BY required_from',
            window,
          )
        ).rows;
        result = { assets, bookings, requests };
      } else {
        if (method !== 'POST' || !allowed(body.project_id)) fail('Project unavailable', 404);
        const target = (
          await db.query('SELECT id,review_settings FROM projects WHERE id=$1 FOR UPDATE', [
            body.project_id,
          ])
        ).rows[0];
        if (!target) fail('Project unavailable', 404);
        if (action === 'region') {
          if (!can(user, 'create:projects')) fail('Project configuration access required', 403);
          const settings = regionSettings(body.settings);
          await db.query('UPDATE projects SET review_settings=$2 WHERE id=$1', [
            target.id,
            settings,
          ]);
          result = settings;
        } else if (action === 'template-preview' || action === 'template-apply') {
          if (
            !can(user, 'manage:boq') ||
            !can(user, 'create:projects') ||
            target.id === body.source_id ||
            !allowed(body.source_id)
          )
            fail('Choose another accessible template project', 403);
          const source = (
            await db.query('SELECT review_settings FROM projects WHERE id=$1', [body.source_id])
          ).rows[0];
          if (!source) fail('Template unavailable', 404);
          if (
            (await db.query('SELECT 1 FROM cost_codes WHERE project_id=$1 LIMIT 1', [target.id]))
              .rowCount
          )
            fail('Apply templates to projects with an empty work breakdown', 409);
          const packages = (
            await db.query(
              'SELECT code,name,parent_code,progress_weight FROM cost_codes WHERE active AND project_id=$1 ORDER BY code',
              [body.source_id],
            )
          ).rows;
          const workflows = (
            await db.query(
              'SELECT name,entity_type,min_amount,max_amount,steps FROM approval_workflows WHERE active AND project_id=$1 ORDER BY id',
              [body.source_id],
            )
          ).rows;
          if (workflows.length && user.role !== 'director')
            fail('Director access required to copy approval definitions', 403);
          const template = {
            packages,
            workflows,
            settings: regionSettings(source.review_settings),
          };
          const hash = createHash('sha256')
            .update(JSON.stringify([target.id, body.source_id, template]))
            .digest('hex');
          if (action === 'template-apply') {
            if (body.hash !== hash) fail('Template changed. Preview again.', 409);
            if (target.review_settings?.template_source) fail('Template already applied', 409);
            for (const p of packages)
              await db.query(
                'INSERT INTO cost_codes(id,project_id,code,name,parent_code,progress_weight,created_by,created_by_name) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
                [
                  randomUUID(),
                  target.id,
                  p.code,
                  p.name,
                  p.parent_code,
                  p.progress_weight,
                  user.id,
                  user.name,
                ],
              );
            for (const w of workflows)
              await db.query(
                'INSERT INTO approval_workflows(id,family_id,version,name,entity_type,project_id,min_amount,max_amount,steps,created_by) VALUES($1,$2,1,$3,$4,$5,$6,$7,$8,$9)',
                [
                  randomUUID(),
                  randomUUID(),
                  w.name,
                  w.entity_type,
                  target.id,
                  w.min_amount,
                  w.max_amount,
                  JSON.stringify(w.steps),
                  user.id,
                ],
              );
            await db.query('UPDATE projects SET review_settings=$2 WHERE id=$1', [
              target.id,
              { ...template.settings, template_source: body.source_id },
            ]);
          }
          result = { ...template, hash };
        } else if (action === 'cancel-booking') {
          if (
            !(
              await db.query(
                'UPDATE resource_reservations SET cancelled_at=now(),cancelled_by=$1 WHERE id=$2 AND project_id=$3 AND cancelled_at IS NULL',
                [user.id, body.id, target.id],
              )
            ).rowCount
          )
            fail('Booking unavailable', 409);
          result = { ok: true };
        } else if (action === 'booking-preview' || action === 'book') {
          const type = body.resource_type;
          if (
            !['Equipment', 'Staff'].includes(type) ||
            !date(body.starts_on) ||
            !date(body.ends_on) ||
            body.ends_on < body.starts_on ||
            !Number.isInteger(+body.travel_days) ||
            +body.travel_days < 0 ||
            +body.travel_days > 30 ||
            !String(body.purpose || '').trim() ||
            String(body.purpose).length > 500
          )
            fail('Choose a resource, valid dates, travel days and activity');
          const requested = body.resources || [{ type, id: body.resource_id }];
          if (
            !Array.isArray(requested) ||
            !requested.length ||
            requested.length > 50 ||
            requested.some(
              (r) => !r || !['Staff', 'Equipment'].includes(r.type) || typeof r.id !== 'string',
            ) ||
            new Set(requested.map((r) => r.type + r.id)).size !== requested.length
          )
            fail('Select up to 50 different people or machines');
          let moving = null;
          if (body.move_id) {
            moving = (
              await db.query(
                'SELECT project_id FROM resource_reservations WHERE id=$1 AND cancelled_at IS NULL FOR UPDATE',
                [body.move_id],
              )
            ).rows[0];
            if (!moving || !allowed(moving.project_id)) fail('Original booking unavailable', 409);
          }
          const conflicts = [];
          for (const r of [...requested].sort((a, b) =>
            (a.type + a.id).localeCompare(b.type + b.id),
          )) {
            const table = r.type === 'Equipment' ? 'equipment' : 'staff';
            const resource = (
              await db.query('SELECT * FROM ' + table + ' WHERE id=$1 FOR UPDATE', [r.id])
            ).rows[0];
            if (!resource || !allowed(resource.project_id)) fail('Resource unavailable', 404);
            const params = [r.id, body.starts_on, body.ends_on, +body.travel_days];
            const booked = (
              await db.query(
                'SELECT 1 FROM resource_reservations WHERE resource_id=$1 AND cancelled_at IS NULL AND starts_on-travel_days<=$3::date AND ends_on >= $2::date-$4::int AND resource_type=$5 AND id IS DISTINCT FROM $6::uuid LIMIT 1',
                [...params, r.type, body.move_id || null],
              )
            ).rowCount;
            const machineUnavailable =
              r.type === 'Equipment' &&
              (['Breakdown', 'Maintenance'].includes(resource.status) ||
                (
                  await db.query(
                    "SELECT 1 FROM equipment_requests WHERE equipment_id=$1 AND status='Approved' AND required_from<=$3::date AND required_to >= $2::date-$4::int LIMIT 1",
                    params,
                  )
                ).rowCount);
            if (booked || machineUnavailable) conflicts.push(resource.name);
          }
          if (action === 'book') {
            if (conflicts.length)
              fail('Unavailable during work or travel: ' + conflicts.join(', '), 409);
            if (moving)
              await db.query(
                'UPDATE resource_reservations SET cancelled_at=now(),cancelled_by=$1 WHERE id=$2',
                [user.id, body.move_id],
              );
            for (const r of requested)
              await db.query(
                'INSERT INTO resource_reservations(id,project_id,resource_type,resource_id,starts_on,ends_on,travel_days,purpose,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
                [
                  randomUUID(),
                  target.id,
                  r.type,
                  r.id,
                  body.starts_on,
                  body.ends_on,
                  +body.travel_days,
                  body.purpose.trim(),
                  user.id,
                ],
              );
          }
          result = { available: !conflicts.length, conflicts };
        } else fail('Unknown planning operation', 404);
      }
      await db.query('COMMIT');
      return result;
    } catch (e) {
      await db.query('ROLLBACK');
      throw e;
    } finally {
      db.release();
    }
  };
}
