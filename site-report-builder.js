import { workStageCatalogue } from './work-stage-catalogue.js';
import { canReviewSubmission } from './public/review-access.js';
import { randomUUID } from 'node:crypto';
import { can } from './access.js';
import { saveReportMedia, removeReportMedia } from './report-media.js';
import { siteReportDocument } from './site-report-document.js';
import {
  reportAttendance,
  reportEquipment,
  reportMaterialBalances,
  reportWorkLines,
} from './daily-site-report-sources.js';
import { siteFormatRows, siteReportSections } from './public/daily-site-report-format.js';
import { kathmanduToday } from './public/ui-utils.js';

const fail = (message, status = 400) => {
  throw Object.assign(Error(message), { status });
};
const date = (value) => {
  const result = String(value || '').slice(0, 10);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(result) ||
    !Number.isFinite(Date.parse(result)) ||
    new Date(result).toISOString().slice(0, 10) !== result
  )
    fail('Choose a valid report date');
  return result;
};
const day = (value) => String(value || '').slice(0, 10);
const clean = (value, max = 4000) =>
  String(value || '')
    .trim()
    .slice(0, max);
const number = (value, label, signed = false) => {
  if (value === '' || value == null) return null;
  const result = Number(value);
  if (
    !['string', 'number'].includes(typeof value) ||
    !Number.isFinite(result) ||
    (!signed && result < 0)
  )
    fail(signed ? label + ' must be a number' : label + ' must be zero or more');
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
      boq_item: clean(row.boq_item, 100),
      side: clean(row.side, 60),
      chainage_from: clean(row.chainage_from, 200),
      chainage_to: clean(row.chainage_to, 200),
      planned_quantity: planned,
      achieved_quantity: achieved,
      unit: clean(row.unit, 40),
      variance: planned == null || achieved == null ? null : achieved - planned,
      responsible_person: clean(row.responsible_person, 160),
      remarks: clean(row.remarks, 1000),
      source_report_id: clean(row.source_report_id, 80) || null,
      milestone_id: clean(row.milestone_id, 80) || null,
      task_id: clean(row.task_id, 80) || null,
      report_context: row.report_context === 'true' || row.report_context === true,
    };
  });
function formatFields(value, current) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    fail('Invalid site report sections');
  const result = { ...current };
  for (const { key, fields, editorFields = [] } of siteReportSections) {
    if (key === 'activity' || key === 'manpower' || !Object.hasOwn(value, key)) continue;
    result[key] = list(
      value[key],
      (row) => {
        if (!row || typeof row !== 'object' || Array.isArray(row)) fail('Invalid site report row');
        const output = {};
        for (const [field, label, , type] of [...fields, ...editorFields]) {
          if (type === 'computed') continue;
          const input = row[field];
          output[field] = ['count', 'number', 'signed'].includes(type)
            ? number(input, label, type === 'signed')
            : clean(input, type === 'note' ? 1000 : 200);
          if (type === 'count' && output[field] != null && !Number.isSafeInteger(output[field]))
            fail(label + ' must be a whole number');
        }
        if (!output[fields[0][0]])
          fail('Enter ' + fields[0][1].toLowerCase() + ' for each ' + key + ' row');
        return output;
      },
      500,
    );
  }
  return result;
}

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
const canRead = (user) =>
  ['create:daily_reports', 'verify:site_reports', 'approve:daily_reports'].some((permission) =>
    can(user, permission),
  );
const canEdit = (row, user) =>
  row.status === 'Draft' &&
  (can(user, 'verify:site_reports') ||
    (row.created_by === user.id && can(user, 'create:daily_reports')));
function sourceFormat(captured, current = {}) {
  const format = siteFormatRows({ snapshot: captured });
  return {
    ...format,
    ...current,
    ...captured.workforce,
    equipment: captured.equipment_summary,
    materials: captured.material_balances,
    inspections: format.inspections,
  };
}
function sourceSummary(captured) {
  const working = captured.equipment_summary.filter((row) => row.status === 'Working').length;
  const idle = captured.equipment_summary.filter((row) => row.status === 'Idle').length;
  return `${captured.works.length} work line(s), ${working} working equipment, ${idle} idle equipment and ${captured.material_balances.length} material line(s) for this date.`;
}

export function createSiteReportBuilder({ pool, memory, labour, quality, safety, siteResources }) {
  memory.site_report_packages ??= [];
  let queue = Promise.resolve();
  const tableRows = async (table, projectId, db = pool) => {
    if (db) return (await db.query(`SELECT * FROM ${table} WHERE project_id=$1`, [projectId])).rows;
    return (memory[table] || []).filter((row) => row.project_id === projectId);
  };
  const contextLine = async (body, projectId, db) => {
    const { milestone_id: milestoneId, task_id: taskId } = body;
    if (!milestoneId && !taskId) return null;
    const task =
      taskId && (await tableRows('tasks', projectId, db)).find((row) => row.id === taskId);
    const stage =
      milestoneId &&
      (await tableRows('project_milestones', projectId, db)).find((row) => row.id === milestoneId);
    if ((taskId && !task) || (milestoneId && !stage))
      fail('Stage or task not found in this project', 404);
    return {
      activity: clean(task ? task.title : stage.title, 300),
      milestone_id: stage?.id || null,
      task_id: task?.id || null,
      report_context: true,
    };
  };
  const withContext = (lines, context) => {
    if (
      !context ||
      lines.some((line) =>
        context.task_id
          ? line.task_id === context.task_id
          : line.milestone_id === context.milestone_id,
      )
    )
      return lines;
    if (lines.length >= 100) fail('The report already has 100 activity lines');
    return [context, ...lines];
  };
  const packages = async (db = pool) =>
    db
      ? (
          await db.query(
            'SELECT * FROM site_report_packages ORDER BY report_date DESC,version DESC',
          )
        ).rows
      : memory.site_report_packages;
  const reportById = async (id, db = pool) =>
    db
      ? (await db.query('SELECT * FROM site_report_packages WHERE id::text=$1', [id])).rows[0]
      : memory.site_report_packages.find((row) => row.id === id);
  const project = async (id, db = pool) =>
    db
      ? (
          await db.query(
            'SELECT id,name,code,client,location,manager,review_settings FROM projects WHERE id=$1',
            [id],
          )
        ).rows[0]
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
    const labourData = db ? null : await labour.auditData();
    let labourRows = db
      ? await tableRows('labour_attendance', projectRow.id, db)
      : labourData.labour_attendance.filter((row) => row.project_id === projectRow.id);
    const workers = db
      ? await tableRows('labour_workers', projectRow.id, db)
      : labourData.labour_workers.filter((row) => row.project_id === projectRow.id);
    const workerById = new Map(workers.map((row) => [row.id, row]));
    labourRows = labourRows
      .filter((row) => day(row.work_date) === reportDate && row.status === 'Recorded')
      .map((row) => ({
        id: row.id,
        worker_id: row.worker_id,
        worker_name: workerById.get(row.worker_id)?.name || 'Worker',
        trade: workerById.get(row.worker_id)?.trade || '',
        report_skill: workerById.get(row.worker_id)?.report_skill,
        report_gender: workerById.get(row.worker_id)?.report_gender,
        report_designation: workerById.get(row.worker_id)?.report_designation,
        milestone_id: row.milestone_id,
        stage_title: row.stage_title,
        attendance_status: row.attendance_status,
        work_status: row.work_status,
        hours: Number(row.hours || 0),
        overtime_hours: Number(row.overtime_hours || 0),
        work_description: row.work_description || '',
        verification_status: row.verification_status || 'Legacy',
      }));
    const stages = await tableRows('project_milestones', projectRow.id, db);
    const groups = await tableRows('attendance', projectRow.id, db);
    const subcontractAttendance = await tableRows('subcontract_attendance', projectRow.id, db);
    const subcontractWorkers = await tableRows('subcontract_workers', projectRow.id, db);
    const subcontractOrders = await tableRows('subcontract_orders', projectRow.id, db);
    const measurements = await tableRows('work_measurements', projectRow.id, db);
    const items = await tableRows('boq_items', projectRow.id, db);
    const resources = db
      ? {
          equipment_logs: await tableRows('equipment_logs', projectRow.id, db),
          materials: await tableRows('materials', projectRow.id, db),
          material_transactions: await tableRows('material_transactions', projectRow.id, db),
          material_use_events: await tableRows('material_use_events', projectRow.id, db),
          equipment_transfers: (
            await db.query(
              'SELECT * FROM equipment_transfers WHERE from_project_id=$1 OR to_project_id=$1',
              [projectRow.id],
            )
          ).rows,
          equipment: (
            await db.query(
              'SELECT id,name,project_id,meter_unit,active,deployed_date FROM equipment e WHERE project_id=$1 OR EXISTS (SELECT 1 FROM equipment_transfers t WHERE t.equipment_id=e.id AND (t.from_project_id=$1 OR t.to_project_id=$1)) OR EXISTS (SELECT 1 FROM equipment_logs l WHERE l.equipment_id=e.id AND l.project_id=$1 AND l.log_date=$2)',
              [projectRow.id, reportDate],
            )
          ).rows,
        }
      : await siteResources.handle({
          path: '/api/site-resources',
          method: 'GET',
          user,
          allowed: (id) => id === projectRow.id && allowed(id),
        });
    if (!db && memory.equipment) {
      const relevant = new Set(
        [...(resources.equipment_transfers || []), ...(resources.equipment_logs || [])].map(
          (row) => row.equipment_id,
        ),
      );
      const inventory = new Map((resources.equipment || []).map((row) => [row.id, row]));
      for (const row of memory.equipment)
        if (!inventory.has(row.id) && relevant.has(row.id)) inventory.set(row.id, row);
      resources.equipment = [...inventory.values()];
    }
    const subcontractById = new Map(subcontractWorkers.map((row) => [row.id, row]));
    const orderById = new Map(subcontractOrders.map((row) => [row.id, row]));
    const stageById = new Map(stages.map((row) => [row.id, row]));
    const externalAttendance = subcontractAttendance
      .filter((row) => day(row.work_date) === reportDate && row.verification_status !== 'Returned')
      .map((row) => {
        const worker = subcontractById.get(row.worker_id);
        const order = orderById.get(row.subcontract_order_id);
        return {
          ...row,
          trade: worker?.trade,
          worker_name: worker?.name,
          contractor: order?.subcontractor_name,
          work_order: order?.work_order_no,
          stage_title: stageById.get(row.milestone_id)?.title,
          subcontract: true,
          work_status: 'Working',
        };
      });
    const workforce = reportAttendance(
      labourRows,
      groups.filter((row) => day(row.work_date) === reportDate),
      externalAttendance,
    );
    const equipment = (resources.equipment_logs || [])
      .filter((row) => day(row.log_date) === reportDate && row.approval_status !== 'Rejected')
      .map((row) => {
        const machine = (resources.equipment || []).find((item) => item.id === row.equipment_id);
        return {
          id: row.id,
          equipment_id: row.equipment_id,
          created_at: row.created_at,
          milestone_id: row.milestone_id,
          name: machine?.name || 'Equipment',
          meter_unit: machine?.meter_unit || row.meter_unit,
          work_hours: row.work_hours,
          status: row.status,
          work_description: row.work_description,
          opening_meter: row.opening_meter,
          closing_meter: row.closing_meter,
          fuel_quantity: row.fuel_quantity,
          approval_status: row.approval_status || 'Approved',
        };
      });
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
        client: projectRow.client,
        location: projectRow.location,
        manager: projectRow.manager,
      },
      report_date: reportDate,
      company_name: await company(db),
      captured_at: new Date().toISOString(),
      progress,
      labour: {
        summary: {
          workers: new Set(
            labourRows
              .filter((row) => ['Present', 'Half day'].includes(row.attendance_status))
              .map((row) => row.worker_id),
          ).size,
          entries: labourRows.length,
          hours: labourRows.reduce((sum, row) => sum + row.hours, 0),
          overtime_hours: labourRows.reduce((sum, row) => sum + row.overtime_hours, 0),
        },
        rows: can(user, 'view:labour') ? labourRows : [],
      },
      equipment,
      materials,
      material_balances: reportMaterialBalances(resources, reportDate),
      workforce,
      equipment_summary: reportEquipment(
        resources.equipment || [],
        resources.equipment_transfers || [],
        equipment,
        projectRow.id,
        reportDate,
      ),
      works: reportWorkLines({
        progress,
        stages,
        attendance: [...labourRows, ...externalAttendance],
        logs: equipment,
        measurements: measurements.filter(
          (row) => day(row.measurement_date) === reportDate && row.status === 'Approved',
        ),
        items,
        date: reportDate,
        timeZone: projectRow.review_settings?.time_zone || 'Asia/Kathmandu',
      }),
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
      const jsonColumns = [
        'snapshot',
        'site_format',
        'activity_lines',
        'delays',
        'site_instructions',
        'tomorrow_plan',
      ];
      const values = keys.map((key) =>
        jsonColumns.includes(key) ? JSON.stringify(row[key]) : row[key],
      );
      if (exists)
        await db.query(
          `UPDATE site_report_packages SET ${keys.map((key, index) => key + '=$' + (index + 1)).join(',')} WHERE id=$${keys.length + 1}`,
          [...values, row.id],
        );
      else
        await db.query(
          `INSERT INTO site_report_packages(id,${keys.join(',')}) VALUES($1,${keys.map((_, index) => '$' + (index + 2)).join(',')})`,
          [row.id, ...values],
        );
    } else if (exists)
      Object.assign(
        memory.site_report_packages.find((item) => item.id === row.id),
        row,
      );
    else memory.site_report_packages.push(row);
  };
  return {
    async media(id, reportId, user, allowed) {
      if (!canRead(user)) fail('Daily report access denied', 403);
      const row = await reportById(reportId);
      if (!row || !allowed(row.project_id)) fail('Report attachment not found', 404);
      const attachment = (row.snapshot.photos || []).find(
        (photo) => photo.id === id && photo.report_id === row.id,
      );
      if (!attachment) fail('Report attachment not found', 404);
      return attachment;
    },
    async document(id, format, user, allowed) {
      if (!canRead(user)) fail('Daily report access denied', 403);
      const row = await reportById(id);
      if (!row || !allowed(row.project_id)) fail('Generated report not found', 404);
      if (format === 'pdf' && row.status !== 'Approved')
        fail('The approved PDF is available after report approval', 409);
      return siteReportDocument(row, row.snapshot.company_name || (await company()), format);
    },
    async handle({ method, id, body = {}, user, allowed }) {
      if (!canRead(user)) fail('Daily report access denied', 403);
      if (method === 'GET') {
        const projectId = body.project_id || '';
        const reportDate = body.report_date ? date(body.report_date) : '';
        if (projectId && !allowed(projectId)) fail('Project access denied', 403);
        return {
          records: (await packages())
            .filter(
              (row) =>
                allowed(row.project_id) &&
                (!projectId || row.project_id === projectId) &&
                (!reportDate || day(row.report_date) === reportDate) &&
                (!body.milestone_id ||
                  (row.activity_lines || row.snapshot.works || []).some(
                    (line) => line.milestone_id === body.milestone_id,
                  )),
            )
            .map(safe),
          work_stages:
            can(user, 'create:daily_reports') && !projectId
              ? (await workStageCatalogue(pool, memory)).filter((stage) =>
                  allowed(stage.project_id),
                )
              : [],
          can_create: can(user, 'create:daily_reports'),
          can_verify: can(user, 'verify:site_reports'),
          can_mark_no_work: can(user, 'manage:timeline'),
          can_review: can(user, 'approve:daily_reports'),
        };
      }
      if (method === 'POST') {
        if (!can(user, 'create:daily_reports')) fail('Report creation access denied', 403);
        const projectId = body.project_id;
        if (typeof projectId !== 'string' || !projectId) fail('Choose a project');
        if (!allowed(projectId)) fail('Project access denied', 403);
        const reportDate = date(body.report_date),
          today = kathmanduToday();
        if (reportDate > today) fail('Site reports cannot be generated for a future date');
        return transaction(async (db) => {
          const projectRow = await project(projectId, db);
          if (!projectRow) fail('Project not found', 404);
          const context = await contextLine(body, projectId, db);
          const all = await packages(db);
          const existing = all.find(
            (row) =>
              row.project_id === projectId &&
              day(row.report_date) === reportDate &&
              ['Draft', 'Pending'].includes(row.status),
          );
          if (existing) {
            if (body.resume !== true)
              fail('Open the existing draft or pending report for this date', 409);
            if (!context || !canEdit(existing, user) || existing.day_status === 'No work')
              return safe(existing);
            const lines = existing.activity_lines || existing.snapshot.works || [];
            const updated = withContext(lines, context);
            if (updated === lines) return safe(existing);
            const next = {
              ...existing,
              activity_lines: updated,
              revision: Number(existing.revision) + 1,
            };
            await save(next, true, db);
            if (db)
              await db.query(
                "INSERT INTO audit_log(user_id,action,entity,entity_id) VALUES($1,'add_report_context','site_report_packages',$2)",
                [user.id, next.id],
              );
            return safe(next);
          }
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
            day_status: 'Normal',
            no_work_reason: '',
            executive_summary: clean(body.executive_summary) || sourceSummary(captured),
            lookahead: clean(body.lookahead),
            delay_notes: clean(body.delay_notes),
            activity_lines: withContext(captured.works, context),
            delays: [],
            site_instructions: [],
            tomorrow_plan: [],
            snapshot: captured,
            site_format: sourceFormat(captured),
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
      const createdMedia = [];
      return transaction(async (db) => {
        const row = await reportById(id, db);
        if (!row || !allowed(row.project_id)) fail('Generated report not found', 404);
        if (Number(body.revision) !== Number(row.revision))
          fail('Report changed. Refresh before saving.', 409);
        const next = { ...row, revision: Number(row.revision) + 1 };
        let action;
        if (body.action === 'save') {
          if (!canEdit(row, user)) fail('Draft editing access denied', 403);
          next.executive_summary = clean(body.executive_summary);
          next.lookahead = clean(body.lookahead);
          next.delay_notes = clean(body.delay_notes);
          if (body.activity_lines !== undefined)
            next.activity_lines = activityLines(body.activity_lines);
          if (body.delays !== undefined) next.delays = delayLines(body.delays);
          if (body.site_instructions !== undefined)
            next.site_instructions = instructionLines(body.site_instructions);
          if (body.tomorrow_plan !== undefined) next.tomorrow_plan = planLines(body.tomorrow_plan);
          if (body.site_format !== undefined)
            next.site_format = formatFields(body.site_format, row.site_format);
          if (!next.executive_summary) fail('Enter an executive summary');
          if (
            body.attachments != null &&
            (!Array.isArray(body.attachments) || body.attachments.length)
          ) {
            const attached = await saveReportMedia(body.attachments, createdMedia);
            next.snapshot = {
              ...row.snapshot,
              photos: [
                ...(row.snapshot.photos || []),
                ...attached.map((photo) => ({ ...photo, report_id: row.id })),
              ],
            };
          }
          action = 'update_draft';
        } else if (body.action === 'refresh_sources') {
          if (!canEdit(row, user)) fail('Draft editing access denied', 403);
          const projectRow = await project(row.project_id, db);
          const captured = await snapshot(projectRow, day(row.report_date), user, allowed, db);
          next.snapshot = captured;
          next.activity_lines = (row.activity_lines || [])
            .filter((line) => line.report_context)
            .reduce((lines, line) => withContext(lines, line), captured.works);
          next.snapshot.photos.push(
            ...(row.snapshot.photos || []).filter((photo) => photo.report_id === row.id),
          );
          next.site_format = sourceFormat(captured, row.site_format);
          if (
            row.snapshot.equipment_summary &&
            row.executive_summary === sourceSummary(row.snapshot)
          )
            next.executive_summary = sourceSummary(captured);
          action = 'refresh_sources';
        } else if (body.action === 'day_status') {
          if (!can(user, 'manage:timeline')) fail('Project management access is required', 403);
          if (row.status !== 'Draft') fail('Only a draft can be marked as no work', 409);
          if (!['Normal', 'No work'].includes(body.day_status)) fail('Select a valid work status');
          next.day_status = body.day_status;
          next.no_work_reason =
            body.day_status === 'No work' ? clean(body.no_work_reason, 1000) : '';
          if (body.day_status === 'No work' && !next.no_work_reason)
            fail('Enter the reason no work was performed');
          action = 'update_day_status';
        } else if (body.action === 'submit') {
          if (!can(user, 'verify:site_reports'))
            fail('Site report verification access denied', 403);
          if (row.status !== 'Draft') fail('This report is not a draft', 409);
          if (!row.executive_summary) fail('Save an executive summary before submitting');
          next.status = 'Pending';
          next.submitted_at = new Date().toISOString();
          next.verified_by = user.id;
          next.verified_by_name = user.name;
          next.verification_note = clean(body.verification_note, 2000);
          action = 'verify_and_submit';
        } else if (['approve', 'reject'].includes(body.action)) {
          if (!can(user, 'approve:daily_reports')) fail('Report approval access denied', 403);
          if (row.status !== 'Pending') fail('Report is not awaiting review', 409);
          if (!canReviewSubmission(user, row.created_by, row.verified_by))
            fail('An approver must be different from the preparer and verifier', 403);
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
      }).catch(async (error) => {
        await removeReportMedia(createdMedia);
        throw error;
      });
    },
  };
}
