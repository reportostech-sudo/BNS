import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeProjects, createPortfolio } from '../portfolio.js';
import { regionSettings } from '../portfolio-planning.js';
import { stageDayCount, stageFinish } from '../public/stage-calendar.js';

test('portfolio schedule variance and next milestone use the project schedule and preserve missing evidence', () => {
  const rows = summarizeProjects(
    [{ id: 'p', progress: 35 }, { id: 'q' }],
    [],
    [
      {
        id: 'old',
        project_id: 'p',
        progress: 100,
        end_date: '2026-10-01',
        baseline_end: '2026-09-28',
      },
      {
        id: 'next',
        project_id: 'p',
        progress: 40,
        end_date: '2026-10-12',
        baseline_end: '2026-10-10',
      },
    ],
    [{ project_id: 'p', report_date: '2026-10-02' }],
  );
  assert.equal(rows[0].next.id, 'next');
  assert.equal(rows[0].slip, 2);
  assert.equal(rows[0].progress, 35);
  assert.equal(rows[1].slip, null);
  assert.equal(rows[1].last_report, null);
});

test('configured project holidays and weekly rest days apply to both planned finish and progress', () => {
  const holidays = ['2026-12-07'];
  assert.equal(stageFinish('2026-12-04', 2, 'sat_sun', holidays), '2026-12-08');
  assert.equal(stageDayCount('2026-12-04', '2026-12-08', 'sat_sun', holidays), 2);
  assert.throws(() => stageFinish('2026-12-07', 1, 'all', holidays));
  assert.throws(() => regionSettings({ currency: 'USD', exchange_rate: 0.007 }));
  assert.throws(() => regionSettings({ time_zone: 'fake/time' }));
  assert.equal(regionSettings({}).currency, 'NPR');
});

test('scoped portfolio readers get no financial data or report dates without the associated permission', async () => {
  const user = { id: 'u', role: 'engineer', permissions: ['comment:stages'] },
    scope = new Set(['p']);
  const records = {
    list: async (table, opts) => {
      assert.equal(opts.scope, scope);
      assert.notEqual(table, 'daily_reports');
      return table === 'projects' ? [{ id: 'p', budget: 500, spent: 100 }] : [];
    },
  };
  const service = createPortfolio({ records, attention: async () => [] });
  const result = await service({ method: 'GET', user, scope });
  assert.equal(result.edit, false);
  assert.equal(result.financial, false);
  assert.equal(result.rows[0].last_report, null);
  assert.ok(!('budget' in result.rows[0]));
});
