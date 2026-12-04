import { randomUUID } from 'node:crypto';
import { can } from './access.js';
import { siteReportDocument } from './site-report-document.js';

const fail = (message, status = 400) => {
  throw Object.assign(Error(message), { status });
};
const date = (value) => {
  const result = String(value || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(result) || new Date(result).toISOString().slice(0, 10) !== result)
    fail('Choose a valid report date');
  return result;
};
const day = (value) => String(value || '').slice(0, 10);
const clean = (value, max = 4000) =>
  String(value || '')
    .trim()
    .slice(0, max);
const number = (value, label) => {
  if (value === '' || value == null) return null;
  const result = Number(value);
  if (!Number.isFinite(result) || result < 0) fail(`${label} must be zero or more`);
  return result;
};
const list = (value, mapper, max = 100) => {
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      fail('Detailed report data is invalid');
    }
  }
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > max) fail('Too many detailed report entries');
  return value.map(mapper);
};
const activityLines = (value) =>
  list(value, (row) => {
    const activity = clean(row?.activity, 300);
    if (!activity) fail('Every activity line needs an activity');
    const planned = number(row.planned_quantity, 'Planned quantity');
    const achieved = number(row.achieved_quantity, 'Achieved quantity');
    return {
      activity,
      location: clean(row.location, 200),
      work_package: clean(row.work_package, 200),
      planned_quantity: planned,
      achieved_quantity: achieved,
      unit: clean(row.unit, 40),
      variance: planned == null || achieved == null ? null : achieved - planned,
      responsible_person: clean(row.responsible_person, 160),
      remarks: clean(row.remarks, 1000),
      source_report_id: clean(row.source_report_id, 80) || null,
    };
  });
const delayLines = (value) =>
  list(value, (row) => {
    const description = clean(row?.description, 1000);
    if (!description) fail('Every delay needs a description');
    return {
      category: clean(row.category, 80) || 'Other',
      description,
      affected_activity: clean(row.affected_activity, 300),
      lost_hours: number(row.lost_hours, 'Lost hours'),
      owner: clean(row.owner, 160),
      corrective_action: clean(row.corrective_action, 1000),
      target_date: row.target_date ? date(row.target_date) : null,
      status: ['Open', 'Resolved'].includes(row.status) ? row.status : 'Open',
    };
  });
const instructionLines = (value) =>
  list(value, (row) => {
    const instruction = clean(row?.instruction, 1000);
    if (!instruction) fail('Every site instruction needs details');
    return {
      reference: clean(row.reference, 100),
      instruction,
      issued_by: clean(row.issued_by, 160),
      responsible_person: clean(row.responsible_person, 160),
      action_due: row.action_due ? date(row.action_due) : null,
      status: ['Open', 'Closed'].includes(row.status) ? row.status : 'Open',
    };
  });
const planLines = (value) =>
  list(value, (row) => {
    const activity = clean(row?.activity, 300);
    if (!activity) fail('Every next-day plan needs an activity');
    return {
      activity,
      location: clean(row.location, 200),
      planned_quantity: number(row.planned_quantity, 'Planned quantity'),
      unit: clean(row.unit, 40),
      planned_workers: number(row.planned_workers, 'Planned workers'),
      materials_equipment: clean(row.materials_equipment, 1000),
      responsible_person: clean(row.responsible_person, 160),
    };
  });
const safeSnapshot = (snapshot) => {
  const copy = structuredClone(snapshot);
  for (const photo of copy.photos || []) delete photo.file;
  return copy;
};
const safe = (row) => ({ ...row, snapshot: safeSnapshot(row.snapshot) });

export function createSiteReportBuilder({ pool, memory, labour, quality, safety, siteResources }) {
  memory.site_report_packages ??= [];
  let queue = Promise.resolve();
  const tableRows = async (table, projectId, db = pool) => {
    if (db) return (await db.query(`SELECT * FROM ${table} WHERE project_id=$1`, [projectId])).rows;
    return (memory[table] || []).filter((row) => row.project_id === projectId);
  };
  const packages = async (db = pool) =>
    db
      ? (
          await db.query(
            'SELECT * FROM site_report_packages ORDER BY report_date DESC,version DESC',
          )
        ).rows
      : memory.site_report_packages;
  const project = async (id, db = pool) =>
    db
      ? (await db.query('SELECT id,name,code,location,manager FROM projects WHERE id=$1', [id]))
          .rows[0]
      : memory.projects.find((item) => item.id === id);
  const company = async (db = pool) => {
    if (!db) return 'Nirman';
    const setting = (await db.query('SELECT settings FROM company_settings WHERE id=1')).rows[0];
    return setting?.settings?.company_name || 'Nirman';
  };
  const snapshot = async (projectRow, reportDate, user, allowed, db = pool) => {
    const progress = (await tableRows('daily_reports', projectRow.id, db))
      .filter((row) => day(row.report_date) === reportDate)
      .map((row) => ({
        id: row.id,
        activity: row.activity,
        quantity: row.quantity,
        unit: row.unit,
        workers: row.workers,
        weather: row.weather,
        notes: row.notes,
        status: row.status,
        milestone_id: row.milestone_id || null,
      }));
    let labourRows = [],
      workers = [];
    if (can(user, 'view:labour')) {
      if (db) {
        labourRows = await tableRows('labour_attendance', projectRow.id, db);
        workers = await tableRows('labour_workers', projectRow.id, db);
      } else {
        const labourData = await labour.auditData();
        labourRows = labourData.labour_attendance.filter((row) => row.project_id === projectRow.id);
        workers = labourData.labour_workers.filter((row) => row.project_id === projectRow.id);
      }
    }
    labourRows = labourRows
      .filter((row) => day(row.work_date) === reportDate && row.status === 'Recorded')
      .map((row) => ({
        id: row.id,
        worker_name: workers.find((worker) => worker.id === row.worker_id)?.name || 'Worker',
        trade: workers.find((worker) => worker.id === row.worker_id)?.trade || '',
        attendance_status: row.attendance_status,
        work_status: row.work_status,
        hours: Number(row.hours || 0),
        overtime_hours: Number(row.overtime_hours || 0),
        work_description: row.work_description || '',
        verification_status: row.verification_status || 'Legacy',
      }));
    let resources;
    if (
      db &&
      [
        'create:equipment',
        'submit:equipment_logs',
        'approve:equipment_logs',
        'create:materials',
        'receive:goods',
        'record:material_use',
      ].some((permission) => can(user, permission))
    )
      resources = {
        equipment: await tableRows('equipment', projectRow.id, db),
        equipment_logs: await tableRows('equipment_logs', projectRow.id, db),
        materials: await tableRows('materials', projectRow.id, db),
        material_transactions: await tableRows('material_transactions', projectRow.id, db),
      };
    else if (!db)
      resources = await siteResources
        .handle({
          path: '/api/site-resources',
          method: 'GET',
          user,
          allowed: (id) => id === projectRow.id && allowed(id),
        })
        .catch(() => ({
          equipment: [],
          equipment_logs: [],
          materials: [],
          material_transactions: [],
        }));
    else
      resources = { equipment: [], equipment_logs: [], materials: [], material_transactions: [] };
    const equipment = (resources.equipment_logs || [])
      .filter((row) => day(row.log_date) === reportDate)
      .map((row) => ({
        id: row.id,
        name:
          (resources.equipment || []).find((item) => item.id === row.equipment_id)?.name ||
          'Equipment',
        status: row.status,
        work_description: row.work_description,
        opening_meter: row.opening_meter,
        closing_meter: row.closing_meter,
        fuel_quantity: row.fuel_quantity,
        approval_status: row.approval_status || 'Approved',
      }));
    const materials = (resources.material_transactions || [])
      .filter((row) => day(row.transaction_date) === reportDate)
      .map((row) => {
        const material = (resources.materials || []).find((item) => item.id === row.material_id);
        return {
          id: row.id,
          material_name: material?.name || 'Material',
          unit: material?.unit || '',
          type: row.type,
          quantity: row.quantity,
          reference: row.reference,
          destination: row.destination || '',
          remarks: row.remarks || '',
        };
      });
    const qualityRows = can(user, 'view:quality')
      ? db
        ? await tableRows('quality_inspections', projectRow.id, db)
        : (await quality.handle({ path: '/api/quality', method: 'GET', user, allowed })).records
      : [];
    const safetyRows = can(user, 'view:safety')
      ? db
        ? await tableRows('safety_records', projectRow.id, db)
        : (await safety.handle({ path: '/api/safety', method: 'GET', user, allowed })).records
      : [];
    const qualityItems = qualityRows
      .filter((row) => day(row.created_at) === reportDate || day(row.updated_at) === reportDate)
      .map((row) => ({
        id: row.id,
        kind: 'Quality',
        title: row.title,
        status: row.status,
        responsible_person: row.responsible_person,
      }));
    const safetyItems = safetyRows
      .filter((row) => day(row.occurred_on) === reportDate || day(row.updated_at) === reportDate)
      .map((row) => ({
        id: row.id,
        kind: 'Safety',
        title: row.title,
        status: row.status,
        responsible_person: row.responsible_person,
      }));
    const reports = (await tableRows('daily_reports', projectRow.id, db)).filter(
      (row) => day(row.report_date) === reportDate,
    );
    const photos = reports.flatMap((row) =>
      (row.attachments || []).map((attachment) => ({
        ...attachment,
        report_id: row.id,
        caption: row.activity,
      })),
    );
    const tasks = (await tableRows('tasks', projectRow.id, db))
      .filter((row) => day(row.completed_at) === reportDate || day(row.due_date) === reportDate)
      .map(({ id, title, assignee, due_date, priority, status }) => ({
        id,
        title,
        assignee,
        due_date: day(due_date),
        priority,
        status,
      }));
    return {
      project: {
        id: projectRow.id,
        name: projectRow.name,
        code: projectRow.code,
        location: projectRow.location,
        manager: projectRow.manager,
      },
      report_date: reportDate,
      captured_at: new Date().toISOString(),
      progress,
      labour: {
        summary: {
          workers: new Set(labourRows.map((row) => row.worker_name)).size,
          entries: labourRows.length,
          hours: labourRows.reduce((sum, row) => sum + row.hours, 0),
          overtime_hours: labourRows.reduce((sum, row) => sum + row.overtime_hours, 0),
        },
        rows: labourRows,
      },
      equipment,
      materials,
      safety: safetyItems,
      quality: qualityItems,
      tasks,
      photos,
    };
  };
  const transaction = async (fn) => {
    if (pool) {
      const db = await pool.connect();
      try {
        await db.query('BEGIN');
        await db.query('SELECT pg_advisory_xact_lock(729660)');
        const result = await fn(db);
        await db.query('COMMIT');
        return result;
      } catch (error) {
        await db.query('ROLLBACK');
        if (error.code === '23505')
          fail('A draft or pending report already exists for this project and date', 409);
        throw error;
      } finally {
        db.release();
      }
    }
    let release;
    const previous = queue;
    queue = new Promise((resolve) => (release = resolve));
    await previous;
    const before = structuredClone(memory.site_report_packages);
    try {
      return await fn();
    } catch (error) {
      memory.site_report_packages = before;
      throw error;
    } finally {
      release();
    }
  };
  const save = async (row, exists, db) => {
    if (db) {
      const keys = Object.keys(row).filter((key) => key !== 'id');
      if (exists)
        await db.query(
          `UPDATE site_report_packages SET ${keys.map((key, index) => key + '=$' + (index + 1)).join(',')} WHERE id=$${keys.length + 1}`,
          [
            ...keys.map((key) => (key === 'snapshot' ? JSON.stringify(row[key]) : row[key])),
            row.id,
          ],
        );
      else
        await db.query(
          `INSERT INTO site_report_packages(id,${keys.join(',')}) VALUES($1,${keys.map((_, index) => '$' + (index + 2)).join(',')})`,
          [
            row.id,
            ...keys.map((key) => (key === 'snapshot' ? JSON.stringify(row[key]) : row[key])),
          ],
        );
    } else if (exists)
      Object.assign(
        memory.site_report_packages.find((item) => item.id === row.id),
        row,
      );
    else memory.site_report_packages.push(row);
  };
  return {
    async document(id, format, user, allowed) {
      if (!can(user, 'create:daily_reports') && !can(user, 'approve:daily_reports'))
        fail('Daily report access denied', 403);
      const row = (await packages()).find((item) => item.id === id);
      if (!row || !allowed(row.project_id)) fail('Generated report not found', 404);
      return siteReportDocument(row, await company(), format);
    },
    async handle({ method, id, body = {}, user, allowed }) {
      if (!can(user, 'create:daily_reports') && !can(user, 'approve:daily_reports'))
        fail('Daily report access denied', 403);
      if (method === 'GET') {
        const projectId = body.project_id || '';
        if (projectId && !allowed(projectId)) fail('Project access denied', 403);
        return {
          records: (await packages())
            .filter(
              (row) => allowed(row.project_id) && (!projectId || row.project_id === projectId),
            )
            .map(safe),
          can_create: can(user, 'create:daily_reports'),
          can_review: can(user, 'approve:daily_reports'),
        };
      }
      if (method === 'POST') {
        if (!can(user, 'create:daily_reports')) fail('Report creation access denied', 403);
        const projectId = body.project_id;
        if (!allowed(projectId)) fail('Project access denied', 403);
        const reportDate = date(body.report_date),
          today = new Date(Date.now() + 20700000).toISOString().slice(0, 10);
        if (reportDate > today) fail('Site reports cannot be generated for a future date');
        return transaction(async (db) => {
          const projectRow = await project(projectId, db);
          if (!projectRow) fail('Project not found', 404);
          const all = await packages(db);
          if (
            all.some(
              (row) =>
                row.project_id === projectId &&
                day(row.report_date) === reportDate &&
                ['Draft', 'Pending'].includes(row.status),
            )
          )
            fail('Open the existing draft or pending report for this date', 409);
          const version =
            all
              .filter((row) => row.project_id === projectId && day(row.report_date) === reportDate)
              .reduce((maximum, row) => Math.max(maximum, Number(row.version)), 0) + 1;
          const captured = await snapshot(projectRow, reportDate, user, allowed, db);
          const row = {
            id: randomUUID(),
            project_id: projectId,
            report_date: reportDate,
            version,
            revision: 1,
            status: 'Draft',
            executive_summary:
              clean(body.executive_summary) ||
              `${captured.progress.length} progress record(s), ${captured.labour.summary.workers} worker(s), ${captured.equipment.length} equipment log(s) and ${captured.materials.length} material movement(s) were captured.`,
            lookahead: clean(body.lookahead),
            delay_notes: clean(body.delay_notes),
            activity_lines: captured.progress.map((item) => ({
              activity: item.activity,
              location: '',
              work_package: '',
              planned_quantity: null,
              achieved_quantity: item.quantity == null ? null : Number(item.quantity),
              unit: item.unit || '',
              variance: null,
              responsible_person: '',
              remarks: item.notes || '',
              source_report_id: item.id,
            })),
            delays: [],
            site_instructions: [],
            tomorrow_plan: [],
            snapshot: captured,
            created_by: user.id,
            created_by_name: user.name,
            created_at: new Date().toISOString(),
            submitted_at: null,
            reviewed_by: null,
            reviewed_by_name: null,
            reviewed_at: null,
            review_note: '',
          };
          await save(row, false, db);
          if (db)
            await db.query(
              "INSERT INTO audit_log(user_id,action,entity,entity_id) VALUES($1,'generate','site_report_packages',$2)",
              [user.id, row.id],
            );
          return safe(row);
        });
      }
      if (method !== 'PATCH' || !id) fail('Method not allowed', 405);
      return transaction(async (db) => {
        const row = (await packages(db)).find((item) => item.id === id);
        if (!row || !allowed(row.project_id)) fail('Generated report not found', 404);
        if (Number(body.revision) !== Number(row.revision))
          fail('Report changed. Refresh before saving.', 409);
        const next = { ...row, revision: Number(row.revision) + 1 };
        let action;
        if (body.action === 'save') {
          if (row.status !== 'Draft' || row.created_by !== user.id)
            fail('Only the draft owner can edit this report', 403);
          next.executive_summary = clean(body.executive_summary);
          next.lookahead = clean(body.lookahead);
          next.delay_notes = clean(body.delay_notes);
          if (body.activity_lines !== undefined)
            next.activity_lines = activityLines(body.activity_lines);
          if (body.delays !== undefined) next.delays = delayLines(body.delays);
          if (body.site_instructions !== undefined)
            next.site_instructions = instructionLines(body.site_instructions);
          if (body.tomorrow_plan !== undefined) next.tomorrow_plan = planLines(body.tomorrow_plan);
          if (!next.executive_summary) fail('Enter an executive summary');
          action = 'update_draft';
        } else if (body.action === 'submit') {
          if (row.status !== 'Draft' || row.created_by !== user.id)
            fail('Only the draft owner can submit this report', 403);
          if (!row.executive_summary) fail('Save an executive summary before submitting');
          next.status = 'Pending';
          next.submitted_at = new Date().toISOString();
          action = 'submit';
        } else if (['approve', 'reject'].includes(body.action)) {
          if (!can(user, 'approve:daily_reports')) fail('Report approval access denied', 403);
          if (row.status !== 'Pending') fail('Report is not awaiting review', 409);
          if (row.created_by === user.id)
            fail('A different authorized user must review this report', 403);
          const note = clean(body.review_note, 2000);
          if (body.action === 'reject' && !note) fail('Enter a rejection reason');
          next.status = body.action === 'approve' ? 'Approved' : 'Rejected';
          next.reviewed_by = user.id;
          next.reviewed_by_name = user.name;
          next.reviewed_at = new Date().toISOString();
          next.review_note = note;
          action = body.action;
        } else fail('Choose a report action');
        await save(next, true, db);
        if (db)
          await db.query(
            'INSERT INTO audit_log(user_id,action,entity,entity_id) VALUES($1,$2,$3,$4)',
            [user.id, action, 'site_report_packages', row.id],
          );
        return safe(next);
      });
    },
  };
}
