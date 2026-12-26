import { canReviewOwnSubmissions, canReviewSubmission } from './public/review-access.js';
import { randomUUID } from 'node:crypto';
import { can, canMonitorSiteAdvances, isHeadOfficeAccountant } from './access.js';
import { submissionReference } from './submission-reference.js';
import { validateTaskFiles } from './task-files.js';

const issuePermission = 'issue:site_advances';
const reviewPermission = 'approve:site_advances';
const idPattern = '[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}';
const uuid = new RegExp('^' + idPattern + '$');
const advanceRoute = new RegExp('^/api/site-advances/(' + idPattern + ')/(claims|reviewer)$');
const claimRoute = new RegExp(
  '^/api/site-advances/(' + idPattern + ')/claims/(' + idPattern + ')/(review|attachment)$',
);
const nepalDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kathmandu' });
const fail = (message, status = 400) => {
  throw Object.assign(Error(message), { status });
};

function required(value, label, limit) {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.trim().length > limit ||
    value.includes('\0')
  )
    fail('Enter ' + label + ' (up to ' + limit + ' characters).');
  return value.trim();
}

function calendarDay(value, label) {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    value.startsWith('0000-') ||
    !Number.isFinite(Date.parse(value)) ||
    new Date(value).toISOString().slice(0, 10) !== value ||
    value > nepalDate.format(new Date())
  )
    fail('Enter a valid ' + label + ' on or before today.');
  return value;
}

function amountMinor(value) {
  const text = typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
  if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(text))
    fail('Enter an NPR amount with up to two decimal places.');
  const [rupees, paisa = ''] = text.split('.');
  const minor = Number(rupees) * 100 + Number(paisa.padEnd(2, '0'));
  if (minor < 1) fail('Amount must be greater than zero.');
  return minor;
}

const claimFields = `id, advance_id, amount_minor, expense_date, payee, bill_reference, description,
  attachment_name, attachment_type, status, reviewed_by, reviewed_at, review_note, expense_id,
  request_hash, created_at`;

function safeClaim(row) {
  return Object.fromEntries(
    claimFields
      .split(',')
      .map((field) => field.trim())
      .filter((field) => field !== 'request_hash')
      .map((field) => [field, row[field] ?? null]),
  );
}

function balances(advance, claims) {
  let approved = 0;
  let pending = 0;
  for (const claim of claims) {
    if (claim.status === 'Approved') approved += Number(claim.amount_minor);
    if (claim.status === 'Pending') pending += Number(claim.amount_minor);
  }
  const remaining = Number(advance.amount_minor) - approved;
  return {
    approved_minor: approved,
    pending_minor: pending,
    balance_minor: remaining,
    available_minor: remaining - pending,
  };
}

export function createSiteAdvances({ pool, memory }) {
  const advances = (memory.site_advances = []);
  const claims = (memory.site_advance_claims = []);
  let queue = Promise.resolve();

  async function write(action) {
    if (!pool) {
      const result = queue.then(() => action());
      queue = result.catch(() => {});
      return result;
    }
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      await db.query('SELECT pg_advisory_xact_lock(729480)');
      const result = await action(db);
      await db.query('COMMIT');
      return result;
    } catch (error) {
      await db.query('ROLLBACK');
      if (error.code === '23505') fail('This disbursement or bill is already recorded.', 409);
      throw error;
    } finally {
      db.release();
    }
  }

  async function insert(db, table, row) {
    if (!db) {
      memory[table].push(row);
      return;
    }
    const columns = Object.keys(row);
    await db.query(
      `INSERT INTO ${table} (${columns.join(',')}) VALUES (${columns.map((_, i) => '$' + (i + 1)).join(',')})`,
      Object.values(row),
    );
  }

  async function audit(db, user, action, entity, id) {
    await insert(db, 'audit_log', { user_id: user.id, action, entity, entity_id: id });
  }

  async function patch(db, table, row, changes) {
    if (!db) {
      Object.assign(row, changes);
      return;
    }
    const keys = Object.keys(changes);
    await db.query(
      `UPDATE ${table} SET ${keys.map((key, i) => key + '=$' + (i + 1)).join(',')} WHERE id=$${keys.length + 1}`,
      [...Object.values(changes), row.id],
    );
  }

  const inScope = (scope, id) => scope === null || scope.has(id);
  const assignedReviewer = (advance, user) =>
    advance.reviewer_id === user.id && can(user, reviewPermission);
  const visible = (advance, user, scope) =>
    advance &&
    inScope(scope, advance.project_id) &&
    (advance.manager_id === user.id ||
      assignedReviewer(advance, user) ||
      canMonitorSiteAdvances(user));

  async function projectOptions(db, scope) {
    return db
      ? (
          await db.query(
            'SELECT id, name, code FROM projects WHERE ($1::uuid[] IS NULL OR id=ANY($1)) ORDER BY name',
            [scope === null ? null : [...scope]],
          )
        ).rows
      : memory.projects
          .filter((p) => inScope(scope, p.id))
          .map(({ id, name, code }) => ({ id, name, code }));
  }

  async function people(db, ids = null) {
    return db
      ? (
          await db.query(
            `SELECT u.id, u.name, u.role, u.active, u.permissions, u.head_office_accounts,
            ARRAY(SELECT m.project_id FROM project_members m WHERE m.user_id=u.id) AS project_ids
           FROM users u WHERE ($1::uuid[] IS NULL OR u.id=ANY($1)) ORDER BY u.name`,
            [ids],
          )
        ).rows
      : memory.users
          .filter((u) => ids === null || ids.includes(u.id))
          .map((u) => ({
            ...u,
            project_ids: memory.project_members
              .filter((m) => m.user_id === u.id)
              .map((m) => m.project_id),
          }));
  }

  const eligible = (person, projectId) =>
    person?.active && (person.role === 'director' || person.project_ids.includes(projectId));

  const eligibleReviewer = (person, projectId) =>
    person?.active &&
    (isHeadOfficeAccountant(person) || eligible(person, projectId)) &&
    can(person, reviewPermission);

  async function forAdvances(db, ids) {
    return db
      ? (
          await db.query(
            `SELECT ${claimFields} FROM site_advance_claims WHERE advance_id=ANY($1::uuid[]) ORDER BY created_at DESC`,
            [ids],
          )
        ).rows
      : claims.filter((claim) => ids.includes(claim.advance_id)).reverse();
  }

  async function getAdvance(db, id) {
    return db
      ? (await db.query('SELECT * FROM site_advances WHERE id=$1', [id])).rows[0]
      : advances.find((advance) => advance.id === id);
  }

  async function list(user, scope) {
    const canIssue = can(user, issuePermission);
    const entries = pool
      ? (
          await pool.query(
            `SELECT * FROM site_advances WHERE ($1::uuid[] IS NULL OR project_id=ANY($1))
           AND ($2::boolean OR manager_id=$3 OR ($4::boolean AND reviewer_id=$3))
           ORDER BY created_at DESC`,
            [
              scope === null ? null : [...scope],
              canMonitorSiteAdvances(user),
              user.id,
              can(user, reviewPermission),
            ],
          )
        ).rows
      : advances.filter((advance) => visible(advance, user, scope)).reverse();
    const claimRows = await forAdvances(
      pool,
      entries.map((advance) => advance.id),
    );
    const projectIds = new Set(entries.map((advance) => advance.project_id));
    const [projects, users] = await Promise.all([
      projectOptions(pool, canIssue ? scope : projectIds),
      people(
        pool,
        canIssue
          ? null
          : [
              ...new Set([
                ...entries.flatMap(({ manager_id, reviewer_id, issued_by }) => [
                  manager_id,
                  reviewer_id,
                  issued_by,
                ]),
                ...claimRows.map((claim) => claim.reviewed_by).filter(Boolean),
              ]),
            ],
      ),
    ]);
    const names = new Map(users.map((person) => [person.id, person.name]));
    const projectNames = new Map(projects.map((project) => [project.id, project.name]));
    const claimsByAdvance = new Map(entries.map((advance) => [advance.id, []]));
    for (const claim of claimRows) claimsByAdvance.get(claim.advance_id).push(claim);
    const records = entries.map(({ request_hash, ...advance }) => {
      const bills = claimsByAdvance.get(advance.id);
      return {
        ...advance,
        project_name: projectNames.get(advance.project_id),
        manager_name: names.get(advance.manager_id),
        reviewer_name: names.get(advance.reviewer_id),
        issued_by_name: names.get(advance.issued_by),
        can_submit: advance.manager_id === user.id,
        can_review:
          assignedReviewer(advance, user) && canReviewSubmission(user, advance.manager_id),
        ...balances(advance, bills),
        claims: bills.map((claim) => ({
          ...safeClaim(claim),
          reviewed_by_name: names.get(claim.reviewed_by),
        })),
      };
    });
    return {
      records,
      can_issue: canIssue,
      projects: canIssue
        ? projects.map((project) => ({
            ...project,
            managers: users
              .filter(
                (p) => p.role === 'project_manager' && p.id !== user.id && eligible(p, project.id),
              )
              .map(({ id, name }) => ({ id, name })),
            reviewers: users
              .filter((p) => eligibleReviewer(p, project.id))
              .map((person) => ({
                id: person.id,
                name: person.name,
                can_review_own: canReviewOwnSubmissions(person),
              })),
          }))
        : [],
    };
  }

  async function issue(db, body, user, scope) {
    if (!can(user, issuePermission)) fail('Site advance disbursement permission required.', 403);
    const { project_id, manager_id, reviewer_id } = body;
    if (
      ![project_id, manager_id, reviewer_id].every((id) => typeof id === 'string' && uuid.test(id))
    )
      fail('Choose a project, project manager and Head Office reviewer.');
    if (!inScope(scope, project_id)) fail('Project access denied.', 403);
    const ref = submissionReference(body);
    if (ref) {
      const existing = await getAdvance(db, ref.id);
      if (existing) {
        if (existing.issued_by !== user.id || existing.request_hash !== ref.hash)
          fail('This submission reference is already in use.', 409);
        return { id: existing.id };
      }
    }
    const users = await people(db, [manager_id, reviewer_id]);
    const manager = users.find((person) => person.id === manager_id);
    const reviewer = users.find((person) => person.id === reviewer_id);
    if (
      !eligible(manager, project_id) ||
      manager.role !== 'project_manager' ||
      manager_id === user.id
    )
      fail('Choose another active project manager assigned to this project.');
    if (!eligibleReviewer(reviewer, project_id) || !canReviewSubmission(reviewer, manager_id))
      fail('Choose an authorized Head Office reviewer for this project.');
    const row = {
      id: ref?.id || randomUUID(),
      project_id,
      manager_id,
      reviewer_id,
      issued_by: user.id,
      issued_on: calendarDay(body.issued_on, 'disbursement date'),
      disbursement_reference: required(
        body.disbursement_reference,
        'a transfer or cash voucher reference',
        100,
      ),
      amount_minor: amountMinor(body.amount),
      request_hash: ref?.hash ?? null,
      created_at: new Date().toISOString(),
    };
    if (
      !db &&
      advances.some(
        (advance) =>
          advance.project_id === project_id &&
          advance.manager_id === manager_id &&
          advance.disbursement_reference.toLowerCase() === row.disbursement_reference.toLowerCase(),
      )
    )
      fail('This disbursement is already recorded.', 409);
    await insert(db, 'site_advances', row);
    await audit(db, user, 'issue_site_advance', 'site_advances', row.id);
    return { id: row.id };
  }

  async function submit(db, advance, body, user) {
    if (advance.manager_id !== user.id)
      fail('Only the assigned project manager can submit bills.', 403);
    const ref = submissionReference(body);
    const bills = await forAdvances(db, [advance.id]);
    const existing = ref && bills.find((claim) => claim.id === ref.id);
    if (existing) {
      if (existing.request_hash !== ref.hash)
        fail('This submission reference is already in use.', 409);
      return { id: existing.id };
    }
    if (!db && ref && claims.some((claim) => claim.id === ref.id))
      fail('This submission reference is already in use.', 409);
    const amount = amountMinor(body.amount);
    if (amount > balances(advance, bills).available_minor)
      fail('This bill exceeds the amount available after pending bills.', 409);
    const payee = required(body.payee, 'the supplier or payee', 150);
    const billReference = required(body.bill_reference, 'a bill or receipt number', 100);
    const description = required(body.description, 'the purpose of this expense', 1000);
    const paidOn = calendarDay(body.expense_date, 'payment date');
    const duplicate = db
      ? (
          await db.query(
            `SELECT 1 FROM site_advance_claims c JOIN site_advances a ON a.id=c.advance_id
           WHERE a.project_id=$1 AND a.manager_id=$2 AND c.status <> 'Rejected'
             AND lower(c.payee)=lower($3) AND lower(c.bill_reference)=lower($4) LIMIT 1`,
            [advance.project_id, advance.manager_id, payee, billReference],
          )
        ).rowCount
      : advances.some(
          (entry) =>
            entry.project_id === advance.project_id &&
            entry.manager_id === advance.manager_id &&
            claims.some(
              (claim) =>
                claim.advance_id === entry.id &&
                claim.status !== 'Rejected' &&
                claim.payee.toLowerCase() === payee.toLowerCase() &&
                claim.bill_reference.toLowerCase() === billReference.toLowerCase(),
            ),
        );
    if (duplicate) fail('This bill is already recorded for this project and manager.', 409);
    if (typeof body.attachment?.data !== 'string' || !body.attachment.data)
      fail('Attach the invoice or receipt.');
    const [{ meta, bytes }] = validateTaskFiles([body.attachment]);
    const row = {
      id: ref?.id || randomUUID(),
      advance_id: advance.id,
      amount_minor: amount,
      expense_date: paidOn,
      payee,
      bill_reference: billReference,
      description,
      attachment_name: (meta.name || 'Invoice or receipt').toWellFormed(),
      attachment_type: meta.type,
      attachment_bytes: db ? bytes : bytes.toString('base64'),
      status: 'Pending',
      request_hash: ref?.hash ?? null,
      created_at: new Date().toISOString(),
    };
    const category =
      body.category == null
        ? 'Site operating expenses'
        : required(body.category, 'an expense category', 120);
    const milestone = body.milestone_id || null;
    if (body.project_id !== undefined && body.project_id !== advance.project_id)
      fail('Choose an advance from the selected project.');
    if (milestone) {
      const matches =
        typeof milestone === 'string' &&
        uuid.test(milestone) &&
        (db
          ? (
              await db.query('SELECT 1 FROM project_milestones WHERE id=$1 AND project_id=$2', [
                milestone,
                advance.project_id,
              ])
            ).rowCount
          : memory.project_milestones?.some(
              (item) => item.id === milestone && item.project_id === advance.project_id,
            ));
      if (!matches) fail('Milestone must belong to the same project.');
    }
    if (!db && memory.expenses.some((expense) => expense.id === row.id))
      fail('This submission reference is already in use.', 409);
    const expense = {
      id: row.id,
      project_id: advance.project_id,
      expense_date: row.expense_date,
      category,
      description: `${payee} · ${billReference} · ${description}`,
      amount: (amount / 100).toFixed(2),
      status: row.status,
      submitted_by: user.id,
      milestone_id: milestone,
      created_at: row.created_at,
      funding_source: 'site_advance',
      advance_id: advance.id,
    };
    await insert(db, 'expenses', expense);
    await insert(db, 'site_advance_claims', row);
    await audit(db, user, 'submit_site_advance_bill', 'site_advance_claims', row.id);
    return { id: row.id };
  }

  async function review(db, advance, claim, body, user) {
    if (!assignedReviewer(advance, user) || !canReviewSubmission(user, advance.manager_id))
      fail('Only the assigned Head Office reviewer can decide this bill.', 403);
    const status = body.status;
    if (!['Approved', 'Rejected'].includes(status)) fail('Choose approve or reject.');
    const note =
      status === 'Rejected' || (typeof body.note === 'string' && body.note.trim())
        ? required(body.note, status === 'Rejected' ? 'a rejection reason' : 'a review note', 1000)
        : '';
    if (claim.status !== 'Pending') {
      if (claim.status === status && claim.reviewed_by === user.id && claim.review_note === note)
        return { id: claim.id, status, expense_id: claim.expense_id ?? null };
      fail('This bill has already been reviewed.', 409);
    }
    const reviewedAt = new Date().toISOString();
    const expenseId = status === 'Approved' ? claim.id : null;
    const expense = db ? { id: claim.id } : memory.expenses.find((row) => row.id === claim.id);
    await patch(db, 'expenses', expense, {
      status,
      reviewed_by: user.id,
      reviewed_at: reviewedAt,
      review_note: note,
      paid_on: expenseId ? claim.expense_date : null,
    });
    await patch(db, 'site_advance_claims', claim, {
      status,
      reviewed_by: user.id,
      reviewed_at: reviewedAt,
      review_note: note,
      expense_id: expenseId,
    });
    await audit(db, user, 'review_site_advance_bill:' + status, 'site_advance_claims', claim.id);
    return { id: claim.id, status, expense_id: expenseId };
  }

  async function reassign(db, advance, body, user) {
    if (!can(user, issuePermission)) fail('Site advance disbursement permission required.', 403);
    if (typeof body.reviewer_id !== 'string' || !uuid.test(body.reviewer_id))
      fail('Choose an authorized Head Office reviewer.');
    const [reviewer] = await people(db, [body.reviewer_id]);
    if (
      !eligibleReviewer(reviewer, advance.project_id) ||
      !canReviewSubmission(reviewer, advance.manager_id)
    )
      fail('Choose an authorized Head Office reviewer for this project.');
    if (reviewer.id !== advance.reviewer_id) {
      await patch(db, 'site_advances', advance, { reviewer_id: reviewer.id });
      await audit(db, user, 'assign_site_advance_reviewer', 'site_advances', advance.id);
    }
    return { id: advance.id, reviewer_id: reviewer.id };
  }

  return {
    async pendingReviews(user, scope) {
      if (!can(user, reviewPermission)) return [];
      if (pool) {
        return (
          await pool.query(
            `SELECT c.id, a.project_id, c.payee, c.bill_reference, c.created_at
           FROM site_advance_claims c JOIN site_advances a ON a.id=c.advance_id
           WHERE c.status='Pending' AND a.reviewer_id=$1 AND ($3::boolean OR a.manager_id<>$1)
           AND ($2::uuid[] IS NULL OR a.project_id=ANY($2))`,
            [user.id, scope === null ? null : [...scope], canReviewOwnSubmissions(user)],
          )
        ).rows;
      }
      const assigned = new Map(
        advances
          .filter(
            (row) =>
              canReviewSubmission(user, row.manager_id) &&
              row.reviewer_id === user.id &&
              inScope(scope, row.project_id),
          )
          .map((row) => [row.id, row.project_id]),
      );
      return claims
        .filter((claim) => claim.status === 'Pending' && assigned.has(claim.advance_id))
        .map(({ id, advance_id, payee, bill_reference, created_at }) => ({
          id,
          project_id: assigned.get(advance_id),
          payee,
          bill_reference,
          created_at,
        }));
    },
    async handle({ method, path, body, user, scope }) {
      if (path === '/api/site-advances') {
        if (method === 'GET') return list(user, scope);
        if (method === 'POST') return write((db) => issue(db, body, user, scope));
        fail('Method not allowed.', 405);
      }
      const match = claimRoute.exec(path) || advanceRoute.exec(path);
      if (!match) fail('Site advance endpoint not found.', 404);
      const [, advanceId] = match;
      const action = match.at(-1);
      const work = async (db) => {
        const advance = await getAdvance(db, advanceId);
        if (!visible(advance, user, scope)) fail('Site advance not found.', 404);
        if (action === 'claims') return submit(db, advance, body, user);
        if (action === 'reviewer') return reassign(db, advance, body, user);
        const claimId = match[2];
        const claim = db
          ? (
              await db.query(
                `SELECT ${action === 'attachment' ? 'attachment_name, attachment_type, attachment_bytes' : claimFields}
               FROM site_advance_claims WHERE id=$1 AND advance_id=$2`,
                [claimId, advance.id],
              )
            ).rows[0]
          : claims.find((row) => row.id === claimId && row.advance_id === advance.id);
        if (!claim) fail('Site advance bill not found.', 404);
        if (action === 'review') return review(db, advance, claim, body, user);
        return {
          file: {
            name: claim.attachment_name,
            type: claim.attachment_type,
            bytes: db ? claim.attachment_bytes : Buffer.from(claim.attachment_bytes, 'base64'),
          },
        };
      };
      if (action === 'attachment' && method === 'GET') return work(pool);
      if (
        (action === 'claims' && method === 'POST') ||
        (['reviewer', 'review'].includes(action) && method === 'PATCH')
      )
        return write(work);
      fail('Method not allowed.', 405);
    },
  };
}
