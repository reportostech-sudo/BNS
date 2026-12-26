import { canReviewSubmission } from './public/review-access.js';
import { submissionReference } from './submission-reference.js';
import { saveReportMedia, removeReportMedia } from './report-media.js';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { can } from './access.js';
import { initializeTaskMemory, attachCompletedTasks } from './tasks.js';
const fail = (message, status = 400) => {
  throw Object.assign(Error(message), { status });
};
const contentKeys = [
  'report_date',
  'activity',
  'quantity',
  'unit',
  'workers',
  'weather',
  'notes',
  'attachments',
];
function content(b) {
  const text = (key, max = 2000) => {
    if (typeof b[key] !== 'string' || !b[key].trim() || b[key].length > max)
      fail('Enter a valid ' + key);
    return b[key].trim();
  };
  const report_date = text('report_date');
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(report_date) ||
    !Number.isFinite(Date.parse(report_date)) ||
    new Date(report_date).toISOString().slice(0, 10) !== report_date
  )
    fail('Invalid report date');
  const quantity =
      b.quantity == null || String(b.quantity).trim() === '' ? null : Number(b.quantity),
    workers = Number(b.workers);
  if (
    (quantity !== null && (!Number.isFinite(quantity) || quantity < 0)) ||
    !Number.isInteger(workers) ||
    b.workers == null ||
    b.workers === '' ||
    workers < 0
  )
    fail('Enter valid quantity and whole worker count');
  return {
    report_date,
    activity: text('activity'),
    quantity,
    unit: quantity === null ? null : text('unit', 40),
    workers,
    weather: text('weather', 80),
    notes: String(b.notes || '').slice(0, 2000),
  };
}
export async function createReports({ pool, memory }) {
  initializeTaskMemory(memory);
  let reports = memory.daily_reports,
    events = [],
    queue = Promise.resolve();
  const local = !pool && process.env.COMMERCE_EPHEMERAL !== 'true';
  if (local) {
    try {
      const saved = JSON.parse(
        await readFile(new URL('./data/daily-reports.json', import.meta.url), 'utf8'),
      );
      const ids = new Map();
      for (const p of saved.projects) {
        let current = memory.projects.find((x) => x.code === p.code);
        if (!current) {
          memory.projects.push(p);
          current = p;
        }
        ids.set(p.id, current.id);
      }
      reports = saved.reports;
      events = saved.events || [];
      if (saved.tasks) memory.tasks = saved.tasks;
      if (saved.task_messages) memory.task_messages = saved.task_messages;
      if (saved.task_events) memory.task_events = saved.task_events;
      for (const r of [...reports, ...memory.tasks])
        r.project_id = ids.get(r.project_id) || r.project_id;
      memory.daily_reports = reports;
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
  }
  const allReports = async (db = pool) =>
    db
      ? (await db.query('SELECT * FROM daily_reports')).rows.map((r) => ({
          ...r,
          report_date:
            r.report_date instanceof Date
              ? r.report_date.toISOString().slice(0, 10)
              : r.report_date,
        }))
      : reports;
  const allEvents = async (id, db = pool) =>
    db
      ? (
          await db.query(
            'SELECT * FROM daily_report_events WHERE report_id=$1 ORDER BY report_version,created_at,id',
            [id],
          )
        ).rows
      : events.filter((e) => e.report_id === id);
  async function persist() {
    if (!local) return;
    await mkdir(new URL('./data/', import.meta.url), { recursive: true });
    await writeFile(
      new URL('./data/daily-reports.tmp', import.meta.url),
      JSON.stringify({
        projects: memory.projects,
        reports,
        events,
        tasks: memory.tasks,
        task_messages: memory.task_messages,
        task_events: memory.task_events,
      }),
    );
    await rename(
      new URL('./data/daily-reports.tmp', import.meta.url),
      new URL('./data/daily-reports.json', import.meta.url),
    );
  }
  async function transaction(id, fn) {
    if (pool) {
      const db = await pool.connect();
      try {
        await db.query('BEGIN');
        if (id) await db.query('SELECT id FROM daily_reports WHERE id=$1 FOR UPDATE', [id]);
        const result = await fn(db);
        await db.query('COMMIT');
        return result;
      } catch (e) {
        await db.query('ROLLBACK');
        if (e.code === '22P02') fail('Invalid report identifier');
        throw e;
      } finally {
        db.release();
      }
    }
    let release;
    const previous = queue;
    queue = new Promise((r) => (release = r));
    await previous;
    const snapshot = structuredClone({
      reports,
      events,
      tasks: memory.tasks,
      task_messages: memory.task_messages,
      task_events: memory.task_events,
    });
    try {
      const result = await fn();
      await persist();
      memory.daily_reports = reports;
      return result;
    } catch (e) {
      reports = snapshot.reports;
      events = snapshot.events;
      memory.tasks = snapshot.tasks;
      memory.task_messages = snapshot.task_messages;
      memory.task_events = snapshot.task_events;
      memory.daily_reports = reports;
      throw e;
    } finally {
      release();
    }
  }
  async function event(db, row, user, action, changes = {}) {
    const snapshot = Object.fromEntries(contentKeys.map((k) => [k, row[k]]));
    snapshot.completed_tasks = row.task_snapshots || [];
    const record = {
      id: randomUUID(),
      report_id: row.id,
      actor_id: user.id,
      actor_name: user.name,
      actor_role: user.role,
      action,
      report_version: Number(row.version || 1),
      snapshot,
      changes,
      created_at: new Date().toISOString(),
    };
    if (db) {
      const keys = Object.keys(record);
      await db.query(
        `INSERT INTO daily_report_events(${keys.join(',')}) VALUES(${keys.map((_, i) => '$' + (i + 1)).join(',')})`,
        keys.map((k) =>
          ['snapshot', 'changes'].includes(k) ? JSON.stringify(record[k]) : record[k],
        ),
      );
      await db.query('INSERT INTO audit_log(user_id,action,entity,entity_id) VALUES($1,$2,$3,$4)', [
        user.id,
        'report:' + action,
        'daily_reports',
        row.id,
      ]);
    } else events.push(record);
  }
  async function insert(row, db) {
    if (db) {
      const keys = Object.keys(row);
      await db.query(
        `INSERT INTO daily_reports(${keys.join(',')}) VALUES(${keys.map((_, i) => '$' + (i + 1)).join(',')})`,
        Object.keys(row).map((k) =>
          ['task_snapshots', 'attachments'].includes(k) ? JSON.stringify(row[k]) : row[k],
        ),
      );
    } else reports.push(row);
  }
  async function patch(row, changes, db) {
    if (db) {
      const keys = Object.keys(changes);
      await db.query(
        `UPDATE daily_reports SET ${keys.map((k, i) => k + '=$' + (i + 1)).join(',')} WHERE id=$${keys.length + 1}`,
        [
          ...Object.keys(changes).map((k) =>
            ['task_snapshots', 'attachments'].includes(k) ? JSON.stringify(changes[k]) : changes[k],
          ),
          row.id,
        ],
      );
    }
    Object.assign(row, changes);
  }
  await persist();
  return {
    auditEvents: () => structuredClone(events),
    transaction,
    async media(id, allowed) {
      for (const r of await allReports()) {
        if (!allowed(r.project_id)) continue;
        const f = (r.attachments || []).find((f) => f.id === id);
        if (f) return f;
      }
      fail('Attachment not found', 404);
    },
    async handle({ path, method, body, user, allowed }) {
      const id = path.split('/')[3],
        operation = path.split('/')[4];
      if (method === 'POST' && !id) {
        if (!can(user, 'create:daily_reports')) fail('Report submission access denied', 403);
        const project_id = String(body.project_id || '');
        if (
          !allowed(project_id) ||
          !(pool ? (await pool.query('SELECT id FROM projects')).rows : memory.projects).some(
            (p) => p.id === project_id,
          )
        )
          fail('Project access denied', 403);
        const reference = submissionReference(body);
        const now = new Date().toISOString();
        const row = {
          ...(reference ? { submission_id: reference.id, submission_hash: reference.hash } : {}),
          id: randomUUID(),
          project_id,
          milestone_id: body.milestone_id || null,
          ...content(body),
          status: 'Pending',
          submitted_by: user.id,
          created_at: now,
          updated_by: user.id,
          updated_at: now,
          version: 1,
        };
        const createdMedia = [];
        try {
          return await transaction(null, async (db) => {
            if (reference) {
              if (db)
                await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
                  user.id + ':report:' + reference.id,
                ]);
              const prior = (await allReports(db)).find(
                (r) => r.submitted_by === user.id && r.submission_id === reference.id,
              );
              if (prior) {
                if (prior.project_id !== project_id || prior.submission_hash !== reference.hash)
                  fail(
                    'This submission reference already saved a different report. Check your daily reports before creating another.',
                    409,
                  );
                return { ...prior, replayed: true };
              }
            }
            row.attachments = await saveReportMedia(body.attachments, createdMedia);
            if (row.milestone_id) {
              const stages = db
                ? (
                    await db.query('SELECT id,project_id FROM project_milestones WHERE id=$1', [
                      row.milestone_id,
                    ])
                  ).rows
                : memory.project_milestones || [];
              if (!stages.some((m) => m.id === row.milestone_id && m.project_id === row.project_id))
                fail('Milestone must belong to the same project');
            }
            await insert(row, db);
            const attached = await attachCompletedTasks({
              db,
              memory,
              report: row,
              user,
              taskIds: body.task_ids,
            });
            if (attached.length) await patch(row, { task_snapshots: attached }, db);
            await event(db, row, user, 'Submitted');
            return row;
          });
        } catch (e) {
          await removeReportMedia(createdMedia);
          throw e;
        }
      }
      const existing = (await allReports()).find((r) => r.id === id);
      if (!existing || !allowed(existing.project_id)) fail('Report not found', 404);
      if (method === 'GET' && !operation) {
        const history = await allEvents(id);
        const ids = [
          ...new Set(
            [existing.submitted_by, existing.updated_by, existing.reviewed_by].filter(Boolean),
          ),
        ];
        const actors = pool
          ? (await pool.query('SELECT id,name,role FROM users WHERE id=ANY($1::uuid[])', [ids]))
              .rows
          : memory.users.filter((u) => ids.includes(u.id));
        const name = (id) =>
          id
            ? actors.find((u) => u.id === id)?.name || 'Former user'
            : 'Not recorded (legacy/sample)';
        const submitted = history.find((e) => e.action === 'Submitted'),
          updated = history
            .filter((e) => ['Submitted', 'Updated', 'Tasks attached'].includes(e.action))
            .at(-1),
          reviewed = history.filter((e) => ['Approved', 'Rejected'].includes(e.action)).at(-1);
        return {
          report: {
            ...existing,
            version: Number(existing.version || 1),
            submitted_by_name: submitted?.actor_name || name(existing.submitted_by),
            updated_by_name:
              updated?.actor_name || name(existing.updated_by || existing.submitted_by),
            reviewed_by_name:
              existing.status === 'Pending'
                ? 'Not reviewed'
                : reviewed?.actor_name || name(existing.reviewed_by),
          },
          history,
          can_edit:
            existing.status === 'Pending' &&
            can(user, 'create:daily_reports') &&
            (existing.submitted_by === user.id ||
              ['director', 'project_manager'].includes(user.role)),
          can_review:
            existing.status === 'Pending' &&
            can(user, 'approve:daily_reports') &&
            canReviewSubmission(user, existing.submitted_by, existing.updated_by),
        };
      }
      if (method === 'POST' && operation === 'tasks')
        return transaction(id, async (db) => {
          const row = (await allReports(db)).find((r) => r.id === id);
          if (row.status !== 'Pending') fail('Reviewed reports are locked', 409);
          if (
            !can(user, 'create:daily_reports') ||
            (row.submitted_by !== user.id && !['director', 'project_manager'].includes(user.role))
          )
            fail('Report editing access denied', 403);
          if (body.version == null || Number(body.version) !== Number(row.version || 1))
            fail('Report changed. Reopen it before attaching tasks.', 409);
          if (!Array.isArray(body.task_ids) || !body.task_ids.length)
            fail('Choose completed tasks');
          const attached = await attachCompletedTasks({
            db,
            memory,
            report: row,
            user,
            taskIds: body.task_ids,
          });
          await patch(
            row,
            {
              task_snapshots: [...(row.task_snapshots || []), ...attached],
              updated_by: user.id,
              updated_at: new Date().toISOString(),
              version: Number(row.version || 1) + 1,
            },
            db,
          );
          await event(db, row, user, 'Tasks attached', {
            completed_tasks: {
              before: row.task_snapshots.length - attached.length,
              after: row.task_snapshots.length,
            },
          });
          return { ok: true, count: attached.length };
        });
      if (method === 'PATCH') {
        const createdMedia = [];
        try {
          return await transaction(id, async (db) => {
            const row = (await allReports(db)).find((r) => r.id === id);
            if (row.status !== 'Pending') fail('Reviewed reports are locked', 409);
            if (body.version != null && Number(body.version) !== Number(row.version || 1))
              fail('This report has changed. Reopen it before continuing.', 409);
            if (operation === 'content') {
              if (
                !can(user, 'create:daily_reports') ||
                (row.submitted_by !== user.id &&
                  !['director', 'project_manager'].includes(user.role))
              )
                fail('Report editing access denied', 403);
              if (body.version == null) fail('Report version required');
              const next = content(body),
                changes = {};
              next.attachments = [
                ...(row.attachments || []),
                ...(await saveReportMedia(body.attachments, createdMedia)),
              ];
              if (next.attachments.length > 12) fail('A report may contain up to 12 attachments');
              if (
                (row.task_snapshots || []).some(
                  (t) =>
                    t.completed_at &&
                    new Intl.DateTimeFormat('en-CA', {
                      timeZone: 'Asia/Kathmandu',
                      year: 'numeric',
                      month: '2-digit',
                      day: '2-digit',
                    }).format(new Date(t.completed_at)) > next.report_date,
                )
              )
                fail('The report date cannot precede attached task completion');
              for (const k of contentKeys)
                if (
                  ['quantity', 'workers'].includes(k)
                    ? (next[k] == null) !== (row[k] == null) || Number(next[k]) !== Number(row[k])
                    : k === 'attachments'
                      ? JSON.stringify(next[k]) !== JSON.stringify(row[k] || [])
                      : String(next[k] ?? '') !== String(row[k] ?? '')
                )
                  changes[k] =
                    k === 'attachments'
                      ? { before: (row.attachments || []).length, after: next.attachments.length }
                      : { before: row[k], after: next[k] };
              if (!Object.keys(changes).length) return { ok: true };
              await patch(
                row,
                {
                  ...next,
                  updated_by: user.id,
                  updated_at: new Date().toISOString(),
                  version: Number(row.version || 1) + 1,
                },
                db,
              );
              await event(db, row, user, 'Updated', changes);
              return { ok: true };
            }
            if (operation) fail('Not found', 404);
            if (!can(user, 'approve:daily_reports')) fail('Approval access denied', 403);
            if (!canReviewSubmission(user, row.submitted_by, row.updated_by))
              fail('A different authorized user must review this report', 403);
            if (!['Approved', 'Rejected'].includes(body.status)) fail('Invalid status');
            await patch(
              row,
              {
                status: body.status,
                reviewed_by: user.id,
                reviewed_at: new Date().toISOString(),
                version: Number(row.version || 1) + 1,
              },
              db,
            );
            await event(db, row, user, body.status);
            return { ok: true };
          });
        } catch (e) {
          await removeReportMedia(createdMedia);
          throw e;
        }
      }
      fail('Method not allowed', 405);
    },
  };
}
