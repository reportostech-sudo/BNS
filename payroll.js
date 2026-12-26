import { canReviewSubmission } from './public/review-access.js';
import { randomUUID } from 'node:crypto';
import { can } from './access.js';
import { cents } from './commerce.js';
import { saveTaskFiles, removeTaskFiles, readTaskFile } from './task-files.js';
import { submissionReference } from './submission-reference.js';
const fail = (message, status = 400) => {
    throw Object.assign(Error(message), { status });
  },
  money = (n) => (n / 100).toFixed(2),
  date = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v || '').slice(0, 10));
const today = () => new Date(Date.now() + 20700000).toISOString().slice(0, 10);
function day(v) {
  if (
    typeof v !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(v) ||
    !Number.isFinite(Date.parse(v)) ||
    date(new Date(v)) !== v
  )
    fail('Enter a valid payroll date');
  return v;
}
function text(v, label, max = 1000) {
  if (typeof v !== 'string' || !v.trim() || v.length > max)
    fail('Enter ' + label + ' (up to ' + max + ' characters)');
  return v.trim();
}
export function attendanceSnapshot(a) {
  return {
    id: a.id,
    worker_id: a.worker_id,
    work_date: date(a.work_date),
    earned: money(cents(a.earned)),
    verification_version: Number(a.verification_version || 1),
  };
}
export function lineIsCurrent(line, attendance) {
  return (
    Array.isArray(line.attendance_snapshot) &&
    line.attendance_snapshot.length > 0 &&
    new Set(line.attendance_snapshot.map((s) => s.id)).size === line.attendance_snapshot.length &&
    line.attendance_snapshot.reduce((n, s) => n + cents(s.earned), 0) === cents(line.earned) &&
    line.attendance_snapshot.every((s) => {
      const a = attendance.find((a) => a.id === s.id);
      return (
        s.worker_id === line.worker_id &&
        a &&
        a.status === 'Recorded' &&
        a.verification_status === 'Verified' &&
        ['id', 'worker_id', 'work_date', 'earned', 'verification_version'].every(
          (k) => String(attendanceSnapshot(a)[k]) === String(s[k]),
        )
      );
    })
  );
}
export function payrollPayable(line, attendance, payments, periodEnd) {
  const paid = payments.filter((p) => p.status === 'Recorded'),
    linePaid = paid
      .filter((p) => p.payroll_line_id === line.id)
      .reduce((n, p) => n + cents(p.amount), 0),
    eligible = attendance
      .filter(
        (a) =>
          a.worker_id === line.worker_id &&
          a.status === 'Recorded' &&
          ['Legacy', 'Verified'].includes(a.verification_status || 'Legacy') &&
          date(a.work_date) <= date(periodEnd),
      )
      .reduce((n, a) => n + cents(a.earned), 0),
    workerPaid = paid
      .filter((p) => p.worker_id === line.worker_id)
      .reduce((n, p) => n + cents(p.amount), 0);
  return {
    paid: money(linePaid),
    batch_remaining: money(Math.max(0, cents(line.earned) - linePaid)),
    eligible_earned: money(eligible),
    all_payments: money(workerPaid),
    ledger_available: money(Math.max(0, eligible - workerPaid)),
    payable: money(Math.max(0, Math.min(cents(line.earned) - linePaid, eligible - workerPaid))),
  };
}
export function createPayroll({ pool }) {
  const rows = async (table, project, db = pool) =>
    (await db.query('SELECT * FROM ' + table + ' WHERE project_id=$1', [project])).rows;
  const insert = async (table, row, db) => {
    const keys = Object.keys(row);
    await db.query(
      'INSERT INTO ' +
        table +
        '(' +
        keys.join(',') +
        ') VALUES(' +
        keys.map((_, i) => '$' + (i + 1)).join(',') +
        ')',
      keys.map((k) =>
        k === 'attendance_snapshot' || k === 'proof' ? JSON.stringify(row[k]) : row[k],
      ),
    );
  };
  async function transaction(project, fn) {
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['payroll:' + project]);
      await db.query('SELECT id FROM labour_workers WHERE project_id=$1 ORDER BY id FOR UPDATE', [
        project,
      ]);
      const result = await fn(db);
      await db.query('COMMIT');
      return result;
    } catch (error) {
      await db.query('ROLLBACK');
      if (error.code === '23505')
        fail(
          'Attendance is already reserved or this payment reference already exists. Refresh and check recorded payroll.',
          409,
        );
      throw error;
    } finally {
      db.release();
    }
  }
  const check = (user) => {
    if (!can(user, 'view:labour') || !can(user, 'view:labour_pay'))
      fail('Labour and wage visibility required', 403);
  };
  return {
    async file(id, user, allowed) {
      check(user);
      if (!pool) fail('File not found', 404);
      const payments = (
        await pool.query('SELECT * FROM labour_payments WHERE proof @> $1::jsonb', [
          JSON.stringify([{ id }]),
        ])
      ).rows;
      for (const p of payments) {
        if (!allowed(p.project_id)) continue;
        const meta = p.proof.find((f) => f.id === id);
        if (meta) return { meta, bytes: await readTaskFile(meta) };
      }
      fail('File not found', 404);
    },
    async handle({ method, project_id, body = {}, user, allowed }) {
      check(user);
      if (!allowed(project_id)) fail('Project not found', 404);
      if (!pool) {
        if (method === 'GET')
          return { enabled: false, batches: [], lines: [], events: [], can_prepare: false };
        fail('Payroll requires PostgreSQL persistence', 409);
      }
      if (!(await pool.query('SELECT id FROM projects WHERE id=$1', [project_id])).rowCount)
        fail('Project not found', 404);
      if (method === 'GET')
        return transaction(project_id, async (db) => {
          const batches = await rows('payroll_batches', project_id, db),
            attendance = await rows('labour_attendance', project_id, db),
            payments = await rows('labour_payments', project_id, db),
            lines = (await rows('payroll_lines', project_id, db)).map((l) => {
              const batch = batches.find((b) => b.id === l.batch_id),
                current = lineIsCurrent(l, attendance),
                balance = payrollPayable(l, attendance, payments, batch.period_to);
              return {
                ...l,
                ...balance,
                current,
                payments: payments.filter((p) => p.payroll_line_id === l.id),
                can_pay:
                  can(user, 'pay:labour') &&
                  batch.status === 'Approved' &&
                  current &&
                  cents(balance.payable) > 0,
              };
            });
          return {
            enabled: true,
            batches: batches.map((b) => ({
              ...b,
              can_review:
                can(user, 'approve:payroll') &&
                b.status === 'Pending' &&
                canReviewSubmission(user, b.created_by),
              can_cancel:
                ['Pending', 'Approved'].includes(b.status) &&
                (b.created_by === user.id || can(user, 'approve:payroll')) &&
                !lines.filter((l) => l.batch_id === b.id).some((l) => cents(l.paid) > 0),
            })),
            lines,
            events: await rows('payroll_events', project_id, db),
            can_prepare: can(user, 'prepare:payroll'),
          };
        });
      if (method !== 'POST') fail('Method not allowed', 405);
      const created = [];
      try {
        return await transaction(project_id, async (db) => {
          const event = async (batch, action, note) =>
            insert(
              'payroll_events',
              {
                id: randomUUID(),
                project_id,
                batch_id: batch.id,
                action,
                note,
                actor_id: user.id,
                actor_name: user.name,
                created_at: new Date().toISOString(),
              },
              db,
            );
          if (body.action === 'prepare') {
            if (!can(user, 'prepare:payroll')) fail('Payroll preparation permission required', 403);
            const from = day(body.period_from),
              to = day(body.period_to),
              note = text(body.note, 'payroll preparation note');
            if (from > to || to > today())
              fail('Choose a completed payroll period with From before To');
            const existing = await rows('payroll_attendance', project_id, db),
              attendance = (await rows('labour_attendance', project_id, db)).filter(
                (a) =>
                  a.status === 'Recorded' &&
                  a.verification_status === 'Verified' &&
                  date(a.work_date) >= from &&
                  date(a.work_date) <= to &&
                  cents(a.earned) > 0 &&
                  !existing.some((e) => e.active && e.attendance_id === a.id),
              );
            if (!attendance.length)
              fail('No unbatched, verified positive-wage attendance in this period');
            if (attendance.length > 10000) fail('Select a shorter payroll period');
            const workers = await rows('labour_workers', project_id, db),
              batch = {
                id: randomUUID(),
                project_id,
                number:
                  'PAY-' +
                  today().replaceAll('-', '') +
                  '-' +
                  randomUUID().slice(0, 8).toUpperCase(),
                period_from: from,
                period_to: to,
                status: 'Pending',
                version: 1,
                note,
                created_by: user.id,
                created_by_name: user.name,
                created_at: new Date().toISOString(),
              };
            await insert('payroll_batches', batch, db);
            for (const worker_id of new Set(attendance.map((a) => a.worker_id))) {
              const w = workers.find((w) => w.id === worker_id),
                as = attendance.filter((a) => a.worker_id === worker_id),
                line = {
                  id: randomUUID(),
                  batch_id: batch.id,
                  project_id,
                  worker_id,
                  worker_name: w.name,
                  worker_code: w.code,
                  earned: money(as.reduce((n, a) => n + cents(a.earned), 0)),
                  attendance_snapshot: as
                    .sort((a, b) => a.id.localeCompare(b.id))
                    .map(attendanceSnapshot),
                };
              await insert('payroll_lines', line, db);
              for (const a of as)
                await insert(
                  'payroll_attendance',
                  {
                    id: randomUUID(),
                    project_id,
                    batch_id: batch.id,
                    line_id: line.id,
                    attendance_id: a.id,
                    active: true,
                  },
                  db,
                );
            }
            await event(batch, 'Prepared', note);
            return { id: batch.id, number: batch.number };
          }
          const batch = (await rows('payroll_batches', project_id, db)).find(
            (b) => b.id === body.batch_id,
          );
          if (!batch) fail('Payroll batch not found', 404);
          const lines = (await rows('payroll_lines', project_id, db)).filter(
              (l) => l.batch_id === batch.id,
            ),
            attendance = await rows('labour_attendance', project_id, db),
            payments = await rows('labour_payments', project_id, db);
          if (body.action === 'payment') {
            if (!can(user, 'pay:labour')) fail('Labour payment permission required', 403);
            const line = lines.find((l) => l.id === body.line_id);
            if (!line) fail('Payroll worker not found', 404);
            const reference = text(body.reference, 'unique payment reference', 100),
              digest = submissionReference({
                ...body,
                submission_id: '00000000-0000-4000-8000-000000000000',
              }).hash;
            const prior = (
              await db.query('SELECT * FROM labour_payments WHERE lower(reference)=lower($1)', [
                reference,
              ])
            ).rows[0];
            if (prior) {
              if (
                prior.status === 'Recorded' &&
                prior.payroll_line_id === line.id &&
                prior.payroll_submission_hash === digest &&
                prior.created_by === user.id
              )
                return { id: prior.id, replayed: true };
              fail('Payment reference already used. Check existing payments.', 409);
            }
            if (batch.status !== 'Approved') fail('An approved payroll batch is required', 409);
            if (!lineIsCurrent(line, attendance))
              fail(
                'Attendance changed after preparation. Payment is blocked; reconcile the batch.',
                409,
              );
            const value = cents(body.amount),
              ceiling = payrollPayable(line, attendance, payments, batch.period_to);
            if (value <= 0 || value > cents(ceiling.payable))
              fail(
                'Amount exceeds the remaining approved amount or verified/legacy ledger balance',
              );
            const paidOn = day(body.payment_date);
            if (paidOn > today() || paidOn < date(batch.period_to))
              fail('Payment date must be on or after period end and cannot be in the future');
            if (!['Cash', 'Bank transfer', 'Cheque', 'Wallet'].includes(body.method))
              fail('Select a payment method');
            if (body.reconciled !== true)
              fail('Confirm previous payments and advances were reconciled');
            const receipt_note = text(body.receipt_note, 'receipt / payment evidence note');
            if (!Array.isArray(body.proof) || !body.proof.length)
              fail('Attach a receipt, signed voucher or transfer proof');
            const proof = await saveTaskFiles(body.proof, created),
              row = {
                id: randomUUID(),
                project_id,
                worker_id: line.worker_id,
                payroll_line_id: line.id,
                payment_date: paidOn,
                kind: 'Wage payment',
                amount: money(value),
                method: body.method,
                reference,
                notes: 'Payroll ' + batch.number,
                status: 'Recorded',
                created_by: user.id,
                created_at: new Date().toISOString(),
                proof,
                receipt_note,
                payroll_submission_hash: digest,
              };
            await insert('labour_payments', row, db);
            await event(
              batch,
              'Payment recorded',
              line.worker_name + ' · ' + money(value) + ' · ' + reference,
            );
            return { id: row.id };
          }
          if (Number(body.version) !== batch.version)
            fail('Payroll batch changed. Refresh and retry.', 409);
          const note = text(body.note, 'payroll review note');
          if (body.action === 'cancel') {
            if (
              !['Pending', 'Approved'].includes(batch.status) ||
              (batch.created_by !== user.id && !can(user, 'approve:payroll'))
            )
              fail('Cannot cancel this payroll batch', 403);
            if (
              payments.some(
                (p) => p.status === 'Recorded' && lines.some((l) => l.id === p.payroll_line_id),
              )
            )
              fail('Paid batches cannot be cancelled. Resolve payment corrections first.', 409);
          } else {
            if (!can(user, 'approve:payroll')) fail('Payroll approval permission required', 403);
            if (!canReviewSubmission(user, batch.created_by))
              fail('Another authorised user must approve this payroll', 403);
            if (batch.status !== 'Pending') fail('Payroll has already been reviewed', 409);
            if (!['approve', 'reject'].includes(body.action)) fail('Unsupported payroll action');
            if (body.action === 'approve' && lines.some((l) => !lineIsCurrent(l, attendance)))
              fail('Attendance changed. Cancel and prepare a corrected batch.', 409);
          }
          const status =
            body.action === 'approve'
              ? 'Approved'
              : body.action === 'reject'
                ? 'Rejected'
                : 'Cancelled';
          await db.query(
            'UPDATE payroll_batches SET status=$1,version=version+1,reviewed_by=$2,reviewed_by_name=$3,reviewed_at=now(),review_note=$4 WHERE id=$5',
            [status, user.id, user.name, note, batch.id],
          );
          if (status !== 'Approved')
            await db.query('UPDATE payroll_attendance SET active=false WHERE batch_id=$1', [
              batch.id,
            ]);
          await event(batch, status, note);
          return { ok: true };
        });
      } catch (error) {
        await removeTaskFiles(created);
        throw error;
      }
    },
  };
}
