import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { formatQuantity } from '../public/ui-utils.js';
import { projectOpeningSummary } from '../public/project-opening-ui.js';
import { siteResourcesView } from '../public/site-resources-ui.js';
const source = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8')
  .split('function openProjectWorkspace(')[1]
  .split('\nfunction setupExpenseMilestone(')[0];
function render(section, permissions = [], from = '', to = '') {
  let html = '';
  const host = {
    querySelector: () => null,
    querySelectorAll: () => [],
    set innerHTML(value) {
      html = value;
    },
    get innerHTML() {
      return html;
    },
  };
  const p = {
    id: 'one',
    name: 'Target Project',
    code: 'P1',
    type: 'Road',
    location: 'Site A',
    district: 'A',
    province: 'B',
    status: 'On track',
    progress: 40,
    planned: 50,
    budget: 987654321,
    spent: 777777,
    start_date: '2026-01-01',
    end_date: '2027-01-01',
  };
  const record = {
    project_id: 'one',
    id: 'record',
    name: 'Target Record',
    title: 'Target task',
    activity: 'Target activity',
    assignee: 'Engineer',
    description: 'Target description',
    due_date: '2026-10-23',
    status: 'Approved',
    report_date: '2026-10-23',
    quantity: 10,
    unit: 'm',
    workers: 2,
    weather: 'Clear',
    role: 'Engineer',
    employment: 'Full time',
    hours: 8,
    stock: 12,
    minimum: 5,
    registration: 'EQ1',
    expense_date: '2026-10-23',
    amount: 123,
  };
  const data = Object.fromEntries(
    ['daily_reports', 'tasks', 'staff', 'equipment', 'materials', 'attendance', 'expenses'].map(
      (k) => [
        k,
        [
          { ...record },
          {
            ...record,
            project_id: 'other',
            name: 'OTHER_SECRET',
            title: 'OTHER_SECRET',
            activity: 'OTHER_SECRET',
            description: 'OTHER_SECRET',
          },
        ],
      ],
    ),
  );
  const ctx = {
    formatQuantity,
    projectOpeningSummary,
    today: () => '2026-10-28',
    safetyData: { records: [] },
    qualityData: { records: [] },
    procurementData: { requests: [] },
    projectStageSummaryHtml: () => '<section>Stage summary</section>',
    workPackageData: { packages: [], links: [], can_allocate: true },
    controlsData: { boq_items: [], measurements: [] },
    projectTimelineHtml: () => '<div>Timeline fixture</div>',
    bindProjectTimeline: () => {},
    bindWorkPackages() {},
    bindWorkerDetails() {},
    branding: { company_name: 'Test company' },
    page: 'Projects',
    projectDashboardState: null,
    projectMaterialSections: new Map(),
    siteResourcesView,
    bindSiteResources() {},
    api() {},
    projectListOnly: false,
    search: '',
    filter: '',
    pageAllowed: () => true,
    close() {},
    enhanceDataTables() {},
    location: { hash: '#project/one' },
    history: { pushState() {}, replaceState() {} },
    resourceData: {
      materials: data.materials,
      material_transactions: [],
      equipment: [],
      equipment_logs: [],
      equipment_fuel_requests: [],
      equipment_maintenance_requests: [],
    },
    data,
    labourData: {
      workers: [{ ...record, trade: 'Mason', code: 'W1', active: true, daily_rate: 234 }],
      attendance: [
        {
          ...record,
          worker_id: 'record',
          work_date: '2026-10-23',
          attendance_status: 'Present',
          work_status: 'Working',
          earned: 234,
          overtime_hours: 2,
          status: 'Recorded',
        },
      ],
      payments: [],
      can_view_pay: true,
    },
    commerceData: { bills: [], payments: [], parties: [] },
    session: { user: { role: 'project_manager' } },
    teamUsers: [],
    project: () => p,
    uiCan: (k) => permissions.includes(k),
    esc: (v) => String(v ?? '').replaceAll('<', '&lt;'),
    date: (v) => String(v || '').slice(0, 10),
    money: (v) => 'NPR ' + v,
    badge: (v) => String(v),
    modal: (v) => (html = v),
    toast: () => {},
    document: {
      querySelector: (selector) =>
        selector === '#project-dashboard-host' ? host : { classList: { add() {} } },
      querySelectorAll: () => [],
    },
    $: () => ({}),
    viewReport() {},
    viewTask() {},
    refresh() {},
    id: 'one',
    section,
    from,
    to,
  };
  vm.runInNewContext(
    'function openProjectWorkspace(' + source + '\nopenProjectWorkspace(id,section,from,to)',
    ctx,
  );
  return html;
}
test('project workspace displays related records and excludes other projects', () => {
  for (const section of [
    'Overview',
    'Progress & reports',
    'Tasks',
    'Staff & time',
    'Labour',
    'Materials',
    'Equipment',
    'Expenses & accounts',
  ]) {
    const html = render(section, [
      'view:labour',
      'view:labour_pay',
      'view:expenses',
      'view:commerce',
      'view:project_values',
    ]);
    assert(!html.includes('OTHER_SECRET'), section);
    assert(html.includes('Target'), section);
  }
  assert(render('Progress & reports').includes('10 percentage points behind'));
  assert(render('Equipment').includes('EQ1'));
  assert(render('Labour', ['view:labour']).includes('Working'));
  assert(render('Materials').includes('Target Record'));
});
test('project workspace respects independent contract, expense and wage permissions', () => {
  const hidden = render('Overview');
  assert(!hidden.includes('987654321'));
  assert(
    hidden.includes('777777'),
    'recorded expenditure remains independent when supplied by server',
  );
  assert(!hidden.includes('Expenses &amp; accounts'));
  assert(render('Overview', ['view:project_values']).includes('987654321'));
  const labour = render('Labour', ['view:labour']);
  assert(!labour.includes('NPR 234'));
  assert(!labour.includes('Daily rate'));
  assert(render('Labour', ['view:labour', 'view:labour_pay']).includes('NPR 234'));
});
test('date range filters activity but retains assigned registers', () => {
  const filtered = render('Progress & reports', [], '2026-11-01', '2026-11-30');
  assert(!filtered.includes('Target activity'));
  assert(filtered.includes('No records for this project in this date range'));
  assert(render('Equipment', [], '2026-11-01', '2026-11-30').includes('EQ1'));
});
test('individual project is a full dashboard page with navigation and collapsible reporting period', () => {
  const html = render('Overview');
  assert(html.includes('project-dashboard-page'));
  assert(html.includes('id="back-projects"'));
  assert(html.includes('class="project-report-period"'));
  assert(html.includes('data-project-section="Progress & reports"'));
  assert(!html.includes('data-close'));
});

test('project worker names link to individual worker details', () => {
  assert.match(render('Labour', ['view:labour']), /data-worker-detail="record"/);
});

test('legacy work package links open Timeline and work packages have no project tab', () => {
  assert.match(render('Work packages'), /Timeline fixture/);
  const html = render('Overview');
  const buttons = [...html.matchAll(/data-project-section="([^"]+)"/g)].map((match) => match[1]);
  const options = [...html.matchAll(/<option value="([^"]+)"/g)].map((match) => match[1]);
  for (const sections of [buttons, options]) {
    assert.notEqual(sections.indexOf('Timeline'), -1);
    assert.equal(sections.indexOf('Work packages'), -1);
  }
});
