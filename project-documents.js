import { randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { can } from './access.js';
import { submissionReference } from './submission-reference.js';
import { saveTaskFiles, removeTaskFiles, readTaskFile } from './task-files.js';
export const documentCategories = [
  'Drawing',
  'Government document',
  'Site photo',
  'Contract',
  'Report',
  'Other',
];
const fail = (message, status = 400) => {
  throw Object.assign(Error(message), { status });
};
const text = (value, label, max, required = false) => {
  if (typeof value !== 'string' || value.length > max || (required && !value.trim()))
    fail('Enter a valid ' + label);
  return value.trim();
};
const safe = (row) => ({
  ...row,
  versions: row.versions.map(({ file, request_id, request_hash, ...v }) => ({
    approval_status: 'Unsubmitted',
    ...v,
  })),
});
export async function createProjectDocuments({ pool, memory }) {
  let documents = [],
    queue = Promise.resolve();
  const local = !pool && process.env.COMMERCE_EPHEMERAL !== 'true';
  if (local)
    try {
      documents = JSON.parse(
        await readFile(new URL('./data/project-documents.json', import.meta.url), 'utf8'),
      );
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  memory.project_documents = documents;
  const rows = async (db = pool) =>
    db
      ? (await db.query('SELECT * FROM project_documents ORDER BY created_at DESC')).rows
      : documents;
  const stages = async (db = pool) =>
    db
      ? (await db.query('SELECT id,project_id FROM project_milestones')).rows
      : memory.project_milestones || [];
  const persist = async () => {
    if (!local) return;
    await mkdir(new URL('./data/', import.meta.url), { recursive: true });
    await writeFile(
      new URL('./data/project-documents.tmp', import.meta.url),
      JSON.stringify(documents),
    );
    await rename(
      new URL('./data/project-documents.tmp', import.meta.url),
      new URL('./data/project-documents.json', import.meta.url),
    );
  };
  async function transaction(fn) {
    if (pool) {
      const db = await pool.connect();
      try {
        await db.query('BEGIN');
        await db.query('SELECT pg_advisory_xact_lock(729450)');
        const result = await fn(db);
        await db.query('COMMIT');
        return result;
      } catch (error) {
        await db.query('ROLLBACK');
        if (error.code === '22P02') fail('Invalid document identifier');
        throw error;
      } finally {
        db.release();
      }
    }
    let release;
    const before = queue;
    queue = new Promise((r) => (release = r));
    await before;
    const snapshot = structuredClone(documents);
    try {
      const result = await fn();
      await persist();
      return result;
    } catch (error) {
      documents = snapshot;
      memory.project_documents = documents;
      throw error;
    } finally {
      release();
    }
  }
  return {
    async file(id, user, allowed) {
      if (!can(user, 'view:documents')) fail('Project document access denied', 403);
      for (const row of await rows()) {
        if (!allowed(row.project_id)) continue;
        const meta = row.versions.find((v) => v.id === id);
        if (meta) return { meta, bytes: await readTaskFile(meta) };
      }
      fail('Document file not found', 404);
    },
    async handle({ method, id, body = {}, user, allowed, project_id }) {
      if (!can(user, 'view:documents')) fail('Project document access denied', 403);
      if (method === 'GET') {
        if (project_id && !allowed(project_id)) fail('Project access denied', 403);
        return {
          records: (await rows())
            .filter((r) => allowed(r.project_id) && (!project_id || r.project_id === project_id))
            .map(safe),
          can_upload: can(user, 'upload:documents'),
          categories: documentCategories,
        };
      }
      if (!['POST', 'PATCH'].includes(method)) fail('Method not allowed', 405);
      if (!can(user, 'upload:documents')) fail('Document upload access denied', 403);
      if (method === 'PATCH' && !id) fail('Document not found', 404);
      if (method === 'POST' && id) fail('Method not allowed', 405);
      const ref = submissionReference(body);
      if (!ref) fail('Upload reference required');
      const created = [];
      try {
        return await transaction(async (db) => {
          const all = await rows(db),
            existing = id ? all.find((r) => r.id === id) : null;
          if (id && (!existing || !allowed(existing.project_id))) fail('Document not found', 404);
          const projectId = existing?.project_id || body.project_id;
          if (!allowed(projectId)) fail('Project access denied', 403);
          const projects = db
            ? (await db.query('SELECT id FROM projects WHERE id=$1', [projectId])).rows
            : memory.projects;
          if (!projects.some((p) => p.id === projectId)) fail('Project not found', 404);
          for (const row of all) {
            const prior = row.versions.find((v) => v.request_id === ref.id);
            if (prior) {
              if (
                row.project_id !== projectId ||
                prior.uploaded_by !== user.id ||
                prior.request_hash !== ref.hash ||
                (id && row.id !== id)
              )
                fail('Upload reference already used', 409);
              return { ...safe(row), replayed: true };
            }
          }
          if (existing && Number(body.version) !== Number(existing.version))
            fail('Document changed. Refresh before uploading another revision.', 409);
          const title = existing?.title || text(body.title, 'document title', 200, true),
            category = existing?.category || body.category;
          if (!documentCategories.includes(category)) fail('Choose a document category');
          const milestone_id = existing?.milestone_id || body.milestone_id || null;
          if (
            milestone_id &&
            !(await stages(db)).some((s) => s.id === milestone_id && s.project_id === projectId)
          )
            fail('Choose a stage from this project');
          const revision_label = text(body.revision_label || 'Initial', 'revision label', 80, true);
          if (
            existing?.versions.some(
              (v) => v.revision_label.toLowerCase() === revision_label.toLowerCase(),
            )
          )
            fail('This revision label already exists', 409);
          if (!Array.isArray(body.files) || body.files.length !== 1)
            fail('Upload one PDF or image per document/revision');
          const reference =
              existing?.reference ?? text(body.reference || '', 'document reference', 200),
            description =
              existing?.description ?? text(body.description || '', 'document description', 2000);
          const [file] = await saveTaskFiles(body.files, created),
            version = Number(existing?.version || 0) + 1,
            stamp = new Date().toISOString(),
            entry = {
              ...file,
              version,
              revision_label,
              uploaded_by: user.id,
              uploaded_by_name: user.name,
              uploaded_at: stamp,
              request_id: ref.id,
              request_hash: ref.hash,
              approval_status: 'Unsubmitted',
              reviewed_by: null,
              reviewed_by_name: '',
              reviewed_at: null,
              review_note: '',
            },
            row = existing
              ? { ...existing, version, versions: [...existing.versions, entry] }
              : {
                  id: randomUUID(),
                  project_id: projectId,
                  title,
                  category,
                  reference,
                  description,
                  milestone_id,
                  version,
                  versions: [entry],
                  created_by: user.id,
                  created_at: stamp,
                };
          if (db) {
            if (existing)
              await db.query('UPDATE project_documents SET version=$1,versions=$2 WHERE id=$3', [
                version,
                JSON.stringify(row.versions),
                row.id,
              ]);
            else
              await db.query(
                'INSERT INTO project_documents(id,project_id,title,category,reference,description,milestone_id,version,versions,created_by,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
                [
                  row.id,
                  projectId,
                  title,
                  category,
                  reference,
                  description,
                  milestone_id,
                  version,
                  JSON.stringify(row.versions),
                  user.id,
                  stamp,
                ],
              );
            await db.query(
              'INSERT INTO audit_log(user_id,action,entity,entity_id) VALUES($1,$2,$3,$4)',
              [
                user.id,
                existing ? 'upload_revision' : 'upload_document',
                'project_documents',
                row.id,
              ],
            );
          } else if (existing) Object.assign(existing, row);
          else documents.push(row);
          return safe(row);
        });
      } catch (error) {
        await removeTaskFiles(created);
        throw error;
      }
    },
  };
}
