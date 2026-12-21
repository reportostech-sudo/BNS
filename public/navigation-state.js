const routes = {
  Dashboard: 'dashboard',
  Projects: 'projects',
  'Daily progress': 'daily-progress',
  Tasks: 'todo',
  Approvals: 'approvals',
  'Site advances': 'site-advances',
  'Labour & attendance': 'labour',
  Materials: 'materials',
  Equipment: 'equipment',
  'Vehicle monitoring': 'vehicle-monitoring',
  Procurement: 'procurement',
  'Purchase orders': 'procurement/po',
  'Goods receipts': 'procurement/receipt',
  'Quality & inspections': 'quality',
  'Safety & risks': 'safety',
  'Site report builder': 'site-report-builder',
  'RFIs & submittals': 'correspondence',
  'Project controls': 'controls',
  Accounts: 'accounts',
  Finance: 'finance',
  'Cash forecasting': 'cash-forecasting',
  'Staff & teams': 'staff',
  'AI Assistant': 'ai-assistant',
  Settings: 'settings',
  Profile: 'profile',
};

export function pageRoute(page) {
  return '#' + (routes[page] || routes.Dashboard);
}

export function readNavigationRoute(hash = '') {
  const fallback = { page: 'Dashboard', project: null };
  if (hash.startsWith('#project/')) {
    try {
      const [encodedId, parameters = ''] = hash.slice(9).split('?');
      const id = decodeURIComponent(encodedId);
      if (!id) return fallback;
      const query = new URLSearchParams(parameters);
      return {
        page: 'Projects',
        project: {
          id,
          selected: query.get('section') || 'Overview',
          from: query.get('from') || '',
          to: query.get('to') || '',
        },
      };
    } catch {
      return fallback;
    }
  }
  return {
    page: Object.keys(routes).find((page) => pageRoute(page) === hash) || 'Dashboard',
    project: null,
  };
}
