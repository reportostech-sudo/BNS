import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculatePackageProgress,
  calculateProjectProgress,
  siblingShares,
  validateTimelineAllocation,
} from '../package-progress.js';
const codes = Array.from({ length: 4 }, (_, i) => ({
  id: 'p' + i,
  project_id: 'one',
  code: 'WP-' + i,
  name: 'Package ' + i,
}));
const stages = [
  {
    id: 's',
    project_id: 'one',
    cost_code_id: 'p0',
    progress: 60,
    start_date: '2026-10-01',
    end_date: '2026-10-20',
  },
];
test('opening progress rolls up only the remaining share or uses full-project completion', () => {
  const project = {
    id: 'one',
    progress: 0,
    planned: 0,
    opening_progress: { percent: 30, scope: 'remaining' },
  };
  const stage = { ...stages[0], progress: 20, weight: 1 };
  const asOf = '2026-10-10';
  assert.equal(calculateProjectProgress(project, [], [], asOf).progress, 30);
  assert.equal(calculateProjectProgress(project, [], [stage], asOf).progress, 44);
  assert.equal(calculateProjectProgress(project, [codes[0]], [stage], asOf).progress, 44);
  assert.equal(
    calculateProjectProgress(project, [codes[0]], [{ ...stage, progress: 100 }], asOf).progress,
    100,
  );
  const fullScope = { ...project, opening_progress: { percent: 30, scope: 'full' } };
  assert.equal(calculateProjectProgress(fullScope, [codes[0]], [stage], asOf).progress, 30);
  assert.equal(
    calculateProjectProgress(fullScope, [codes[0]], [{ ...stage, progress: 45 }], asOf).progress,
    45,
  );
});
test('four automatic packages share equally and contribute stage completion once', () => {
  const r = calculatePackageProgress('one', codes, stages, '2026-10-30');
  assert.equal(r.progress, 15);
  assert(r.packages.every((p) => p.weight === 25));
  assert.equal(r.packages[0].contribution, 15);
  assert.equal(calculatePackageProgress('other', codes, stages), null);
});
test('manual share leaves the remainder for automatic packages', () => {
  const r = calculatePackageProgress(
    'one',
    codes.map((p, i) => ({ ...p, progress_weight: i === 0 ? 40 : null })),
    stages,
  );
  assert.equal(r.progress, 24);
  assert.deepEqual(
    r.packages.map((p) => p.weight),
    [40, 20, 20, 20],
  );
  assert.throws(() =>
    siblingShares([
      { id: 'a', progress_weight: 60 },
      { id: 'b', progress_weight: 60 },
    ]),
  );
  assert.throws(() => siblingShares([{ id: 'a', progress_weight: 80 }]));
});
test('hierarchical packages roll up without counting parents twice; duplicate stages are conservative', () => {
  const tree = [
      { id: 'a', code: 'A', project_id: 'one' },
      { id: 'b', code: 'B', project_id: 'one' },
      { id: 'c', code: 'C', parent_code: 'A', project_id: 'one' },
      { id: 'd', code: 'D', parent_code: 'A', project_id: 'one' },
    ],
    r = calculatePackageProgress('one', tree, [
      { project_id: 'one', cost_code_id: 'c', progress: 100 },
    ]);
  assert.equal(r.progress, 25);
  assert.equal(r.packages.find((p) => p.id === 'a').progress, 50);
  const dup = calculatePackageProgress('one', codes, [...stages, { ...stages[0], progress: 0 }]);
  assert.equal(dup.progress, 0);
  assert(dup.warnings.length);
});

test('a 6% main stage keeps its project share as its child packages are added and completed', () => {
  const project = { id: 'one', progress: 0, planned: 0 };
  const phase = {
    id: 'phase',
    project_id: 'one',
    progress: 0,
    project_share: 6,
    start_date: '2026-10-01',
    end_date: '2026-10-20',
  };
  const next = { ...phase, id: 'next', project_share: null };
  const asOf = '2026-10-30';
  const initial = calculateProjectProgress(project, [], [phase, next], asOf);
  assert.equal(initial.planned, 6);
  assert.equal(initial.timeline_stage_progress.unallocated, 94);
  const packageTree = [
    { ...codes[0] },
    { ...codes[1], parent_code: codes[0].code, progress_weight: 40 },
    { ...codes[2], parent_code: codes[0].code, progress_weight: 60 },
    codes[3],
  ];
  const scopedStages = [
    { ...phase, cost_code_id: 'p0' },
    { ...next, cost_code_id: 'p3' },
    { ...next, id: 'clearance', cost_code_id: 'p1', progress: 70 },
    { ...next, id: 'mobilization', cost_code_id: 'p2', progress: 0 },
  ];
  const result = calculateProjectProgress(project, packageTree, scopedStages, asOf);
  assert.equal(result.progress, 1.68);
  assert.deepEqual(result.timeline_stage_progress.stages[0], {
    id: 'phase',
    share: 6,
    progress: 28,
    planned: 100,
    contribution: 1.68,
    planned_contribution: 6,
  });
  assert.equal(
    result.work_package_progress.packages.find((pkg) => pkg.id === 'p1').project_share,
    2.4,
  );
  const done = scopedStages.map((stage) => ({ ...stage, progress: 100 }));
  assert.equal(calculateProjectProgress(project, packageTree, done, asOf).progress, 6);
  const opening = { ...project, opening_progress: { percent: 30, scope: 'remaining' } };
  assert.equal(calculateProjectProgress(opening, packageTree, scopedStages, asOf).progress, 31.68);
  assert.throws(
    () => validateTimelineAllocation(opening, packageTree, [{ ...phase, project_share: 71 }]),
    /70% available/,
  );
  assert.throws(
    () =>
      validateTimelineAllocation(
        project,
        packageTree,
        scopedStages.map((stage) =>
          stage.id === 'clearance' ? { ...stage, project_share: 5 } : stage,
        ),
      ),
    /Child packages/,
  );
});
