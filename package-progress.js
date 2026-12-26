import { stageParentIds } from './public/stage-hierarchy.js';
import { stageDayCount } from './public/stage-calendar.js';
import { kathmanduToday } from './public/ui-utils.js';
const pct = (v) => Math.max(0, Math.min(100, Number(v) || 0)),
  round = (v) => Math.round(v * 10000) / 10000;

function expectedStageProgress(stage, asOf, holidays) {
  const start = String(stage.start_date).slice(0, 10),
    end = String(stage.end_date).slice(0, 10);
  if (asOf < start) return 0;
  if (asOf >= end) return 100;
  try {
    const calendar = stage.work_calendar || 'all';
    return pct(
      (stageDayCount(start, asOf, calendar, holidays) /
        Math.max(1, stageDayCount(start, end, calendar, holidays))) *
        100,
    );
  } catch {
    return 0;
  }
}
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
        plan = linked.length
          ? Math.min(...linked.map((m) => expectedStageProgress(m, asOf, holidays)))
          : 0;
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

export function timelineAllocation(project, codes, stages) {
  const scoped = stages.filter((stage) => stage.project_id === project.id);
  const parents = stageParentIds(project.id, scoped, codes);
  const weighted = scoped.filter((stage) => stage.project_share != null);
  const main = scoped.filter((stage) => !parents.get(stage.id));
  const allocated = round(main.reduce((sum, stage) => sum + Number(stage.project_share || 0), 0));
  const opening =
    project.opening_progress?.scope === 'remaining' ? pct(project.opening_progress.percent) : 0;
  return { main, parents, weighted, allocated, opening, available: round(100 - opening) };
}

export function validateTimelineAllocation(project, codes, stages) {
  const { weighted, parents, allocated, available } = timelineAllocation(project, codes, stages);
  if (weighted.some((stage) => parents.get(stage.id)))
    throw Error(
      'Set the project share on the main stage. Child packages use shares within their parent.',
    );
  const packages = weighted.map((stage) => stage.cost_code_id).filter(Boolean);
  if (new Set(packages).size !== packages.length)
    throw Error('A work package can contribute through only one main stage.');
  if (allocated > available)
    throw Error(
      `Stage shares exceed the ${available}% available for this project. Reduce another main stage’s share first.`,
    );
}

function applyTimelineAllocation(project, codes, stages, packages, asOf, holidays) {
  const allocation = timelineAllocation(project, codes, stages);
  if (!allocation.weighted.length) return null;
  const { main, allocated, opening, available } = allocation;
  const entries = new Map((packages?.packages || []).map((pkg) => [pkg.id, pkg]));
  const children = new Map();
  for (const pkg of entries.values()) {
    const group = children.get(pkg.parent_code) || [];
    group.push(pkg);
    children.set(pkg.parent_code, group);
  }
  const shares = new Map();
  function assign(pkg, share) {
    if (shares.has(pkg.id)) return;
    shares.set(pkg.id, share);
    for (const child of children.get(pkg.code) || []) assign(child, (share * child.weight) / 100);
  }
  const stageRows = main.map((stage) => {
    const pkg = entries.get(stage.cost_code_id);
    const share = Number(stage.project_share || 0);
    const progress = pkg?.progress ?? pct(stage.progress);
    const planned = pkg?.planned ?? expectedStageProgress(stage, asOf, holidays);
    if (pkg) assign(pkg, share);
    return {
      id: stage.id,
      share: stage.project_share == null ? null : share,
      progress,
      planned,
      contribution: round((share * progress) / 100),
      planned_contribution: round((share * planned) / 100),
    };
  });
  const workProgress = round(stageRows.reduce((sum, row) => sum + row.contribution, 0));
  const workPlanned = round(stageRows.reduce((sum, row) => sum + row.planned_contribution, 0));
  const unallocated = round(available - allocated);
  const openingFloor =
    project.opening_progress?.scope === 'full' ? pct(project.opening_progress.percent) : 0;
  return {
    recorded_progress: project.progress,
    recorded_planned: project.planned,
    progress: pct(round(Math.max(openingFloor, opening + workProgress))),
    planned: pct(round(opening + workPlanned)),
    progress_source: 'timeline_stage_shares',
    timeline_stage_progress: { stages: stageRows, allocated, opening, available, unallocated },
    ...(packages
      ? {
          work_package_progress: {
            ...packages,
            progress: workProgress,
            planned: workPlanned,
            packages: packages.packages.map((pkg) => {
              const share = shares.get(pkg.id) || 0;
              return {
                ...pkg,
                project_share: round(share),
                contribution: round((share * pkg.progress) / 100),
              };
            }),
            method: 'Main stage shares × package completion',
          },
        }
      : {}),
  };
}

export function calculateProjectProgress(
  project,
  codes,
  stages,
  asOf = kathmanduToday(),
  holidays,
) {
  const packages = calculatePackageProgress(project.id, codes, stages, asOf, holidays);
  const explicit = applyTimelineAllocation(project, codes, stages, packages, asOf, holidays);
  if (explicit) return explicit;
  const opening = project.opening_progress;
  const result = packages
    ? {
        recorded_progress: project.progress,
        recorded_planned: project.planned,
        progress: packages.progress,
        planned: packages.planned,
        progress_source: 'work_packages',
        work_package_progress: packages,
      }
    : { progress: project.progress, planned: project.planned };
  if (!opening) return result;

  let scheduled = packages;
  if (!scheduled) {
    const milestones = stages.filter((stage) => stage.project_id === project.id);
    const weight = milestones.reduce((total, stage) => total + Number(stage.weight), 0);
    if (weight > 0) {
      const average = (value) =>
        milestones.reduce((total, stage) => total + Number(stage.weight) * value(stage), 0) /
        weight;
      scheduled = {
        progress: average((stage) => pct(stage.progress)),
        planned: average((stage) => expectedStageProgress(stage, asOf, holidays)),
      };
      result.progress_source = 'milestones';
    }
  }

  const opened = pct(opening.percent);
  if (!scheduled) {
    return {
      ...result,
      progress: opened,
      planned: opening.scope === 'remaining' ? opened : project.planned,
      progress_source: 'opening',
    };
  }
  if (opening.scope === 'remaining') {
    const combine = (value) => round(opened + ((100 - opened) * value) / 100);
    return {
      ...result,
      progress: combine(scheduled.progress),
      planned: combine(scheduled.planned),
    };
  }
  return {
    ...result,
    progress: round(Math.max(opened, scheduled.progress)),
    planned: round(scheduled.planned),
  };
}
