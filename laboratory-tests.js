import { canReviewSubmission } from './public/review-access.js';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { can } from './access.js';
import { saveTaskFiles, removeTaskFiles, readTaskFile } from './task-files.js';

const fail = (message, status = 400) => {
  throw Object.assign(Error(message), { status });
};
const text = (value, label, max = 500) => {
  const result = String(value || '').trim();
  if (!result || result.length > max) fail('Enter a valid ' + label);
  return result;
};
const optional = (value, max = 2000) =>
  String(value || '')
    .trim()
    .slice(0, max);
const day = (value, label) => {
  const result = String(value || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(result) || new Date(result).toISOString().slice(0, 10) !== result)
    fail('Enter a valid ' + label);
  return result;
};
const parameters = (input) => {
  if (!Array.isArray(input) || !input.length || input.length > 20)
    fail('Enter between 1 and 20 test parameters');
  return input.map((item, index) => {
    const result = Number(item.result),
      minimum = item.minimum === '' || item.minimum == null ? null : Number(item.minimum),
      maximum = item.maximum === '' || item.maximum == null ? null : Number(item.maximum);
    if (!Number.isFinite(result)) fail(`Enter a numeric result for parameter ${index + 1}`);
    if (minimum == null && maximum == null)
      fail(`Enter a minimum or maximum limit for parameter ${index + 1}`);
    if (
      (minimum != null && !Number.isFinite(minimum)) ||
      (maximum != null && !Number.isFinite(maximum)) ||
      (minimum != null && maximum != null && minimum > maximum)
    )
      fail(`Enter valid limits for parameter ${index + 1}`);
    const pass = (minimum == null || result >= minimum) && (maximum == null || result <= maximum);
    return {
      name: text(item.name, `parameter ${index + 1} name`, 150),
      unit: text(item.unit, `parameter ${index + 1} unit`, 50),
      result,
      minimum,
      maximum,
      pass,
    };
  });
};

export async function createLaboratoryTests({ pool, memory }) {
  let state = { tests: [], events: [], projects: [] },
    queue = Promise.resolve();
  const local = !pool && process.env.COMMERCE_EPHEMERAL !== 'true',
    file = new URL('./data/laboratory-tests.json', import.meta.url);
  if (local)
    try {
      state = JSON.parse(await readFile(file, 'utf8'));
      const projects = new Map(
        (state.projects || []).map((project) => [
          project.id,
          memory.projects.find((candidate) => candidate.code === project.code)?.id || project.id,
        ]),
      );
      for (const record of state.tests)
        record.project_id = projects.get(record.project_id) || record.project_id;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  memory.laboratory_tests = state.tests;
  memory.laboratory_test_events = state.events;
  const rows = async (table, db = pool) => {
    if (!db) return table === 'laboratory_tests' ? state.tests : state.events;
    const result = (await db.query('SELECT * FROM ' + table)).rows;
    for (const row of result)
      for (const key of ['sampled_date', 'due_date', 'tested_date'])
        if (row[key] instanceof Date) row[key] = row[key].toISOString().slice(0, 10);
    return result;
  };
  const persist = async () => {
    if (!local) return;
    await mkdir(new URL('./data/', import.meta.url), { recursive: true });
    await writeFile(
      new URL('./data/laboratory-tests.tmp', import.meta.url),
      JSON.stringify({
        ...state,
        projects: memory.projects.map((project) => ({ id: project.id, code: project.code })),
      }),
    );
    await rename(new URL('./data/laboratory-tests.tmp', import.meta.url), file);
  };
  const transaction = async (fn) => {
    if (pool) {
      const db = await pool.connect();
      try {
        await db.query('BEGIN');
        await db.query('SELECT pg_advisory_xact_lock(729471)');
        const result = await fn(db);
        await db.query('COMMIT');
        return result;
      } catch (error) {
        await db.query('ROLLBACK');
        if (error.code === '23505') fail('This sample reference already exists', 409);
        throw error;
      } finally {
        db.release();
      }
    }
    let release;
    const prior = queue;
    queue = new Promise((resolve) => (release = resolve));
    await prior;
    const snapshot = structuredClone(state);
    try {
      const result = await fn();
      await persist();
      return result;
    } catch (error) {
      state = snapshot;
      memory.laboratory_tests = state.tests;
      memory.laboratory_test_events = state.events;
      throw error;
    } finally {
      release();
    }
  };
  const insert = async (table, row, db) => {
    if (db) {
      const keys = Object.keys(row),
        values = keys.map((key) =>
          ['parameters', 'attachments', 'snapshot'].includes(key)
            ? JSON.stringify(row[key])
            : row[key],
        );
      await db.query(
        `INSERT INTO ${table}(${keys.join(',')}) VALUES(${keys.map((_, index) => '$' + (index + 1)).join(',')})`,
        values,
      );
    } else (table === 'laboratory_tests' ? state.tests : state.events).push(row);
  };
  const update = async (row, db) => {
    if (db) {
      const keys = Object.keys(row).filter((key) => key !== 'id'),
        values = keys.map((key) =>
          ['parameters', 'attachments'].includes(key) ? JSON.stringify(row[key]) : row[key],
        );
      await db.query(
        `UPDATE laboratory_tests SET ${keys.map((key, index) => key + '=$' + (index + 1)).join(',')} WHERE id=$${keys.length + 1}`,
        [...values, row.id],
      );
    } else
      Object.assign(
        state.tests.find((item) => item.id === row.id),
        row,
      );
  };
  const addEvent = async (record, action, note, user, db) => {
    await insert(
      'laboratory_test_events',
      {
        id: randomUUID(),
        test_id: record.id,
        action,
        status: record.status,
        note: optional(note),
        snapshot: {
          parameters: record.parameters,
          outcome: record.outcome,
          tested_date: record.tested_date,
          report_reference: record.report_reference,
        },
        actor_id: user.id,
        actor_name: user.name,
        created_at: new Date().toISOString(),
      },
      db,
    );
  };
  const safe = async (record, db = pool) => ({
    ...record,
    attachments: (record.attachments || []).map(({ file: _file, ...attachment }) => attachment),
    events: (await rows('laboratory_test_events', db))
      .filter((event) => event.test_id === record.id)
      .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))),
  });
  return {
    async auditRows() {
      return {
        laboratory_tests: await rows('laboratory_tests'),
        laboratory_test_events: await rows('laboratory_test_events'),
      };
    },
    async file(id, user, allowed) {
      if (!can(user, 'view:quality')) fail('Laboratory test access denied', 403);
      for (const record of await rows('laboratory_tests'))
        if (allowed(record.project_id)) {
          const meta = (record.attachments || []).find((attachment) => attachment.id === id);
          if (meta) return { meta, bytes: await readTaskFile(meta) };
        }
      fail('Laboratory evidence not found', 404);
    },
    async handle({ method, id, body = {}, user, allowed }) {
      if (!can(user, 'view:quality')) fail('Laboratory test access denied', 403);
      if (method === 'GET')
        return {
          records: await Promise.all(
            (await rows('laboratory_tests'))
              .filter((record) => allowed(record.project_id))
              .map((record) => safe(record)),
          ),
          can_submit: can(user, 'create:quality'),
          can_review: can(user, 'approve:quality'),
        };
      if (!['POST', 'PATCH'].includes(method)) fail('Method not allowed', 405);
      const created = [];
      try {
        return await transaction(async (db) => {
          const all = await rows('laboratory_tests', db),
            existing = id
              ? all.find((record) => record.id === id && allowed(record.project_id))
              : null,
            now = new Date().toISOString();
          if (id && !existing) fail('Laboratory test not found', 404);
          if (existing && Number(body.version) !== Number(existing.version))
            fail('Laboratory test changed. Refresh before saving.', 409);
          if (!existing) {
            if (!can(user, 'create:quality')) fail('Laboratory test creation denied', 403);
            const inspection = (
              await (db
                ? db.query('SELECT * FROM quality_inspections WHERE id=$1', [body.inspection_id])
                : Promise.resolve({ rows: memory.quality_inspections || [] }))
            ).rows.find((row) => row.id === body.inspection_id);
            if (!inspection || !allowed(inspection.project_id))
              fail('Choose an accessible originating quality inspection');
            const sampleReference = text(body.sample_reference, 'sample reference', 100);
            if (
              all.some(
                (record) =>
                  record.project_id === inspection.project_id &&
                  record.sample_reference.toLowerCase() === sampleReference.toLowerCase(),
              )
            )
              fail('This sample reference already exists', 409);
            const record = {
              id: randomUUID(),
              project_id: inspection.project_id,
              inspection_id: inspection.id,
              sample_reference: sampleReference,
              test_name: text(body.test_name, 'test name', 200),
              standard: text(body.standard, 'test standard / specification', 200),
              laboratory: text(body.laboratory, 'laboratory', 200),
              sample_location: text(body.sample_location, 'sample location', 300),
              sampled_date: day(body.sampled_date, 'sample date'),
              due_date: day(body.due_date, 'result due date'),
              sampled_by: text(body.sampled_by, 'sampled by', 200),
              status: 'Awaiting result',
              outcome: null,
              tested_date: null,
              report_reference: '',
              parameters: [],
              attachments: [],
              version: 1,
              requested_by: user.id,
              requested_by_name: user.name,
              created_at: now,
              updated_by: user.id,
              updated_at: now,
              submitted_by: null,
              submitted_by_name: '',
              submitted_at: null,
              reviewed_by: null,
              reviewed_by_name: '',
              reviewed_at: null,
              review_note: '',
            };
            if (record.due_date < record.sampled_date)
              fail('Result due date cannot precede sample date');
            await insert('laboratory_tests', record, db);
            await addEvent(record, 'Test requested', '', user, db);
            return safe(record, db);
          }
          const record = structuredClone(existing);
          if (body.action === 'submit') {
            if (!can(user, 'create:quality')) fail('Laboratory result submission denied', 403);
            if (!['Awaiting result', 'Returned'].includes(record.status))
              fail('This test is not awaiting results', 409);
            record.parameters = parameters(body.parameters);
            record.outcome = record.parameters.every((parameter) => parameter.pass)
              ? 'Pass'
              : 'Fail';
            record.tested_date = day(body.tested_date, 'test date');
            if (record.tested_date < record.sampled_date)
              fail('Test date cannot precede sample date');
            record.report_reference = text(
              body.report_reference,
              'laboratory report reference',
              100,
            );
            const uploads = await saveTaskFiles(body.attachments, created);
            if (!uploads.length && !record.attachments.length)
              fail('Attach the signed laboratory report or test evidence');
            if (record.attachments.length + uploads.length > 20)
              fail('A laboratory test may contain up to 20 evidence files');
            record.attachments.push(...uploads);
            record.status = 'Pending verification';
            record.submitted_by = user.id;
            record.submitted_by_name = user.name;
            record.submitted_at = now;
            record.reviewed_by = null;
            record.reviewed_by_name = '';
            record.reviewed_at = null;
            record.review_note = '';
            record.version++;
            record.updated_by = user.id;
            record.updated_at = now;
            await update(record, db);
            await addEvent(record, 'Results submitted', body.note, user, db);
            return safe(record, db);
          }
          if (body.action === 'review') {
            if (!can(user, 'approve:quality')) fail('Laboratory verification denied', 403);
            if (record.status !== 'Pending verification')
              fail('This laboratory result is not awaiting verification', 409);
            if (!canReviewSubmission(user, record.submitted_by))
              fail('A different authorized user must verify results', 403);
            if (!['Verified', 'Returned'].includes(body.status))
              fail('Choose Verified or Returned');
            const note = text(body.note, 'verification note', 2000);
            record.status = body.status;
            record.reviewed_by = user.id;
            record.reviewed_by_name = user.name;
            record.reviewed_at = now;
            record.review_note = note;
            record.version++;
            record.updated_by = user.id;
            record.updated_at = now;
            await update(record, db);
            await addEvent(record, body.status, note, user, db);
            return safe(record, db);
          }
          fail('Invalid laboratory test action');
        });
      } catch (error) {
        await removeTaskFiles(created);
        throw error;
      }
    },
  };
}
