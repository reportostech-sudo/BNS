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
  const html = ctx.scheduleControlHtml('p');
  assert.match(html, /2026-10-29 to 2026-11-11/);
  assert.match(html, /Overdue clearance/);
  assert.match(html, /Upcoming foundation/);
  assert.match(html, /Waiting: Overdue clearance/);
  assert.match(html, /Future blocked stage/);
  assert.doesNotMatch(html, /SECRET|Completed stage/);
});
test('timeline cards show the linked package without revealing packages from other projects', () => {
  const ctx = {
    stageCalendars,
    stageDayCount,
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
        { id: 'other', project_id: 'q', code: 'SECRET', name: 'Private package' },
      ],
    },
    project: () => ({ start_date: '2026-10-29', end_date: '2026-12-31' }),
    today: () => '2026-10-29',
    date: (v) => String(v || '').slice(0, 10),
    esc: (v) => String(v ?? ''),
    badge: String,
    uiCan: () => false,
    data: { expenses: [], daily_reports: [] },
    scheduleControlHtml: () => '',
    projectGanttHtml: () => '',
  };
  ctx.timelineData[0].cost_code_id = 'c';
  vm.createContext(ctx);
  vm.runInContext(
    source.slice(
      source.indexOf('function projectTimelineHtml('),
      source.indexOf('function bindProjectTimeline('),
    ),
    ctx,
  );
  const html = ctx.projectTimelineHtml('p');
  assert.match(html, /WP-0001 · Foundation/);
  assert.doesNotMatch(html, /SECRET|Private package/);
  ctx.timelineData[0].cost_code_id = null;
  assert.match(ctx.projectTimelineHtml('p'), /General project stage/);
  ctx.timelineData[0].progress = 100;
  const done = ctx.projectTimelineHtml('p');
  assert.match(done, /100% completed/);
  assert.match(done, /<details class="completed-stage">/);
  assert.doesNotMatch(done, /<details class="completed-stage" open/);
  ctx.timelineData[0].progress = 50;
  assert.doesNotMatch(ctx.projectTimelineHtml('p'), /completed-stage-title/);
});
test('daily report shortcut prepares an editable stage-linked draft without submitting', async () => {
  const fields = Object.fromEntries(
    ['project_id', 'milestone_id', 'activity', 'notes'].map((k) => [
      k,
      { value: '', dispatchEvent() {} },
    ]),
  );
  let created = '';
  const calls = [];
  const ctx = {
    timelineData: [
      {
        id: 's',
        project_id: 'p',
        title: 'Foundation',
        progress: 20,
        start_date: '2026-11-01',
        end_date: '2026-11-02',
        start_time: '08:00',
        end_time: '17:00',
      },
    ],
    api: async (path, method) => {
      calls.push({ path, method });
      return {
        messages: [
          {
            created_at: '2026-11-01T05:00:00Z',
            actor_name: 'Supervisor',
            message: 'Delivery confirmed',
          },
        ],
      };
    },
    create: (type) => (created = type),
    $: () => ({ elements: fields }),
    Event: class {
      constructor(type) {
        this.type = type;
      }
    },
    date: (v) => String(v || '').slice(0, 10),
    today: () => '2026-11-01',
    toast() {},
  };
  vm.createContext(ctx);
  vm.runInContext(
    source.slice(
      source.indexOf('async function createStageReport('),
      source.indexOf('async function searchNavigate('),
    ),
    ctx,
  );
  await ctx.createStageReport('s');
  assert.equal(created, 'daily_reports');
  assert.equal(fields.project_id.value, 'p');
  assert.equal(fields.milestone_id.value, 's');
  assert.equal(fields.activity.value, 'Foundation');
  assert.match(fields.notes.value, /Supervisor: Delivery confirmed/);
  assert(calls.every((c) => !c.method));
});
