const empty = () => ({
  timeline: [],
  resources: {
    materials: [],
    material_transactions: [],
    equipment: [],
    equipment_logs: [],
    can_view_cost: false,
  },
  controls: {
    cost_codes: [],
    boq_items: [],
    measurements: [],
    can_view_values: false,
    can_manage: false,
  },
  procurement: { requests: [], purchase_orders: [], goods_receipts: [], can_view_cost: false },
  safety: { records: [] },
  quality: { records: [] },
  packages: { packages: [], links: [], can_allocate: false },
  users: [],
  commerce: { parties: [], bills: [], payments: [], allocations: [] },
  labour: { workers: [], attendance: [], payments: [], can_view_pay: false },
});

export async function loadScreenData({ page, api, can, pageAllowed, director }) {
  const result = empty();
  const project = page === 'Projects',
    dashboard = page === 'Dashboard',
    approvals = page === 'Approvals';
  const requests = [];
  const load = (key, path, needed) => {
    if (needed)
      requests.push(
        api(path).then((value) => {
          result[key] = value;
        }),
      );
  };
  load(
    'timeline',
    'timeline',
    (project || dashboard || ['Daily progress', 'Finance', 'Tasks'].includes(page)) &&
      pageAllowed('Projects'),
  );
  load(
    'resources',
    'site-resources',
    project ||
      dashboard ||
      approvals ||
      ['Materials', 'Equipment', 'Procurement', 'Accounts'].includes(page),
  );
  load(
    'controls',
    'project-controls',
    (project || page === 'Project controls' || approvals) && pageAllowed('Project controls'),
  );
  load(
    'procurement',
    'procurement',
    (project ||
      dashboard ||
      approvals ||
      ['Procurement', 'Materials', 'Accounts'].includes(page)) &&
      pageAllowed('Procurement'),
  );
  load('safety', 'safety', (dashboard || project) && can('view:safety'));
  load('quality', 'quality', (dashboard || project) && can('view:quality'));
  load('packages', 'work-packages', project);
  load('users', 'users', director && ['Projects', 'Staff & teams', 'Settings'].includes(page));
  load('commerce', 'commerce', (project || page === 'Accounts') && can('view:commerce'));
  load(
    'labour',
    'labour',
    (project || dashboard || page === 'Labour & attendance') && can('view:labour'),
  );
  await Promise.all(requests);
  return result;
}

export function overviewIncludes(page) {
  if (['Dashboard', 'Projects', 'Approvals'].includes(page))
    return 'projects,daily_reports,staff,attendance,materials,equipment,expenses,tasks';
  const table = {
    'Daily progress': 'tasks',
    'Staff & teams': 'staff',
    'Labour & attendance': 'attendance',
    Accounts: 'expenses',
    Tasks: 'tasks',
  }[page];
  return 'projects' + (table ? ',' + table : '');
}
