import { can, projectForUser } from './access.js';
import { calculatePackageProgress } from './package-progress.js';

export const overviewTables = [
  'projects',
  'daily_reports',
  'staff',
  'attendance',
  'materials',
  'equipment',
  'expenses',
  'tasks',
];

export function publicRecord(table, row, user) {
  if (table === 'projects') return projectForUser(user, row);
  const scrub = (value) => {
    if (Array.isArray(value)) return value.map(scrub);
    if (!value || typeof value !== 'object' || value instanceof Date) return value;
    return Object.fromEntries(
      Object.entries(value)
        .filter(
          ([key]) => !['file', 'password_hash', 'submission_hash', 'request_hash'].includes(key),
        )
        .map(([key, item]) => [key, scrub(item)]),
    );
  };
  const result = scrub(row);
  if (table === 'attendance' && !can(user, 'view:labour_pay')) delete result.daily_rate;
  return result;
}

export function canReadRegister(user, table) {
  const permissions = {
    daily_reports: ['create:daily_reports', 'approve:daily_reports'],
    tasks: ['create:tasks', 'comment:tasks'],
    attendance: ['view:labour', 'create:attendance'],
    staff: ['create:staff'],
    expenses: ['view:expenses'],
  };
  return !permissions[table] || permissions[table].some((permission) => can(user, permission));
}

export async function overviewData({
  records,
  scope,
  accountingScope = scope,
  user,
  include,
  siteResources,
  timelineService,
  taskService,
}) {
  const requested = include == null ? overviewTables : include.split(',');
  if (!requested.length || requested.some((table) => !overviewTables.includes(table)))
    throw Object.assign(Error('Unsupported overview register'), { status: 400 });
  const result = Object.fromEntries(overviewTables.map((table) => [table, []]));
  const allowed = (id) => !scope || scope.has(id);
  await Promise.all(
    [...new Set(requested)].map(async (table) => {
      if (!canReadRegister(user, table) || ['materials', 'equipment'].includes(table)) return;
      // Expense and task services supply extra state used by their existing workflows.
      const rows =
        table === 'expenses'
          ? await records.list(table, { scope: accountingScope })
          : table === 'tasks'
            ? await taskService.list(user, allowed, scope)
            : await records.list(table, {
                scope: table === 'projects' ? accountingScope : scope,
                includeUnassigned: ['director', 'hr'].includes(user.role),
              });
      result[table] = rows.map((row) => publicRecord(table, row, user));
    }),
  );
  if (requested.includes('materials') || requested.includes('equipment')) {
    const resources = await siteResources.data(user, allowed);
    for (const table of ['materials', 'equipment'])
      if (requested.includes(table)) result[table] = resources[table];
  }
  if (requested.includes('projects')) {
    const [codes, stages] = await Promise.all(
      ['cost_codes', 'project_milestones'].map((table) => records.list(table, { scope })),
    );
    result.projects = result.projects.map((project) => {
      const progress = calculatePackageProgress(
        project.id,
        codes,
        stages,
        new Intl.DateTimeFormat('en-CA', {
          timeZone: project.review_settings?.time_zone || 'Asia/Kathmandu',
        }).format(new Date()),
        project.review_settings?.holidays,
      );
      return progress
        ? {
            ...project,
            recorded_progress: project.progress,
            recorded_planned: project.planned,
            progress: progress.progress,
            planned: progress.planned,
            progress_source: 'work_packages',
            work_package_progress: progress,
          }
        : project;
    });
  }
  return result;
}
