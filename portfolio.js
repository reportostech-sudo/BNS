import { can } from './access.js';
import { calculatePackageProgress } from './package-progress.js';

const day = (value) => String(value || '').slice(0, 10);
const fail = (message, status = 400) => {
  throw Object.assign(Error(message), { status });
};
const byProject = (rows) => {
  const grouped = new Map();
  for (const row of rows) {
    if (!grouped.has(row.project_id)) grouped.set(row.project_id, []);
    grouped.get(row.project_id).push(row);
  }
  return grouped;
};
export function summarizeProjects(projects, codes, stages, reports) {
  const packages = byProject(codes),
    milestones = byProject(stages),
    updates = byProject(reports);
  return projects.map((p) => {
    const schedule = milestones.get(p.id) || [];
    const settings = p.review_settings || {};
    const localDay = new Intl.DateTimeFormat('en-CA', {
      timeZone: settings.time_zone || 'Asia/Kathmandu',
    }).format(new Date());
    const progress = calculatePackageProgress(
      p.id,
      packages.get(p.id) || [],
      schedule,
      localDay,
      settings.holidays,
    );
    const next = schedule
      .filter((m) => Number(m.progress) < 100)
      .sort((a, b) => day(a.end_date).localeCompare(day(b.end_date)))[0];
    const latest = (key) =>
      schedule
        .map((m) => day(m[key]))
        .filter(Boolean)
        .sort()
        .at(-1) || null;
    const baseline = latest('baseline_end'),
      finish = latest('end_date');
    return {
      id: p.id,
      name: p.name,
      manager: p.manager,
      local_day: localDay,
      settings,
      progress: progress?.progress ?? p.progress,
      planned: progress?.planned ?? p.planned,
      next: next ? { id: next.id, title: next.title, end_date: day(next.end_date) } : null,
      baseline,
      finish,
      slip:
        baseline && finish
          ? Math.round((Date.parse(finish) - Date.parse(baseline)) / 86400000)
          : null,
      last_report:
        (updates.get(p.id) || [])
          .map((r) => day(r.report_date))
          .sort()
          .at(-1) || null,
    };
  });
}

export function createPortfolio({ pool, records, attention, costControl }) {
  return async function handle({ method, action, user, scope, body, asOf }) {
    const options = { scope },
      allowed = (id) => !scope || scope.has(id);
    if (
      ![
        'manage:timeline',
        'create:projects',
        'manage:boq',
        'view:project_values',
        'comment:stages',
        'view:documents',
      ].some((p) => can(user, p)) &&
      !(can(user, 'view:commerce') && can(user, 'view:expenses'))
    )
      fail('Project access required', 403);
    const reportsVisible = can(user, 'create:daily_reports') || can(user, 'approve:daily_reports');
    const financial = can(user, 'view:project_costs');
    const edit = can(user, 'manage:timeline') || can(user, 'create:projects');
    const projects = await records.list('projects', options);
    const ids = projects.map((p) => p.id);
    if (method !== 'GET' && !ids.includes(body.project_id)) fail('Project unavailable', 404);
    if (method !== 'GET' && (!edit || !pool))
      fail('Saving requires project management access and PostgreSQL', 403);
    const read = async () => {
      const [codes, stages, reports] = await Promise.all([
        pool
          ? pool
              .query(
                'SELECT id,project_id,code,parent_code,active,progress_weight FROM cost_codes WHERE project_id=ANY($1::uuid[])',
                [ids],
              )
              .then((r) => r.rows)
          : records.list('cost_codes', options),
        pool
          ? pool
              .query(
                'SELECT id,project_id,cost_code_id,title,start_date,end_date,baseline_end,work_calendar,progress FROM project_milestones WHERE project_id=ANY($1::uuid[])',
                [ids],
              )
              .then((r) => r.rows)
          : records.list('project_milestones', options),
        !reportsVisible
          ? []
          : pool
            ? pool
                .query(
                  'SELECT project_id,max(report_date) AS report_date FROM daily_reports WHERE project_id=ANY($1::uuid[]) GROUP BY project_id',
                  [ids],
                )
                .then((r) => r.rows)
            : records.list('daily_reports', options),
      ]);
      return summarizeProjects(projects, codes, stages, reports);
    };
    if (method === 'POST' && action === 'reviews') {
      const row = (await read()).find((p) => p.id === body.project_id);
      const costs = financial
        ? await costControl.handle({ method: 'GET', project_id: row.id, user, allowed })
        : null;
      const commercial = costs
        ? {
            ...costs.commercial_position.summary,
            plan_version: costs.summary.plan_version,
            plan_note: costs.plans[0]?.note,
            review_complete: costs.summary.review_complete,
          }
        : null;
      const result = await pool.query(
        'INSERT INTO portfolio_reviews(project_id,review_date,recorded_by,metrics,commercial) VALUES($1,$5::date,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id',
        [row.id, user.id, row, commercial, row.local_day],
      );
      if (!result.rowCount) fail('Today’s review has already been captured', 409);
      return { ok: true };
    }
    if (method === 'POST' && action === 'followups') {
      let source = (await attention(user, scope)).find(
        (i) =>
          i.projectId === body.project_id && i.id === body.source_id && i.kind === body.source_kind,
      );
      if (!source && user.role === 'director') {
        source = (
          await pool.query(
            'SELECT source_info FROM portfolio_followups WHERE project_id=$1 AND source_kind=$2 AND source_id=$3 ORDER BY revision DESC LIMIT 1',
            [body.project_id, body.source_kind, body.source_id],
          )
        ).rows[0]?.source_info;
      }
      if (!source) fail('Source item is unavailable', 404);
      const owner = String(body.owner_name || '').trim(),
        note = String(body.outcome || '').trim();
      if (
        !owner ||
        owner.length > 160 ||
        !note ||
        note.length > 2000 ||
        !['Open', 'Decided', 'Verified'].includes(body.state)
      )
        fail('Provide an owner, outcome and valid status');
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(body.due_date) ||
        !Number.isFinite(Date.parse(body.due_date)) ||
        new Date(body.due_date).toISOString().slice(0, 10) !== body.due_date
      )
        fail('Choose a valid deadline');
      const revision = Number(body.revision);
      if (!Number.isInteger(revision) || revision < 0) fail('Invalid revision');
      const saved = await pool.query(
        'INSERT INTO portfolio_followups(project_id,source_kind,source_id,revision,owner_name,due_date,outcome,state,updated_by,source_info) SELECT $1,$2,$3,$4::int+1,$5,$6,$7,$8,$9,$10 WHERE $4=(SELECT coalesce(max(revision),0) FROM portfolio_followups WHERE project_id=$1 AND source_kind=$2 AND source_id=$3) ON CONFLICT DO NOTHING RETURNING revision',
        [
          body.project_id,
          source.kind,
          source.id,
          revision,
          owner,
          body.due_date,
          note,
          body.state,
          user.id,
          source,
        ],
      );
      if (!saved.rowCount) fail('Follow-up changed. Reopen the review.', 409);
      return { ok: true };
    }
    if (method !== 'GET' || action) fail('Unknown portfolio operation', 404);
    if (
      asOf &&
      (!/^\d{4}-\d{2}-\d{2}$/.test(asOf) ||
        !Number.isFinite(Date.parse(asOf)) ||
        new Date(asOf).toISOString().slice(0, 10) !== asOf)
    )
      fail('Invalid review date');
    const [rows, items, reviews, followups] = await Promise.all([
      read(),
      attention(user, scope),
      pool
        ? pool
            .query(
              'SELECT DISTINCT ON(project_id) project_id,review_date,metrics,commercial,lag(commercial) OVER (PARTITION BY project_id ORDER BY review_date) AS previous_commercial FROM portfolio_reviews WHERE project_id=ANY($1::uuid[]) AND ($2::date IS NULL OR review_date<=$2) ORDER BY project_id,review_date DESC',
              [ids, asOf || null],
            )
            .then((r) => r.rows)
        : [],
      pool
        ? pool
            .query(
              'SELECT project_id,source_kind,source_id,source_info,revision,owner_name,due_date,state,outcome,updated_at FROM portfolio_followups WHERE project_id=ANY($1::uuid[]) ORDER BY revision DESC',
              [ids],
            )
            .then((r) => r.rows)
        : [],
    ]);
    const key = (project, kind, id) => JSON.stringify([project, kind, id]);
    const history = new Map();
    for (const f of followups) {
      const k = key(f.project_id, f.source_kind, f.source_id);
      if (!history.has(k)) history.set(k, []);
      const { source_info, ...entry } = f;
      history.get(k).push(entry);
      if (user.role === 'director' && !items.some((i) => key(i.projectId, i.kind, i.id) === k))
        items.push({ ...source_info, archived: true });
    }
    return {
      edit: edit && !!pool,
      financial,
      rows,
      items: items
        .filter((i) => ids.includes(i.projectId))
        .map((i) => ({ ...i, history: history.get(key(i.projectId, i.kind, i.id)) || [] })),
      reviews: reviews.map((r) => ({
        ...r,
        metrics: { ...r.metrics, last_report: reportsVisible ? r.metrics.last_report : null },
        commercial: financial ? r.commercial : null,
        previous_commercial: financial ? r.previous_commercial : null,
      })),
    };
  };
}
