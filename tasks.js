import { fieldReceipt } from './field-receipt.js';
import { saveTaskFiles, removeTaskFiles, readTaskFile } from './task-files.js';
import { randomUUID } from 'node:crypto';
import { can } from './access.js';
const fail = (message, status = 400) => {
  throw Object.assign(Error(message), { status });
};
const text = (v, name, max = 2000) => {
  if (typeof v !== 'string' || !v.trim() || v.length > max) fail('Enter a valid ' + name);
  return v.trim();
};
const day = (v) => {
  if (
    typeof v !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(v) ||
    !Number.isFinite(Date.parse(v)) ||
    new Date(v).toISOString().slice(0, 10) !== v
  )
    fail('Invalid task due date');
  return v;
};
const nepalDay = (v) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kathmandu',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(v));
export function initializeTaskMemory(memory) {
  memory.task_messages ??= [];
  memory.task_events ??= [];
}
async function rows(db, memory, table) {
  return db
    ? (await db.query('SELECT * FROM ' + table)).rows.map((r) =>
        table === 'tasks'
          ? {
              ...r,
              due_date:
                r.due_date instanceof Date ? r.due_date.toISOString().slice(0, 10) : r.due_date,
            }
          : r,
      )
    : memory[table];
}
async function insert(db, memory, table, row) {
  if (db) {
    const keys = Object.keys(row);
    await db.query(
      `INSERT INTO ${table}(${keys.join(',')}) VALUES(${keys.map((_, i) => '$' + (i + 1)).join(',')})`,
      keys.map((k) => (['changes', 'attachments'].includes(k) ? JSON.stringify(row[k]) : row[k])),
    );
  } else memory[table].push(row);
}
async function patch(db, memory, id, changes) {
  if (db) {
    const keys = Object.keys(changes);
    await db.query(
      `UPDATE tasks SET ${keys.map((k, i) => k + '=$' + (i + 1)).join(',')} WHERE id=$${keys.length + 1}`,
      [...Object.values(changes), id],
    );
  } else
    Object.assign(
      memory.tasks.find((t) => t.id === id),
      changes,
    );
}
async function event(db, memory, user, task, action, changes = {}) {
  const record = {
    id: randomUUID(),
    task_id: task.id,
    actor_id: user.id,
    actor_name: user.name,
    actor_role: user.role,
    action,
    task_version: Number(task.version || 1),
    changes,
    created_at: new Date().toISOString(),
  };
  await insert(db, memory, 'task_events', record);
  if (db)
    await db.query('INSERT INTO audit_log(user_id,action,entity,entity_id) VALUES($1,$2,$3,$4)', [
      user.id,
      'task:' + action,
      'tasks',
      task.id,
    ]);
}
async function mutable(db, memory, task) {
  if (!task.linked_report_id) return true;
  return (
    (await rows(db, memory, 'daily_reports')).find((r) => r.id === task.linked_report_id)
      ?.status === 'Rejected'
  );
}
export async function attachCompletedTasks({ db, memory, report, user, taskIds }) {
  initializeTaskMemory(memory);
  if (
    taskIds !== undefined &&
    (!Array.isArray(taskIds) || taskIds.length > 100 || new Set(taskIds).size !== taskIds.length)
  )
    fail('Select up to 100 unique completed tasks');
  let tasks = await rows(db, memory, 'tasks');
  const reports = await rows(db, memory, 'daily_reports');
  const eligible = (t) =>
    t.project_id === report.project_id &&
    t.status === 'Done' &&
    (!t.linked_report_id ||
      reports.find((r) => r.id === t.linked_report_id)?.status === 'Rejected');
  let selected = taskIds
    ? tasks.filter((t) => taskIds.includes(t.id))
    : tasks.filter(
        (t) =>
          eligible(t) &&
          t.completed_at &&
          nepalDay(t.completed_at) <= String(report.report_date).slice(0, 10),
      );
  if (taskIds && selected.length !== taskIds.length)
    fail('One or more selected tasks are unavailable', 404);
  if (selected.length > 100) fail('Attach at most 100 tasks per report');
  if (db && selected.length) {
    await db.query('SELECT id FROM tasks WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE', [
      selected.map((t) => t.id),
    ]);
    tasks = await rows(db, memory, 'tasks');
    selected = selected.map((t) => tasks.find((x) => x.id === t.id));
  }
  const snapshots = [];
  for (const t of selected) {
    if (!eligible(t)) {
      if (taskIds)
        fail(
          'Tasks must be completed, in the same project, and not attached to an active report',
          409,
        );
      continue;
    }
    if (t.completed_at && nepalDay(t.completed_at) > String(report.report_date).slice(0, 10))
      fail('The report date cannot precede task completion');
    const changes = { linked_report_id: { before: t.linked_report_id || null, after: report.id } },
      next = {
        ...t,
        linked_report_id: report.id,
        updated_by: user.id,
        updated_at: new Date().toISOString(),
        version: Number(t.version || 1) + 1,
      };
    await patch(db, memory, t.id, {
      linked_report_id: next.linked_report_id,
      updated_by: next.updated_by,
      updated_at: next.updated_at,
      version: next.version,
    });
    await event(db, memory, user, next, 'Attached to report', changes);
    const messages = (await rows(db, memory, 'task_messages'))
        .filter((m) => m.task_id === t.id)
        .sort((a, b) => new Date(a.created_at) - new Date(b.created_at)),
      history = (await rows(db, memory, 'task_events'))
        .filter((e) => e.task_id === t.id)
        .sort((a, b) => a.task_version - b.task_version);
    const complete = history.filter((e) => e.action === 'Completed').at(-1);
    snapshots.push(
      structuredClone({
        id: t.id,
        title: t.title,
        description: t.description || '',
        assignee: t.assignee,
        priority: t.priority,
        due_date: t.due_date,
        status: 'Done',
        completed_at: t.completed_at || null,
        completed_by_name: complete?.actor_name || 'Not recorded (legacy)',
        attached_at: new Date().toISOString(),
        attached_by_name: user.name,
        messages,
        history,
      }),
    );
  }
  return snapshots;
}
export function createTasks({ pool, memory, reportService }) {
  initializeTaskMemory(memory);
  const transaction = (id, fn) =>
    reportService.transaction(null, async (db) => {
      if (db && id) await db.query('SELECT id FROM tasks WHERE id=$1 FOR UPDATE', [id]);
      return fn(db);
    });
  async function list(user, allowed, scope) {
    if (pool && scope !== undefined) {
      const query =
        'SELECT tasks.*,daily_reports.status AS linked_report_status FROM tasks LEFT JOIN daily_reports ON daily_reports.id=tasks.linked_report_id' +
        (scope ? ' WHERE tasks.project_id=ANY($1::uuid[])' : '');
      return (await pool.query(query, scope ? [[...scope]] : [])).rows
        .filter((task) => allowed(task.project_id))
        .map((task) => ({ ...task, version: Number(task.version || 1) }));
    }
    const reports = await rows(pool, memory, 'daily_reports');
    return (await rows(pool, memory, 'tasks'))
      .filter((t) => allowed(t.project_id))
      .map((t) => ({
        ...t,
        version: Number(t.version || 1),
        linked_report_status: reports.find((r) => r.id === t.linked_report_id)?.status || null,
      }));
  }
  return {
    list,
    async file(id, user, allowed) {
      const messages = await rows(pool, memory, 'task_messages'),
        tasks = await rows(pool, memory, 'tasks');
      for (const m of messages) {
        const meta = (m.attachments || []).find((f) => f.id === id);
        if (meta && tasks.some((t) => t.id === m.task_id && allowed(t.project_id)))
          return { meta, bytes: await readTaskFile(meta) };
      }
      fail('Attachment not found', 404);
    },
    async handle({ path, method, body, user, allowed }) {
      const [, , , id, operation] = path.split('/');
      if (method === 'GET' && !id) return list(user, allowed);
      if (method === 'POST' && !id) {
        if (!can(user, 'create:tasks')) fail('Task creation access denied', 403);
        const project_id = text(body.project_id, 'project');
        if (
          !allowed(project_id) ||
          !(pool ? (await pool.query('SELECT id FROM projects')).rows : memory.projects).some(
            (p) => p.id === project_id,
          )
        )
          fail('Project access denied', 403);
        const priority = text(body.priority, 'priority');
        if (!['Low', 'Medium', 'High'].includes(priority)) fail('Invalid task priority');
        const now = new Date().toISOString(),
          task = {
            id: randomUUID(),
            project_id,
            title: text(body.title, 'task title'),
            description: String(body.description || '').slice(0, 5000),
            assignee: text(body.assignee, 'assignee', 100),
            due_date: day(body.due_date),
            priority,
            status: 'To do',
            created_by: user.id,
            created_at: now,
            updated_by: user.id,
            updated_at: now,
            version: 1,
          };
        return transaction(null, async (db) => {
          const receipt = await fieldReceipt(db, user, path, body);
          if (receipt?.prior) return receipt.prior;
          await insert(db, memory, 'tasks', task);
          await event(db, memory, user, task, 'Created');
          await receipt?.save({ id: task.id });
          return task;
        });
      }
      const found = (await rows(pool, memory, 'tasks')).find((t) => t.id === id);
      if (!found || !allowed(found.project_id)) fail('Task not found', 404);
      if (method === 'GET' && !operation) {
        const history = (await rows(pool, memory, 'task_events'))
            .filter((e) => e.task_id === id)
            .sort((a, b) => a.task_version - b.task_version),
          messages = (await rows(pool, memory, 'task_messages'))
            .filter((m) => m.task_id === id)
            .sort((a, b) => new Date(a.created_at) - new Date(b.created_at)),
          ids = [found.created_by, found.updated_by, found.completed_by].filter(Boolean);
        const users = pool
          ? (await pool.query('SELECT id,name FROM users WHERE id=ANY($1::uuid[])', [ids])).rows
          : memory.users;
        const name = (id) => users.find((u) => u.id === id)?.name || 'Not recorded (legacy)';
        const linked = (await rows(pool, memory, 'daily_reports')).find(
          (r) => r.id === found.linked_report_id,
        );
        const editable = await mutable(pool, memory, found);
        return {
          task: {
            ...found,
            version: Number(found.version || 1),
            created_by_name:
              history.find((e) => e.action === 'Created')?.actor_name || name(found.created_by),
            updated_by_name: history.at(-1)?.actor_name || name(found.updated_by),
            completed_by_name:
              history.filter((e) => e.action === 'Completed').at(-1)?.actor_name ||
              name(found.completed_by),
          },
          history,
          messages,
          linked_report: linked
            ? {
                id: linked.id,
                status: linked.status,
                report_date: linked.report_date,
                activity: linked.activity,
              }
            : null,
          can_edit: editable && can(user, 'create:tasks'),
          can_comment: can(user, 'comment:tasks'),
          can_attach: found.status === 'Done' && editable && can(user, 'create:daily_reports'),
        };
      }
      if (method === 'POST' && operation === 'messages') {
        if (!can(user, 'comment:tasks')) fail('Task discussion access denied', 403);
        const message = body.body == null ? '' : String(body.body).trim();
        if (message.length > 2000) fail('Message must be at most 2000 characters');
        if (!message && !(Array.isArray(body.attachments) && body.attachments.length))
          fail('Enter a message or attach a file');
        const created = [];
        try {
          return await transaction(id, async (db) => {
            const receipt = await fieldReceipt(db, user, path, body);
            if (receipt?.prior) return receipt.prior;
            const attachments = await saveTaskFiles(body.attachments, created);
            const row = {
              id: randomUUID(),
              task_id: id,
              author_id: user.id,
              author_name: user.name,
              author_role: user.role,
              body: message,
              attachments,
              created_at: new Date().toISOString(),
            };
            await insert(db, memory, 'task_messages', row);
            if (db)
              await db.query(
                'INSERT INTO audit_log(user_id,action,entity,entity_id) VALUES($1,$2,$3,$4)',
                [user.id, 'task:message', 'tasks', id],
              );
            await receipt?.save({ id: row.id });
            return row;
          });
        } catch (error) {
          await removeTaskFiles(created);
          throw error;
        }
      }
      if (method === 'PATCH') {
        if (!can(user, 'create:tasks')) fail('Task update access denied', 403);
        return transaction(id, async (db) => {
          const t = (await rows(db, memory, 'tasks')).find((t) => t.id === id);
          if (!(await mutable(db, memory, t)))
            fail(
              'Task details are locked because they are attached to a report; discussion remains available.',
              409,
            );
          if (body.version != null && Number(body.version) !== Number(t.version || 1))
            fail('Task changed. Refresh it before continuing.', 409);
          let changes = {},
            action;
          if (operation === 'content') {
            if (body.version == null) fail('Task version required');
            const next = {
              title: text(body.title, 'task title'),
              description: String(body.description || '').slice(0, 5000),
              assignee: text(body.assignee, 'assignee', 100),
              due_date: day(body.due_date),
              priority: text(body.priority, 'priority'),
            };
            if (!['Low', 'Medium', 'High'].includes(next.priority)) fail('Invalid priority');
            for (const [key, value] of Object.entries(next))
              if (String(t[key] || '') !== String(value))
                changes[key] = { before: t[key] || '', after: value };
            if (!Object.keys(changes).length) return { ok: true };
            action = 'Updated';
            Object.assign(t, next);
          } else if (!operation) {
            if (!['To do', 'In progress', 'Done'].includes(body.status))
              fail('Invalid task status');
            if (body.status === t.status) return { ok: true };
            changes.status = { before: t.status, after: body.status };
            action =
              body.status === 'Done'
                ? 'Completed'
                : t.status === 'Done'
                  ? 'Reopened'
                  : body.status === 'In progress'
                    ? 'Started'
                    : 'Status changed';
            t.status = body.status;
            if (body.status === 'Done') {
              t.completed_by = user.id;
              t.completed_at = new Date().toISOString();
            } else {
              t.completed_by = null;
              t.completed_at = null;
              if (t.linked_report_id) t.linked_report_id = null;
            }
          } else fail('Not found', 404);
          const version = Number(t.version || 1) + 1,
            updated_at = new Date().toISOString();
          const update = {
            title: t.title,
            description: t.description || '',
            assignee: t.assignee,
            due_date: t.due_date,
            priority: t.priority,
            status: t.status,
            completed_by: t.completed_by || null,
            completed_at: t.completed_at || null,
            linked_report_id: t.linked_report_id || null,
            updated_by: user.id,
            updated_at,
            version,
          };
          await patch(db, memory, id, update);
          Object.assign(t, update);
          await event(db, memory, user, t, action, changes);
          return { ok: true };
        });
      }
      fail('Method not allowed', 405);
    },
  };
}
