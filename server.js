import { canReviewSubmission } from './public/review-access.js';
import { startGt06Listener } from './gt06-listener.js';
import { createVehicleMonitoring } from './vehicle-monitoring.js';
import { productionUpdate } from './production-updates.js';
import { createWorkspaceSearch } from './workspace-search.js';
import { createApprovalReminders } from './approval-reminders.js';
import { createDashboardPreferences } from './dashboard-preferences.js';
import { createPlanning } from './portfolio-planning.js';
import { createPortfolio } from './portfolio.js';
import { createAttention } from './attention.js';
import { overviewData, publicRecord, canReadRegister } from './overview-data.js';
import { hashPassword as hash, verifyPassword as verify } from './passwords.js';
import { createRecordStore } from './record-store.js';
import { createSiteAdvances } from './site-advances.js';
import { withRequestContext, logError, instrumentPool } from './observability.js';
import { validateProductionEnvironment } from './production-config.js';
import { createProjectDocuments } from './project-documents.js';
import { createCorrespondence } from './correspondence.js';
import { calculatePackageProgress } from './package-progress.js';
import { createMaterialTransfers } from './material-transfers.js';
import { createMaterialUse } from './material-use.js';
import { createPayroll } from './payroll.js';
import { createCostControl } from './cost-control.js';
import { applySchema } from './schema-setup.js';
import { createDataReadiness } from './data-readiness.js';
import { createLocalBackups } from './local-backups.js';
import { createWriteGate } from './write-gate.js';
import { fileURLToPath } from 'node:url';
import { createSafety } from './safety.js';
import { createQuality } from './quality.js';
import { createLaboratoryTests } from './laboratory-tests.js';
import { createProjectCosts } from './project-costs.js';
import { createWorkPackages } from './work-packages.js';
import { purchaseOrderDocument } from './purchase-order-document.js';
import { readReportMedia } from './report-media.js';
import { createSiteResources } from './site-resources.js';
import { createProjectControls } from './project-controls.js';
import { projectOpeningProgress } from './project-opening-progress.js';
import { createProcurement } from './procurement.js';
import http from 'node:http';
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { seed } from './seed.js';
import { createTimeline } from './timeline.js';
import { createApprovalWorkflows } from './approval-workflows.js';
import { createCashForecast } from './cash-forecast.js';
import { createSiteReportBuilder } from './site-report-builder.js';
import { createTasks } from './tasks.js';
import { createReports } from './reports.js';
import { createLabour } from './labour.js';
import { createSecurity } from './security.js';
import { initializeLocalAuth } from './local-auth.js';
import { createCommerce } from './commerce.js';
import {
  can,
  effectivePermissions,
  equipmentAccessScope,
  hasCompanyAccountingScope,
  headOfficeAccountantDefaults,
  roleDefaults,
  permissionLabels,
  projectForUser,
} from './access.js';
import { saveUser, publicUser } from './user-management.js';
import { createAiAssistant } from './ai-assistant.js';
import { createEmailSettings } from './email-settings.js';
import { validEmailRecipient } from './email.js';
import { createExport } from './export-service.js';
validateProductionEnvironment();
const nodeMajor = Number.parseInt(process.versions.node.split('.')[0], 10);
if (nodeMajor < 24) {
  console.warn(
    `Warning: Node ${process.version} is running. This project targets Node 24 LTS for production parity and the recommended browser/server setup.`,
  );
}
const startupHealthNotes = [];
if (!process.env.DATABASE_URL)
  startupHealthNotes.push('Running in local demo mode; records reset on restart');
if (process.env.DATABASE_URL && !process.env.SESSION_SECRET) {
  startupHealthNotes.push('SESSION_SECRET is not set; browser sessions may be less secure');
}
if (startupHealthNotes.length) console.info(`Startup health: ${startupHealthNotes.join(' | ')}`);
const publicAssetPattern = /^[A-Za-z0-9][A-Za-z0-9._-]*\.(?:css|html|js|svg|webmanifest)$/;
const googleMapsKey = process.env.GOOGLE_MAPS_BROWSER_KEY?.trim();
const googleMapsConfig = googleMapsKey ? { browser_key: googleMapsKey } : null;
const mapsDomains = 'https://*.googleapis.com https://*.gstatic.com https://*.google.com';
const publicAssets = new Map();
for (const name of await readdir(new URL('./public/', import.meta.url))) {
  if (!publicAssetPattern.test(name)) continue;
  const contents = await readFile(new URL('./public/' + name, import.meta.url));
  publicAssets.set(name, {
    contents,
    etag: `"${createHash('sha256')
      .update(contents)
      .update(name === 'index.html' && googleMapsConfig ? 'google-maps-enabled' : '')
      .digest('base64url')}"`,
  });
}
// Change the service worker whenever the shipped frontend changes.
const frontendHash = createHash('sha256');
for (const name of [...publicAssets.keys()].sort()) {
  frontendHash.update(name).update(publicAssets.get(name).etag);
}
const workerSource = publicAssets
  .get('service-worker.js')
  .contents.toString()
  .replace('__FRONTEND_VERSION__', frontendHash.digest('hex'))
  .replace(
    '/* FRONTEND_ASSETS */ []',
    JSON.stringify([
      '/',
      ...[...publicAssets.keys()]
        .filter((name) => !['service-worker.js', 'index.html'].includes(name))
        .map((name) => '/' + name),
    ]),
  );
const workerContents = Buffer.from(workerSource);
publicAssets.set('service-worker.js', {
  contents: workerContents,
  etag: '"' + createHash('sha256').update(workerContents).digest('base64url') + '"',
});
for (const required of ['index.html', 'app.js', 'style.css', 'ui-utils.js', 'startup-guard.js'])
  if (!publicAssets.has(required)) throw Error(`Required public asset is missing: ${required}`);
const live = !!process.env.DATABASE_URL;
let pool,
  memory = seed();
if (live) {
  const { default: pg } = await import('./postgres.js');
  pool = instrumentPool(new pg.Pool({ connectionString: process.env.DATABASE_URL }));
  const migrationClient = await pool.connect();
  try {
    await applySchema(migrationClient);
  } finally {
    migrationClient.release();
  }
  if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) {
    if (process.env.ADMIN_PASSWORD.length < 12)
      throw Error('ADMIN_PASSWORD must be at least 12 characters');
    await pool.query(
      'INSERT INTO users(id,name,email,password_hash,role) VALUES($1,$2,$3,$4,$5) ON CONFLICT(email) DO NOTHING',
      [
        randomUUID(),
        'Administrator',
        process.env.ADMIN_EMAIL.toLowerCase(),
        await hash(process.env.ADMIN_PASSWORD),
        'director',
      ],
    );
  }
}
const projectDocuments = await createProjectDocuments({ pool, memory });
const correspondence = createCorrespondence({ pool, memory });
const commerce = await createCommerce({ pool, memory });
const labour = await createLabour({ pool, memory });
const payroll = createPayroll({ pool });
const materialUse = createMaterialUse({ pool, memory });
const materialTransfers = createMaterialTransfers({ pool });
const dashboardPreferences = await createDashboardPreferences({ pool, memory });
const persistLocalUsers = live ? async () => {} : await initializeLocalAuth(memory, hash);
const reportService = await createReports({ pool, memory });
const taskService = createTasks({ pool, memory, reportService });
const approvalWorkflows = await createApprovalWorkflows({ pool, memory });
const timelineService = await createTimeline({ pool, memory, approvalWorkflows });
const siteResources = await createSiteResources({ pool, memory, persistUsers: persistLocalUsers });
const projectControls = await createProjectControls({ pool, memory });
const workPackages = await createWorkPackages({ pool, memory });
const projectCosts = await createProjectCosts({ pool, memory, labour });
const costControl = createCostControl({ pool, memory, labour });
const cashForecast = createCashForecast({ pool, memory, costControl });
const quality = await createQuality({ pool, memory });
const laboratoryTests = await createLaboratoryTests({ pool, memory });
const safety = await createSafety({ pool, memory });
const procurement = await createProcurement({ pool, memory, siteResources });
const siteReportBuilder = createSiteReportBuilder({
  pool,
  memory,
  labour,
  quality,
  laboratoryTests,
  safety,
  siteResources,
});
const aiAssistant = await createAiAssistant({ pool, memory });
if (live) {
  if (process.env.ADMIN_EMAIL)
    await pool.query('UPDATE users SET username=$1 WHERE email=$2 AND username IS NULL', [
      process.env.ADMIN_USERNAME || 'admin',
      process.env.ADMIN_EMAIL.toLowerCase(),
    ]);
}
const brandingDefaults = {
  company_name: 'Nirman',
  tagline: 'CONSTRUCTION OS',
  logo: '',
  tax_pan: '',
  tax_office: '',
  vat_filing_frequency: 'Monthly',
};
let branding = { ...brandingDefaults };
if (live) {
  await pool.query(
    'CREATE TABLE IF NOT EXISTS company_settings (id integer PRIMARY KEY CHECK(id=1), settings jsonb NOT NULL)',
  );
  const saved = await pool.query('SELECT settings FROM company_settings WHERE id=1');
  if (saved.rows[0]) branding = { ...brandingDefaults, ...saved.rows[0].settings };
} else {
  try {
    branding = {
      ...brandingDefaults,
      ...JSON.parse(await readFile(new URL('./data/branding.json', import.meta.url), 'utf8')),
    };
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
}
const tables = [
  'projects',
  'daily_reports',
  'staff',
  'attendance',
  'materials',
  'equipment',
  'expenses',
  'tasks',
];
const records = createRecordStore({ pool, memory });
const siteAdvances = createSiteAdvances({ pool, memory });
const gt06Port = process.env.GPS_GT06_PORT ? Number(process.env.GPS_GT06_PORT) : null;
if (gt06Port !== null && (!Number.isInteger(gt06Port) || gt06Port < 1 || gt06Port > 65535))
  throw Error('GPS_GT06_PORT must be a TCP port from 1 to 65535.');
const vehicleMonitoring = createVehicleMonitoring({ pool, memory, gt06Port });
const all = (table) => records.list(table);
const workspaceSearch = createWorkspaceSearch({ pool, memory, labour });
const approvalReminders = await createApprovalReminders({ pool, memory });
const attention = createAttention({
  pool,
  memory,
  records,
  commerce,
  materialTransfers,
  labour,
  quality,
  laboratoryTests,
  safety,
  siteAdvances,
});
const planning = createPlanning(pool);
const portfolio = createPortfolio({ pool, records, attention, costControl });
async function insert(table, row) {
  if (live) {
    const keys = Object.keys(row);
    await pool.query(
      `INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map((_, i) => '$' + (i + 1)).join(',')})`,
      Object.values(row),
    );
  } else memory[table].push(row);
  return row;
}
async function update(table, id, patch) {
  if (live) {
    const keys = Object.keys(patch);
    return (
      await pool.query(
        `UPDATE ${table} SET ${keys.map((k, i) => k + '=$' + (i + 1)).join(',')} WHERE id=$${keys.length + 1} RETURNING *`,
        [...Object.values(patch), id],
      )
    ).rows[0];
  }
  const row = memory[table].find((r) => r.id === id);
  return row ? Object.assign(row, patch) : null;
}
const security = await createSecurity({ pool, memory, persistLocalUsers, hash, verify });
function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}
const text = (o, k) => {
  if (typeof o[k] !== 'string' || !o[k].trim() || o[k].length > 2000) fail('Invalid ' + k);
  return o[k].trim();
};
const num = (o, k, min = 0) => {
  const v = Number(o[k]);
  if (o[k] === '' || o[k] == null || !Number.isFinite(v) || v < min) fail('Invalid ' + k);
  return v;
};
const date = (o, k) => {
  const v = text(o, k);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) fail('Invalid ' + k);
  return v;
};
function validate(table, b) {
  const r = { id: randomUUID() };
  const specs = {
    projects: ['name', 'code', 'type', 'province', 'district', 'location', 'client', 'manager'],
    daily_reports: ['project_id', 'activity', 'unit', 'weather'],
    staff: ['name', 'role', 'location'],
    attendance: ['project_id', 'trade'],
    materials: ['project_id', 'name', 'unit'],
    equipment: ['project_id', 'name', 'registration', 'status'],
    expenses: ['project_id', 'category', 'description'],
    tasks: ['project_id', 'title', 'assignee', 'priority'],
  };
  for (const k of specs[table]) r[k] = text(b, k);
  if (table === 'projects') {
    if (!['Road', 'Water supply', 'Building'].includes(r.type)) fail('Invalid project type');
    Object.assign(r, {
      budget: num(b, 'budget'),
      spent: 0,
      progress: 0,
      planned: 0,
      start_date: date(b, 'start_date'),
      end_date: date(b, 'end_date'),
      status: 'On track',
    });
    if (r.end_date < r.start_date) fail('End date must follow start date');
  }
  if (table === 'daily_reports')
    Object.assign(r, {
      report_date: date(b, 'report_date'),
      quantity: num(b, 'quantity'),
      workers: num(b, 'workers'),
      notes: String(b.notes || '').slice(0, 2000),
      status: 'Pending',
    });
  if (table === 'staff')
    Object.assign(r, {
      phone: String(b.phone || ''),
      project_id: b.project_id || null,
      employment: 'Full-time',
    });
  if (table === 'attendance')
    Object.assign(r, {
      work_date: date(b, 'work_date'),
      workers: num(b, 'workers', 1),
      daily_rate: num(b, 'daily_rate'),
      hours: num(b, 'hours', 1),
    });
  if (r.hours > 24 || (r.workers != null && !Number.isInteger(r.workers)))
    fail('Invalid hours or worker count');
  if (table === 'materials')
    Object.assign(r, { stock: num(b, 'stock'), minimum: num(b, 'minimum') });
  if (table === 'equipment') r.hours = num(b, 'hours');
  if (table === 'expenses')
    Object.assign(r, {
      expense_date: date(b, 'expense_date'),
      amount: num(b, 'amount', 0.01),
      status: 'Pending',
    });
  if (table === 'tasks') Object.assign(r, { due_date: date(b, 'due_date'), status: 'To do' });
  return r;
}
async function scoped(user) {
  if (user.role === 'director') return null;
  const members = live
    ? (await pool.query('SELECT project_id FROM project_members WHERE user_id=$1', [user.id])).rows
    : memory.project_members.filter((m) => m.user_id === user.id);
  return new Set(members.map((r) => r.project_id));
}

const writeGate = createWriteGate();
const emailSettings = createEmailSettings();
const localBackups = createLocalBackups({
  root: process.env.BACKUP_DATA_ROOT || fileURLToPath(new URL('./data/', import.meta.url)),
  memory,
  live,
  gate: writeGate,
});
const dataReadiness = createDataReadiness({
  pool,
  memory,
  root: process.env.BACKUP_DATA_ROOT || fileURLToPath(new URL('./data/', import.meta.url)),
  gate: writeGate,
  labour,
  reports: reportService,
  quality,
  safety,
  workPackages,
  projectCosts,
});
if (process.env.LOCAL_MIGRATION_EXPORT === 'true') {
  if (live) throw Error('Local export requires demo mode');
  const admin = memory.users.find((u) => u.role === 'director');
  if (!admin) throw Error('Existing administrator is required');
  Object.assign(memory, await labour.auditData());
  memory.daily_report_events = await reportService.auditEvents();
  memory.quality_inspections = (
    await quality.handle({ method: 'GET', user: admin, allowed: () => true })
  ).records;
  memory.safety_records = (
    await safety.handle({ method: 'GET', user: admin, allowed: () => true })
  ).records;
  memory.work_package_links = await workPackages.auditRows();
  memory.expense_bill_links = await projectCosts.auditRows();
  const backup = await localBackups.create();
  console.log(JSON.stringify({ migration_archive: backup.id, file_count: backup.file_count }));
  process.exit(0);
}
let shuttingDown = false;
const server = http.createServer(
  withRequestContext(
    writeGate.wrap(async (req, res) => {
      res.setHeader('X-Frame-Options', 'DENY');
      res.setHeader('Referrer-Policy', 'same-origin');
      res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
      if (process.env.COOKIE_SECURE === 'true')
        res.setHeader('Strict-Transport-Security', 'max-age=31536000');
      const reply = (status, data) => {
        res.writeHead(status, {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        });
        res.end(JSON.stringify(data));
      };
      try {
        const url = new URL(req.url, 'http://localhost');
        if (req.method === 'GET' && ['/health/live', '/health/ready'].includes(url.pathname)) {
          if (shuttingDown) return reply(503, { status: 'stopping' });
          if (url.pathname === '/health/ready' && pool) {
            try {
              await pool.query('SELECT 1');
            } catch {
              return reply(503, { status: 'unavailable' });
            }
          }
          return reply(200, { status: 'ok' });
        }
        if (!url.pathname.startsWith('/api/')) {
          if (url.pathname === '/company-logo' && req.method === 'GET') {
            const logo = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(
              branding.logo || '',
            );
            res.writeHead(200, {
              'Content-Type': logo ? 'image/' + logo[1] : 'image/svg+xml',
              'Cache-Control': 'no-store',
              'X-Content-Type-Options': 'nosniff',
            });
            return res.end(
              logo ? Buffer.from(logo[2], 'base64') : publicAssets.get('app-icon.svg').contents,
            );
          }
          const knownFile = {
            '/': 'index.html',
            '/project-documents-ui.js': 'project-documents-ui.js',
            '/correspondence-ui.js': 'correspondence-ui.js',
            '/correspondence.css': 'correspondence.css',
            '/offline-field.js': 'offline-field.js',
            '/offline.css': 'offline.css',
            '/service-worker.js': 'service-worker.js',
            '/manifest.webmanifest': 'manifest.webmanifest',
            '/app-icon.svg': 'app-icon.svg',
            '/attendance-dashboard.js': 'attendance-dashboard.js',
            '/stage-calendar.js': 'stage-calendar.js',
            '/gantt.js': 'gantt.js',
            '/notifications-ui.js': 'notifications-ui.js',
            '/ui-utils.js': 'ui-utils.js',
            '/app.js': 'app.js',
            '/screen-data.js': 'screen-data.js',
            '/dashboard-customize.js': 'dashboard-customize.js',
            '/workspace-search-ui.js': 'workspace-search-ui.js',
            '/approval-reminders-ui.js': 'approval-reminders-ui.js',
            '/approval-workflows-ui.js': 'approval-workflows-ui.js',
            '/email-settings-ui.js': 'email-settings-ui.js',
            '/workspace-tools.css': 'workspace-tools.css',
            '/gantt.css': 'gantt.css',
            '/dashboard-layout.js': 'dashboard-layout.js',
            '/dashboard-customize.css': 'dashboard-customize.css',
            '/register-page.js': 'register-page.js',
            '/data-tables.js': 'data-tables.js',
            '/project-controls-ui.js': 'project-controls-ui.js',
            '/project-controls.css': 'project-controls.css',
            '/procurement-ui.js': 'procurement-ui.js',
            '/procurement.css': 'procurement.css',
            '/tasks-ui.js': 'tasks-ui.js',
            '/tasks.css': 'tasks.css',
            '/reports-ui.js': 'reports-ui.js',
            '/reports.css': 'reports.css',
            '/material-transfers-ui.js': 'material-transfers-ui.js',
            '/material-use-ui.js': 'material-use-ui.js',
            '/payroll-ui.js': 'payroll-ui.js',
            '/labour-ui.js': 'labour-ui.js',
            '/labour.css': 'labour.css',
            '/security-ui.js': 'security-ui.js',
            '/security.css': 'security.css',
            '/commerce-ui.js': 'commerce-ui.js',
            '/commerce.css': 'commerce.css',
            '/user-access.js': 'user-access.js',
            '/system-backups-ui.js': 'system-backups-ui.js',
            '/field-drafts.js': 'field-drafts.js',
            '/safety-ui.js': 'safety-ui.js',
            '/quality-ui.js': 'quality-ui.js',
            '/laboratory-tests-ui.js': 'laboratory-tests-ui.js',
            '/quality.css': 'quality.css',
            '/cost-control-ui.js': 'cost-control-ui.js',
            '/cash-forecast-ui.js': 'cash-forecast-ui.js',
            '/cash-forecast.css': 'cash-forecast.css',
            '/site-report-builder-ui.js': 'site-report-builder-ui.js',
            '/site-report-builder.css': 'site-report-builder.css',
            '/cost-reconciliation-ui.js': 'cost-reconciliation-ui.js',
            '/labour-today.js': 'labour-today.js',
            '/expense-review-ui.js': 'expense-review-ui.js',
            '/assignment-defaults.js': 'assignment-defaults.js',
            '/maintenance-ui.js': 'maintenance-ui.js',
            '/site-resources-ui.js': 'site-resources-ui.js',
            '/site-resources.css': 'site-resources.css',
            '/expense-dashboard.css': 'expense-dashboard.css',
            '/stage-chat.js': 'stage-chat.js',
            '/stage-workspace.js': 'stage-workspace.js',
            '/mobile.css': 'mobile.css',
            '/style.css': 'style.css',
            '/readability.css': 'readability.css',
          }[url.pathname];
          const publicAsset = publicAssetPattern.test(url.pathname.slice(1))
            ? url.pathname.slice(1)
            : null;
          const file = knownFile || publicAsset;
          const asset = file && publicAssets.get(file);
          if (!asset) {
            res.writeHead(404);
            return res.end('Not found');
          }
          const headers = {
            'Content-Type': file.endsWith('.css')
              ? 'text/css'
              : file.endsWith('.js')
                ? 'text/javascript'
                : file.endsWith('.webmanifest')
                  ? 'application/manifest+json'
                  : file.endsWith('.svg')
                    ? 'image/svg+xml'
                    : 'text/html',
            ...(file === 'service-worker.js' ? { 'Service-Worker-Allowed': '/' } : {}),
            'X-Content-Type-Options': 'nosniff',
            ETag: asset.etag,
            'Cache-Control':
              file === 'index.html' || file === 'service-worker.js'
                ? 'no-cache'
                : 'public, max-age=0, must-revalidate',
            'Content-Security-Policy':
              file === 'index.html' && googleMapsConfig
                ? `default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; script-src 'self' https://maps.googleapis.com https://maps.gstatic.com; img-src 'self' data: https://tile.openstreetmap.org ${mapsDomains} https://*.googleusercontent.com; connect-src 'self' ${mapsDomains}; font-src 'self' https://fonts.gstatic.com; worker-src 'self' blob:; media-src 'self' blob:; object-src 'none'; frame-ancestors 'none'; form-action 'self'; base-uri 'self'`
                : "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data: https://tile.openstreetmap.org; media-src 'self' blob:; object-src 'none'; frame-ancestors 'none'; form-action 'self'; base-uri 'self'",
            ...(file === 'index.html' && googleMapsConfig
              ? { 'Referrer-Policy': 'strict-origin-when-cross-origin' }
              : {}),
          };
          if (req.headers['if-none-match'] === asset.etag) {
            res.writeHead(304, headers);
            return res.end();
          }
          res.writeHead(200, headers);
          return res.end(asset.contents);
        }
        if (
          req.method !== 'GET' &&
          req.headers.origin &&
          process.env.PUBLIC_ORIGIN &&
          req.headers.origin !== new URL(process.env.PUBLIC_ORIGIN).origin
        )
          fail('Origin not allowed', 403);
        if (
          req.method !== 'GET' &&
          req.headers.origin &&
          req.headers.origin !== `http://${req.headers.host}` &&
          req.headers.origin !== `https://${req.headers.host}`
        )
          fail('Origin not allowed', 403);
        if (
          ['POST', 'PATCH', 'DELETE'].includes(req.method) &&
          !String(req.headers['content-type'] || '')
            .toLowerCase()
            .startsWith('application/json')
        )
          fail('JSON content type required', 415);
        if (req.headers['sec-fetch-site'] === 'cross-site' && req.method !== 'GET')
          fail('Cross-site request rejected', 403);
        const trackerEndpoint = /^\/api\/vehicle-monitoring\/telemetry\/([a-f0-9-]{36})$/i.exec(
          url.pathname,
        );
        let body = {};
        if (['POST', 'PATCH', 'DELETE'].includes(req.method)) {
          let raw = '';
          for await (const chunk of req) {
            raw += chunk;
            const limit = trackerEndpoint
              ? 32768
              : url.pathname.startsWith('/api/timeline/') ||
                  url.pathname.startsWith('/api/project-documents') ||
                  url.pathname === '/api/commerce/finance-documents' ||
                  url.pathname.startsWith('/api/tasks/') ||
                  url.pathname.startsWith('/api/quality') ||
                  url.pathname.startsWith('/api/laboratory-tests') ||
                  url.pathname.startsWith('/api/safety')
                ? 14500000
                : /^\/api\/site-advances\/[^/]+\/claims$/.test(url.pathname)
                  ? 7100000
                  : url.pathname.startsWith('/api/site-resources/equipment-fuel-requests') ||
                      url.pathname.startsWith('/api/site-resources/equipment-maintenance-requests')
                    ? 4500000
                    : url.pathname.startsWith('/api/daily_reports') ||
                        /^\/api\/site-report-builder\/[^/]+$/.test(url.pathname)
                      ? 29000000
                      : url.pathname === '/api/export'
                        ? 8000000
                        : url.pathname.startsWith('/api/project-controls/import-preview')
                          ? 7000000
                          : 800000;
            if (raw.length > limit) fail('Request too large', 413);
          }
          try {
            body = JSON.parse(raw || '{}');
          } catch {
            fail('Invalid JSON');
          }
          if (!body || typeof body !== 'object' || Array.isArray(body))
            fail('JSON object required');
        }
        if (trackerEndpoint && req.method === 'POST')
          return reply(
            200,
            await vehicleMonitoring.ingest(
              trackerEndpoint[1],
              req.headers.authorization,
              body,
              url.searchParams.get('format') || 'nirman',
            ),
          );
        const { user, session: authSession } = await security.resolve(req);
        if (url.pathname === '/api/login' && req.method === 'POST')
          return reply(200, await security.login(body, req, res));
        if (url.pathname === '/api/session' && req.method === 'GET')
          return reply(200, {
            user: user ? { ...user, effective_permissions: effectivePermissions(user) } : null,
            csrf_token: authSession?.csrf_token,
            mode: live ? 'postgresql' : 'demo',
          });
        if (!user) fail('Please sign in', 401);
        security.checkCsrf(req, authSession);

        if (url.pathname.startsWith('/api/system/')) {
          if (user.role !== 'director') fail('Administrator access required', 403);
          if (url.pathname === '/api/system/updates')
            return reply(200, await productionUpdate(req.method, body, user, fail));
          if (url.pathname === '/api/system/readiness' && req.method === 'POST')
            return reply(200, await dataReadiness.run(user));
          if (url.pathname === '/api/system/status' && req.method === 'GET')
            return reply(200, await localBackups.status());
          if (url.pathname === '/api/system/backups' && req.method === 'POST')
            return reply(201, await localBackups.create());
          const match = /^\/api\/system\/backups\/([0-9a-f-]{36})\/(verify|download|drill)$/.exec(
            url.pathname,
          );
          if (match?.[2] === 'drill' && req.method === 'POST')
            return reply(200, await localBackups.drill(match[1]));
          if (match?.[2] === 'verify' && req.method === 'POST')
            return reply(200, await localBackups.verify(match[1]));
          if (match?.[2] === 'download' && req.method === 'GET') {
            const { meta, bytes } = await localBackups.download(match[1]);
            res.writeHead(200, {
              'Content-Type': 'application/gzip',
              'Content-Disposition':
                'attachment; filename="nirman-local-' + meta.id + '.nbackup.gz"',
              'Content-Length': bytes.length,
              'Cache-Control': 'private, no-store',
              'X-Content-Type-Options': 'nosniff',
            });
            return res.end(bytes);
          }
          fail('System endpoint not found', 404);
        }
        if (url.pathname === '/api/export' && req.method === 'POST') {
          const file = await createExport(body);
          res.writeHead(200, {
            'Content-Type': file.type,
            'Content-Disposition': `attachment; filename="${file.filename}"`,
            'Content-Length': file.buffer.length,
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
          });
          return res.end(file.buffer);
        }

        if (url.pathname === '/api/logout' && req.method === 'POST')
          return reply(200, await security.logout(user, authSession, req, res));
        if (url.pathname === '/api/dashboard/layout') {
          if (req.method === 'GET') return reply(200, await dashboardPreferences.get(user.id));
          if (req.method === 'PATCH')
            return reply(200, await dashboardPreferences.save(user.id, body));
          fail('Method not allowed', 405);
        }
        if (url.pathname === '/api/profile' || url.pathname.startsWith('/api/security/'))
          return reply(
            200,
            await security.handle({
              path: url.pathname,
              method: req.method,
              body,
              user,
              session: authSession,
              req,
              res,
            }),
          );
        if (url.pathname.startsWith('/api/email/')) {
          if (user.role !== 'director') fail('Only directors can configure email.', 403);
          if (url.pathname === '/api/email/settings' && req.method === 'GET')
            return reply(200, await emailSettings.get(user));
          if (url.pathname === '/api/email/settings' && req.method === 'PATCH')
            return reply(200, await emailSettings.save(user, body));
          if (url.pathname === '/api/email/test' && req.method === 'POST')
            return reply(200, await emailSettings.verify(user));
          if (url.pathname === '/api/email/test-message' && req.method === 'POST')
            return reply(200, await emailSettings.sendTest(user));
          fail('Email endpoint not found', 404);
        }
        if (url.pathname === '/api/settings') {
          if (req.method === 'GET') return reply(200, branding);
          if (req.method !== 'PATCH') fail('Method not allowed', 405);
          if (user.role !== 'director') fail('Only directors can change company branding', 403);
          const company_name = text(body, 'company_name');
          if (company_name.length > 80) fail('Company name must be 80 characters or fewer');
          const tagline = String(body.tagline || '').trim();
          if (tagline.length > 100) fail('Tagline must be 100 characters or fewer');
          const logo = String(body.logo || '');
          if (logo) {
            const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(logo);
            if (!match || logo.length > 700000) fail('Use a PNG, JPEG or WebP logo under 500 KB');
            const bytes = Buffer.from(match[2], 'base64');
            const valid =
              match[1] === 'png'
                ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
                : match[1] === 'jpeg'
                  ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
                  : bytes.toString('ascii', 0, 4) === 'RIFF' &&
                    bytes.toString('ascii', 8, 12) === 'WEBP';
            if (!valid || bytes.length > 512000) fail('Invalid image file');
          }
          const tax_pan = String(body.tax_pan || '')
              .replace(/\s+/g, '')
              .slice(0, 30),
            tax_office = String(body.tax_office || '')
              .trim()
              .slice(0, 150),
            vat_filing_frequency = ['Monthly', 'Bi-monthly', 'Trimesterly'].includes(
              body.vat_filing_frequency,
            )
              ? body.vat_filing_frequency
              : 'Monthly';
          const next = {
            company_name,
            tagline,
            logo,
            tax_pan,
            tax_office,
            vat_filing_frequency,
          };
          if (live)
            await pool.query(
              'INSERT INTO company_settings(id,settings) VALUES(1,$1) ON CONFLICT(id) DO UPDATE SET settings=EXCLUDED.settings',
              [JSON.stringify(next)],
            );
          else {
            await mkdir(new URL('./data/', import.meta.url), { recursive: true });
            await writeFile(new URL('./data/branding.json', import.meta.url), JSON.stringify(next));
          }
          branding = next;
          return reply(200, branding);
        }
        const scope = await scoped(user);
        const allowed = (id) => !scope || scope.has(id);
        const equipmentScope = equipmentAccessScope(user, scope);
        const equipmentAllowed =
          equipmentScope === scope ? allowed : (id) => equipmentScope.has(id);
        if (url.pathname === '/api/vehicle-monitoring' && req.method === 'GET') {
          const setup = url.searchParams.get('setup') === '1';
          const fleet = await vehicleMonitoring.list(user, equipmentScope, setup);
          return reply(
            200,
            setup && googleMapsConfig ? { ...fleet, google_maps: googleMapsConfig } : fleet,
          );
        }
        if (url.pathname === '/api/vehicle-monitoring/devices' && req.method === 'POST')
          return reply(
            201,
            await vehicleMonitoring.configure({ user, scope: equipmentScope, body }),
          );
        const vehicleTracker = /^\/api\/vehicle-monitoring\/devices\/([a-f0-9-]{36})$/i.exec(
          url.pathname,
        );
        const vehicleWorkZone = /^\/api\/vehicle-monitoring\/work-zones\/([a-f0-9-]{36})$/i.exec(
          url.pathname,
        );
        if (vehicleWorkZone && req.method === 'PATCH')
          return reply(
            200,
            await vehicleMonitoring.configureWorkZone(user, scope, vehicleWorkZone[1], body),
          );
        if (vehicleTracker && req.method === 'PATCH')
          return reply(
            200,
            await vehicleMonitoring.configure({
              user,
              scope: equipmentScope,
              id: vehicleTracker[1],
              body,
            }),
          );
        if (vehicleTracker && req.method === 'GET')
          return reply(
            200,
            await vehicleMonitoring.vehicleHistory(
              user,
              equipmentScope,
              vehicleTracker[1],
              url.searchParams,
              siteResources.vehicleFuel,
            ),
          );
        const accountingScope = hasCompanyAccountingScope(user) ? null : scope;
        const accountingAllowed = (id) => !accountingScope || accountingScope.has(id);
        if (
          url.pathname === '/api/site-advances' ||
          url.pathname.startsWith('/api/site-advances/')
        ) {
          const result = await siteAdvances.handle({
            path: url.pathname,
            method: req.method,
            body,
            user,
            scope: accountingScope,
          });
          if (result.file) {
            const preview = url.searchParams.get('preview') === '1';
            res.writeHead(200, {
              'Content-Type': result.file.type,
              'Content-Length': result.file.bytes.length,
              'Content-Disposition':
                (preview ? 'inline' : 'attachment') +
                "; filename*=UTF-8''" +
                encodeURIComponent(result.file.name),
              'Cache-Control': 'private, no-store',
              'Content-Security-Policy': preview
                ? "default-src 'none'; frame-ancestors 'self'; form-action 'none'; base-uri 'none'"
                : "sandbox; default-src 'none'",
              ...(preview ? { 'X-Frame-Options': 'SAMEORIGIN' } : {}),
              'X-Content-Type-Options': 'nosniff',
            });
            return res.end(result.file.bytes);
          }
          return reply(req.method === 'POST' ? 201 : 200, result);
        }
        if (
          /^\/api\/portfolio\/(planning|region|template-preview|template-apply|cancel-booking|booking-preview|book)$/.test(
            url.pathname,
          )
        )
          return reply(
            200,
            await planning({
              action: url.pathname.split('/')[3],
              method: req.method,
              user,
              scope,
              body,
              query: url.searchParams,
            }),
          );
        if (/^\/api\/portfolio(?:\/(reviews|followups))?$/.test(url.pathname))
          return reply(
            200,
            await portfolio({
              method: req.method,
              action: url.pathname.split('/')[3],
              user,
              scope,
              body,
              asOf: url.searchParams.get('as_of'),
            }),
          );
        if (url.pathname === '/api/ai/settings') {
          if (req.method === 'GET') return reply(200, aiAssistant.publicSettings());
          if (req.method === 'PATCH') return reply(200, await aiAssistant.save(body, user));
          fail('Method not allowed', 405);
        }
        if (url.pathname === '/api/ai/health' && req.method === 'POST')
          return reply(200, await aiAssistant.health(user));
        if (url.pathname === '/api/ai/events' && req.method === 'GET')
          return reply(200, await aiAssistant.events(user));
        if (url.pathname === '/api/ai/daily-report-draft' && req.method === 'POST')
          return reply(200, await aiAssistant.draft(body, user, allowed));
        if (url.pathname === '/api/ai/chat' && req.method === 'POST')
          return reply(200, await aiAssistant.chat(body, user, allowed));
        if (url.pathname.startsWith('/api/report-media/') && req.method === 'GET') {
          const id = url.pathname.split('/')[3];
          const reportId = url.searchParams.get('site_report_id');
          const meta = reportId
            ? await siteReportBuilder.media(id, reportId, user, allowed)
            : await reportService.media(id, allowed);
          const bytes = await readReportMedia(meta);
          res.setHeader('Content-Type', meta.type);
          res.setHeader('Cache-Control', 'private, no-store');
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.setHeader('Content-Disposition', 'inline');
          res.setHeader('Accept-Ranges', 'bytes');
          const range = req.headers.range;
          if (range) {
            const match = /^bytes=(\d+)-(\d*)$/.exec(range);
            if (!match) {
              res.writeHead(416, { 'Content-Range': 'bytes */' + bytes.length });
              return res.end();
            }
            const start = Number(match[1]),
              end = Math.min(Number(match[2] || bytes.length - 1), bytes.length - 1);
            if (start > end || start >= bytes.length) {
              res.writeHead(416, { 'Content-Range': 'bytes */' + bytes.length });
              return res.end();
            }
            res.writeHead(206, {
              'Content-Range': `bytes ${start}-${end}/${bytes.length}`,
              'Content-Length': end - start + 1,
            });
            return res.end(bytes.subarray(start, end + 1));
          }
          res.writeHead(200, { 'Content-Length': bytes.length });
          return res.end(bytes);
        }

        if (url.pathname.startsWith('/api/stage-chat-files/') && req.method === 'GET') {
          const { meta, bytes } = await timelineService.file(
            url.pathname.split('/')[3],
            user,
            allowed,
          );
          res.writeHead(200, {
            'Content-Type': meta.type,
            'Content-Length': bytes.length,
            'Cache-Control': 'private, no-store',
            'X-Content-Type-Options': 'nosniff',
            'Content-Disposition': "inline; filename*=UTF-8''" + encodeURIComponent(meta.name),
          });
          return res.end(bytes);
        }
        if (
          url.pathname === '/api/approval-workflows' ||
          url.pathname.startsWith('/api/approval-workflows/')
        )
          return reply(
            req.method === 'POST' ? 201 : 200,
            await approvalWorkflows.handle({
              path: url.pathname,
              method: req.method,
              body,
              user,
            }),
          );
        if (
          url.pathname === '/api/timeline' ||
          url.pathname.startsWith('/api/timeline/') ||
          url.pathname === '/api/expenses' ||
          url.pathname.startsWith('/api/expenses/')
        )
          return reply(
            req.method === 'POST' ? 201 : 200,
            await timelineService.handle({
              path: url.pathname,
              method: req.method,
              body,
              user,
              allowed: url.pathname.startsWith('/api/expenses') ? accountingAllowed : allowed,
            }),
          );
        if (
          url.pathname === '/api/site-resources' ||
          url.pathname.startsWith('/api/site-resources/')
        )
          return reply(
            req.method === 'POST' ? 201 : 200,
            await siteResources.handle({
              path: url.pathname,
              method: req.method,
              body,
              user,
              allowed: equipmentAllowed,
            }),
          );
        if (/^\/api\/projects\/[^/]+\/cost-control$/.test(url.pathname))
          return reply(
            200,
            await costControl.handle({
              method: req.method,
              project_id: url.pathname.split('/')[3],
              body,
              user,
              allowed: accountingAllowed,
            }),
          );
        if (url.pathname === '/api/cash-forecast')
          return reply(
            200,
            await cashForecast.handle({
              method: req.method,
              project_id: url.searchParams.get('project_id') || '',
              body,
              user,
              allowed: accountingAllowed,
            }),
          );
        if (/^\/api\/site-report-builder\/[^/]+\/file$/.test(url.pathname)) {
          if (req.method !== 'GET') fail('Method not allowed', 405);
          const document = await siteReportBuilder.document(
            url.pathname.split('/')[3],
            url.searchParams.get('format') || 'pdf',
            user,
            allowed,
          );
          res.writeHead(200, {
            'Content-Type': document.type,
            'Content-Length': document.buffer.length,
            'Content-Disposition': `attachment; filename="${document.filename}"`,
            'Cache-Control': 'private, no-store',
          });
          return res.end(document.buffer);
        }
        if (
          url.pathname === '/api/site-report-builder' ||
          /^\/api\/site-report-builder\/[^/]+$/.test(url.pathname)
        )
          return reply(
            req.method === 'POST' ? 201 : 200,
            await siteReportBuilder.handle({
              method: req.method,
              id: url.pathname.split('/')[3] || '',
              body:
                req.method === 'GET'
                  ? {
                      project_id: url.searchParams.get('project_id') || '',
                      report_date: url.searchParams.get('report_date') || '',
                      milestone_id: url.searchParams.get('milestone_id') || '',
                    }
                  : body,
              user,
              allowed,
            }),
          );
        if (/^\/api\/projects\/[^/]+\/cost-reconciliation$/.test(url.pathname))
          return reply(
            200,
            await projectCosts.handle({
              method: req.method,
              project_id: url.pathname.split('/')[3],
              body,
              user,
              allowed: accountingAllowed,
            }),
          );
        if (url.pathname.startsWith('/api/safety-files/') && req.method === 'GET') {
          const { meta, bytes } = await safety.file(url.pathname.split('/')[3], user, allowed);
          res.writeHead(200, {
            'Content-Type': meta.type,
            'Content-Length': bytes.length,
            'Cache-Control': 'private, no-store',
            'X-Content-Type-Options': 'nosniff',
            'Content-Security-Policy': "sandbox; default-src 'none'",
            'Content-Disposition': "inline; filename*=UTF-8''" + encodeURIComponent(meta.name),
          });
          return res.end(bytes);
        }
        if (url.pathname === '/api/safety' || url.pathname.startsWith('/api/safety/'))
          return reply(
            req.method === 'POST' ? 201 : 200,
            await safety.handle({
              method: req.method,
              id: url.pathname.split('/')[3],
              body,
              user,
              allowed,
            }),
          );
        if (url.pathname.startsWith('/api/quality-files/') && req.method === 'GET') {
          const { meta, bytes } = await quality.file(url.pathname.split('/')[3], user, allowed);
          res.writeHead(200, {
            'Content-Type': meta.type,
            'Content-Length': bytes.length,
            'Cache-Control': 'private, no-store',
            'X-Content-Type-Options': 'nosniff',
            'Content-Security-Policy': "sandbox; default-src 'none'",
            'Content-Disposition': "inline; filename*=UTF-8''" + encodeURIComponent(meta.name),
          });
          return res.end(bytes);
        }
        if (url.pathname.startsWith('/api/laboratory-test-files/') && req.method === 'GET') {
          const { meta, bytes } = await laboratoryTests.file(
            url.pathname.split('/')[3],
            user,
            allowed,
          );
          res.writeHead(200, {
            'Content-Type': meta.type,
            'Content-Length': bytes.length,
            'Cache-Control': 'private, no-store',
            'X-Content-Type-Options': 'nosniff',
            'Content-Security-Policy': "sandbox; default-src 'none'",
            'Content-Disposition': "inline; filename*=UTF-8''" + encodeURIComponent(meta.name),
          });
          return res.end(bytes);
        }
        if (url.pathname.startsWith('/api/project-document-files/') && req.method === 'GET') {
          const { meta, bytes } = await projectDocuments.file(
            url.pathname.split('/')[3],
            user,
            allowed,
          );
          res.writeHead(200, {
            'Content-Type': meta.type,
            'Content-Length': bytes.length,
            'Cache-Control': 'private, no-store',
            'X-Content-Type-Options': 'nosniff',
            'X-Frame-Options': 'SAMEORIGIN',
            'Content-Security-Policy': "sandbox; default-src 'none'",
            'Content-Disposition':
              (url.searchParams.get('download') === '1' ? 'attachment' : 'inline') +
              "; filename*=UTF-8''" +
              encodeURIComponent(meta.name),
          });
          return res.end(bytes);
        }
        if (url.pathname.startsWith('/api/correspondence-files/') && req.method === 'GET') {
          const [, , , id, attachmentId] = url.pathname.split('/');
          const { meta, bytes } = await correspondence.file(id, attachmentId, user, allowed);
          res.writeHead(200, {
            'Content-Type': meta.type,
            'Content-Length': bytes.length,
            'Cache-Control': 'private, no-store',
            'X-Content-Type-Options': 'nosniff',
            'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(meta.name),
          });
          return res.end(bytes);
        }
        if (url.pathname === '/api/correspondence/export' && req.method === 'GET') {
          const format = url.searchParams.get('format') === 'xlsx' ? 'xlsx' : 'pdf';
          const file = await correspondence.export(
            format,
            user,
            allowed,
            url.searchParams.get('project_id'),
            url.searchParams.get('kind'),
            branding.company_name,
          );
          res.writeHead(200, {
            'Content-Type': file.type,
            'Content-Length': file.bytes.length,
            'Cache-Control': 'private, no-store',
            'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(file.name),
          });
          return res.end(file.bytes);
        }
        if (
          url.pathname === '/api/correspondence' ||
          url.pathname.startsWith('/api/correspondence/')
        )
          return reply(
            req.method === 'POST' ? 201 : 200,
            await correspondence.handle({
              method: req.method,
              id: url.pathname.split('/')[3],
              project_id: url.searchParams.get('project_id'),
              body,
              user,
              allowed,
            }),
          );
        if (
          url.pathname === '/api/project-documents' ||
          url.pathname.startsWith('/api/project-documents/')
        )
          return reply(
            req.method === 'POST' ? 201 : 200,
            await projectDocuments.handle({
              method: req.method,
              id: url.pathname.split('/')[3],
              project_id: url.searchParams.get('project_id'),
              body,
              user,
              allowed,
            }),
          );
        if (url.pathname === '/api/quality' || url.pathname.startsWith('/api/quality/'))
          return reply(
            req.method === 'POST' ? 201 : 200,
            await quality.handle({
              method: req.method,
              id: url.pathname.split('/')[3],
              body,
              user,
              allowed,
            }),
          );
        if (
          url.pathname === '/api/laboratory-tests' ||
          url.pathname.startsWith('/api/laboratory-tests/')
        )
          return reply(
            req.method === 'POST' ? 201 : 200,
            await laboratoryTests.handle({
              method: req.method,
              id: url.pathname.split('/')[3],
              body,
              user,
              allowed,
            }),
          );
        if (url.pathname === '/api/work-packages')
          return reply(200, await workPackages.handle({ method: req.method, body, user, allowed }));
        if (
          url.pathname === '/api/project-controls' ||
          url.pathname.startsWith('/api/project-controls/')
        )
          return reply(
            req.method === 'POST' ? 201 : 200,
            await projectControls.handle({
              path: url.pathname,
              method: req.method,
              body,
              user,
              allowed,
            }),
          );
        const poDocument = /^\/api\/procurement\/purchase-orders\/([^/]+)\/document$/.exec(
          url.pathname,
        );
        if (poDocument && ['GET', 'POST'].includes(req.method)) {
          if (!can(user, 'view:resource_costs')) fail('Purchase order cost access required', 403);
          const sending = req.method === 'POST';
          const checkingMail = !sending && url.searchParams.get('email') === '1';
          if ((sending || checkingMail) && !can(user, 'issue:purchase_orders'))
            fail('Purchase order issue access required', 403);
          const resources = await procurement.data(user, allowed),
            order = resources.purchase_orders.find((o) => o.id === poDocument[1]);
          if (!order) fail('Purchase order not found', 404);
          if (checkingMail) return reply(200, { mode: await emailSettings.documentMode() });
          const recipient = typeof body?.to === 'string' ? body.to.trim() : '';
          const message = typeof body?.message === 'string' ? body.message.trim() : '';
          if (sending) {
            if (!validEmailRecipient(recipient)) fail('Enter one valid recipient email address.');
            if (!message || message.length > 4000)
              fail('Enter an email message of up to 4000 characters.');
          }
          const request = resources.requests.find((r) => r.id === order.request_id),
            project = (await all('projects')).find((p) => p.id === order.project_id),
            file = await purchaseOrderDocument({
              order,
              request,
              project,
              branding,
              format: sending ? 'pdf' : url.searchParams.get('format') || 'pdf',
            });
          if (sending)
            return reply(
              200,
              await emailSettings.sendDocument({
                to: recipient,
                subject: ('Purchase order ' + order.po_no).replace(/[\r\n]/g, ' '),
                text: message,
                file,
              }),
            );
          res.writeHead(200, {
            'Content-Type': file.type,
            'Content-Length': file.buffer.length,
            'Content-Disposition':
              (url.searchParams.get('preview') === '1' ? 'inline' : 'attachment') +
              '; filename="' +
              file.filename +
              '"',
            'Cache-Control': 'private, no-store',
            'X-Content-Type-Options': 'nosniff',
          });
          return res.end(file.buffer);
        }
        if (url.pathname === '/api/procurement' || url.pathname.startsWith('/api/procurement/'))
          return reply(
            req.method === 'POST' ? 201 : 200,
            await procurement.handle({
              path: url.pathname,
              method: req.method,
              body,
              user,
              allowed,
            }),
          );
        if (url.pathname.startsWith('/api/task-files/') && req.method === 'GET') {
          const { meta, bytes } = await taskService.file(url.pathname.split('/')[3], user, allowed);
          res.writeHead(200, {
            'Content-Type': meta.type,
            'Content-Length': bytes.length,
            'Cache-Control': 'private, no-store',
            'X-Content-Type-Options': 'nosniff',
            'Content-Security-Policy': "sandbox; default-src 'none'",
            'Content-Disposition': "inline; filename*=UTF-8''" + encodeURIComponent(meta.name),
          });
          return res.end(bytes);
        }
        if (url.pathname === '/api/tasks' || url.pathname.startsWith('/api/tasks/'))
          return reply(
            req.method === 'POST' ? 201 : 200,
            await taskService.handle({
              path: url.pathname,
              method: req.method,
              body,
              user,
              allowed,
            }),
          );
        if (url.pathname === '/api/daily_reports' || url.pathname.startsWith('/api/daily_reports/'))
          return reply(
            req.method === 'POST' ? 201 : 200,
            await reportService.handle({
              path: url.pathname,
              method: req.method,
              body,
              user,
              allowed,
            }),
          );
        if (url.pathname === '/api/material-transfers')
          return reply(
            200,
            await materialTransfers.handle({ method: req.method, body, user, allowed }),
          );
        if (/^\/api\/projects\/[^/]+\/material-use$/.test(url.pathname))
          return reply(
            200,
            await materialUse.handle({
              method: req.method,
              project_id: url.pathname.split('/')[3],
              body,
              user,
              allowed,
            }),
          );
        if (/^\/api\/projects\/[^/]+\/payroll$/.test(url.pathname))
          return reply(
            200,
            await payroll.handle({
              method: req.method,
              project_id: url.pathname.split('/')[3],
              body,
              user,
              allowed,
            }),
          );
        if (url.pathname.startsWith('/api/payroll-files/') && req.method === 'GET') {
          const { meta, bytes } = await payroll.file(url.pathname.split('/')[3], user, allowed);
          res.writeHead(200, {
            'Content-Type': meta.type,
            'Content-Length': bytes.length,
            'Cache-Control': 'private, no-store',
            'X-Content-Type-Options': 'nosniff',
            'Content-Security-Policy': "sandbox; default-src 'none'",
            'Content-Disposition': "inline; filename*=UTF-8''" + encodeURIComponent(meta.name),
          });
          return res.end(bytes);
        }
        if (url.pathname === '/api/labour' || url.pathname.startsWith('/api/labour/'))
          return reply(
            req.method === 'POST' ? 201 : 200,
            await labour.handle({ path: url.pathname, method: req.method, body, user, allowed }),
          );
        if (
          req.method === 'GET' &&
          /^\/api\/commerce\/(finance-files|bank-statement-files)\/[^/]+$/.test(url.pathname)
        ) {
          const [, , , category, id] = url.pathname.split('/');
          const { meta, bytes } =
            category === 'finance-files'
              ? await commerce.treasuryFile(id, user, accountingAllowed)
              : await commerce.bankStatementFile(id, user);
          res.writeHead(200, {
            'Content-Type': meta.type,
            'Content-Length': bytes.length,
            'Cache-Control': 'private, no-store',
            'X-Content-Type-Options': 'nosniff',
            'Content-Security-Policy': "sandbox; default-src 'none'",
            'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(meta.name),
          });
          return res.end(bytes);
        }
        if (url.pathname === '/api/commerce' || url.pathname.startsWith('/api/commerce/')) {
          const result = await commerce.handle({
            path: url.pathname,
            method: req.method,
            body,
            user,
            allowed: accountingAllowed,
          });
          if (req.method === 'GET' && url.pathname === '/api/commerce') {
            const resources = await siteResources.data(user, accountingAllowed);
            result.maintenance_expenses = (resources.equipment_maintenance_requests || [])
              .filter((r) => r.status === 'Completed')
              .map((r) => ({
                ...r,
                equipment_name:
                  resources.equipment.find((e) => e.id === r.equipment_id)?.name || 'Equipment',
              }));
            result.fuel_expenses = (resources.equipment_fuel_requests || [])
              .filter((r) => r.status === 'Fulfilled' && !r.stock_movement_id)
              .map((r) => ({
                ...r,
                equipment_name:
                  resources.equipment.find((e) => e.id === r.equipment_id)?.name || 'Equipment',
              }));
          }
          return reply(req.method === 'POST' ? 201 : 200, result);
        }
        if (req.method === 'GET' && url.pathname === '/api/search')
          return reply(
            200,
            await workspaceSearch({
              user,
              scope,
              q: url.searchParams.get('q') || '',
              type: url.searchParams.get('type') || 'all',
              projectId: url.searchParams.get('project_id') || '',
              includeFilters: url.searchParams.get('include_filters') === '1',
              limit: url.searchParams.get('limit') || 30,
            }),
          );
        if (url.pathname === '/api/reminders/settings') {
          if (req.method === 'GET') return reply(200, await approvalReminders.settings());
          if (req.method === 'PATCH') return reply(200, await approvalReminders.save(user, body));
          fail('Method not allowed', 405);
        }
        if (req.method === 'GET' && url.pathname === '/api/reminders') {
          const policy = await approvalReminders.settings();
          const items = (
            await approvalReminders.decorate(await attention(user, scope), policy)
          ).filter((item) => item.review_required);
          return reply(200, { policy, items, can_manage: user.role === 'director' });
        }
        if (req.method === 'GET' && url.pathname === '/api/attention')
          return reply(200, await approvalReminders.decorate(await attention(user, scope)));
        if (req.method === 'GET' && url.pathname.startsWith('/api/records/')) {
          const table = url.pathname.split('/')[3];
          if (!tables.includes(table)) fail('Register not found', 404);
          if (['materials', 'equipment'].includes(table))
            fail('Use the site resources register', 400);
          if (!canReadRegister(user, table)) fail('Register access denied', 403);
          const result = await records.page(table, {
            scope: table === 'expenses' ? accountingScope : scope,
            includeUnassigned: table !== 'expenses' && ['director', 'hr'].includes(user.role),
            projectId: url.searchParams.get('project_id'),
            recordId: url.searchParams.get('record_id'),
            from: url.searchParams.get('from'),
            to: url.searchParams.get('to'),
            limit: url.searchParams.get('limit'),
            offset: url.searchParams.get('offset'),
            search: url.searchParams.get('search'),
          });
          result.records = result.records.map((row) => publicRecord(table, row, user));
          return reply(200, result);
        }
        if (url.pathname === '/api/data' && req.method === 'GET')
          return reply(
            200,
            await overviewData({
              records,
              scope,
              accountingScope:
                url.searchParams.get('context') === 'accounts' &&
                ['view:commerce', 'view:expenses', 'view:project_costs'].some((permission) =>
                  can(user, permission),
                )
                  ? accountingScope
                  : scope,
              user,
              include: url.searchParams.get('include'),
              siteResources,
              timelineService,
              taskService,
            }),
          );
        if (url.pathname === '/api/access-catalog' && req.method === 'GET')
          return reply(200, {
            role_defaults: roleDefaults,
            permission_labels: permissionLabels,
            head_office_accountant_defaults: headOfficeAccountantDefaults,
          });
        if (url.pathname === '/api/users' || url.pathname.startsWith('/api/users/')) {
          if (user.role !== 'director') fail('Only directors can manage user access', 403);
          const users = await all('users'),
            members = await all('project_members');
          if (req.method === 'GET' && url.pathname === '/api/users')
            return reply(
              200,
              users.map((u) => publicUser(u, members)),
            );
          if (req.method === 'POST' && url.pathname === '/api/users') {
            const saved = await saveUser({ pool, memory, body, hash, actor: user });
            await persistLocalUsers();
            return reply(201, saved);
          }
          if (req.method === 'POST' && url.pathname.endsWith('/reset-password')) {
            const id = url.pathname.split('/')[3],
              existing = users.find((u) => u.id === id);
            if (!existing) fail('User not found', 404);
            const result = await security.resetUserPassword(user, existing, body, req);
            return reply(200, result);
          }
          if (req.method === 'PATCH') {
            const id = url.pathname.split('/')[3],
              existing = users.find((u) => u.id === id);
            if (!existing) fail('User not found', 404);
            const saved = await saveUser({ pool, memory, body, existing, hash, actor: user });
            await persistLocalUsers();
            if (!saved.active) await security.revokeAll(saved.id);
            return reply(200, saved);
          }
          fail('Method not allowed', 405);
        }
        const [, , table, id] = url.pathname.split('/');
        if (!tables.includes(table)) fail('Not found', 404);
        if (req.method === 'POST') {
          if (table === 'projects' && !can(user, 'view:project_values'))
            fail('Project value access is required to create projects', 403);
          if (!can(user, 'create:' + table)) fail('Your role cannot create this record', 403);
          const row = validate(table, body);
          if (
            row.project_id &&
            (!allowed(row.project_id) ||
              !(await all('projects')).some((p) => p.id === row.project_id))
          )
            fail('Project access denied', 403);
          if (['daily_reports', 'expenses'].includes(table)) row.submitted_by = user.id;
          if (table === 'attendance') row.created_by = user.id;
          if (table === 'projects') row.opening_progress = projectOpeningProgress(body, row, user);
          if (table === 'projects' && !live) await timelineService.saveLocalProject(row);
          else await insert(table, row);
          if (live)
            await pool.query(
              'INSERT INTO audit_log(user_id,action,entity,entity_id) VALUES($1,$2,$3,$4)',
              [user.id, 'create', table, row.id],
            );
          return reply(
            201,
            table === 'projects'
              ? projectForUser(user, {
                  ...row,
                  progress: row.opening_progress?.percent ?? row.progress,
                })
              : row,
          );
        }
        if (req.method === 'PATCH' && id) {
          const row = (await all(table)).find((r) => r.id === id);
          if (!row) fail('Not found', 404);
          if (!allowed(row.project_id || row.id)) fail('Project access denied', 403);
          if (
            table === 'projects' &&
            url.pathname === '/api/projects/' + id + '/opening-progress'
          ) {
            if (!can(user, 'create:projects') && !can(user, 'manage:timeline'))
              fail('Project progress management access denied', 403);
            const opening = projectOpeningProgress(body, row, user);
            if (!opening) fail('Enter an opening percentage and date.');
            await timelineService.updateOpeningProgress(row, opening, user);
            return reply(200, { opening_progress: opening });
          }
          let patch = {};
          if (['daily_reports', 'expenses'].includes(table)) {
            if (!can(user, 'approve:' + table)) fail('Approval access denied', 403);
            if (row.status !== 'Pending') fail('Record already reviewed', 409);
            if (user.id && !canReviewSubmission(user, row.submitted_by))
              fail('A different authorized user must review this record', 403);
            if (!['Approved', 'Rejected'].includes(body.status)) fail('Invalid status');
            patch.status = body.status;
            Object.assign(patch, {
              reviewed_by: user.id,
              reviewed_at: new Date().toISOString(),
            });
            if (table === 'expenses') patch.review_note = String(body.note || '').slice(0, 1000);
          } else if (table === 'tasks') {
            if (!can(user, 'create:tasks')) fail('Access denied', 403);
            if (!['To do', 'In progress', 'Done'].includes(body.status)) fail('Invalid status');
            patch.status = body.status;
          } else fail('Update unsupported', 405);
          await update(table, id, patch);
          if (live)
            await pool.query(
              'INSERT INTO audit_log(user_id,action,entity,entity_id) VALUES($1,$2,$3,$4)',
              [user.id, 'review:' + patch.status, table, id],
            );
          return reply(200, { ok: true });
        }
        fail('Method not allowed', 405);
      } catch (e) {
        logError(e, req);
        reply(e.status || 500, {
          error: e.status
            ? e.message
            : 'Server error. Contact support with request ' + req.requestId + '.',
          request_id: req.requestId,
        });
      }
    }),
  ),
);
const listenHost = process.env.HOST || '127.0.0.1';
const gt06Listener =
  gt06Port === null
    ? null
    : await startGt06Listener({
        host: process.env.GPS_GT06_HOST || '127.0.0.1',
        port: gt06Port,
        record: (...data) => writeGate.runWrite(() => vehicleMonitoring.recordGt06(...data)),
        onError: logError,
      });
if (gt06Listener) console.info('Nirman GT06 receiver listening on TCP port ' + gt06Port);
server.listen(Number(process.env.PORT) || 3000, listenHost, () =>
  console.log(
    `Nirman running on ${listenHost}:${process.env.PORT || 3000} (${live ? 'PostgreSQL' : 'demo; accounts saved locally'})`,
  ),
);

server.on('error', (error) => {
  logError(error);
  process.exitCode = 1;
  gt06Listener?.close().catch((error) => logError(error));
  pool?.end().catch((error) => logError(error));
});
server.headersTimeout = 35000;
server.requestTimeout = 120000;
function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  const deadline = setTimeout(() => process.exit(1), 25000);
  deadline.unref();
  const gpsClosing = gt06Listener?.close().catch((error) => logError(error));
  server.close(async () => {
    try {
      await gpsClosing;
      await pool?.end();
      clearTimeout(deadline);
      process.exit(0);
    } catch {
      process.exit(1);
    }
  });
  server.closeIdleConnections?.();
}
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
