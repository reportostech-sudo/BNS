import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGanttModel, shiftDate } from '../public/gantt.js';

test('Gantt model positions current and baseline plans and flags dependency overlap', () => {
  const rows = [
    {
      id: 'a',
      title: 'Foundation',
      start_date: '2026-11-01',
      end_date: '2026-11-10',
      baseline_start: '2026-10-28',
      baseline_end: '2026-11-06',
      dependencies: [],
      progress: 60,
    },
    {
      id: 'b',
      title: 'Structure',
      start_date: '2026-11-10',
      end_date: '2026-11-20',
      dependencies: ['a'],
      progress: 0,
    },
  ];
  const model = buildGanttModel(rows, '2026-11-03');
  assert.equal(model.rows.length, 2);
  assert(model.rows[0].baselineLeft < model.rows[0].left);
  assert.equal(model.rows[1].dependencyConflict, true);
  assert(model.todayLeft > 0 && model.todayLeft < 100);
  assert(model.span >= 27);
});

test('date shifting is UTC-stable across month boundaries', () => {
  assert.equal(shiftDate('2026-11-30', 1), '2026-12-01');
  assert.equal(shiftDate('2026-03-01', -1), '2026-02-28');
  assert.throws(() => shiftDate('invalid', 1), /Invalid schedule shift/);
});
