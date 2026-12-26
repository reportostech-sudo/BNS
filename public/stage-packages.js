import { workStageRunning } from './work-stage-selection.js';
import { stageParentIds } from './stage-hierarchy.js';
import { escapeHtml as e, shortDate, statusBadge } from './ui-utils.js';

export const percent = (value) => Number(Number(value || 0).toFixed(3)) + '%';
export const progressPoints = (value) => Number(Number(value || 0).toFixed(4)) + ' pts';

export function stagePackageModel(project, allStages, allPackages) {
  const stages = allStages.filter((stage) => stage.project_id === project.id);
  const packages = allPackages.filter((item) => item.project_id === project.id);
  const parents = stageParentIds(project.id, stages, packages);
  const byId = new Map(packages.map((item) => [item.id, item]));
  const stageByPackage = new Map();
  for (const stage of stages)
    if (stage.cost_code_id && !stageByPackage.has(stage.cost_code_id))
      stageByPackage.set(stage.cost_code_id, stage);
  const progress = new Map(
    (project.work_package_progress?.packages || []).map((item) => [item.id, item]),
  );
  const stageProgress = new Map(
    (project.timeline_stage_progress?.stages || []).map((item) => [item.id, item]),
  );
  const children = new Map();
  for (const pkg of packages) {
    const siblings = children.get(pkg.parent_code) || [];
    siblings.push(pkg);
    children.set(pkg.parent_code, siblings);
  }
  const parentStage = (stage) => stages.find((item) => item.id === parents.get(stage.id));
  function descendants(pkg) {
    const rows = [];
    const visited = new Set([pkg.id]);
    const visit = (parent, depth) => {
      for (const child of children.get(parent.code) || []) {
        if (visited.has(child.id)) continue;
        visited.add(child.id);
        rows.push({
          pkg: child,
          depth,
          stage: stageByPackage.get(child.id),
          progress: progress.get(child.id),
        });
        visit(child, depth + 1);
      }
    };
    visit(pkg, 0);
    return rows;
  }
  const packageFor = (stage) => byId.get(stage.cost_code_id);
  const progressFor = (stage) => progress.get(stage.cost_code_id);
  function unattachedPackages() {
    const attached = new Set();
    for (const stage of stages) {
      const group = packageFor(stage);
      if (!group || attached.has(group.id)) continue;
      attached.add(group.id);
      for (const { pkg } of descendants(group)) attached.add(pkg.id);
    }
    return packages.filter((pkg) => !attached.has(pkg.id));
  }
  function orderedStages() {
    const groups = new Map();
    for (const stage of stages) {
      const parent = parentStage(stage)?.id || null;
      const siblings = groups.get(parent) || [];
      siblings.push(stage);
      groups.set(parent, siblings);
    }
    const ordered = [];
    const visited = new Set();
    const append = (stage, depth) => {
      if (visited.has(stage.id)) return;
      visited.add(stage.id);
      const rollup = progressFor(stage);
      ordered.push({
        ...stage,
        depth,
        group: Boolean(rollup?.is_group),
        displayProgress:
          stageProgress.get(stage.id)?.progress ??
          (rollup?.is_group ? rollup.progress : stage.progress),
      });
      for (const child of groups.get(stage.id) || []) append(child, depth + 1);
    };
    for (const stage of groups.get(null) || []) append(stage, 0);
    for (const stage of stages) append(stage, 0);
    return ordered;
  }
  return {
    packageFor,
    progressFor,
    descendants,
    orderedStages,
    parentStage,
    stageProgress,
    unattachedPackages,
  };
}

export function packageRowsByStatus(rows, day) {
  const completed = [],
    inactive = [],
    open = [];
  for (const row of rows) {
    if (Number(row.progress?.progress ?? row.stage?.progress) >= 100) completed.push(row);
    else if (row.pkg.active === false) inactive.push(row);
    else open.push(row);
  }
  const running = (row) => Boolean(row.stage && workStageRunning(row.stage, day));
  open.sort(
    (a, b) =>
      Number(running(b)) - Number(running(a)) ||
      String(a.stage?.start_date || '9999').localeCompare(String(b.stage?.start_date || '9999')) ||
      a.pkg.name.localeCompare(b.pkg.name),
  );
  return { open, completed, inactive };
}

export function stagePackagesPanel({ project, stage, model, can, day }) {
  const parent = model.packageFor(stage);
  const manageTimeline = can('manage:timeline');
  const managePackages = can('manage:boq');
  const parentStage = model.parentStage(stage);
  const isMain = !parentStage;
  const fixed = model.stageProgress.get(stage.id);
  const shareButton =
    isMain && manageTimeline
      ? '<button type="button" class="btn secondary" data-stage-project-share>Set project share</button>'
      : '';
  const rows = parent ? model.descendants(parent) : [];
  const rollup = model.progressFor(stage);
  const stageShare = stage.project_share;
  const share = isMain ? stageShare : rollup?.weight;
  const shareLabel = isMain ? 'Stage share of project' : 'Package share within parent';
  const contribution = isMain ? fixed?.contribution : rollup?.contribution;
  const hasProjectShare = isMain
    ? stageShare != null
    : Boolean(project.timeline_stage_progress && rollup?.project_share);
  const currentMetrics = `<div class="project-metrics">
    <div class="project-metric"><small>${shareLabel}</small><strong>${share == null ? 'Unassigned' : percent(share)}</strong>${parentStage ? `<span>Under ${e(parentStage.title)}</span>` : ''}</div>
    <div class="project-metric"><small>${isMain ? 'Stage completion' : 'Package completion'}</small><strong>${percent(fixed?.progress ?? rollup?.progress ?? stage.progress)}</strong>${fixed || rollup ? `<span>${percent(fixed?.planned ?? rollup.planned)} planned</span>` : ''}</div>
    ${hasProjectShare && contribution != null ? `<div class="project-metric"><small>Project progress contributed</small><strong>${progressPoints(contribution)}</strong></div>` : ''}
  </div>`;
  const addButton =
    isMain && managePackages && (parent ? parent.active !== false : manageTimeline)
      ? '<button type="button" class="btn" data-stage-package-add>Add work package</button>'
      : '';
  if (!parent)
    return `<section class="stage-package-panel"><div class="timeline-heading"><h2>Work packages</h2>
    <div class="actions">${shareButton}${addButton}${manageTimeline && model.unattachedPackages().some((pkg) => pkg.active !== false) ? '<button type="button" class="btn secondary" data-stage-package-setup>Link existing BOQ group</button>' : ''}</div></div>
    ${currentMetrics}<p>Add the first work package for this stage. Each package gets its own schedule and completion.</p>
    </section>`;
  const activeChildren = rows.filter(({ pkg, depth }) => depth === 0 && pkg.active !== false);
  const packageTotal = activeChildren.reduce(
    (total, row) => total + Number(row.progress?.weight || 0),
    0,
  );
  const firstGroupNote = rows.some(({ pkg }) => pkg.active !== false)
    ? 'Record how much work is done in each package. Its share determines how much it contributes to stage completion.'
    : 'Add the individual work packages and schedule each one to track completion separately.';
  const { open, completed, inactive } = packageRowsByStatus(rows, day);
  const renderList = (entries) =>
    `<div class="stage-package-list">${entries
      .map(({ pkg, depth, stage: scheduled, progress }) => {
        const status =
          Number(progress?.progress ?? scheduled?.progress) >= 100
            ? 'Completed'
            : pkg.active === false
              ? 'Inactive'
              : !scheduled
                ? ''
                : scheduled.blocker_reason
                  ? 'Blocked'
                  : workStageRunning(scheduled, day)
                    ? 'In progress'
                    : 'Planned';
        return `<article class="stage-package-row" style="--package-depth:${Math.min(depth, 3)}">
      <div class="stage-package-label"><strong>${e(pkg.name)}</strong><small>${e(pkg.code)}${depth ? ' · Under ' + e(pkg.parent_code) : ''}</small></div>
      <div class="stage-package-plan">${scheduled ? `<time>${shortDate(scheduled.start_date)}</time> – <time>${shortDate(scheduled.end_date)}</time>${scheduled.start_date < stage.start_date || scheduled.end_date > stage.end_date ? statusBadge('Outside stage dates') : ''}` : statusBadge(progress?.is_group ? 'Package group' : 'Unscheduled')}${status ? statusBadge(status) : ''}</div>
      <div class="stage-package-meter">${progress ? `<strong>${percent(progress.progress)} complete</strong><progress max="100" value="${progress.progress}" aria-label="${e(pkg.name)} completion">${percent(progress.progress)}</progress><small>${percent(progress.weight)} of ${depth ? 'parent package' : 'this stage'}</small>${hasProjectShare ? `<small>${percent(progress.project_share)} of the whole project</small>` : ''}` : '—'}</div>
      <div class="stage-package-actions">
        ${scheduled ? `<button type="button" class="btn secondary" data-stage-package-open="${e(scheduled.id)}">Open milestone</button>` : manageTimeline && pkg.active !== false ? `<button type="button" class="btn secondary" data-stage-package-plan="${e(pkg.id)}">Plan milestone</button>` : ''}
        ${scheduled && manageTimeline && status === 'Planned' ? `<button type="button" class="linkbutton" data-stage-package-start="${e(scheduled.id)}">Start package</button>` : ''}
        ${managePackages && pkg.active !== false && status !== 'Completed' ? `<button type="button" class="linkbutton" data-stage-package-share="${e(pkg.id)}">Set share</button>` : ''}
      </div></article>`;
      })
      .join('')}</div>`;
  const history = [...completed, ...inactive];
  return `<section class="stage-package-panel">
    <div class="timeline-heading"><div><h2>Work packages</h2><p>${parent.active === false ? 'The linked BOQ group is inactive.' : hasProjectShare && isMain ? `100% of this stage equals ${percent(stageShare)} of the whole project. The packages divide that stage share.` : 'The packages divide 100% of this stage.'}</p></div>
      <div class="actions">${shareButton}${addButton}</div></div>
    ${currentMetrics}
    <div class="stage-package-totals">
      <span>Scheduled work packages <strong>${rows.filter((row) => row.stage && row.pkg.active !== false).length} / ${rows.filter((row) => row.pkg.active !== false).length}</strong></span>
      ${activeChildren.length ? `<span>Package shares within this stage <strong>${percent(packageTotal)} of 100%</strong></span>` : ''}
    </div>
    <p>${firstGroupNote}</p>
    ${open.length ? renderList(open) : '<p class="empty">No open work packages in this stage.</p>'}
    ${history.length ? `<details class="stage-package-history"><summary>Completed / inactive work packages · ${history.length}</summary>${renderList(history)}</details>` : ''}
  </section>`;
}
