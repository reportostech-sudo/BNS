import { workStageCatalogue } from './work-stage-catalogue.js';
import { workStageComplete, workStageOptions } from './public/work-stage-selection.js';
import { canReviewSubmission } from './public/review-access.js';
import { submissionReference } from './submission-reference.js';
import { maintenanceAction } from './equipment-maintenance.js';
import {
  canManageInsurance,
  canReportInsurance,
  insuranceClaimForUser,
  insuranceClaimUpdate,
  insuranceFieldUser,
  newInsuranceClaim,
} from './equipment-insurance.js';
import { validateFuelInvoice } from './fuel-invoice.js';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { can } from './access.js';
const fail = (message, status = 400) => {
  throw Object.assign(Error(message), { status });
};
const text = (v, label, max = 500) => {
  if (typeof v !== 'string' || !v.trim() || v.length > max) fail('Enter a valid ' + label);
  return v.trim();
};
const optional = (v, max = 1000) =>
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
    new Date(v).toISOString().slice(0, 10) !== v
  )
    fail('Enter a valid date');
  return v;
};
export const stockEffect = {
  Receipt: 1,
  Issue: -1,
  Return: 1,
  'Transfer in': 1,
  'Transfer out': -1,
  'Adjustment +': 1,
  'Adjustment -': -1,
};
const isFuelStock = (material) =>
  material.active !== false &&
  String(material.category).toLowerCase() === 'fuel' &&
  /^(l|ltr\.?|ltrs|litre[s]?|liter[s]?)$/i.test(String(material.unit).trim());
const canFulfilStation = (user, request) =>
  request.requested_by === user.id ||
  can(user, 'create:equipment') ||
  can(user, 'submit:equipment_logs');
const canFulfilFuel = (user, request, allowed) =>
  canFulfilStation(user, request) || (allowed(request.project_id) && can(user, 'create:materials'));
const fuelStockLabel = (material) => material.name + ' · ' + material.store_location;
export async function createSiteResources({ pool, memory, persistUsers = async () => {} }) {
  memory.material_transfer_corrections ??= [];
  memory.material_transfers ??= [];
  memory.material_transfer_losses ??= [];
  memory.material_use_events ??= [];
  memory.material_use_history ??= [];
  memory.material_transactions ??= [];
  memory.material_stock_counts ??= [];
  memory.equipment_logs ??= [];
  memory.equipment_transfers ??= [];
  memory.equipment_requests ??= [];
  memory.equipment_fuel_requests ??= [];
  memory.equipment_maintenance_requests ??= [];
  memory.equipment_insurance_claims ??= [];
  let queue = Promise.resolve();
  const local = !pool && process.env.COMMERCE_EPHEMERAL !== 'true';
  if (local)
    try {
      const saved = JSON.parse(
          await readFile(new URL('./data/site-resources.json', import.meta.url), 'utf8'),
        ),
        map = new Map();
      for (const p of saved.projects || []) {
        const current = memory.projects.find((x) => x.code === p.code);
        if (current) map.set(p.id, current.id);
      }
      for (const key of [
        'materials',
        'material_transactions',
        'material_stock_counts',
        'equipment',
        'equipment_logs',
        'equipment_transfers',
        'equipment_requests',
        'equipment_fuel_requests',
        'equipment_maintenance_requests',
        'equipment_insurance_claims',
      ])
        if (saved[key]) {
          memory[key] = saved[key];
          for (const row of memory[key]) row.project_id = map.get(row.project_id) || row.project_id;
        }
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
  const tableName = {
    project_milestones: 'project_milestones',
    material_transfer_corrections: 'material_transfer_corrections',
    material_transfers: 'material_transfers',
    material_transfer_losses: 'material_transfer_losses',
    material_use_events: 'material_use_events',
    material_use_history: 'material_use_history',
    projects: 'projects',
    users: 'users',
    project_members: 'project_members',
    materials: 'materials',
    material_transactions: 'material_transactions',
    material_stock_counts: 'material_stock_counts',
    equipment: 'equipment',
    equipment_logs: 'equipment_logs',
    equipment_transfers: 'equipment_transfers',
    equipment_requests: 'equipment_requests',
    equipment_fuel_requests: 'equipment_fuel_requests',
    equipment_maintenance_requests: 'equipment_maintenance_requests',
    equipment_insurance_claims: 'equipment_insurance_claims',
    equipment_expense_reviews: 'equipment_expense_reviews',
  };
  const rows = async (kind, db = pool) =>
    db
      ? (await db.query('SELECT * FROM ' + tableName[kind])).rows.map((r) => {
          for (const k of [
            'actual_start',
            'actual_finish',
            'transaction_date',
            'counted_date',
            'deployed_date',
            'log_date',
            'purchase_date',
            'insurance_expiry',
            'tax_expiry',
            'fitness_expiry',
            'next_service_date',
            'transfer_date',
            'required_from',
            'required_to',
            'request_date',
            'fulfilled_date',
            'completed_date',
            'incident_date',
            'filing_deadline',
            'follow_up_date',
            'submitted_date',
            'settled_date',
          ])
            if (r[k] instanceof Date) r[k] = r[k].toISOString().slice(0, 10);
          return r;
        })
      : memory[kind];
  async function persist() {
    if (!local) return;
    await mkdir(new URL('./data/', import.meta.url), { recursive: true });
    await writeFile(
      new URL('./data/site-resources.tmp', import.meta.url),
      JSON.stringify({
        projects: memory.projects,
        materials: memory.materials,
        material_transactions: memory.material_transactions,
        material_stock_counts: memory.material_stock_counts,
        equipment: memory.equipment,
        equipment_logs: memory.equipment_logs,
        equipment_transfers: memory.equipment_transfers,
        equipment_requests: memory.equipment_requests,
        equipment_fuel_requests: memory.equipment_fuel_requests,
        equipment_maintenance_requests: memory.equipment_maintenance_requests,
        equipment_insurance_claims: memory.equipment_insurance_claims,
      }),
    );
    await rename(
      new URL('./data/site-resources.tmp', import.meta.url),
      new URL('./data/site-resources.json', import.meta.url),
    );
  }
  async function insert(kind, row, db) {
    if (db) {
      const keys = Object.keys(row);
      await db.query(
        `INSERT INTO ${tableName[kind]}(${keys.join(',')}) VALUES(${keys.map((_, i) => '$' + (i + 1)).join(',')})`,
        Object.values(row),
      );
    } else memory[kind].push(row);
  }
  async function patch(kind, id, changes, db) {
    if (db) {
      const keys = Object.keys(changes);
      await db.query(
        `UPDATE ${tableName[kind]} SET ${keys.map((k, i) => k + '=$' + (i + 1)).join(',')} WHERE id=$${keys.length + 1}`,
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
        if (lock) await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [lock]);
        const result = await fn(db);
        await db.query('COMMIT');
        return result;
      } catch (e) {
        await db.query('ROLLBACK');
        if (e.code === '23505') fail('Reference or asset code already exists', 409);
        throw e;
      } finally {
        db.release();
      }
    }
    let release;
    const prior = queue;
    queue = new Promise((r) => (release = r));
    await prior;
    const snapshot = structuredClone({
      materials: memory.materials,
      material_transactions: memory.material_transactions,
      material_stock_counts: memory.material_stock_counts,
      equipment: memory.equipment,
      equipment_logs: memory.equipment_logs,
      equipment_transfers: memory.equipment_transfers,
      equipment_requests: memory.equipment_requests,
      equipment_fuel_requests: memory.equipment_fuel_requests,
      equipment_maintenance_requests: memory.equipment_maintenance_requests,
      equipment_insurance_claims: memory.equipment_insurance_claims,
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
  const projectOk = async (id, allowed, db) =>
    allowed(id) && (await rows('projects', db)).some((p) => p.id === id);
  const equipmentLocation = (value) => (value === 'head-office' ? null : value);
  const equipmentLocationOk = (id, allowed, db) =>
    id === null ? allowed(null) : projectOk(id, allowed, db);
  function materialBalances(materials, transactions) {
    return materials.map((m) => {
      const opening = Number(m.opening_stock ?? m.stock ?? 0),
        stock = transactions
          .filter((t) => t.material_id === m.id)
          .reduce((n, t) => n + stockEffect[t.type] * Number(t.quantity), opening);
      return { ...m, opening_stock: opening, stock };
    });
  }
  const stageRows = async (db = pool) => (await rows('project_milestones', db)) || [];
  async function logStage(equipment, body, db) {
    const stages = (await workStageCatalogue(db, memory)).filter(
      (m) => m.project_id === equipment.project_id,
    );
    const assigned = stages.find(
      (stage) => stage.id === equipment.assigned_milestone_id && !workStageComplete(stage),
    );
    const logDate = day(body.log_date);
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kathmandu' }).format(
      new Date(),
    );
    const options = workStageOptions(stages, logDate, { historical: logDate < today });
    const [active] = options.preferred;
    const chosen = body.milestone_id || (options.preferred.length === 1 ? active.id : assigned?.id);
    if (chosen) {
      const stage = stages.find((m) => m.id === chosen);
      if (!stage) fail('Choose a stage from the equipment project');
      return { milestone_id: stage.id, stage_title: stage.title };
    }
    if (options.preferred.length > 1)
      fail('Several stages are running. Choose the stage for this equipment log.');
    if (options.stages.length) fail('Select the related project stage for this equipment log.');
    return { milestone_id: null, stage_title: '' };
  }
  async function data(user, allowed, db = pool) {
    const costAccess = can(user, 'view:resource_costs'),
      canApproveRequest = (request) =>
        request.status === 'Pending' &&
        allowed(request.project_id) &&
        can(user, 'approve:equipment_logs'),
      fieldUser = ['driver', 'equipment_operator'].includes(user.role);
    const everyEquipment = await rows('equipment', db);
    const fieldProjects = new Set(
      fieldUser
        ? everyEquipment.filter((e) => e.assigned_user_id === user.id).map((e) => e.project_id)
        : [],
    );
    const stockScope = (project) => (fieldUser ? fieldProjects.has(project) : allowed(project));
    const allTransactions = (await rows('material_transactions', db)).filter((r) =>
      stockScope(r.project_id),
    );
    const stockItems = (await rows('materials', db)).filter((r) => stockScope(r.project_id));
    const materials = fieldUser ? [] : materialBalances(stockItems, allTransactions);
    const fuelStocks = fieldUser
      ? materialBalances(stockItems.filter(isFuelStock), allTransactions)
      : materials.filter(isFuelStock);
    let allEquipment = everyEquipment.filter((r) =>
      fieldUser ? r.assigned_user_id === user.id : allowed(r.project_id),
    );
    const equipmentIds = new Set(allEquipment.map((r) => r.id)),
      allLogs = (await rows('equipment_logs', db))
        .filter((r) => (fieldUser ? equipmentIds.has(r.equipment_id) : allowed(r.project_id)))
        .map((r) => ({
          ...r,
          equipment_name: everyEquipment.find((e) => e.id === r.equipment_id)?.name || 'Equipment',
          meter_unit_snapshot:
            everyEquipment.find((e) => e.id === r.equipment_id)?.meter_unit || 'Hours',
        }));
    const workIds = allLogs.filter((row) => row.work_hours != null).map((row) => row.id);
    if (workIds.length) {
      const billed = db
        ? (
            await db.query(
              `SELECT log_id, status FROM bills CROSS JOIN LATERAL unnest(equipment_log_ids) AS work(log_id)
           WHERE equipment_log_ids && $1::uuid[] AND log_id=ANY($1) AND status <> 'Voided'`,
              [workIds],
            )
          ).rows
        : (memory.bills || [])
            .filter((bill) => bill.status !== 'Voided')
            .flatMap((bill) =>
              (bill.equipment_log_ids || []).map((log_id) => ({ log_id, status: bill.status })),
            );
      const statusByLog = new Map(billed.map(({ log_id, status }) => [log_id, status]));
      for (const log of allLogs) log.work_bill_status = statusByLog.get(log.id) ?? null;
    }
    const projectRows = await rows('projects', db);
    const transactions = fieldUser
        ? []
        : costAccess
          ? allTransactions
          : allTransactions.map(({ unit_rate, ...r }) => r),
      equipment = allEquipment.map((e) => {
        const approved = allLogs.filter(
            (l) => l.equipment_id === e.id && (l.approval_status || 'Approved') === 'Approved',
          ),
          enriched = {
            ownership: 'In-house',
            category: 'Machine',
            meter_unit: 'Hours',
            usage_mode: e.ownership === 'Rented' ? 'Hired in' : 'Company project',
            ...e,
            project_name:
              e.project_id === null
                ? 'Head Office'
                : projectRows.find((p) => p.id === e.project_id)?.name || 'Assigned project',
            hours: approved.reduce(
              (v, l) => Math.max(v, Number(l.closing_meter)),
              Number(e.hours || 0),
            ),
          };
        if (!costAccess) delete enriched.rental_rate;
        return enriched;
      }),
      logs = costAccess
        ? allLogs
        : allLogs.map(({ fuel_cost, rental_charge, rental_income, maintenance_cost, ...r }) => r);
    let operators = [];
    if (!fieldUser) {
      const users = await rows('users', db),
        members = await rows('project_members', db);
      operators = users
        .filter((u) => u.active !== false && ['driver', 'equipment_operator'].includes(u.role))
        .flatMap((u) => {
          const assigned = members.filter((m) => m.user_id === u.id && allowed(m.project_id));
          return assigned.length
            ? assigned.map((m) => ({
                id: u.id,
                name: u.name,
                role: u.role,
                project_id: m.project_id,
              }))
            : [{ id: u.id, name: u.name, role: u.role, project_id: null }];
        });
    }
    const transfers = (await rows('equipment_transfers', db))
        .filter((t) => allowed(t.from_project_id) || allowed(t.to_project_id))
        .filter((t) => !fieldUser || equipmentIds.has(t.equipment_id)),
      fuelRequests = (await rows('equipment_fuel_requests', db)).filter((r) =>
        fieldUser
          ? equipmentIds.has(r.equipment_id) || canApproveRequest(r)
          : allowed(r.project_id),
      );
    const stockTransfers = can(user, 'create:materials')
        ? (await rows('material_transfers', db)).filter(
            (t) => allowed(t.source_project_id) || allowed(t.destination_project_id),
          )
        : [],
      transferLosses = stockTransfers.length
        ? (await rows('material_transfer_losses', db))
            .filter((l) => stockTransfers.some((t) => t.id === l.transfer_id))
            .map((l) => {
              const t = stockTransfers.find((t) => t.id === l.transfer_id);
              return {
                ...l,
                project_id: t.source_project_id,
                reference: t.reference,
                unit: t.unit,
                can_review:
                  l.status === 'Pending' &&
                  canReviewSubmission(user, l.created_by) &&
                  allowed(t.source_project_id) &&
                  can(user, 'approve:transfer_losses'),
              };
            })
        : [];
    const transferCorrections = stockTransfers.length
      ? (await rows('material_transfer_corrections', db))
          .filter((c) => stockTransfers.some((t) => t.id === c.transfer_id))
          .map((c) => {
            const t = stockTransfers.find((t) => t.id === c.transfer_id);
            return {
              ...c,
              reference: t.reference,
              unit: t.unit,
              can_review:
                c.status === 'Pending' &&
                canReviewSubmission(user, c.created_by) &&
                allowed(c.project_id) &&
                can(user, 'approve:transfer_corrections'),
            };
          })
      : [];
    return {
      equipment_stages: (await workStageCatalogue(db, memory)).filter((m) =>
        fieldUser ? allEquipment.some((x) => x.project_id === m.project_id) : allowed(m.project_id),
      ),
      material_transfer_corrections: transferCorrections,
      material_transfer_losses: transferLosses,
      material_use_events: ['create:materials', 'record:material_use', 'manage:material_use'].some(
        (p) => can(user, p),
      )
        ? (await rows('material_use_events', db)).filter((r) => allowed(r.project_id))
        : [],
      material_use_history: ['create:materials', 'record:material_use', 'manage:material_use'].some(
        (p) => can(user, p),
      )
        ? (await rows('material_use_history', db)).filter((r) => allowed(r.project_id))
        : [],
      material_stock_counts: ['record:stock_counts', 'approve:stock_counts'].some((p) =>
        can(user, p),
      )
        ? (await rows('material_stock_counts', db))
            .filter((r) => allowed(r.project_id))
            .map((r) => ({
              ...r,
              can_review:
                r.status === 'Pending' &&
                canReviewSubmission(user, r.submitted_by) &&
                can(user, 'approve:stock_counts'),
            }))
        : [],
      equipment_expense_reviews: ((await rows('equipment_expense_reviews', db)) || []).filter((r) =>
        allowed(r.project_id),
      ),
      materials: materials.map((material) => ({
        ...material,
        is_fuel_stock: isFuelStock(material),
      })),
      material_transactions: transactions,
      equipment,
      equipment_logs: logs,
      equipment_transfers: transfers,
      equipment_requests: (await rows('equipment_requests', db))
        .filter((request) => allowed(request.project_id))
        .map((request) => ({
          ...request,
          can_review:
            request.status === 'Pending' &&
            canReviewSubmission(user, request.requested_by) &&
            can(user, 'allocate:equipment'),
        })),
      equipment_maintenance_requests: (await rows('equipment_maintenance_requests', db))
        .filter((r) =>
          fieldUser
            ? equipmentIds.has(r.equipment_id) || canApproveRequest(r)
            : allowed(r.project_id),
        )
        .map((r) => {
          const safe = {
            ...r,
            can_approve: canApproveRequest(r),
            invoice_photo:
              typeof r.invoice_photo === 'string' ? JSON.parse(r.invoice_photo) : r.invoice_photo,
          };
          if (
            !costAccess &&
            !can(user, 'view:commerce') &&
            !can(user, 'approve:equipment_logs') &&
            r.requested_by !== user.id
          ) {
            delete safe.actual_cost;
            delete safe.invoice_photo;
          }
          return safe;
        }),
      equipment_fuel_requests: fuelRequests.map((r) => {
        const machine = everyEquipment.find((e) => e.id === r.equipment_id);
        const canFulfil = r.status === 'Approved' && canFulfilFuel(user, r, allowed);
        const stockMovement = allTransactions.find((t) => t.id === r.stock_movement_id);
        const stockItem =
          stockMovement && stockItems.find((m) => m.id === stockMovement.material_id);
        const safe = {
          ...r,
          can_approve: canApproveRequest(r),
          can_fulfil: canFulfil,
          can_fulfil_station: canFulfil && canFulfilStation(user, r),
          ...(r.stock_movement_id
            ? { stock_source: stockItem ? fuelStockLabel(stockItem) : 'Site drum' }
            : {}),
          ...(canFulfil &&
          r.project_id != null &&
          machine?.project_id === r.project_id &&
          (allowed(r.project_id) || machine.assigned_user_id === user.id)
            ? {
                fuel_stock_options: fuelStocks
                  .filter((m) => m.project_id === r.project_id)
                  .map((m) => ({
                    id: m.id,
                    label: fuelStockLabel(m),
                    stock: Number(m.stock.toFixed(6)),
                  })),
              }
            : {}),
          invoice_photo:
            typeof r.invoice_photo === 'string' ? JSON.parse(r.invoice_photo) : r.invoice_photo,
        };
        if (
          !costAccess &&
          !can(user, 'view:commerce') &&
          !can(user, 'approve:equipment_logs') &&
          r.requested_by !== user.id &&
          r.fulfilled_by !== user.id
        ) {
          delete safe.refill_amount;
          delete safe.invoice_photo;
        }
        return safe;
      }),
      operators,
      equipment_insurance_claims: canReportInsurance(user)
        ? (await rows('equipment_insurance_claims', db))
            .filter((r) => (fieldUser ? r.reported_by === user.id : allowed(r.project_id)))
            .map((r) => insuranceClaimForUser(r, user))
        : [],
      can_report_insurance: canReportInsurance(user),
      can_manage_office_equipment: allowed(null) && can(user, 'create:equipment'),
      can_view_cost: costAccess,
    };
  }
  await persist();
  return {
    data,
    async vehicleFuel(user, scope, equipmentId, from, to) {
      const projects = scope === null ? null : [...scope];
      const scoped = (row) =>
        row.equipment_id === equipmentId && (scope === null || scope.has(row.project_id));
      const [requests, logs] = pool
        ? await Promise.all([
            pool
              .query(
                `SELECT id, request_date::text, status, purpose, destination, requested_quantity, approved_quantity,
                    fulfilled_date::text, fulfilled_quantity, refill_amount, receipt_reference, stock_movement_id,
                    requested_by, fulfilled_by, rejection_reason
             FROM equipment_fuel_requests WHERE equipment_id=$1 AND
               ($2::uuid[] IS NULL OR project_id=ANY($2) OR (project_id IS NULL AND array_position($2::uuid[], NULL) IS NOT NULL)) AND
               (request_date BETWEEN $3 AND $4 OR fulfilled_date BETWEEN $3 AND $4)
             ORDER BY COALESCE(equipment_fuel_requests.fulfilled_date, equipment_fuel_requests.request_date) DESC, id`,
                [equipmentId, projects, from, to],
              )
              .then((result) => result.rows),
            pool
              .query(
                `SELECT id, log_date::text, approval_status, fuel_quantity, fuel_cost, reference
             FROM equipment_logs WHERE equipment_id=$1 AND
               ($2::uuid[] IS NULL OR project_id=ANY($2) OR (project_id IS NULL AND array_position($2::uuid[], NULL) IS NOT NULL)) AND log_date BETWEEN $3 AND $4
               AND (fuel_quantity > 0 OR fuel_cost > 0) ORDER BY log_date DESC, id`,
                [equipmentId, projects, from, to],
              )
              .then((result) => result.rows),
          ])
        : [
            memory.equipment_fuel_requests.filter(
              (row) =>
                scoped(row) &&
                ((row.request_date >= from && row.request_date <= to) ||
                  (row.fulfilled_date >= from && row.fulfilled_date <= to)),
            ),
            memory.equipment_logs.filter(
              (row) =>
                scoped(row) &&
                row.log_date >= from &&
                row.log_date <= to &&
                (row.fuel_quantity > 0 || row.fuel_cost > 0),
            ),
          ];
      const viewCosts = can(user, 'view:resource_costs');
      const viewRefillCosts =
        viewCosts || can(user, 'view:commerce') || can(user, 'approve:equipment_logs');
      return {
        requests: requests.map((row) => {
          const { requested_by, fulfilled_by, refill_amount, invoice_photo, ...details } = row;
          return {
            ...details,
            ...(viewRefillCosts || requested_by === user.id || fulfilled_by === user.id
              ? { refill_amount }
              : {}),
          };
        }),
        logs: logs
          .filter((row) => viewCosts || Number(row.fuel_quantity) > 0)
          .map((row) => ({
            id: row.id,
            log_date: row.log_date,
            approval_status: row.approval_status || 'Approved',
            fuel_quantity: row.fuel_quantity,
            reference: row.reference,
            ...(viewCosts ? { fuel_cost: row.fuel_cost } : {}),
          })),
      };
    },
    persistShared: persist,
    async handle({ path, method, body, user, allowed }) {
      if (method === 'GET' && path === '/api/site-resources') return data(user, allowed);
      const parts = path.split('/'),
        kind = parts[3],
        id = parts[4];
      if (kind === 'equipment-insurance-claims') {
        const creating = method === 'POST' && parts.length === 4;
        if (!creating && !(method === 'PATCH' && parts.length === 5 && id))
          fail('Method not allowed', 405);
        if (!(creating ? canReportInsurance(user) : canManageInsurance(user)))
          fail('Insurance claim access denied', 403);
        if (creating && typeof body.equipment_id !== 'string')
          fail('Select a company vehicle or equipment');
        const submission = creating ? submissionReference(body) : null;
        return transaction(creating ? body.equipment_id : id, async (db) => {
          const claims = await rows('equipment_insurance_claims', db);
          if (creating) {
            const prior = submission && claims.find((row) => row.id === submission.id);
            if (prior) {
              if (
                prior.reported_by !== user.id ||
                (!insuranceFieldUser(user) && !allowed(prior.project_id))
              )
                fail('Insurance claim not found', 404);
              if (prior.submission_hash !== submission.hash)
                fail('This incident submission was already used', 409);
              return insuranceClaimForUser(prior, user);
            }
            const equipment = (await rows('equipment', db)).find(
              (row) =>
                row.id === body.equipment_id &&
                row.ownership === 'In-house' &&
                (insuranceFieldUser(user)
                  ? row.assigned_user_id === user.id
                  : allowed(row.project_id)),
            );
            if (!equipment) fail('Company vehicle or equipment not found', 404);
            const claim = {
              ...newInsuranceClaim(body, equipment, user),
              id: submission?.id || randomUUID(),
              submission_hash: submission?.hash ?? null,
            };
            await insert('equipment_insurance_claims', claim, db);
            return insuranceClaimForUser(claim, user);
          }
          const claim = claims.find((row) => row.id === id && allowed(row.project_id));
          if (!claim) fail('Insurance claim not found', 404);
          if (Number(body.version) !== claim.version)
            fail('This claim changed. Refresh the register and try again.', 409);
          const changes = insuranceClaimUpdate(body, claim, user);
          await patch('equipment_insurance_claims', id, changes, db);
          return insuranceClaimForUser({ ...claim, ...changes }, user);
        });
      }
      if (
        ![
          'materials',
          'material-transactions',
          'stock-counts',
          'equipment',
          'equipment-logs',
          'equipment-transfers',
          'equipment-requests',
          'equipment-fuel-requests',
          'equipment-maintenance-requests',
        ].includes(kind) ||
        !['POST', 'PATCH'].includes(method) ||
        (method === 'PATCH' &&
          ![
            'equipment',
            'equipment-logs',
            'equipment-requests',
            'equipment-fuel-requests',
            'equipment-maintenance-requests',
            'stock-counts',
          ].includes(kind))
      )
        fail('Method not allowed', 405);
      const internal = kind.replaceAll('-', '_');
      if (internal === 'stock_counts' && method === 'POST' && !can(user, 'record:stock_counts'))
        fail('Stock count recording permission required', 403);
      if (internal === 'stock_counts' && method === 'PATCH' && !can(user, 'approve:stock_counts'))
        fail('Stock count approval permission required', 403);
      if (
        ['materials', 'material_transactions'].includes(internal) &&
        !can(user, 'create:materials')
      )
        fail('Material management access denied', 403);
      if (['equipment', 'equipment_transfers'].includes(internal) && !can(user, 'create:equipment'))
        fail('Equipment management access denied', 403);
      if (internal === 'equipment_requests' && method === 'POST' && !can(user, 'request:equipment'))
        fail('Equipment request access denied', 403);
      if (
        internal === 'equipment_requests' &&
        method === 'PATCH' &&
        !can(user, 'allocate:equipment')
      )
        fail('Equipment allocation access denied', 403);
      if (
        internal === 'equipment_fuel_requests' &&
        method === 'POST' &&
        !can(user, 'create:equipment') &&
        !can(user, 'submit:equipment_logs')
      )
        fail('Fuel request access denied', 403);
      if (
        internal === 'equipment_logs' &&
        method === 'POST' &&
        !can(user, 'create:equipment') &&
        !can(user, 'submit:equipment_logs')
      )
        fail('Equipment log submission access denied', 403);
      if (
        internal === 'equipment_logs' &&
        method === 'PATCH' &&
        !can(user, 'approve:equipment_logs')
      )
        fail('Equipment log approval access denied', 403);
      return transaction(
        internal === 'equipment_requests' || (internal === 'equipment_fuel_requests' && id)
          ? id || body.project_id
          : body.equipment_id || body.material_id || body.project_id || id,
        async (db) => {
          if (internal === 'equipment_requests') {
            if (method === 'POST') {
              if (!(await projectOk(body.project_id, allowed, db)))
                fail('Project access denied', 403);
              const requiredFrom = day(body.required_from),
                requiredTo = day(body.required_to);
              if (requiredTo < requiredFrom)
                fail('Required-to date cannot precede required-from date');
              const milestoneId = optional(body.milestone_id, 100) || null;
              if (
                milestoneId &&
                !(await stageRows(db)).some(
                  (stage) => stage.id === milestoneId && stage.project_id === body.project_id,
                )
              )
                fail('Choose a stage from the requested project');
              const requestNo = text(body.request_no, 'request reference', 100),
                requests = await rows('equipment_requests', db);
              if (
                requests.some(
                  (request) => request.request_no.toLowerCase() === requestNo.toLowerCase(),
                )
              )
                fail('This equipment request reference already exists', 409);
              const now = new Date().toISOString(),
                row = {
                  id: randomUUID(),
                  project_id: body.project_id,
                  milestone_id: milestoneId,
                  request_no: requestNo,
                  machine_type: text(body.machine_type, 'machine type', 200),
                  work_description: text(body.work_description, 'planned work', 1000),
                  site_location: text(body.site_location, 'site location', 300),
                  required_from: requiredFrom,
                  required_to: requiredTo,
                  priority: ['Normal', 'Urgent', 'Critical'].includes(body.priority)
                    ? body.priority
                    : 'Normal',
                  operator_required:
                    body.operator_required === true ||
                    body.operator_required === 'true' ||
                    body.operator_required === 'on',
                  status: 'Pending',
                  equipment_id: null,
                  decision_note: '',
                  requested_by: user.id,
                  requested_by_name: user.name,
                  requested_at: now,
                  reviewed_by: null,
                  reviewed_by_name: '',
                  reviewed_at: null,
                  version: 1,
                };
              await insert('equipment_requests', row, db);
              return row;
            }
            if (db)
              await db.query('SELECT id FROM equipment_requests WHERE id=$1 FOR UPDATE', [id]);
            const request = (await rows('equipment_requests', db)).find(
              (item) => item.id === id && allowed(item.project_id),
            );
            if (!request) fail('Equipment request not found', 404);
            if (request.status !== 'Pending') fail('Equipment request is no longer pending', 409);
            if (!canReviewSubmission(user, request.requested_by))
              fail('A different authorized user must allocate the machine', 403);
            if (Number(body.version) !== Number(request.version))
              fail('Equipment request changed. Refresh before deciding.', 409);
            if (!['Approved', 'Rejected'].includes(body.status))
              fail('Choose Approved or Rejected');
            const now = new Date().toISOString(),
              changes = {
                status: body.status,
                decision_note: text(body.decision_note, 'decision note', 1000),
                reviewed_by: user.id,
                reviewed_by_name: user.name,
                reviewed_at: now,
                version: Number(request.version) + 1,
              };
            if (body.status === 'Approved') {
              if (db)
                await db.query('SELECT id FROM equipment WHERE id=$1 FOR UPDATE', [
                  body.equipment_id,
                ]);
              const overlap = (await rows('equipment_requests', db)).some(
                (other) =>
                  other.status === 'Approved' &&
                  other.equipment_id === body.equipment_id &&
                  other.required_from <= request.required_to &&
                  other.required_to >= request.required_from,
              );
              const reserved =
                db &&
                (
                  await db.query(
                    "SELECT 1 FROM resource_reservations WHERE resource_type='Equipment' AND resource_id=$1 AND cancelled_at IS NULL AND starts_on-travel_days <= $2::date AND ends_on >= $3::date LIMIT 1",
                    [body.equipment_id, request.required_to, request.required_from],
                  )
                ).rowCount;
              if (overlap || reserved)
                fail('This machine already has a booking during the requested dates', 409);
              const equipment = (await rows('equipment', db)).find(
                (item) => item.id === body.equipment_id && allowed(item.project_id),
              );
              if (!equipment) fail('Choose an accessible machine to allocate');
              if (['Breakdown', 'Maintenance'].includes(equipment.status))
                fail('A machine under breakdown or maintenance cannot be allocated');
              changes.equipment_id = equipment.id;
              if (equipment.project_id !== request.project_id) {
                const transfer = {
                  id: randomUUID(),
                  equipment_id: equipment.id,
                  from_project_id: equipment.project_id,
                  to_project_id: request.project_id,
                  from_assigned_user_id: equipment.assigned_user_id || null,
                  to_assigned_user_id: null,
                  transfer_date: day(body.transfer_date),
                  meter_reading: number(body.meter_reading, 'meter reading'),
                  reason:
                    'Allocated against ' + request.request_no + ': ' + request.work_description,
                  reference: 'REQ-' + request.id,
                  created_by: user.id,
                  created_by_name: user.name,
                  created_at: now,
                };
                if (transfer.meter_reading < Number(equipment.hours || 0))
                  fail('Transfer meter cannot be below the confirmed equipment meter');
                await insert('equipment_transfers', transfer, db);
                await patch(
                  'equipment',
                  equipment.id,
                  {
                    project_id: request.project_id,
                    assigned_milestone_id: request.milestone_id,
                    assigned_user_id: null,
                    deployed_date: transfer.transfer_date,
                    hours: transfer.meter_reading,
                    status: 'Active',
                  },
                  db,
                );
              } else
                await patch(
                  'equipment',
                  equipment.id,
                  {
                    assigned_milestone_id: request.milestone_id,
                    status: 'Active',
                  },
                  db,
                );
            }
            await patch('equipment_requests', request.id, changes, db);
            return { ...request, ...changes };
          }
          if (internal === 'stock_counts') {
            if (method === 'POST') {
              if (db)
                await db.query('SELECT id FROM materials WHERE id=$1 FOR UPDATE', [
                  body.material_id,
                ]);
              const material = (await rows('materials', db)).find((m) => m.id === body.material_id);
              if (!material || !allowed(material.project_id)) fail('Material not found', 404);
              const counts = await rows('material_stock_counts', db);
              if (counts.some((r) => r.material_id === material.id && r.status === 'Pending'))
                fail('This material already has a pending physical count', 409);
              const countNo = text(body.count_no, 'count reference', 100);
              if (
                counts.some(
                  (r) =>
                    r.project_id === material.project_id &&
                    r.count_no.toLowerCase() === countNo.toLowerCase(),
                )
              )
                fail('This stock count reference already exists', 409);
              const current = materialBalances(
                  [material],
                  await rows('material_transactions', db),
                )[0].stock,
                counted = number(body.counted_quantity, 'physical quantity'),
                variance = counted - current,
                note = optional(body.note, 1000);
              if (variance && !note) fail('Explain the physical stock variance');
              const row = {
                id: randomUUID(),
                project_id: material.project_id,
                material_id: material.id,
                count_no: countNo,
                counted_date: day(body.counted_date),
                system_quantity: current,
                counted_quantity: counted,
                variance_quantity: variance,
                note,
                status: 'Pending',
                version: 1,
                submitted_by: user.id,
                submitted_by_name: user.name,
                submitted_at: new Date().toISOString(),
                reviewed_by: null,
                reviewed_by_name: '',
                reviewed_at: null,
                decision_note: '',
                adjustment_transaction_id: null,
              };
              await insert('material_stock_counts', row, db);
              return row;
            }
            if (db)
              await db.query('SELECT id FROM material_stock_counts WHERE id=$1 FOR UPDATE', [id]);
            const count = (await rows('material_stock_counts', db)).find((r) => r.id === id);
            if (!count || !allowed(count.project_id)) fail('Stock count not found', 404);
            if (count.status !== 'Pending') fail('This stock count is no longer pending', 409);
            if (!canReviewSubmission(user, count.submitted_by))
              fail('A different authorized user must review this count', 409);
            if (Number(body.version) !== Number(count.version))
              fail('This stock count changed. Refresh before reviewing.', 409);
            if (!['Approved', 'Rejected'].includes(body.status))
              fail('Choose Approved or Rejected');
            const decisionNote = optional(body.decision_note, 1000);
            if (body.status === 'Rejected' && !decisionNote) fail('Enter a rejection reason');
            let adjustmentId = null;
            if (body.status === 'Approved') {
              if (db)
                await db.query('SELECT id FROM materials WHERE id=$1 FOR UPDATE', [
                  count.material_id,
                ]);
              const material = (await rows('materials', db)).find(
                (m) => m.id === count.material_id,
              );
              if (!material) fail('Material not found', 404);
              const transactions = await rows('material_transactions', db),
                current = materialBalances([material], transactions)[0].stock;
              if (Math.abs(current - Number(count.system_quantity)) > 0.0000005)
                fail(
                  'Stock moved after this count. Reject it and record a fresh physical count.',
                  409,
                );
              const variance = Number(count.variance_quantity);
              if (Math.abs(variance) > 0.0000005) {
                adjustmentId = randomUUID();
                await insert(
                  'material_transactions',
                  {
                    id: adjustmentId,
                    project_id: count.project_id,
                    material_id: count.material_id,
                    transaction_date: count.counted_date,
                    type: variance > 0 ? 'Adjustment +' : 'Adjustment -',
                    custody_tracked: false,
                    quantity: Math.abs(variance),
                    unit_rate: 0,
                    reference: 'COUNT-' + count.count_no,
                    party: 'Physical stock reconciliation',
                    destination: '',
                    remarks: count.note,
                    created_by: user.id,
                    created_by_name: user.name,
                    created_at: new Date().toISOString(),
                    stock_count_id: count.id,
                  },
                  db,
                );
                await patch(
                  'materials',
                  material.id,
                  { stock: Number(count.counted_quantity) },
                  db,
                );
              }
            }
            const changes = {
              status: body.status,
              version: Number(count.version) + 1,
              reviewed_by: user.id,
              reviewed_by_name: user.name,
              reviewed_at: new Date().toISOString(),
              decision_note: decisionNote,
              adjustment_transaction_id: adjustmentId,
            };
            await patch('material_stock_counts', count.id, changes, db);
            return { ...count, ...changes };
          }
          if (internal === 'equipment_maintenance_requests')
            return maintenanceAction({ method, id, body, user, allowed, db, rows, insert, patch });
          if (internal === 'materials') {
            if (!(await projectOk(body.project_id, allowed, db)))
              fail('Project access denied', 403);
            const opening = number(body.opening_stock, 'opening stock');
            const row = {
              id: randomUUID(),
              project_id: body.project_id,
              name: text(body.name, 'material name'),
              category: text(body.category, 'category', 100),
              specification: optional(body.specification, 300),
              unit: text(body.unit, 'unit', 30),
              store_location: text(body.store_location, 'store location', 100),
              stock: opening,
              opening_stock: opening,
              minimum: number(body.minimum, 'minimum stock'),
              active: true,
            };
            await insert('materials', row, db);
            return row;
          }
          if (internal === 'material_transactions') {
            if (db)
              await db.query('SELECT id FROM materials WHERE id=$1 FOR UPDATE', [body.material_id]);
            const material = (await rows('materials', db)).find((m) => m.id === body.material_id);
            if (!material || !allowed(material.project_id)) fail('Material not found', 404);
            if (['Transfer in', 'Transfer out'].includes(body.type))
              fail(
                'Use Materials → Project stock transfers for dispatch and confirmed receipt',
                409,
              );
            if (body.type === 'Return')
              fail(
                'Record returns against the original issue in Materials → Site use & returns',
                409,
              );
            if (body.type === 'Issue' && user.role !== 'director')
              fail(
                'Issue stock against a manager or supervisor request in Materials → Stock requests for work',
                409,
              );
            if (body.type === 'Issue')
              text(body.party, 'receiving team or responsible person', 200);
            if (!Object.hasOwn(stockEffect, body.type)) fail('Invalid stock transaction type');
            const quantity = number(body.quantity, 'quantity', 0.000001),
              transactions = await rows('material_transactions', db),
              reference = text(body.reference, 'reference', 100);
            if (
              transactions.some(
                (t) =>
                  t.project_id === material.project_id &&
                  t.reference.toLowerCase() === reference.toLowerCase(),
              )
            )
              fail('A stock movement with this reference already exists', 409);
            if (body.type.startsWith('Transfer') && !optional(body.destination, 200))
              fail('Enter the transfer source or destination');
            const current = materialBalances([material], transactions)[0].stock;
            if (stockEffect[body.type] < 0 && quantity > current)
              fail('Insufficient stock for this issue or transfer', 409);
            const row = {
              id: randomUUID(),
              project_id: material.project_id,
              material_id: material.id,
              transaction_date: day(body.transaction_date),
              type: body.type,
              custody_tracked: body.type === 'Issue',
              quantity,
              unit_rate: can(user, 'view:resource_costs')
                ? number(body.unit_rate ?? 0, 'unit rate')
                : 0,
              reference,
              party: optional(body.party, 200),
              destination: optional(body.destination, 200),
              remarks: optional(body.remarks),
              created_by: user.id,
              created_by_name: user.name,
              created_at: new Date().toISOString(),
            };
            await insert('material_transactions', row, db);
            await patch(
              'materials',
              material.id,
              { stock: current + stockEffect[row.type] * quantity },
              db,
            );
            return row;
          }
          if (internal === 'equipment') {
            const existing = id ? (await rows('equipment', db)).find((e) => e.id === id) : null,
              projectId = Object.hasOwn(body, 'project_id')
                ? equipmentLocation(body.project_id)
                : existing?.project_id;
            if (id && (!existing || !allowed(existing.project_id)))
              fail('Equipment not found', 404);
            if (!(await equipmentLocationOk(projectId, allowed, db)))
              fail('Equipment location access denied', 403);
            if (!['In-house', 'Rented'].includes(body.ownership))
              fail('Select equipment ownership');
            const assignedUserId = optional(body.assigned_user_id, 100) || null;
            if (assignedUserId) {
              const assigned = (await rows('users', db)).find(
                  (u) =>
                    u.id === assignedUserId &&
                    u.active !== false &&
                    ['driver', 'equipment_operator'].includes(u.role),
                ),
                member = (await rows('project_members', db)).some(
                  (m) => m.user_id === assignedUserId && m.project_id === projectId,
                );
              if (!assigned) fail('Select an active driver or equipment operator account');
            }
            const registration = text(body.registration, 'asset or registration number', 100),
              all = await rows('equipment', db);
            if (
              all.some(
                (e) => e.id !== id && e.registration.toLowerCase() === registration.toLowerCase(),
              )
            )
              fail('This asset or registration number already exists', 409);
            const usageMode = ['Company project', 'Rented out', 'Hired in'].includes(
                body.usage_mode,
              )
                ? body.usage_mode
                : body.ownership === 'Rented'
                  ? 'Hired in'
                  : 'Company project',
              basis =
                usageMode === 'Company project'
                  ? null
                  : text(body.rental_basis, 'rental basis', 20);
            if (basis && !['Hourly', 'Daily', 'Monthly'].includes(basis))
              fail('Invalid rental basis');
            let assignedStage = Object.hasOwn(body, 'assigned_milestone_id')
              ? body.assigned_milestone_id || null
              : existing?.project_id === projectId
                ? existing.assigned_milestone_id
                : null;
            const projectStages = (await workStageCatalogue(db, memory)).filter(
              (m) => m.project_id === projectId,
            );
            if (assignedStage && !projectStages.some((m) => m.id === assignedStage))
              fail('Choose an equipment stage from this project');
            if (!assignedStage) {
              const { preferred } = workStageOptions(
                projectStages,
                new Date(Date.now() + 20700000).toISOString().slice(0, 10),
              );
              if (preferred.length === 1) assignedStage = preferred[0].id;
            }
            const details = {
              assigned_milestone_id: assignedStage || null,
              project_id: projectId,
              assigned_user_id: assignedUserId,
              name: text(body.name, 'equipment name'),
              category: text(body.category, 'category', 100),
              make_model: optional(body.make_model, 200),
              registration,
              ownership: body.ownership,
              usage_mode: usageMode,
              owner_supplier:
                body.ownership === 'Rented'
                  ? text(body.owner_supplier, 'rental supplier', 200)
                  : optional(body.owner_supplier, 200),
              renter_name:
                usageMode === 'Rented out'
                  ? text(body.renter_name, 'renter name', 200)
                  : optional(body.renter_name, 200),
              rental_basis: basis,
              rental_rate:
                usageMode !== 'Company project' && can(user, 'view:resource_costs')
                  ? number(body.rental_rate ?? 0, 'rental rate')
                  : Number(existing?.rental_rate || 0),
              operator_name: optional(body.operator_name, 150),
              deployed_date: body.deployed_date ? day(body.deployed_date) : null,
              purchase_date: body.purchase_date ? day(body.purchase_date) : null,
              engine_no: optional(body.engine_no, 100),
              chassis_no: optional(body.chassis_no, 100),
              insurer: optional(body.insurer, 200),
              insurance_policy: optional(body.insurance_policy, 150),
              insurance_expiry: body.insurance_expiry ? day(body.insurance_expiry) : null,
              tax_expiry: body.tax_expiry ? day(body.tax_expiry) : null,
              fitness_expiry: body.fitness_expiry ? day(body.fitness_expiry) : null,
              notes: optional(body.notes, 2000),
              meter_unit: ['Hours', 'Kilometres'].includes(body.meter_unit)
                ? body.meter_unit
                : 'Hours',
            };
            if (existing) {
              await patch('equipment', id, details, db);
              return { ...existing, ...details };
            }
            const row = {
              id: randomUUID(),
              ...details,
              hours: number(body.opening_meter ?? 0, 'opening meter'),
              status: 'Idle',
              active: true,
            };
            await insert('equipment', row, db);
            return row;
          }
          if (internal === 'equipment_logs' && method === 'PATCH') {
            const log = (await rows('equipment_logs', db)).find((l) => l.id === id);
            if (!log || !allowed(log.project_id)) fail('Equipment log not found', 404);
            if ((log.approval_status || 'Approved') !== 'Pending')
              fail('Only pending equipment logs can be reviewed', 409);
            if (!canReviewSubmission(user, log.created_by))
              fail('A submitter cannot approve their own equipment log', 403);
            if (!['Approved', 'Rejected'].includes(body.approval_status))
              fail('Select Approved or Rejected');
            const changes = {
              approval_status: body.approval_status,
              reviewed_by: user.id,
              reviewed_by_name: user.name,
              reviewed_at: new Date().toISOString(),
              rejection_reason:
                body.approval_status === 'Rejected'
                  ? text(body.rejection_reason, 'rejection reason', 500)
                  : '',
            };
            await patch('equipment_logs', id, changes, db);
            if (body.approval_status === 'Approved') {
              const equipment = (await rows('equipment', db)).find(
                (e) => e.id === log.equipment_id,
              );
              if (equipment)
                await patch(
                  'equipment',
                  equipment.id,
                  {
                    hours: Math.max(Number(equipment.hours || 0), Number(log.closing_meter)),
                    status: log.status === 'Working' ? 'Active' : log.status,
                  },
                  db,
                );
            }
            return { ...log, ...changes };
          }
          if (internal === 'equipment_fuel_requests') {
            if (method === 'POST') {
              const equipment = (await rows('equipment', db)).find(
                  (e) => e.id === body.equipment_id,
                ),
                field = ['driver', 'equipment_operator'].includes(user.role);
              if (
                !equipment ||
                (!allowed(equipment.project_id) &&
                  !(field && equipment.assigned_user_id === user.id))
              )
                fail('Equipment not found', 404);
              const row = {
                id: randomUUID(),
                project_id: equipment.project_id,
                equipment_id: equipment.id,
                request_date: day(body.request_date),
                requested_quantity: number(
                  body.requested_quantity,
                  'requested fuel quantity',
                  0.01,
                ),
                approved_quantity: null,
                purpose: text(body.purpose, 'fuel purpose', 500),
                destination: optional(body.destination, 300),
                status: 'Pending',
                requested_by: user.id,
                requested_by_name: user.name,
                reviewed_by: null,
                reviewed_by_name: null,
                reviewed_at: null,
                rejection_reason: '',
                fulfilled_quantity: null,
                fulfilled_date: null,
                receipt_reference: '',
                fulfilled_by: null,
                fulfilled_by_name: null,
                created_at: new Date().toISOString(),
              };
              await insert('equipment_fuel_requests', row, db);
              return row;
            }
            const request = (await rows('equipment_fuel_requests', db)).find((r) => r.id === id),
              equipment =
                request && (await rows('equipment', db)).find((e) => e.id === request.equipment_id),
              assigned = equipment?.assigned_user_id === user.id;
            if (
              !request ||
              (!allowed(request.project_id) &&
                canReviewSubmission(user, request.requested_by) &&
                !assigned)
            )
              fail('Fuel request not found', 404);
            if (['Approved', 'Rejected'].includes(body.status)) {
              if (!can(user, 'approve:equipment_logs') || !allowed(request.project_id))
                fail('Fuel approval access denied', 403);
              if (body.status === 'Rejected' && !canReviewSubmission(user, request.requested_by))
                fail('A requester cannot reject their own fuel request', 403);
              if (request.status !== 'Pending')
                fail('Only pending fuel requests can be reviewed', 409);
              const changes = {
                status: body.status,
                approved_quantity:
                  body.status === 'Approved'
                    ? number(
                        body.approved_quantity ?? request.requested_quantity,
                        'approved fuel quantity',
                        0.01,
                      )
                    : null,
                reviewed_by: user.id,
                reviewed_by_name: user.name,
                reviewed_at: new Date().toISOString(),
                rejection_reason:
                  body.status === 'Rejected'
                    ? text(body.rejection_reason, 'rejection reason', 500)
                    : '',
              };
              await patch('equipment_fuel_requests', id, changes, db);
              return { ...request, ...changes };
            }
            if (body.status === 'Fulfilled') {
              if (request.status !== 'Approved') fail('Fuel must be approved before refill', 409);
              if (!canFulfilFuel(user, request, allowed))
                fail('Fuel fulfilment access denied', 403);
              const stockId = body.fuel_stock_id;
              if (!stockId && !canFulfilStation(user, request))
                fail('Fuel station fulfilment access denied', 403);
              const quantity = number(body.fulfilled_quantity, 'actual refill quantity', 0.01);
              if (quantity > Number(request.approved_quantity))
                fail('Actual refill cannot exceed the approved quantity', 409);
              const changes = {
                status: 'Fulfilled',
                fulfilled_quantity: quantity,
                fulfilled_date: day(body.fulfilled_date),
                receipt_reference: text(
                  body.receipt_reference,
                  stockId ? 'site fuel slip reference' : 'fuel receipt reference',
                  100,
                ),
                fulfilled_by: user.id,
                fulfilled_by_name: user.name,
              };
              let invoice = null;
              if (stockId) {
                if (body.invoice_photo || (body.refill_amount != null && body.refill_amount !== ''))
                  fail('Site drum refills use a stock slip');
                if (quantity !== Number(quantity.toFixed(2)))
                  fail('Enter actual litres to two decimal places');
                if (changes.fulfilled_date < request.request_date)
                  fail('Refill date cannot precede the fuel request');
                if (db && equipment)
                  await db.query('SELECT id FROM equipment WHERE id=$1 FOR UPDATE', [equipment.id]);
                const machine = (await rows('equipment', db)).find(
                  (e) => e.id === request.equipment_id,
                );
                if (
                  request.project_id == null ||
                  machine?.project_id !== request.project_id ||
                  (!allowed(request.project_id) && machine.assigned_user_id !== user.id)
                )
                  fail('The machine and fuel drum must be at the request project', 409);
                const stock = (await rows('materials', db)).find(
                  (m) => m.id === stockId && m.project_id === request.project_id && isFuelStock(m),
                );
                if (!stock)
                  fail('Choose a Fuel stock item measured in litres at this project', 404);
                if (db)
                  await db.query('SELECT id FROM materials WHERE id=$1 FOR UPDATE', [stock.id]);
                const transactions = await rows('material_transactions', db);
                const current = Number(materialBalances([stock], transactions)[0].stock.toFixed(6));
                if (quantity > current) fail('Insufficient fuel in the selected drum', 409);
                const movement = {
                  id: randomUUID(),
                  project_id: request.project_id,
                  material_id: stock.id,
                  transaction_date: changes.fulfilled_date,
                  type: 'Issue',
                  quantity,
                  unit_rate: 0,
                  reference: 'FUEL-' + request.id,
                  party: machine.name,
                  destination: machine.registration || '',
                  remarks: 'Site drum refill · ' + changes.receipt_reference,
                  created_by: user.id,
                  created_by_name: user.name,
                  created_at: new Date().toISOString(),
                };
                await insert('material_transactions', movement, db);
                await patch(
                  'materials',
                  stock.id,
                  { stock: Number((current - quantity).toFixed(6)) },
                  db,
                );
                changes.stock_movement_id = movement.id;
              } else {
                invoice = validateFuelInvoice(body.invoice_photo);
                if (!invoice) fail('Upload a fuel bill or payment receipt to record the refill');
                changes.refill_amount =
                  body.refill_amount == null || body.refill_amount === ''
                    ? null
                    : number(body.refill_amount, 'refill amount');
                changes.invoice_photo = JSON.stringify(invoice);
              }
              await patch('equipment_fuel_requests', id, changes, db);
              return { ...request, ...changes, invoice_photo: invoice };
            }
            fail('Select a valid fuel request action');
          }
          if (internal === 'equipment_transfers') {
            const equipment = (await rows('equipment', db)).find((e) => e.id === body.equipment_id);
            if (!equipment || !allowed(equipment.project_id)) fail('Equipment not found', 404);
            const toProject = equipmentLocation(body.to_project_id);
            if (!(await equipmentLocationOk(toProject, allowed, db)))
              fail('Destination location access denied', 403);
            if (toProject === equipment.project_id) fail('Select a different destination');
            const assignedUserId = optional(body.to_assigned_user_id, 100) || null;
            if (assignedUserId) {
              const assigned = (await rows('users', db)).find(
                  (u) =>
                    u.id === assignedUserId &&
                    u.active !== false &&
                    ['driver', 'equipment_operator'].includes(u.role),
                ),
                member = (await rows('project_members', db)).some(
                  (m) => m.user_id === assignedUserId && m.project_id === toProject,
                );
              if (!assigned) fail('Select an active driver or equipment operator account');
            }
            const reference = text(body.reference, 'transfer reference', 100),
              transfers = await rows('equipment_transfers', db);
            if (transfers.some((t) => t.reference.toLowerCase() === reference.toLowerCase()))
              fail('This transfer reference already exists', 409);
            const meter = number(body.meter_reading, 'meter reading');
            if (meter < Number(equipment.hours || 0))
              fail('Transfer meter cannot be below the confirmed equipment meter');
            const row = {
              id: randomUUID(),
              equipment_id: equipment.id,
              from_project_id: equipment.project_id,
              to_project_id: toProject,
              from_assigned_user_id: equipment.assigned_user_id || null,
              to_assigned_user_id: assignedUserId,
              transfer_date: day(body.transfer_date),
              meter_reading: meter,
              reason: optional(body.reason, 1000),
              reference,
              created_by: user.id,
              created_by_name: user.name,
              created_at: new Date().toISOString(),
            };
            await insert('equipment_transfers', row, db);
            await patch(
              'equipment',
              equipment.id,
              {
                project_id: toProject,
                assigned_milestone_id: null,
                assigned_user_id: assignedUserId,
                deployed_date: row.transfer_date,
                hours: meter,
                status: 'Idle',
              },
              db,
            );
            return row;
          }
          const equipment = (await rows('equipment', db)).find((e) => e.id === body.equipment_id);
          if (
            !equipment ||
            (!allowed(equipment.project_id) &&
              !(
                ['driver', 'equipment_operator'].includes(user.role) &&
                equipment.assigned_user_id === user.id
              ))
          )
            fail('Equipment not found', 404);
          if (
            ['driver', 'equipment_operator'].includes(user.role) &&
            equipment.assigned_user_id !== user.id
          )
            fail('This equipment is not assigned to your account', 403);
          const submission = submissionReference(body);
          if (submission) {
            if (db)
              await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
                user.id + ':machine-log:' + submission.id,
              ]);
            const prior = (await rows('equipment_logs', db)).find(
              (l) => l.created_by === user.id && l.submission_id === submission.id,
            );
            if (prior) {
              if (prior.equipment_id !== equipment.id || prior.submission_hash !== submission.hash)
                fail(
                  'This submission reference already saved a different machine log. Check equipment logs before creating another.',
                  409,
                );
              if (
                !allowed(prior.project_id) &&
                !(
                  ['driver', 'equipment_operator'].includes(user.role) &&
                  equipment.assigned_user_id === user.id
                )
              )
                fail('Equipment log not found', 404);
              const result = { ...prior, replayed: true };
              if (!can(user, 'view:resource_costs'))
                for (const key of [
                  'fuel_cost',
                  'rental_charge',
                  'rental_income',
                  'maintenance_cost',
                ])
                  delete result[key];
              return result;
            }
          }
          if (
            !['Working', 'Idle', 'Breakdown', 'Maintenance', 'Mobilized', 'Demobilized'].includes(
              body.status,
            )
          )
            fail('Invalid equipment status');
          const opening = number(body.opening_meter, 'opening meter'),
            closing = number(body.closing_meter, 'closing meter'),
            reference = text(body.reference, 'log reference', 100),
            equipmentLogs = await rows('equipment_logs', db);
          if (
            equipmentLogs.some(
              (l) =>
                l.project_id === equipment.project_id &&
                l.reference.toLowerCase() === reference.toLowerCase(),
            )
          )
            fail('An equipment log with this reference already exists', 409);
          if (closing < opening) fail('Closing meter cannot be below opening meter');
          const workPurpose = body.work_purpose ?? 'Unclassified';
          if (
            !['Unclassified', 'Company work', 'Travel', 'Client work', 'Supplier work'].includes(
              workPurpose,
            )
          )
            fail('Choose a valid work purpose.');
          let workHours = null;
          if (['Client work', 'Supplier work'].includes(workPurpose)) {
            if (equipment.project_id === null)
              fail('Choose Company work or Travel for Head Office operations.');
            if (body.status !== 'Working' || equipment.meter_unit !== 'Hours')
              fail('Billable equipment work requires a Working log and an hour meter.');
            if (!/^\d{1,7}(\.\d{1,3})?$/.test(String(body.work_hours ?? '')))
              fail('Enter site work hours with up to three decimal places.');
            workHours = Number(body.work_hours);
            if (workHours <= 0 || workHours - (closing - opening) > 0.00000001)
              fail('Site work hours must be positive and within the recorded meter usage.');
          }
          const previous = equipmentLogs
            .filter(
              (l) =>
                l.equipment_id === equipment.id && (l.approval_status || 'Approved') !== 'Rejected',
            )
            .sort(
              (a, b) =>
                String(b.log_date).localeCompare(String(a.log_date)) ||
                String(b.created_at).localeCompare(String(a.created_at)),
            )[0];
          if (previous && opening < Number(previous.closing_meter))
            fail('Opening meter cannot be below the latest closing meter', 409);
          const cost = (key) =>
              can(user, 'view:resource_costs')
                ? number(body[key] ?? 0, key.replaceAll('_', ' '))
                : 0,
            row = {
              ...(submission
                ? { submission_id: submission.id, submission_hash: submission.hash }
                : {}),
              id: randomUUID(),
              project_id: equipment.project_id,
              equipment_id: equipment.id,
              ...(await logStage(equipment, body, db)),
              log_date: day(body.log_date),
              status: body.status,
              opening_meter: opening,
              closing_meter: closing,
              fuel_quantity: number(body.fuel_quantity ?? 0, 'fuel quantity'),
              fuel_cost: cost('fuel_cost'),
              rental_charge:
                equipment.ownership === 'Rented' || equipment.usage_mode === 'Hired in'
                  ? cost('rental_charge')
                  : 0,
              rental_income: equipment.usage_mode === 'Rented out' ? cost('rental_income') : 0,
              maintenance_cost: cost('maintenance_cost'),
              maintenance_details: optional(body.maintenance_details, 1000),
              next_service_date: body.next_service_date ? day(body.next_service_date) : null,
              next_service_meter:
                body.next_service_meter === '' || body.next_service_meter == null
                  ? null
                  : number(body.next_service_meter, 'next service meter'),
              operator_name: optional(
                body.operator_name || equipment.operator_name || user.name,
                150,
              ),
              work_description: optional(body.work_description),
              work_purpose: workPurpose,
              work_hours: workHours,
              reference,
              approval_status: 'Pending',
              reviewed_by: null,
              reviewed_by_name: null,
              reviewed_at: null,
              rejection_reason: '',
              created_by: user.id,
              created_by_name: user.name,
              created_at: new Date().toISOString(),
            };
          await insert('equipment_logs', row, db);
          return row;
        },
      );
    },
  };
}
