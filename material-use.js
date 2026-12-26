import { canReviewSubmission } from './public/review-access.js';
import { randomUUID } from 'node:crypto';
import { can } from './access.js';
import { submissionReference } from './submission-reference.js';
const fail = (message, status = 400) => {
    throw Object.assign(Error(message), { status });
  },
  date = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v || '').slice(0, 10)),
  today = () => new Date(Date.now() + 20700000).toISOString().slice(0, 10);
export function materialUnits(v) {
  if (!/^\d{1,9}(\.\d{1,6})?$/.test(String(v)))
    fail('Use a non-negative quantity with up to six decimals');
  const n = Math.round(Number(v) * 1e6);
  if (!Number.isSafeInteger(n)) fail('Quantity exceeds supported precision');
  return n;
}
const quantity = (n) => (n / 1e6).toFixed(6),
  text = (v, label, max = 1000) => {
    if (typeof v !== 'string' || !v.trim() || v.length > max)
      fail('Enter ' + label + ' (up to ' + max + ' characters)');
    return v.trim();
  };
function day(v) {
  if (
    typeof v !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(v) ||
    !Number.isFinite(Date.parse(v)) ||
    date(new Date(v)) !== v
  )
    fail('Choose a valid use date');
  return v;
}
export function issueBalance(issue, events) {
  const relevant = events.filter((e) => e.issue_id === issue.id),
    sum = (type, status) =>
      relevant
        .filter((e) => e.type === type && status.includes(e.status))
        .reduce((n, e) => n + materialUnits(e.quantity), 0),
    issued = materialUnits(issue.quantity),
    consumed = sum('Consumed', ['Recorded', 'Approved']),
    pendingConsumption = sum('Consumed', ['Pending']),
    waste = sum('Waste', ['Approved']),
    pendingWaste = sum('Waste', ['Pending']),
    returned = sum('Returned', ['Recorded', 'Approved']),
    pendingReturn = sum('Returned', ['Pending']),
    legacy = sum('Legacy accounted', ['Recorded']);
  return {
    issued: quantity(issued),
    consumed: quantity(consumed),
    pending_consumption: quantity(pendingConsumption),
    approved_waste: quantity(waste),
    pending_waste: quantity(pendingWaste),
    returned: quantity(returned),
    pending_return: quantity(pendingReturn),
    legacy_accounted: quantity(legacy),
    held: quantity(
      issued -
        consumed -
        pendingConsumption -
        waste -
        pendingWaste -
        returned -
        pendingReturn -
        legacy,
    ),
  };
}
const effects = {
  Receipt: 1,
  Issue: -1,
  Return: 1,
  'Transfer in': 1,
  'Transfer out': -1,
  'Adjustment +': 1,
  'Adjustment -': -1,
};
export function storeUnits(material, movements) {
  return movements
    .filter((t) => t.material_id === material.id)
    .reduce(
      (n, t) => {
        if (!Object.hasOwn(effects, t.type)) fail('Unknown movement type');
        return n + effects[t.type] * materialUnits(t.quantity);
      },
      materialUnits(material.opening_stock ?? material.stock ?? 0),
    );
}
export function createMaterialUse({ pool, memory }) {
  const canView = (user) =>
    ['create:materials', 'record:material_use', 'manage:material_use'].some((p) => can(user, p));
  const rows = async (table, project, db = pool) =>
    db
      ? (await db.query('SELECT * FROM ' + table + ' WHERE project_id=$1', [project])).rows
      : (memory[table] || []).filter((r) => r.project_id === project);
  const fuelMovements = async (project, db = pool) => {
    const refills = db
      ? (
          await db.query(
            'SELECT stock_movement_id FROM equipment_fuel_requests WHERE project_id=$1 AND stock_movement_id IS NOT NULL',
            [project],
          )
        ).rows
      : await rows('equipment_fuel_requests', project, db);
    return new Set(refills.map((r) => r.stock_movement_id).filter(Boolean));
  };
  const insert = async (table, row, db) => {
    const keys = Object.keys(row);
    await db.query(
      'INSERT INTO ' +
        table +
        '(' +
        keys.join(',') +
        ') VALUES(' +
        keys.map((_, i) => '$' + (i + 1)).join(',') +
        ')',
      Object.values(row),
    );
  };
  const history = (row, action, status, note, user, db) =>
    insert(
      'material_use_history',
      {
        id: randomUUID(),
        project_id: row.project_id,
        event_id: row.id,
        action,
        previous_status: row.status || null,
        status,
        note,
        actor_id: user.id,
        actor_name: user.name,
        created_at: new Date().toISOString(),
      },
      db,
    );
  return {
    async handle({ method, project_id, body = {}, user, allowed }) {
      if (!canView(user)) fail('Material use visibility required', 403);
      if (!allowed(project_id)) fail('Project not found', 404);
      if (pool && !(await pool.query('SELECT id FROM projects WHERE id=$1', [project_id])).rowCount)
        fail('Project not found', 404);
      if (method === 'GET') {
        const movements = await rows('material_transactions', project_id),
          materials = await rows('materials', project_id),
          events = await rows('material_use_events', project_id),
          fuelIssues = await fuelMovements(project_id),
          issues = movements
            .filter((t) => t.type === 'Issue' && !t.usage_event_id && !fuelIssues.has(t.id))
            .map((t) => ({
              id: t.id,
              material_id: t.material_id,
              tracked: t.custody_tracked === true,
              can_baseline:
                !!pool && can(user, 'manage:material_use') && t.custody_tracked !== true,
              reference: t.reference,
              transaction_date: t.transaction_date,
              party: t.party,
              remarks: t.remarks,
              material_name: materials.find((m) => m.id === t.material_id)?.name || 'Material',
              unit: materials.find((m) => m.id === t.material_id)?.unit || '',
              ...issueBalance(t, events),
            }));
        return {
          enabled: !!pool,
          issues,
          events: events.map((e) => ({
            ...e,
            can_review:
              e.status === 'Pending' &&
              can(user, 'manage:material_use') &&
              canReviewSubmission(user, e.created_by),
            can_reverse:
              can(user, 'manage:material_use') && ['Recorded', 'Approved'].includes(e.status),
            can_cancel: e.status === 'Pending' && e.created_by === user.id,
          })),
          history: await rows('material_use_history', project_id),
          packages: (await rows('cost_codes', project_id))
            .filter((c) => c.active !== false)
            .map((c) => ({ id: c.id, code: c.code, name: c.name })),
          can_record: !!pool && can(user, 'record:material_use'),
          can_return: !!pool && can(user, 'create:materials'),
          legacy_returns: movements.filter((t) => t.type === 'Return' && !t.usage_event_id).length,
        };
      }
      if (method !== 'POST') fail('Method not allowed', 405);
      if (!pool) fail('Material use recording requires PostgreSQL', 409);
      const db = await pool.connect();
      try {
        await db.query('BEGIN');
        let event, issue;
        if (['record', 'baseline'].includes(body.action)) {
          issue = (await rows('material_transactions', project_id, db)).find(
            (t) => t.id === body.issue_id && t.type === 'Issue' && !t.usage_event_id,
          );
          if (!issue || (await fuelMovements(project_id, db)).has(issue.id))
            fail('Original issue slip not found', 404);
        } else {
          event = (await rows('material_use_events', project_id, db)).find(
            (e) => e.id === body.event_id,
          );
          if (!event) fail('Use record not found', 404);
          issue = (await rows('material_transactions', project_id, db)).find(
            (t) => t.id === event.issue_id,
          );
        }
        await db.query('SELECT id FROM materials WHERE id=$1 FOR UPDATE', [issue.material_id]);
        const movements = await rows('material_transactions', project_id, db),
          material = (await rows('materials', project_id, db)).find(
            (m) => m.id === issue.material_id,
          ),
          events = await rows('material_use_events', project_id, db);
        if (body.action === 'baseline') {
          if (!can(user, 'manage:material_use')) fail('Material review permission required', 403);
          if (date(issue.transaction_date) > today())
            fail('A future issue cannot be reconciled before its issue date');
          const currentIssue = movements.find((t) => t.id === issue.id);
          if (currentIssue.custody_tracked)
            fail('Issue is already tracked. Refresh and check its history.', 409);
          if (body.confirmed !== true)
            fail('Confirm that actual team-held stock and historic returns were reconciled');
          const held = materialUnits(body.held),
            issued = materialUnits(issue.quantity);
          if (held > issued) fail('Counted team-held stock cannot exceed the original issue');
          const note = text(body.note, 'legacy reconciliation evidence and counted balance'),
            row = {
              id: randomUUID(),
              project_id,
              material_id: material.id,
              issue_id: issue.id,
              type: 'Legacy accounted',
              quantity: quantity(issued - held),
              event_date: today(),
              cost_code_id: null,
              reference: 'BASE-' + randomUUID(),
              request_hash: 'baseline',
              status: 'Recorded',
              version: 1,
              note,
              created_by: user.id,
              created_by_name: user.name,
              created_at: new Date().toISOString(),
            };
          await insert('material_use_events', row, db);
          await db.query('UPDATE material_transactions SET custody_tracked=true WHERE id=$1', [
            issue.id,
          ]);
          await history(
            { ...row, status: null },
            'Legacy opening reconciled',
            'Recorded',
            note,
            user,
            db,
          );
          await db.query('COMMIT');
          return { id: row.id };
        }
        if (body.action === 'record') {
          if (!movements.find((t) => t.id === issue.id)?.custody_tracked)
            fail(
              'A manager must reconcile this legacy issue before new use or returns can be recorded',
              409,
            );
          if (!['Consumed', 'Waste', 'Returned'].includes(body.type))
            fail('Choose Consumed, Waste or Returned');
          if (
            body.type === 'Returned'
              ? !can(user, 'create:materials')
              : !can(user, 'record:material_use')
          )
            fail('Material use action permission required', 403);
          const ref = text(body.reference, 'unique use reference', 100),
            digest = submissionReference({
              ...body,
              submission_id: '00000000-0000-4000-8000-000000000000',
            }).hash,
            prior = events.find((e) => e.reference.toLowerCase() === ref.toLowerCase());
          if (prior) {
            if (
              prior.created_by === user.id &&
              prior.request_hash === digest &&
              !['Rejected', 'Cancelled', 'Reversed'].includes(prior.status)
            ) {
              await db.query('COMMIT');
              return { id: prior.id, replayed: true };
            }
            fail('This use reference already exists; check its history.', 409);
          }
          const value = materialUnits(body.quantity);
          if (value <= 0 || value > materialUnits(issueBalance(issue, events).held))
            fail('Quantity exceeds the unaccounted quantity held against this issue', 409);
          const event_date = day(body.event_date);
          if (event_date < date(issue.transaction_date) || event_date > today())
            fail('Use date must be on/after issue date and cannot be in the future');
          const milestone_id = body.milestone_id || null;
          if (
            milestone_id &&
            !(await rows('project_milestones', project_id, db)).some((m) => m.id === milestone_id)
          )
            fail('Choose a stage from this project');
          const note = text(body.note, 'work location, purpose or waste explanation'),
            cost_code_id = body.cost_code_id || null;
          if (
            cost_code_id &&
            !(await rows('cost_codes', project_id, db)).some(
              (c) => c.id === cost_code_id && c.active !== false,
            )
          )
            fail('Choose an active work package from this project');
          const row = {
            id: randomUUID(),
            project_id,
            material_id: material.id,
            issue_id: issue.id,
            type: body.type,
            quantity: quantity(value),
            event_date,
            cost_code_id,
            milestone_id,
            reference: ref,
            request_hash: digest,
            status: 'Pending',
            version: 1,
            note,
            created_by: user.id,
            created_by_name: user.name,
            created_at: new Date().toISOString(),
          };
          await insert('material_use_events', row, db);
          await history({ ...row, status: null }, 'Submitted', row.status, note, user, db);
          await db.query('COMMIT');
          return { id: row.id };
        }
        event = events.find((e) => e.id === event.id);
        if (Number(body.version) !== event.version)
          fail('Use record changed. Refresh and retry.', 409);
        const note = text(body.note, 'review or correction reason');
        let status;
        if (body.action === 'cancel') {
          if (event.status !== 'Pending' || event.created_by !== user.id)
            fail('Only the submitter can cancel a pending material use record', 403);
          status = 'Cancelled';
        } else {
          if (!can(user, 'manage:material_use')) fail('Material review permission required', 403);
          if (['approve', 'reject'].includes(body.action)) {
            if (event.status !== 'Pending')
              fail('Only pending material use records can be reviewed', 409);
            if (!canReviewSubmission(user, event.created_by))
              fail('Another authorised user must review this material use record', 403);
            status = body.action === 'approve' ? 'Approved' : 'Rejected';
          } else if (body.action === 'reverse') {
            if (!['Recorded', 'Approved'].includes(event.status))
              fail('Only recorded or approved material use can be reversed', 409);
            status = 'Reversed';
            if (event.type === 'Legacy accounted') {
              if (
                events.some(
                  (e) =>
                    e.issue_id === issue.id &&
                    e.id !== event.id &&
                    ['Pending', 'Recorded', 'Approved'].includes(e.status),
                )
              )
                fail('Reverse later use records before correcting this legacy opening', 409);
              await db.query('UPDATE material_transactions SET custody_tracked=false WHERE id=$1', [
                issue.id,
              ]);
            }
            if (event.type === 'Returned') {
              const value = materialUnits(event.quantity),
                stock = storeUnits(material, movements);
              if (stock < value)
                fail(
                  'Returned stock has already been used. Store balance is insufficient to reverse this return.',
                  409,
                );
              const tx = {
                id: randomUUID(),
                project_id,
                material_id: material.id,
                transaction_date: today(),
                type: 'Issue',
                quantity: event.quantity,
                unit_rate: issue.unit_rate || 0,
                reference: 'REV-' + event.id,
                party: issue.party || '',
                destination: 'Return correction',
                remarks: 'Reversal of ' + event.reference + ' · ' + note,
                created_by: user.id,
                created_by_name: user.name,
                created_at: new Date().toISOString(),
                usage_event_id: event.id,
              };
              await insert('material_transactions', tx, db);
              await db.query('UPDATE materials SET stock=$1 WHERE id=$2', [
                quantity(stock - value),
                material.id,
              ]);
            }
          } else fail('Unsupported material use action');
        }
        if (status === 'Approved' && event.type === 'Returned') {
          const tx = {
            id: randomUUID(),
            project_id,
            material_id: material.id,
            transaction_date: event.event_date,
            type: 'Return',
            quantity: event.quantity,
            unit_rate: issue.unit_rate || 0,
            reference: 'RET-' + event.id,
            party: issue.party || '',
            destination: material.store_location || 'Site store',
            remarks: 'Return against ' + issue.reference + ' · ' + event.note,
            created_by: user.id,
            created_by_name: user.name,
            created_at: new Date().toISOString(),
            usage_event_id: event.id,
          };
          await insert('material_transactions', tx, db);
          await db.query('UPDATE material_use_events SET stock_movement_id=$1 WHERE id=$2', [
            tx.id,
            event.id,
          ]);
          await db.query('UPDATE materials SET stock=$1 WHERE id=$2', [
            quantity(storeUnits(material, movements) + materialUnits(event.quantity)),
            material.id,
          ]);
        }
        await db.query(
          'UPDATE material_use_events SET status=$1,version=version+1,reviewed_by=$2,reviewed_by_name=$3,reviewed_at=now(),review_note=$4 WHERE id=$5',
          [status, user.id, user.name, note, event.id],
        );
        await history(event, body.action, status, note, user, db);
        await db.query('COMMIT');
        return { ok: true };
      } catch (error) {
        await db.query('ROLLBACK');
        if (error.code === '23505')
          fail('Use or stock reference already exists. Refresh and check records.', 409);
        throw error;
      } finally {
        db.release();
      }
    },
  };
}
