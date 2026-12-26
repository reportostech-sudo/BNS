import { workStageCatalogue } from './work-stage-catalogue.js';
import { stageParentIds } from './public/stage-hierarchy.js';
import { workStageRunning } from './public/work-stage-selection.js';
import { canReviewSubmission } from './public/review-access.js';
import { saveTaskFiles, removeTaskFiles, readTaskFile } from './task-files.js';
import { stageFinish, stageCalendars } from './public/stage-calendar.js';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { submissionReference } from './submission-reference.js';
import { validateTimelineAllocation } from './package-progress.js';
import { can, hasCompanyAccountingScope } from './access.js';
const fail = (m, s = 400) => {
  throw Object.assign(Error(m), { status: s });
};
const publicExpense = ({ request_hash, ...row }) => row;
const date = (v) => {
  if (
    typeof v !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(v) ||
    !Number.isFinite(Date.parse(v)) ||
    new Date(v).toISOString().slice(0, 10) !== v
  )
    fail('Enter a valid date');
  return v;
};
const txt = (v) => {
  if (typeof v !== 'string' || !v.trim() || v.length > 2000)
    fail('Enter a valid title or description');
  return v.trim();
};
const num = (v, min = 0, max = 999999999999) => {
  if (v == null || v === '' || !Number.isFinite(Number(v)) || Number(v) < min || Number(v) > max)
    fail('Enter a valid non-negative amount or progress');
  return Number(v);
};
const projectShare = (value) => {
  if (value == null || value === '') return null;
  if (!['number', 'string'].includes(typeof value) || !/^\d{1,3}(\.\d{1,3})?$/.test(String(value)))
    fail('Enter a project share above 0 and up to 100%, with up to three decimals');
  const share = Number(value);
  if (share <= 0 || share > 100)
    fail('Enter a project share above 0 and up to 100%, with up to three decimals');
  return share;
};
export function validateSchedule(row, others) {
  if (
    !Array.isArray(row.dependencies) ||
    row.dependencies.length > 100 ||
    new Set(row.dependencies).size !== row.dependencies.length
  )
    fail('Select up to 100 unique predecessor milestones');
  for (const id of row.dependencies)
    if (id === row.id || !others.some((m) => m.id === id && m.project_id === row.project_id))
      fail('Predecessors must be other milestones from this project');
  const graph = new Map(
    others.filter((m) => m.project_id === row.project_id).map((m) => [m.id, m.dependencies || []]),
  );
  graph.set(row.id, row.dependencies);
  const visited = new Set(),
    active = new Set();
  const walk = (id) => {
    if (active.has(id)) fail('Milestone dependencies cannot form a cycle');
    if (visited.has(id)) return;
    active.add(id);
    for (const next of graph.get(id) || []) walk(next);
    active.delete(id);
    visited.add(id);
  };
  for (const id of graph.keys()) walk(id);
  if (
    (Number(row.progress) > 0 || row.actual_start) &&
    row.dependencies.some((id) => Number(others.find((m) => m.id === id)?.progress) < 100)
  )
    fail('Complete predecessor milestones before starting dependent work');
  if (
    row.actual_start &&
    row.dependencies.some((id) => {
      const p = others.find((m) => m.id === id);
      return p?.actual_finish && row.actual_start < p.actual_finish;
    })
  )
    fail('Actual start cannot precede a predecessor actual finish');
  if (row.blocker_reason && (!row.blocker_owner || !row.blocker_due))
    fail('A blocker needs a responsible person and target resolution date');
  if (row.blocker_reason && Number(row.progress) === 100)
    fail('Resolve the blocker before completing this milestone');
  if (row.actual_start && row.actual_finish && row.actual_finish < row.actual_start)
    fail('Actual finish cannot precede actual start');
  if (row.actual_finish && Number(row.progress) !== 100)
    fail('Actual finish requires 100% completion');
  // Reopening a predecessor must not silently invalidate work already started downstream.
  if (
    Number(row.progress) < 100 &&
    others.some(
      (m) =>
        m.id !== row.id &&
        m.project_id === row.project_id &&
        (Number(m.progress) > 0 || m.actual_start) &&
        (m.dependencies || []).includes(row.id),
    )
  )
    fail(
      'A dependent milestone has started; update its progress/dependencies before reopening this predecessor',
    );
}
export async function createTimeline({ pool, memory, approvalWorkflows }) {
  let milestones = [],
    messages = [],
    queue = Promise.resolve();
  const local = !pool && process.env.COMMERCE_EPHEMERAL !== 'true';
  if (local)
    try {
      const saved = JSON.parse(
          await readFile(new URL('./data/timeline.json', import.meta.url), 'utf8'),
        ),
        ids = new Map();
      for (const p of saved.projects) {
        let current = memory.projects.find((x) => x.code === p.code);
        if (!current) {
          memory.projects.push(p);
          current = p;
        }
        if (Object.hasOwn(p, 'opening_progress')) current.opening_progress = p.opening_progress;
        ids.set(p.id, current.id);
      }
      milestones = saved.milestones;
      messages = saved.messages || [];
      memory.expenses = saved.expenses;
      for (const r of [...milestones, ...messages, ...memory.expenses])
        r.project_id = ids.get(r.project_id) || r.project_id;
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
  memory.milestone_messages = messages;
  memory.project_milestones = milestones;
  const rows = async (table, db = pool) =>
    db
      ? (await db.query('SELECT * FROM ' + table)).rows.map((r) => {
          for (const key of [
            'start_date',
            'end_date',
            'expense_date',
            'baseline_start',
            'baseline_end',
            'actual_start',
            'actual_finish',
            'blocker_due',
          ])
            if (r[key] instanceof Date) r[key] = r[key].toISOString().slice(0, 10);
          return r;
        })
      : table === 'project_milestones'
        ? milestones
        : table === 'milestone_messages'
          ? messages
          : memory[table];
  async function persist() {
    if (!local) return;
    await mkdir(new URL('./data/', import.meta.url), { recursive: true });
    await writeFile(
      new URL('./data/timeline.tmp', import.meta.url),
      JSON.stringify({
        projects: memory.projects,
        milestones,
        messages,
        expenses: memory.expenses.filter((row) => row.funding_source !== 'site_advance'),
      }),
    );
    await rename(
      new URL('./data/timeline.tmp', import.meta.url),
      new URL('./data/timeline.json', import.meta.url),
    );
  }
  async function transaction(fn) {
    if (pool) {
      const db = await pool.connect();
      try {
        await db.query('BEGIN');
        await db.query('SELECT pg_advisory_xact_lock(714052)');
        const r = await fn(db);
        await db.query('COMMIT');
        return r;
      } catch (e) {
        await db.query('ROLLBACK');
        if (e.code === '22P02') fail('Invalid identifier');
        if (e.code === '23505' && e.constraint === 'expenses_pkey')
          fail('This submission reference is already in use.', 409);
        throw e;
      } finally {
        db.release();
      }
    }
    let release;
    const prev = queue;
    queue = new Promise((r) => (release = r));
    await prev;
    const snapshot = structuredClone({
      milestones,
      messages,
      expenses: memory.expenses,
      projects: memory.projects,
    });
    try {
      const r = await fn();
      await persist();
      return r;
    } catch (e) {
      milestones = snapshot.milestones;
      messages = snapshot.messages;
      memory.milestone_messages = messages;
      memory.project_milestones = milestones;
      memory.projects = snapshot.projects;
      memory.expenses = [
        ...snapshot.expenses.filter((row) => row.funding_source !== 'site_advance'),
        ...memory.expenses.filter((row) => row.funding_source === 'site_advance'),
      ];
      throw e;
    } finally {
      release();
    }
  }
  async function save(table, row, exists, db) {
    if (db) {
      const keys = Object.keys(row).filter((k) => k !== 'id');
      if (exists)
        await db.query(
          `UPDATE ${table} SET ${keys.map((k, i) => k + '=$' + (i + 1)).join(',')} WHERE id=$${keys.length + 1}`,
          [
            ...keys.map((k) =>
              ['history', 'dependencies'].includes(k) ? JSON.stringify(row[k]) : row[k],
            ),
            row.id,
          ],
        );
      else
        await db.query(
          `INSERT INTO ${table}(id,${keys.join(',')}) VALUES($1,${keys.map((_, i) => '$' + (i + 2)).join(',')})`,
          [
            row.id,
            ...keys.map((k) =>
              ['history', 'dependencies'].includes(k) ? JSON.stringify(row[k]) : row[k],
            ),
          ],
        );
    } else {
      const list = table === 'project_milestones' ? milestones : memory.expenses;
      if (exists)
        Object.assign(
          list.find((r) => r.id === row.id),
          row,
        );
      else list.push(row);
    }
  }
  const safe = (r, user) => {
    const result = structuredClone(r);
    if (!can(user, 'view:expenses')) {
      delete result.planned_cost;
      result.history = result.history.map(({ planned_cost, ...h }) => h);
    }
    return result;
  };
  const chatAccess = (user) =>
    [
      'comment:stages',
      'manage:timeline',
      'create:daily_reports',
      'approve:daily_reports',
      'create:tasks',
      'comment:tasks',
    ].some((p) => can(user, p));
  const safeMessage = ({ request_hash, request_id, ...m }) => ({
    ...m,
    attachments: (m.attachments || []).map(({ file, ...f }) => f),
  });
  async function recordStart(stage, actual_start, note, user, db) {
    const row = { ...stage, actual_start, version: Number(stage.version) + 1 };
    row.history = [
      ...(stage.history || []),
      {
        action: 'Started',
        actor_name: user.name,
        actor_role: user.role,
        at: new Date().toISOString(),
        actual_start,
        progress: stage.progress,
        title: stage.title,
        start_date: stage.start_date,
        end_date: stage.end_date,
        note,
      },
    ];
    await save('project_milestones', row, true, db);
    if (db)
      await db.query('INSERT INTO audit_log(user_id,action,entity,entity_id) VALUES($1,$2,$3,$4)', [
        user.id,
        'start_stage',
        'project_milestones',
        row.id,
      ]);
    return row;
  }
  async function nextWorkPackage(previousProgress, completed, stages, day, user, db) {
    if (previousProgress == null || previousProgress >= 100 || completed.actual_finish !== day)
      return null;
    const codes = ((await rows('cost_codes', db)) || []).filter(
      (code) => code.project_id === completed.project_id,
    );
    const updated = stages.map((stage) => (stage.id === completed.id ? completed : stage));
    const parents = stageParentIds(completed.project_id, updated, codes);
    const parent = parents.get(completed.id);
    if (!parent) return null;
    const activeCodes = new Set(
      codes.filter((code) => code.active !== false).map((code) => code.id),
    );
    const remaining = updated.filter(
      (stage) =>
        parents.get(stage.id) === parent &&
        activeCodes.has(stage.cost_code_id) &&
        Number(stage.progress) < 100,
    );
    if (remaining.some((stage) => workStageRunning(stage, day))) return null;
    const next = remaining
      .filter((stage) => !stage.actual_start)
      .sort(
        (a, b) =>
          a.start_date.localeCompare(b.start_date) ||
          a.title.localeCompare(b.title) ||
          a.id.localeCompare(b.id),
      )[0];
    if (!next) return null;
    const waiting = (next.dependencies || []).some((id) => {
      const predecessor = updated.find((stage) => stage.id === id);
      return !predecessor || Number(predecessor.progress) < 100 || predecessor.actual_finish > day;
    });
    const started = next.start_date <= day && !next.blocker_reason && !waiting;
    if (started) {
      validateSchedule({ ...next, actual_start: day }, updated);
      await recordStart(next, day, 'Started after completing ' + completed.title, user, db);
    }
    return { id: next.id, title: next.title, started };
  }
  async function checkAllocation(project, changedStage, stages, db) {
    const proposed = changedStage
      ? [...stages.filter((stage) => stage.id !== changedStage.id), changedStage]
      : stages;
    if (!proposed.some((stage) => stage.project_id === project.id && stage.project_share != null))
      return;
    const codes = (await rows('cost_codes', db)) || [];
    try {
      validateTimelineAllocation(project, codes, proposed);
    } catch (error) {
      fail(error.message);
    }
  }
  await persist();
  return {
    saveLocalProject: (row) =>
      transaction(() => {
        const current = memory.projects.find((project) => project.id === row.id);
        if (current) current.opening_progress = row.opening_progress;
        else memory.projects.push(row);
      }),
    updateOpeningProgress(project, opening, user) {
      return transaction(async (db) => {
        const updated = { ...project, opening_progress: opening };
        await checkAllocation(updated, null, await rows('project_milestones', db), db);
        if (db) {
          await db.query('UPDATE projects SET opening_progress=$1 WHERE id=$2', [
            opening,
            project.id,
          ]);
          await db.query(
            'INSERT INTO audit_log(user_id,action,entity,entity_id) VALUES($1,$2,$3,$4)',
            [user.id, 'update:opening_progress', 'projects', project.id],
          );
        } else memory.projects.find((row) => row.id === project.id).opening_progress = opening;
      });
    },
    async file(id, user, allowed) {
      if (!chatAccess(user)) fail('Stage discussion access denied', 403);
      const stages = await rows('project_milestones');
      for (const message of (await rows('milestone_messages')) || []) {
        if (
          !allowed(message.project_id) ||
          !stages.some((s) => s.id === message.milestone_id && s.project_id === message.project_id)
        )
          continue;
        const meta = (message.attachments || []).find((f) => f.id === id);
        if (meta) return { meta, bytes: await readTaskFile(meta) };
      }
      fail('Stage photo not found', 404);
    },
    expenses: async (user, allowed) => {
      if (!can(user, 'view:expenses')) return [];
      const visible = (await rows('expenses'))
        .filter((r) => allowed(r.project_id))
        .map(publicExpense);
      return approvalWorkflows ? approvalWorkflows.decorate(visible, user) : visible;
    },
    async handle({ path, method, body, user, allowed }) {
      const expense = path.startsWith('/api/expenses'),
        id = path.split('/')[3];
      if (path.endsWith('/messages')) {
        if (!chatAccess(user)) fail('Stage discussion access denied', 403);
        const created = [];
        try {
          return await transaction(async (db) => {
            const stage = (await rows('project_milestones', db)).find((m) => m.id === id);
            if (!stage || !allowed(stage.project_id)) fail('Stage not found', 404);
            const every = (await rows('milestone_messages', db)) || [],
              all = every.filter((m) => m.milestone_id === id);
            if (method === 'GET')
              return {
                messages: all
                  .sort((a, b) => new Date(a.created_at) - new Date(b.created_at))
                  .slice(-200)
                  .map(safeMessage),
                total: all.length,
              };
            if (method !== 'POST') fail('Method not allowed', 405);
            const ref = submissionReference({ ...body, submission_id: body.request_id });
            if (!ref) fail('Submission reference required');
            const prior = every.find((m) => m.request_id === ref.id);
            if (prior) {
              if (
                prior.milestone_id !== id ||
                prior.actor_id !== user.id ||
                prior.request_hash !== ref.hash
              )
                fail('Submission already used', 409);
              return { id: prior.id, replayed: true };
            }
            if (body.message != null && typeof body.message !== 'string')
              fail('Enter a valid message');
            const message = (body.message || '').trim();
            if (message.length > 2000) fail('Messages may contain up to 2000 characters');
            const attachments = await saveTaskFiles(body.attachments, created);
            if (attachments.some((f) => !f.type.startsWith('image/')))
              fail('Stage chat accepts JPG, PNG or WebP photos');
            if (!message && !attachments.length) fail('Enter a message or attach a photo');
            const row = {
              id: randomUUID(),
              project_id: stage.project_id,
              milestone_id: id,
              message,
              attachments,
              actor_id: user.id,
              actor_name: user.name,
              request_id: ref.id,
              request_hash: ref.hash,
              created_at: new Date().toISOString(),
            };
            if (db) {
              const keys = Object.keys(row);
              await db.query(
                'INSERT INTO milestone_messages(' +
                  keys.join(',') +
                  ') VALUES(' +
                  keys.map((_, i) => '$' + (i + 1)).join(',') +
                  ')',
                keys.map((k) => (k === 'attachments' ? JSON.stringify(row[k]) : row[k])),
              );
            } else messages.push(row);
            return { id: row.id };
          });
        } catch (error) {
          await removeTaskFiles(created);
          throw error;
        }
      }

      if (method === 'GET' && expense && !id)
        return can(user, 'view:expenses')
          ? approvalWorkflows
            ? await approvalWorkflows.decorate(
                (await rows('expenses')).filter((r) => allowed(r.project_id)).map(publicExpense),
                user,
              )
            : (await rows('expenses')).filter((r) => allowed(r.project_id)).map(publicExpense)
          : [];
      if (method === 'GET' && !expense) {
        const catalogue = new Map(
          (await workStageCatalogue(pool, memory)).map((stage) => [stage.id, stage]),
        );
        return (await rows('project_milestones'))
          .filter((r) => allowed(r.project_id))
          .map((r) => ({
            ...safe(r, user),
            is_work_package: catalogue.get(r.id)?.is_work_package || false,
          }));
      }
      if (!['POST', 'PATCH'].includes(method)) fail('Method not allowed', 405);
      return transaction(async (db) => {
        if (expense) {
          if (method === 'POST') {
            if (!can(user, 'create:expenses')) fail('Expense entry access denied', 403);
            const projectId =
              body.project_id === 'head-office' || body.project_id === null
                ? null
                : body.project_id;
            if (projectId === null) {
              if (!hasCompanyAccountingScope(user)) fail('Head Office access denied', 403);
            } else if (
              !allowed(projectId) ||
              !(await rows('projects', db)).some((p) => p.id === projectId)
            ) {
              fail('Project access denied', 403);
            }
            const milestone_id = body.milestone_id || null;
            if (
              milestone_id &&
              !(await rows('project_milestones', db)).some(
                (m) => m.id === milestone_id && projectId !== null && m.project_id === projectId,
              )
            )
              fail('Milestone must belong to the same project');
            const request = body.funding_source === 'head_office';
            if (body.funding_source != null && !request)
              fail('Use the site advance bill form for expenses paid from an advance.');
            const recipient = request ? txt(body.payment_recipient) : null;
            if (recipient?.length > 160) fail('Enter a payee name up to 160 characters.');
            const amount = num(body.amount, 0.01);
            if (request && amount !== Number(amount.toFixed(2)))
              fail('Enter an amount with up to two decimal places.');
            const reference = request ? submissionReference(body) : null;
            if (reference) {
              const existing = (await rows('expenses', db)).find((row) => row.id === reference.id);
              if (existing) {
                if (existing.submitted_by !== user.id || existing.request_hash !== reference.hash)
                  fail('This submission reference is already in use.', 409);
                return publicExpense(existing);
              }
            }
            const row = {
              id: reference?.id || randomUUID(),
              project_id: projectId,
              milestone_id,
              expense_date: date(body.expense_date),
              category: txt(body.category),
              description: txt(body.description),
              amount,
              status: 'Pending',
              created_at: new Date().toISOString(),
              submitted_by: user.id,
              ...(request
                ? {
                    funding_source: 'head_office',
                    payment_recipient: recipient,
                    request_hash: reference?.hash || null,
                  }
                : {}),
            };
            await save('expenses', row, false, db);
            if (approvalWorkflows)
              await approvalWorkflows.start(
                {
                  entity_type: 'expenses',
                  entity_id: row.id,
                  project_id: row.project_id,
                  amount: row.amount,
                  submitted_by: row.submitted_by,
                },
                db,
              );
            if (db)
              await db.query(
                'INSERT INTO audit_log(user_id,action,entity,entity_id) VALUES($1,$2,$3,$4)',
                [user.id, 'create', 'expenses', row.id],
              );
            return publicExpense(row);
          }
          const row = (await rows('expenses', db)).find((r) => r.id === id);
          if (!row || !allowed(row.project_id)) fail('Expense not found', 404);
          if (row.funding_source === 'site_advance')
            fail('Review this advance bill in Site Advances.', 403);
          if (body.action === 'record_payment') {
            if (!hasCompanyAccountingScope(user) || !can(user, 'create:payments'))
              fail('Head Office payment permission required.', 403);
            if (row.funding_source !== 'head_office' || row.status !== 'Approved')
              fail('Approve the Head Office request before recording payment.', 409);
            const paidOn = date(body.paid_on);
            const reference = txt(body.payment_reference);
            if (reference.length > 100) fail('Enter a payment reference up to 100 characters.');
            const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kathmandu' }).format(
              new Date(),
            );
            if (paidOn > today) fail('Enter a payment date on or before today.');
            if (row.paid_on) {
              if (row.paid_on === paidOn && row.payment_reference === reference)
                return { ok: true, paid_on: row.paid_on };
              fail('Payment is already recorded.', 409);
            }
            await save(
              'expenses',
              { ...row, paid_on: paidOn, payment_reference: reference, paid_by: user.id },
              true,
              db,
            );
            if (db)
              await db.query(
                'INSERT INTO audit_log(user_id,action,entity,entity_id) VALUES($1,$2,$3,$4)',
                [user.id, 'record_head_office_expense_payment', 'expenses', row.id],
              );
            return { ok: true, paid_on: paidOn };
          }
          if (body.action) fail('Unsupported expense action.');
          if (row.funding_source === 'head_office' && !hasCompanyAccountingScope(user))
            fail('Head Office must review this payment request.', 403);
          if (!can(user, 'approve:expenses')) fail('Approval access denied', 403);
          if (row.status !== 'Pending') fail('Record already reviewed', 409);
          if (!canReviewSubmission(user, row.submitted_by))
            fail('A different authorized user must review this record', 403);
          if (!['Approved', 'Rejected'].includes(body.status)) fail('Invalid status');
          const workflowResult = approvalWorkflows
            ? await approvalWorkflows.review(
                {
                  entity_type: 'expenses',
                  entity_id: row.id,
                  project_id: row.project_id,
                  user,
                  decision: body.status,
                  note: body.note,
                },
                db,
              )
            : null;
          const nextStatus = workflowResult?.status || body.status;
          await save(
            'expenses',
            {
              ...row,
              status: nextStatus,
              reviewed_by: user.id,
              reviewed_at: new Date().toISOString(),
              review_note: String(body.note || '').slice(0, 1000),
            },
            true,
            db,
          );
          if (db)
            await db.query(
              'INSERT INTO audit_log(user_id,action,entity,entity_id) VALUES($1,$2,$3,$4)',
              [
                user.id,
                workflowResult && !workflowResult.final
                  ? 'approve_step:' + body.status
                  : 'review:' + body.status,
                'expenses',
                row.id,
              ],
            );
          return { ok: true, status: nextStatus, next_step: workflowResult?.next_step || null };
        }
        if (!can(user, 'manage:timeline')) fail('Timeline management access denied', 403);
        const existing = id
          ? (await rows('project_milestones', db)).find((r) => r.id === id)
          : null;
        if (id && (!existing || !allowed(existing.project_id))) fail('Milestone not found', 404);
        const project = (await rows('projects', db)).find(
          (p) => p.id === (existing?.project_id || body.project_id),
        );
        if (!project || !allowed(project.id)) fail('Project access denied', 403);
        if (
          method === 'PATCH' &&
          body.action === 'link_package' &&
          existing?.cost_code_id &&
          existing.cost_code_id === body.cost_code_id
        )
          return safe(existing, user);
        if (existing && (body.version == null || Number(body.version) !== Number(existing.version)))
          fail('Milestone changed. Refresh before saving.', 409);
        if (body.action === 'project_share') {
          if (method !== 'PATCH' || !existing) fail('Stage not found', 404);
          const share = projectShare(body.project_share);
          const row = {
            ...existing,
            project_share: share,
            version: Number(existing.version) + 1,
            history: [
              ...(existing.history || []),
              {
                action: 'Project share updated',
                actor_name: user.name,
                actor_role: user.role,
                at: new Date().toISOString(),
                previous_project_share: existing.project_share ?? null,
                project_share: share,
                progress: existing.progress,
                note: share == null ? 'Project share cleared' : share + '% of the project',
              },
            ],
          };
          await checkAllocation(project, row, await rows('project_milestones', db), db);
          await save('project_milestones', row, true, db);
          if (db)
            await db.query(
              "INSERT INTO audit_log(user_id,action,entity,entity_id) VALUES($1,'update_project_share','project_milestones',$2)",
              [user.id, row.id],
            );
          return safe(row, user);
        }
        if (body.action === 'link_package') {
          if (method !== 'PATCH' || !existing) fail('Stage not found', 404);
          const pkg = ((await rows('cost_codes', db)) || []).find(
            (item) =>
              item.id === body.cost_code_id &&
              item.project_id === project.id &&
              item.active !== false,
          );
          if (!pkg) fail('Choose an active work package from this project');
          if (existing.cost_code_id) fail('This stage already has a work package', 409);
          if ((await rows('project_milestones', db)).some((stage) => stage.cost_code_id === pkg.id))
            fail('This work package already has a timeline stage', 409);
          const row = {
            ...existing,
            cost_code_id: pkg.id,
            version: Number(existing.version) + 1,
            history: [
              ...(existing.history || []),
              {
                action: 'Work package linked',
                actor_name: user.name,
                actor_role: user.role,
                at: new Date().toISOString(),
                title: existing.title,
                progress: existing.progress,
                cost_code_id: pkg.id,
                note: pkg.code + ' · ' + pkg.name,
              },
            ],
          };
          await checkAllocation(project, row, await rows('project_milestones', db), db);
          await save('project_milestones', row, true, db);
          if (db)
            await db.query(
              "INSERT INTO audit_log(user_id,action,entity,entity_id) VALUES($1,'link_work_package','project_milestones',$2)",
              [user.id, row.id],
            );
          return safe(row, user);
        }
        if (body.action === 'progress') {
          if (!existing) fail('Stage not found', 404);
          const previousProgress = Number(existing.progress),
            progress = num(body.progress, 0, 100),
            asOf = new Intl.DateTimeFormat('en-CA', {
              timeZone: project.review_settings?.time_zone || 'Asia/Kathmandu',
            }).format(new Date());
          const row = {
            ...existing,
            progress,
            actual_start: existing.actual_start || (progress > 0 ? asOf : null),
            actual_finish: progress === 100 ? existing.actual_finish || asOf : null,
            version: Number(existing.version) + 1,
          };
          const stages = await rows('project_milestones', db);
          validateSchedule(row, stages);
          row.history = [
            ...(existing.history || []),
            {
              action: 'Completion updated',
              actor_name: user.name,
              actor_role: user.role,
              at: new Date().toISOString(),
              title: row.title,
              start_date: row.start_date,
              end_date: row.end_date,
              progress,
              previous_progress: previousProgress,
              actual_start: row.actual_start,
              actual_finish: row.actual_finish,
              note: String(body.note || '')
                .trim()
                .slice(0, 1000),
            },
          ];
          await save('project_milestones', row, true, db);
          if (db)
            await db.query(
              'INSERT INTO audit_log(user_id,action,entity,entity_id) VALUES($1,$2,$3,$4)',
              [user.id, 'update_stage_completion', 'project_milestones', row.id],
            );
          const next = await nextWorkPackage(previousProgress, row, stages, asOf, user, db);
          return { ...safe(row, user), ...(next ? { next_work_package: next } : {}) };
        }
        if (body.action === 'start') {
          if (!existing) fail('Stage not found', 404);
          if (Number(existing.progress) >= 100) fail('This stage is already completed', 409);
          if (existing.actual_start)
            fail('This stage has already been started. Refresh its status.', 409);
          if (existing.blocker_reason)
            fail('Resolve this stage blocker before starting: ' + existing.blocker_reason, 409);
          const actual_start = body.actual_start
              ? date(body.actual_start)
              : new Intl.DateTimeFormat('en-CA', {
                  timeZone: project.review_settings?.time_zone || 'Asia/Kathmandu',
                }).format(new Date()),
            asOf = new Intl.DateTimeFormat('en-CA', {
              timeZone: project.review_settings?.time_zone || 'Asia/Kathmandu',
            }).format(new Date());
          if (actual_start > asOf) fail('Actual start cannot be in the future');
          const others = await rows('project_milestones', db),
            waiting = (existing.dependencies || [])
              .map((key) => others.find((m) => m.id === key))
              .filter((m) => !m || Number(m.progress) < 100);
          if (waiting.length)
            fail(
              'Complete predecessor stages first: ' +
                waiting.map((m) => m?.title || 'Missing predecessor').join(', '),
              409,
            );
          const row = { ...existing, actual_start, version: Number(existing.version) + 1 };
          validateSchedule(row, others);
          return safe(
            await recordStart(
              existing,
              actual_start,
              String(body.note || '')
                .trim()
                .slice(0, 1000),
              user,
              db,
            ),
            user,
          );
        }
        if (body.action === 'reschedule') {
          if (!existing) fail('Stage not found', 404);
          const start_date = date(body.start_date);
          let end_date;
          try {
            end_date = existing.target_working_days
              ? stageFinish(
                  start_date,
                  existing.target_working_days,
                  existing.work_calendar || 'all',
                  project.review_settings?.holidays,
                )
              : new Date(
                  Date.parse(start_date + 'T00:00:00Z') +
                    (Date.parse(existing.end_date + 'T00:00:00Z') -
                      Date.parse(existing.start_date + 'T00:00:00Z')),
                )
                  .toISOString()
                  .slice(0, 10);
          } catch (error) {
            fail(error.message);
          }
          const row = {
            ...existing,
            start_date,
            end_date,
            version: Number(existing.version) + 1,
          };
          validateSchedule(row, await rows('project_milestones', db));
          row.history = [
            ...(existing.history || []),
            {
              action: 'Rescheduled',
              actor_name: user.name,
              actor_role: user.role,
              at: new Date().toISOString(),
              title: row.title,
              start_date,
              end_date,
              previous_start_date: existing.start_date,
              previous_end_date: existing.end_date,
              progress: row.progress,
              note: String(body.note || 'Moved from Gantt chart')
                .trim()
                .slice(0, 1000),
            },
          ];
          await save('project_milestones', row, true, db);
          if (db)
            await db.query(
              'INSERT INTO audit_log(user_id,action,entity,entity_id) VALUES($1,$2,$3,$4)',
              [user.id, 'reschedule', 'project_milestones', row.id],
            );
          return safe(row, user);
        }
        const cost_code_id = Object.hasOwn(body, 'cost_code_id')
          ? body.cost_code_id || null
          : existing?.cost_code_id || null;
        if (
          cost_code_id &&
          !((await rows('cost_codes', db)) || []).some(
            (c) =>
              c.id === cost_code_id &&
              c.project_id === project.id &&
              (c.active !== false || existing?.cost_code_id === c.id),
          )
        )
          fail('Select an active work package from this project');
        const stageTimes = {};
        for (const key of ['start_time', 'end_time']) {
          const value = Object.hasOwn(body, key) ? body[key] : existing?.[key];
          if (value != null && value !== '' && !/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(value))
            fail('Choose a valid stage time');
          stageTimes[key] = value || null;
        }
        const start_date = date(body.start_date);
        const target_working_days = Object.hasOwn(body, 'target_working_days')
            ? body.target_working_days == null || body.target_working_days === ''
              ? null
              : Number(body.target_working_days)
            : (existing?.target_working_days ?? null),
          work_calendar =
            body.work_calendar ??
            existing?.work_calendar ??
            project.review_settings?.calendar ??
            'all';
        if (!Object.hasOwn(stageCalendars, work_calendar)) fail('Choose a valid working calendar');
        let end_date;
        try {
          end_date =
            target_working_days === null
              ? date(body.end_date)
              : stageFinish(
                  start_date,
                  target_working_days,
                  work_calendar,
                  project.review_settings?.holidays,
                );
        } catch (error) {
          fail(error.message);
        }
        if (
          start_date === end_date &&
          stageTimes.start_time &&
          stageTimes.end_time &&
          stageTimes.end_time < stageTimes.start_time
        )
          fail('Target finish time must follow start time');
        num(body.progress, 0, 100);
        const stages = await rows('project_milestones', db);
        if (
          cost_code_id &&
          (!existing || existing.cost_code_id !== cost_code_id) &&
          stages.some(
            (m) => m.id !== id && m.project_id === project.id && m.cost_code_id === cost_code_id,
          )
        )
          fail(
            'This work package already has a timeline stage. Open that stage to update it.',
            409,
          );
        if (
          !existing &&
          stages.some(
            (m) =>
              m.project_id === project.id &&
              m.cost_code_id === cost_code_id &&
              m.title.trim().toLowerCase() ===
                String(body.title || '')
                  .trim()
                  .toLowerCase() &&
              m.start_date === start_date &&
              m.end_date === end_date &&
              (m.start_time || null) === stageTimes.start_time &&
              (m.end_time || null) === stageTimes.end_time,
          )
        )
          fail('This timeline stage already exists', 409);
        if (end_date < start_date) fail('Stage finish date must follow its start date');
        const row = {
          id: existing?.id || randomUUID(),
          project_id: project.id,
          cost_code_id,
          target_working_days,
          work_calendar,
          ...stageTimes,
          title: txt(body.title),
          start_date,
          end_date,
          progress: num(body.progress, 0, 100),
          project_share: Object.hasOwn(body, 'project_share')
            ? projectShare(body.project_share)
            : (existing?.project_share ?? null),
          weight: num(body.weight, 0.01, 10000),
          planned_cost: can(user, 'view:expenses')
            ? num(body.planned_cost ?? existing?.planned_cost ?? 0)
            : existing?.planned_cost || 0,
          notes: String(body.notes || '').slice(0, 2000),
          version: Number(existing?.version || 0) + 1,
        };
        const dayNow = new Intl.DateTimeFormat('en-CA', {
          timeZone: 'Asia/Kathmandu',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(new Date());
        Object.assign(row, {
          dependencies: body.dependencies ?? existing?.dependencies ?? [],
          baseline_start:
            existing?.baseline_start ||
            existing?.history?.[0]?.start_date ||
            existing?.start_date ||
            start_date,
          baseline_end:
            existing?.baseline_end ||
            existing?.history?.[0]?.end_date ||
            existing?.end_date ||
            end_date,
          actual_start: body.actual_start
            ? date(body.actual_start)
            : existing?.actual_start || (row.progress > 0 ? dayNow : null),
          actual_finish:
            row.progress === 100
              ? body.actual_finish
                ? date(body.actual_finish)
                : existing?.actual_finish || dayNow
              : null,
          blocker_reason: String(body.blocker_reason ?? existing?.blocker_reason ?? '')
            .trim()
            .slice(0, 2000),
          blocker_owner: String(body.blocker_owner ?? existing?.blocker_owner ?? '')
            .trim()
            .slice(0, 200),
          blocker_due: body.blocker_due
            ? date(body.blocker_due)
            : body.blocker_due === ''
              ? null
              : existing?.blocker_due || null,
        });
        if (!row.blocker_reason) {
          row.blocker_owner = '';
          row.blocker_due = null;
        }
        if (row.actual_start > dayNow || row.actual_finish > dayNow)
          fail('Actual dates cannot be in the future');
        validateSchedule(row, stages);
        await checkAllocation(project, row, stages, db);
        row.history = [
          ...(existing?.history || []),
          {
            actor_name: user.name,
            actor_role: user.role,
            at: new Date().toISOString(),
            action: existing ? 'Updated' : 'Created',
            ...Object.fromEntries(
              [
                'target_working_days',
                'work_calendar',
                'start_time',
                'end_time',
                'cost_code_id',
                'title',
                'start_date',
                'end_date',
                'progress',
                'project_share',
                'weight',
                'planned_cost',
                'notes',
                'dependencies',
                'baseline_start',
                'baseline_end',
                'actual_start',
                'actual_finish',
                'blocker_reason',
                'blocker_owner',
                'blocker_due',
              ].map((k) => [k, row[k]]),
            ),
          },
        ];
        const previousProgress = existing ? Number(existing.progress) : null;
        await save('project_milestones', row, !!existing, db);
        if (db)
          await db.query(
            'INSERT INTO audit_log(user_id,action,entity,entity_id) VALUES($1,$2,$3,$4)',
            [user.id, existing ? 'update' : 'create', 'project_milestones', row.id],
          );
        const next = await nextWorkPackage(previousProgress, row, stages, dayNow, user, db);
        return { ...safe(row, user), ...(next ? { next_work_package: next } : {}) };
      });
    },
  };
}
