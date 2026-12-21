const definitions = {
  projects: { project: 'id', date: 'start_date' },
  daily_reports: { date: 'report_date' },
  staff: {},
  attendance: { date: 'work_date' },
  materials: {},
  equipment: {},
  expenses: { date: 'expense_date' },
  tasks: { date: 'due_date' },
  users: { global: true },
  project_members: {},
  cost_codes: {},
  project_milestones: { date: 'start_date' },
};
const fail = (message) => {
  throw Object.assign(Error(message), { status: 400 });
};
function day(value) {
  if (!value) return null;
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    !Number.isFinite(Date.parse(value)) ||
    new Date(value).toISOString().slice(0, 10) !== value
  )
    fail('Invalid date filter');
  return value;
}
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const fundingTotals = [
  ['advance_pending', 'site_advance', 'Pending', false],
  ['advance_paid', 'site_advance', 'Approved', true],
  ['office_pending', 'head_office', 'Pending', false],
  ['office_to_pay', 'head_office', 'Approved', false],
  ['office_paid', 'head_office', 'Approved', true],
];

export function createRecordStore({ pool, memory }) {
  function filter(
    table,
    { scope = null, includeUnassigned = false, projectId, recordId, from, to, search } = {},
  ) {
    const definition = definitions[table];
    if (!definition) fail('Unsupported register');
    const project = definition.project || 'project_id',
      conditions = [],
      params = [];
    const bind = (value) => '$' + params.push(value);
    if (definition.global && scope !== null) fail('Global register cannot use project scope');
    if (scope !== null) {
      const ids = [...scope];
      if (pool && ids.some((id) => !uuid.test(id))) fail('Invalid project scope');
      conditions.push(
        `(${project}=ANY(${bind(ids)}::uuid[])${includeUnassigned ? ` OR ${project} IS NULL` : ''})`,
      );
    }
    const officeOnly = table === 'expenses' && projectId === 'head-office';
    if (officeOnly) {
      conditions.push(`${project} IS NULL`);
    } else if (projectId) {
      if (pool && !uuid.test(projectId)) fail('Invalid project filter');
      conditions.push(`${project}=${bind(projectId)}`);
    }
    if (recordId) {
      if (!uuid.test(recordId)) fail('Invalid record filter');
      conditions.push(`id=${bind(recordId)}`);
    }
    from = day(from);
    to = day(to);
    if (from && to && from > to) fail('From date must precede To date');
    if ((from || to) && !definition.date) fail('This register has no date filter');
    if (from) conditions.push(`${definition.date}>=${bind(from)}`);
    if (to) conditions.push(`${definition.date}<=${bind(to)}`);
    const searchColumns = {
      projects: ['name', 'code', 'district'],
      daily_reports: ['activity', 'notes', 'weather'],
      expenses: ['description', 'category'],
      tasks: ['title', 'assignee'],
      staff: ['name', 'role', 'location'],
    };
    const columns = searchColumns[table] || [];
    search = String(search || '').trim();
    if (search.length > 200) fail('Search must be 200 characters or fewer');
    if (search && columns.length) {
      const parameter = bind('%' + search.replace(/[\\%_]/g, '\\$&') + '%');
      conditions.push(
        '(' + columns.map((column) => column + ' ILIKE ' + parameter).join(' OR ') + ')',
      );
    }
    const predicate = (row) =>
      (scope === null || scope.has(row[project]) || (includeUnassigned && row[project] == null)) &&
      (!projectId || (officeOnly ? row[project] === null : row[project] === projectId)) &&
      (!recordId || row.id === recordId) &&
      (!from || String(row[definition.date]).slice(0, 10) >= from) &&
      (!to || String(row[definition.date]).slice(0, 10) <= to) &&
      (!search ||
        columns.some((column) =>
          String(row[column] || '')
            .toLowerCase()
            .includes(search.toLowerCase()),
        ));
    return {
      where: conditions.length ? ' WHERE ' + conditions.join(' AND ') : '',
      params,
      predicate,
    };
  }
  return {
    async list(table, options) {
      const { where, params, predicate } = filter(table, options);
      return pool
        ? (await pool.query(`SELECT * FROM ${table}${where}`, params)).rows
        : (memory[table] || []).filter(predicate);
    },
    async page(table, options = {}) {
      const limit = options.limit == null ? 50 : Number(options.limit),
        offset = options.offset == null ? 0 : Number(options.offset);
      if (
        !Number.isInteger(limit) ||
        limit < 1 ||
        limit > 200 ||
        !Number.isSafeInteger(offset) ||
        offset < 0
      )
        fail('Use limit 1–200 and a non-negative offset');
      const { where, params, predicate } = filter(table, options);
      if (!pool) {
        const rows = (memory[table] || [])
          .filter(predicate)
          .sort((a, b) => String(a.id).localeCompare(String(b.id)));
        const funding_totals =
          table === 'expenses'
            ? Object.fromEntries(
                fundingTotals.map(([key, source, status, paid]) => [
                  key,
                  rows.reduce(
                    (sum, row) =>
                      row.funding_source === source &&
                      row.status === status &&
                      Boolean(row.paid_on) === paid
                        ? sum + Math.round(Number(row.amount) * 100)
                        : sum,
                    0,
                  ) / 100,
                ]),
              )
            : undefined;
        return {
          records: rows.slice(offset, offset + limit),
          total: rows.length,
          limit,
          offset,
          funding_totals,
        };
      }
      const totalsColumns =
        table === 'expenses'
          ? fundingTotals
              .map(
                ([key, source, status, paid]) =>
                  `, COALESCE(SUM(amount) FILTER (WHERE funding_source='${source}' AND status='${status}' AND paid_on IS ${paid ? 'NOT ' : ''}NULL), 0) AS ${key}`,
              )
              .join('')
          : '';
      const {
        rows: [{ total, ...funding_totals }],
      } = await pool.query(
        `SELECT count(*) AS total${totalsColumns} FROM ${table}${where}`,
        params,
      );
      const rows = await pool.query(
        `SELECT * FROM ${table}${where} ORDER BY id LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, limit, offset],
      );
      return {
        records: rows.rows,
        total: Number(total),
        limit,
        offset,
        ...(table === 'expenses' ? { funding_totals } : {}),
      };
    },
  };
}
