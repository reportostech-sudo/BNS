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
export async function createSafety({ pool, memory }) {
  let state = { records: [], projects: [] },
    queue = Promise.resolve();
  const local = !pool && process.env.COMMERCE_EPHEMERAL !== 'true',
    file = new URL('./data/safety.json', import.meta.url);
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
  const rows = async (table, db = pool) =>
    db
      ? (await db.query('SELECT * FROM ' + table)).rows
      : table === 'safety_records'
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
          `UPDATE safety_records SET ${keys.map((k, i) => k + '=$' + (i + 1)).join(',')} WHERE id=$${keys.length + 1}`,
          [...values, row.id],
        );
      else
        await db.query(
          `INSERT INTO safety_records(${keys.join(',')}) VALUES(${keys.map((_, i) => '$' + (i + 1)).join(',')})`,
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
        await db.query('SELECT pg_advisory_xact_lock(729305)');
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
          new URL('./data/safety.tmp', import.meta.url),
          JSON.stringify({
            ...state,
            projects: memory.projects.map((p) => ({ id: p.id, code: p.code })),
          }),
        );
        await rename(new URL('./data/safety.tmp', import.meta.url), file);
      }
      return result;
    } catch (error) {
      state = snapshot;
      throw error;
    } finally {
      release();
    }
  }
  return {
    async file(id, user, allowed) {
      if (!can(user, 'view:safety')) fail('Safety access denied', 403);
      for (const record of await rows('safety_records'))
        if (allowed(record.project_id)) {
          const meta = (record.attachments || []).find((f) => f.id === id);
          if (meta) return { meta, bytes: await readTaskFile(meta) };
        }
      fail('File not found', 404);
    },
    async handle({ method, id, body = {}, user, allowed }) {
      if (!can(user, 'view:safety')) fail('Safety access denied', 403);
      if (method === 'GET')
        return {
          records: (await rows('safety_records')).filter((r) => allowed(r.project_id)),
          can_submit: can(user, 'create:safety'),
          can_review: can(user, 'approve:safety'),
        };
      if (!['POST', 'PATCH'].includes(method)) fail('Method not allowed', 405);
      const created = [];
      try {
        return await transaction(async (db) => {
          let existing = null;
          if (id) {
            existing = (await rows('safety_records', db)).find(
              (r) => r.id === id && allowed(r.project_id),
            );
            if (!existing) fail('Safety item not found', 404);
            if (Number(body.version) !== Number(existing.version))
              fail('Safety item changed. Reopen before saving.', 409);
          } else if (method !== 'POST') fail('Safety item not found', 404);
          const now = new Date().toISOString();
          let row, action, receipt;
          if (!existing) {
            if (!can(user, 'create:safety')) fail('Safety item submission access denied', 403);
            if (
              !allowed(body.project_id) ||
              !(await rows('projects', db)).some((p) => p.id === body.project_id)
            )
              fail('Project access denied', 403);
            receipt = await fieldReceipt(db, user, 'safety', body);
            if (receipt?.prior) return receipt.prior;
            if (
              body.cost_code_id &&
              !(await rows('cost_codes', db)).some(
                (p) => p.id === body.cost_code_id && p.project_id === body.project_id,
              )
            )
              fail('Work package must belong to this project');
            if (!['Hazard', 'Incident', 'Near miss', 'Project risk'].includes(body.type))
              fail('Choose safety item type');
            if (
              ![body.likelihood, body.impact].every(
                (v) => Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= 5,
              )
            )
              fail('Likelihood and impact must be between 1 and 5');
            const occurred_on = day(
              body.occurred_on ||
                new Intl.DateTimeFormat('en-CA', {
                  timeZone: 'Asia/Kathmandu',
                  year: 'numeric',
                  month: '2-digit',
                  day: '2-digit',
                }).format(new Date()),
            );
            if (
              occurred_on >
              new Intl.DateTimeFormat('en-CA', {
                timeZone: 'Asia/Kathmandu',
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
              }).format(new Date())
            )
              fail('Event date cannot be in the future');
            if (day(body.due_date) < occurred_on) fail('Action deadline cannot precede event date');
            row = {
              occurred_on,
              likelihood: Number(body.likelihood),
              impact: Number(body.impact),
              risk_score: Number(body.likelihood) * Number(body.impact),
              id: randomUUID(),
              project_id: body.project_id,
              cost_code_id: body.cost_code_id || null,
              title: text(body.title, 'safety item title', 200),
              type: body.type,
              location: text(body.location, 'site location', 300),
              reference: String(body.reference || '').slice(0, 300),
              control_plan: text(body.control_plan, 'risk description and control plan', 2000),
              responsible_person: text(body.responsible_person, 'responsible person', 200),
              due_date: day(body.due_date),
              status: 'Open',
              requested_by: user.id,
              requested_by_name: user.name,
              created_at: now,
              updated_at: now,
              updated_by: user.id,
              version: 1,
              attachments: [],
              history: [],
            };
            action = 'Open';
          } else {
            row = structuredClone(existing);
            if (body.action === 'review') {
              if (!can(user, 'approve:safety')) fail('Safety approval access denied', 403);
              if (!canReviewSubmission(user, row.requested_by, row.updated_by))
                fail('A different authorized user must review this work', 403);
              if (row.status !== 'Ready for closure')
                fail('Safety item is not awaiting review', 409);
              if (!['Closed', 'Action required'].includes(body.status))
                fail('Choose close or further action');
              row.status = body.status;
              action = body.status;
              row.review_note = text(body.note, 'review findings');
              row.reviewed_by_name = user.name;
              row.reviewed_at = now;
            } else if (body.action === 'correct') {
              if (!can(user, 'create:safety')) fail('Corrective action access denied', 403);
              if (!['Open', 'Action required'].includes(row.status))
                fail('Only open items can be submitted for closure verification', 409);
              row.correction_note = text(body.note, 'corrective work details');
              row.status = 'Ready for closure';
              action = 'Correction submitted';
            } else fail('Invalid safety action');
            row.version++;
            row.updated_at = now;
            row.updated_by = user.id;
          }
          const uploads = await saveTaskFiles(body.attachments, created);
          if (row.attachments.length + uploads.length > 20)
            fail('A safety item may contain up to 20 files');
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
              [user.id, 'safety:' + action, 'safety_records', row.id],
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
