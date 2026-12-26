import { canReviewSubmission } from './public/review-access.js';
import { randomUUID } from 'node:crypto';
import { can } from './access.js';
import { saveTaskFiles, removeTaskFiles, readTaskFile } from './task-files.js';
import { correspondenceRegisterDocument } from './correspondence-document.js';

const fail = (message, status = 400) => {
  throw Object.assign(Error(message), { status });
};
const text = (value, label, max = 4000, required = false) => {
  const result = String(value || '').trim();
  if ((required && !result) || result.length > max) fail(`Enter a valid ${label}`);
  return result;
};
const date = (value) => {
  const result = String(value || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(result) || new Date(result).toISOString().slice(0, 10) !== result)
    fail('Choose a valid due date');
  return result;
};
const safe = (row, events = []) => ({
  ...row,
  attachments: (row.attachments || []).map(({ file, ...item }) => item),
  events,
});
const statuses = {
  RFI: ['Draft', 'Submitted', 'Answered', 'Closed', 'Rejected'],
  Submittal: [
    'Draft',
    'Submitted',
    'Approved',
    'Approved with comments',
    'Revise and resubmit',
    'Rejected',
  ],
};

export function createCorrespondence({ pool, memory }) {
  memory.project_correspondence ??= [];
  memory.project_correspondence_events ??= [];
  let queue = Promise.resolve();
  const rows = async (db = pool) =>
    db
      ? (
          await db.query(
            'SELECT c.*,p.name project_name FROM project_correspondence c JOIN projects p ON p.id=c.project_id ORDER BY c.created_at DESC',
          )
        ).rows
      : memory.project_correspondence.map((r) =>
          Object.assign(r, {
            project_name: memory.projects.find((p) => p.id === r.project_id)?.name || 'Project',
          }),
        );
  const events = async (id, db = pool) =>
    db
      ? (
          await db.query(
            'SELECT * FROM project_correspondence_events WHERE correspondence_id=$1 ORDER BY created_at',
            [id],
          )
        ).rows
      : memory.project_correspondence_events.filter((e) => e.correspondence_id === id);
  const documentRows = async (db = pool, lockId = null) => {
    if (!db) return memory.project_documents || [];
    const query = lockId
      ? ['SELECT * FROM project_documents WHERE id=$1 FOR UPDATE', [lockId]]
      : ['SELECT * FROM project_documents', []];
    return (await db.query(query[0], query[1])).rows;
  };
  const updateDocumentRevision = async (db, documentId, revision, changes) => {
    if (!documentId || !revision) return;
    const document = (await documentRows(db, documentId)).find((row) => row.id === documentId),
      entry = document?.versions?.find((item) => Number(item.version) === Number(revision));
    if (!entry) fail('The linked document revision is unavailable', 409);
    Object.assign(entry, changes);
    if (db)
      await db.query('UPDATE project_documents SET versions=$1 WHERE id=$2', [
        JSON.stringify(document.versions),
        document.id,
      ]);
  };
  const transaction = async (fn) => {
    if (pool) {
      const db = await pool.connect();
      try {
        await db.query('BEGIN');
        await db.query('SELECT pg_advisory_xact_lock(729468)');
        const result = await fn(db);
        await db.query('COMMIT');
        return result;
      } catch (error) {
        await db.query('ROLLBACK');
        if (error.code === '22P02') fail('Invalid correspondence identifier');
        throw error;
      } finally {
        db.release();
      }
    }
    let release;
    const before = queue;
    queue = new Promise((resolve) => (release = resolve));
    await before;
    const snapshot = structuredClone([
      memory.project_correspondence,
      memory.project_correspondence_events,
    ]);
    try {
      return await fn();
    } catch (error) {
      [memory.project_correspondence, memory.project_correspondence_events] = snapshot;
      throw error;
    } finally {
      release();
    }
  };
  const addEvent = async (db, row, action, from, note, user) => {
    const event = {
      id: randomUUID(),
      correspondence_id: row.id,
      action,
      from_status: from || null,
      to_status: row.status,
      note: text(note, 'event note'),
      actor_id: user.id,
      actor_name: user.name,
      created_at: new Date().toISOString(),
    };
    if (db)
      await db.query(
        'INSERT INTO project_correspondence_events(id,correspondence_id,action,from_status,to_status,note,actor_id,actor_name,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
        Object.values(event),
      );
    else memory.project_correspondence_events.push(event);
  };
  const visible = (all, allowed, projectId) =>
    all.filter((r) => allowed(r.project_id) && (!projectId || r.project_id === projectId));
  return {
    async file(id, attachmentId, user, allowed) {
      if (!can(user, 'view:correspondence')) fail('Correspondence access denied', 403);
      const row = (await rows()).find((r) => r.id === id && allowed(r.project_id));
      const meta = row?.attachments?.find((a) => a.id === attachmentId);
      if (!meta) fail('Attachment not found', 404);
      return { meta, bytes: await readTaskFile(meta) };
    },
    async export(format, user, allowed, projectId, kind, company = 'Nirman') {
      if (!can(user, 'view:correspondence')) fail('Correspondence access denied', 403);
      let list = visible(await rows(), allowed, projectId);
      if (kind) list = list.filter((r) => r.kind === kind);
      return correspondenceRegisterDocument(list, company, format);
    },
    async handle({ method, id, body = {}, user, allowed, project_id }) {
      if (!can(user, 'view:correspondence')) fail('Correspondence access denied', 403);
      if (method === 'GET') {
        if (project_id && !allowed(project_id)) fail('Project access denied', 403);
        const list = visible(await rows(), allowed, project_id);
        return {
          records: await Promise.all(list.map(async (r) => safe(r, await events(r.id)))),
          documents: (await documentRows())
            .filter((document) => allowed(document.project_id))
            .map((document) => {
              const latest = document.versions.at(-1) || {};
              return {
                id: document.id,
                project_id: document.project_id,
                title: document.title,
                category: document.category,
                reference: document.reference,
                version: document.version,
                revision_label: latest.revision_label,
                approval_status: latest.approval_status || 'Unsubmitted',
              };
            }),
          can_create: can(user, 'create:correspondence'),
          can_review: can(user, 'review:correspondence'),
          today: new Date(Date.now() + 20700000).toISOString().slice(0, 10),
        };
      }
      if (!['POST', 'PATCH'].includes(method)) fail('Method not allowed', 405);
      const createdFiles = [];
      try {
        return await transaction(async (db) => {
          const all = await rows(db),
            existing = id ? all.find((r) => r.id === id && allowed(r.project_id)) : null;
          if (id && !existing) fail('Correspondence not found', 404);
          if (!id) {
            if (!can(user, 'create:correspondence')) fail('Correspondence creation denied', 403);
            if (!allowed(body.project_id)) fail('Project access denied', 403);
            if (!['RFI', 'Submittal'].includes(body.kind)) fail('Choose RFI or Submittal');
            const project = db
              ? (await db.query('SELECT id FROM projects WHERE id=$1', [body.project_id])).rows[0]
              : memory.projects.find((p) => p.id === body.project_id);
            if (!project) fail('Project not found', 404);
            const same = all.filter(
              (r) => r.project_id === body.project_id && r.kind === body.kind,
            );
            const number = `${body.kind === 'RFI' ? 'RFI' : 'SUB'}-${String(same.length + 1).padStart(4, '0')}`;
            const attachments = body.files?.length
              ? await saveTaskFiles(body.files, createdFiles)
              : [];
            const linkedDocument = body.document_id
              ? (await documentRows(db)).find(
                  (document) =>
                    document.id === body.document_id && document.project_id === body.project_id,
                )
              : null;
            if (body.kind === 'Submittal' && !linkedDocument)
              fail('Choose the controlled document and revision for this submittal');
            const row = {
              id: randomUUID(),
              project_id: body.project_id,
              kind: body.kind,
              number,
              title: text(body.title, 'title', 200, true),
              description: text(body.description, 'description'),
              category: text(body.category, 'category', 100),
              priority: ['Low', 'Normal', 'High', 'Critical'].includes(body.priority)
                ? body.priority
                : 'Normal',
              status: 'Draft',
              due_date: date(body.due_date),
              milestone_id: body.milestone_id || null,
              document_id: linkedDocument?.id || null,
              document_revision: linkedDocument?.version || null,
              assigned_to: text(body.assigned_to, 'responsible person', 200),
              schedule_impact: body.schedule_impact === true || body.schedule_impact === 'true',
              delay_days: Math.max(0, Number(body.delay_days || 0)),
              response: '',
              review_note: '',
              attachments,
              revision: 1,
              created_by: user.id,
              created_by_name: user.name,
              created_at: new Date().toISOString(),
              submitted_at: null,
              reviewed_by: null,
              reviewed_by_name: null,
              reviewed_at: null,
              closed_at: null,
              project_name: all.find((r) => r.project_id === body.project_id)?.project_name || '',
            };
            if (!Number.isInteger(row.delay_days)) fail('Enter valid delay days');
            if (row.milestone_id) {
              const stage = db
                ? (
                    await db.query(
                      'SELECT id FROM project_milestones WHERE id=$1 AND project_id=$2',
                      [row.milestone_id, row.project_id],
                    )
                  ).rows[0]
                : (memory.project_milestones || []).find(
                    (m) => m.id === row.milestone_id && m.project_id === row.project_id,
                  );
              if (!stage) fail('Choose a stage from this project');
            }
            if (db)
              await db.query(
                'INSERT INTO project_correspondence(id,project_id,kind,number,title,description,category,priority,status,due_date,milestone_id,document_id,document_revision,assigned_to,schedule_impact,delay_days,response,review_note,attachments,revision,created_by,created_by_name,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)',
                [
                  row.id,
                  row.project_id,
                  row.kind,
                  row.number,
                  row.title,
                  row.description,
                  row.category,
                  row.priority,
                  row.status,
                  row.due_date,
                  row.milestone_id,
                  row.document_id,
                  row.document_revision,
                  row.assigned_to,
                  row.schedule_impact,
                  row.delay_days,
                  row.response,
                  row.review_note,
                  JSON.stringify(row.attachments),
                  row.revision,
                  row.created_by,
                  row.created_by_name,
                  row.created_at,
                ],
              );
            else memory.project_correspondence.push(row);
            await addEvent(db, row, 'Created', null, '', user);
            return safe(row, await events(row.id, db));
          }
          if (Number(body.revision) !== Number(existing.revision))
            fail('Record changed. Refresh and try again.', 409);
          const action = body.action,
            previousStatus = existing.status;
          if (action === 'save') {
            if (
              !can(user, 'create:correspondence') ||
              existing.created_by !== user.id ||
              existing.status !== 'Draft'
            )
              fail('Only the draft author can edit this record', 403);
            Object.assign(existing, {
              title: text(body.title, 'title', 200, true),
              description: text(body.description, 'description'),
              category: text(body.category, 'category', 100),
              priority: ['Low', 'Normal', 'High', 'Critical'].includes(body.priority)
                ? body.priority
                : existing.priority,
              due_date: date(body.due_date),
              assigned_to: text(body.assigned_to, 'responsible person', 200),
              schedule_impact: body.schedule_impact === true || body.schedule_impact === 'true',
              delay_days: Math.max(0, Number(body.delay_days || 0)),
              revision: existing.revision + 1,
            });
          } else if (action === 'submit') {
            if (
              !can(user, 'create:correspondence') ||
              existing.created_by !== user.id ||
              existing.status !== 'Draft'
            )
              fail('Only the draft author can submit this record', 403);
            existing.status = 'Submitted';
            existing.submitted_at = new Date().toISOString();
            existing.revision++;
            if (existing.kind === 'Submittal')
              await updateDocumentRevision(db, existing.document_id, existing.document_revision, {
                approval_status: 'Pending review',
                reviewed_by: null,
                reviewed_by_name: '',
                reviewed_at: null,
                review_note: '',
              });
          } else if (action === 'resubmit') {
            if (
              !can(user, 'create:correspondence') ||
              existing.created_by !== user.id ||
              existing.kind !== 'Submittal' ||
              existing.status !== 'Revise and resubmit'
            )
              fail('Only the original author can resubmit a revised document', 403);
            const document = (await documentRows(db, existing.document_id)).find(
              (row) => row.id === existing.document_id && row.project_id === existing.project_id,
            );
            if (!document || Number(document.version) <= Number(existing.document_revision))
              fail('Upload a new controlled document revision before resubmitting', 409);
            existing.document_revision = document.version;
            existing.status = 'Submitted';
            existing.submitted_at = new Date().toISOString();
            existing.reviewed_by = null;
            existing.reviewed_by_name = null;
            existing.reviewed_at = null;
            existing.response = '';
            existing.review_note = '';
            existing.revision++;
            await updateDocumentRevision(db, existing.document_id, existing.document_revision, {
              approval_status: 'Pending review',
              reviewed_by: null,
              reviewed_by_name: '',
              reviewed_at: null,
              review_note: '',
            });
          } else {
            if (!can(user, 'review:correspondence')) fail('Correspondence review denied', 403);
            if (!canReviewSubmission(user, existing.created_by))
              fail('Independent review is required', 403);
            if (action === 'close') {
              if (existing.kind !== 'RFI' || existing.status !== 'Answered')
                fail('Only an answered RFI can be closed');
              existing.status = 'Closed';
              existing.closed_at = new Date().toISOString();
            } else {
              if (existing.status !== 'Submitted') fail('Only a submitted record can be reviewed');
              const allowedStatus =
                existing.kind === 'RFI'
                  ? ['Answered', 'Rejected']
                  : ['Approved', 'Approved with comments', 'Revise and resubmit', 'Rejected'];
              if (!allowedStatus.includes(action)) fail('Choose a valid review outcome');
              existing.status = action;
              existing.response = text(
                body.response,
                'response',
                4000,
                existing.kind === 'RFI' && action === 'Answered',
              );
            }
            existing.review_note = text(body.review_note, 'review note');
            existing.reviewed_by = user.id;
            existing.reviewed_by_name = user.name;
            existing.reviewed_at = new Date().toISOString();
            existing.revision++;
            if (existing.kind === 'Submittal')
              await updateDocumentRevision(db, existing.document_id, existing.document_revision, {
                approval_status: action,
                reviewed_by: user.id,
                reviewed_by_name: user.name,
                reviewed_at: existing.reviewed_at,
                review_note: existing.review_note || existing.response,
                submittal_id: existing.id,
                submittal_number: existing.number,
              });
          }
          if (!statuses[existing.kind].includes(existing.status)) fail('Invalid status');
          if (db)
            await db.query(
              'UPDATE project_correspondence SET title=$1,description=$2,category=$3,priority=$4,status=$5,due_date=$6,assigned_to=$7,schedule_impact=$8,delay_days=$9,response=$10,review_note=$11,revision=$12,submitted_at=$13,reviewed_by=$14,reviewed_by_name=$15,reviewed_at=$16,closed_at=$17,document_revision=$18 WHERE id=$19',
              [
                existing.title,
                existing.description,
                existing.category,
                existing.priority,
                existing.status,
                existing.due_date,
                existing.assigned_to,
                existing.schedule_impact,
                existing.delay_days,
                existing.response,
                existing.review_note,
                existing.revision,
                existing.submitted_at,
                existing.reviewed_by,
                existing.reviewed_by_name,
                existing.reviewed_at,
                existing.closed_at,
                existing.document_revision,
                existing.id,
              ],
            );
          await addEvent(
            db,
            existing,
            action,
            previousStatus,
            body.review_note || body.response || '',
            user,
          );
          return safe(existing, await events(existing.id, db));
        });
      } catch (error) {
        await removeTaskFiles(createdFiles);
        throw error;
      }
    },
  };
}
