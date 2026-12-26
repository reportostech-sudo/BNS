import { workStageCatalogue } from './work-stage-catalogue.js';
import { workStageOptions } from './public/work-stage-selection.js';
import { canReviewOwnSubmissions, canReviewSubmission } from './public/review-access.js';
import { fieldReceipt } from './field-receipt.js';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { can } from './access.js';
import { cents } from './commerce.js';
import { siteManagementRoles } from './public/daily-site-report-format.js';
const fail = (message, status = 400) => {
  throw Object.assign(Error(message), { status });
};
const money = (n) => (n / 100).toFixed(2);
const txt = (v, label, max = 200) => {
  if (typeof v !== 'string' || !v.trim() || v.length > max) fail('Enter a valid ' + label);
  return v.trim();
};
const day = (v) => {
  if (
    typeof v !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(v) ||
    !Number.isFinite(Date.parse(v)) ||
    new Date(v).toISOString().slice(0, 10) !== v
  )
    fail('Enter a valid date');
  return v;
};
const hours = (v, label) => {
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(String(v)) || Number(v) > 24) fail('Invalid ' + label);
  return Number(v);
};
const rateKeys = ['wage_basis', 'hourly_rate', 'daily_rate', 'standard_hours', 'overtime_rate'];
export function attendanceVerificationBlock(
  record,
  user,
  today = new Date(Date.now() + 20700000).toISOString().slice(0, 10),
) {
  if (record.status !== 'Recorded') return 'Voided attendance cannot be verified.';
  if (record.verification_status === 'Returned')
    return 'Returned for correction. An authorized user must void and re-enter the corrected attendance.';
  const date =
    record.work_date instanceof Date
      ? record.work_date.toISOString().slice(0, 10)
      : String(record.work_date).slice(0, 10);
  if (date > today) return 'Future attendance cannot be verified yet.';
  if (!canReviewSubmission(user, record.created_by))
    return 'You recorded this attendance. A different authorized verifier assigned to this project must review it.';
  if (!can(user, 'verify:attendance'))
    return 'Your account needs the attendance verification permission and access to this project.';
  return '';
}
export function rateForDate(worker, date) {
  const rates = (worker.rate_history || [])
    .filter((r) => r.effective_date <= date)
    .sort((a, b) => a.effective_date.localeCompare(b.effective_date));
  return rates.length
    ? { ...worker, ...Object.fromEntries(rateKeys.map((k) => [k, rates.at(-1)[k]])) }
    : worker;
}
export function wageCalculation(worker, body, payAccess = true) {
  const attendance_status = body.attendance_status;
  if (!['Present', 'Half day', 'Absent', 'Paid leave', 'Unpaid leave'].includes(attendance_status))
    fail('Invalid attendance status');
  const noPay = ['Absent', 'Unpaid leave'].includes(attendance_status),
    onLeave = attendance_status.includes('leave');
  const regular = noPay ? 0 : hours(body.hours, 'regular hours'),
    overtime = noPay || onLeave ? 0 : hours(body.overtime_hours ?? '0', 'overtime hours');
  const standard = Number(worker.standard_hours),
    limit = attendance_status === 'Half day' ? standard / 2 : standard;
  if (regular > limit || regular + overtime > 24 || (!noPay && regular <= 0))
    fail(
      'Regular hours must match the attendance status and agreed workday; total hours cannot exceed 24.',
    );
  const work_status =
    attendance_status === 'Absent'
      ? 'Absent'
      : onLeave
        ? 'On leave'
        : txt(body.work_status, 'work status');
  if (
    !['Working', 'Idle', 'Completed', 'Absent', 'On leave'].includes(work_status) ||
    (!noPay && !onLeave && !['Working', 'Idle', 'Completed'].includes(work_status))
  )
    fail('Invalid working status');
  // Scaled integer arithmetic preserves two-decimal wage rounding.
  const wage_basis = worker.wage_basis || 'Daily';
  if (!['Daily', 'Hourly'].includes(wage_basis)) fail('Invalid wage basis');
  const denominator = wage_basis === 'Hourly' ? 100 : Math.round(standard * 100);
  const base = Number(
    (BigInt(cents(wage_basis === 'Hourly' ? worker.hourly_rate : worker.daily_rate)) *
      BigInt(Math.round(regular * 100)) +
      BigInt(denominator) / 2n) /
      BigInt(denominator),
  );
  const ot = Number(
    (BigInt(cents(worker.overtime_rate)) * BigInt(Math.round(overtime * 100)) + 50n) / 100n,
  );
  const allowance = payAccess ? cents(body.allowance ?? '0', 'allowance') : 0,
    deduction = payAccess ? cents(body.deduction ?? '0', 'deduction') : 0;
  if (noPay && (allowance || deduction))
    fail('Absent or unpaid-leave entries cannot include wage adjustments');
  if (deduction > base + ot + allowance) fail('Deduction cannot exceed earned wages');
  const deduction_reason = deduction ? txt(body.deduction_reason, 'deduction reason', 500) : '';
  return {
    wage_basis,
    hourly_rate: worker.hourly_rate || '0.00',
    attendance_status,
    work_status,
    hours: regular,
    overtime_hours: overtime,
    daily_rate: worker.daily_rate,
    standard_hours: worker.standard_hours,
    overtime_rate: worker.overtime_rate,
    allowance: money(allowance),
    deduction: money(deduction),
    deduction_reason,
    earned: money(base + ot + allowance - deduction),
  };
}
export async function createLabour({ pool, memory }) {
  let state = { workers: [], attendance: [], payments: [], audit: [] },
    queue = Promise.resolve();
  const local = !pool && process.env.COMMERCE_EPHEMERAL !== 'true';
  if (local) {
    try {
      const saved = JSON.parse(
        await readFile(new URL('./data/labour.json', import.meta.url), 'utf8'),
      );
      const map = new Map();
      for (const p of saved.projects || []) {
        let current = memory.projects.find((x) => x.code === p.code);
        if (!current) {
          memory.projects.push(p);
          current = p;
        }
        map.set(p.id, current.id);
      }
      state = saved.records;
      for (const rows of Object.values(state))
        for (const r of rows)
          if (r.project_id) r.project_id = map.get(r.project_id) || r.project_id;
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
  }
  state.reviews ??= [];
  const tables = {
    reviews: 'labour_attendance_reviews',
    workers: 'labour_workers',
    attendance: 'labour_attendance',
    payments: 'labour_payments',
  };
  const rows = async (kind, db = pool) =>
    db ? (await db.query('SELECT * FROM ' + tables[kind])).rows : state[kind];
  async function insert(kind, row, db) {
    row.created_at = new Date().toISOString();
    if (db) {
      const keys = Object.keys(row);
      await db.query(
        `INSERT INTO ${tables[kind]}(${keys.join(',')}) VALUES(${keys.map((_, i) => '$' + (i + 1)).join(',')})`,
        Object.values(row),
      );
    } else state[kind].push(row);
  }
  async function patch(kind, id, changes, db) {
    if (db) {
      const keys = Object.keys(changes);
      await db.query(
        `UPDATE ${tables[kind]} SET ${keys.map((k, i) => k + '=$' + (i + 1)).join(',')} WHERE id=$${keys.length + 1}`,
        [
          ...Object.entries(changes).map(([k, v]) =>
            k === 'rate_history' ? JSON.stringify(v) : v,
          ),
          id,
        ],
      );
    } else
      Object.assign(
        state[kind].find((r) => r.id === id),
        changes,
      );
  }
  async function audit(db, user, action, worker, id) {
    if (db)
      await db.query('INSERT INTO audit_log(user_id,action,entity,entity_id) VALUES($1,$2,$3,$4)', [
        user.id,
        action,
        'labour',
        id,
      ]);
    else
      state.audit.push({
        id: randomUUID(),
        project_id: worker.project_id,
        worker_id: worker.id,
        action,
        entity_id: id,
        actor: user.name,
        created_at: new Date().toISOString(),
      });
  }
  const stages = (db = pool) => workStageCatalogue(db, memory);
  const iso = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v);
  async function stageTag(worker, entry, work_date, db) {
    if (!['Present', 'Half day'].includes(entry.attendance_status))
      return { milestone_id: null, stage_title: '' };
    const all = await stages(db),
      eligible = all.filter(
        (m) =>
          m.project_id === worker.project_id &&
          m.actual_start &&
          iso(m.actual_start) <= work_date &&
          (!m.actual_finish || iso(m.actual_finish) >= work_date),
      );
    if (entry.milestone_id) {
      const stage = eligible.find((m) => m.id === entry.milestone_id);
      if (!stage) fail('Choose a stage working at this project on the attendance date');
      return { milestone_id: stage.id, stage_title: stage.title };
    }
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kathmandu' }).format(
      new Date(),
    );
    const { preferred } = workStageOptions(eligible, work_date, { historical: work_date < today });
    if (preferred.length > 1)
      fail('Multiple stages are running. Select the stage this worker worked on.');
    return { milestone_id: preferred[0]?.id || null, stage_title: preferred[0]?.title || '' };
  }
  async function persist() {
    if (local) {
      await mkdir(new URL('./data/', import.meta.url), { recursive: true });
      await writeFile(
        new URL('./data/labour.tmp', import.meta.url),
        JSON.stringify({ projects: memory.projects, records: state }),
      );
      await rename(
        new URL('./data/labour.tmp', import.meta.url),
        new URL('./data/labour.json', import.meta.url),
      );
    }
  }
  async function transaction(workerId, fn) {
    if (pool) {
      const db = await pool.connect();
      try {
        await db.query('BEGIN');
        if (workerId)
          await db.query('SELECT id FROM labour_workers WHERE id=$1 FOR UPDATE', [workerId]);
        const result = await fn(db);
        await db.query('COMMIT');
        return result;
      } catch (e) {
        await db.query('ROLLBACK');
        if (e.code === '23505')
          fail(
            'Worker code, payment reference or attendance for this worker/date already exists.',
            409,
          );
        if (e.code === '22P02') fail('Invalid record identifier');
        throw e;
      } finally {
        db.release();
      }
    }
    let release;
    const previous = queue;
    queue = new Promise((r) => (release = r));
    await previous;
    const snapshot = structuredClone(state);
    try {
      const result = await fn();
      await persist();
      return result;
    } catch (e) {
      state = snapshot;
      throw e;
    } finally {
      release();
    }
  }
  return {
    auditData: async () => ({
      labour_workers: await rows('workers'),
      labour_attendance: await rows('attendance'),
      labour_payments: await rows('payments'),
      labour_attendance_reviews: await rows('reviews'),
    }),
    async handle({ path, method, body, user, allowed }) {
      if (!can(user, 'view:labour')) fail('Labour access denied', 403);
      const payAccess = can(user, 'view:labour_pay');
      if (path === '/api/labour' && method === 'GET') {
        const workers = (await rows('workers')).filter((w) => allowed(w.project_id)),
          ids = new Set(workers.map((w) => w.id));
        const attendance = (await rows('attendance')).filter(
            (a) => allowed(a.project_id) && ids.has(a.worker_id),
          ),
          payments = payAccess
            ? (await rows('payments')).filter((p) => allowed(p.project_id) && ids.has(p.worker_id))
            : [];
        const payroll_events =
            pool && payAccess
              ? (
                  await pool.query(
                    'SELECT * FROM payroll_events ORDER BY created_at DESC LIMIT 1000',
                  )
                ).rows
                  .filter((r) => allowed(r.project_id))
                  .slice(0, 100)
              : [],
          pending_payroll =
            pool && payAccess && can(user, 'approve:payroll')
              ? (
                  await pool.query(
                    "SELECT id,project_id,number,created_by_name,created_at FROM payroll_batches WHERE status='Pending' AND ($2::boolean OR created_by IS DISTINCT FROM $1)",
                    [user.id, canReviewOwnSubmissions(user)],
                  )
                ).rows.filter((r) => allowed(r.project_id))
              : [];
        const redact = (row) => {
          if (payAccess) return row;
          const {
            rate_history,
            daily_rate,
            hourly_rate,
            overtime_rate,
            allowance,
            deduction,
            deduction_reason,
            earned,
            ...safe
          } = row;
          return safe;
        };
        return {
          attendance_stages: (await stages())
            .filter((m) => allowed(m.project_id))
            .map((m) => ({
              ...m,
              actual_start: iso(m.actual_start),
              actual_finish: iso(m.actual_finish),
            })),
          payroll_events,
          pending_payroll,
          workers: workers.map(redact),
          attendance: attendance.map((a) => ({
            ...redact(a),
            can_verify: !attendanceVerificationBlock(a, user),
            verification_block_reason: attendanceVerificationBlock(a, user),
          })),
          reviews: (await rows('reviews')).filter((r) => allowed(r.project_id)),
          payments,
          can_view_pay: payAccess,
        };
      }
      const reviewMatch = /^\/api\/labour\/attendance\/([^/]+)\/verification$/.exec(path);
      if (reviewMatch && method === 'PATCH') {
        if (!can(user, 'verify:attendance'))
          fail('Attendance verification permission required', 403);
        const found = (await rows('attendance')).find((a) => a.id === reviewMatch[1]);
        if (!found || !allowed(found.project_id)) fail('Attendance not found', 404);
        return transaction(found.worker_id, async (db) => {
          const record = (await rows('attendance', db)).find((a) => a.id === found.id);
          if (record.status !== 'Recorded') fail('Voided attendance cannot be verified', 409);
          if (!canReviewSubmission(user, record.created_by))
            fail('Another authorised user must verify this attendance', 403);
          const previous = record.verification_status || 'Legacy',
            version = Number(record.verification_version || 1);
          if (Number(body.version) !== version)
            fail('Attendance review changed. Refresh and retry.', 409);
          if (!['Verified', 'Returned'].includes(body.status)) fail('Choose Verified or Returned');
          if (previous === 'Returned' || previous === body.status)
            fail(
              'This review is already final; void and re-enter returned attendance when correcting it',
              409,
            );
          const date =
            record.work_date instanceof Date
              ? record.work_date.toISOString().slice(0, 10)
              : record.work_date;
          if (date > new Date(Date.now() + 20700000).toISOString().slice(0, 10))
            fail('Future attendance cannot be verified');
          const note = txt(body.note, 'attendance review note', 1000),
            stamp = new Date().toISOString();
          await patch(
            'attendance',
            record.id,
            {
              verification_status: body.status,
              verification_version: version + 1,
              verified_by: user.id,
              verified_by_name: user.name,
              verified_at: stamp,
              verification_note: note,
            },
            db,
          );
          await insert(
            'reviews',
            {
              id: randomUUID(),
              project_id: record.project_id,
              attendance_id: record.id,
              previous_status: previous,
              status: body.status,
              version: version + 1,
              note,
              reviewed_by: user.id,
              reviewed_by_name: user.name,
            },
            db,
          );
          await audit(
            db,
            user,
            'attendance_' + body.status.toLowerCase(),
            { id: record.worker_id, project_id: record.project_id },
            record.id,
          );
          return { ok: true };
        });
      }
      if (path === '/api/labour/muster' && method === 'POST') {
        if (!can(user, 'create:attendance')) fail('Attendance access denied', 403);
        const work_date = day(body.work_date),
          entries = body.entries;
        if (
          !Array.isArray(entries) ||
          entries.length < 1 ||
          entries.length > 100 ||
          new Set(entries.map((r) => r.worker_id)).size !== entries.length
        )
          fail('Select 1–100 unique workers');
        return transaction(null, async (db) => {
          const ids = entries.map((r) => r.worker_id);
          if (db)
            await db.query(
              'SELECT id FROM labour_workers WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE',
              [ids],
            );
          const workers = await rows('workers', db),
            attendance = await rows('attendance', db),
            created = [];
          if (
            entries.some((e) => !workers.some((w) => w.id === e.worker_id && allowed(w.project_id)))
          )
            fail('Worker access denied', 403);
          const receipt = await fieldReceipt(db, user, path, body);
          if (receipt?.prior) return receipt.prior;
          for (const entry of entries) {
            const worker = workers.find((w) => w.id === entry.worker_id);
            if (!worker || !allowed(worker.project_id)) fail('Worker access denied', 403);
            if (!worker.active) fail('An included worker is inactive');
            if (
              attendance.some(
                (a) =>
                  a.worker_id === worker.id && a.work_date === work_date && a.status === 'Recorded',
              )
            )
              fail('Attendance already recorded for ' + worker.name + ' on this date', 409);
            const row = {
              id: randomUUID(),
              project_id: worker.project_id,
              worker_id: worker.id,
              work_date,
              work_description: String(entry.work_description || '').slice(0, 1000),
              ...(await stageTag(worker, entry, work_date, db)),
              ...wageCalculation(rateForDate(worker, work_date), entry, payAccess),
              status: 'Recorded',
              verification_status: 'Pending',
              verification_version: 1,
              created_by: user.id,
            };
            await insert('attendance', row, db);
            await audit(db, user, 'record_individual_attendance', worker, row.id);
            created.push(row.id);
          }
          const result = { ok: true, count: created.length, ids: created };
          await receipt?.save(result);
          return result;
        });
      }
      const kind = path.split('/')[3],
        id = path.split('/')[4];
      if (
        !['workers', 'attendance', 'payments'].includes(kind) ||
        !['POST', 'PATCH'].includes(method) ||
        (method === 'POST' && id)
      )
        fail('Not found', 404);
      const permission =
        kind === 'workers'
          ? 'manage:labour'
          : method === 'PATCH'
            ? 'void:labour'
            : kind === 'payments'
              ? 'pay:labour'
              : 'create:attendance';
      if (!can(user, permission)) fail('You do not have permission for this labour action', 403);
      if (kind === 'payments' && !payAccess)
        fail('Wage visibility is required to record labour payments', 403);
      if (kind === 'workers') {
        const existing = id ? (await rows('workers')).find((w) => w.id === id) : null;
        if (id && (!existing || !allowed(existing.project_id))) fail('Worker not found', 404);
        const project_id = existing?.project_id || txt(body.project_id, 'project');
        if (
          !allowed(project_id) ||
          !(pool ? (await pool.query('SELECT id FROM projects')).rows : memory.projects).some(
            (p) => p.id === project_id,
          )
        )
          fail('Project access denied', 403);
        const code = existing?.code || '',
          name = txt(body.name, 'worker name', 100),
          trade = txt(body.trade, 'trade', 80);
        const report_skill = body.report_skill ?? existing?.report_skill ?? '';
        const report_gender = body.report_gender ?? existing?.report_gender ?? '';
        const report_designation = body.report_designation ?? existing?.report_designation ?? '';
        if (!['', 'Skilled', 'Unskilled'].includes(report_skill))
          fail('Select a valid report skill');
        if (!['', 'Male', 'Female', 'Other'].includes(report_gender))
          fail('Select a valid report gender');
        if (!['', ...siteManagementRoles].includes(report_designation))
          fail('Select a valid site designation');
        const rate = payAccess
            ? money(cents(body.daily_rate ?? existing?.daily_rate ?? '0', 'daily wage'))
            : existing?.daily_rate || '0.00',
          ot = payAccess
            ? money(cents(body.overtime_rate ?? existing?.overtime_rate ?? '0', 'overtime rate'))
            : existing?.overtime_rate || '0.00',
          standard = payAccess
            ? hours(body.standard_hours ?? existing?.standard_hours ?? '8', 'standard workday')
            : Number(existing?.standard_hours || 8);
        if (standard <= 0 || standard > 12)
          fail('Standard workday must be greater than 0 and at most 12 hours');
        const wage_basis = payAccess
          ? (body.wage_basis ?? existing?.wage_basis ?? 'Daily')
          : existing?.wage_basis || 'Daily';
        if (!['Daily', 'Hourly'].includes(wage_basis)) fail('Select Daily or Hourly wage basis');
        const hourly_rate = payAccess
          ? money(cents(body.hourly_rate ?? existing?.hourly_rate ?? '0', 'hourly wage'))
          : existing?.hourly_rate || '0.00';
        const row = {
          wage_basis,
          hourly_rate,
          project_id,
          code,
          name,
          trade,
          report_skill,
          report_gender,
          report_designation,
          phone: String(body.phone || '').slice(0, 40),
          daily_rate: rate,
          overtime_rate: ot,
          standard_hours: standard,
          active: body.active !== false,
        };
        return transaction(id, async (db) => {
          if (!existing) {
            if (db) await db.query('SELECT pg_advisory_xact_lock(729301)');
            const workers = await rows('workers', db);
            let next =
              workers.reduce((n, w) => {
                const m = /^WKR-(\d+)$/.exec(w.code || '');
                return m ? Math.max(n, Number(m[1])) : n;
              }, 0) + 1;
            row.code = 'WKR-' + String(next).padStart(6, '0');
          }
          if (existing) {
            const changed = rateKeys.some((k) => String(row[k]) !== String(existing[k]));
            if (changed && payAccess) {
              const effective_date = day(
                body.rate_effective_date ||
                  new Intl.DateTimeFormat('en-CA', {
                    timeZone: 'Asia/Kathmandu',
                    year: 'numeric',
                    month: '2-digit',
                    day: '2-digit',
                  }).format(new Date()),
              );
              const history = existing.rate_history?.length
                ? existing.rate_history
                : [
                    {
                      effective_date: '0001-01-01',
                      ...Object.fromEntries(rateKeys.map((k) => [k, existing[k]])),
                    },
                  ];
              row.rate_history = [
                ...history.filter((r) => r.effective_date !== effective_date),
                {
                  effective_date,
                  ...Object.fromEntries(rateKeys.map((k) => [k, row[k]])),
                  changed_by: user.name,
                  changed_at: new Date().toISOString(),
                },
              ];
            }
            await patch('workers', id, row, db);
            await audit(db, user, 'edit_worker', existing, id);
            return { ok: true };
          }
          const created = { id: randomUUID(), ...row, created_by: user.id };
          await insert('workers', created, db);
          await audit(db, user, 'add_worker', created, created.id);
          return { id: created.id, code: created.code };
        });
      }
      if (method === 'PATCH') {
        const record = (await rows(kind)).find((r) => r.id === id);
        if (!record || !allowed(record.project_id)) fail('Record not found', 404);
        const reason = txt(body.reason, 'reason for correction', 500);
        if (body.status !== 'Voided')
          fail('Only voiding is supported; re-enter a corrected attendance record afterwards');
        return transaction(record.worker_id, async (db) => {
          const current = (await rows(kind, db)).find((r) => r.id === id);
          if (current.status !== 'Recorded') fail('Record already voided', 409);
          await patch(kind, id, { status: 'Voided', void_reason: reason }, db);
          await audit(
            db,
            user,
            kind === 'payments' ? 'void_labour_payment' : 'void_labour_attendance',
            { id: record.worker_id, project_id: record.project_id },
            id,
          );
          return { ok: true };
        });
      }
      if (kind === 'payments' && body.kind === 'Wage payment')
        fail(
          'Record wage payments from an approved batch in Labour → Payroll. Direct entries are for advances only.',
          409,
        );
      const workerId = txt(body.worker_id, 'worker');
      const worker = (await rows('workers')).find((w) => w.id === workerId);
      if (!worker || !allowed(worker.project_id)) fail('Worker access denied', 403);
      return transaction(worker.id, async (db) => {
        const current = (await rows('workers', db)).find((w) => w.id === worker.id);
        if (kind === 'attendance') {
          if (!current || !allowed(current.project_id)) fail('Worker access denied', 403);
          const receipt = await fieldReceipt(db, user, path, body);
          if (receipt?.prior) return receipt.prior;
          if (!current.active) fail('This worker is inactive');
          const work_date = day(body.work_date);
          if (
            (await rows('attendance', db)).some(
              (a) =>
                a.worker_id === worker.id && a.work_date === work_date && a.status === 'Recorded',
            )
          )
            fail('Attendance already recorded for this worker and date', 409);
          const row = {
            id: randomUUID(),
            worker_id: worker.id,
            project_id: worker.project_id,
            work_date,
            work_description: String(body.work_description || '').slice(0, 1000),
            ...(await stageTag(current, body, work_date, db)),
            ...wageCalculation(rateForDate(current, work_date), body, payAccess),
            status: 'Recorded',
            verification_status: 'Pending',
            verification_version: 1,
            created_by: user.id,
          };
          await insert(kind, row, db);
          await audit(db, user, 'record_individual_attendance', worker, row.id);
          await receipt?.save({ id: row.id });
          return { id: row.id };
        }
        const value = cents(body.amount);
        if (value <= 0) fail('Payment amount must be positive');
        if (
          !['Wage payment', 'Advance'].includes(body.kind) ||
          !['Cash', 'Bank transfer', 'Cheque', 'Wallet'].includes(body.method)
        )
          fail('Select a valid payment type and method');
        const reference = txt(body.reference, 'unique payment reference', 100);
        if (
          (await rows('payments', db)).some(
            (p) => p.reference.toLowerCase() === reference.toLowerCase(),
          )
        )
          fail('Payment reference already recorded', 409);
        const row = {
          id: randomUUID(),
          worker_id: worker.id,
          project_id: worker.project_id,
          payment_date: day(body.payment_date),
          kind: body.kind,
          amount: money(value),
          method: body.method,
          reference,
          notes: String(body.notes || '').slice(0, 1000),
          status: 'Recorded',
          created_by: user.id,
        };
        await insert(kind, row, db);
        await audit(db, user, 'record_labour_payment', worker, row.id);
        return { id: row.id };
      });
    },
  };
}
