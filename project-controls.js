import { workStageCatalogue } from './work-stage-catalogue.js';
import { canReviewSubmission } from './public/review-access.js';
import { siblingShares } from './package-progress.js';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { can } from './access.js';
import { kathmanduToday } from './public/ui-utils.js';
import ExcelJS from 'exceljs';
const fail = (message, status = 400) => {
  throw Object.assign(Error(message), { status });
};
const text = (v, label, max = 1000) => {
  if (typeof v !== 'string' || !v.trim() || v.trim().length > max) fail('Enter a valid ' + label);
  return v.trim();
};
const optional = (v, max = 2000) =>
  String(v || '')
    .trim()
    .slice(0, max);
const number = (v, label, min = 0) => {
  const n = Number(v);
  if (v == null || v === '' || !Number.isFinite(n) || n < min) fail('Enter a valid ' + label);
  return n;
};
const day = (v) => {
  if (
    typeof v !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(v) ||
    !Number.isFinite(Date.parse(v)) ||
    new Date(v).toISOString().slice(0, 10) !== v
  )
    fail('Enter a valid date');
  return v;
};
const cellValue = (v) =>
  v == null || v === '' ? undefined : v && typeof v === 'object' ? (v.result ?? v.text ?? '') : v;
async function previewWorkbook(body) {
  if (typeof body.filename !== 'string' || !body.filename.toLowerCase().endsWith('.xlsx'))
    fail('Save legacy .xls files as .xlsx before importing');
  if (typeof body.content !== 'string' || !body.content.startsWith('data:'))
    fail('Choose an Excel .xlsx BOQ file');
  const encoded = body.content.split(',')[1] || '',
    buffer = Buffer.from(encoded, 'base64');
  if (!buffer.length || buffer.length > 5000000 || buffer[0] !== 0x50 || buffer[1] !== 0x4b)
    fail('Invalid or oversized .xlsx file');
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer);
  } catch {
    fail('The workbook could not be read. Save it again as .xlsx and retry.');
  }
  const sheet = workbook.worksheets[0];
  if (!sheet) fail('The workbook has no worksheet');
  let header = 0;
  sheet.eachRow((row, n) => {
    const values = row.values.slice(1).map((v) =>
      String(cellValue(v) || '')
        .trim()
        .toLowerCase(),
    );
    if (
      !header &&
      values.some((v) => v.includes('description')) &&
      values.some((v) => v === 'unit' || v.includes('unit')) &&
      values.some((v) => v.includes('qty') || v.includes('quantity'))
    )
      header = n;
  });
  if (!header) fail('Could not find Description, Unit and Quantity columns');
  const sections = [],
    items = [];
  let current = null,
    sequence = 0;
  for (let n = header + 1; n <= sheet.rowCount; n++) {
    const row = sheet.getRow(n),
      a = String(cellValue(row.getCell(1).value) || '').trim(),
      description = String(cellValue(row.getCell(2).value) || '').trim(),
      unit = String(cellValue(row.getCell(3).value) || '').trim(),
      qty = Number(cellValue(row.getCell(4).value)),
      rate = Number(cellValue(row.getCell(5).value));
    if (!description && !a) continue;
    const subtotal = /^(sub\s*total|total|vat|grand total)/i.test(description);
    if (
      !unit &&
      !Number.isFinite(qty) &&
      !Number.isFinite(rate) &&
      !subtotal &&
      a &&
      /^(?:[A-Z]\.|\d+(?:\.\d+)*\.?)/i.test(a)
    ) {
      current = {
        key: 'S' + (sections.length + 1),
        code: a.replace(/[^A-Za-z0-9.\-]/g, '').slice(0, 50) || 'S' + (sections.length + 1),
        name: (description || a).slice(0, 200),
        source_row: n,
      };
      sections.push(current);
      sequence = 0;
      continue;
    }
    if (
      unit &&
      Number.isFinite(qty) &&
      qty > 0 &&
      Number.isFinite(rate) &&
      rate >= 0 &&
      !subtotal
    ) {
      if (!current) {
        current = {
          key: 'S' + (sections.length + 1),
          code: 'GENERAL',
          name: 'General BOQ items',
          source_row: n,
        };
        sections.push(current);
        sequence = 0;
      }
      sequence++;
      items.push({
        section_key: current.key,
        item_no: (a || current.code + '.' + sequence).slice(0, 50),
        description: description.slice(0, 1000),
        unit: unit.slice(0, 30),
        quantity: qty,
        rate,
        amount: Number(cellValue(row.getCell(6).value)) || Math.round(qty * rate * 100) / 100,
        source_row: n,
      });
    }
  }
  if (!items.length) fail('No measurable BOQ rows were found');
  if (items.length > 5000 || sections.length > 200) fail('Workbook exceeds the import limit');
  return {
    filename: body.filename.slice(0, 200),
    sheet: sheet.name,
    sections,
    items,
    ignored_rows: Math.max(0, sheet.rowCount - header - items.length - sections.length),
    total: Math.round(items.reduce((n, i) => n + i.quantity * i.rate, 0) * 100) / 100,
  };
}
export async function createProjectControls({ pool, memory }) {
  memory.cost_codes ??= [];
  memory.boq_items ??= [];
  memory.work_measurements ??= [];
  memory.variation_orders ??= [];
  memory.subcontract_orders ??= [];
  memory.subcontract_claims ??= [];
  memory.subcontract_workers ??= [];
  memory.subcontract_attendance ??= [];
  memory.subcontract_measurements ??= [];
  memory.subcontract_material_issues ??= [];
  memory.subcontract_claim_measurements ??= [];
  memory.client_progress_certificates ??= [];
  memory.client_progress_certificate_events ??= [];
  let queue = Promise.resolve();
  const local = !pool && process.env.COMMERCE_EPHEMERAL !== 'true';
  if (local)
    try {
      const saved = JSON.parse(
          await readFile(new URL('./data/project-controls.json', import.meta.url), 'utf8'),
        ),
        map = new Map();
      for (const p of saved.projects || []) {
        const current = memory.projects.find((x) => x.code === p.code);
        if (current) map.set(p.id, current.id);
      }
      for (const key of [
        'cost_codes',
        'boq_items',
        'work_measurements',
        'variation_orders',
        'subcontract_orders',
        'subcontract_claims',
        'subcontract_workers',
        'subcontract_attendance',
        'subcontract_measurements',
        'subcontract_material_issues',
        'subcontract_claim_measurements',
        'client_progress_certificates',
        'client_progress_certificate_events',
      ])
        if (saved[key]) {
          memory[key] = saved[key];
          for (const row of memory[key]) row.project_id = map.get(row.project_id) || row.project_id;
        }
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
  const names = {
    projects: 'projects',
    project_milestones: 'project_milestones',
    cost_codes: 'cost_codes',
    boq_items: 'boq_items',
    work_measurements: 'work_measurements',
    variation_orders: 'variation_orders',
    subcontract_orders: 'subcontract_orders',
    subcontract_claims: 'subcontract_claims',
    subcontract_workers: 'subcontract_workers',
    subcontract_attendance: 'subcontract_attendance',
    subcontract_measurements: 'subcontract_measurements',
    subcontract_material_issues: 'subcontract_material_issues',
    subcontract_claim_measurements: 'subcontract_claim_measurements',
    material_transactions: 'material_transactions',
    client_progress_certificates: 'client_progress_certificates',
    client_progress_certificate_events: 'client_progress_certificate_events',
  };
  const rows = async (kind, db = pool) =>
    db
      ? (await db.query('SELECT * FROM ' + names[kind])).rows.map((r) => {
          for (const key of [
            'measurement_date',
            'period_from',
            'period_to',
            'joined_date',
            'released_date',
            'work_date',
          ])
            if (r[key] instanceof Date) r[key] = r[key].toISOString().slice(0, 10);
          return r;
        })
      : memory[kind];
  async function persist() {
    if (!local) return;
    await mkdir(new URL('./data/', import.meta.url), { recursive: true });
    await writeFile(
      new URL('./data/project-controls.tmp', import.meta.url),
      JSON.stringify({
        projects: memory.projects,
        cost_codes: memory.cost_codes,
        boq_items: memory.boq_items,
        work_measurements: memory.work_measurements,
        variation_orders: memory.variation_orders,
        subcontract_orders: memory.subcontract_orders,
        subcontract_claims: memory.subcontract_claims,
        subcontract_workers: memory.subcontract_workers,
        subcontract_attendance: memory.subcontract_attendance,
        subcontract_measurements: memory.subcontract_measurements,
        subcontract_material_issues: memory.subcontract_material_issues,
        subcontract_claim_measurements: memory.subcontract_claim_measurements,
        client_progress_certificates: memory.client_progress_certificates,
        client_progress_certificate_events: memory.client_progress_certificate_events,
      }),
    );
    await rename(
      new URL('./data/project-controls.tmp', import.meta.url),
      new URL('./data/project-controls.json', import.meta.url),
    );
  }
  async function insert(kind, row, db) {
    if (db) {
      const keys = Object.keys(row);
      await db.query(
        `INSERT INTO ${names[kind]}(${keys.join(',')}) VALUES(${keys.map((_, i) => '$' + (i + 1)).join(',')})`,
        Object.entries(row).map(([key, value]) =>
          ['lines', 'snapshot'].includes(key) ? JSON.stringify(value) : value,
        ),
      );
    } else memory[kind].push(row);
  }
  async function update(kind, id, changes, db) {
    if (db) {
      const keys = Object.keys(changes);
      await db.query(
        `UPDATE ${names[kind]} SET ${keys.map((k, i) => k + '=$' + (i + 1)).join(',')} WHERE id=$${keys.length + 1}`,
        [...Object.values(changes), id],
      );
    } else
      Object.assign(
        memory[kind].find((r) => r.id === id),
        changes,
      );
  }
  async function transaction(lock, fn) {
    if (pool) {
      const db = await pool.connect();
      try {
        await db.query('BEGIN');
        await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [lock]);
        const result = await fn(db);
        await db.query('COMMIT');
        return result;
      } catch (e) {
        await db.query('ROLLBACK');
        if (e.code === '23505')
          fail(
            'Code, item number, reference, variation, work order or claim number already exists',
            409,
          );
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
      cost_codes: memory.cost_codes,
      boq_items: memory.boq_items,
      work_measurements: memory.work_measurements,
      variation_orders: memory.variation_orders,
      subcontract_orders: memory.subcontract_orders,
      subcontract_claims: memory.subcontract_claims,
      subcontract_workers: memory.subcontract_workers,
      subcontract_attendance: memory.subcontract_attendance,
      subcontract_measurements: memory.subcontract_measurements,
      subcontract_material_issues: memory.subcontract_material_issues,
      subcontract_claim_measurements: memory.subcontract_claim_measurements,
      client_progress_certificates: memory.client_progress_certificates,
      client_progress_certificate_events: memory.client_progress_certificate_events,
    });
    try {
      const result = await fn();
      await persist();
      return result;
    } catch (e) {
      Object.assign(memory, snapshot);
      throw e;
    } finally {
      release();
    }
  }
  async function data(user, allowed, db = pool) {
    const codes = (await rows('cost_codes', db)).filter((r) => allowed(r.project_id)),
      items = (await rows('boq_items', db)).filter((r) => allowed(r.project_id)),
      measurements = (await rows('work_measurements', db)).filter((r) => allowed(r.project_id)),
      variations = (await rows('variation_orders', db)).filter((r) => allowed(r.project_id)),
      orders = (await rows('subcontract_orders', db)).filter((r) => allowed(r.project_id)),
      claims = (await rows('subcontract_claims', db)).filter((r) => allowed(r.project_id)),
      subcontractWorkers = (await rows('subcontract_workers', db)).filter((r) =>
        allowed(r.project_id),
      ),
      subcontractAttendance = (await rows('subcontract_attendance', db)).filter((r) =>
        allowed(r.project_id),
      ),
      subcontractMeasurements = (await rows('subcontract_measurements', db)).filter((r) =>
        allowed(r.project_id),
      ),
      subcontractMaterials = (await rows('subcontract_material_issues', db)).filter((r) =>
        allowed(r.project_id),
      ),
      claimMeasurements = (await rows('subcontract_claim_measurements', db)).filter((r) =>
        allowed(r.project_id),
      ),
      materialTransactions = (await rows('material_transactions', db)).filter(
        (r) => allowed(r.project_id) && ['Issue', 'Transfer out'].includes(r.type),
      ),
      certificates = (await rows('client_progress_certificates', db)).filter((r) =>
        allowed(r.project_id),
      ),
      certificateEvents = (await rows('client_progress_certificate_events', db)).filter((r) =>
        allowed(r.project_id),
      ),
      financial = can(user, 'view:project_values'),
      certificateAccess =
        can(user, 'prepare:client_certificates') || can(user, 'approve:client_certificates');
    const certificateCandidates = certificateAccess
      ? measurements
          .filter((measurement) => measurement.status === 'Approved')
          .map((measurement) => {
            const item = items.find((row) => row.id === measurement.boq_item_id);
            return {
              id: measurement.id,
              project_id: measurement.project_id,
              reference: measurement.reference,
              measurement_date: measurement.measurement_date,
              quantity: measurement.quantity,
              item_no: item?.item_no || '',
              description: item?.description || '',
              unit: item?.unit || '',
              rate: item?.rate || 0,
              amount:
                Math.round(Number(measurement.quantity) * Number(item?.rate || 0) * 100) / 100,
            };
          })
      : [];
    const safeItems = financial ? items : items.map(({ rate, ...r }) => r),
      safeCodes = financial ? codes : codes.map(({ budget, subcontractor_pan, ...r }) => r),
      safeVariations = financial ? variations : variations.map(({ cost_impact, ...r }) => r),
      safeOrders = financial
        ? orders
        : orders.map(({ contract_value, retention_rate, advance_amount, ...r }) => r),
      safeClaims = financial
        ? claims
        : claims.map(
            ({
              gross_amount,
              retention_amount,
              advance_recovery,
              tds_rate,
              tds_amount,
              net_payable,
              measurement_value,
              material_recovery,
              other_deductions,
              ...r
            }) => r,
          );
    return {
      cost_codes: safeCodes,
      boq_items: safeItems,
      measurements,
      variations: safeVariations,
      subcontract_orders: safeOrders,
      subcontract_claims: safeClaims,
      subcontract_workers: subcontractWorkers,
      subcontract_attendance: subcontractAttendance,
      subcontract_measurements: financial
        ? subcontractMeasurements
        : subcontractMeasurements.map(({ rate, amount, ...row }) => row),
      subcontract_material_issues: financial
        ? subcontractMaterials
        : subcontractMaterials.map(({ recovery_rate, recovery_amount, ...row }) => row),
      subcontract_claim_measurements: claimMeasurements,
      subcontract_material_candidates: materialTransactions
        .filter(
          (transaction) =>
            !subcontractMaterials.some(
              (linked) => linked.material_transaction_id === transaction.id,
            ),
        )
        .map(({ unit_rate, ...transaction }) =>
          financial ? { ...transaction, unit_rate } : transaction,
        ),
      subcontract_material_transactions: materialTransactions.map(
        ({ unit_rate, ...transaction }) =>
          financial ? { ...transaction, unit_rate } : transaction,
      ),
      client_certificates: certificateAccess ? certificates : [],
      client_certificate_events: certificateAccess ? certificateEvents : [],
      client_certificate_candidates: certificateCandidates,
      can_view_client_certificates: certificateAccess,
      can_view_values: financial,
      can_view_subcontract_values: financial,
      can_manage: can(user, 'manage:boq'),
      can_measure: can(user, 'measure:boq'),
      can_approve: can(user, 'approve:measurements'),
      can_manage_subcontract_workers: can(user, 'manage:subcontract_workers'),
      can_record_subcontract_attendance: can(user, 'record:subcontract_attendance'),
      can_verify_subcontract_attendance: can(user, 'verify:subcontract_attendance'),
      subcontract_attendance_stages:
        can(user, 'record:subcontract_attendance') || can(user, 'verify:subcontract_attendance')
          ? (await workStageCatalogue(db, memory)).filter((row) => allowed(row.project_id))
          : [],
      can_link_subcontract_materials: can(user, 'link:subcontract_materials'),
      can_prepare_client_certificates: can(user, 'prepare:client_certificates'),
      can_approve_client_certificates: can(user, 'approve:client_certificates'),
    };
  }
  async function subcontractAttendanceWork(body, projectId, db) {
    const attendance = body.attendance_status;
    if (!['Present', 'Half day', 'Absent'].includes(attendance))
      fail('Choose a valid attendance status');
    const hours = attendance === 'Absent' ? 0 : number(body.hours ?? 0, 'working hours');
    const overtime =
      attendance === 'Absent' ? 0 : number(body.overtime_hours ?? 0, 'overtime hours');
    if (hours + overtime > 24 || overtime > 12) fail('Attendance hours exceed the supported limit');
    const stageId = attendance === 'Absent' ? null : body.milestone_id || null;
    if (
      stageId &&
      !((await rows('project_milestones', db)) || []).some(
        (stage) => stage.id === stageId && stage.project_id === projectId,
      )
    )
      fail('Choose a work stage from the same project');
    return {
      attendance_status: attendance,
      hours,
      overtime_hours: overtime,
      milestone_id: stageId,
      work_location: optional(body.work_location, 300),
      work_description: optional(body.work_description, 1000),
    };
  }
  function openingQuantity(value) {
    if (value == null || value === '') return 0;
    if (
      !['number', 'string'].includes(typeof value) ||
      !/^\d{1,13}(\.\d{1,3})?$/.test(String(value))
    )
      fail('Enter a valid opening quantity with up to three decimal places');
    return Number(value);
  }
  async function approvedQuantity(itemId, db) {
    return (await rows('work_measurements', db))
      .filter((m) => m.boq_item_id === itemId && m.status === 'Approved')
      .reduce((sum, m) => sum + Number(m.quantity), 0);
  }
  function checkBoqQuantity(item, completed) {
    if (Math.round(completed * 1000) > Math.round(Number(item.revised_quantity) * 1000))
      fail('Opening and approved quantities together would exceed the revised BOQ quantity', 409);
  }
  await persist();
  return {
    data,
    async handle({ path, method, body, user, allowed }) {
      if (method === 'GET' && path === '/api/project-controls') return data(user, allowed);
      if (method !== 'POST' && method !== 'PATCH') fail('Method not allowed', 405);
      const parts = path.split('/'),
        kind = parts[3],
        id = parts[4];
      if (kind === 'import-preview' && method === 'POST') {
        if (!can(user, 'manage:boq') || !can(user, 'view:project_values'))
          fail('BOQ import access denied', 403);
        return previewWorkbook(body);
      }
      return transaction(
        kind === 'boq-items' && method === 'PATCH'
          ? 'measurements-decisions'
          : [
                'subcontract-claims',
                'measurements',
                'subcontract-measurements',
                'subcontract-attendance',
              ].includes(kind)
            ? kind + '-decisions'
            : kind === 'cost-codes' && id
              ? 'package-progress-weights'
              : body.project_id || id || 'controls',
        async (db) => {
          if (kind === 'client-certificates' && method === 'POST') {
            if (!can(user, 'prepare:client_certificates'))
              fail('Client certificate preparation access denied', 403);
            if (!allowed(body.project_id)) fail('Project access denied', 403);
            const certificateNo = text(body.certificate_no, 'certificate number', 100),
              periodFrom = day(body.period_from),
              periodTo = day(body.period_to);
            if (periodTo < periodFrom) fail('Period end must be on or after period start');
            if (
              (await rows('client_progress_certificates', db)).some(
                (row) =>
                  row.project_id === body.project_id &&
                  row.certificate_no.toLowerCase() === certificateNo.toLowerCase(),
              )
            )
              fail('Client certificate number already exists', 409);
            if (
              !Array.isArray(body.measurement_ids) ||
              !body.measurement_ids.length ||
              body.measurement_ids.length > 200 ||
              new Set(body.measurement_ids).size !== body.measurement_ids.length
            )
              fail('Select between 1 and 200 unique approved measurements');
            const allMeasurements = await rows('work_measurements', db),
              selected = body.measurement_ids.map((measurementId) =>
                allMeasurements.find(
                  (row) =>
                    row.id === measurementId &&
                    row.project_id === body.project_id &&
                    row.status === 'Approved',
                ),
              );
            if (selected.some((row) => !row))
              fail('Every certificate line must be an approved measurement from this project');
            const activeCertificates = (await rows('client_progress_certificates', db)).filter(
              (row) =>
                row.project_id === body.project_id && ['Pending', 'Approved'].includes(row.status),
            );
            if (
              selected.some((measurement) =>
                activeCertificates.some((certificate) =>
                  (certificate.lines || []).some((line) => line.measurement_id === measurement.id),
                ),
              )
            )
              fail('One or more measurements are already included in a live certificate', 409);
            const items = await rows('boq_items', db),
              lines = selected.map((measurement) => {
                const item = items.find((row) => row.id === measurement.boq_item_id);
                if (!item) fail('A selected measurement has no BOQ item', 409);
                const amount =
                  Math.round(Number(measurement.quantity) * Number(item.rate) * 100) / 100;
                return {
                  measurement_id: measurement.id,
                  measurement_reference: measurement.reference,
                  measurement_date: String(measurement.measurement_date).slice(0, 10),
                  boq_item_id: item.id,
                  item_no: item.item_no,
                  description: item.description,
                  unit: item.unit,
                  quantity: Number(measurement.quantity),
                  rate: Number(item.rate),
                  amount,
                };
              }),
              gross = Math.round(lines.reduce((sum, line) => sum + line.amount, 0) * 100) / 100,
              retentionRate = number(body.retention_rate ?? 0, 'retention rate'),
              taxRate = number(body.tax_rate ?? 0, 'tax rate');
            if (retentionRate > 100 || taxRate > 100)
              fail('Retention and tax rates cannot exceed 100%');
            const retention = Math.round(gross * retentionRate) / 100,
              advance = number(body.advance_recovery ?? 0, 'advance recovery'),
              deductions = number(body.other_deductions ?? 0, 'other deductions'),
              tax = Math.round(gross * taxRate) / 100,
              net = Math.round((gross + tax - retention - advance - deductions) * 100) / 100;
            if (net < 0) fail('Deductions cannot exceed the certified amount plus tax');
            const row = {
              id: randomUUID(),
              project_id: body.project_id,
              certificate_no: certificateNo,
              period_from: periodFrom,
              period_to: periodTo,
              lines,
              gross_work: gross,
              retention_rate: retentionRate,
              retention_amount: retention,
              advance_recovery: advance,
              other_deductions: deductions,
              tax_rate: taxRate,
              tax_amount: tax,
              net_receivable: net,
              status: 'Pending',
              note: optional(body.note),
              submitted_by: user.id,
              submitted_by_name: user.name,
              submitted_at: new Date().toISOString(),
              reviewed_by: null,
              reviewed_by_name: null,
              reviewed_at: null,
              review_note: '',
            };
            await insert('client_progress_certificates', row, db);
            await insert(
              'client_progress_certificate_events',
              {
                id: randomUUID(),
                project_id: row.project_id,
                certificate_id: row.id,
                action: 'Submitted',
                actor_id: user.id,
                actor_name: user.name,
                snapshot: row,
                created_at: row.submitted_at,
              },
              db,
            );
            return row;
          }
          if (kind === 'client-certificates' && method === 'PATCH') {
            if (!can(user, 'approve:client_certificates'))
              fail('Client certificate approval access denied', 403);
            const row = (await rows('client_progress_certificates', db)).find(
              (certificate) => certificate.id === id,
            );
            if (!row || !allowed(row.project_id)) fail('Client certificate not found', 404);
            if (row.status !== 'Pending') fail('Client certificate is not awaiting review', 409);
            if (!canReviewSubmission(user, row.submitted_by))
              fail('A different authorized user must review this certificate', 403);
            if (!['Approved', 'Rejected'].includes(body.status))
              fail('Choose Approved or Rejected');
            const reviewNote = optional(body.review_note, 1000);
            if (body.status === 'Rejected' && !reviewNote) fail('Enter a rejection reason');
            const changes = {
              status: body.status,
              reviewed_by: user.id,
              reviewed_by_name: user.name,
              reviewed_at: new Date().toISOString(),
              review_note: reviewNote,
            };
            await update('client_progress_certificates', row.id, changes, db);
            await insert(
              'client_progress_certificate_events',
              {
                id: randomUUID(),
                project_id: row.project_id,
                certificate_id: row.id,
                action: body.status,
                actor_id: user.id,
                actor_name: user.name,
                snapshot: { ...row, ...changes },
                created_at: changes.reviewed_at,
              },
              db,
            );
            return { ...row, ...changes };
          }
          if (kind === 'cost-codes' && method === 'PATCH') {
            if (!can(user, 'manage:boq')) fail('BOQ management access denied', 403);
            const allCodes = await rows('cost_codes', db),
              row = allCodes.find((c) => c.id === id);
            if (!row || !allowed(row.project_id)) fail('Work package not found', 404);
            if (Number(body.version) !== Number(row.weight_version || 0))
              fail('Package share changed. Refresh before saving.', 409);
            const weight =
              body.progress_weight == null || body.progress_weight === ''
                ? null
                : Number(body.progress_weight);
            if (
              weight !== null &&
              (!Number.isFinite(weight) ||
                weight <= 0 ||
                weight > 100 ||
                Math.abs(weight * 1000 - Math.round(weight * 1000)) > 0.000001)
            )
              fail('Enter a share above 0 and up to 100%, with up to three decimals');
            const siblings = allCodes.filter(
              (c) =>
                c.project_id === row.project_id &&
                c.active !== false &&
                (c.parent_code || null) === (row.parent_code || null),
            );
            try {
              siblingShares(
                siblings.map((c) => (c.id === row.id ? { ...c, progress_weight: weight } : c)),
              );
            } catch (error) {
              fail(error.message);
            }
            const history = [
                ...(row.weight_history || []),
                {
                  previous: row.progress_weight ?? null,
                  current: weight,
                  actor_id: user.id,
                  actor_name: user.name,
                  at: new Date().toISOString(),
                },
              ],
              version = Number(row.weight_version || 0) + 1;
            if (db)
              await db.query(
                'UPDATE cost_codes SET progress_weight=$1,weight_version=$2,weight_history=$3 WHERE id=$4',
                [weight, version, JSON.stringify(history), row.id],
              );
            else
              Object.assign(row, {
                progress_weight: weight,
                weight_version: version,
                weight_history: history,
              });
            return { id: row.id, progress_weight: weight, weight_version: version };
          }
          if (kind === 'cost-codes' && method === 'POST') {
            if (!can(user, 'manage:boq')) fail('BOQ management access denied', 403);
            if (
              !allowed(body.project_id) ||
              (await rows('projects', db)).every((p) => p.id !== body.project_id)
            )
              fail('Project access denied', 403);
            const existing = await rows('cost_codes', db);
            let code;
            if (body.code == null || String(body.code).trim() === '') {
              let highest = 0n;
              for (const item of existing.filter((c) => c.project_id === body.project_id)) {
                const match = /^WP-(\d+)$/i.exec(item.code);
                if (match && BigInt(match[1]) > highest) highest = BigInt(match[1]);
              }
              code = 'WP-' + String(highest + 1n).padStart(4, '0');
              if (code.length > 50) fail('Work package code sequence is exhausted', 409);
            } else code = text(body.code, 'cost code', 50);
            if (
              existing.some(
                (r) =>
                  r.project_id === body.project_id && r.code.toLowerCase() === code.toLowerCase(),
              )
            )
              fail('Cost code already exists', 409);
            if (
              body.parent_code &&
              !existing.some(
                (p) =>
                  p.project_id === body.project_id &&
                  p.code === body.parent_code &&
                  p.active !== false,
              )
            )
              fail('Parent work package must belong to this project');
            const row = {
              id: randomUUID(),
              project_id: body.project_id,
              code,
              name: text(body.name, 'cost code name', 200),
              parent_code: optional(body.parent_code, 50) || null,
              budget: can(user, 'view:project_values') ? number(body.budget ?? 0, 'budget') : 0,
              active: true,
              created_by: user.id,
              created_by_name: user.name,
              created_at: new Date().toISOString(),
            };
            await insert('cost_codes', row, db);
            return row;
          }
          if (kind === 'boq-items' && method === 'POST') {
            if (!can(user, 'manage:boq')) fail('BOQ management access denied', 403);
            if (!allowed(body.project_id)) fail('Project access denied', 403);
            const costCode = (await rows('cost_codes', db)).find(
              (r) => r.id === body.cost_code_id && r.project_id === body.project_id,
            );
            if (!costCode) fail('Select a cost code from this project');
            const item_no = text(body.item_no, 'BOQ item number', 50),
              items = await rows('boq_items', db);
            if (
              items.some(
                (r) =>
                  r.project_id === body.project_id &&
                  r.item_no.toLowerCase() === item_no.toLowerCase(),
              )
            )
              fail('BOQ item number already exists', 409);
            const quantity = number(body.contract_quantity, 'contract quantity', 0.001),
              row = {
                id: randomUUID(),
                project_id: body.project_id,
                cost_code_id: costCode.id,
                item_no,
                description: text(body.description, 'BOQ description'),
                unit: text(body.unit, 'unit', 30),
                contract_quantity: quantity,
                revised_quantity: number(
                  body.revised_quantity || quantity,
                  'revised quantity',
                  0.001,
                ),
                opening_quantity: openingQuantity(body.opening_quantity),
                rate: can(user, 'view:project_values') ? number(body.rate ?? 0, 'rate') : 0,
                active: true,
                created_by: user.id,
                created_by_name: user.name,
                created_at: new Date().toISOString(),
              };
            checkBoqQuantity(row, row.opening_quantity);
            await insert('boq_items', row, db);
            return row;
          }
          if (kind === 'boq-items' && method === 'PATCH') {
            if (!can(user, 'manage:boq')) fail('BOQ management access denied', 403);
            const item = (await rows('boq_items', db)).find((r) => r.id === id);
            if (!item || !allowed(item.project_id)) fail('BOQ item not found', 404);
            if (!Object.hasOwn(body, 'opening_quantity')) fail('Enter an opening quantity');
            const quantity = openingQuantity(body.opening_quantity);
            checkBoqQuantity(item, quantity + (await approvedQuantity(item.id, db)));
            await update('boq_items', id, { opening_quantity: quantity }, db);
            return { id, opening_quantity: quantity };
          }
          if (kind === 'bulk-import' && method === 'POST') {
            if (!can(user, 'manage:boq') || !can(user, 'view:project_values'))
              fail('BOQ import access denied', 403);
            if (
              !allowed(body.project_id) ||
              (await rows('projects', db)).every((p) => p.id !== body.project_id)
            )
              fail('Project access denied', 403);
            if (
              !Array.isArray(body.sections) ||
              !Array.isArray(body.items) ||
              !body.sections.length ||
              !body.items.length ||
              body.sections.length > 200 ||
              body.items.length > 5000
            )
              fail('Invalid BOQ import package');
            const existingCodes = await rows('cost_codes', db),
              existingItems = await rows('boq_items', db),
              usedCodes = new Set(
                existingCodes
                  .filter((c) => c.project_id === body.project_id)
                  .map((c) => c.code.toLowerCase()),
              ),
              usedItems = new Set(
                existingItems
                  .filter((i) => i.project_id === body.project_id)
                  .map((i) => i.item_no.toLowerCase()),
              ),
              sectionIds = new Map(),
              now = new Date().toISOString();
            for (const source of body.sections) {
              const key = text(source.key, 'section key', 50);
              let code = text(source.code, 'section code', 50),
                suffix = 2;
              const base = code;
              while (usedCodes.has(code.toLowerCase())) code = (base + '-' + suffix++).slice(0, 50);
              usedCodes.add(code.toLowerCase());
              const sectionItems = body.items.filter((i) => i.section_key === key),
                budget =
                  Math.round(
                    sectionItems.reduce(
                      (n, i) => n + number(i.quantity, 'quantity', 0.001) * number(i.rate, 'rate'),
                      0,
                    ) * 100,
                  ) / 100,
                row = {
                  id: randomUUID(),
                  project_id: body.project_id,
                  code,
                  name: text(source.name, 'section name', 200),
                  parent_code: null,
                  budget,
                  subcontractor_name: optional(source.subcontractor_name, 200),
                  subcontractor_pan: optional(source.subcontractor_pan, 50),
                  active: true,
                  created_by: user.id,
                  created_by_name: user.name,
                  created_at: now,
                };
              await insert('cost_codes', row, db);
              sectionIds.set(key, row.id);
            }
            for (const source of body.items) {
              const costCodeId = sectionIds.get(source.section_key);
              if (!costCodeId) fail('Every BOQ item must belong to an imported section');
              let itemNo = text(source.item_no, 'item number', 50),
                suffix = 2,
                base = itemNo;
              while (usedItems.has(itemNo.toLowerCase()))
                itemNo = (base + '-' + suffix++).slice(0, 50);
              usedItems.add(itemNo.toLowerCase());
              const quantity = number(source.quantity, 'quantity', 0.001),
                row = {
                  id: randomUUID(),
                  project_id: body.project_id,
                  cost_code_id: costCodeId,
                  item_no: itemNo,
                  description: text(source.description, 'description'),
                  unit: text(source.unit, 'unit', 30),
                  contract_quantity: quantity,
                  revised_quantity: quantity,
                  rate: number(source.rate, 'rate'),
                  source_row: Number.isInteger(source.source_row) ? source.source_row : null,
                  source_file: optional(body.filename, 200),
                  active: true,
                  created_by: user.id,
                  created_by_name: user.name,
                  created_at: now,
                };
              await insert('boq_items', row, db);
            }
            return { sections: body.sections.length, items: body.items.length };
          }
          if (kind === 'measurements' && method === 'POST') {
            if (!can(user, 'measure:boq')) fail('Measurement entry access denied', 403);
            const item = (await rows('boq_items', db)).find((r) => r.id === body.boq_item_id);
            if (!item || !allowed(item.project_id)) fail('BOQ item not found', 404);
            const reference = text(body.reference, 'measurement reference', 100),
              measurements = await rows('work_measurements', db);
            if (
              measurements.some(
                (r) =>
                  r.project_id === item.project_id &&
                  r.reference.toLowerCase() === reference.toLowerCase(),
              )
            )
              fail('Measurement reference already exists', 409);
            const row = {
              id: randomUUID(),
              project_id: item.project_id,
              boq_item_id: item.id,
              measurement_date: day(body.measurement_date),
              reference,
              location: optional(body.location, 300),
              quantity: number(body.quantity, 'measured quantity', 0.001),
              notes: optional(body.notes),
              status: 'Pending',
              submitted_by: user.id,
              submitted_by_name: user.name,
              submitted_at: new Date().toISOString(),
              reviewed_by: null,
              reviewed_by_name: null,
              reviewed_at: null,
              review_note: '',
            };
            await insert('work_measurements', row, db);
            return row;
          }
          if (kind === 'measurements' && method === 'PATCH') {
            if (!can(user, 'approve:measurements')) fail('Measurement approval access denied', 403);
            const row = (await rows('work_measurements', db)).find((r) => r.id === id);
            if (!row || !allowed(row.project_id)) fail('Measurement not found', 404);
            if (row.status !== 'Pending') fail('Measurement already reviewed', 409);
            if (!canReviewSubmission(user, row.submitted_by))
              fail('A different authorized user must review this measurement', 403);
            if (!['Approved', 'Rejected'].includes(body.status)) fail('Invalid review status');
            if (body.status === 'Approved') {
              const item = (await rows('boq_items', db)).find((i) => i.id === row.boq_item_id);
              const approved = await approvedQuantity(item.id, db);
              checkBoqQuantity(
                item,
                Number(item.opening_quantity || 0) + approved + Number(row.quantity),
              );
            }
            const changes = {
              status: body.status,
              reviewed_by: user.id,
              reviewed_by_name: user.name,
              reviewed_at: new Date().toISOString(),
              review_note: optional(body.review_note, 1000),
            };
            await update('work_measurements', row.id, changes, db);
            return { ...row, ...changes };
          }
          if (kind === 'variations' && method === 'POST') {
            if (!can(user, 'manage:boq')) fail('Variation submission access denied', 403);
            if (!allowed(body.project_id)) fail('Project access denied', 403);
            const costCode = body.cost_code_id
              ? (await rows('cost_codes', db)).find(
                  (c) => c.id === body.cost_code_id && c.project_id === body.project_id,
                )
              : null;
            if (body.cost_code_id && !costCode) fail('Select a cost code from this project');
            const variation_no = text(body.variation_no, 'variation number', 100),
              variations = await rows('variation_orders', db);
            if (
              variations.some(
                (v) =>
                  v.project_id === body.project_id &&
                  v.variation_no.toLowerCase() === variation_no.toLowerCase(),
              )
            )
              fail('Variation number already exists', 409);
            const row = {
              id: randomUUID(),
              project_id: body.project_id,
              cost_code_id: costCode?.id || null,
              variation_no,
              title: text(body.title, 'variation title', 300),
              description: optional(body.description),
              reason: text(body.reason, 'variation reason', 1000),
              submitted_date: day(body.submitted_date),
              cost_impact: can(user, 'view:project_values')
                ? number(body.cost_impact ?? 0, 'cost impact')
                : 0,
              time_impact_days: number(body.time_impact_days ?? 0, 'time impact'),
              status: 'Pending',
              submitted_by: user.id,
              submitted_by_name: user.name,
              submitted_at: new Date().toISOString(),
              reviewed_by: null,
              reviewed_by_name: null,
              reviewed_at: null,
              review_note: '',
            };
            await insert('variation_orders', row, db);
            return row;
          }
          if (kind === 'variations' && method === 'PATCH') {
            if (!can(user, 'approve:measurements')) fail('Variation approval access denied', 403);
            const row = (await rows('variation_orders', db)).find((v) => v.id === id);
            if (!row || !allowed(row.project_id)) fail('Variation not found', 404);
            if (row.status !== 'Pending') fail('Variation already reviewed', 409);
            if (!canReviewSubmission(user, row.submitted_by))
              fail('A different authorized user must review this variation', 403);
            if (!['Approved', 'Rejected'].includes(body.status)) fail('Invalid review status');
            const changes = {
              status: body.status,
              reviewed_by: user.id,
              reviewed_by_name: user.name,
              reviewed_at: new Date().toISOString(),
              review_note: optional(body.review_note, 1000),
            };
            await update('variation_orders', row.id, changes, db);
            return { ...row, ...changes };
          }
          if (kind === 'subcontract-orders' && method === 'POST') {
            if (!can(user, 'manage:boq') || !can(user, 'view:project_values'))
              fail('Subcontract work-order access denied', 403);
            if (!allowed(body.project_id)) fail('Project access denied', 403);
            const start = day(body.start_date),
              end = day(body.end_date);
            if (end < start) fail('Work-order end date cannot be before its start date');
            const work_order_no = text(body.work_order_no, 'work order number', 100),
              orders = await rows('subcontract_orders', db);
            if (
              orders.some(
                (o) =>
                  o.project_id === body.project_id &&
                  o.work_order_no.toLowerCase() === work_order_no.toLowerCase(),
              )
            )
              fail('Work order number already exists', 409);
            const contractValue = number(body.contract_value, 'contract value', 0.01),
              advance = number(body.advance_amount ?? 0, 'advance amount');
            if (advance > contractValue) fail('Advance cannot exceed the contract value');
            const retention = number(body.retention_rate ?? 0, 'retention rate');
            if (retention > 100) fail('Retention rate cannot exceed 100%');
            const contractType = body.contract_type || 'Labour only';
            if (!['Labour only', 'Labour and material', 'Hybrid'].includes(contractType))
              fail('Choose a valid subcontract type');
            const row = {
              id: randomUUID(),
              project_id: body.project_id,
              subcontractor_name: text(body.subcontractor_name, 'subcontractor name', 200),
              subcontractor_pan: optional(body.subcontractor_pan, 50),
              work_order_no,
              scope: text(body.scope, 'scope of work', 2000),
              start_date: start,
              end_date: end,
              contract_value: contractValue,
              retention_rate: retention,
              advance_amount: advance,
              contract_type: contractType,
              material_responsibility: optional(body.material_responsibility, 2000),
              equipment_responsibility: optional(body.equipment_responsibility, 2000),
              safety_requirements: optional(body.safety_requirements, 2000),
              status: 'Active',
              created_by: user.id,
              created_by_name: user.name,
              created_at: new Date().toISOString(),
            };
            await insert('subcontract_orders', row, db);
            return row;
          }
          if (kind === 'subcontract-workers' && method === 'POST') {
            if (!can(user, 'manage:subcontract_workers'))
              fail('Subcontract worker access denied', 403);
            const order = (await rows('subcontract_orders', db)).find(
              (entry) => entry.id === body.subcontract_order_id,
            );
            if (!order || !allowed(order.project_id) || order.status !== 'Active')
              fail('Active subcontract work order not found', 404);
            const workerCode = text(body.worker_code, 'worker code', 100);
            if (
              (await rows('subcontract_workers', db)).some(
                (entry) =>
                  entry.subcontract_order_id === order.id &&
                  entry.worker_code.toLowerCase() === workerCode.toLowerCase(),
              )
            )
              fail('Worker code already exists for this subcontract', 409);
            const row = {
              id: randomUUID(),
              project_id: order.project_id,
              subcontract_order_id: order.id,
              worker_code: workerCode,
              name: text(body.name, 'worker name', 200),
              trade: text(body.trade, 'worker trade', 150),
              phone: optional(body.phone, 50),
              identity_reference: optional(body.identity_reference, 100),
              emergency_contact: optional(body.emergency_contact, 200),
              joined_date: day(body.joined_date),
              released_date: null,
              safety_inducted: body.safety_inducted === true || body.safety_inducted === 'on',
              ppe_issued: body.ppe_issued === true || body.ppe_issued === 'on',
              status: 'Active',
              created_by: user.id,
              created_by_name: user.name,
              created_at: new Date().toISOString(),
            };
            await insert('subcontract_workers', row, db);
            return row;
          }
          if (kind === 'subcontract-workers' && method === 'PATCH') {
            if (!can(user, 'manage:subcontract_workers'))
              fail('Subcontract worker access denied', 403);
            const worker = (await rows('subcontract_workers', db)).find((entry) => entry.id === id);
            if (!worker || !allowed(worker.project_id)) fail('Subcontract worker not found', 404);
            if (worker.status !== 'Active' || body.status !== 'Released')
              fail('Only an active worker can be released', 409);
            const released = day(body.released_date);
            if (released < worker.joined_date) fail('Release date cannot precede joining date');
            await update(
              'subcontract_workers',
              id,
              { status: 'Released', released_date: released },
              db,
            );
            return { ok: true };
          }
          if (kind === 'subcontract-attendance' && method === 'POST') {
            if (!can(user, 'record:subcontract_attendance'))
              fail('Subcontract attendance access denied', 403);
            const worker = (await rows('subcontract_workers', db)).find(
              (entry) => entry.id === body.worker_id,
            );
            if (!worker || !allowed(worker.project_id)) fail('Subcontract worker not found', 404);
            const workDate = day(body.work_date);
            if (
              workDate > kathmanduToday() ||
              workDate < worker.joined_date ||
              (worker.released_date && workDate > worker.released_date)
            )
              fail('Choose a date within the worker’s assignment and through today');
            if (
              (await rows('subcontract_attendance', db)).some(
                (entry) => entry.worker_id === worker.id && entry.work_date === workDate,
              )
            )
              fail('Attendance is already recorded for this worker and date', 409);
            const row = {
              id: randomUUID(),
              project_id: worker.project_id,
              subcontract_order_id: worker.subcontract_order_id,
              worker_id: worker.id,
              work_date: workDate,
              ...(await subcontractAttendanceWork(body, worker.project_id, db)),
              verification_status: 'Pending',
              version: 1,
              created_by: user.id,
              created_by_name: user.name,
              created_at: new Date().toISOString(),
            };
            await insert('subcontract_attendance', row, db);
            return row;
          }
          if (kind === 'subcontract-attendance' && method === 'PATCH') {
            const row = (await rows('subcontract_attendance', db)).find((entry) => entry.id === id);
            if (!row || !allowed(row.project_id)) fail('Subcontract attendance not found', 404);
            const status = row.verification_status || 'Pending';
            const version = Number(row.version || 1);
            if (Number(body.version) !== version)
              fail('Attendance changed. Refresh and try again.', 409);
            const stamp = new Date().toISOString();
            let changes;
            if (body.action === 'correct') {
              if (!can(user, 'record:subcontract_attendance'))
                fail('Subcontract attendance access denied', 403);
              if (status !== 'Returned' && (status !== 'Pending' || row.created_by !== user.id))
                fail('Only returned attendance or your pending attendance can be corrected', 409);
              changes = {
                ...(await subcontractAttendanceWork(body, row.project_id, db)),
                updated_by: user.id,
                verification_status: 'Pending',
                reviewed_by: null,
                reviewed_by_name: null,
                reviewed_at: null,
                review_note: '',
              };
            } else {
              if (!can(user, 'verify:subcontract_attendance'))
                fail('Subcontract verification access denied', 403);
              if (!canReviewSubmission(user, row.created_by, row.updated_by))
                fail('A different authorized user must verify this attendance', 403);
              if (status !== 'Pending') fail('Attendance is not awaiting verification', 409);
              if (!['verify', 'return'].includes(body.action)) fail('Choose verify or return');
              changes = {
                verification_status: body.action === 'verify' ? 'Verified' : 'Returned',
                reviewed_by: user.id,
                reviewed_by_name: user.name,
                reviewed_at: stamp,
                review_note:
                  body.action === 'return'
                    ? text(body.review_note, 'reason for return', 1000)
                    : optional(body.review_note, 1000),
              };
            }
            const updateRow = {
              ...changes,
              version: version + 1,
              review_history: {
                entries: [
                  ...(row.review_history?.entries || []),
                  {
                    action: body.action,
                    actor: user.name,
                    at: stamp,
                    note: changes.review_note,
                    ...(body.action === 'correct'
                      ? {
                          previous: {
                            attendance_status: row.attendance_status,
                            hours: row.hours,
                            overtime_hours: row.overtime_hours,
                            milestone_id: row.milestone_id,
                            work_location: row.work_location,
                            work_description: row.work_description,
                          },
                        }
                      : {}),
                  },
                ],
              },
            };
            await update('subcontract_attendance', id, updateRow, db);
            return { ...row, ...updateRow };
          }
          if (kind === 'subcontract-measurements' && method === 'POST') {
            if (!can(user, 'measure:boq')) fail('Subcontract measurement access denied', 403);
            const order = (await rows('subcontract_orders', db)).find(
                (entry) => entry.id === body.subcontract_order_id,
              ),
              item = (await rows('boq_items', db)).find((entry) => entry.id === body.boq_item_id);
            if (
              !order ||
              !item ||
              !allowed(order.project_id) ||
              order.project_id !== item.project_id ||
              order.status !== 'Active'
            )
              fail('Choose an active subcontract and BOQ item from the same project', 404);
            const reference = text(body.reference, 'measurement reference', 100),
              existing = await rows('subcontract_measurements', db);
            if (
              existing.some(
                (entry) =>
                  entry.subcontract_order_id === order.id &&
                  entry.reference.toLowerCase() === reference.toLowerCase(),
              )
            )
              fail('Measurement reference already exists', 409);
            const quantity = number(body.quantity, 'measured quantity', 0.001),
              rate = number(body.rate, 'subcontract rate'),
              committed = existing
                .filter(
                  (entry) =>
                    entry.subcontract_order_id === order.id &&
                    entry.boq_item_id === item.id &&
                    ['Pending', 'Approved'].includes(entry.status),
                )
                .reduce((sum, entry) => sum + Number(entry.quantity), 0);
            if (committed + quantity > Number(item.revised_quantity) + 0.000001)
              fail('Measurement exceeds the remaining BOQ quantity', 409);
            const row = {
              id: randomUUID(),
              project_id: order.project_id,
              subcontract_order_id: order.id,
              boq_item_id: item.id,
              reference,
              measurement_date: day(body.measurement_date),
              location: text(body.location, 'work location', 300),
              quantity,
              rate,
              amount: Math.round(quantity * rate * 100) / 100,
              note: optional(body.note, 1000),
              status: 'Pending',
              submitted_by: user.id,
              submitted_by_name: user.name,
              submitted_at: new Date().toISOString(),
              reviewed_by: null,
              reviewed_by_name: null,
              reviewed_at: null,
              review_note: '',
            };
            await insert('subcontract_measurements', row, db);
            return row;
          }
          if (kind === 'subcontract-measurements' && method === 'PATCH') {
            if (!can(user, 'approve:measurements'))
              fail('Subcontract measurement approval denied', 403);
            const row = (await rows('subcontract_measurements', db)).find(
              (entry) => entry.id === id,
            );
            if (!row || !allowed(row.project_id)) fail('Subcontract measurement not found', 404);
            if (row.status !== 'Pending') fail('Measurement has already been reviewed', 409);
            if (!canReviewSubmission(user, row.submitted_by))
              fail('A different authorized user must review this measurement', 403);
            if (!['Approved', 'Rejected'].includes(body.status)) fail('Invalid review status');
            await update(
              'subcontract_measurements',
              id,
              {
                status: body.status,
                reviewed_by: user.id,
                reviewed_by_name: user.name,
                reviewed_at: new Date().toISOString(),
                review_note: optional(body.review_note, 1000),
              },
              db,
            );
            return { ok: true };
          }
          if (kind === 'subcontract-materials' && method === 'POST') {
            if (!can(user, 'link:subcontract_materials'))
              fail('Subcontract material access denied', 403);
            const order = (await rows('subcontract_orders', db)).find(
                (entry) => entry.id === body.subcontract_order_id,
              ),
              transaction = (await rows('material_transactions', db)).find(
                (entry) => entry.id === body.material_transaction_id,
              );
            if (
              !order ||
              !transaction ||
              !allowed(order.project_id) ||
              order.project_id !== transaction.project_id ||
              !['Issue', 'Transfer out'].includes(transaction.type)
            )
              fail('Choose a company material issue from the same project', 404);
            if (
              (await rows('subcontract_material_issues', db)).some(
                (entry) => entry.material_transaction_id === transaction.id,
              )
            )
              fail('This material issue is already linked to a subcontract', 409);
            const recoverable = body.recoverable === true || body.recoverable === 'on',
              recoveryRate = recoverable ? number(body.recovery_rate, 'recovery rate') : 0,
              row = {
                id: randomUUID(),
                project_id: order.project_id,
                subcontract_order_id: order.id,
                material_transaction_id: transaction.id,
                claim_id: null,
                recoverable,
                recovery_rate: recoveryRate,
                recovery_amount: recoverable
                  ? Math.round(Number(transaction.quantity) * recoveryRate * 100) / 100
                  : 0,
                note: optional(body.note, 1000),
                created_by: user.id,
                created_by_name: user.name,
                created_at: new Date().toISOString(),
              };
            await insert('subcontract_material_issues', row, db);
            return row;
          }
          if (kind === 'subcontract-claims' && method === 'POST') {
            if (!can(user, 'measure:boq') || !can(user, 'view:project_values'))
              fail('Subcontract claim access denied', 403);
            const order = (await rows('subcontract_orders', db)).find(
              (o) => o.id === body.subcontract_order_id,
            );
            if (!order || !allowed(order.project_id) || order.status !== 'Active')
              fail('Active subcontract work order not found', 404);
            const claim_no = text(body.claim_no, 'claim number', 100),
              claims = await rows('subcontract_claims', db);
            if (
              claims.some(
                (c) =>
                  c.subcontract_order_id === order.id &&
                  c.claim_no.toLowerCase() === claim_no.toLowerCase(),
              )
            )
              fail('Claim number already exists', 409);
            const requestedMeasurements = Array.isArray(body.measurement_ids)
                ? [...new Set(body.measurement_ids)]
                : [],
              alreadyClaimed = await rows('subcontract_claim_measurements', db),
              measured = requestedMeasurements.length
                ? (await rows('subcontract_measurements', db)).filter(
                    (entry) =>
                      requestedMeasurements.includes(entry.id) &&
                      entry.subcontract_order_id === order.id &&
                      entry.status === 'Approved' &&
                      !alreadyClaimed.some((link) => link.measurement_id === entry.id),
                  )
                : [];
            if (requestedMeasurements.length && measured.length !== requestedMeasurements.length)
              fail('One or more measurements are not approved or were already claimed', 409);
            const gross = measured.length
                ? Math.round(measured.reduce((sum, entry) => sum + Number(entry.amount), 0) * 100) /
                  100
                : number(body.gross_amount, 'gross claim', 0.01),
              previous = claims
                .filter((c) => c.subcontract_order_id === order.id && c.status === 'Approved')
                .reduce((n, c) => n + Number(c.gross_amount), 0);
            if (previous + gross > Number(order.contract_value))
              fail('Claim would exceed the subcontract value', 409);
            const retention = Math.round(gross * Number(order.retention_rate)) / 100,
              advanceRecovery = number(body.advance_recovery ?? 0, 'advance recovery'),
              recovered = claims
                .filter((c) => c.subcontract_order_id === order.id && c.status === 'Approved')
                .reduce((n, c) => n + Number(c.advance_recovery), 0);
            if (recovered + advanceRecovery > Number(order.advance_amount))
              fail('Advance recovery exceeds the outstanding mobilisation advance', 409);
            const unclaimedMaterials = (await rows('subcontract_material_issues', db)).filter(
                (entry) =>
                  entry.subcontract_order_id === order.id && entry.recoverable && !entry.claim_id,
              ),
              materialRecovery = unclaimedMaterials.reduce(
                (sum, entry) => sum + Number(entry.recovery_amount),
                0,
              ),
              otherDeductions = number(body.other_deductions ?? 0, 'other deductions'),
              tdsRate = number(body.tds_rate ?? 0, 'TDS rate');
            if (tdsRate > 100) fail('TDS rate cannot exceed 100%');
            const tds = Math.round(gross * tdsRate) / 100,
              net =
                Math.round(
                  (gross - retention - advanceRecovery - tds - materialRecovery - otherDeductions) *
                    100,
                ) / 100;
            if (net < 0) fail('Deductions cannot exceed the gross claim');
            const row = {
              id: randomUUID(),
              project_id: order.project_id,
              subcontract_order_id: order.id,
              claim_no,
              period_end: day(body.period_end),
              work_description: text(body.work_description, 'work description', 2000),
              gross_amount: gross,
              retention_amount: retention,
              advance_recovery: advanceRecovery,
              tds_rate: tdsRate,
              tds_amount: tds,
              net_payable: net,
              measurement_value: measured.length ? gross : 0,
              material_recovery: materialRecovery,
              other_deductions: otherDeductions,
              status: 'Pending',
              submitted_by: user.id,
              submitted_by_name: user.name,
              submitted_at: new Date().toISOString(),
              reviewed_by: null,
              reviewed_by_name: null,
              reviewed_at: null,
              review_note: '',
            };
            await insert('subcontract_claims', row, db);
            for (const measurement of measured)
              await insert(
                'subcontract_claim_measurements',
                {
                  id: randomUUID(),
                  project_id: order.project_id,
                  claim_id: row.id,
                  measurement_id: measurement.id,
                  created_at: new Date().toISOString(),
                },
                db,
              );
            for (const material of unclaimedMaterials)
              await update('subcontract_material_issues', material.id, { claim_id: row.id }, db);
            return row;
          }
          if (kind === 'subcontract-claims' && method === 'PATCH') {
            if (!can(user, 'approve:measurements') || !can(user, 'view:project_values'))
              fail('Subcontract claim approval denied', 403);
            const row = (await rows('subcontract_claims', db)).find((c) => c.id === id);
            if (!row || !allowed(row.project_id)) fail('Subcontract claim not found', 404);
            if (row.status !== 'Pending') fail('Subcontract claim already reviewed', 409);
            if (!canReviewSubmission(user, row.submitted_by))
              fail('A different authorized user must review this claim', 403);
            if (!['Approved', 'Rejected'].includes(body.status)) fail('Invalid review status');
            if (body.status === 'Approved') {
              const order = (await rows('subcontract_orders', db)).find(
                  (entry) => entry.id === row.subcontract_order_id,
                ),
                approved = (await rows('subcontract_claims', db)).filter(
                  (entry) =>
                    entry.subcontract_order_id === row.subcontract_order_id &&
                    entry.status === 'Approved',
                );
              if (!order || order.status !== 'Active')
                fail('Active subcontract work order not found', 409);
              const certified = approved.reduce(
                  (sum, entry) => sum + Math.round(Number(entry.gross_amount) * 100),
                  0,
                ),
                recovered = approved.reduce(
                  (sum, entry) => sum + Math.round(Number(entry.advance_recovery) * 100),
                  0,
                );
              if (
                certified + Math.round(Number(row.gross_amount) * 100) >
                Math.round(Number(order.contract_value) * 100)
              )
                fail('Approval would exceed the subcontract value', 409);
              if (
                recovered + Math.round(Number(row.advance_recovery) * 100) >
                Math.round(Number(order.advance_amount) * 100)
              )
                fail('Approval would exceed the outstanding mobilisation advance', 409);
            }
            const changes = {
              status: body.status,
              reviewed_by: user.id,
              reviewed_by_name: user.name,
              reviewed_at: new Date().toISOString(),
              review_note: optional(body.review_note, 1000),
            };
            await update('subcontract_claims', row.id, changes, db);
            if (body.status === 'Rejected') {
              if (db) {
                await db.query('DELETE FROM subcontract_claim_measurements WHERE claim_id=$1', [
                  row.id,
                ]);
                await db.query(
                  'UPDATE subcontract_material_issues SET claim_id=NULL WHERE claim_id=$1',
                  [row.id],
                );
              } else {
                memory.subcontract_claim_measurements =
                  memory.subcontract_claim_measurements.filter(
                    (entry) => entry.claim_id !== row.id,
                  );
                for (const material of memory.subcontract_material_issues)
                  if (material.claim_id === row.id) material.claim_id = null;
              }
            }
            return { ...row, ...changes };
          }
          fail('Not found', 404);
        },
      );
    },
  };
}
