import {
  stagePackageModel,
  packageRowsByStatus,
  percent as sharePercent,
} from '../public/stage-packages.js';
import { stageCalendars, stageDayCount } from '../public/stage-calendar.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
test('two-week look-ahead includes overdue work and near-term stages, plus all blockers', () => {
  const ctx = {
    today: () => '2026-10-29',
    date: (v) => String(v || '').slice(0, 10),
    esc: (v) => String(v ?? ''),
    sharePercent,
    timelineData: [
      {
        id: 'a',
        project_id: 'p',
        title: 'Overdue clearance',
        start_date: '2026-10-01',
        end_date: '2026-10-20',
        progress: 50,
      },
      {
        id: 'b',
        project_id: 'p',
        title: 'Upcoming foundation',
        start_date: '2026-11-01',
        end_date: '2026-11-10',
        progress: 0,
        dependencies: ['a'],
      },
      {
        id: 'c',
        project_id: 'p',
        title: 'Future blocked stage',
        start_date: '2026-12-01',
        end_date: '2026-12-10',
        progress: 0,
        blocker_reason: 'Drawing missing',
        blocker_owner: 'Engineer',
        blocker_due: '2026-11-01',
      },
      {
        id: 'd',
        project_id: 'other',
        title: 'SECRET',
        start_date: '2026-10-01',
        end_date: '2026-10-20',
        progress: 0,
      },
      {
        id: 'e',
        project_id: 'p',
        title: 'Completed stage',
        start_date: '2026-10-01',
        end_date: '2026-10-10',
        progress: 100,
      },
    ],
  };
  vm.createContext(ctx);
  vm.runInContext(
    source.slice(
      source.lastIndexOf('function scheduleControlHtml('),
      source.indexOf('async function searchNavigate('),
    ),
    ctx,
  );
  const stages = ctx.timelineData
    .filter((stage) => stage.project_id === 'p')
    .map((stage) => ({
      ...stage,
      depth: 0,
      displayProgress: stage.progress,
    }));
  const parent = stages.find((stage) => stage.id === 'e');
  const firstChild = {
    id: 'pkg',
    project_id: 'p',
    title: 'Install fencing',
    depth: 1,
    progress: 20,
    displayProgress: 20,
    start_date: '2026-10-10',
    end_date: '2026-10-15',
  };
  const html = ctx.scheduleControlHtml(stages, {
    parentStage: () => null,
    progressFor: () => null,
  });
  assert.match(html, /2026-10-29 to 2026-11-11/);
  assert.match(html, /Overdue clearance/);
  assert.match(html, /Upcoming foundation/);
  assert.match(html, /Waiting: Overdue clearance/);
  assert.match(html, /Future blocked stage/);
  assert.doesNotMatch(html, /SECRET|Completed stage/);

  parent.project_share = 3;
  const grouped = ctx.scheduleControlHtml([...stages, firstChild], {
    parentStage: (stage) => (stage.id === firstChild.id ? parent : null),
    progressFor: () => ({ weight: 25 }),
    packageFor: (stage) =>
      stage.id === firstChild.id ? { parent_code: 'stage-code' } : { code: 'stage-code' },
  });
  assert(grouped.indexOf('Completed stage') < grouped.indexOf('Install fencing'));
  assert.match(grouped, /3% of the whole project/);
  assert.match(grouped, /25% of this stage/);
  assert.match(grouped, /20% package complete/);
  assert.match(grouped, /Under Completed stage/);
});
test('timeline cards show packages under their main stage without exposing other projects', () => {
  const ctx = {
    stageCalendars,
    stageDayCount,
    stagePackageModel,
    packageRowsByStatus,
    sharePercent,
    timelineData: [
      {
        id: 'm',
        project_id: 'p',
        title: 'Footings',
        start_date: '2026-10-29',
        end_date: '2026-11-20',
        progress: 0,
        weight: 1,
        notes: '',
        history: [],
      },
    ],
    workPackageData: {
      packages: [
        { id: 'c', project_id: 'p', code: 'WP-0001', name: 'Foundation' },
        {
          id: 'child',
          project_id: 'p',
          code: 'WP-0002',
          name: 'Footing excavation',
          parent_code: 'WP-0001',
        },
        {
          id: 'other',
          project_id: 'q',
          code: 'SECRET',
          name: 'Private package',
          parent_code: 'WP-0001',
        },
      ],
    },
    project: () => ({ id: 'p', start_date: '2026-10-29', end_date: '2026-12-31' }),
    today: () => '2026-10-29',
    date: (v) => String(v || '').slice(0, 10),
    esc: (v) => String(v ?? ''),
    badge: String,
    uiCan: () => false,
    data: { expenses: [], daily_reports: [] },
    scheduleControlHtml: () => '',
    projectGanttHtml: () => '',
    timelineSharePlan: () => '',
    workPackagesHtml: () => '',
  };
  ctx.timelineData[0].cost_code_id = 'c';
  vm.createContext(ctx);
  vm.runInContext(
    source.slice(
      source.indexOf('function timelineStagePackages('),
      source.indexOf('function bindProjectTimeline('),
    ),
    ctx,
  );
  const html = ctx.projectTimelineHtml('p');
  assert.match(html, /Work packages for Footings/);
  assert.match(html, /Footing excavation/);
  assert.doesNotMatch(html, /SECRET|Private package/);
  ctx.timelineData[0].cost_code_id = null;
  assert.match(ctx.projectTimelineHtml('p'), /No open work packages/);
  ctx.timelineData[0].progress = 100;
  const done = ctx.projectTimelineHtml('p');
  assert.match(done, /100% completed/);
  assert.match(done, /<details class="completed-stage">/);
  assert.doesNotMatch(done, /<details class="completed-stage" open/);
  ctx.timelineData[0].progress = 50;
  assert.doesNotMatch(ctx.projectTimelineHtml('p'), /completed-stage-title/);
});
test('daily report shortcut opens the Daily Site Report for the selected stage', () => {
  let entry;
  const ctx = {
    timelineData: [{ id: 's', project_id: 'p', title: 'Foundation' }],
    openDailySiteReport: (options) => (entry = options),
  };
  vm.createContext(ctx);
  vm.runInContext(
    source.slice(
      source.indexOf('function createStageReport('),
      source.indexOf('const materialNotificationSections'),
    ),
    ctx,
  );
  ctx.createStageReport('s');
  assert.equal(entry.projectId, 'p');
  assert.equal(entry.stage.id, 's');
  assert.equal(entry.stage.title, 'Foundation');
});
