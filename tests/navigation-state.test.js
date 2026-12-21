import test from 'node:test';
import assert from 'node:assert/strict';
import { pageRoute, readNavigationRoute } from '../public/navigation-state.js';

test('every workspace page round-trips through a reloadable route', () => {
  for (const page of [
    'Dashboard',
    'Projects',
    'Daily progress',
    'Tasks',
    'Approvals',
    'Site advances',
    'Labour & attendance',
    'Materials',
    'Equipment',
    'Vehicle monitoring',
    'Procurement',
    'Purchase orders',
    'Goods receipts',
    'Quality & inspections',
    'Safety & risks',
    'Site report builder',
    'RFIs & submittals',
    'Project controls',
    'Accounts',
    'Finance',
    'Cash forecasting',
    'Staff & teams',
    'AI Assistant',
    'Settings',
    'Profile',
  ])
    assert.deepEqual(readNavigationRoute(pageRoute(page)), { page, project: null });
});

test('procurement shortcuts have separate PO and receipt routes', () => {
  assert.equal(pageRoute('Procurement'), '#procurement');
  assert.equal(pageRoute('Purchase orders'), '#procurement/po');
  assert.equal(pageRoute('Goods receipts'), '#procurement/receipt');
});

test('project routes retain project, nested section and period', () => {
  assert.deepEqual(
    readNavigationRoute(
      '#project/project%20one?section=Stage%3Ast1%3AReports&from=2026-11-01&to=2026-11-30',
    ),
    {
      page: 'Projects',
      project: {
        id: 'project one',
        selected: 'Stage:st1:Reports',
        from: '2026-11-01',
        to: '2026-11-30',
      },
    },
  );
  assert.equal(readNavigationRoute('#project/p').project.selected, 'Overview');
});

test('unknown and malformed routes fall back without breaking startup', () => {
  for (const hash of ['', '#unknown', '#project/', '#project/%broken']) {
    assert.deepEqual(readNavigationRoute(hash), { page: 'Dashboard', project: null });
  }
  assert.equal(pageRoute('unknown'), '#dashboard');
  assert.equal(readNavigationRoute('#todo').page, 'Tasks');
  assert.equal(readNavigationRoute('#labour').page, 'Labour & attendance');
});
