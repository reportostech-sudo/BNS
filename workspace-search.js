import { can, canMonitorSiteAdvances, isHeadOfficeAccountant } from './access.js';

const fail = (message) => {
  throw Object.assign(Error(message), { status: 400 });
};
const any = (user, ...permissions) => permissions.some((permission) => can(user, permission));
const fieldUser = (user) => ['driver', 'equipment_operator'].includes(user.role);
const projectAccess = (user) =>
  any(
    user,
    'comment:stages',
    'view:documents',
    'create:projects',
    'manage:timeline',
    'manage:boq',
    'view:project_values',
  ) ||
  (can(user, 'view:commerce') && can(user, 'view:expenses'));
const sources = [
  {
    type: 'projects',
    label: 'Projects',
    table: 'projects',
    title: 'name',
    fields: ['name', 'code', 'district', 'location'],
    detail: ['code', 'status'],
    enabled: projectAccess,
  },
  {
    type: 'tasks',
    label: 'Tasks',
    table: 'tasks',
    title: 'title',
    fields: ['title', 'description', 'assignee'],
    detail: ['assignee', 'status'],
    enabled: (user) => any(user, 'create:tasks', 'comment:tasks'),
  },
  {
    type: 'reports',
    label: 'Daily reports',
    table: 'daily_reports',
    title: 'activity',
    fields: ['activity', 'notes'],
    detail: ['status', 'report_date'],
    enabled: (user) => any(user, 'create:daily_reports', 'approve:daily_reports'),
  },
  {
    type: 'workers',
    label: 'Workers',
    table: 'labour_workers',
    title: 'name',
    fields: ['name', 'code', 'trade'],
    detail: ['code', 'trade'],
    enabled: (user) => can(user, 'view:labour'),
  },
  {
    type: 'equipment',
    label: 'Equipment',
    table: 'equipment',
    title: 'name',
    fields: ['name', 'registration', 'make_model', 'operator_name'],
    detail: ['registration', 'status'],
    enabled: (user) =>
      any(user, 'create:equipment', 'submit:equipment_logs', 'approve:equipment_logs'),
  },
  {
    type: 'documents',
    label: 'Documents',
    table: 'project_documents',
    title: 'title',
    fields: ['title', 'reference', 'description', 'category'],
    detail: ['reference', 'category'],
    enabled: (user) => can(user, 'view:documents'),
  },
  {
    type: 'bills',
    label: 'Bills',
    table: 'bills',
    title: 'number',
    fields: ['number'],
    detail: ['type', 'status'],
    enabled: (user) => can(user, 'view:commerce'),
  },
  {
    type: 'materials',
    label: 'Materials',
    table: 'materials',
    title: 'name',
    fields: ['name', 'category', 'specification', 'store_location'],
    detail: ['unit', 'store_location'],
    enabled: (user) =>
      !fieldUser(user) &&
      any(
        user,
        'create:materials',
        'receive:goods',
        'record:material_use',
        'manage:material_use',
        'request:stock_use',
        'issue:stock_use',
        'create:procurement',
        'verify:procurement',
        'approve:procurement',
        'issue:purchase_orders',
      ),
  },
  {
    type: 'expenses',
    label: 'Expenses',
    table: 'expenses',
    title: 'description',
    fields: ['description', 'category', 'payment_recipient', 'payment_reference'],
    detail: ['category', 'status'],
    enabled: (user) => can(user, 'view:expenses'),
  },
  {
    type: 'site-advances',
    label: 'Site advances',
    table: `(
      SELECT a.id,a.project_id,a.manager_id,a.reviewer_id,a.disbursement_reference AS title,
        '' AS description, '' AS payee, 'Disbursement' AS record_kind, u.name AS manager_name
      FROM site_advances a JOIN users u ON u.id=a.manager_id
      UNION ALL
      SELECT c.id,a.project_id,a.manager_id,a.reviewer_id,c.bill_reference,c.description,c.payee,
        'Expenditure bill',u.name
      FROM site_advance_claims c JOIN site_advances a ON a.id=c.advance_id
      JOIN users u ON u.id=a.manager_id
    )`,
    title: 'title',
    fields: ['title', 'description', 'payee', 'manager_name'],
    detail: ['record_kind', 'payee', 'manager_name'],
    enabled: (user) =>
      user.role === 'project_manager' ||
      canMonitorSiteAdvances(user) ||
      can(user, 'approve:site_advances'),
  },
];
const escapeLike = (value) => value.replace(/[\\%_]/g, '\\$&');
const score = (title, query) =>
  title.toLowerCase() === query ? 0 : title.toLowerCase().startsWith(query) ? 1 : 2;

const accountingTypes = ['bills', 'expenses', 'site-advances'];
function advanceRows(memory) {
  const advances = new Map(
    (memory.site_advances || []).map((row) => [
      row.id,
      { ...row, manager_name: memory.users?.find((user) => user.id === row.manager_id)?.name },
    ]),
  );
  return [
    ...Array.from(advances.values(), (advance) => ({
      ...advance,
      title: advance.disbursement_reference,
      record_kind: 'Disbursement',
    })),
    ...(memory.site_advance_claims || [])
      .filter((claim) => advances.has(claim.advance_id))
      .map((claim) => ({
        ...advances.get(claim.advance_id),
        id: claim.id,
        title: claim.bill_reference,
        description: claim.description,
        payee: claim.payee,
        record_kind: 'Expenditure bill',
      })),
  ];
}

export function createWorkspaceSearch({ pool, memory, labour }) {
  return async ({
    user,
    scope,
    q = '',
    type = 'all',
    projectId = '',
    limit = 30,
    includeFilters = false,
  }) => {
    if (typeof q !== 'string' || q.length > 100) fail('Search must be 100 characters or fewer.');
    q = q.trim();
    limit = Number(limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) fail('Search limit must be 1–50.');
    const available = sources.filter((source) => source.enabled(user));
    if (type !== 'all' && !sources.some((source) => source.type === type))
      fail('Unknown search category.');
    if (
      projectId &&
      projectId !== 'head-office' &&
      pool &&
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(projectId)
    )
      fail('Choose a valid project.');
    const response = {
      query: q,
      types: available.map(({ type, label }) => ({ id: type, label })),
      results: [],
      has_more: false,
    };
    if (q.length < 2 || includeFilters) {
      const projectScope =
        isHeadOfficeAccountant(user) &&
        available.some((source) => accountingTypes.includes(source.type))
          ? null
          : scope;
      response.projects = pool
        ? (
            await pool.query(
              'SELECT id,name FROM projects WHERE ($1::uuid[] IS NULL OR id=ANY($1)) ORDER BY name',
              [projectScope ? [...projectScope] : null],
            )
          ).rows
        : (memory.projects || [])
            .filter((project) => !projectScope || projectScope.has(project.id))
            .map(({ id, name }) => ({ id, name }));
      if (!projectScope && available.some((source) => ['bills', 'expenses'].includes(source.type)))
        response.projects.push({ id: 'head-office', name: 'Head Office' });
    }
    if (q.length < 2) return response;
    const results = await Promise.all(
      available
        .filter((source) => type === 'all' || type === source.type)
        .map(async (source) => {
          let rows;
          const isAdvance = source.type === 'site-advances';
          const accounting = accountingTypes.includes(source.type);
          const effectiveScope = accounting && isHeadOfficeAccountant(user) ? null : scope;
          const matchingProject = accounting && source.type !== 'site-advances';
          const officeOnly = projectId === 'head-office';
          if (officeOnly && !matchingProject) return [];
          if (pool) {
            const params = [],
              bind = (value) => '$' + params.push(value);
            const project = source.type === 'projects' ? 't.id' : 't.project_id';
            const conditions = [];
            if (source.type === 'equipment' && fieldUser(user))
              conditions.push('t.assigned_user_id=' + bind(user.id));
            else if (effectiveScope)
              conditions.push(project + '=ANY(' + bind([...effectiveScope]) + '::uuid[])');
            if (isAdvance && !canMonitorSiteAdvances(user)) {
              const actor = bind(user.id);
              conditions.push(
                `(t.manager_id=${actor}${can(user, 'approve:site_advances') ? ' OR t.reviewer_id=' + actor : ''})`,
              );
            }
            if (source.type === 'expenses')
              conditions.push("t.funding_source IS DISTINCT FROM 'site_advance'");
            if (officeOnly) conditions.push(project + ' IS NULL');
            else if (projectId) conditions.push(project + '=' + bind(projectId));
            const query = bind('%' + escapeLike(q) + '%');
            const matches = source.fields.map((field) => `t.${field} ILIKE ${query}`);
            if (source.type === 'bills') matches.push(`party.name ILIKE ${query}`);
            if (accounting)
              matches.push(
                `COALESCE(p.name,'Head Office') ILIKE ${query}`,
                `p.code ILIKE ${query}`,
              );
            conditions.push('(' + matches.join(' OR ') + ')');
            const details = source.detail.map((field) => 't.' + field).join(',');
            const sql = `SELECT t.id,${project} AS project_id,t.${source.title} AS title,${details},${source.type === 'projects' ? 't.name' : 'p.name'} AS project_name${source.type === 'bills' ? ',party.name AS party_name' : ''}
          FROM ${source.table} t ${source.type !== 'projects' ? 'LEFT JOIN projects p ON p.id=t.project_id' : ''} ${source.type === 'bills' ? 'LEFT JOIN parties party ON party.id=t.party_id' : ''}
          WHERE ${conditions.join(' AND ')} ORDER BY CASE WHEN lower(t.${source.title})=${bind(q.toLowerCase())} THEN 0 WHEN lower(t.${source.title}) LIKE ${bind(escapeLike(q.toLowerCase()) + '%')} THEN 1 ELSE 2 END,t.id LIMIT ${bind(limit + 1)}`;
            rows = (await pool.query(sql, params)).rows;
          } else {
            const sourceRows =
              source.table === 'labour_workers' && labour
                ? (await labour.auditData()).labour_workers
                : isAdvance
                  ? advanceRows(memory)
                  : memory[source.table];
            rows = (sourceRows || [])
              .filter((row) => {
                const project = source.type === 'projects' ? row.id : row.project_id;
                const allowed =
                  source.type === 'equipment' && fieldUser(user)
                    ? row.assigned_user_id === user.id
                    : !effectiveScope || effectiveScope.has(project);
                const advanceAllowed =
                  !isAdvance ||
                  canMonitorSiteAdvances(user) ||
                  row.manager_id === user.id ||
                  (row.reviewer_id === user.id && can(user, 'approve:site_advances'));
                const site = accounting
                  ? memory.projects?.find((item) => item.id === project)
                  : null;
                const party =
                  source.type === 'bills'
                    ? memory.parties?.find((party) => party.id === row.party_id)?.name
                    : '';
                return (
                  allowed &&
                  advanceAllowed &&
                  (source.type !== 'expenses' || row.funding_source !== 'site_advance') &&
                  (!projectId || (officeOnly ? project === null : project === projectId)) &&
                  [
                    ...source.fields.map((field) => row[field]),
                    party,
                    site?.name,
                    site?.code,
                    accounting && project === null ? 'Head Office' : '',
                  ].some((value) =>
                    String(value || '')
                      .toLowerCase()
                      .includes(q.toLowerCase()),
                  )
                );
              })
              .map((row) => ({
                ...Object.fromEntries(source.detail.map((field) => [field, row[field]])),
                id: row.id,
                project_id: source.type === 'projects' ? row.id : row.project_id,
                title: String(row[source.title] || ''),
                project_name: memory.projects?.find(
                  (project) =>
                    project.id === (source.type === 'projects' ? row.id : row.project_id),
                )?.name,
                party_name:
                  source.type === 'bills'
                    ? memory.parties?.find((party) => party.id === row.party_id)?.name
                    : '',
              }));
            rows.sort(
              (a, b) =>
                score(a.title, q.toLowerCase()) - score(b.title, q.toLowerCase()) ||
                String(a.id).localeCompare(String(b.id)),
            );
            rows = rows.slice(0, limit + 1);
          }
          return rows.map((row) => ({
            id: row.id,
            type: source.type,
            category: source.label,
            title: row.title,
            project_id: row.project_id,
            project_name:
              row.project_name ||
              (accounting && row.project_id === null ? 'Head Office' : 'Assigned project'),
            detail: [
              row.party_name,
              ...source.detail.map((field) =>
                row[field] instanceof Date ? row[field].toISOString().slice(0, 10) : row[field],
              ),
            ]
              .filter((value) => value != null && value !== '')
              .join(' · '),
          }));
        }),
    );
    const merged = results
      .flat()
      .sort(
        (a, b) =>
          score(a.title, q.toLowerCase()) - score(b.title, q.toLowerCase()) ||
          a.title.localeCompare(b.title) ||
          a.type.localeCompare(b.type) ||
          String(a.id).localeCompare(String(b.id)),
      );
    response.results = merged.slice(0, limit);
    response.has_more = merged.length > limit;
    return response;
  };
}
