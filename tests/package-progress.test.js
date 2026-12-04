import test from 'node:test';
import assert from 'node:assert/strict';
import { calculatePackageProgress, siblingShares } from '../package-progress.js';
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
