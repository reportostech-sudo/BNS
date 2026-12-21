import { stageDayCount } from './public/stage-calendar.js';
const pct = (v) => Math.max(0, Math.min(100, Number(v) || 0)),
  round = (v) => Math.round(v * 10000) / 10000;
export function siblingShares(items) {
  const manual = items.filter((p) => p.progress_weight != null),
    sum = manual.reduce((n, p) => n + Number(p.progress_weight), 0),
    automatic = items.length - manual.length;
  if (
    manual.some(
      (p) =>
        !Number.isFinite(Number(p.progress_weight)) ||
        Number(p.progress_weight) <= 0 ||
        Number(p.progress_weight) > 100,
    ) ||
    sum > 100.000001 ||
    (!automatic && Math.abs(sum - 100) > 0.000001)
  )
    throw Error(
      'Manual package shares must total 100%, or leave a package on automatic to share the remainder',
    );
  return items.map((p) => ({
    id: p.id,
    weight: p.progress_weight == null ? (100 - sum) / automatic : Number(p.progress_weight),
  }));
}
export function calculatePackageProgress(
  projectId,
  codes,
  stages,
  asOf = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kathmandu' }).format(new Date()),
  holidays = [],
) {
  const active = codes.filter((p) => p.project_id === projectId && p.active !== false);
  if (!active.length) return null;
  const byCode = new Map(active.map((p) => [p.code, p])),
    scoped = stages.filter((m) => m.project_id === projectId),
    results = [],
    warnings = [];
  let actual = 0,
    planned = 0;
  const visited = new Set();
  const expected = (m) => {
    const start = String(m.start_date).slice(0, 10),
      end = String(m.end_date).slice(0, 10);
    if (asOf < start) return 0;
    if (asOf >= end) return 100;
    try {
      return pct(
        (stageDayCount(start, asOf, m.work_calendar || 'all', holidays) /
          Math.max(1, stageDayCount(start, end, m.work_calendar || 'all', holidays))) *
          100,
      );
    } catch {
      return 0;
    }
  };
  function group(items, parentShare) {
    let weights;
    try {
      weights = siblingShares(items);
    } catch (error) {
      warnings.push(error.message);
      weights = items.map((p) => ({ id: p.id, weight: 100 / items.length }));
    }
    let a = 0,
      b = 0;
    for (const p of items) {
      if (visited.has(p.id)) {
        warnings.push('Package hierarchy contains a cycle');
        continue;
      }
      visited.add(p.id);
      const weight = weights.find((w) => w.id === p.id).weight,
        share = (parentShare * weight) / 100,
        children = active.filter((c) => c.parent_code === p.code),
        linked = scoped.filter((m) => m.cost_code_id === p.id);
      let progress, plan;
      if (children.length) {
        const rollup = group(children, share);
        progress = rollup.actual;
        plan = rollup.planned;
      } else {
        if (linked.length > 1)
          warnings.push(
            'Duplicate stages for ' + p.code + ': lowest completion is used until reviewed',
          );
        progress = linked.length ? Math.min(...linked.map((m) => pct(m.progress))) : 0;
        plan = linked.length ? Math.min(...linked.map(expected)) : 0;
        actual += (share * progress) / 100;
        planned += (share * plan) / 100;
      }
      results.push({
        id: p.id,
        code: p.code,
        name: p.name,
        parent_code: p.parent_code || null,
        automatic: p.progress_weight == null,
        weight: round(weight),
        project_share: round(share),
        progress: round(progress),
        planned: round(plan),
        contribution: round((share * progress) / 100),
        is_group: !!children.length,
        stage_count: linked.length,
      });
      a += (weight * progress) / 100;
      b += (weight * plan) / 100;
    }
    return { actual: a, planned: b };
  }
  group(
    active.filter((p) => !p.parent_code || !byCode.has(p.parent_code)),
    100,
  );
  if (visited.size !== active.length)
    warnings.push('Some packages could not be rolled up because of their hierarchy');
  return {
    progress: round(actual),
    planned: round(planned),
    packages: results,
    warnings: [...new Set(warnings)],
    method: 'Automatic work-package rollup',
  };
}
