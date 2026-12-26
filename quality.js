import { canReviewSubmission } from './public/review-access.js';
import { fieldReceipt } from './field-receipt.js';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { can } from './access.js';
import { saveTaskFiles, removeTaskFiles, readTaskFile } from './task-files.js';
const fail = (message, status = 400) => {
  throw Object.assign(Error(message), { status });
};
const text = (value, label, max = 2000) => {
  if (typeof value !== 'string' || !value.trim() || value.length > max) fail('Enter ' + label);
  return value.trim();
};
const day = (value) => {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    !Number.isFinite(Date.parse(value)) ||
    new Date(value).toISOString().slice(0, 10) !== value
  )
    fail('Enter a valid due date');
  return value;
};
export async function createQuality({ pool, memory }) {
  let state = { records: [], projects: [] },
    queue = Promise.resolve();
  const local = !pool && process.env.COMMERCE_EPHEMERAL !== 'true',
    file = new URL('./data/quality.json', import.meta.url);
  if (local)
    try {
      state = JSON.parse(await readFile(file, 'utf8'));
      const ids = new Map(
        (state.projects || []).map((p) => [
          p.id,
          memory.projects.find((q) => q.code === p.code)?.id || p.id,
        ]),
      );
      for (const r of state.records) r.project_id = ids.get(r.project_id) || r.project_id;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  memory.quality_inspections = state.records;
  const rows = async (table, db = pool) =>
    db
      ? (await db.query('SELECT * FROM ' + table)).rows
      : table === 'quality_inspections'
        ? state.records
        : memory[table] || [];
  async function save(row, existing, db) {
    if (db) {
      const keys = Object.keys(row).filter((k) => !existing || k !== 'id'),
        values = keys.map((k) =>
          ['history', 'attachments'].includes(k) ? JSON.stringify(row[k]) : row[k],
        );
      if (existing)
        await db.query(
          `UPDATE quality_inspections SET ${keys.map((k, i) => k + '=$' + (i + 1)).join(',')} WHERE id=$${keys.length + 1}`,
          [...values, row.id],
        );
      else
        await db.query(
          `INSERT INTO quality_inspections(${keys.join(',')}) VALUES(${keys.map((_, i) => '$' + (i + 1)).join(',')})`,
          values,
        );
    } else if (existing)
      Object.assign(
        state.records.find((r) => r.id === row.id),
        row,
      );
    else state.records.push(row);
  }
  async function transaction(fn) {
    if (pool) {
      const db = await pool.connect();
      try {
        await db.query('BEGIN');
        await db.query('SELECT pg_advisory_xact_lock(729304)');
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
      const result = await fn();
      if (local) {
        await mkdir(new URL('./data/', import.meta.url), { recursive: true });
        await writeFile(
          new URL('./data/quality.tmp', import.meta.url),
          JSON.stringify({
            ...state,
            projects: memory.projects.map((p) => ({ id: p.id, code: p.code })),
          }),
        );
        await rename(new URL('./data/quality.tmp', import.meta.url), file);
      }
      return result;
    } catch (error) {
      state = snapshot;
      memory.quality_inspections = state.records;
      throw error;
    } finally {
      release();
    }
  }
  return {
    async file(id, user, allowed) {
      if (!can(user, 'view:quality')) fail('Quality access denied', 403);
      for (const record of await rows('quality_inspections'))
        if (allowed(record.project_id)) {
          const meta = (record.attachments || []).find((f) => f.id === id);
          if (meta) return { meta, bytes: await readTaskFile(meta) };
        }
      fail('File not found', 404);
    },
    async handle({ method, id, body = {}, user, allowed }) {
      if (!can(user, 'view:quality')) fail('Quality access denied', 403);
      if (method === 'GET')
        return {
          records: (await rows('quality_inspections')).filter((r) => allowed(r.project_id)),
          can_submit: can(user, 'create:quality'),
          can_review: can(user, 'approve:quality'),
        };
      if (!['POST', 'PATCH'].includes(method)) fail('Method not allowed', 405);
      const created = [];
      try {
        return await transaction(async (db) => {
          let existing = null;
          if (id) {
            existing = (await rows('quality_inspections', db)).find(
              (r) => r.id === id && allowed(r.project_id),
            );
            if (!existing) fail('Inspection not found', 404);
            if (Number(body.version) !== Number(existing.version))
              fail('Inspection changed. Reopen before saving.', 409);
          } else if (method !== 'POST') fail('Inspection not found', 404);
          const now = new Date().toISOString();
          let row, action, receipt;
          if (!existing) {
            if (!can(user, 'create:quality')) fail('Inspection submission access denied', 403);
            if (
              !allowed(body.project_id) ||
              !(await rows('projects', db)).some((p) => p.id === body.project_id)
            )
              fail('Project access denied', 403);
            receipt = await fieldReceipt(db, user, 'quality', body);
            if (receipt?.prior) return receipt.prior;
            if (
              body.cost_code_id &&
              !(await rows('cost_codes', db)).some(
                (p) => p.id === body.cost_code_id && p.project_id === body.project_id,
              )
            )
              fail('Work package must belong to this project');
            if (!['Work inspection', 'Material test', 'Site test'].includes(body.type))
              fail('Choose inspection type');
            row = {
              id: randomUUID(),
              project_id: body.project_id,
              cost_code_id: body.cost_code_id || null,
              title: text(body.title, 'inspection title', 200),
              type: body.type,
              location: text(body.location, 'site location', 300),
              drawing_reference: String(body.drawing_reference || '').slice(0, 300),
              acceptance_criteria: text(
                body.acceptance_criteria,
                'acceptance criteria / required test',
                2000,
              ),
              responsible_person: text(body.responsible_person, 'responsible person', 200),
              due_date: day(body.due_date),
              status: 'Requested',
              requested_by: user.id,
              requested_by_name: user.name,
              created_at: now,
              updated_at: now,
              updated_by: user.id,
              version: 1,
              attachments: [],
              history: [],
            };
            action = 'Requested';
          } else {
            row = structuredClone(existing);
            if (body.action === 'review') {
              if (!can(user, 'approve:quality')) fail('Quality approval access denied', 403);
              if (!canReviewSubmission(user, row.requested_by, row.updated_by))
                fail('A different authorized user must review this work', 403);
              if (!['Requested', 'Ready for reinspection'].includes(row.status))
                fail('Inspection is not awaiting review', 409);
              if (!['Passed', 'Rework required'].includes(body.status))
                fail('Choose pass or rework');
              row.status = body.status;
              action = body.status;
              row.review_note = text(body.note, 'review findings');
              row.reviewed_by_name = user.name;
              row.reviewed_at = now;
            } else if (body.action === 'correct') {
              if (!can(user, 'create:quality')) fail('Corrective action access denied', 403);
              if (row.status !== 'Rework required')
                fail('Only rejected work can be sent for reinspection', 409);
              row.correction_note = text(body.note, 'corrective work details');
              row.status = 'Ready for reinspection';
              action = 'Correction submitted';
            } else fail('Invalid quality action');
            row.version++;
            row.updated_at = now;
            row.updated_by = user.id;
          }
          const uploads = await saveTaskFiles(body.attachments, created);
          if (row.attachments.length + uploads.length > 20)
            fail('An inspection may contain up to 20 files');
          row.attachments.push(...uploads);
          row.history.push({
            action,
            actor_id: user.id,
            actor_name: user.name,
            actor_role: user.role,
            at: now,
            note: body.note || '',
            status: row.status,
            attachments: uploads,
          });
          await save(row, !!existing, db);
          if (db)
            await db.query(
              'INSERT INTO audit_log(user_id,action,entity,entity_id) VALUES($1,$2,$3,$4)',
              [user.id, 'quality:' + action, 'quality_inspections', row.id],
            );
          await receipt?.save({ id: row.id });
          return row;
        });
      } catch (error) {
        await removeTaskFiles(created);
        throw error;
      }
    },
  };
}
