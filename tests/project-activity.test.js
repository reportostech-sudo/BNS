import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
test('tasks page combines personal to-do and permitted team views', () => {
  const fn = source.slice(
    source.indexOf('function todoView('),
    source.indexOf('async function loadProjectActivity('),
  );
  const context = {
    session: { user: { id: 'u', name: 'Ram', email: 'ram@example.com' } },
    data: {
      tasks: [
        { id: 'mine', assignee: ' RAM ', status: 'To do', due_date: '2026-01-01' },
        { id: 'other', assignee: 'Sita', status: 'Done' },
      ],
    },
    todoScope: 'mine',
    taskStatusTab: 'ongoing',
    filter: '',
    search: '',
    today: () => '2026-10-28',
    date: String,
    uiCan: () => false,
    heading: (title) => title,
    filters: () => '',
    recordTable: (_, rows) => JSON.stringify(rows),
  };
  vm.createContext(context);
  vm.runInContext(fn, context);
  assert.match(context.todoView(), /mine/);
  assert.doesNotMatch(context.todoView(), /"id":"other"/);
  context.todoScope = 'all';
  assert.doesNotMatch(context.todoView(), /"id":"other"/);
  assert.match(context.todoView(), /Ongoing tasks/);
  assert.match(context.todoView(), /Completed tasks/);
  context.taskStatusTab = 'completed';
  assert.match(context.todoView(), /"id":"other"/);
  assert.doesNotMatch(context.todoView(), /"id":"mine"/);
  assert.match(context.todoView(), /^Tasks/);
});
test('project activity isolates project, respects finance permission and includes real task history', async () => {
  const fn = source.slice(
    source.indexOf('async function loadProjectActivity('),
    source.indexOf('function detail(id)'),
  );
  const results = { innerHTML: '' },
    select = { value: '' };
  const root = {
    isConnected: true,
    innerHTML: '',
    querySelector: (s) => (s === 'select' ? select : results),
    querySelectorAll: () => [],
  };
  const context = {
    document: { querySelector: () => root },
    resourceData: {
      material_transactions: [
        { id: 'a', project_id: 'p', transaction_date: '2026-10-01', type: 'Issue', quantity: 7 },
        { id: 'b', project_id: 'other', transaction_date: '2026-10-01', type: 'SECRET' },
      ],
    },
    procurementData: {},
    labourData: {},
    commerceData: {},
    timelineData: [],
    data: {
      tasks: [{ id: 'task', project_id: 'p', title: 'Concrete' }],
      expenses: [{ project_id: 'p', expense_date: '2026-10-01', description: 'PRIVATE COST' }],
    },
    uiCan: () => false,
    api: async () => ({
      history: [{ action: 'Completed', created_at: '2026-10-02T10:00:00Z', actor_name: 'Ram' }],
      messages: [{ body: 'Done today', created_at: '2026-10-02T09:00:00Z', author_name: 'Sita' }],
    }),
    esc: String,
    date: (x) => String(x).slice(0, 10),
    enhanceDataTables: () => {},
    session: {},
    branding: {},
    toast: () => {},
    Intl,
    viewTask: () => {},
    viewReport: () => {},
  };
  vm.createContext(context);
  vm.runInContext(fn, context);
  await context.loadProjectActivity('p');
  assert.match(results.innerHTML, /Completed · Concrete/);
  assert.match(results.innerHTML, /Done today/);
  assert.match(results.innerHTML, /Ram/);
  assert.doesNotMatch(results.innerHTML, /SECRET|PRIVATE COST/);
  await context.loadProjectActivity('p', '2026-10-03', '2026-10-04');
  assert.match(results.innerHTML, /No activity/);
});

test('activity buttons open the selected record after sorting and category filtering', async () => {
  const fn = source.slice(
    source.indexOf('async function loadProjectActivity('),
    source.indexOf('function detail(id)'),
  );
  const results = { innerHTML: '' },
    select = { value: '' };
  let buttons = [],
    shown = '';
  const root = {
    isConnected: true,
    innerHTML: '',
    querySelector: (selector) => (selector === 'select' ? select : results),
    querySelectorAll: () => {
      buttons = [...results.innerHTML.matchAll(/data-activity-id="([^"]*)"/g)].map(() => ({}));
      return buttons;
    },
  };
  const context = {
    document: { querySelector: () => root },
    resourceData: {
      material_transactions: [
        {
          id: 'same',
          project_id: 'p',
          transaction_date: '2026-10-01',
          type: 'Issue',
          quantity: 7,
          reference: '<stock>',
          private_path: 'SECRET',
        },
        { id: 'hidden', project_id: 'other', transaction_date: '2026-10-03', type: 'SECRET' },
      ],
    },
    procurementData: {
      requests: [
        {
          id: 'same',
          project_id: 'p',
          request_date: '2026-10-02',
          request_no: 'MR-42',
          purpose: 'Foundation',
        },
      ],
    },
    labourData: {},
    commerceData: {},
    timelineData: [],
    data: {},
    uiCan: () => true,
    pageAllowed: () => true,
    safetyData: {},
    qualityData: {},
    api: async () => ({}),
    esc: (value) => String(value).replaceAll('<', '&lt;').replaceAll('>', '&gt;'),
    date: (value) => String(value).slice(0, 10),
    enhanceDataTables: () => {},
    session: {},
    branding: {},
    toast: (message) => {
      throw Error(message);
    },
    pname: () => 'Project P',
    modal: (html) => {
      shown = html;
    },
    Intl,
  };
  vm.createContext(context);
  vm.runInContext(fn, context);
  await context.loadProjectActivity('p');
  assert.equal(buttons.length, 2);
  await buttons[0].onclick();
  assert.match(shown, /MR-42|Foundation/);
  assert.doesNotMatch(shown, /&lt;stock&gt;|SECRET/);
  select.value = 'Materials';
  select.onchange();
  assert.equal(buttons.length, 1);
  await buttons[0].onclick();
  assert.match(shown, /&lt;stock&gt;/);
  assert.doesNotMatch(shown, /MR-42|SECRET/);
});

test('activity routes task/report details and exact document revisions and rechecks access', async () => {
  const fn = source.slice(
    source.indexOf('async function openProjectActivityEntry('),
    source.indexOf('function detail(id)'),
  );
  const opened = [];
  const context = {
    pendingSearchDocument: null,
    uiCan: (permission) => permission === 'view:documents',
    viewTask: (id) => opened.push(['task', id]),
    viewReport: (id) => opened.push(['report', id]),
    openProjectWorkspace: (...args) => opened.push(args),
  };
  vm.createContext(context);
  vm.runInContext(fn, context);
  const record = { project_id: 'p', activity_version_id: 'revision-1' };
  for (const kind of ['task', 'report', 'document'])
    await context.openProjectActivityEntry({ kind, id: 'r', record }, 'p');
  assert.deepEqual(opened, [
    ['task', 'r'],
    ['report', 'r'],
    ['p', 'Documents'],
  ]);
  assert.equal(context.pendingSearchDocument.versionId, 'revision-1');
  await assert.rejects(
    context.openProjectActivityEntry({ kind: 'task', id: 'r', record }, 'other'),
    /unavailable/,
  );
  await assert.rejects(
    context.openProjectActivityEntry(
      { kind: 'record', record, permission: 'view:labour_pay' },
      'p',
    ),
    /access/,
  );
  context.uiCan = () => false;
  await assert.rejects(
    context.openProjectActivityEntry({ kind: 'document', record }, 'p'),
    /access/,
  );
});
