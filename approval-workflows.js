import { canReviewSubmission } from './public/review-access.js';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { can, roles } from './access.js';

const fail = (message, status = 400) => {
  throw Object.assign(Error(message), { status });
};
const allowedEntities = new Set(['expenses']);
const clean = (value, max = 200) =>
  String(value || '')
    .trim()
    .slice(0, max);
const asNumber = (value, label) => {
  if (value == null || value === '') return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) fail('Enter a valid ' + label);
  return number;
};
function validateDefinition(body) {
  const name = clean(body.name);
  if (!name) fail('Enter a workflow name');
  if (!allowedEntities.has(body.entity_type)) fail('Choose a supported record type');
  if (!Array.isArray(body.steps) || !body.steps.length || body.steps.length > 10)
    fail('Add between 1 and 10 approval steps');
  const steps = body.steps.map((step, index) => {
    const role = clean(step.role, 50);
    if (!roles.includes(role)) fail('Choose a valid role for step ' + (index + 1));
    return {
      role,
      label: clean(step.label, 120) || role.replaceAll('_', ' '),
      deadline_hours: (() => {
        const hours = Number(step.deadline_hours || 24);
        if (!Number.isInteger(hours) || hours < 1 || hours > 2160)
          fail('Step deadlines must be between 1 and 2160 hours');
        return hours;
      })(),
    };
  });
  const min_amount = asNumber(body.min_amount, 'minimum amount');
  const max_amount = asNumber(body.max_amount, 'maximum amount');
  if (min_amount != null && max_amount != null && max_amount < min_amount)
    fail('Maximum amount must be at least the minimum amount');
  return {
    name,
    entity_type: body.entity_type,
    project_id: body.project_id || null,
    min_amount,
    max_amount,
    steps,
  };
}

export async function createApprovalWorkflows({ pool, memory, root = process.cwd() }) {
  const ephemeral = process.env.COMMERCE_EPHEMERAL === 'true';
  memory.approval_workflows ??= [];
  memory.approval_instances ??= [];
  memory.approval_decisions ??= [];
  memory.approval_delegations ??= [];
  const file = join(root, 'data', 'approval-workflows.json');
  if (!pool && !ephemeral)
    try {
      const saved = JSON.parse(await readFile(file, 'utf8'));
      for (const key of [
        'approval_workflows',
        'approval_instances',
        'approval_decisions',
        'approval_delegations',
      ])
        if (Array.isArray(saved[key])) memory[key] = saved[key];
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  let writeQueue = Promise.resolve();
  const persist = async () => {
    if (pool || ephemeral) return;
    const data = JSON.stringify(
      Object.fromEntries(
        [
          'approval_workflows',
          'approval_instances',
          'approval_decisions',
          'approval_delegations',
        ].map((key) => [key, memory[key]]),
      ),
    );
    writeQueue = writeQueue.then(async () => {
      await writeFile(file + '.tmp', data);
      await rename(file + '.tmp', file);
    });
    await writeQueue;
  };
  const rows = async (table, db = pool) =>
    db ? (await db.query('SELECT * FROM ' + table)).rows : memory[table];
  const insert = async (table, row, db = pool) => {
    if (db) {
      const keys = Object.keys(row);
      await db.query(
        `INSERT INTO ${table}(${keys.join(',')}) VALUES(${keys.map((_, index) => '$' + (index + 1)).join(',')})`,
        keys.map((key) => (['steps'].includes(key) ? JSON.stringify(row[key]) : row[key])),
      );
    } else memory[table].push(row);
  };
  const patch = async (table, id, changes, db = pool) => {
    if (db) {
      const keys = Object.keys(changes);
      await db.query(
        `UPDATE ${table} SET ${keys.map((key, index) => key + '=$' + (index + 1)).join(',')} WHERE id=$${keys.length + 1}`,
        [...keys.map((key) => (key === 'steps' ? JSON.stringify(changes[key]) : changes[key])), id],
      );
    } else
      Object.assign(
        memory[table].find((row) => row.id === id),
        changes,
      );
  };
  const activeDelegation = async (role, projectId, userId, db) => {
    const now = new Date().toISOString();
    return (await rows('approval_delegations', db)).find(
      (item) =>
        item.active &&
        item.role === role &&
        item.delegate_user_id === userId &&
        (!item.project_id || item.project_id === projectId) &&
        item.starts_at <= now &&
        item.ends_at > now,
    );
  };
  const instanceFor = async (entityType, entityId, db) =>
    (await rows('approval_instances', db)).find(
      (item) => item.entity_type === entityType && item.entity_id === entityId,
    );
  const ensureNoOverlap = async (candidate, exceptId = null, db = pool) => {
    const low = candidate.min_amount == null ? -Infinity : Number(candidate.min_amount);
    const high = candidate.max_amount == null ? Infinity : Number(candidate.max_amount);
    const conflict = (await rows('approval_workflows', db)).find((workflow) => {
      if (
        !workflow.active ||
        workflow.id === exceptId ||
        workflow.entity_type !== candidate.entity_type
      )
        return false;
      if (workflow.family_id === candidate.family_id) return false;
      if (
        workflow.project_id &&
        candidate.project_id &&
        workflow.project_id !== candidate.project_id
      )
        return false;
      const otherLow = workflow.min_amount == null ? -Infinity : Number(workflow.min_amount);
      const otherHigh = workflow.max_amount == null ? Infinity : Number(workflow.max_amount);
      return low <= otherHigh && otherLow <= high;
    });
    if (conflict)
      fail(
        'This rule overlaps the active workflow “' +
          conflict.name +
          '”. Adjust its project or amount range.',
        409,
      );
  };
  return {
    async start({ entity_type, entity_id, project_id, amount, submitted_by }, db = pool) {
      const candidates = (await rows('approval_workflows', db))
        .filter(
          (workflow) =>
            workflow.active &&
            workflow.entity_type === entity_type &&
            (!workflow.project_id || workflow.project_id === project_id) &&
            (workflow.min_amount == null || Number(amount) >= Number(workflow.min_amount)) &&
            (workflow.max_amount == null || Number(amount) <= Number(workflow.max_amount)),
        )
        .sort(
          (a, b) =>
            Number(Boolean(b.project_id)) - Number(Boolean(a.project_id)) ||
            Number(b.min_amount || 0) - Number(a.min_amount || 0) ||
            Number(b.version) - Number(a.version),
        );
      const workflow = candidates[0];
      if (!workflow) return null;
      const instance = {
        id: randomUUID(),
        entity_type,
        entity_id,
        workflow_id: workflow.id,
        workflow_version: Number(workflow.version),
        workflow_name: workflow.name,
        steps: workflow.steps,
        current_step: 0,
        status: 'Pending',
        submitted_by: submitted_by || null,
        created_at: new Date().toISOString(),
        completed_at: null,
      };
      await insert('approval_instances', instance, db);
      if (!db) await persist();
      return instance;
    },
    async review({ entity_type, entity_id, project_id, user, decision, note }, db = pool) {
      const instance = await instanceFor(entity_type, entity_id, db);
      if (!instance) return null;
      if (instance.status !== 'Pending') fail('Approval workflow is already complete', 409);
      const step = instance.steps[Number(instance.current_step)];
      if (!step) fail('Approval workflow configuration is invalid', 409);
      const delegated = await activeDelegation(step.role, project_id, user.id, db);
      if (user.role !== step.role && user.role !== 'director' && !delegated)
        fail('This approval is waiting for ' + step.label, 403);
      if (!can(user, 'approve:expenses')) fail('Expense approval access denied', 403);
      if (!canReviewSubmission(user, instance.submitted_by))
        fail('A different authorized user must review this record', 403);
      if (!['Approved', 'Rejected'].includes(decision)) fail('Choose approve or reject');
      if (decision === 'Rejected' && !clean(note, 1000)) fail('Enter a rejection reason');
      const record = {
        id: randomUUID(),
        instance_id: instance.id,
        step_index: Number(instance.current_step),
        decision,
        actor_id: user.id,
        acting_for_role: step.role,
        delegated: Boolean(delegated),
        note: clean(note, 1000),
        created_at: new Date().toISOString(),
      };
      await insert('approval_decisions', record, db);
      const final =
        decision === 'Rejected' || Number(instance.current_step) === instance.steps.length - 1;
      const changes = final
        ? { status: decision, completed_at: new Date().toISOString() }
        : { current_step: Number(instance.current_step) + 1 };
      await patch('approval_instances', instance.id, changes, db);
      if (!db) await persist();
      return {
        final,
        status: final ? decision : 'Pending',
        next_step: final ? null : instance.steps[changes.current_step],
      };
    },
    async decorate(records, user, db = pool) {
      const instances = await rows('approval_instances', db);
      const delegations = await rows('approval_delegations', db);
      const decisions = await rows('approval_decisions', db);
      const now = new Date().toISOString();
      return records.map((record) => {
        const instance = instances.find(
          (item) => item.entity_type === 'expenses' && item.entity_id === record.id,
        );
        if (!instance) return record;
        const step = instance.steps[Number(instance.current_step)] || null;
        const delegated = delegations.some(
          (item) =>
            item.active &&
            item.delegate_user_id === user.id &&
            item.role === step?.role &&
            (!item.project_id || item.project_id === record.project_id) &&
            item.starts_at <= now &&
            item.ends_at > now,
        );
        const history = decisions
          .filter((decision) => decision.instance_id === instance.id)
          .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
        const stepStartedAt = history.at(-1)?.created_at || instance.created_at;
        const dueAt = step
          ? new Date(
              Date.parse(stepStartedAt) + Number(step.deadline_hours) * 3600000,
            ).toISOString()
          : null;
        return {
          ...record,
          approval_flow: {
            name: instance.workflow_name,
            version: instance.workflow_version,
            step: Number(instance.current_step) + 1,
            total_steps: instance.steps.length,
            waiting_for: step?.label || '',
            can_review: Boolean(
              step &&
              can(user, 'approve:expenses') &&
              canReviewSubmission(user, instance.submitted_by) &&
              (user.role === 'director' || user.role === step.role || delegated),
            ),
            delegated: Boolean(delegated),
            due_at: dueAt,
            overdue: Boolean(dueAt && dueAt < now),
            history: history.map(({ decision, acting_for_role, delegated, note, created_at }) => ({
              decision,
              acting_for_role,
              delegated,
              note,
              created_at,
            })),
          },
        };
      });
    },
    async handle({ path, method, body, user }) {
      if (user.role !== 'director') fail('Director access required', 403);
      const parts = path.split('/').filter(Boolean);
      const section = parts[2] === 'delegations' ? 'delegations' : 'workflows';
      const id = section === 'delegations' ? parts[3] : parts[2];
      if (method === 'GET')
        return {
          workflows: (await rows('approval_workflows')).sort((a, b) =>
            String(b.created_at).localeCompare(String(a.created_at)),
          ),
          delegations: (await rows('approval_delegations')).sort((a, b) =>
            String(b.created_at).localeCompare(String(a.created_at)),
          ),
          users: (await rows('users')).map(({ id, name, role, active = true }) => ({
            id,
            name,
            role,
            active,
          })),
          projects: (await rows('projects')).map(({ id, name, code }) => ({ id, name, code })),
        };
      if (section === 'delegations') {
        if (method === 'POST') {
          const role = clean(body.role, 50);
          if (!roles.includes(role) || role === 'director') fail('Choose a delegatable role');
          const users = await rows('users');
          if (!users.some((item) => item.id === body.delegate_user_id && item.active !== false))
            fail('Choose an active delegate');
          const starts_at = new Date(body.starts_at).toISOString();
          const ends_at = new Date(body.ends_at).toISOString();
          if (ends_at <= starts_at) fail('Delegation end must follow its start');
          const row = {
            id: randomUUID(),
            role,
            project_id: body.project_id || null,
            delegate_user_id: body.delegate_user_id,
            starts_at,
            ends_at,
            active: true,
            created_by: user.id,
            created_at: new Date().toISOString(),
          };
          await insert('approval_delegations', row);
          await persist();
          return row;
        }
        if (method === 'PATCH' && id) {
          const row = (await rows('approval_delegations')).find((item) => item.id === id);
          if (!row) fail('Delegation not found', 404);
          await patch('approval_delegations', id, { active: false });
          await persist();
          return { ok: true };
        }
      }
      if (method === 'POST') {
        const definition = validateDefinition(body);
        const family_id = randomUUID();
        const row = {
          id: randomUUID(),
          family_id,
          version: 1,
          ...definition,
          active: body.active === true,
          created_by: user.id,
          created_at: new Date().toISOString(),
        };
        if (row.active) await ensureNoOverlap(row);
        await insert('approval_workflows', row);
        await persist();
        return row;
      }
      if (method === 'PATCH' && id) {
        const current = (await rows('approval_workflows')).find((item) => item.id === id);
        if (!current) fail('Workflow not found', 404);
        if (body.action === 'activate' || body.action === 'deactivate') {
          if (body.action === 'activate') await ensureNoOverlap(current, current.id);
          if (body.action === 'activate')
            for (const other of (await rows('approval_workflows')).filter(
              (item) => item.family_id === current.family_id && item.active,
            ))
              await patch('approval_workflows', other.id, { active: false });
          await patch('approval_workflows', id, { active: body.action === 'activate' });
          await persist();
          return { ok: true };
        }
        if (body.action === 'revise') {
          const definition = validateDefinition({ ...current, ...body });
          const row = {
            id: randomUUID(),
            family_id: current.family_id,
            version: Number(current.version) + 1,
            ...definition,
            active: body.active === true,
            created_by: user.id,
            created_at: new Date().toISOString(),
          };
          if (row.active) await ensureNoOverlap(row, current.id);
          await patch('approval_workflows', current.id, { active: false });
          await insert('approval_workflows', row);
          await persist();
          return row;
        }
        fail('Choose a workflow action');
      }
      fail('Method not allowed', 405);
    },
  };
}
