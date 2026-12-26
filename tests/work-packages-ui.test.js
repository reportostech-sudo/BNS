import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { formatQuantity } from '../public/ui-utils.js';
const source = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
test('work packages show linked BOQ quantities and unallocated records without exposing other projects', () => {
  const ctx = {
    formatQuantity,
    data: {
      tasks: [
        { id: 't', project_id: 'p', title: 'Foundation task', status: 'To do' },
        { id: 'o', project_id: 'q', title: 'OTHER SECRET' },
      ],
      expenses: [{ id: 'e', project_id: 'p', amount: 900, description: 'PRIVATE EXPENSE' }],
    },
    resourceData: {},
    procurementData: {},
    workPackageData: {
      packages: [
        { id: 'c', project_id: 'p', code: '01', name: 'Foundation' },
        { id: 'd', project_id: 'p', code: '02', name: 'OTHER STAGE' },
      ],
      links: [],
      can_allocate: false,
    },
    controlsData: {
      boq_items: [
        {
          id: 'i',
          project_id: 'p',
          cost_code_id: 'c',
          item_no: '1',
          description: 'Concrete',
          revised_quantity: 10,
          unit: 'm3',
        },
      ],
      measurements: [
        { id: 'm', project_id: 'p', boq_item_id: 'i', status: 'Approved', quantity: 5 },
      ],
    },
    uiCan: (key) => key === 'comment:tasks',
    esc: String,
    date: (x) => String(x || '').slice(0, 10),
    badge: String,
    money: String,
  };
  vm.createContext(ctx);
  vm.runInContext(
    source.slice(
      source.indexOf('function packageRecords('),
      source.indexOf('function bindWorkPackages('),
    ),
    ctx,
  );
  const html = ctx.workPackagesHtml('p', new Set(['c']));
  assert.match(html, /50.0%/);
  assert.match(html, /Foundation task/);
  assert.match(html, /Unallocated site records · 1/);
  assert.doesNotMatch(html, /OTHER SECRET|PRIVATE EXPENSE|OTHER STAGE/);
});
test('attention displays the scoped server summary and filters inaccessible targets', () => {
  const ctx = {
    attentionItems: [
      {
        title: 'Overdue task: Late task',
        detail: 'Site',
        target: 'Tasks',
        kind: 'task',
        id: 't',
        reviewer: 'Ram',
        overdue: true,
      },
      { title: 'Low stock: Cement', detail: '2 bags', target: 'Materials', kind: 'stock', id: 'm' },
    ],
    pageAllowed: () => true,
    esc: String,
  };
  vm.createContext(ctx);
  const start = source.indexOf('function attentionRequiredHtml('),
    end = source.indexOf('\nfunction ', start + 1);
  vm.runInContext(source.slice(start, end), ctx);
  const html = ctx.attentionRequiredHtml();
  assert.match(html, /Late task/);
  assert.match(html, /Cement/);
  assert.match(html, /Ram/);
  ctx.pageAllowed = () => false;
  assert.doesNotMatch(ctx.attentionRequiredHtml(), /Late task|Cement/);
});
