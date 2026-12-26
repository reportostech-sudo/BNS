import { stageParentIds } from './public/stage-hierarchy.js';

export async function workStageCatalogue(db, memory) {
  const [stages, codes] = db
    ? await Promise.all([
        db
          .query(
            `SELECT id, project_id, title, cost_code_id, progress,
          start_date::text, end_date::text, actual_start::text, actual_finish::text
          FROM project_milestones`,
          )
          .then(({ rows }) => rows),
        db
          .query('SELECT id, project_id, code, parent_code FROM cost_codes')
          .then(({ rows }) => rows),
      ])
    : [memory.project_milestones || [], memory.cost_codes || []];
  const parents = new Map();
  for (const projectId of new Set(stages.map((stage) => stage.project_id)))
    parents.set(projectId, stageParentIds(projectId, stages, codes));
  return stages.map(
    ({ id, project_id, title, progress, start_date, end_date, actual_start, actual_finish }) => ({
      id,
      project_id,
      title,
      progress,
      start_date,
      end_date,
      actual_start,
      actual_finish,
      is_work_package: Boolean(parents.get(project_id)?.get(id)),
    }),
  );
}
