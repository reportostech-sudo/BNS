import { randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { can } from './access.js';
const fail = (message, status = 400) => {
  throw Object.assign(Error(message), { status });
};
const entities = {
  tasks: ['tasks', ['create:tasks', 'comment:tasks']],
  reports: ['daily_reports', ['create:daily_reports', 'approve:daily_reports']],
  materials: ['material_transactions', ['create:materials', 'receive:goods']],
  equipment: [
    'equipment_logs',
    ['create:equipment', 'submit:equipment_logs', 'approve:equipment_logs'],
  ],
  expenses: ['expenses', ['view:expenses']],
  requests: [
    'procurement_requests',
    [
      'create:procurement',
      'verify:procurement',
      'approve:procurement',
      'issue:purchase_orders',
      'receive:goods',
    ],
  ],
  orders: ['purchase_orders', ['issue:purchase_orders', 'receive:goods']],
};
export async function createWorkPackages({ pool, memory }) {
  let state = { links: [], audit: [] },
    queue = Promise.resolve();
  const local = !pool && process.env.COMMERCE_EPHEMERAL !== 'true',
    file = new URL('./data/work-packages.json', import.meta.url);
  if (local)
    try {
      state = JSON.parse(await readFile(file, 'utf8'));
      const remap = new Map(
        (state.projects || []).map((p) => [
          p.id,
          memory.projects?.find((current) => current.code === p.code)?.id || p.id,
        ]),
      );
      for (const link of state.links)
        link.project_id = remap.get(link.project_id) || link.project_id;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  const rows = async (table, db = pool) =>
    db ? (await db.query('SELECT * FROM ' + table)).rows : memory[table] || [];
  const visible = (user, type) => entities[type]?.[1].some((permission) => can(user, permission));
  async function records(user, type, allowed, db = pool) {
    if (!visible(user, type)) return [];
    const result = (await rows(entities[type][0], db)).filter((r) => allowed(r.project_id));
    if (type === 'equipment' && ['driver', 'equipment_operator'].includes(user.role)) {
      const ids = new Set(
        (await rows('equipment', db))
          .filter((e) => e.assigned_user_id === user.id)
          .map((e) => e.id),
      );
      return result.filter((r) => ids.has(r.equipment_id));
    }
    return result;
  }
  const links = async (db = pool) =>
    db ? (await db.query('SELECT * FROM work_package_links')).rows : state.links;
  async function persist() {
    if (!local) return;
    await mkdir(new URL('./data/', import.meta.url), { recursive: true });
    await writeFile(
      new URL('./data/work-packages.tmp', import.meta.url),
      JSON.stringify({
        ...state,
        projects: (memory.projects || []).map((p) => ({ id: p.id, code: p.code })),
      }),
    );
    await rename(new URL('./data/work-packages.tmp', import.meta.url), file);
  }
  async function transaction(fn) {
    if (pool) {
      const db = await pool.connect();
      try {
        await db.query('BEGIN');
        await db.query('SELECT pg_advisory_xact_lock(729302)');
        const result = await fn(db);
        await db.query('COMMIT');
        return result;
      } catch (error) {
        await db.query('ROLLBACK');
        throw error;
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
      const result = await fn(null);
      await persist();
      return result;
    } catch (error) {
      state = snapshot;
      throw error;
    } finally {
      release();
    }
  }
  return {
    auditRows: () => links(),
    async handle({ method, body = {}, user, allowed }) {
      if (method === 'GET') {
        const packages = (await rows('cost_codes'))
            .filter((p) => allowed(p.project_id))
            .map((p) => ({
              id: p.id,
              project_id: p.project_id,
              code: p.code,
              name: p.name,
              parent_code: p.parent_code,
              active: p.active,
              progress_weight: p.progress_weight ?? null,
              weight_version: p.weight_version || 0,
            })),
          allowedIds = new Set();
        for (const type of Object.keys(entities))
          for (const row of await records(user, type, allowed)) allowedIds.add(type + ':' + row.id);
        return {
          packages,
          links: (await links()).filter(
            (l) => allowed(l.project_id) && allowedIds.has(l.entity_type + ':' + l.entity_id),
          ),
          can_allocate: can(user, 'manage:boq') || can(user, 'manage:timeline'),
        };
      }
      if (!['POST', 'DELETE'].includes(method)) fail('Method not allowed', 405);
      if (!can(user, 'manage:boq') && !can(user, 'manage:timeline'))
        fail('Work package management access denied', 403);
      const type = body.entity_type;
      if (!entities[type] || !visible(user, type)) fail('Record access denied', 403);
      return transaction(async (db) => {
        const row = (await records(user, type, allowed, db)).find((r) => r.id === body.entity_id);
        if (!row) fail('Record not found', 404);
        const current = (await links(db)).find(
          (l) => l.entity_type === type && l.entity_id === row.id,
        );
        let target = null;
        if (method === 'POST') {
          target = (await rows('cost_codes', db)).find(
            (p) =>
              p.id === body.cost_code_id && p.project_id === row.project_id && p.active !== false,
          );
          if (!target) fail('Choose an active work package from the same project');
        }
        const action = method === 'DELETE' ? 'work_package:unallocated' : 'work_package:allocated',
          now = new Date().toISOString();
        if (current) {
          if (db) await db.query('DELETE FROM work_package_links WHERE id=$1', [current.id]);
          else state.links = state.links.filter((l) => l.id !== current.id);
        }
        const link = target
          ? {
              id: randomUUID(),
              project_id: row.project_id,
              cost_code_id: target.id,
              entity_type: type,
              entity_id: row.id,
              allocated_by: user.id,
              allocated_by_name: user.name,
              allocated_at: now,
            }
          : null;
        if (link) {
          if (db) {
            const keys = Object.keys(link);
            await db.query(
              `INSERT INTO work_package_links(${keys.join(',')}) VALUES(${keys.map((_, i) => '$' + (i + 1)).join(',')})`,
              Object.values(link),
            );
          } else state.links.push(link);
        }
        if (db)
          await db.query(
            'INSERT INTO audit_log(user_id,action,entity,entity_id) VALUES($1,$2,$3,$4)',
            [user.id, action, 'work_package_links', row.id],
          );
        else
          state.audit.push({
            action,
            entity_type: type,
            entity_id: row.id,
            from: current?.cost_code_id || null,
            to: target?.id || null,
            actor: user.name,
            at: now,
          });
        return { ok: true, link };
      });
    },
  };
}
