import { workStageComplete, workStageOptions, workStageRunning } from './work-stage-selection.js';
import { canReviewSubmission } from './review-access.js';
import { formatAmount, formatNpr, formatQuantity } from './ui-utils.js';
import { mountPortfolio } from './portfolio-review.js?v=portfolio-cards1';
import { pageRoute, readNavigationRoute } from './navigation-state.js?v=procurement-nav1';
import { openWorkspaceSearch } from './workspace-search-ui.js?v=site-advance-search1';
import { openApprovalReminders } from './approval-reminders-ui.js?v=own-review1';
import { loadApprovalWorkflows } from './approval-workflows-ui.js';
import { loadEmailSettings } from './email-settings-ui.js';
import { loadCashForecast } from './cash-forecast-ui.js';
import { loadSiteReportBuilder } from './site-report-builder-ui.js?v=running-packages1';
import { loadCorrespondence } from './correspondence-ui.js?v=own-review1';
import { createOfflineField } from './offline-field.js';
let pendingSearchDocument = null;
import { mountPersonalDashboard } from './dashboard-customize.js';
let dashboardLayout = null;
let refreshGeneration = 0;
let projectListOnly = false;
let projectPortfolioView = 'register';
let projectPortfolioStatus = '';
let portfolioSummary = null;
import { createRegisterPage } from './register-page.js?v=site-advance-search1';
import {
  bindExpenseFunding,
  expenseFundingLabel,
  expenseFundingSummary,
  expensePaymentAction,
  expensePaymentStatus,
  openExpensePayment,
} from './expense-funding-ui.js';
const registerPage = createRegisterPage();
const pagedTable = () => ({ 'Daily progress': 'daily_reports', Finance: 'expenses' })[page];
let attentionItems = [];
let siteReportEntry;
import { loadScreenData, overviewIncludes } from './screen-data.js';
import { loadStageWorkspace } from './stage-workspace.js?v=running-packages1';
import { loadProjectDocuments } from './project-documents-ui.js?v=running-packages1';
import {
  attendanceDashboard,
  openDashboardAttendance,
} from './attendance-dashboard.js?v=running-packages1';
import {
  notificationPanel,
  bindNotifications,
  insuranceDeadlineMarkup,
  readNotifications,
} from './notifications-ui.js?v=insurance-overdue1';
import {
  stageFinish,
  stageDayCount,
  stageCalendars,
  stageStartOnOrAfter,
} from './stage-calendar.js?v=stage-start1';
import {
  percent as sharePercent,
  progressPoints,
  stagePackageModel,
  packageRowsByStatus,
} from './stage-packages.js?v=running-packages1';
import { buildGanttModel, shiftDate } from './gantt.js?v=1';
import { loadSystemBackups } from './system-backups-ui.js?v=postgreslive1';
import { installFieldDrafts } from './field-drafts.js?v=machineretry1';
import { loadSafety } from './safety-ui.js?v=own-review1';
import { loadQuality, selectQualitySection } from './quality-ui.js?v=own-review1';
import { loadCostReconciliation } from './cost-reconciliation-ui.js?v=commercialposition1';
import { openLabourToday } from './labour-today.js?v=work-stage1';
import {
  expenseReviewPanel,
  bindExpenseReview,
  pendingEquipmentExpenseCount,
} from './expense-review-ui.js?v=verified-expense1';
import { addPartyLookup } from './party-picker.js';
import {
  projectOpeningSetup,
  projectOpeningSummary,
  editProjectOpening,
} from './project-opening-ui.js';
import { selectSingleAssignments } from './assignment-defaults.js?v=1';
import { openTask } from './tasks-ui.js?v=fielddrafts1';
import { openReport } from './reports-ui.js?v=own-review1';
import {
  labourView,
  bindLabour,
  openWorkerDetail,
  selectLabourSection,
  editWorkerProfile,
} from './labour-ui.js?v=running-packages1';
import {
  siteResourcesView,
  bindSiteResources,
  equipmentRequestsPanel,
  openEquipmentRecord,
  selectMaterialSection,
} from './site-resources-ui.js?v=running-packages1';
import { controlsView, bindControls } from './project-controls-ui.js?v=running-packages1';
import {
  procurementView,
  bindProcurement,
  materialRequestReviewAction,
  canReviewSupplierAward,
} from './procurement-ui.js?v=running-packages1';
import {
  enhanceDataTables,
  prepareMobileTables,
  revealTableRow,
} from './data-tables.js?v=workspace-readability1';
let projectDashboardState = readNavigationRoute(location.hash).project;
const projectMaterialSections = new Map();
let qualityData = { records: [] };
let safetyData = { records: [] };
let workPackageData = { packages: [], links: [], can_allocate: false };
let todoScope = 'mine';
let taskStatusTab = 'ongoing';
let timelineData = [];
let labourData = { workers: [], attendance: [], payments: [], can_view_pay: false };
let resourceData = {
  materials: [],
  material_transactions: [],
  equipment: [],
  equipment_logs: [],
  can_view_cost: false,
};
let controlsData = {
  cost_codes: [],
  boq_items: [],
  measurements: [],
  can_view_values: false,
  can_manage: false,
  can_measure: false,
  can_approve: false,
};
let procurementData = {
  requests: [],
  purchase_orders: [],
  goods_receipts: [],
  can_view_cost: false,
  can_request: false,
  can_verify: false,
  can_approve: false,
  can_order: false,
  can_receive: false,
};
import { securityView, bindSecurity } from './security-ui.js?v=head-office1';
import { mountSiteAdvances } from './site-advances-ui.js?v=own-review1';
import { mountVehicleMonitoring } from './vehicle-monitoring-ui.js?v=live-gps1';
let securityData = { sessions: [], events: [], policy: { idle_minutes: 30, absolute_hours: 8 } };
import {
  commerceView,
  bindCommerce,
  openBillRecord,
  openEquipmentWorkBill,
  selectAccountSection,
} from './commerce-ui.js?v=verified-expense1';
let commerceData = { parties: [], bills: [], payments: [], allocations: [] };
import {
  staffTeamsView,
  openUserEditor,
  openUserPasswordReset,
} from './user-access.js?v=own-review1';
let teamUsers = [],
  accessCatalog = {},
  staffTeamsTab = 'accounts';
let aiSettings = {
    enabled: false,
    base_url: 'http://127.0.0.1:8080/v1',
    model: 'local-model',
    language: 'English and Nepali',
    timeout_seconds: 45,
  },
  aiEvents = [],
  aiChat = [];
const $ = (s) => document.querySelector(s);
let data = {},
  session = {},
  page = readNavigationRoute(location.hash).page,
  filter = '',
  search = '',
  tab = 'daily_reports',
  dashboardFrom = '',
  dashboardTo = '';
let branding = { company_name: 'Nirman', tagline: 'CONSTRUCTION OS', logo: '' };
const savedSidebar = localStorage.getItem('nirman-sidebar');
const mobileViewport = globalThis.matchMedia?.('(max-width: 750px)');
let sidebarCollapsed = Boolean(mobileViewport?.matches) || savedSidebar === 'collapsed';
mobileViewport?.addEventListener('change', ({ matches }) => {
  const register = document.querySelector('#project-register');
  if (matches && register) register.open = true;
});
const icons = {
  grid: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  projects: 'M3 7h7l2 2h9v11H3z M3 7V4h7l2 3',
  report: 'M6 3h9l4 4v14H6z M9 11h7 M9 15h7 M9 18h4',
  staff:
    'M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2 M12 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M17 4a4 4 0 0 1 0 8 M23 21v-2a4 4 0 0 0-3-3.87',
  labour: 'M4 21v-5h16v5 M6 12V9a6 6 0 0 1 12 0v3 M3 12h18 M10 3v6 M14 3v6',
  materials: 'm12 3 9 5-9 5-9-5z M3 8v10l9 5 9-5V8 M12 13v10',
  equipment:
    'M3 16V9h12v7 M15 12h4l3 4v3h-3 M7 19h8 M7 19a2 2 0 1 1-4 0 2 2 0 0 1 4 0 M19 19a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
  finance: 'M3 5h18v15H3z M3 9h18 M15 15h3',
  tasks: 'M9 5H5v16h15V5h-4 M9 3h7v5H9z M9 14l2 2 4-4',
  check: 'm5 12 4 4L19 6',
  plus: 'M12 5v14 M5 12h14',
  bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9 M10 21h4',
  arrow: 'M5 12h14 M14 7l5 5-5 5',
  download: 'M12 3v12 m-5-5 5 5 5-5 M4 16v5h16v-5',
  pin: 'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0 M15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  settings:
    'M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8 M12 2v3 M12 19v3 M2 12h3 M19 12h3 M5 5l2 2 M17 17l2 2 M5 19l2-2 M17 7l2-2',
};
const icon = (n) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[n] || icons.grid}"/></svg>`;
const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const money = formatNpr;
const crore = (v) => formatAmount(v / 10000000) + ' Cr';
const date = (v) => String(v || '').slice(0, 10);
const today = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kathmandu',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
const badge = (s) => `<span class="badge ${esc(String(s).replaceAll(' ', '-'))}">${esc(s)}</span>`;
const project = (id) => (data.projects || []).find((p) => p.id === id);
const pname = (id) => project(id)?.name || 'Head office';
const fieldDrafts = installFieldDrafts({
  root: document.querySelector('#modal-root'),
  user: () => session.user,
});
const offlineField = createOfflineField({
  toast,
  refresh,
  projectName: (id) => (id ? pname(id) : ''),
  openReceipt: (path, id) => (path === 'tasks' ? viewTask(id) : viewReport(id)),
});
async function api(path, method = 'GET', body) {
  const draft = fieldDrafts.capture(path, method);
  if (draft?.submission_id) body = { ...body, submission_id: draft.submission_id };
  try {
    const result = await offlineField.call(path, method, body, async (prepared) => {
      const r = await fetch('/api/' + path, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(session.csrf_token ? { 'X-CSRF-Token': session.csrf_token } : {}),
        },
        ...(prepared ? { body: JSON.stringify(prepared) } : {}),
      });
      const response = await r.json();
      if (!r.ok) {
        if (r.status === 401 && path !== 'login' && session.user) {
          signOutView(false, true);
          toast('Session ended. Please sign in again.');
        }
        throw Error(response.error);
      }
      return response;
    });
    fieldDrafts.finish(draft, true);
    return result;
  } catch (error) {
    fieldDrafts.finish(draft, false);
    if (draft && error instanceof TypeError)
      throw Error(
        'Request confirmation was not received. Check saved records before retrying; your text draft is kept on this device.',
        { cause: error },
      );
    throw error;
  }
}
let toastTimer;
function toast(message, requestedType) {
  const text = String(message || ''),
    inferred = /error|failed|unable|invalid|denied|not found|cannot|unavailable|ended/i.test(text)
      ? 'error'
      : /warning|check |choose |select |add .* first|no .* available|pending|offline|must |required|rejected|voided/i.test(
            text,
          )
        ? 'warning'
        : /saved|created|updated|recorded|approved|completed|uploaded|submitted|verified|successful|recovered|synchronized|reset/i.test(
              text,
            )
          ? 'success'
          : 'info',
    type = ['success', 'error', 'warning', 'info'].includes(requestedType)
      ? requestedType
      : inferred,
    element = $('#toast');
  clearTimeout(toastTimer);
  element.className = 'toast-' + type;
  element.dataset.type = type;
  element.setAttribute('role', type === 'error' ? 'alert' : 'status');
  element.setAttribute('aria-live', type === 'error' ? 'assertive' : 'polite');
  element.textContent = text;
  element.style.display = 'flex';
  toastTimer = setTimeout(
    () => {
      element.style.display = 'none';
    },
    type === 'error' ? 6000 : 4000,
  );
}
const navPrimary = [
  ['Dashboard', 'grid'],
  ['Projects', 'projects'],
  ['Tasks', 'tasks'],
  ['Approvals', 'check'],
  ['Site advances', 'finance'],
];
const procurementSubpages = [
  ['Purchase orders', 'report', 'PO'],
  ['Goods receipts', 'check', 'Receipt'],
];
const isProcurementSubpage = (name) => procurementSubpages.some(([subpage]) => name === subpage);
const isProcurementPage = (name) => name === 'Procurement' || isProcurementSubpage(name);
let procurementNavExpanded = isProcurementPage(page);

const navGroups = [
  [
    'Site operations',
    [
      ['Labour & attendance', 'labour'],
      ['Materials', 'materials'],
      ['Equipment', 'equipment'],
      ['Vehicle monitoring', 'equipment'],
      ['Procurement', 'materials'],
      ['Quality & inspections', 'check'],
      ['Safety & risks', 'check'],
      ['Site report builder', 'report'],
      ['RFIs & submittals', 'report'],
    ],
  ],
  [
    'Commercial',
    [
      ['Project controls', 'check'],
      ['Accounts', 'finance'],
      ['Finance', 'finance'],
      ['Cash forecasting', 'finance'],
    ],
  ],
  [
    'Management',
    [
      ['Staff & teams', 'staff'],
      ['AI Assistant', 'report'],
    ],
  ],
];
function pageAllowed(name) {
  if (isProcurementSubpage(name)) return pageAllowed('Procurement');
  if (['Dashboard', 'Profile'].includes(name)) return true;
  if (name === 'Settings') return session.user?.role === 'director';
  const any = (...permissions) => permissions.some(uiCan);
  const rules = {
    Projects: () =>
      any(
        'comment:stages',
        'view:documents',
        'create:projects',
        'manage:timeline',
        'manage:boq',
        'view:project_values',
      ) ||
      (uiCan('view:commerce') && uiCan('view:expenses')),
    'Daily progress': () => any('create:daily_reports', 'approve:daily_reports'),
    'Site report builder': () =>
      any('create:daily_reports', 'verify:site_reports', 'approve:daily_reports'),
    'RFIs & submittals': () => uiCan('view:correspondence'),
    'Safety & risks': () => uiCan('view:safety'),
    'Quality & inspections': () => uiCan('view:quality'),
    Tasks: () => any('create:tasks', 'comment:tasks'),
    Approvals: () =>
      any(
        'approve:daily_reports',
        'approve:expenses',
        'verify:procurement',
        'approve:procurement',
        'approve:measurements',
        'approve:equipment_logs',
        'approve:sourcing',
        'approve:client_certificates',
        'allocate:equipment',
      ),
    'Labour & attendance': () => any('view:labour', 'create:attendance', 'manage:labour'),
    Materials: () =>
      any(
        'create:materials',
        'receive:goods',
        'record:material_use',
        'manage:material_use',
        'record:stock_counts',
        'approve:stock_counts',
        'request:stock_use',
        'issue:stock_use',
        'create:procurement',
        'verify:procurement',
        'approve:procurement',
        'issue:purchase_orders',
        'manage:sourcing',
        'approve:sourcing',
      ),
    Equipment: () =>
      any(
        'create:equipment',
        'request:equipment',
        'allocate:equipment',
        'submit:equipment_logs',
        'approve:equipment_logs',
      ),
    'Vehicle monitoring': () => any('view:vehicle_monitoring', 'manage:vehicle_trackers'),
    Procurement: () =>
      any(
        'request:stock_use',
        'issue:stock_use',
        'create:procurement',
        'verify:procurement',
        'approve:procurement',
        'issue:purchase_orders',
        'receive:goods',
        'manage:sourcing',
        'approve:sourcing',
      ),
    'Project controls': () =>
      any(
        'manage:boq',
        'measure:boq',
        'approve:measurements',
        'prepare:client_certificates',
        'approve:client_certificates',
      ),
    'Site advances': () =>
      session.user?.role === 'project_manager' ||
      (session.user?.head_office_accounts && uiCan('view:commerce')) ||
      any('issue:site_advances', 'approve:site_advances'),
    Accounts: () => uiCan('view:commerce'),
    Finance: () => uiCan('view:expenses'),
    'Cash forecasting': () => uiCan('view:project_costs'),
    'Staff & teams': () => uiCan('create:staff'),
    'AI Assistant': () => any('create:daily_reports', 'comment:tasks', 'create:tasks'),
  };
  return rules[name]?.() ?? false;
}
function navButton([name, iconName, label = name], pending) {
  return `<button class="nav-item ${page === name ? 'active' : ''}" data-page="${name}" title="${name}" aria-label="${label}"${page === name ? ' aria-current="page"' : ''}>${icon(iconName)}<span class="nav-text">${label}</span>${name === 'Approvals' && pending ? `<span class="count">${pending}</span>` : ''}</button>`;
}
function sidebarNav(pending) {
  const activeItem = isProcurementPage(page) ? 'Procurement' : page;
  const primary = navPrimary.filter(([name]) => pageAllowed(name)),
    groups = navGroups
      .map(([label, items]) => [label, items.filter(([name]) => pageAllowed(name))])
      .filter(([, items]) => items.length);
  const groupItem = (item) =>
    item[0] === 'Procurement'
      ? `<div class="procurement-nav"><div class="procurement-nav-row">${navButton(item, pending)}
          <button type="button" class="procurement-nav-toggle" data-procurement-nav-toggle aria-label="Procurement sections" aria-expanded="${procurementNavExpanded}" aria-controls="procurement-nav-sections"><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6"><path d="m4 6 4 4 4-4"/></svg></button>
        </div><div class="procurement-nav-sections" id="procurement-nav-sections" ${procurementNavExpanded ? '' : 'hidden'}>${procurementSubpages.map((subpage) => navButton(subpage, pending)).join('')}</div></div>`
      : navButton(item, pending);
  return `<div class="nav-label">WORKSPACE</div><nav class="sidebar-nav">${primary.map((item) => navButton(item, pending)).join('')}${groups.map(([label, items]) => `<details class="nav-group" ${items.some(([name]) => name === activeItem) ? 'open' : ''}><summary><span>${label}</span><i aria-hidden="true">⌄</i></summary><div class="nav-group-items">${items.map(groupItem).join('')}</div></details>`).join('')}</nav>`;
}
const companyAccounting = () =>
  session.user?.role === 'director' || session.user?.head_office_accounts === true;
const canConfirmExpensePayment = () => companyAccounting() && uiCan('create:payments');
const expenseReviewAvailable = (row) =>
  row.funding_source !== 'site_advance' &&
  (row.funding_source !== 'head_office' || companyAccounting());

function pendingApprovalCounts() {
  const commercialRows = [
    ...(uiCan('approve:measurements') ? controlsData.measurements || [] : []),
    ...(uiCan('approve:measurements') ? controlsData.variations || [] : []),
    ...(uiCan('approve:measurements') && uiCan('view:project_values')
      ? controlsData.subcontract_claims || []
      : []),
    ...(uiCan('approve:measurements') ? controlsData.subcontract_measurements || [] : []),
    ...(uiCan('approve:client_certificates') ? controlsData.client_certificates || [] : []),
  ];
  return {
    site_report_packages: attentionItems.filter((item) => item.kind === 'site-report-approval')
      .length,
    daily_reports: uiCan('approve:daily_reports')
      ? (data.daily_reports || []).filter(
          (row) =>
            row.status === 'Pending' &&
            canReviewSubmission(session.user, row.submitted_by, row.updated_by),
        ).length
      : 0,
    commercial_reviews: commercialRows.filter(
      (row) => row.status === 'Pending' && canReviewSubmission(session.user, row.submitted_by),
    ).length,
    supplier_awards: (procurementData.rfqs || []).filter((rfq) =>
      canReviewSupplierAward(rfq, procurementData, session.user),
    ).length,
    expenses: uiCan('approve:expenses')
      ? (data.expenses || []).filter(
          (row) =>
            row.status === 'Pending' &&
            canReviewSubmission(session.user, row.submitted_by) &&
            expenseReviewAvailable(row) &&
            (!row.approval_flow || row.approval_flow.can_review),
        ).length
      : 0,
    equipment_requests: uiCan('allocate:equipment')
      ? (resourceData.equipment_requests || []).filter((request) => request.can_review).length
      : 0,
    equipment_logs: uiCan('approve:equipment_logs')
      ? (resourceData.equipment_logs || []).filter(
          (row) =>
            row.approval_status === 'Pending' && canReviewSubmission(session.user, row.created_by),
        ).length
      : 0,
    fuel_requests: uiCan('approve:equipment_logs')
      ? (resourceData.equipment_fuel_requests || []).filter((row) => row.can_approve).length
      : 0,
    maintenance_requests: uiCan('approve:equipment_logs')
      ? (resourceData.equipment_maintenance_requests || []).filter((row) => row.can_approve).length
      : 0,
    expense_verification: pendingEquipmentExpenseCount({
      fuel: resourceData.equipment_fuel_requests,
      maintenance: resourceData.equipment_maintenance_requests,
      reviews: resourceData.equipment_expense_reviews,
      can: uiCan,
      user: session.user,
    }),
    material_requests: (procurementData.requests || []).filter((request) =>
      materialRequestReviewAction(request, procurementData, session.user),
    ).length,
  };
}
function render() {
  if (!(page === 'Projects' && projectDashboardState) && location.hash !== pageRoute(page))
    history.replaceState(null, '', pageRoute(page));
  const pending = Object.values(pendingApprovalCounts()).reduce((total, count) => total + count, 0);
  $('#app').innerHTML =
    `<div class="layout ${sidebarCollapsed ? 'sidebar-collapsed' : ''}"><aside class="sidebar" id="workspace-sidebar"><div class="brand">${branding.logo ? `<img class="company-logo" src="${esc(branding.logo)}" alt="Company logo">` : `<div class="brandmark">${esc(branding.company_name[0] || 'N')}</div>`}<div class="brand-copy">${esc(branding.company_name)}<small>${esc(branding.tagline)}</small></div></div>${sidebarNav(pending)}</aside><button type="button" class="sidebar-scrim" aria-label="Close navigation menu" tabindex="-1"></button><main class="main"><header class="topbar"><div class="topbar-start"><button id="sidebar-toggle" class="menu-toggle" aria-label="Toggle sidebar" aria-controls="workspace-sidebar" aria-expanded="${!sidebarCollapsed}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 6h16M4 12h16M4 18h16"/></svg></button><div class="breadcrumb">Workspace <b>/ &nbsp;${esc(page)}</b></div></div><div class="top-actions"><button type="button" class="workspace-tool" id="workspace-search" aria-label="Search workspace" title="Search workspace (Ctrl/⌘ K)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/></svg><span class="workspace-tool-label">Search</span></button><button type="button" class="workspace-tool" id="approval-reminders" aria-label="Approval reminders"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg><span class="workspace-tool-label">Reminders</span><span class="reminder-count" id="approval-reminder-count" ${attentionItems.some((item) => item.review_required && item.reminder_stage !== 'pending') ? '' : 'hidden'}>${attentionItems.filter((item) => item.review_required && item.reminder_stage !== 'pending').length}</span></button><span class="date">${new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kathmandu', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date())} &nbsp; · &nbsp; Nepal</span>${notificationPanel(attentionRequiredHtml(true), readNotifications(session.user.id))}<details class="account-menu"><summary aria-label="Open account menu"><span class="avatar">${esc(
      session.user.name
        .split(' ')
        .map((x) => x[0])
        .join('')
        .slice(0, 2),
    )}</span><span class="account-menu-name">${esc(session.user.name)}</span><span class="account-chevron">⌄</span></summary><div class="account-popover"><div class="account-summary"><span class="avatar">${esc(
      session.user.name
        .split(' ')
        .map((x) => x[0])
        .join('')
        .slice(0, 2),
    )}</span><div><strong>${esc(session.user.name)}</strong><small>${esc(session.user.head_office_accounts ? 'Head Office Accountant' : session.user.role.replaceAll('_', ' '))}</small></div></div><button type="button" data-page="Profile">${icon('staff')}<span><strong>My profile</strong><small>Personal details and security</small></span></button>${pageAllowed('Settings') ? `<button type="button" data-page="Settings">${icon('settings')}<span><strong>Settings & access</strong><small>Company settings and recovery</small></span></button>` : ''}<button type="button" id="field-sync-menu">Field sync and receipts</button><button type="button" id="account-logout" class="account-logout"><span class="account-logout-icon">↗</span><span><strong>Log out</strong><small>End this session securely</small></span></button></div></details></div></header><div class="content">${session.mode === 'demo' ? '<div class="demo-banner">◉ &nbsp; Demo workspace · Accounts saved locally <span>Other demo records reset on restart</span></div>' : ''}${
      page === 'Dashboard'
        ? '<div id="personal-dashboard">' +
          dashboardForUser() +
          attendanceDashboard({
            records: labourData,
            projects: data.projects,
            can: uiCan,
            day: today(),
          }) +
          attentionRequiredHtml() +
          '</div>' +
          (pageAllowed('Vehicle monitoring') ? '<section id="vehicle-dashboard"></section>' : '')
        : page === 'Projects'
          ? projectDashboardState
            ? '<div id="project-dashboard-host"></div>'
            : projectsView()
          : page === 'Labour & attendance'
            ? labourView({
                records: labourData,
                groups: data.attendance,
                projects: data.projects,
                branding,
                can: uiCan,
                api,
                render,
                modal,
                close,
                refresh,
                toast,
                enhanceDataTables,
                csrf: session.csrf_token,
              })
            : page === 'Materials' || page === 'Equipment'
              ? siteResourcesView({
                  page,
                  records: resourceData,
                  projects: data.projects,
                  can: uiCan,
                  user: session.user,
                  procurement: procurementData,
                })
              : page === 'Safety & risks'
                ? '<section id="safety-host"></section>'
                : page === 'Quality & inspections'
                  ? '<section id="quality-host"></section>'
                  : page === 'Vehicle monitoring'
                    ? '<section id="vehicle-monitoring"><div class="page-heading"><h1>Vehicle monitoring</h1></div><p role="status">Loading GPS status…</p></section>'
                    : page === 'Site advances'
                      ? '<section id="site-advances"><div class="page-heading"><h1>Site advances</h1></div><p role="status">Loading site advances…</p></section>'
                      : page === 'Profile'
                        ? securityView({ user: session.user, ...securityData })
                        : page === 'Settings'
                          ? settingsView()
                          : page === 'Accounts'
                            ? commerceView({
                                user: session.user,
                                records: { ...commerceData, expenses: data.expenses || [] },
                                projects: data.projects,
                                branding,
                                can: uiCan,
                                api,
                                render,
                                modal,
                                close,
                                refresh,
                                toast,
                                onUpdate: (updated) => {
                                  commerceData = updated;
                                },
                              })
                            : recordsView()
    }<footer class="footer"><span>© ${new Date().getFullYear()} ${esc(branding.company_name)} · Built for the way Nepal builds.</span><span>${session.mode === 'demo' ? 'Demo mode &nbsp; · &nbsp; ' : ''}All amounts in NPR</span></footer></div></main></div>`;
  if (page === 'Dashboard')
    mountPersonalDashboard({
      root: document.querySelector('#personal-dashboard'),
      layout: dashboardLayout,
      api,
      modal,
      close,
      toast,
      onSaved: (saved) => {
        dashboardLayout = saved;
        render();
      },
    });
  const pageReady = bind();
  const syncMenu = document.querySelector('#field-sync-menu');
  if (syncMenu) syncMenu.onclick = () => offlineField.open();
  if (page === 'Projects' && !projectDashboardState) {
    const portfolio = document.querySelector('.project-portfolio');
    const review = portfolio.querySelector('#portfolio-review');
    const views = portfolio.querySelectorAll('[data-portfolio-view]');
    views.forEach((button) => {
      button.onclick = () => {
        projectPortfolioView = button.dataset.portfolioView;
        portfolio.dataset.activeView = projectPortfolioView;
        views.forEach((view) => {
          view.setAttribute('aria-pressed', String(view === button));
        });
      };
    });
    portfolio.querySelector('#portfolio-status').onchange = (event) => {
      projectPortfolioStatus = event.target.value;
      render();
      document.querySelector('#portfolio-status')?.focus({ preventScroll: true });
    };
    portfolio.querySelector('[data-clear-portfolio]')?.addEventListener('click', () => {
      search = filter = projectPortfolioStatus = '';
      render();
      document.querySelector('#search')?.focus({ preventScroll: true });
    });
    mountPortfolio(review, {
      api,
      openProject: openProjectWorkspace,
      openSource: openNotification,
      toast,
      projectIds: new Set(filteredPortfolioProjects().map((project) => project.id)),
      context: {
        projects: data.projects,
        can: uiCan,
        refresh,
        summary: portfolioSummary,
        updateSummary: (s) => {
          portfolioSummary = s;
        },
      },
    }).catch((error) => {
      review.textContent = error.message;
    });
  }
  if (page === 'Projects' && projectDashboardState) {
    const state = projectDashboardState;
    return openProjectWorkspace(state.id, state.selected, state.from, state.to);
  }
  return pageReady;
}
function uiCan(permission) {
  return (
    session.user.role === 'director' ||
    (session.user.effective_permissions || []).includes(permission)
  );
}
function heading(title, sub, action = '', label = '') {
  action = action && uiCan('create:' + action) ? action : '';
  const add = action
    ? `<button class="btn" data-create="${action}">${icon('plus')}${label}</button>`
    : '';
  const expenseAction = action === 'expenses';
  const actions = `<details class="page-action-menu" ${typeof matchMedia !== 'function' || !matchMedia('(max-width: 750px)').matches ? 'open' : ''}><summary>Actions</summary><div class="actions"><button class="btn secondary" id="export">${icon('download')}Export report</button>${expenseAction ? '' : add}</div></details>`;
  return `<div class="page-heading"><div><h1>${title}</h1><p class="sub">${sub}</p></div>${expenseAction ? `<div class="actions">${add}${actions}</div>` : actions}</div>`;
}
function stat(label, value, foot, i) {
  const labour = i === 'labour' && label.toLowerCase().includes('labour') && uiCan('view:labour'),
    contract = label === 'Total contract value' && uiCan('view:project_values'),
    clickable = labour || contract;
  return `<div class="stat ${clickable ? 'stat-clickable' : ''}" ${clickable ? 'role="button" tabindex="0" ' + (contract ? 'data-contract-values aria-label="View individual project contract values"' : 'data-labour-today aria-label="View labour working today"') : ''}><div class="stat-label">${label}<span class="stat-icon">${icon(i)}</span></div><div class="stat-value">${value}</div><div class="stat-foot">${foot}${contract ? ' · View projects →' : ''}</div></div>`;
}
function contractValueBreakdownHtml(projects) {
  if (!uiCan('view:project_values')) return '';
  const total = projects.reduce((n, p) => n + Number(p.budget || 0), 0);
  return `<div class="modal-header"><div><h2>Contract value by project</h2><p>${projects.length} assigned project${projects.length === 1 ? '' : 's'}</p></div><button type="button" data-close aria-label="Close contract values">×</button></div><div class="detail-body contract-value-body"><div class="summary-note"><span>Total portfolio contract value</span><strong>${formatNpr(total)}</strong></div><div class="table-wrap"><table><thead><tr><th>Project</th><th>Contract code</th><th>Location</th><th>Contract value</th><th>Share of total</th></tr></thead><tbody>${projects.map((p) => `<tr><td data-label="Project"><strong>${esc(p.name)}</strong><small>${esc(p.type || '')}</small></td><td data-label="Contract code">${esc(p.code || '—')}</td><td data-label="Location">${esc(p.location || p.district || '—')}</td><td data-label="Contract value"><strong>${formatNpr(p.budget)}</strong></td><td data-label="Share of total">${total > 0 ? ((Number(p.budget || 0) / total) * 100).toFixed(1) : '0.0'}%</td></tr>`).join('') || '<tr><td colspan="5" class="empty">No assigned projects.</td></tr>'}</tbody></table></div></div><div class="modal-footer"><button type="button" class="btn secondary" data-close>Close</button></div>`;
}
function openContractValueBreakdown() {
  if (!uiCan('view:project_values')) return;
  const projects = (data.projects || []).filter(
    (p) =>
      (!dashboardFrom || date(p.end_date) >= dashboardFrom) &&
      (!dashboardTo || date(p.start_date) <= dashboardTo),
  );
  modal(contractValueBreakdownHtml(projects));
  document.querySelector('#modal-root .modal')?.classList.add('project-wide-modal');
}
function dashboardForUser() {
  if (['driver', 'equipment_operator'].includes(session.user.role))
    return fieldEquipmentDashboard();
  const portfolio =
    uiCan('create:projects') ||
    uiCan('manage:timeline') ||
    uiCan('manage:boq') ||
    uiCan('view:project_values');
  return portfolio ? dashboard() : permissionWorkDashboard();
}
function permissionWorkDashboard() {
  const available = [
    ['Site report builder', 'Daily site reporting', 'daily_reports'],
    ['Tasks', 'Assigned work and discussions', 'tasks'],
    ['Approvals', 'Items awaiting your review', 'approvals'],
    ['Labour & attendance', 'Labour and attendance records', 'labour'],
    ['Materials', 'Site inventory and movements', 'materials'],
    ['Equipment', 'Machines and daily logs', 'equipment'],
    ['Procurement', 'Requests, orders and receipts', 'materials'],
    ['Project controls', 'BOQ and measured work', 'check'],
    ['Accounts', 'Parties, bills and payments', 'finance'],
    ['Finance', 'Project expenses', 'finance'],
    ['Staff & teams', 'Staff records', 'staff'],
  ].filter(([name]) => pageAllowed(name));
  const counts = {
    'Site report builder': (data.daily_reports || []).length,
    Tasks: (data.tasks || []).length,
    Approvals:
      [...(data.daily_reports || []), ...(data.expenses || [])].filter(
        (x) => x.status === 'Pending',
      ).length +
      (resourceData.equipment_logs || []).filter((x) => x.approval_status === 'Pending').length,
    'Labour & attendance': (labourData.attendance || []).length,
    Materials: (resourceData.materials || []).length,
    Equipment: (resourceData.equipment || []).length,
    Procurement: (procurementData.requests || []).length,
    'Project controls': (controlsData.boq_items || []).length,
    Accounts: (commerceData.bills || []).length,
    Finance: (data.expenses || []).length,
    'Staff & teams': (data.staff || []).length,
  };
  return `<div class="page-heading"><div><h1>My work dashboard</h1><p class="sub">Only the work areas included in your assigned permissions are shown.</p></div></div><div class="resource-stats">${available.map(([name, detail, iconName]) => `<article><span>${esc(name)}</span><b>${counts[name] || 0}</b><small>${esc(detail)}</small><button class="linkbutton" data-page="${esc(name)}">Open →</button></article>`).join('') || '<article><span>No operational access</span><b>0</b><small>Contact an administrator to assign work permissions.</small></article>'}</div><div class="grid-main"><div>${dashboardActivityFeed()}</div><aside class="rail"><div class="card"><div class="card-head"><h2>Your access</h2></div>${available.map(([name, detail]) => `<div class="pending-item"><button class="report-link" data-page="${esc(name)}">${esc(name)}</button><p>${esc(detail)}</p></div>`).join('') || '<div class="empty">Profile access only.</div>'}</div></aside></div>`;
}
function fieldEquipmentDashboard() {
  const machines = resourceData.equipment || [],
    logs = [...(resourceData.equipment_logs || [])].sort((a, b) =>
      String(b.created_at || b.log_date).localeCompare(String(a.created_at || a.log_date)),
    ),
    pending = logs.filter((l) => l.approval_status === 'Pending').length,
    approved = logs.filter((l) => (l.approval_status || 'Approved') === 'Approved'),
    todayLogs = logs.filter((l) => date(l.log_date) === today()),
    fuel = approved.reduce((n, l) => n + Number(l.fuel_quantity || 0), 0),
    machine = (id) => machines.find((x) => x.id === id);
  const extras = [
    uiCan('create:daily_reports') || uiCan('approve:daily_reports')
      ? ['Site report builder', 'Submit and review permitted site reports']
      : null,
    uiCan('create:tasks') || uiCan('comment:tasks')
      ? ['Tasks', 'Open assigned work and discussions']
      : null,
    uiCan('view:labour') ? ['Labour & attendance', 'View permitted labour records'] : null,
    uiCan('view:expenses') ? ['Finance', 'View permitted project expenses'] : null,
  ].filter(Boolean);
  return `<div class="page-heading"><div><h1>My equipment work</h1><p class="sub">Assigned machines, daily logs and supervisor approvals.</p></div><div class="actions"><button class="btn" data-page="Equipment">Open equipment logs</button></div></div><div class="stats">${stat('Assigned equipment', machines.length, 'Machines allocated to your account', 'equipment')}${stat('Logs today', todayLogs.length, 'Work and fuel updates submitted today', 'report')}${stat('Awaiting approval', pending, 'Pending supervisor or manager review', 'check')}${stat('Approved fuel recorded', fuel.toLocaleString() + ' L', 'Fuel from approved equipment logs', 'equipment')}</div><div class="grid-main"><div><div class="card"><div class="card-head"><div><h2>My assigned machines</h2><p>Current confirmed status and meter</p></div></div>${machines.map((x) => `<div class="pending-item"><div class="small-label">${esc(x.category || 'EQUIPMENT')}</div><button class="report-link" data-page="Equipment">${esc(x.name)}</button><p>${esc(x.registration)} · ${esc(x.hours)} ${esc(x.meter_unit)}</p>${badge(x.status)}</div>`).join('') || '<div class="empty">No equipment is assigned to your account. Ask your administrator or project manager to assign a machine.</div>'}</div>${extras.length ? `<div class="card"><div class="card-head"><h2>Additional access</h2></div>${extras.map(([name, detail]) => `<div class="pending-item"><button class="report-link" data-page="${name}">${name}</button><p>${detail}</p></div>`).join('')}</div>` : ''}</div><aside class="rail"><div class="card"><div class="card-head"><div><h2>Recent log activity</h2><p>Your latest submissions and decisions</p></div></div><div class="dashboard-activity-list">${
    logs
      .slice(0, 10)
      .map((l) => {
        const x = machine(l.equipment_id);
        return `<article class="dashboard-activity-item"><span class="activity-bullet"></span><div><small class="activity-kind">${esc(l.status)} · ${date(l.log_date)}</small><strong>${esc(x?.name || 'Equipment')}</strong><p>${esc(l.work_description || 'No work note')} · ${formatQuantity(l.fuel_quantity)} L fuel</p>${badge(l.approval_status || 'Approved')}${l.reviewed_by_name ? `<small>Reviewed by ${esc(l.reviewed_by_name)}</small>` : ''}</div></article>`;
      })
      .join('') || '<div class="empty">No logs submitted yet.</div>'
  }</div></div></aside></div>`;
}
function legacyDashboard() {
  const ps = data.projects;
  const valueAccess = uiCan('view:project_values');
  const contractTotal = ps.reduce((s, p) => s + Number(p.budget || 0), 0);
  const averageProgress = ps.reduce((s, p) => s + Number(p.progress), 0) / (ps.length || 1);
  const portfolioProgress =
    valueAccess && contractTotal > 0
      ? ps.reduce((s, p) => s + Number(p.progress) * Number(p.budget), 0) / contractTotal
      : averageProgress;
  const individualToday = labourData.attendance.filter(
    (a) => date(a.work_date) === today() && a.status === 'Recorded',
  );
  const workers = individualToday.length
    ? individualToday.filter((a) => ['Present', 'Half day'].includes(a.attendance_status)).length
    : data.attendance
        .filter((a) => date(a.work_date) === today())
        .reduce((s, a) => s + Number(a.workers), 0);
  const pending = data.daily_reports.filter((a) => a.status === 'Pending');
  return `${heading('A clear view. Every site.', 'Your projects, people, and progress — all in one place.', 'daily_reports', 'Add daily report')}<div class="stats">${stat('Active projects', ps.length, `<b>${new Set(ps.map((p) => p.province)).size} provinces</b> across Nepal`, 'projects')}${valueAccess ? stat('Total contract value', crore(contractTotal), `<b>NPR</b> portfolio contract value`, 'finance') : stat('Projects on track', ps.filter((p) => p.status === 'On track').length, 'Operational health across assigned projects', 'check')}${stat('Labour on site today', workers, `<b>${individualToday.length || data.attendance.filter((a) => date(a.work_date) === today()).length} entries</b> ${individualToday.length ? 'individual attendance' : 'group estimates'}`, 'labour')}${stat(valueAccess && contractTotal > 0 ? 'Value-weighted progress' : 'Mean project progress', Math.round(portfolioProgress) + '%', valueAccess && contractTotal > 0 ? 'Weighted by contract value' : 'Average across assigned projects', 'report')}</div><div class="grid-main"><div><div class="card"><div class="card-head"><div><h2>Project performance</h2><p>Actual physical progress against planned targets</p></div><div class="legend"><span><i style="background:#315c43"></i>Actual</span><span><i style="background:#d9bc80"></i>Planned</span></div></div>${projectProgressChart(ps)}<div style="height:17px"></div></div><div class="project-area"><div class="section-toolbar"><h2>Project portfolio <span>${ps.length} projects</span></h2><button class="linkbutton" data-page="Projects">View all projects &nbsp; →</button></div><div class="card">${projectsTable(ps.slice(0, 4))}</div></div></div><aside class="rail"><div class="card"><div class="card-head"><h2>Portfolio health</h2><span style="color:#9cab98;font-size:10px">Live overview</span></div><div class="overview"><div class="ring" style="background:${ringStyle()}"><div class="ring-inner">${ps.length}<span>Active projects</span></div></div>${[
    ['On track', '#325c46'],
    ['At risk', '#dfb361'],
    ['Delayed', '#ce7c67'],
  ]
    .map(
      ([s, c]) =>
        `<div class="status-line"><span><i style="background:${c}"></i>${s}</span><b>${ps.filter((p) => p.status === s).length}</b></div>`,
    )
    .join(
      '',
    )}</div></div><div class="card"><div class="card-head"><h2>Needs your attention</h2><span class="badge Pending">${pending.length} reports</span></div>${
    pending
      .slice(0, 2)
      .map(
        (r) =>
          `<div class="pending-item"><div class="small-label">DAILY PROGRESS REPORT</div><button class="report-link" data-report-detail="${r.id}">${esc(pname(r.project_id))}</button><p>${esc(r.activity)} · ${date(r.report_date)}</p>${badge(r.status)}</div>`,
      )
      .join('') || '<div class="empty">All reports reviewed.</div>'
  }<div class="pending-bottom"><button class="linkbutton" data-page="Approvals">Review approvals &nbsp; →</button></div></div>${dashboardActivityFeed()}<div class="card"><div class="card-head"><h2>Site watch</h2></div><div class="activity">${data.materials
    .filter((m) => Number(m.stock) < Number(m.minimum))
    .map(
      (m) =>
        `<div class="activity-row"><span class="activity-bullet" style="background:#d5aa5e"></span><div><p>${esc(m.name)} is below minimum stock</p><small>${esc(pname(m.project_id))} · ${formatQuantity(m.stock)} ${esc(m.unit)} remaining</small></div></div>`,
    )
    .join('')}${data.equipment
    .filter((e) => e.status === 'Maintenance')
    .map(
      (e) =>
        `<div class="activity-row"><span class="activity-bullet"></span><div><p>${esc(e.name)} requires maintenance</p><small>${esc(pname(e.project_id))}</small></div></div>`,
    )
    .join('')}</div></div></aside></div>`;
}
function dashboardDateMatch(value) {
  const valueDate = date(value);
  return (
    (!dashboardFrom || valueDate >= dashboardFrom) && (!dashboardTo || valueDate <= dashboardTo)
  );
}
function dashboardActivityFeed() {
  const items = [];
  const add = (kind, title, detail, at, action = '') =>
    items.push({ kind, title, detail, at: String(at || ''), action });
  (data.daily_reports || []).forEach((r) =>
    add(
      'Daily report',
      r.activity,
      `${pname(r.project_id)} · ${r.status}`,
      r.updated_at || r.created_at || r.report_date,
      `report:${r.id}`,
    ),
  );
  (data.tasks || []).forEach((t) =>
    add(
      'Task',
      t.title,
      `${pname(t.project_id)} · ${t.status}`,
      t.updated_at || t.completed_at || t.created_at,
      `task:${t.id}`,
    ),
  );
  (data.expenses || []).forEach((x) =>
    add(
      'Expense',
      x.description,
      `${pname(x.project_id)} · ${money(x.amount)} · ${x.status}`,
      x.updated_at || x.created_at || x.expense_date,
    ),
  );
  (procurementData?.requests || []).forEach((r) =>
    add(
      'Material request',
      r.request_no || r.description || 'Material request',
      `${pname(r.project_id)} · ${r.status}`,
      r.updated_at || r.created_at || r.request_date,
    ),
  );
  (labourData?.attendance || [])
    .filter((a) => a.status === 'Recorded')
    .forEach((a) =>
      add(
        'Labour',
        `${a.attendance_status} attendance`,
        `${pname(a.project_id)} · ${a.hours || 0} hours`,
        a.created_at || a.work_date,
      ),
    );
  (resourceData.material_transfer_corrections || []).forEach((v) =>
    add(
      'Transfer correction',
      v.reference + ' · ' + v.quantity + ' ' + v.unit,
      v.status + ' · ' + v.created_by_name,
      v.reviewed_at || v.created_at,
    ),
  );
  (resourceData.material_transfer_losses || []).forEach((v) =>
    add(
      'Transfer loss',
      v.reference + ' · ' + v.quantity + ' ' + v.unit,
      v.status + ' · ' + v.created_by_name,
      v.reviewed_at || v.created_at,
    ),
  );
  (resourceData.material_use_events || []).forEach((v) =>
    add(
      'Material use',
      v.type +
        ' · ' +
        v.quantity +
        ' ' +
        ((resourceData.materials || []).find((m) => m.id === v.material_id)?.unit || ''),
      pname(v.project_id) + ' · ' + v.status + ' · ' + v.created_by_name,
      v.reviewed_at || v.created_at,
    ),
  );
  (labourData.payroll_events || []).forEach((v) =>
    add(
      'Payroll',
      v.action,
      pname(v.project_id) + ' · ' + v.actor_name + ' · ' + v.note,
      v.created_at,
    ),
  );
  (resourceData?.equipment_logs || []).forEach((l) => {
    const machine = (resourceData.equipment || []).find((e) => e.id === l.equipment_id);
    add(
      'Equipment log',
      `${machine?.name || 'Equipment'} · ${l.status}`,
      `${pname(l.project_id)} · ${l.approval_status || 'Approved'} · submitted by ${l.created_by_name || 'team member'}`,
      l.reviewed_at || l.created_at || l.log_date,
    );
  });
  (resourceData.equipment_maintenance_requests || []).forEach((r) =>
    add(
      'Maintenance',
      r.issue,
      `${pname(r.project_id)} · ${r.status}`,
      r.reviewed_at || r.created_at,
    ),
  );
  const sorted = items.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 12);
  const link = (item) =>
    item.action.startsWith('report:')
      ? `<button class="activity-title" data-report-detail="${item.action.slice(7)}">${esc(item.title)}</button>`
      : item.action.startsWith('task:')
        ? `<button class="activity-title" data-task-detail="${item.action.slice(5)}">${esc(item.title)}</button>`
        : `<strong>${esc(item.title)}</strong>`;
  return `<div class="card dashboard-activity-card"><div class="card-head"><div><h2>Recent activity</h2><p>Latest actions across your workspace</p></div><span class="badge">${sorted.length} latest</span></div><div class="dashboard-activity-list">${sorted.map((item) => `<article class="dashboard-activity-item"><span class="activity-bullet"></span><div><small class="activity-kind">${esc(item.kind)}</small>${link(item)}<p>${esc(item.detail)}</p><time>${item.at ? esc(date(item.at)) : 'Recent'}</time></div></article>`).join('') || '<div class="empty">No recent activity yet.</div>'}</div><div class="dashboard-activity-foot"><span>Showing recent activity only</span><button class="linkbutton" data-page="Approvals">Open action centre →</button></div></div>`;
}
function projectHealthSnapshot(projects) {
  // The top summary, watchlist and attention feed already expose these figures.
  // Keep the calculation available for future drill-down work without rendering duplicate cards.
  if (!globalThis.NIRMAN_SHOW_DUPLICATE_DASHBOARD_METRICS) return '';
  const riskProjects = projects.filter((p) => ['At risk', 'Delayed'].includes(p.status));
  const behindSchedule = projects.filter(
    (p) => Number(p.progress) < Number(p.planned) - 10 && Number(p.progress) >= 0,
  ).length;
  const activeTasks = (data.tasks || []).filter(
    (task) => !['Completed', 'Closed', 'Done'].includes(task.status),
  ).length;
  const pendingApprovals = [...(data.daily_reports || []), ...(data.expenses || [])].filter(
    (item) => item.status === 'Pending',
  ).length;
  const riskPercent = projects.length
    ? Math.round((riskProjects.length / projects.length) * 100)
    : 0;
  const cards = [
    ['At risk / delayed', `${riskProjects.length} projects`, 'Schedule and recovery follow-up'],
    ['Below planned progress', `${behindSchedule} projects`, 'Progress trails the target plan'],
    ['Active tasks', `${activeTasks}`, 'Open execution work this week'],
    ['Pending approvals', `${pendingApprovals}`, 'Reports and expenses awaiting review'],
  ];
  return `<div class="card" style="margin-top:16px"><div class="card-head"><div><h2>Portfolio health snapshot</h2><p>Leadership view for the current project set</p></div><span class="badge">${riskPercent}% risk</span></div><div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(170px,1fr)); gap:12px; margin-top:12px;">${cards
    .map(
      ([label, value, detail]) =>
        `<div style="padding:12px 14px; border:1px solid #e0e7db; border-radius:12px; background:linear-gradient(180deg,#f8faf6,#ffffff);"><div style="font-size:11px; letter-spacing:.08em; text-transform:uppercase; color:#647166;">${esc(label)}</div><div style="font-size:26px; font-weight:700; margin:10px 0 4px; color:#1f3129;">${esc(value)}</div><div style="font-size:12px; color:#5d685e;">${esc(detail)}</div></div>`,
    )
    .join('')}</div></div>`;
}
function executiveSummaryData(projects) {
  const totalBudget = projects.reduce((sum, project) => sum + Number(project.budget || 0), 0);
  const spendExposure = (data.expenses || [])
    .filter((expense) => expense.status !== 'Rejected')
    .reduce((sum, expense) => sum + Number(expense.amount || 0), 0);
  const scheduleGap =
    projects.length > 0
      ? projects.reduce(
          (sum, project) =>
            sum + Math.max(0, Number(project.planned || 0) - Number(project.progress || 0)),
          0,
        ) / projects.length
      : 0;
  const openTaskCount = (data.tasks || []).filter(
    (task) => !['Completed', 'Closed', 'Done'].includes(task.status),
  ).length;
  const approvalLoad = [...(data.daily_reports || []), ...(data.expenses || [])].filter(
    (item) => item.status === 'Pending',
  ).length;
  return {
    generated_at: new Date().toISOString(),
    period:
      dashboardFrom || dashboardTo
        ? `${dashboardFrom || '—'} to ${dashboardTo || '—'}`
        : 'Portfolio view',
    total_projects: projects.length,
    total_budget: totalBudget,
    spend_exposure: spendExposure,
    average_schedule_gap: Math.round(scheduleGap),
    open_task_count: openTaskCount,
    approval_load: approvalLoad,
    project_health: projects.map((project) => ({
      name: project.name,
      code: project.code,
      status: project.status,
      actual_progress: Number(project.progress || 0),
      planned_progress: Number(project.planned || 0),
      gap: Math.max(0, Number(project.planned || 0) - Number(project.progress || 0)),
    })),
  };
}
function executiveTrendChart(projects) {
  const series = (projects || []).map((project) => ({
    name: project.name,
    planned: Number(project.planned || 0),
    actual: Number(project.progress || 0),
  }));
  if (!series.length) {
    return '<div class="empty">No project trend data in the selected range.</div>';
  }
  const maxValue = Math.max(100, ...series.flatMap((item) => [item.planned, item.actual]));
  const width = 680;
  const height = 180;
  const chartLeft = 24;
  const chartTop = 24;
  const chartRight = 18;
  const chartBottom = 26;
  const innerWidth = width - chartLeft - chartRight;
  const step = series.length > 1 ? innerWidth / (series.length - 1) : 0;
  const plotY = (value) =>
    chartTop + ((maxValue - value) / maxValue) * (height - chartTop - chartBottom);
  const plannedLine = series
    .map((item, index) => `${chartLeft + step * index},${plotY(item.planned)}`)
    .join(' ');
  const actualLine = series
    .map((item, index) => `${chartLeft + step * index},${plotY(item.actual)}`)
    .join(' ');
  return `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Executive project trend chart" style="width:100%; height:190px; background:#f7faf5; border-radius:12px; border:1px solid #dfe8e0; display:block;">
    <line x1="${chartLeft}" x2="${width - chartRight}" y1="${height - chartBottom}" y2="${height - chartBottom}" stroke="#d7e0d5"/>
    <line x1="${chartLeft}" x2="${chartLeft}" y1="${chartTop}" y2="${height - chartBottom}" stroke="#d7e0d5"/>
    <polyline points="${plannedLine}" fill="none" stroke="#d5b26e" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
    <polyline points="${actualLine}" fill="none" stroke="#2f5b44" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
    ${series
      .map((item, index) => {
        const x = chartLeft + step * index;
        return `<circle cx="${x}" cy="${plotY(item.actual)}" r="4" fill="#2f5b44"/><circle cx="${x}" cy="${plotY(item.planned)}" r="4" fill="#d5b26e"/>`;
      })
      .join('')}
    <text x="${chartLeft}" y="${chartTop - 6}" fill="#59675e" font-size="10">100%</text>
    <text x="${chartLeft}" y="${height - 8}" fill="#59675e" font-size="10">0%</text>
  </svg>`;
}
function downloadExecutiveSummary() {
  const payload = executiveSummaryData(data.projects || []);
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'executive-summary.json';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
globalThis.downloadExecutiveSummary = downloadExecutiveSummary;
function executiveAnalytics(projects) {
  // Detailed progress remains in Project performance and the priority watchlist.
  // Do not repeat the same budget, progress, task and approval figures by default.
  if (!globalThis.NIRMAN_SHOW_DUPLICATE_DASHBOARD_METRICS) return '';
  const totalBudget = projects.reduce((sum, project) => sum + Number(project.budget || 0), 0);
  const spendExposure = (data.expenses || [])
    .filter((expense) => expense.status !== 'Rejected')
    .reduce((sum, expense) => sum + Number(expense.amount || 0), 0);
  const scheduleGap =
    projects.length > 0
      ? projects.reduce(
          (sum, project) =>
            sum + Math.max(0, Number(project.planned || 0) - Number(project.progress || 0)),
          0,
        ) / projects.length
      : 0;
  const openTaskCount = (data.tasks || []).filter(
    (task) => !['Completed', 'Closed', 'Done'].includes(task.status),
  ).length;
  const approvalLoad = [...(data.daily_reports || []), ...(data.expenses || [])].filter(
    (item) => item.status === 'Pending',
  ).length;
  const cards = [
    ['Portfolio budget', totalBudget ? crore(totalBudget) : 'NPR 0', 'Assigned project value'],
    ['Cost exposure', spendExposure ? money(spendExposure) : 'NPR 0', 'Approved and pending spend'],
    [
      'Average schedule gap',
      `${Math.round(scheduleGap)}%`,
      'Lag between planned and actual progress',
    ],
    ['Open workload', `${openTaskCount} tasks`, 'Execution tasks requiring attention'],
    ['Approval load', `${approvalLoad} items`, 'Reports and expenses waiting review'],
  ];
  return `<div class="card" style="margin-top:16px"><div class="card-head"><div><h2>Executive analytics</h2><p>Performance indicators for site managers and directors</p></div><div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;"><span class="badge">${dashboardFrom || dashboardTo ? `${dashboardFrom || 'Start'} → ${dashboardTo || 'Now'}` : 'Portfolio view'}</span><button type="button" class="linkbutton" onclick="downloadExecutiveSummary()">Export summary</button></div></div><div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(180px,1fr)); gap:12px; margin-top:12px;">${cards
    .map(
      ([label, value, detail]) =>
        `<div style="padding:12px 14px; border:1px solid #dfe9e1; border-radius:12px; background:#f9faf7;"><div style="font-size:11px; letter-spacing:.08em; text-transform:uppercase; color:#5e694f;">${esc(label)}</div><div style="font-size:28px; font-weight:700; margin:10px 0 4px; color:#1d2d24;">${esc(value)}</div><div style="font-size:12px; color:#626d63;">${esc(detail)}</div></div>`,
    )
    .join(
      '',
    )}</div><div style="margin-top:18px; display:grid; grid-template-columns:1.5fr 1fr; gap:12px;">${executiveTrendChart(projects)}<div style="padding:12px 14px; border:1px solid #dfe8e0; border-radius:12px; background:#f9faf7;"><div style="font-size:11px; letter-spacing:.08em; text-transform:uppercase; color:#5e694f; margin-bottom:8px;">Summary</div>${
    projects
      .slice(0, 4)
      .map(
        (project) =>
          `<div style="display:flex; justify-content:space-between; gap:8px; padding:8px 0; border-bottom:1px solid #e3ebdf; font-size:13px;"><div><strong>${esc(project.name)}</strong><small style="display:block; color:#6a786d;">${esc(project.code || '')}</small></div><div style="text-align:right;"><div>${Number(project.progress || 0)}% actual</div><small>${Number(project.planned || 0)}% plan</small></div></div>`,
      )
      .join('') || '<div class="empty">No project summary is available.</div>'
  }</div></div></div>`;
}
function projectRiskWatchlist(projects) {
  const watchlist = projects
    .map((project) => {
      const progressDelta = Number(project.planned || 0) - Number(project.progress || 0);
      return {
        ...project,
        progressDelta,
        riskScore:
          Math.max(0, progressDelta) +
          (project.status === 'Delayed' ? 30 : project.status === 'At risk' ? 15 : 0),
      };
    })
    .sort((a, b) => b.riskScore - a.riskScore)
    .slice(0, 5);
  if (!watchlist.length) {
    return '<div class="card" style="margin-top:16px"><div class="card-head"><div><h2>Priority watchlist</h2><p>No projects are currently flagged for intervention</p></div></div></div>';
  }
  return `<div class="card" style="margin-top:16px"><div class="card-head"><div><h2>Priority watchlist</h2><p>Projects needing leadership attention this week</p></div></div><div class="table-wrap"><table><thead><tr><th>Project</th><th>Status</th><th>Planned</th><th>Actual</th><th>Gap</th></tr></thead><tbody>${watchlist
    .map(
      (project) =>
        `<tr><td><strong>${esc(project.name)}</strong><small>${esc(project.code || '')}</small></td><td>${badge(project.status)}</td><td>${project.planned ?? 0}%</td><td>${project.progress ?? 0}%</td><td>${project.progressDelta > 0 ? `${project.progressDelta}% behind` : 'On plan'}</td></tr>`,
    )
    .join('')}</tbody></table></div></div>`;
}
function dashboardWithFilters() {
  const allProjects = data.projects || [],
    ps = allProjects.filter(
      (p) =>
        (!dashboardFrom || date(p.end_date) >= dashboardFrom) &&
        (!dashboardTo || date(p.start_date) <= dashboardTo),
    ),
    filtered = Boolean(dashboardFrom || dashboardTo),
    valueAccess = uiCan('view:project_values'),
    contractTotal = ps.reduce((s, p) => s + Number(p.budget || 0), 0),
    averageProgress = ps.reduce((s, p) => s + Number(p.progress), 0) / (ps.length || 1),
    portfolioProgress =
      valueAccess && contractTotal > 0
        ? ps.reduce((s, p) => s + Number(p.progress) * Number(p.budget), 0) / contractTotal
        : averageProgress,
    individual = labourData.attendance.filter(
      (a) =>
        a.status === 'Recorded' &&
        (filtered ? dashboardDateMatch(a.work_date) : date(a.work_date) === today()),
    ),
    groups = (data.attendance || []).filter((a) =>
      filtered ? dashboardDateMatch(a.work_date) : date(a.work_date) === today(),
    ),
    workers = individual.length
      ? individual.filter((a) => ['Present', 'Half day'].includes(a.attendance_status)).length
      : groups.reduce((s, a) => s + Number(a.workers), 0),
    pending = (data.daily_reports || []).filter(
      (a) => a.status === 'Pending' && (!filtered || dashboardDateMatch(a.report_date)),
    ),
    ring = (() => {
      const n = ps.length || 1,
        a = (ps.filter((p) => p.status === 'On track').length / n) * 100,
        b = a + (ps.filter((p) => p.status === 'At risk').length / n) * 100;
      return `conic-gradient(#325c46 0 ${a}%,#dfb361 ${a}% ${b}%,#ce7c67 ${b}% 100%)`;
    })(),
    period = filtered
      ? `${dashboardFrom || 'Project start'} to ${dashboardTo || 'Project end'}`
      : 'Today / current portfolio';
  return `${heading('A clear view. Every site.', 'Your projects, people, and progress — all in one place.', 'daily_reports', 'Add daily report')}<div class="stats">${stat('Active projects', ps.length, `<b>${new Set(ps.map((p) => p.province)).size} provinces</b> across Nepal`, 'projects')}${valueAccess ? stat('Total contract value', crore(contractTotal), `<b>NPR</b> portfolio contract value`, 'finance') : stat('Projects on track', ps.filter((p) => p.status === 'On track').length, 'Operational health across assigned projects', 'check')}${stat(filtered ? 'Labour in selected period' : 'Labour on site today', workers, `<b>${individual.length || groups.length} entries</b> ${individual.length ? 'individual attendance' : 'group estimates'}`, 'labour')}${stat(valueAccess && contractTotal > 0 ? 'Value-weighted progress' : 'Mean project progress', Math.round(portfolioProgress) + '%', valueAccess && contractTotal > 0 ? 'Current progress weighted by contract value' : 'Current average across filtered projects', 'report')}</div>${executiveAnalytics(ps)}${projectRiskWatchlist(ps)}${projectHealthSnapshot(ps)}<div class="grid-main"><div><div class="card"><div class="card-head"><div><h2>Project performance</h2><p>Current progress against current plan · Date filters select overlapping projects</p></div><div class="legend"><span><i style="background:#315c43"></i>Actual</span><span><i style="background:#d9bc80"></i>Planned</span></div></div>${projectProgressChart(ps)}<div style="height:17px"></div></div><div class="project-area"><div class="section-toolbar"><h2>Project portfolio <span>${ps.length} projects</span></h2><button class="linkbutton" data-page="Projects">View all projects &nbsp; →</button></div><div class="card">${projectsTable(ps)}</div></div></div><aside class="rail"><div class="card"><div class="card-head"><h2>Portfolio health</h2><span style="color:#9cab98;font-size:10px">Current status · ${esc(period)}</span></div><div class="overview"><div class="ring" style="background:${ring}"><div class="ring-inner">${ps.length}<span>Projects</span></div></div>${[
    ['On track', '#325c46'],
    ['At risk', '#dfb361'],
    ['Delayed', '#ce7c67'],
  ]
    .map(
      ([s, c]) =>
        `<div class="status-line"><span><i style="background:${c}"></i>${s}</span><b>${ps.filter((p) => p.status === s).length}</b></div>`,
    )
    .join(
      '',
    )}</div></div><div class="card"><div class="card-head"><h2>Needs your attention</h2><span class="badge Pending">${pending.length} reports</span></div>${pending.map((r) => `<div class="pending-item"><div class="small-label">DAILY PROGRESS REPORT</div><button class="report-link" data-report-detail="${r.id}">${esc(pname(r.project_id))}</button><p>${esc(r.activity)} · ${date(r.report_date)}</p>${badge(r.status)}</div>`).join('') || '<div class="empty">All reports reviewed for this period.</div>'}<div class="pending-bottom"><button class="linkbutton" data-page="Approvals">Review approvals &nbsp; →</button></div></div>${dashboardActivityFeed()}<div class="card"><div class="card-head"><h2>Site watch</h2></div><div class="activity">${data.materials
    .filter((m) => ps.some((p) => p.id === m.project_id) && Number(m.stock) < Number(m.minimum))
    .map(
      (m) =>
        `<div class="activity-row"><span class="activity-bullet" style="background:#d5aa5e"></span><div><p>${esc(m.name)} is below minimum stock</p><small>${esc(pname(m.project_id))} · ${formatQuantity(m.stock)} ${esc(m.unit)} remaining</small></div></div>`,
    )
    .join('')}${data.equipment
    .filter(
      (e) =>
        ps.some((p) => p.id === e.project_id) && ['Maintenance', 'Breakdown'].includes(e.status),
    )
    .map(
      (e) =>
        `<div class="activity-row"><span class="activity-bullet"></span><div><p>${esc(e.name)} requires attention</p><small>${esc(pname(e.project_id))}</small></div></div>`,
    )
    .join('')}</div></div></aside></div>`;
}
const dashboardBase = dashboardWithFilters;
function dashboard() {
  const html = dashboardBase();
  return uiCan('view:expenses')
    ? html.replace(
        '<div class="project-area">',
        expenseCategoryChart() + '<div class="project-area">',
      )
    : html;
}
function expenseCategoryChart() {
  const rows = (data.expenses || []).filter(
      (r) =>
        r.status !== 'Rejected' &&
        (!(dashboardFrom || dashboardTo) || dashboardDateMatch(r.expense_date)),
    ),
    categories = [...new Set(rows.map((r) => r.category || 'Other'))],
    totals = categories.map((category) => ({
      category,
      approved: rows
        .filter((r) => (r.category || 'Other') === category && r.status === 'Approved')
        .reduce((n, r) => n + Number(r.amount), 0),
      pending: rows
        .filter((r) => (r.category || 'Other') === category && r.status === 'Pending')
        .reduce((n, r) => n + Number(r.amount), 0),
    })),
    max = Math.max(1, ...totals.map((r) => r.approved + r.pending)),
    sum = totals.reduce((n, r) => n + r.approved + r.pending, 0);
  return `<div class="expense-chart-card card"><div class="card-head"><div><h2>Site expenses by category</h2><p>Approved and pending expense submissions${dashboardFrom || dashboardTo ? ' in the selected period' : ' across assigned projects'}</p></div><strong>${money(sum)}</strong></div><div class="expense-bars">${totals.map((r) => `<div class="expense-bar-row"><div class="expense-bar-label"><span>${esc(r.category)}</span><b>${money(r.approved + r.pending)}</b></div><div class="expense-bar-track" title="${esc(r.category)}: approved ${money(r.approved)}, pending ${money(r.pending)}"><i class="approved" style="width:${(r.approved / max) * 100}%"></i><i class="pending" style="width:${(r.pending / max) * 100}%"></i></div><small>Approved ${money(r.approved)} · Pending ${money(r.pending)}</small></div>`).join('') || '<div class="empty">No site expenses match this period.</div>'}</div><div class="expense-legend"><span><i class="approved"></i>Approved</span><span><i class="pending"></i>Pending</span><button class="linkbutton" data-page="Finance">Open finance →</button></div></div>`;
}
function projectProgressChart(projects) {
  const progress = (label, value, type) => {
    const percent = Math.min(100, Math.max(0, Number(value) || 0));
    return `<label class="${type}"><span>${label} ${percent}%</span><meter min="0" max="100" value="${percent}"></meter></label>`;
  };
  return `<div class="chart">${chartFor(projects)}</div><div class="chart-labels">${projects.map((project) => `<span>${esc(project.district)}</span>`).join('')}</div><ul class="mobile-project-progress">${projects.map((project) => `<li><strong>${esc(project.name)}</strong>${progress('Actual', project.progress, 'actual')}${progress('Planned', project.planned, 'planned')}</li>`).join('') || '<li>No projects to compare.</li>'}</ul>`;
}
function chartFor(ps) {
  const w = 700;
  return `<svg viewBox="0 0 740 190" preserveAspectRatio="none" role="img" aria-label="Bar chart comparing each project's actual and planned completion percentages">${[0, 25, 50, 75, 100].map((v) => `<text x="0" y="${177 - v * 1.55}" fill="#a3ada0" font-size="9">${v}%</text><line x1="34" x2="735" y1="${173 - v * 1.55}" y2="${173 - v * 1.55}" stroke="#edf0e9" stroke-dasharray="3 4"/>`).join('')}${ps
    .map((p, i) => {
      const x = 50 + i * (w / Math.max(ps.length, 1));
      return `<rect x="${x}" y="${173 - p.progress * 1.55}" width="23" height="${p.progress * 1.55}" fill="#365e47" rx="3"/><rect x="${x + 29}" y="${173 - p.planned * 1.55}" width="23" height="${p.planned * 1.55}" fill="#e6d5af" rx="3"/>`;
    })
    .join('')}</svg>`;
}
function ringStyle() {
  const n = data.projects.length || 1,
    a = (data.projects.filter((p) => p.status === 'On track').length / n) * 100,
    b = a + (data.projects.filter((p) => p.status === 'At risk').length / n) * 100;
  return `conic-gradient(#325c46 0 ${a}%,#dfb361 ${a}% ${b}%,#ce7c67 ${b}% 100%)`;
}
function projectsTable(ps, portfolio = false) {
  const showContractValue = uiCan('view:project_values');
  const rows = ps.map((p) => {
    const symbol =
      p.type === 'Road' ? 'equipment' : p.type === 'Building' ? 'projects' : 'materials';
    const progressSource = p.opening_progress
      ? 'Opening progress ' + p.opening_progress.percent + '%'
      : p.progress_source === 'work_packages'
        ? 'Progress from work packages'
        : p.progress_source === 'timeline_stage_shares'
          ? 'Progress from main stage shares'
          : 'Recorded progress';
    const percent = (value) =>
      value == null || value === '' ? null : Math.min(100, Math.max(0, Number(value)));
    const actual = percent(p.progress);
    const planned = percent(p.planned);
    const progressGap =
      actual == null || planned == null ? null : Number((actual - planned).toFixed(1));
    return `<tr data-date-from="${date(p.start_date)}" data-date-to="${date(p.end_date)}">
      <td class="project-list-name"><div class="project-name">
        <span class="project-symbol">${icon(symbol)}</span>
        <div><button type="button" class="report-link" data-detail="${p.id}">${esc(p.name)}</button>
          ${
            portfolio
              ? `<small>${esc([p.code, p.type].filter(Boolean).join(' · '))}</small><small class="portfolio-manager">${esc(p.manager || '')}</small>`
              : `<small>${esc(p.code)} · ${esc(p.type)} · ${progressSource} · ${date(p.start_date)} to ${date(p.end_date)}</small>`
          }</div>
      </div></td>
      <td data-label="Location">${esc(p.district)}<br><small>${esc(p.province)} Province</small></td>
      <td class="project-list-progress" data-label="Progress">
        ${
          portfolio
            ? `<div class="portfolio-progress"><span><strong>${actual == null ? '—' : actual + '%'}</strong> actual</span><span>${planned == null ? '—' : planned + '%'} planned</span></div>
             <div class="portfolio-progress-track" aria-hidden="true"><span style="width:${actual ?? 0}%"></span>${planned == null ? '' : `<i style="left:${planned}%"></i>`}</div>
             <small class="portfolio-progress-gap ${progressGap < 0 ? 'is-behind' : ''}">${progressGap == null ? progressSource : progressGap === 0 ? 'On plan' : Math.abs(progressGap) + ' pts ' + (progressGap > 0 ? 'ahead of plan' : 'behind plan')}</small>`
            : `<div class="progress-text"><span>${p.progress}% <small>actual</small></span><span>${p.planned}% <small>planned</small></span></div><div class="progress"><div style="width:${Number(p.progress)}%"></div></div>`
        }
      </td>
      ${portfolio ? `<td data-label="Target finish"><strong>${esc(date(p.end_date) || '—')}</strong></td>` : ''}
      ${showContractValue ? `<td data-label="Contract value">${portfolio ? `<strong>${formatNpr(p.budget)}</strong>` : `${crore(p.budget)}<br><small>NPR</small>`}</td>` : ''}
      <td data-label="Status">${badge(p.status)}</td>
      <td class="project-list-action"><button type="button" class="linkbutton" data-detail="${p.id}" aria-label="Open ${esc(p.name)}">${portfolio ? 'Open project' : 'Open workspace →'}</button></td>
    </tr>`;
  });
  const empty = `<tr><td colspan="${5 + Number(showContractValue) + Number(portfolio)}" class="empty">${data.projects.length ? 'No projects match your filters.' : 'No projects are assigned.'}</td></tr>`;
  return `<div class="table-wrap project-list-wrap"${portfolio ? ' data-table-controls-label="Date filter & export"' : ''}><table class="project-list-table"${portfolio ? ' aria-label="Project register"' : ''}>
    <thead><tr><th>Project name</th><th>Location</th><th>Progress</th>${portfolio ? '<th>Target finish</th>' : ''}${showContractValue ? '<th>Contract value</th>' : ''}<th>Status</th><th>Actions</th></tr></thead>
    <tbody>${rows.join('') || empty}</tbody>
  </table></div>`;
}
function filters() {
  return `<details class="record-filter-menu" ${search || filter || typeof matchMedia !== 'function' || !matchMedia('(max-width: 750px)').matches ? 'open' : ''}><summary>Search & filter ${search || filter ? '<small>Active</small>' : ''}</summary><div class="filter-row"><input id="search" placeholder="Search records…" aria-label="Search records" value="${esc(search)}"><select id="project-filter" aria-label="Filter by project"><option value="">All projects</option>${data.projects.map((p) => `<option value="${p.id}" ${filter === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div></details>`;
}
function filteredPortfolioProjects() {
  const query = search.trim().toLowerCase();
  return data.projects.filter(
    (project) =>
      (!filter || project.id === filter) &&
      (!projectPortfolioStatus || project.status === projectPortfolioStatus) &&
      (!query ||
        [
          project.name,
          project.code,
          project.type,
          project.manager,
          project.district,
          project.location,
          project.province,
          project.client,
        ].some((value) =>
          String(value || '')
            .toLowerCase()
            .includes(query),
        )),
  );
}
function projectsView() {
  const projects = data.projects;
  const shown = filteredPortfolioProjects();
  const statuses = [...new Set(projects.map((project) => project.status).filter(Boolean))].sort();
  const count = (status) => projects.filter((project) => project.status === status).length;
  const metrics = [
    ['Assigned projects', projects.length, 'total'],
    ['On track', count('On track'), 'track'],
    ['At risk or delayed', count('At risk') + count('Delayed'), 'risk'],
    ['Completed', count('Completed'), 'complete'],
  ];
  return `<div class="project-portfolio" data-active-view="${projectPortfolioView}">
    <header class="portfolio-hero">
      <div class="portfolio-hero-heading"><h1>Project portfolio</h1>
      ${uiCan('create:projects') ? `<button type="button" class="btn portfolio-create" data-create="projects">${icon('plus')}New project</button>` : ''}</div>
      <dl class="portfolio-metrics">${metrics
        .map(
          ([label, value, tone]) =>
            `<div class="portfolio-metric is-${tone}"><dt>${label}</dt><dd>${value}</dd></div>`,
        )
        .join('')}</dl>
    </header>
    <div class="portfolio-toolbar">
      <div class="project-portfolio-nav" role="group" aria-label="Project views">
        <button type="button" data-portfolio-view="register" aria-controls="project-register" aria-pressed="${projectPortfolioView === 'register'}">Project register</button>
        <button type="button" data-portfolio-view="review" aria-controls="portfolio-review" aria-pressed="${projectPortfolioView === 'review'}">Portfolio review</button>
      </div>
      <div class="portfolio-filters">
        <label class="portfolio-search"><span>Search projects</span><input id="search" type="search" placeholder="Name, code, location…" value="${esc(search)}"></label>
        <label><span>Project</span><select id="project-filter" aria-label="Filter by project"><option value="">All projects</option>${projects
          .map(
            (project) =>
              `<option value="${esc(project.id)}" ${filter === project.id ? 'selected' : ''}>${esc(project.name)}</option>`,
          )
          .join('')}</select></label>
        <label><span>Status</span><select id="portfolio-status"><option value="">All statuses</option>${statuses
          .map(
            (status) =>
              `<option ${projectPortfolioStatus === status ? 'selected' : ''}>${esc(status)}</option>`,
          )
          .join('')}</select></label>
        ${search || filter || projectPortfolioStatus ? '<button type="button" class="linkbutton" data-clear-portfolio>Clear filters</button>' : ''}
      </div>
    </div>
    <section class="card portfolio-panel" id="project-register" aria-labelledby="project-register-heading">
      <div class="portfolio-panel-head"><h2 id="project-register-heading">Project register</h2><span>${shown.length} of ${projects.length} projects</span></div>
      <div id="records">${projectsTable(shown, true)}</div>
    </section>
    <section class="card portfolio-panel" id="portfolio-review" aria-live="polite">Loading portfolio review…</section>
  </div>`;
}
function recordsView() {
  return page === 'AI Assistant'
    ? aiChatView()
    : page === 'Project controls'
      ? controlsView({ records: controlsData, projects: data.projects, user: session.user })
      : isProcurementPage(page)
        ? procurementView({
            user: session.user,
            records: procurementData,
            projects: data.projects,
            materials: resourceData.materials,
            section: isProcurementSubpage(page) ? page : null,
            showDeliveryQueue: false,
          })
        : recordsViewBase();
}
const config = {
  'Daily progress': [
    'daily_reports',
    'Daily progress history',
    'Previously submitted daily progress records.',
    '',
  ],
  'Staff & teams': [
    'staff',
    'People & teams',
    'Your head-office and site teams, connected.',
    'Add staff member',
  ],
  'Labour & attendance': [
    'attendance',
    'Labour & attendance',
    'Daily trade-wise attendance and wage estimates.',
    'Record attendance',
  ],
  Materials: [
    'materials',
    'Material inventory',
    'Track stock at every site and spot shortages early.',
    'Add material',
  ],
  Equipment: [
    'equipment',
    'Equipment & fleet',
    'Know where your machines are and how they are working.',
    'Add equipment',
  ],
  Finance: [
    'expenses',
    'Project finance',
    'Track submitted expenses and review payment requests.',
    'Add expense',
  ],
  Tasks: ['tasks', 'Site tasks', 'Give every next step an owner and a due date.', 'Create task'],
};
function procurementApprovalInbox(kind) {
  if (kind === 'supplier_awards') {
    const rows = (procurementData.rfqs || []).filter((rfq) =>
      canReviewSupplierAward(rfq, procurementData, session.user),
    );
    return `<section class="approval-focus"><div class="section-toolbar"><div><h2>${rows.length} supplier award${rows.length === 1 ? '' : 's'} awaiting decision</h2><p class="sub">Compare the recommendation and commercial summary before approving.</p></div></div><div class="approval-review-list">${rows
      .map((rfq) => {
        const request = (procurementData.requests || []).find((item) => item.id === rfq.request_id),
          quotes = (procurementData.quotations || []).filter((quote) => quote.rfq_id === rfq.id),
          recommended = quotes.find((quote) => quote.id === rfq.recommended_quotation_id),
          project = data.projects.find((item) => item.id === rfq.project_id);
        return `<article class="card approval-review-card"><div class="approval-review-main"><div class="approval-review-title"><div><span class="approval-type">Supplier award</span><h3>${esc(rfq.rfq_no)} · ${esc(request?.item_description || 'Material supply')}</h3><p>${esc(project?.name || 'Project')} · ${quotes.length} quotation${quotes.length === 1 ? '' : 's'} compared</p></div>${badge(rfq.status)}</div><div class="approval-review-facts"><div><small>Recommended supplier</small><strong>${esc(recommended?.supplier_name || 'Not recorded')}</strong></div><div><small>Recommended value</small><strong>${recommended ? money(recommended.total_amount) : 'Not recorded'}</strong></div><div><small>Delivery</small><strong>${esc(recommended?.delivery_days ?? '—')} days</strong></div><div><small>Recommended by</small><strong>${esc(rfq.recommended_by_name || 'Not recorded')}</strong></div></div>${rfq.recommendation_note ? `<div class="approval-review-note"><small>Recommendation note</small><p>${esc(rfq.recommendation_note)}</p></div>` : ''}<details class="approval-evidence"><summary>View quotation comparison</summary><div>${quotes.map((quote) => `<p><strong>${esc(quote.supplier_name)}</strong> · ${money(quote.total_amount)} · ${esc(quote.delivery_days)} days · ${quote.technically_compliant ? 'Technically compliant' : 'Not compliant'}</p>`).join('')}</div></details></div><div class="approval-review-actions"><button class="btn" data-review-rfq="${rfq.id}:approve">Approve award</button><button class="btn secondary danger" data-review-rfq="${rfq.id}:reject">Reject</button></div></article>`;
      })
      .join('')}</div></section>`;
  }
  const rows = (procurementData.requests || [])
    .map((request) => ({
      request,
      action: materialRequestReviewAction(request, procurementData, session.user),
    }))
    .filter(({ action }) => action);
  return `<section class="approval-focus"><div class="section-toolbar"><div><h2>${rows.length} material request${rows.length === 1 ? '' : 's'} awaiting decision</h2><p class="sub">Only requests assigned to your approval stage are shown.</p></div></div><div class="approval-review-list">${rows
    .map(({ request, action }) => {
      const project = data.projects.find((item) => item.id === request.project_id),
        actionLabel = action === 'verify' ? 'Verify & forward' : 'Head Office review';
      return `<article class="card approval-review-card"><div class="approval-review-main"><div class="approval-review-title"><div><span class="approval-type">${action === 'verify' ? 'Project verification' : 'Head Office approval'}</span><h3>${esc(request.item_description)}</h3><p>${esc(request.request_no)} · ${esc(project?.name || 'Project')}</p></div>${badge(request.status)}</div><div class="approval-review-facts"><div><small>Requested quantity</small><strong>${formatQuantity(request.quantity)} ${esc(request.unit)}</strong></div>${request.verified_quantity ? `<div><small>Verified quantity</small><strong>${formatQuantity(request.verified_quantity)} ${esc(request.unit)}</strong></div>` : ''}<div><small>Required date</small><strong>${date(request.required_date)}</strong></div><div><small>Priority</small><strong>${esc(request.priority || 'Normal')}</strong></div><div><small>Requested by</small><strong>${esc(request.submitted_by_name)}</strong></div></div><div class="approval-review-note"><small>Purpose / specification</small><p>${esc(request.purpose || request.work_reference || 'No purpose entered')}${request.specification ? ` · ${esc(request.specification)}` : ''}</p></div></div><div class="approval-review-actions"><button class="btn" data-review-request="${request.id}:${action}">${actionLabel}</button><button class="linkbutton" data-demand-detail="${request.id}">View history</button></div></article>`;
    })
    .join('')}</div></section>`;
}
function operationalApprovalCards(kind, rows) {
  const cards = rows.map((record) => {
    const machine = (resourceData.equipment || []).find((item) => item.id === record.equipment_id),
      content = {
        daily_reports: {
          type: 'Daily progress report',
          title: record.activity,
          subtitle: `${pname(record.project_id)} · ${date(record.report_date)}`,
          facts: [
            [
              'Quantity',
              record.quantity == null
                ? 'Not recorded'
                : `${formatQuantity(record.quantity)} ${record.unit}`,
            ],
            ['Workers', record.workers],
            ['Submitted by', record.submitted_by_name || record.updated_by_name || 'Site team'],
            [
              'Approval flow',
              record.approval_flow
                ? `${record.approval_flow.name} · step ${record.approval_flow.step}/${record.approval_flow.total_steps}`
                : 'Standard review',
            ],
          ],
          note:
            record.remarks ||
            record.description ||
            'Review the submitted site progress and reported quantity.',
          actions: `<button class="btn" data-review="daily_reports:${record.id}:Approved" data-report-version="${record.version || 1}">Approve report</button><button class="btn secondary danger" data-review="daily_reports:${record.id}:Rejected" data-report-version="${record.version || 1}">Reject</button><button class="linkbutton" data-report-detail="${record.id}">View full report</button>`,
        },
        expenses: {
          type: 'Expense approval',
          title: record.description,
          subtitle: `${pname(record.project_id)} · ${date(record.expense_date)}`,
          facts: [
            ['Amount', money(record.amount)],
            ['Category', record.category],
            ['Funding', expenseFundingLabel(record)],
            ...(record.payment_recipient ? [['Pay to', record.payment_recipient]] : []),
            ['Submitted by', record.submitted_by_name || 'Project team'],
            [
              'Approval stage',
              record.approval_flow
                ? `${record.approval_flow.waiting_for} · step ${record.approval_flow.step}/${record.approval_flow.total_steps}`
                : 'Final review',
            ],
          ],
          note:
            record.note ||
            record.remarks ||
            'Confirm the project purpose and supporting evidence before approval.',
          actions: `<button class="btn" data-review="expenses:${record.id}:Approved">Approve expense</button><button class="btn secondary danger" data-review="expenses:${record.id}:Rejected">Reject</button>`,
        },
        fuel_requests: {
          type: 'Fuel request',
          title: machine?.name || 'Equipment fuel',
          subtitle: `${machine?.registration || 'No registration'} · ${pname(record.project_id)}`,
          facts: [
            ['Requested fuel', `${formatQuantity(record.requested_quantity)} L`],
            ['Request date', date(record.request_date)],
            ['Requested by', record.requested_by_name || 'Site team'],
            ['Fuel source', record.destination || 'Not specified'],
          ],
          note: record.purpose || 'No purpose entered.',
          actions: `<button class="btn" data-fuel-review="${record.id}:Approved:${record.requested_quantity}">Approve fuel</button>${!canReviewSubmission(session.user, record.requested_by) ? '' : `<button class="btn secondary danger" data-fuel-review="${record.id}:Rejected:0">Reject</button>`}`,
        },
        equipment_logs: {
          type: 'Equipment daily log',
          title: machine?.name || 'Equipment log',
          subtitle: `${machine?.registration || record.reference || 'No reference'} · ${pname(record.project_id)}`,
          facts: [
            ['Log date', date(record.log_date)],
            [
              'Meter movement',
              `${record.opening_meter} → ${record.closing_meter} ${machine?.meter_unit || ''}`,
            ],
            ['Fuel used', `${record.fuel_quantity || 0} L`],
            ['Operator', record.operator_name || record.created_by_name || 'Not recorded'],
          ],
          note: `${record.work_description || 'No work details'}${record.maintenance_details ? ` · Maintenance: ${record.maintenance_details}` : ''}`,
          actions: `<button class="btn" data-equipment-approval="${record.id}:Approved">Approve log</button><button class="btn secondary danger" data-equipment-approval="${record.id}:Rejected">Reject</button>`,
        },
      }[kind];
    return `<article class="card approval-review-card" data-record-id="${esc(record.id)}"><div class="approval-review-main"><div class="approval-review-title"><div><span class="approval-type">${esc(content.type)}</span><h3>${esc(content.title || 'Approval item')}</h3><p>${esc(content.subtitle)}</p></div>${badge('Pending')}</div><div class="approval-review-facts">${content.facts.map(([label, value]) => `<div><small>${esc(label)}</small><strong>${esc(value ?? 'Not recorded')}</strong></div>`).join('')}</div><div class="approval-review-note"><small>Review context</small><p>${esc(content.note)}</p></div></div><div class="approval-review-actions">${content.actions}</div></article>`;
  });
  return `<section class="approval-focus"><div class="section-toolbar"><div><h2>${rows.length} ${esc(kind.replaceAll('_', ' '))} awaiting decision</h2><p class="sub">Review the key evidence and complete your decision without leaving the inbox.</p></div>${filters()}</div><div class="approval-review-list">${cards.join('')}</div></section>`;
}
function approvalView() {
  let tabs = [
    uiCan('approve:daily_reports') ? ['daily_reports', 'Daily reports'] : null,
    uiCan('approve:daily_reports') ? ['site_report_packages', 'Generated site reports'] : null,
    uiCan('approve:measurements') || uiCan('approve:client_certificates')
      ? ['commercial_reviews', 'Commercial reviews']
      : null,
    uiCan('approve:sourcing') && uiCan('view:resource_costs')
      ? ['supplier_awards', 'Supplier awards']
      : null,
    uiCan('approve:expenses') ? ['expenses', 'Expenses'] : null,
    uiCan('approve:equipment_logs') ? ['equipment_logs', 'Equipment logs'] : null,
    uiCan('allocate:equipment') ? ['equipment_requests', 'Equipment requests'] : null,
    uiCan('approve:equipment_logs') ? ['fuel_requests', 'Fuel requests'] : null,
    uiCan('approve:equipment_logs') ? ['maintenance_requests', 'Maintenance'] : null,
    uiCan('approve:equipment_logs') ? ['expense_verification', 'Expense verification'] : null,
    uiCan('verify:procurement') || uiCan('approve:procurement')
      ? ['material_requests', 'Material requests']
      : null,
  ].filter(Boolean);
  const approvalCounts = pendingApprovalCounts(),
    approvalCount = (key) => approvalCounts[key] || 0;
  tabs = tabs.filter(([key]) => approvalCount(key) > 0);
  if (!tabs.length)
    return `${heading('Approval inbox', 'Items requiring your decision will appear here.')}<section class="card empty-state"><h2>You’re all caught up</h2><p>There are no pending approvals assigned to you.</p></section>`;
  if (!tabs.some(([key]) => key === tab)) tab = tabs[0]?.[0] || 'daily_reports';
  if (tab === 'site_report_packages')
    return `${heading('Approval inbox', 'Review verified daily site reports.')}<div class="tabbar">${tabs.map(([key, label]) => `<button data-tab="${key}" class="${tab === key ? 'active' : ''}">${label} <span>${approvalCount(key)}</span></button>`).join('')}</div><section id="site-report-builder-host"></section>`;
  if (tab === 'commercial_reviews') {
    const actionable = (rows) =>
        (rows || []).filter(
          (row) => row.status === 'Pending' && canReviewSubmission(session.user, row.submitted_by),
        ),
      initialSection = actionable(controlsData.measurements).length
        ? 'Measurements'
        : actionable(controlsData.client_certificates).length
          ? 'Client IPC'
          : actionable(controlsData.variations).length
            ? 'Variations'
            : 'Subcontracts';
    return (
      heading(
        'Commercial approvals',
        'Review measurements, variations, subcontract claims and client certificates.',
      ) +
      '<div class="tabbar">' +
      tabs
        .map(
          ([key, label]) =>
            `<button data-tab="${key}" class="${tab === key ? 'active' : ''}">${label} <span>${approvalCount(key)}</span></button>`,
        )
        .join('') +
      '</div>' +
      controlsView({
        records: controlsData,
        projects: data.projects,
        user: session.user,
        initialSection,
      })
    );
  }
  if (tab === 'material_requests' || tab === 'supplier_awards')
    return (
      heading(
        tab === 'supplier_awards' ? 'Supplier award approvals' : 'Material approvals',
        tab === 'supplier_awards'
          ? 'Review only supplier recommendations awaiting your decision.'
          : 'Review only material requests currently assigned to you.',
      ) +
      '<div class="tabbar">' +
      tabs
        .map(
          ([key, label]) =>
            '<button data-tab="' +
            key +
            '" class="' +
            (tab === key ? 'active' : '') +
            '">' +
            label +
            ' <span>' +
            approvalCount(key) +
            '</span>' +
            '</button>',
        )
        .join('') +
      '</div>' +
      procurementApprovalInbox(tab)
    );
  if (tab === 'equipment_requests')
    return (
      heading(
        'Equipment request approvals',
        'Review site machine needs and allocate an available machine.',
      ) +
      '<div class="tabbar">' +
      tabs
        .map(
          ([key, label]) =>
            `<button data-tab="${key}" class="${tab === key ? 'active' : ''}">${label} <span>${approvalCount(key)}</span></button>`,
        )
        .join('') +
      '</div>' +
      equipmentRequestsPanel({
        records: resourceData,
        projects: data.projects,
        can: uiCan,
        approvalOnly: true,
      })
    );
  if (tab === 'expense_verification') return expenseVerificationView(tabs, approvalCount);
  if (tab === 'maintenance_requests') return maintenanceApprovalView(tabs);
  const source =
      tab === 'equipment_logs'
        ? resourceData.equipment_logs || []
        : tab === 'fuel_requests'
          ? resourceData.equipment_fuel_requests || []
          : data[tab] || [],
    rows = source.filter(
      (r) =>
        (tab === 'equipment_logs' ? r.approval_status : r.status) === 'Pending' &&
        (tab === 'fuel_requests'
          ? r.can_approve
          : canReviewSubmission(
              session.user,
              tab === 'equipment_logs' ? r.created_by : r.requested_by || r.submitted_by,
            )) &&
        (tab !== 'daily_reports' || canReviewSubmission(session.user, r.updated_by)) &&
        (tab !== 'expenses' ||
          (expenseReviewAvailable(r) && (!r.approval_flow || r.approval_flow.can_review))) &&
        (!filter || r.project_id === filter) &&
        JSON.stringify(r).toLowerCase().includes(search.toLowerCase()),
    );
  return `${heading('Approval inbox', 'Review the information that matters and make a confident decision.')}<div class="tabbar">${tabs.map(([key, label]) => `<button data-tab="${key}" class="${tab === key ? 'active' : ''}">${label} <span>${approvalCount(key)}</span></button>`).join('')}</div>${operationalApprovalCards(tab, rows)}`;
}
function recordsViewBase() {
  if (page === 'Cash forecasting') return '<section id="cash-forecast-host"></section>';
  if (page === 'Site report builder') return '<section id="site-report-builder-host"></section>';
  if (page === 'RFIs & submittals') return '<section id="correspondence-host"></section>';
  if (page === 'Tasks') return todoView();
  if (page === 'Approvals') return approvalView();
  const approval = false;
  const [t, title, sub, label] = approval
    ? [tab, 'Approval inbox', 'Review site submissions and expense requests.', '']
    : config[page];
  let rows = (data[t] || []).filter(
    (r) =>
      (!approval || r.status === 'Pending') &&
      (!filter || r.project_id === filter) &&
      JSON.stringify({ ...r, project: pname(r.project_id) })
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  let intro = '';
  if (page === 'Daily progress' && pageAllowed('Site report builder'))
    intro =
      '<div class="actions"><button type="button" class="btn secondary" data-page="Site report builder">Generate daily report</button></div>';
  if (t === 'attendance')
    intro = `<div class="summary-note">Recorded workers: <b>${rows.reduce((s, r) => s + Number(r.workers), 0)}</b> &nbsp; · &nbsp; Estimated wages for filtered entries: <b>${money(rows.reduce((s, r) => s + (Number(r.workers) * Number(r.daily_rate) * Number(r.hours)) / 8, 0))}</b>. Rates use an 8-hour day; these are estimates before payroll deductions.</div>`;
  if (t === 'expenses') intro = expenseFundingSummary(registerPage.fundingTotals('expenses'));
  const filterProjects =
    t === 'expenses' && companyAccounting()
      ? [...data.projects, { id: 'head-office', name: 'Head Office' }]
      : data.projects;
  const staffContent = `${t === 'staff' ? '' : heading(title, sub, approval || t === 'daily_reports' ? '' : t, label)}${approval ? `<div class="tabbar"><button data-tab="daily_reports" class="${tab === 'daily_reports' ? 'active' : ''}">Daily reports</button><button data-tab="expenses" class="${tab === 'expenses' ? 'active' : ''}">Expenses</button></div>` : ''}${intro}<div class="section-toolbar"><h2>${rows.length} records${pagedTable() ? ' on this page' : ''}</h2>${pagedTable() ? '' : filters()}</div><div class="card" id="records">${pagedTable() ? registerPage.html(pagedTable(), filterProjects) : ''}${recordTable(t, rows, approval)}</div>`;
  return t === 'staff'
    ? staffTeamsView({
        users: teamUsers,
        projects: data.projects,
        canManage: session.user.role === 'director',
        staffView: staffContent,
        tab: staffTeamsTab,
      })
    : staffContent;
}
function recordTable(t, rows, approval) {
  const cols = {
    daily_reports: ['Work & project', 'Date', 'Quantity', 'Workers', 'Status', 'Action'],
    staff: ['Name', 'Role', 'Location', 'Project'],
    attendance: ['Trade & project', 'Date', 'Workers', 'Rate / day', 'Hours', 'Est. wages'],
    materials: ['Material', 'Project', 'Stock', 'Min. stock', 'Stock health'],
    equipment: ['Equipment', 'Project', 'Registration', 'Hours', 'Status'],
    expenses: [
      'Description & project',
      'Date',
      'Category',
      'Funding source',
      'Amount',
      'Status',
      'Action',
    ],
    tasks: ['Task & project', 'Assignee', 'Due date', 'Priority', 'Status', 'Action'],
  }[t];
  return `<div class="table-wrap"><table><thead><tr>${cols.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${
    rows
      .map((r) => {
        const primary = (name) =>
          `<strong>${esc(name)}</strong><small>${esc(pname(r.project_id))}</small>`;
        const review =
          r.status === 'Pending' &&
          uiCan('approve:' + t) &&
          (t !== 'expenses' ||
            (expenseReviewAvailable(r) &&
              canReviewSubmission(session.user, r.submitted_by) &&
              (!r.approval_flow || r.approval_flow.can_review))) &&
          (t !== 'daily_reports' || canReviewSubmission(session.user, r.submitted_by, r.updated_by))
            ? `<button class="linkbutton" data-review="${t}:${r.id}:Approved" data-report-version="${r.version || 1}">Approve</button> <button class="linkbutton" data-review="${t}:${r.id}:Rejected" data-report-version="${r.version || 1}">Reject</button>`
            : r.status === 'Pending'
              ? r.approval_flow
                ? `Waiting for ${esc(r.approval_flow.waiting_for)}<small>Step ${r.approval_flow.step} of ${r.approval_flow.total_steps} · ${esc(r.approval_flow.name)} v${r.approval_flow.version}</small>`
                : 'Awaiting review'
              : 'Reviewed';
        const cells = {
          daily_reports: [
            `<button class="report-link" data-report-detail="${r.id}">${esc(r.activity)}</button><small>${esc(pname(r.project_id))}</small>`,
            date(r.report_date),
            r.quantity == null ? 'Not recorded' : `${formatQuantity(r.quantity)} ${esc(r.unit)}`,
            r.workers,
            badge(r.status) +
              (r.approval_flow
                ? `<small>${esc(r.approval_flow.name)} · step ${r.approval_flow.step}/${r.approval_flow.total_steps}</small>`
                : ''),
            review,
          ],
          staff: [
            `<strong>${esc(r.name)}</strong>`,
            esc(r.role),
            esc(r.location),
            esc(pname(r.project_id)),
          ],
          attendance: [
            primary(r.trade),
            date(r.work_date),
            r.workers,
            money(r.daily_rate),
            r.hours,
            money((r.workers * r.daily_rate * r.hours) / 8),
          ],
          materials: [
            `<strong>${esc(r.name)}</strong>`,
            esc(pname(r.project_id)),
            `${formatQuantity(r.stock)} ${esc(r.unit)}`,
            formatQuantity(r.minimum),
            badge(Number(r.stock) < Number(r.minimum) ? 'At risk' : 'On track'),
          ],
          equipment: [
            `<strong>${esc(r.name)}</strong>`,
            esc(pname(r.project_id)),
            esc(r.registration),
            r.hours,
            badge(r.status),
          ],
          expenses: [
            primary(r.description),
            date(r.expense_date),
            esc(r.category),
            esc(expenseFundingLabel(r)) +
              (r.payment_recipient ? `<small>Pay to ${esc(r.payment_recipient)}</small>` : ''),
            money(r.amount),
            badge(r.status) +
              expensePaymentStatus(r) +
              (r.review_note ? `<small>${esc(r.review_note)}</small>` : ''),
            r.funding_source === 'site_advance'
              ? pageAllowed('Site advances')
                ? '<button class="linkbutton" type="button" data-page="Site advances">Open Site Advances</button>'
                : ''
              : expensePaymentAction(r, canConfirmExpensePayment()) || review,
          ],
          tasks: [
            `<button class="report-link" data-task-detail="${r.id}">${esc(r.title)}</button><small>${esc(pname(r.project_id))}</small>`,
            esc(r.assignee),
            date(r.due_date),
            badge(r.priority),
            badge(r.status),
            r.status !== 'Done' &&
            (!r.linked_report_id || r.linked_report_status === 'Rejected') &&
            uiCan('create:tasks')
              ? `<button class="linkbutton" data-review="tasks:${r.id}:${r.status === 'To do' ? 'In progress' : 'Done'}">${r.status === 'To do' ? 'Start task' : 'Complete'}</button>`
              : 'Completed',
          ],
        }[t];
        return `<tr data-record-id="${esc(r.id)}">${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`;
      })
      .join('') ||
    `<tr><td colspan="${cols.length}" class="empty">${approval ? 'You’re all caught up. No pending approvals.' : 'No records found. Add a record to get started.'}</td></tr>`
  }</tbody></table></div>`;
}
function settingsViewWithoutAi() {
  return `${heading('Workspace settings', 'Company identity, recovery tools and access reference. Manage user logins in Staff & teams.')}${brandingForm()}<section id="system-protection-host"></section><div class="card"><div class="card-head"><h2>Role permissions</h2><button type="button" class="linkbutton" data-page="Staff & teams">Open Staff & teams</button></div><div class="table-wrap"><table><thead><tr><th>Role</th><th>Responsibilities</th><th>Project access</th></tr></thead><tbody>${[
    ['Director', 'Portfolio, project creation, people, approvals, user access', 'All projects'],
    ['Project manager', 'Site operations, expenses, tasks and approvals', 'Assigned projects'],
    [
      'Site supervisor',
      'Daily reports, labour, materials, equipment and tasks; permissions can be customized',
      'Assigned projects',
    ],
    ['Engineer', 'Daily progress, labour, equipment and tasks', 'Assigned projects'],
    ['Accountant', 'Expense recording and finance approvals', 'Assigned projects'],
    ['Storekeeper', 'Material inventory', 'Assigned projects'],
    ['HR', 'Staff and labour attendance', 'Assigned projects'],
    ['Driver', 'Daily logs for specifically assigned vehicles', 'Assigned projects and equipment'],
    [
      'Equipment operator',
      'Daily work, meter, fuel and issue logs for assigned machines',
      'Assigned projects and equipment',
    ],
  ]
    .map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`)
    .join('')}</tbody></table></div></div>`;
}
const projectField = [
  'project_id',
  'Project',
  'select',
  () => data.projects.map((p) => [p.id, p.name]),
];
const fields = {
  projects: [
    ['name', 'Project name'],
    ['code', 'Contract code'],
    [
      'type',
      'Project type',
      'select',
      [
        ['Road', 'Road'],
        ['Water supply', 'Water supply'],
        ['Building', 'Building'],
      ],
    ],
    [
      'province',
      'Province',
      'select',
      ['Koshi', 'Madhesh', 'Bagmati', 'Gandaki', 'Lumbini', 'Karnali', 'Sudurpashchim'].map((x) => [
        x,
        x,
      ]),
    ],
    ['district', 'District'],
    ['location', 'Site location'],
    ['client', 'Client / employer'],
    ['manager', 'Project manager'],
    ['budget', 'Contract value (NPR)', 'number'],
    ['start_date', 'Start date', 'date'],
    ['end_date', 'Completion date', 'date'],
  ],
  staff: [
    ['name', 'Full name'],
    ['role', 'Job title'],
    ['location', 'Office / site location'],
    ['phone', 'Phone number', 'tel'],
    ['project_id', 'Assigned project', 'optional-project'],
  ],
  attendance: [
    projectField,
    ['work_date', 'Work date', 'date'],
    ['trade', 'Trade / labour group'],
    ['workers', 'Number of workers', 'number'],
    ['daily_rate', 'Daily rate (NPR / worker)', 'number'],
    ['hours', 'Hours worked per worker', 'number'],
  ],
  materials: [
    projectField,
    ['name', 'Material name'],
    ['unit', 'Unit'],
    ['stock', 'Opening stock', 'number'],
    ['minimum', 'Minimum stock', 'number'],
  ],
  equipment: [
    projectField,
    ['name', 'Equipment name'],
    ['registration', 'Registration / asset number'],
    ['status', 'Status', 'select', ['Active', 'Idle', 'Maintenance'].map((x) => [x, x])],
    ['hours', 'Meter hours', 'number'],
  ],
  expenses: [
    projectField,
    ['expense_date', 'Expense date', 'date'],
    [
      'category',
      'Category',
      'select',
      ['Materials', 'Labour', 'Equipment', 'Transport', 'Subcontractor', 'Office', 'Other'].map(
        (x) => [x, x],
      ),
    ],
    ['description', 'Description'],
    ['amount', 'Amount (NPR)', 'number'],
  ],
  tasks: [
    projectField,
    ['title', 'Task title'],
    ['description', 'Task description', 'textarea'],
    ['assignee', 'Assigned to'],
    ['due_date', 'Due date', 'date'],
    ['priority', 'Priority', 'select', ['Medium', 'High', 'Low'].map((x) => [x, x])],
  ],
  users: [
    ['name', 'Full name'],
    ['email', 'Email', 'email'],
    ['password', 'Temporary password (12+ characters)', 'password'],
    [
      'role',
      'Role',
      'select',
      [
        'director',
        'project_manager',
        'site_supervisor',
        'engineer',
        'accountant',
        'storekeeper',
        'hr',
        'driver',
        'equipment_operator',
      ].map((x) => [x, x.replaceAll('_', ' ')]),
    ],
    ['project_ids', 'Project assignments', 'multi-project'],
  ],
};
function modal(content) {
  $('#modal-root').innerHTML =
    `<div class="modal-backdrop"><section class="modal" role="dialog" aria-modal="true" aria-label="Record editor">${content}</section></div>`;
  const modalShell = $('#modal-root').querySelector('.modal');
  if (modalShell.querySelector(':scope > .detail-body'))
    modalShell.classList.add('record-detail-modal');
  $('#modal-root')
    .querySelectorAll('[data-close],#cancel,#cancel-user,#account-cancel')
    .forEach((button) => {
      button.type = 'button';
      button.addEventListener('click', (event) => {
        event.preventDefault();
        close();
      });
    });
  $('#modal-root')
    .querySelector('.modal-backdrop')
    .addEventListener('click', (e) => {
      if (e.target.classList.contains('modal-backdrop')) close();
    });
  enhanceDataTables({
    root: $('#modal-root'),
    csrf: session.csrf_token,
    company: branding.company_name,
    page,
    toast,
  });
  $('#modal-root').querySelector('input,select,button')?.focus();
}
function close() {
  if (globalThis.history?.state?.activity?.open && $('#modal-root .modal')) history.back();
  $('#modal-root').innerHTML = '';
}
function create(t) {
  if (t === 'daily_reports') return openDailySiteReport();
  if (t === 'users') return editTeamUser();
  modal(
    `<form id="record-form"><div class="modal-header"><h2>${t === 'users' ? 'Add team member' : t === 'projects' ? 'Create project' : 'Add ' + t.replaceAll('_', ' ')}</h2><button type="button" data-close aria-label="Close">×</button></div><div class="form-grid">${fields[
      t
    ]
      .map(([k, label, type = 'text', options]) => {
        let input;
        if (type === 'select' || type === 'optional-project' || type === 'multi-project') {
          const opts = type.includes('project')
            ? data.projects.map((p) => [p.id, p.name])
            : typeof options === 'function'
              ? options()
              : options;
          input = `<select name="${k}" ${type === 'multi-project' ? 'multiple' : type === 'optional-project' ? '' : 'required'}>${type === 'optional-project' ? '<option value="">Head office</option>' : ''}${opts.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('')}</select>`;
        } else
          input =
            type === 'textarea'
              ? `<textarea name="${k}" rows="3"></textarea>`
              : `<input name="${k}" type="${type}" ${type === 'date' ? `value="${today()}"` : ''} ${type === 'number' ? `min="${k === 'workers' || k === 'hours' ? 1 : 0}" step="${k === 'workers' ? 1 : 'any'}"` : ''} ${k === 'hours' ? 'value="8" max="24"' : ''} ${type === 'password' ? 'minlength="12"' : ''} ${k === 'phone' ? '' : 'required'} maxlength="2000">`;
        return `<label class="field ${type === 'textarea' || type === 'multi-project' ? 'wide' : ''}">${label}${input}</label>`;
      })
      .join(
        '',
      )}${t === 'projects' ? projectOpeningSetup() : ''}</div><p class="form-error" id="form-error" role="alert"></p><div class="modal-footer"><button class="btn secondary" type="button" id="cancel">Cancel</button><button class="btn" type="submit">Save ${t === 'projects' ? 'project' : 'record'}</button></div></form>`,
  );
  $('#cancel').onclick = close;
  const canAddParty = uiCan('view:commerce') && uiCan('manage:parties');
  if (t === 'projects')
    addPartyLookup($('#record-form').elements.client, { api, canAdd: canAddParty, type: 'Client' });
  if (t === 'expenses') setupExpenseMilestone($('#record-form'));
  const submitExpense =
    t === 'expenses'
      ? bindExpenseFunding({
          form: $('#record-form'),
          api,
          canAddParty,
          projectManager: session.user.role === 'project_manager',
        })
      : null;
  $('#record-form').onsubmit = async (e) => {
    e.preventDefault();
    const btn = e.submitter;
    btn.disabled = true;
    const fd = new FormData(e.target),
      body = Object.fromEntries(fd);
    if (t === 'users') body.project_ids = fd.getAll('project_ids');
    try {
      if (submitExpense) {
        const message = await submitExpense(body);
        close();
        toast(message);
        await refresh();
        return;
      }
      const saved = await api(t, 'POST', body);
      close();
      if (saved.offline_queued) return;
      await refresh();
      toast(
        saved.replayed
          ? 'Report already saved; existing record recovered'
          : 'Record saved successfully',
      );
    } catch (err) {
      const error = $('#form-error');
      if (error) error.textContent = err.message;
      else toast(err.message);
      btn.disabled = false;
    }
  };
}
function todoView() {
  const identities = [session.user.name, session.user.email]
    .filter(Boolean)
    .map((x) => x.trim().toLowerCase());
  const rows = (data.tasks || []).filter(
    (t) =>
      (todoScope !== 'mine' ||
        t.assigned_user_id === session.user.id ||
        identities.includes(
          String(t.assignee || '')
            .trim()
            .toLowerCase(),
        )) &&
      (!filter || t.project_id === filter) &&
      JSON.stringify(t).toLowerCase().includes(search.toLowerCase()),
  );
  const open = rows.filter((t) => t.status !== 'Done'),
    overdue = open.filter((t) => t.due_date && date(t.due_date) < today()).length;
  return (
    heading(
      'Tasks',
      'Plan your next steps, open discussions, and track completion.',
      'tasks',
      uiCan('create:tasks') ? 'Create task' : '',
    ) +
    `<div class="summary-note">${open.length} open · ${overdue} overdue · ${rows.filter((t) => t.status === 'Done').length} completed</div><div class="tabbar" role="tablist" aria-label="Task status"><button role="tab" data-task-status="ongoing" aria-selected="${taskStatusTab === 'ongoing'}" class="${taskStatusTab === 'ongoing' ? 'active' : ''}">Ongoing tasks <span>${open.length}</span></button><button role="tab" data-task-status="completed" aria-selected="${taskStatusTab === 'completed'}" class="${taskStatusTab === 'completed' ? 'active' : ''}">Completed tasks <span>${rows.length - open.length}</span></button></div><div class="section-toolbar"><label>Show <select id="todo-scope"><option value="mine" ${todoScope === 'mine' ? 'selected' : ''}>Assigned to me</option><option value="all" ${todoScope === 'all' ? 'selected' : ''}>All permitted tasks</option></select></label>${filters()}</div><p class="accounts-note"><b>Assigned to me</b> is your personal to-do view. <b>All permitted tasks</b> is the project/team register. Both use the same task, discussion and completion history.</p><div class="card">${recordTable(
      'tasks',
      rows
        .filter((t) => (taskStatusTab === 'completed' ? t.status === 'Done' : t.status !== 'Done'))
        .sort(
          (a, b) =>
            (a.status === 'Done') - (b.status === 'Done') ||
            String(a.due_date || '9999').localeCompare(String(b.due_date || '9999')),
        ),
      false,
    )}</div>`
  );
}
async function loadProjectActivity(id, from = '', to = '') {
  const root = document.querySelector('#project-activity');
  if (!root) return;
  const entries = [],
    scoped = (rows) => (rows || []).filter((r) => r.project_id === id);
  const add = (
    category,
    title,
    r,
    when,
    actor,
    status = '',
    kind = 'record',
    recordId = r.id,
    permission = '',
  ) => {
    if (!when) return;
    entries.push({
      category,
      title,
      when: String(when),
      actor: actor || 'Not recorded',
      status,
      kind,
      id: recordId,
      record: r,
      permission,
    });
  };
  const register = (rows, category, title, dateKey, actorKey, permission = '') => {
    for (const r of scoped(rows)) {
      add(
        category,
        title(r),
        r,
        r.created_at || r[dateKey],
        r[actorKey] || r.created_by_name || r.submitted_by_name || r.requested_by_name,
        r.status || r.approval_status,
        'record',
        r.id,
        permission,
      );
      if (r.reviewed_at)
        add(
          category,
          'Reviewed: ' + title(r),
          r,
          r.reviewed_at,
          r.reviewed_by_name,
          r.status || r.approval_status,
          'record',
          r.id,
          permission,
        );
      if (r.fulfilled_date)
        add(
          category,
          'Refilled: ' + title(r),
          r,
          r.fulfilled_date,
          r.fulfilled_by_name,
          'Fulfilled',
          'record',
          r.id,
          permission,
        );
      if (r.completed_date)
        add(
          category,
          'Completed: ' + title(r),
          r,
          r.completed_date,
          r.completed_by_name,
          'Completed',
          'record',
          r.id,
          permission,
        );
    }
  };
  register(
    resourceData.material_use_history,
    'Materials',
    (r) => 'Site use · ' + r.action + ' · ' + r.note,
    'created_at',
    'actor_name',
  );
  register(
    resourceData.material_transactions,
    'Materials',
    (r) =>
      `${r.type || r.transaction_type || 'Stock movement'} · ${r.quantity ?? ''} ${r.unit || ''}`,
    'transaction_date',
    'created_by_name',
  );
  register(
    procurementData.requests,
    'Procurement',
    (r) => `${r.request_no || 'Material request'} · ${r.item_description || ''}`,
    'request_date',
    'submitted_by_name',
  );
  register(
    procurementData.purchase_orders,
    'Procurement',
    (r) => `Purchase order ${r.po_no || ''}`,
    'po_date',
    'issued_by_name',
  );
  register(
    procurementData.store_requests,
    'Materials',
    (r) => `${r.request_no || 'Store request'} · ${r.purpose || ''}`,
    'request_date',
    'requested_by_name',
  );
  register(
    procurementData.goods_receipts,
    'Materials',
    (r) => `Goods received · ${r.grn_no || ''}`,
    'receipt_date',
    'received_by_name',
  );
  register(
    resourceData.equipment_logs,
    'Equipment',
    (r) => `Daily log · ${r.work_description || r.reference || ''}`,
    'log_date',
    'created_by_name',
  );
  register(
    resourceData.equipment_fuel_requests,
    'Equipment',
    (r) => `Fuel request · ${r.requested_quantity || ''} L`,
    'request_date',
    'requested_by_name',
  );
  register(
    resourceData.equipment_maintenance_requests,
    'Equipment',
    (r) => `Maintenance · ${r.issue_description || r.purpose || r.description || ''}`,
    'request_date',
    'requested_by_name',
  );
  for (const r of resourceData.equipment_transfers || [])
    if (r.from_project_id === id || r.to_project_id === id)
      add(
        'Equipment',
        r.to_project_id === id
          ? 'Equipment transferred into project'
          : 'Equipment transferred out of project',
        r,
        r.created_at || r.transfer_date,
        r.created_by_name,
      );
  if (uiCan('view:labour'))
    register(
      labourData.attendance,
      'Labour',
      (r) =>
        `Attendance · ${labourData.workers.find((w) => w.id === r.worker_id)?.name || 'Worker'} · ${r.work_status || ''}`,
      'work_date',
      'created_by_name',
    );
  if (uiCan('view:labour_pay'))
    register(
      labourData.payroll_events,
      'Finance',
      (r) => 'Payroll · ' + r.action + ' · ' + r.note,
      'created_at',
      'actor_name',
      'view:labour_pay',
    );
  if (uiCan('view:labour'))
    register(
      labourData.reviews,
      'Labour',
      (r) => 'Attendance ' + r.status + ' · ' + r.note,
      'created_at',
      'reviewed_by_name',
    );
  if (uiCan('view:expenses'))
    register(
      data.expenses,
      'Finance',
      (r) => r.description || 'Expense',
      'expense_date',
      'created_by_name',
      'view:expenses',
    );
  if (uiCan('view:commerce')) {
    register(
      commerceData.bills,
      'Finance',
      (r) => `${r.type || ''} bill · ${r.number || ''}`,
      'bill_date',
      'created_by_name',
      'view:commerce',
    );
    register(
      commerceData.payments,
      'Finance',
      (r) => `Payment · ${r.reference || r.direction || ''}`,
      'payment_date',
      'created_by_name',
      'view:commerce',
    );
  }
  if (uiCan('view:labour_pay') && labourData.can_view_pay)
    register(
      labourData.payments,
      'Finance',
      (r) => `Labour payment · ${r.reference || r.kind || ''}`,
      'payment_date',
      'created_by_name',
      'view:labour_pay',
    );
  for (const milestone of scoped(timelineData))
    for (const event of milestone.history || [])
      add(
        'Timeline',
        `${event.action} · ${event.title || milestone.title}`,
        milestone,
        event.at,
        event.actor_name,
      );
  if (uiCan('view:safety'))
    for (const r of scoped(safetyData.records))
      for (const event of r.history || [])
        add('Safety', event.action + ' · ' + r.title, r, event.at, event.actor_name, event.status);
  if (uiCan('view:quality'))
    for (const r of scoped(qualityData.records))
      for (const event of r.history || [])
        add('Quality', event.action + ' · ' + r.title, r, event.at, event.actor_name, event.status);
  const sources = [
    ...scoped(data.daily_reports).map((r) => ({
      r,
      kind: 'report',
      category: 'Reports',
      path: 'daily_reports/',
      title: r.activity,
    })),
    ...scoped(data.tasks).map((r) => ({
      r,
      kind: 'task',
      category: 'Tasks',
      path: 'tasks/',
      title: r.title,
    })),
  ];
  let failed = 0,
    next = 0;
  if (uiCan('view:documents'))
    try {
      const documents = await api('project-documents?project_id=' + encodeURIComponent(id));
      for (const r of documents.records || [])
        for (const v of r.versions || [])
          add(
            'Documents',
            r.title + ' · ' + v.revision_label,
            { ...r, activity_version_id: v.id },
            v.uploaded_at,
            v.uploaded_by_name,
            v.version === r.version ? 'Latest revision' : 'Previous revision',
            'document',
          );
    } catch {
      failed++;
    }
  // Bound concurrent requests for large projects; each detail endpoint checks access.
  await Promise.all(
    Array.from({ length: Math.min(4, sources.length) }, async () => {
      while (next < sources.length) {
        const source = sources[next++],
          { r, kind, category, path, title } = source;
        try {
          const detail = await api(path + r.id);
          for (const e of detail.history || [])
            add(category, `${e.action} · ${title}`, r, e.created_at, e.actor_name, e.action, kind);
          for (const m of detail.messages || [])
            add(
              category,
              `Discussion · ${title}: ${m.body}`,
              r,
              m.created_at,
              m.author_name,
              'Comment',
              kind,
            );
        } catch {
          failed++;
          add(
            category,
            title,
            r,
            r.updated_at || r.created_at || r.report_date || r.due_date,
            r.updated_by_name || r.submitted_by_name,
            r.status,
            kind,
          );
        }
      }
    }),
  );
  if (!root.isConnected) return;
  const visible = entries
    .filter((e) => (!from || date(e.when) >= from) && (!to || date(e.when) <= to))
    .sort((a, b) => b.when.localeCompare(a.when));
  root.innerHTML = `<h3>Project activity</h3><p class="accounts-note">Report and task revision histories, discussions, and linked operational records. Other sections show recorded submissions and dated decisions where available; this is not a complete audit of every field edit. Select an activity to open its record. Only records available to your account appear.${failed ? ' Some histories could not load. Refresh to retry.' : ''}</p><label>Activity type <select id="activity-category"><option value="">All activity</option>${[
    ...new Set(visible.map((e) => e.category)),
  ]
    .sort()
    .map((c) => `<option>${esc(c)}</option>`)
    .join('')}</select></label><div id="activity-results"></div>`;
  const browser = globalThis.history;
  const savedReview = browser?.state?.activity;
  const select = root.querySelector('select');
  if (savedReview?.category) select.value = savedReview.category;
  const keyFor = (entry) =>
    JSON.stringify([
      entry.category,
      entry.kind,
      entry.id,
      entry.when,
      entry.record.activity_version_id,
    ]);
  const draw = () => {
    const rows = visible.filter(
      (e) =>
        !root.querySelector('select').value || e.category === root.querySelector('select').value,
    );
    root.querySelector('#activity-results').innerHTML =
      `<div class="table-wrap"><table><thead><tr><th>Date / time (Nepal)</th><th>Section</th><th>Activity / record</th><th>Recorded by</th><th>Status / action</th></tr></thead><tbody>${rows.map((e) => `<tr><td>${esc(e.when.length > 10 ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kathmandu', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(e.when)) : date(e.when))}</td><td>${esc(e.category)}</td><td>${e.kind ? `<button class="report-link" data-activity-kind="${e.kind}" data-activity-id="${esc(e.id)}">${esc(e.title)}</button>` : esc(e.title)}</td><td>${esc(e.actor)}</td><td>${esc(e.status)}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">No activity in this period.</td></tr>'}</tbody></table></div>`;
    root.querySelectorAll('[data-activity-id]').forEach((button, index) => {
      button.onclick = async () => {
        try {
          const entry = rows[index];
          const activity = { category: select.value, key: keyFor(entry) };
          browser?.replaceState({ activity }, '');
          if (entry.kind !== 'document')
            browser?.pushState({ activity: { ...activity, open: true } }, '');
          await openProjectActivityEntry(entry, id);
        } catch (error) {
          toast(error.message);
        }
      };
    });
    enhanceDataTables({
      root: root.querySelector('#activity-results'),
      csrf: session.csrf_token,
      company: branding.company_name,
      page: 'Project activity',
      toast,
    });
  };
  select.onchange = () => {
    browser?.replaceState({ activity: { category: select.value } }, '');
    draw();
  };
  draw();
  if (savedReview?.key) {
    const rows = visible.filter((entry) => !select.value || entry.category === select.value);
    const index = rows.findIndex((entry) => keyFor(entry) === savedReview.key);
    const button = root.querySelectorAll('[data-activity-id]')[index];
    if (button) {
      while (button.closest('tr').hidden) {
        const next = root.querySelector('[data-next]:not(:disabled)');
        if (!next) break;
        next.click();
      }
      button.focus();
      if (savedReview.open) await openProjectActivityEntry(rows[index], id);
    }
  }
}
function packageRecords(id) {
  const spec = [
    ['tasks', 'Tasks', data.tasks, (r) => r.title, 'due_date'],
    ['reports', 'Daily reports', data.daily_reports, (r) => r.activity, 'report_date'],
    [
      'materials',
      'Store movements',
      resourceData.material_transactions,
      (r) => `${r.type} · ${formatQuantity(r.quantity)} · ${r.reference || ''}`,
      'transaction_date',
    ],
    [
      'equipment',
      'Equipment logs',
      resourceData.equipment_logs,
      (r) => r.work_description || r.reference || 'Machine log',
      'log_date',
    ],
    ...(uiCan('view:expenses')
      ? [['expenses', 'Expense register', data.expenses, (r) => r.description, 'expense_date']]
      : []),
    [
      'requests',
      'Material requests',
      procurementData.requests,
      (r) => `${r.request_no || ''} · ${r.item_description}`,
      'request_date',
    ],
    [
      'orders',
      'Purchase orders',
      procurementData.purchase_orders,
      (r) => `${r.po_no} · ${r.supplier_name}`,
      'po_date',
    ],
  ];
  const permissions = {
    tasks: ['create:tasks', 'comment:tasks'],
    reports: ['create:daily_reports', 'approve:daily_reports'],
    materials: ['create:materials', 'receive:goods'],
    equipment: ['create:equipment', 'submit:equipment_logs', 'approve:equipment_logs'],
    expenses: ['view:expenses'],
    requests: [
      'create:procurement',
      'verify:procurement',
      'approve:procurement',
      'issue:purchase_orders',
      'receive:goods',
    ],
    orders: ['issue:purchase_orders', 'receive:goods'],
  };
  return spec
    .filter(([type]) => permissions[type].some(uiCan))
    .flatMap(([type, label, rows, title, day]) =>
      (rows || [])
        .filter((r) => r.project_id === id)
        .map((r) => ({
          type,
          label,
          id: r.id,
          title: title(r),
          date: date(r[day]),
          status: r.approval_status || r.status || 'Recorded',
          source: r,
          link: workPackageData.links.find((l) => l.entity_type === type && l.entity_id === r.id),
        })),
    );
}
function workPackagesHtml(id, packageIds) {
  const packages = workPackageData.packages.filter(
    (p) => p.project_id === id && packageIds.has(p.id),
  );
  if (!packages.length) return '';
  const records = packageRecords(id),
    unallocated = records.filter((r) => !r.link),
    items = (controlsData.boq_items || []).filter((i) => i.project_id === id),
    measurements = (controlsData.measurements || []).filter((m) => m.project_id === id);
  const rowsTable = (rows) =>
    `<div class="table-wrap"><table><thead><tr><th>Section / date</th><th>Record</th><th>Status</th><th>Allocated by</th>${workPackageData.can_allocate ? '<th>Action</th>' : ''}</tr></thead><tbody>${rows.map((r) => `<tr><td>${esc(r.label)}<br><small>${esc(r.date)}</small></td><td>${r.type === 'tasks' || r.type === 'reports' ? `<button class="report-link" ${r.type === 'tasks' ? 'data-project-task' : 'data-project-report'}="${esc(r.id)}">${esc(r.title)}</button>` : esc(r.title)}</td><td>${badge(r.status)}</td><td>${esc(r.link?.allocated_by_name || 'Unallocated')}<br><small>${date(r.link?.allocated_at)}</small></td>${workPackageData.can_allocate ? `<td><button class="linkbutton" data-package-link="${esc(r.type + ':' + r.id)}">${r.link ? 'Move / unallocate' : 'Assign package'}</button></td>` : ''}</tr>`).join('') || '<tr><td colspan="5" class="empty">No linked records.</td></tr>'}</tbody></table></div>`;
  return `<details class="stage-package-records"><summary>BOQ quantities and package records</summary>${packages
    .map((p) => {
      const linked = records.filter((r) => r.link?.cost_code_id === p.id),
        boq = items.filter((i) => i.cost_code_id === p.id),
        approved = measurements.filter(
          (m) => m.status === 'Approved' && boq.some((i) => i.id === m.boq_item_id),
        ),
        expenses = linked
          .filter((r) => r.type === 'expenses' && r.status === 'Approved')
          .reduce((n, r) => n + Number(r.source.amount), 0);
      return `<section class="project-section"><h4>${esc(p.code)} · ${esc(p.name)}</h4><p class="accounts-note">${p.parent_code ? 'Parent: ' + esc(p.parent_code) + ' · ' : ''}${p.active === false ? 'Inactive · ' : ''}${linked.length} linked records · ${boq.length} BOQ items · ${approved.length} approved measurements</p>${uiCan('view:expenses') ? `<p>Approved expense-register entries: <b>${money(expenses)}</b></p>` : ''}<details><summary>BOQ quantities and approved work</summary><div class="table-wrap"><table><thead><tr><th>Item</th><th>Revised quantity</th><th>Approved quantity</th><th>Complete</th></tr></thead><tbody>${
        boq
          .map((i) => {
            const qty = approved
                .filter((m) => m.boq_item_id === i.id)
                .reduce((n, m) => n + Number(m.quantity), 0),
              opening = Number(i.opening_quantity || 0),
              pct =
                Number(i.revised_quantity) > 0
                  ? ((opening + qty) / Number(i.revised_quantity)) * 100
                  : 0;
            return `<tr><td>${esc(i.item_no)} · ${esc(i.description)}</td><td>${formatQuantity(i.revised_quantity)} ${esc(i.unit)}</td><td>${formatQuantity(qty)} ${esc(i.unit)}</td><td>${pct.toFixed(1)}%${opening ? `<small>Includes opening quantity ${formatQuantity(opening, 3)} ${esc(i.unit)}</small>` : ''}${pct > 100 ? ' · exceeds revised quantity' : ''}</td></tr>`;
          })
          .join('') || '<tr><td colspan="4">No BOQ items available for this package.</td></tr>'
      }</tbody></table></div></details><details><summary>Linked site records · ${linked.length}</summary>${rowsTable(linked)}</details></section>`;
    })
    .join(
      '',
    )}<section class="project-section"><h4>Unallocated site records · ${unallocated.length}</h4>${rowsTable(unallocated)}</section></details>`;
}
async function ensureStagePackage(stage) {
  const projectId = stage.project_id;
  let packages = workPackageData.packages;
  if (stage.cost_code_id) {
    const existing = packages.find(
      (item) =>
        item.id === stage.cost_code_id && item.project_id === projectId && item.active !== false,
    );
    if (!existing) throw Error('Choose an active BOQ group for this stage.');
    return existing;
  }
  const code = 'STAGE-' + stage.id;
  const findGroup = () =>
    packages.find(
      (item) => item.project_id === projectId && item.code === code && item.active !== false,
    );
  let group = findGroup();
  if (!group) {
    try {
      group = await api('project-controls/cost-codes', 'POST', {
        project_id: projectId,
        code,
        name: stage.title.slice(0, 200),
        budget: 0,
      });
    } catch (error) {
      // Another session may have created the stage group before its link was saved.
      ({ packages } = await api('work-packages'));
      group = findGroup();
      if (!group) throw error;
    }
  }
  await api('timeline/' + stage.id, 'PATCH', {
    action: 'link_package',
    version: stage.version,
    cost_code_id: group.id,
  });
  return group;
}
function addStageWorkPackage(stage) {
  if (!stage.cost_code_id && !uiCan('manage:timeline'))
    return toast('Ask a timeline manager to link this stage to a BOQ group.');
  const id = stage.project_id;
  const plan = uiCan('manage:timeline');
  modal(`<form id="package-form"><div class="modal-header"><h2>Add work package</h2><button type="button" data-close aria-label="Close">×</button></div>
    <div class="form-grid"><p class="wide">Stage <strong>${esc(stage.title)}</strong></p>
    <label class="field wide">Work section / location<input name="name" maxlength="200" required placeholder="e.g. Clear vegetation"></label></div>
    <p class="form-error" role="alert"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">${plan ? 'Create package and plan its schedule' : 'Create package'}</button></div></form>`);
  const form = $('#package-form');
  let parent;
  form.onsubmit = async (event) => {
    event.preventDefault();
    event.submitter.disabled = true;
    let saved;
    try {
      parent ||= await ensureStagePackage(stage);
      saved = await api('project-controls/cost-codes', 'POST', {
        name: form.elements.name.value,
        parent_code: parent.code,
        project_id: id,
        budget: 0,
      });
    } catch (error) {
      form.querySelector('.form-error').textContent = error.message;
      event.submitter.disabled = false;
      return;
    }
    close();
    toast('Work package added to ' + stage.title);
    try {
      await refresh();
      if (plan) editMilestone(id, undefined, saved.id, stage);
    } catch (error) {
      toast(error.message);
    }
  };
}
function setupStagePackages(stage) {
  const projectId = stage.project_id;
  const model = stagePackageModel(project(projectId), timelineData, workPackageData.packages);
  const existing = model.unattachedPackages().filter((item) => item.active !== false);
  if (!existing.length) return toast('No BOQ groups are available for this stage.');
  modal(`<form id="stage-package-setup-form"><div class="modal-header"><h2>Link existing BOQ group</h2><button type="button" data-close aria-label="Close">×</button></div>
    <div class="form-grid"><p class="wide"><strong>${esc(stage.title)}</strong></p>
    <label class="field wide">BOQ group<select name="package_id" required>
      <option value="">Choose a BOQ group</option>
      ${existing.map((item) => `<option value="${esc(item.id)}">${esc(item.code + ' · ' + item.name)}</option>`).join('')}
    </select></label></div><p class="form-error" role="alert"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">Link to stage</button></div></form>`);
  const form = $('#stage-package-setup-form');
  form.onsubmit = async (event) => {
    event.preventDefault();
    event.submitter.disabled = true;
    try {
      await api('timeline/' + stage.id, 'PATCH', {
        action: 'link_package',
        version: stage.version,
        cost_code_id: form.elements.package_id.value,
      });
    } catch (error) {
      form.querySelector('.form-error').textContent = error.message;
      event.submitter.disabled = false;
      return;
    }
    close();
    toast('BOQ group linked to stage');
    try {
      await refresh();
    } catch (error) {
      toast(error.message);
    }
  };
}

function bindWorkPackages(id, root, packageIds) {
  for (const button of root.querySelectorAll('[data-project-task]'))
    button.onclick = () => viewTask(button.dataset.projectTask);
  for (const button of root.querySelectorAll('[data-project-report]'))
    button.onclick = () => viewReport(button.dataset.projectReport);
  root.querySelectorAll('[data-package-link]').forEach(
    (button) =>
      (button.onclick = () => {
        const [type, recordId] = button.dataset.packageLink.split(':'),
          record = packageRecords(id).find((r) => r.type === type && r.id === recordId);
        if (!record) return;
        modal(
          `<form id="package-link-form"><div class="modal-header"><h2>Assign work package</h2><button type="button" data-close>×</button></div><div class="form-grid"><p class="wide">${esc(record.title)}</p><label class="field wide">Work package<select name="cost_code_id"><option value="">Unallocated / general project</option>${workPackageData.packages
            .filter((p) => p.project_id === id && p.active !== false && packageIds.has(p.id))
            .map(
              (p) =>
                `<option value="${esc(p.id)}" ${record.link?.cost_code_id === p.id ? 'selected' : ''}>${esc(p.code + ' · ' + p.name)}</option>`,
            )
            .join(
              '',
            )}</select></label></div><p class="form-error" role="alert"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">Save allocation</button></div></form>`,
        );
        document.querySelector('#package-link-form').onsubmit = async (event) => {
          event.preventDefault();
          event.submitter.disabled = true;
          const cost_code_id = new FormData(event.target).get('cost_code_id');
          try {
            await api('work-packages', cost_code_id ? 'POST' : 'DELETE', {
              entity_type: type,
              entity_id: recordId,
              cost_code_id,
            });
            close();
            await refresh();
            toast('Work package allocation saved');
          } catch (error) {
            event.target.querySelector('.form-error').textContent = error.message;
            event.submitter.disabled = false;
          }
        };
      }),
  );
}
async function openProjectActivityEntry(entry, projectId) {
  const record = entry.record;
  if (
    record.project_id !== projectId &&
    record.from_project_id !== projectId &&
    record.to_project_id !== projectId
  )
    throw Error('This record is unavailable in this project.');
  if (entry.permission && !uiCan(entry.permission))
    throw Error('This record is no longer included in your access.');
  if (entry.kind === 'task') return viewTask(entry.id);
  if (entry.kind === 'report') return viewReport(entry.id);
  if (entry.kind === 'document') {
    if (!uiCan('view:documents')) throw Error('Document access is unavailable.');
    pendingSearchDocument = {
      projectId,
      id: entry.id,
      versionId: record.activity_version_id,
    };
    return openProjectWorkspace(projectId, 'Documents');
  }
  if (
    ['Materials', 'Procurement', 'Equipment'].includes(entry.category) &&
    !pageAllowed(entry.category)
  )
    throw Error('This record is no longer included in your access.');
  const permission = {
    Labour: 'view:labour',
    Safety: 'view:safety',
    Quality: 'view:quality',
  }[entry.category];
  if (permission && !uiCan(permission))
    throw Error('This record is no longer included in your access.');
  if (
    entry.category === 'Finance' &&
    !['view:expenses', 'view:commerce', 'view:labour_pay'].some(uiCan)
  )
    throw Error('Financial access is unavailable.');
  // Use explicit fields rather than exposing raw records, internal IDs or private metadata.
  const fields = [
    ['request_no', 'Request number'],
    ['po_no', 'Purchase order'],
    ['grn_no', 'Goods receipt'],
    ['number', 'Bill number'],
    ['reference', 'Reference'],
    ['title', 'Title'],
    ['item_description', 'Item'],
    ['description', 'Description'],
    ['specification', 'Specification'],
    ['purpose', 'Purpose'],
    ['work_reference', 'Work reference'],
    ['work_description', 'Work completed'],
    ['issue_description', 'Issue'],
    ['note', 'Note'],
    ['notes', 'Notes'],
    ['type', 'Type'],
    ['action', 'Action'],
    ['status', 'Status'],
    ['approval_status', 'Approval status'],
    ['quantity', 'Quantity'],
    ['unit', 'Unit'],
    ['accepted_quantity', 'Accepted quantity'],
    ['rejected_quantity', 'Rejected quantity'],
    ['requested_quantity', 'Requested litres'],
    ['supplier_name', 'Supplier'],
    ['party', 'Received by'],
    ['priority', 'Priority'],
    ['request_date', 'Request date'],
    ['required_date', 'Required date'],
    ['po_date', 'Order date'],
    ['receipt_date', 'Receipt date'],
    ['transaction_date', 'Movement date'],
    ['log_date', 'Log date'],
    ['work_date', 'Work date'],
    ['payment_date', 'Payment date'],
    ['expense_date', 'Expense date'],
    ['bill_date', 'Bill date'],
    ['start_date', 'Planned start'],
    ['end_date', 'Planned finish'],
    ['progress', 'Completion (%)'],
    ['attendance_status', 'Attendance'],
    ['work_status', 'Work status'],
    ['hours', 'Hours'],
    ['overtime_hours', 'Overtime hours'],
    ['fuel_quantity', 'Fuel (L)'],
    ['review_note', 'Review note'],
    ['void_reason', 'Void reason'],
  ];
  const worker = (labourData.workers || []).find((worker) => worker.id === record.worker_id);
  const machine = (resourceData.equipment || []).find(
    (machine) => machine.id === record.equipment_id,
  );
  const details = [
    ['Project', pname(projectId)],
    ['Activity', entry.title],
    ['Recorded at', entry.when],
    ['Recorded by', entry.actor],
    ...(worker ? [['Worker', worker.name]] : []),
    ...(machine ? [['Equipment', machine.name]] : []),
    ...fields
      .filter(([key]) => record[key] !== undefined && record[key] !== null && record[key] !== '')
      .map(([key, label]) => [label, record[key]]),
  ];
  if (entry.category === 'Finance' && record.amount != null)
    details.push(['Amount', money(record.amount)]);
  const lines = (record.lines || [])
    .map(
      (line) =>
        `<tr><td>${esc(line.description || line.item_description || '')}</td><td>${formatQuantity(line.quantity ?? '')} ${esc(line.unit || '')}</td></tr>`,
    )
    .join('');
  modal(
    `<div class="modal-header"><div><h2>${esc(entry.category)} record</h2><p>${esc(entry.title)}</p></div><button type="button" data-close aria-label="Close record">×</button></div><div class="detail-body" style="display:block;padding:20px"><dl>${details.map(([label, value]) => `<dt>${esc(label)}</dt><dd style="white-space:pre-wrap">${esc(value)}</dd>`).join('')}</dl>${lines ? `<h3>Line items</h3><div class="table-wrap"><table><thead><tr><th>Description</th><th>Quantity</th></tr></thead><tbody>${lines}</tbody></table></div>` : ''}</div><div class="modal-footer"><button type="button" class="btn secondary" data-close>Close</button></div>`,
  );
}
function detail(id) {
  openProjectWorkspace(id);
}
async function refresh() {
  const generation = ++refreshGeneration;
  const currentSession = await api('session');
  if (generation !== refreshGeneration) return;
  session = currentSession;
  offlineField.configure(session.user, session.csrf_token, session.mode);
  if (!session.user) return signOutView();
  if (location.hash.startsWith('#project/')) {
    const route = readNavigationRoute(location.hash);
    projectDashboardState = route.project;
    page = route.page;
  }
  if (!pageAllowed(page)) {
    page = 'Dashboard';
    projectDashboardState = null;
    history.replaceState(null, '', pageRoute(page));
  }
  const listOnly = page === 'Projects' && !projectDashboardState;
  const [overview, settings, catalog, screen, attention, savedDashboard, summary] =
    await Promise.all([
      api(
        'data?include=' +
          (listOnly ? 'projects' : overviewIncludes(page)) +
          (['Accounts', 'Finance', 'Approvals', 'Cash forecasting'].includes(page)
            ? '&context=accounts'
            : ''),
      ),
      api('settings'),
      api('access-catalog'),
      loadScreenData({
        page: listOnly ? 'Portfolio list' : isProcurementPage(page) ? 'Procurement' : page,
        api,
        can: uiCan,
        pageAllowed,
        director: session.user.role === 'director',
      }),
      listOnly ? Promise.resolve([]) : api('attention'),
      page === 'Dashboard' ? api('dashboard/layout') : Promise.resolve(null),
      listOnly ? api('portfolio') : Promise.resolve(null),
    ]);
  if (generation !== refreshGeneration) return;
  projectListOnly = listOnly;
  portfolioSummary = summary;
  data = overview;
  if (
    projectDashboardState &&
    !data.projects?.some((project) => project.id === projectDashboardState.id)
  ) {
    projectDashboardState = null;
    history.replaceState(null, '', pageRoute('Projects'));
    toast('Project is unavailable.');
  }
  branding = settings;
  accessCatalog = catalog;
  attentionItems = summary?.items || attention;
  dashboardLayout = savedDashboard;
  ({
    timeline: timelineData,
    resources: resourceData,
    controls: controlsData,
    procurement: procurementData,
    safety: safetyData,
    quality: qualityData,
    packages: workPackageData,
    users: teamUsers,
    commerce: commerceData,
    labour: labourData,
  } = screen);
  if (pagedTable()) {
    const table = pagedTable();
    const rows = await registerPage.load(table, api);
    if (generation !== refreshGeneration) return;
    data[table] = rows;
  }
  if (page === 'Profile') {
    const [profile, sessions, events] = await Promise.all([
      api('profile'),
      api('security/sessions'),
      api('security/events'),
    ]);
    if (generation !== refreshGeneration) return;
    securityData = { sessions, events, policy: profile.session_policy };
  }
  document.title = branding.company_name + ' — Construction workspace';
  await loadAi();
  if (generation !== refreshGeneration) return;
  armAutoLock();
  return render();
}
function bindWithoutAi() {
  let pageReady;
  if (page === 'Vehicle monitoring' || (page === 'Dashboard' && pageAllowed('Vehicle monitoring')))
    pageReady = mountVehicleMonitoring({
      root: document.querySelector(
        page === 'Dashboard' ? '#vehicle-dashboard' : '#vehicle-monitoring',
      ),
      dashboard: page === 'Dashboard',
      api,
      modal,
      close,
      toast,
      openEquipmentSection: pageAllowed('Equipment')
        ? async (id, section) => {
            try {
              await searchNavigate('Equipment');
              openEquipmentRecord(id);
              document.querySelector(`[data-equipment-tab="${section}"]`)?.click();
            } catch (error) {
              toast(error.message);
            }
          }
        : null,
    });
  document.querySelector('#workspace-search')?.addEventListener('click', () =>
    openWorkspaceSearch({
      api,
      projects: data.projects || [],
      modal,
      close,
      onOpen: openSearchRecord,
      toast,
    }),
  );
  document.querySelector('#approval-reminders')?.addEventListener('click', () =>
    openApprovalReminders({
      api,
      modal,
      close,
      onOpen: openNotification,
      toast,
      onChanged: refresh,
    }),
  );
  if (pagedTable()) registerPage.bind(pagedTable(), { refresh, toast });
  document
    .querySelectorAll('[data-attention-index]')
    .forEach(
      (button) =>
        (button.onclick = () =>
          openNotification(attentionRequiredHtml(true)[Number(button.dataset.attentionIndex)])),
    );
  document.querySelectorAll('[data-contract-values]').forEach((card) => {
    card.onclick = openContractValueBreakdown;
    card.onkeydown = (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        openContractValueBreakdown();
      }
    };
  });
  document.querySelector('#dashboard-mark-attendance')?.addEventListener('click', () =>
    openDashboardAttendance({
      records: labourData,
      projects: data.projects,
      can: uiCan,
      day: today(),
      modal,
      close,
      api,
      refresh,
      toast,
    }),
  );
  bindNotifications({
    items: attentionRequiredHtml(true),
    userId: session.user.id,
    onOpen: openNotification,
    onRefresh: async () => {
      try {
        await refresh();
      } catch (error) {
        toast(error.message);
      }
    },
  });
  if (page === 'Settings' && session.user.role === 'director')
    loadSystemBackups({
      root: document.querySelector('#system-protection-host'),
      api,
      toast,
      enhanceDataTables,
      csrf: session.csrf_token,
      company: branding.company_name,
    });
  if (page === 'Settings' && session.user.role === 'director') {
    const emailRoot = document.createElement('section');
    emailRoot.id = 'email-settings-host';
    document.querySelector('#system-protection-host')?.before(emailRoot);
    loadEmailSettings({ root: emailRoot, api });
    const workflowRoot = document.createElement('section');
    workflowRoot.id = 'approval-workflows-host';
    document.querySelector('#system-protection-host')?.before(workflowRoot);
    loadApprovalWorkflows({ root: workflowRoot, api, modal, close, toast });
  }
  if (page === 'Cash forecasting')
    loadCashForecast({
      root: document.querySelector('#cash-forecast-host'),
      api,
      modal,
      close,
      toast,
      enhanceDataTables,
      csrf: session.csrf_token,
      company: branding.company_name,
    });
  if (page === 'Site report builder' || (page === 'Approvals' && tab === 'site_report_packages')) {
    const entry = siteReportEntry;
    siteReportEntry = undefined;
    pageReady = loadSiteReportBuilder({
      root: document.querySelector('#site-report-builder-host'),
      api,
      modal,
      close,
      toast,
      projects: data.projects,
      user: session.user,
      enhanceDataTables,
      csrf: session.csrf_token,
      company: branding.company_name,
      entry,
      approvalOnly: page === 'Approvals',
      canViewHistory: pageAllowed('Daily progress'),
      openHistory: () => searchNavigate('Daily progress').catch((error) => toast(error.message)),
    });
  }
  if (page === 'RFIs & submittals')
    pageReady = loadCorrespondence({
      root: document.querySelector('#correspondence-host'),
      api,
      modal,
      close,
      toast,
      projects: data.projects,
      user: session.user,
      enhanceDataTables,
      csrf: session.csrf_token,
      company: branding.company_name,
    });
  if (page === 'Safety & risks') pageReady = openSafetyPanel();
  if (page === 'Quality & inspections') pageReady = openQualityPanel();
  document
    .querySelector('#attention-refresh')
    ?.addEventListener('click', () => refresh().catch((error) => toast(error.message)));
  bindWorkerDetails();
  document.querySelectorAll('[data-task-status]').forEach(
    (b) =>
      (b.onclick = () => {
        taskStatusTab = b.dataset.taskStatus;
        render();
      }),
  );
  document.querySelector('#todo-scope')?.addEventListener('change', (e) => {
    todoScope = e.target.value;
    render();
  });
  document.querySelectorAll('[data-labour-today]').forEach((card) => {
    const open = () => {
      if (uiCan('view:labour'))
        openLabourToday({
          records: labourData,
          groups: data.attendance || [],
          projects: data.projects,
          day: today(),
          modal,
        });
    };
    card.onclick = open;
    card.onkeydown = (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        open();
      }
    };
  });
  if (page === 'Approvals' && tab === 'expense_verification')
    bindExpenseReview({
      records: {
        fuel: resourceData.equipment_fuel_requests,
        maintenance: resourceData.equipment_maintenance_requests,
        reviews: resourceData.equipment_expense_reviews,
      },
      api,
      modal,
      close,
      refresh,
      toast,
    });
  document.querySelectorAll('[data-maintenance-review]').forEach(
    (button) =>
      (button.onclick = async () => {
        const [id, status, estimate] = button.dataset.maintenanceReview.split(':');
        let approved_amount = 0,
          rejection_reason = '';
        if (status === 'Approved') {
          const value = prompt('Approved maintenance budget (NPR)', estimate);
          if (value === null) return;
          approved_amount = Number(value);
          if (value.trim() === '' || !Number.isFinite(approved_amount) || approved_amount < 0)
            return toast('Enter a valid budget');
        } else {
          rejection_reason = prompt('Rejection reason') || '';
          if (!rejection_reason) return;
        }
        button.disabled = true;
        try {
          await api('site-resources/equipment-maintenance-requests/' + id, 'PATCH', {
            status,
            approved_amount,
            rejection_reason,
          });
          await refresh();
          toast('Maintenance ' + status.toLowerCase());
        } catch (error) {
          toast(error.message);
          button.disabled = false;
        }
      }),
  );
  enhanceDataTables({ csrf: session.csrf_token, company: branding.company_name, page, toast });
  document
    .querySelectorAll('[data-task-detail]')
    .forEach((b) => (b.onclick = () => viewTask(b.dataset.taskDetail)));
  document
    .querySelectorAll('[data-report-detail]')
    .forEach((b) => (b.onclick = () => viewReport(b.dataset.reportDetail)));
  $('#sidebar-toggle').onclick = () => {
    sidebarCollapsed = !sidebarCollapsed;
    localStorage.setItem('nirman-sidebar', sidebarCollapsed ? 'collapsed' : 'expanded');
    $('.layout').classList.toggle('sidebar-collapsed', sidebarCollapsed);
    $('#sidebar-toggle').setAttribute('aria-expanded', String(!sidebarCollapsed));
  };
  if (
    page === 'Materials' ||
    page === 'Equipment' ||
    (page === 'Approvals' && tab === 'equipment_requests')
  )
    pageReady = bindSiteResources({
      page,
      records: resourceData,
      projects: data.projects,
      can: uiCan,
      user: session.user,
      api,
      modal,
      close,
      refresh,
      toast,
      enhanceDataTables,
      csrf: session.csrf_token,
      company: branding.company_name,
      procurement: procurementData,
      openWorkBill: pageAllowed('Accounts')
        ? async (source) => {
            try {
              close();
              await searchNavigate('Accounts');
              openEquipmentWorkBill(source);
            } catch (error) {
              toast(error.message);
            }
          }
        : null,
    });
  if (page === 'Project controls' || (page === 'Approvals' && tab === 'commercial_reviews'))
    bindControls({
      user: session.user,
      records: controlsData,
      projects: data.projects,
      api,
      modal,
      close,
      refresh,
      toast,
    });
  if (
    isProcurementPage(page) ||
    (page === 'Approvals' && ['material_requests', 'supplier_awards'].includes(tab))
  )
    bindProcurement({
      branding,
      can: uiCan,
      user: session.user,
      records: procurementData,
      projects: data.projects,
      materials: resourceData.materials,
      api,
      modal,
      close,
      refresh,
      toast,
    });
  document.querySelectorAll('[data-fuel-review]').forEach(
    (b) =>
      (b.onclick = async () => {
        const [id, status, quantity] = b.dataset.fuelReview.split(':');
        let rejection_reason = '';
        if (status === 'Rejected') {
          rejection_reason = prompt('Reason for rejecting fuel request:') || '';
          if (!rejection_reason) return;
        }
        b.disabled = true;
        try {
          await api('site-resources/equipment-fuel-requests/' + id, 'PATCH', {
            status,
            approved_quantity: Number(quantity),
            rejection_reason,
          });
          await refresh();
          toast('Fuel request ' + status.toLowerCase());
        } catch (err) {
          toast(err.message);
          b.disabled = false;
        }
      }),
  );
  document.querySelectorAll('[data-equipment-approval]').forEach(
    (b) =>
      (b.onclick = async () => {
        const [id, status] = b.dataset.equipmentApproval.split(':');
        let rejection_reason = '';
        if (status === 'Rejected') {
          rejection_reason = prompt('Reason for rejection:') || '';
          if (!rejection_reason) return;
        }
        b.disabled = true;
        try {
          await api('site-resources/equipment-logs/' + id, 'PATCH', {
            approval_status: status,
            rejection_reason,
          });
          await refresh();
          toast('Equipment log ' + status.toLowerCase());
        } catch (err) {
          toast(err.message);
          b.disabled = false;
        }
      }),
  );
  document.querySelectorAll('[data-team-tab]').forEach(
    (b) =>
      (b.onclick = () => {
        staffTeamsTab = b.dataset.teamTab;
        search = '';
        filter = '';
        render();
      }),
  );
  document
    .querySelectorAll('[data-edit-user]')
    .forEach((b) => (b.onclick = () => editTeamUser(b.dataset.editUser)));
  document.querySelectorAll('[data-reset-user-password]').forEach(
    (b) =>
      (b.onclick = () => {
        const user = teamUsers.find((item) => item.id === b.dataset.resetUserPassword);
        if (user) openUserPasswordReset({ api, user, modal, close, toast });
      }),
  );
  if (page === 'Labour & attendance') pageReady = bindLabour();
  if (page === 'Profile') bindSecurity({ api, refresh, toast, modal, close, signOutView });
  if (page === 'Site advances')
    pageReady = mountSiteAdvances({
      root: document.querySelector('#site-advances'),
      api,
      modal,
      close,
      toast,
      canManageTeam: session.user.role === 'director',
      canReviewBills: uiCan('approve:site_advances'),
      canAddParty: uiCan('view:commerce') && uiCan('manage:parties'),
      onChanged: refreshAttention,
    });
  if (page === 'Accounts') bindCommerce();
  if (page === 'Finance')
    document.querySelectorAll('[data-expense-payment]').forEach((button) => {
      button.onclick = () => {
        const expense = data.expenses.find((row) => row.id === button.dataset.expensePayment);
        if (expense) openExpensePayment({ expense, api, modal, close, refresh, toast });
      };
    });
  bindBranding();
  const procurementToggle = document.querySelector('[data-procurement-nav-toggle]');
  if (procurementToggle)
    procurementToggle.onclick = () => {
      procurementNavExpanded = !procurementNavExpanded;
      procurementToggle.setAttribute('aria-expanded', String(procurementNavExpanded));
      document.querySelector('#procurement-nav-sections').hidden = !procurementNavExpanded;
    };
  document.querySelectorAll('[data-page]').forEach(
    (b) =>
      (b.onclick = async () => {
        if (!pageAllowed(b.dataset.page)) return toast('This page is not included in your access.');
        projectDashboardState = null;
        page = b.dataset.page;
        if (isProcurementPage(page)) procurementNavExpanded = true;
        if (page === 'Projects') {
          projectPortfolioView = 'register';
          projectPortfolioStatus = '';
        }
        if (globalThis.matchMedia?.('(max-width:750px)').matches) {
          sidebarCollapsed = true;
          localStorage.setItem('nirman-sidebar', 'collapsed');
        }
        if (location.hash !== pageRoute(page)) history.pushState(null, '', pageRoute(page));
        search = '';
        filter = '';
        try {
          await refresh();
        } catch (error) {
          toast(error.message);
        }
      }),
  );
  document
    .querySelectorAll('[data-create]')
    .forEach((b) => (b.onclick = () => create(b.dataset.create)));
  document
    .querySelectorAll('[data-detail]')
    .forEach((b) => (b.onclick = () => detail(b.dataset.detail)));
  document.querySelectorAll('[data-tab]').forEach(
    (b) =>
      (b.onclick = () => {
        tab = b.dataset.tab;
        render();
      }),
  );
  document.querySelectorAll('[data-review]').forEach(
    (b) =>
      (b.onclick = async () => {
        b.disabled = true;
        const [t, id, status] = b.dataset.review.split(':');
        try {
          const note =
            t === 'expenses' && status === 'Rejected'
              ? prompt('Reason for rejecting this expense:') || ''
              : '';
          if (t === 'expenses' && status === 'Rejected' && !note) {
            b.disabled = false;
            return;
          }
          await api(t + '/' + id, 'PATCH', {
            status,
            ...(note ? { note } : {}),
            ...(b.dataset.reportVersion ? { version: Number(b.dataset.reportVersion) } : {}),
          });
          await refresh();
          toast('Record ' + status.toLowerCase());
        } catch (e) {
          toast(e.message);
          b.disabled = false;
        }
      }),
  );
  $('#search')?.addEventListener('input', (e) => {
    const pos = e.target.selectionStart;
    search = e.target.value;
    render();
    $('#search').focus();
    $('#search').setSelectionRange(pos, pos);
  });
  $('#project-filter')?.addEventListener('change', (e) => {
    filter = e.target.value;
    render();
  });
  $('#export')?.addEventListener('click', () => {
    const tools = $('.data-table-tools');
    if (!tools) return toast('No table is available on this page.');
    tools.scrollIntoView({ behavior: 'smooth', block: 'center' });
    tools.classList.add('data-table-tools-focus');
    setTimeout(() => tools.classList.remove('data-table-tools-focus'), 1800);
    toast('Choose Excel or PDF for this table.');
  });
  const signOut = async () => {
    try {
      await api('logout', 'POST');
      signOutView();
      toast('You have been logged out.');
    } catch (err) {
      if (!navigator.onLine) {
        signOutView();
        toast('Local field data cleared. Server logout will require a connection.');
      } else toast(err.message);
    }
  };
  $('#logout')?.addEventListener('click', signOut);
  $('#top-logout')?.addEventListener('click', signOut);
  $('#account-logout')?.addEventListener('click', signOut);
  return pageReady;
}
function login() {
  $('#app').innerHTML =
    `<div class="login"><form class="card" id="login-form"><div class="eyebrow">CONSTRUCTION MANAGEMENT</div><h1>Welcome back.</h1><p class="sub">Sign in to your construction workspace.</p><label class="field">Username or email<input name="username" type="text" required autocomplete="username" autocapitalize="none" spellcheck="false" autofocus></label><div class="field"><label for="login-password">Password</label><span class="password-control"><input id="login-password" name="password" type="password" required autocomplete="current-password" aria-describedby="caps-lock-warning"><button type="button" class="password-toggle" aria-label="Show password" aria-pressed="false"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M2.4 12s3.5-6 9.6-6 9.6 6 9.6 6-3.5 6-9.6 6-9.6-6-9.6-6Z"/><circle cx="12" cy="12" r="2.8"/></svg></button></span></div><p id="caps-lock-warning" class="caps-lock-warning" role="status" hidden>Caps Lock is on.</p><p id="login-error" role="alert" class="form-error"></p><button class="btn" type="submit">Sign in</button></form></div>`;
  const form = $('#login-form'),
    password = form.elements.password,
    toggle = form.querySelector('.password-toggle'),
    capsWarning = $('#caps-lock-warning');
  toggle.onclick = () => {
    const showing = password.type === 'text';
    password.type = showing ? 'password' : 'text';
    toggle.innerHTML = showing
      ? '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M2.4 12s3.5-6 9.6-6 9.6 6 9.6 6-3.5 6-9.6 6-9.6-6-9.6-6Z"/><circle cx="12" cy="12" r="2.8"/></svg>'
      : '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 3l18 18M10.6 6.2A10.8 10.8 0 0 1 12 6c6.1 0 9.6 6 9.6 6a16.7 16.7 0 0 1-3 3.6M6.2 6.2C3.8 8 2.4 12 2.4 12s3.5 6 9.6 6c1.3 0 2.5-.3 3.6-.8"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';
    toggle.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
    toggle.setAttribute('aria-pressed', String(!showing));
    password.focus();
  };
  const updateCapsLock = (event) => {
    capsWarning.hidden = !event.getModifierState?.('CapsLock');
  };
  password.addEventListener('keydown', updateCapsLock);
  password.addEventListener('keyup', updateCapsLock);
  password.addEventListener('blur', () => (capsWarning.hidden = true));
  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = e.submitter;
    btn.disabled = true;
    btn.textContent = 'Signing in…';
    $('#login-error').textContent = '';
    try {
      await api('login', 'POST', Object.fromEntries(new FormData(e.target)));
      await init();
    } catch (err) {
      $('#login-error').textContent = err.message;
      btn.disabled = false;
      btn.textContent = 'Sign in';
      password.focus();
    }
  };
}
async function init() {
  try {
    session = await api('session');
    if (!session.user) return login();
    await refresh();
  } catch (e) {
    console.error('Workspace initialization failed', e);
    $('#app').innerHTML =
      '<div class="empty">Unable to load workspace. Check the server and database connection.</div>';
    toast(e.message);
  }
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') close();
});
init();

function brandingForm() {
  const disabled = session.user.role !== 'director';
  return `<div class="card branding-card"><div class="card-head"><div><h2>Company identity & tax profile</h2><p>Used across the workspace and statutory accounting working papers. ${disabled ? 'Only directors can update these settings.' : 'Confirm tax settings with your authorized accountant.'}</p></div></div><form id="branding-form"><div class="branding-layout"><div class="logo-editor"><div class="logo-preview" id="logo-preview">${branding.logo ? '<img src="' + esc(branding.logo) + '" alt="Current company logo">' : '<span>' + esc(branding.company_name[0]) + '</span>'}</div>${disabled ? '' : '<label class="btn secondary upload-label">Choose logo<input id="logo-file" type="file" accept="image/png,image/jpeg,image/webp" hidden></label><button class="linkbutton" type="button" id="remove-logo">Remove logo</button>'}<small>PNG, JPEG or WebP · max. 500 KB</small></div><div class="branding-fields"><label class="field">Construction company name<input name="company_name" value="${esc(branding.company_name)}" maxlength="80" required ${disabled ? 'disabled' : ''}></label><label class="field">Tagline<input name="tagline" value="${esc(branding.tagline)}" maxlength="100" ${disabled ? 'disabled' : ''}></label><label class="field">Company PAN / VAT number<input name="tax_pan" value="${esc(branding.tax_pan || '')}" maxlength="30" ${disabled ? 'disabled' : ''}></label><label class="field">Registered tax office<input name="tax_office" value="${esc(branding.tax_office || '')}" maxlength="150" ${disabled ? 'disabled' : ''}></label><label class="field">VAT filing frequency<select name="vat_filing_frequency" ${disabled ? 'disabled' : ''}>${['Monthly', 'Bi-monthly', 'Trimesterly'].map((value) => `<option ${branding.vat_filing_frequency === value ? 'selected' : ''}>${value}</option>`).join('')}</select></label>${disabled ? '' : '<button class="btn" type="submit">Save company & tax profile</button>'}<p id="branding-message" role="status"></p></div></div></form></div>`;
}
function bindBranding() {
  const form = $('#branding-form');
  if (!form || session.user.role !== 'director') return;
  let logo = branding.logo;
  const showLogo = () => {
    $('#logo-preview').innerHTML = logo
      ? '<img src="' + esc(logo) + '" alt="Logo preview">'
      : '<span>' + esc(branding.company_name[0]) + '</span>';
  };
  $('#logo-file').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(f.type) || f.size > 512000) {
      $('#branding-message').textContent = 'Choose a PNG, JPEG or WebP image under 500 KB.';
      e.target.value = '';
      return;
    }
    try {
      logo = await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result);
        r.onerror = reject;
        r.readAsDataURL(f);
      });
      showLogo();
      $('#branding-message').textContent = 'Logo ready. Save company branding to apply.';
    } catch {
      $('#branding-message').textContent = 'Could not read this image.';
    }
  };
  $('#remove-logo').onclick = () => {
    logo = '';
    $('#logo-file').value = '';
    showLogo();
    $('#branding-message').textContent = 'Logo removed from preview. Save to apply.';
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = e.submitter;
    btn.disabled = true;
    try {
      branding = await api('settings', 'PATCH', {
        ...Object.fromEntries(new FormData(form)),
        logo,
      });
      document.title = branding.company_name + ' — Construction workspace';
      render();
      toast('Company branding saved');
    } catch (err) {
      $('#branding-message').textContent = err.message;
      btn.disabled = false;
    }
  };
}

function editTeamUser(id) {
  openUserEditor({
    api,
    projects: data.projects,
    existing: teamUsers.find((u) => u.id === id),
    catalog: accessCatalog,
    modal,
    close,
    refresh,
    toast,
  });
}

function signOutView(broadcast = true, keepPending = false) {
  portfolioSummary = null;
  projectListOnly = false;
  offlineField.clearAccount(keepPending).catch(() => {});
  dashboardLayout = null;
  pendingSearchDocument = null;
  refreshGeneration++;
  registerPage.clear();
  attentionItems = [];
  labourData = { workers: [], attendance: [], payments: [], can_view_pay: false };
  clearTimeout(idleTimer);
  if (broadcast) authChannel?.postMessage(keepPending ? 'locked' : 'signed-out');
  close();
  data = {};
  commerceData = { parties: [], bills: [], payments: [], allocations: [] };
  teamUsers = [];
  securityData = { sessions: [], events: [], policy: { idle_minutes: 30, absolute_hours: 8 } };
  session = { user: null };
  login();
}

const authChannel =
  typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('nirman-auth') : null;
offlineField.mount();
if ('serviceWorker' in navigator)
  navigator.serviceWorker
    .register('/service-worker.js', { updateViaCache: 'none' })
    .catch(() => {});
let idleTimer,
  lastCheck = 0;
function armAutoLock() {
  clearTimeout(idleTimer);
  if (session.user)
    idleTimer = setTimeout(
      async () => {
        try {
          await api('logout', 'POST');
        } catch {}
        signOutView(true, true);
        toast('Signed out after 30 minutes of inactivity.');
      },
      30 * 60 * 1000,
    );
}
function checkHumanActivity() {
  if (!session.user) return;
  armAutoLock();
  if (Date.now() - lastCheck < 60000) return;
  lastCheck = Date.now();
  api('session')
    .then((s) => {
      if (!s.user) {
        signOutView(false, true);
        toast('Your session has ended. Please sign in.');
      } else {
        const changed =
          JSON.stringify(session.user?.effective_permissions) !==
            JSON.stringify(s.user.effective_permissions) || session.user?.role !== s.user.role;
        session = s;
        offlineField.configure(session.user, session.csrf_token, session.mode);
        if (changed) refresh().catch(() => {});
      }
    })
    .catch(() => {});
}
['pointerdown', 'keydown', 'scroll'].forEach((name) =>
  window.addEventListener(name, checkHumanActivity, { passive: true }),
);
authChannel?.addEventListener('message', (e) => {
  if (['locked', 'signed-out'].includes(e.data) && session.user)
    signOutView(false, e.data === 'locked');
});

function viewReport(id) {
  return openReport({ id, api, modal, close, refresh, toast, projectName: pname });
}

function viewTask(id) {
  return openTask({
    id,
    api,
    modal,
    close,
    refresh,
    toast,
    projectName: pname,
    user: session.user,
    reports: data.daily_reports,
    viewReport,
    createReport: (task) =>
      openDailySiteReport({
        projectId: task.project_id,
        task: { id: task.id, title: task.title },
      }),
  });
}

function aiChatView() {
  const projects = data.projects || [],
    enabled = aiSettings.enabled;
  return `${heading('AI Assistant', 'Ask read-only questions about one assigned project at a time.')}<div class="ai-chat-layout"><section class="card ai-chat-card"><div class="ai-chat-toolbar"><label class="field">Project context<select id="ai-chat-project">${projects.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></label><button class="linkbutton" id="ai-chat-clear">Clear conversation</button></div><p class="accounts-note">The assistant sees operational records for the selected project only. It cannot change records, approve work, post stock or make payments.</p><div class="ai-chat-messages" id="ai-chat-messages" aria-live="polite">${aiChat.map((m) => `<article class="ai-message ${m.role}"><b>${m.role === 'user' ? 'You' : 'AI Assistant'}</b><p>${esc(m.content)}</p>${m.model ? `<small>${esc(m.model)}</small>` : ''}</article>`).join('') || '<div class="empty">Ask about progress, pending tasks, recent reports, labour summaries, materials or equipment.</div>'}</div><form id="ai-chat-form"><label class="field wide">Your question<textarea name="question" rows="3" maxlength="4000" placeholder="Example: Summarize current progress and the issues needing attention." ${enabled ? '' : 'disabled'} required></textarea></label><div class="ai-chat-send"><span id="ai-chat-status" class="accounts-note">${enabled ? 'Answers use the selected project records.' : 'AI is disabled. A director must enable it in Settings & access.'}</span><button class="btn" ${enabled ? '' : 'disabled'}>Ask AI</button></div></form></section><aside class="card ai-chat-help"><h2>Useful questions</h2>${['Summarize the latest site progress.', 'Which tasks need attention?', 'Are any materials below minimum stock?', 'What equipment is under maintenance?', 'Draft a short management update.'].map((q) => `<button class="ai-suggestion" type="button">${esc(q)}</button>`).join('')}<p class="accounts-note">AI answers may be incomplete. Verify important information against the linked registers before acting.</p></aside></div>`;
}
function bindAiChat() {
  const form = $('#ai-chat-form');
  if (!form) return;
  document.querySelectorAll('.ai-suggestion').forEach(
    (b) =>
      (b.onclick = () => {
        form.elements.question.value = b.textContent;
        form.elements.question.focus();
      }),
  );
  $('#ai-chat-clear').onclick = () => {
    aiChat = [];
    render();
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const button = e.submitter,
      question = form.elements.question.value.trim(),
      project_id = $('#ai-chat-project').value,
      status = $('#ai-chat-status');
    if (!question) return;
    button.disabled = true;
    status.textContent = 'The local model is reading the selected project records…';
    const history = aiChat.map(({ role, content }) => ({ role, content }));
    aiChat.push({ role: 'user', content: question });
    render();
    const liveStatus = $('#ai-chat-status');
    try {
      const result = await api('ai/chat', 'POST', { project_id, question, history });
      aiChat.push({ role: 'assistant', content: result.answer, model: result.provenance.model });
      render();
      const box = $('#ai-chat-messages');
      if (box) box.scrollTop = box.scrollHeight;
    } catch (err) {
      aiChat.pop();
      render();
      toast(err.message);
      const s = $('#ai-chat-status');
      if (s) s.textContent = err.message;
    } finally {
      const next = $('#ai-chat-form button.btn');
      if (next) next.disabled = false;
    }
  };
}
function settingsView() {
  const base = settingsViewWithoutAi(),
    brand = brandingForm();
  return (
    base.replace(brand, brand + aiSettingsCard()) +
    '<section class="card" id="production-updates"><div class="card-head"><h2>Software updates</h2></div><div class="detail-body" aria-live="polite">Checking release…</div></section>'
  );
}
function bind() {
  const pageReady = bindWithoutAi();
  if (page === 'Settings') {
    bindAiSettings();
    const panel = document.querySelector('#production-updates .detail-body');
    const check = async () => {
      if (!panel.isConnected) return;
      try {
        const state = await api('system/updates');
        const labels = {
          disabled: 'Production updates are not configured on this server.',
          waiting: 'Waiting for the production update service.',
          current: 'You are running the tested release.',
          available: 'A tested release is available.',
          updating: 'Installing the tested release…',
          failed: 'Update failed. Check the production update service log.',
        };
        panel.textContent = labels[state.status] || 'Checking release…';
        if (state.status === 'available') {
          const button = document.createElement('button');
          button.className = 'btn';
          button.textContent = 'Install tested release ' + state.digest.slice(7, 19);
          panel.append(' ', button);
          button.onclick = async () => {
            button.disabled = true;
            try {
              await api('system/updates', 'POST', { digest: state.digest });
              panel.textContent = 'Update queued.';
            } catch (error) {
              toast(error.message);
              button.disabled = false;
            }
          };
        }
      } catch {
        panel.textContent = 'Update service unavailable.';
      }
      if (panel.isConnected) setTimeout(check, 15000);
    };
    check();
  }
  if (page === 'AI Assistant') bindAiChat();
  return pageReady;
}

function openProjectWorkspace(id, selected = 'Overview', from = '', to = '') {
  if (selected === 'Work packages') selected = 'Timeline';
  const p = project(id);
  if (!p) return toast('Project is unavailable');
  if (!pageAllowed('Projects'))
    return toast('Project dashboard access is not included in your permissions');
  if (!projectDashboardState && page === 'Projects')
    history.replaceState(
      { ...history.state, portfolioSearch: search, portfolioFilter: filter, portfolioRow: id },
      '',
      location.href,
    );
  projectDashboardState = { id, selected, from, to };
  if (projectListOnly) {
    page = 'Projects';
    history.pushState(
      null,
      '',
      '#project/' +
        encodeURIComponent(id) +
        '?section=' +
        encodeURIComponent(selected) +
        (from ? '&from=' + encodeURIComponent(from) : '') +
        (to ? '&to=' + encodeURIComponent(to) : ''),
    );
    return refresh()
      .then(() => {
        if (mobileViewport?.matches && projectDashboardState?.id === id) window.scrollTo(0, 0);
      })
      .catch((e) => toast(e.message));
  }
  if (page !== 'Projects' || !document.querySelector('#project-dashboard-host')) {
    page = 'Projects';
    return render();
  }
  close();
  const projectRoute =
    '#project/' +
    encodeURIComponent(id) +
    '?section=' +
    encodeURIComponent(selected) +
    (from ? '&from=' + encodeURIComponent(from) : '') +
    (to ? '&to=' + encodeURIComponent(to) : '');
  if (location.hash !== projectRoute) history.pushState(null, '', projectRoute);
  if (selected.startsWith('Stage:')) {
    const [, stageId, stageTab = 'Overview'] = selected.split(':');
    const stage = timelineData.find((m) => m.id === stageId && m.project_id === id);
    const host = document.querySelector('#project-dashboard-host');
    if (!stage) {
      host.innerHTML = '<p class="summary-note">Stage unavailable.</p>';
      return;
    }
    return loadStageWorkspace({
      root: host,
      stage,
      project: p,
      tab: stageTab,
      can: uiCan,
      api,
      modal,
      close,
      refresh,
      toast,
      day: today(),
      data,
      labour: labourData,
      procurement: procurementData,
      resources: resourceData,
      stages: timelineData,
      workPackages: workPackageData.packages,
      user: session.user,
      money,
      enhanceDataTables,
      csrf: session.csrf_token,
      company: branding.company_name,
      onTab: (t) => openProjectWorkspace(id, 'Stage:' + stageId + ':' + t),
      onBack: () => openProjectWorkspace(id, 'Timeline'),
      onProgress: () => updateStageCompletion(stageId),
      onPlan: () => editMilestone(id, stageId),
      onPackageSetup: () => setupStagePackages(stage),
      onStageProjectShare: () => editStageProjectShare(stage),
      onAddPackage: () => addStageWorkPackage(stage),
      renderPackageRecords: (packageIds) => workPackagesHtml(id, packageIds),
      bindPackageRecords: (root, packageIds) => bindWorkPackages(id, root, packageIds),
      onPlanPackage: (packageId) => editMilestone(id, undefined, packageId, stage),
      onStartPackage: (packageId) =>
        startTimelineStage(packageId, 'Stage:' + stageId + ':Work packages'),
      onOpenPackageStage: (childId) => openProjectWorkspace(id, 'Stage:' + childId + ':Overview'),
      onPackageShare: (packageId) =>
        editPackageWeight(id, packageId, 'Stage:' + stageId + ':Work packages'),
      onStart: () => startTimelineStage(stageId),
      onReport: () => createStageReport(stageId),
      onViewSiteReport: (reportId) => openDailySiteReport({ projectId: id, reportId }),
      onViewReport: viewReport,
      onViewWorker: (workerId) =>
        openWorkerDetail({
          id: workerId,
          records: labourData,
          projects: data.projects,
          can: uiCan,
          modal,
          toast,
        }),
      onExpense: () => createStageExpense(stageId),
      onAttendance: () =>
        openDashboardAttendance({
          records: labourData,
          projects: [p],
          can: uiCan,
          day: today(),
          modal,
          close,
          api,
          refresh,
          toast,
          stageId,
          onSaved: () => openProjectWorkspace(id, 'Stage:' + stageId + ':Workers'),
        }),
    });
  }
  const scoped = (rows) => (rows || []).filter((r) => r.project_id === id),
    inRange = (r, key) => (!from || date(r[key]) >= from) && (!to || date(r[key]) <= to),
    sum = (rows, key) => rows.reduce((n, r) => n + Number(r[key] || 0), 0);
  const reports = scoped(data.daily_reports)
      .filter((r) => inRange(r, 'report_date'))
      .sort((a, b) => date(b.report_date).localeCompare(date(a.report_date))),
    tasks = scoped(data.tasks),
    staff = scoped(data.staff),
    equipment = scoped(data.equipment),
    materials = scoped(data.materials),
    groups = scoped(data.attendance).filter((r) => inRange(r, 'work_date'));
  const workers = uiCan('view:labour') ? scoped(labourData.workers) : [],
    attendance = uiCan('view:labour')
      ? scoped(labourData.attendance).filter((r) => inRange(r, 'work_date'))
      : [],
    validAttendance = attendance.filter((r) => r.status === 'Recorded'),
    payVisible = uiCan('view:labour_pay') && labourData.can_view_pay,
    payments = payVisible
      ? scoped(labourData.payments).filter((r) => inRange(r, 'payment_date'))
      : [],
    expenses = uiCan('view:expenses')
      ? scoped(data.expenses).filter((r) => inRange(r, 'expense_date'))
      : [],
    bills = uiCan('view:commerce')
      ? scoped(commerceData.bills).filter((r) => inRange(r, 'bill_date'))
      : [],
    transactions = uiCan('view:commerce')
      ? scoped(commerceData.payments).filter((r) => inRange(r, 'payment_date'))
      : [];
  const workerName = (id) => labourData.workers.find((w) => w.id === id)?.name || 'Former worker',
    partyName = (id) => commerceData.parties.find((p) => p.id === id)?.name || 'Former party';
  const table = (headers, rows) =>
    `<div class="table-wrap"><table><thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((c) => `<td>${c ?? '—'}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${headers.length}" class="empty">No records for this project${from || to ? ' in this date range' : ''}.</td></tr>`}</tbody></table></div>`;
  const note = (text) => `<p class="accounts-note project-note">${esc(text)}</p>`,
    section = (title, body) =>
      `<section class="project-section"><h3>${esc(title)}</h3>${body}</section>`,
    metric = (title, value, foot) =>
      `<div class="project-metric"><small>${esc(title)}</small><strong>${esc(value)}</strong><span>${esc(foot)}</span></div>`;
  const linksReport = (r) =>
      `<button class="report-link" data-project-report="${r.id}">${esc(r.activity)}</button>`,
    linksTask = (t) =>
      `<button class="report-link" data-project-task="${t.id}">${esc(t.title)}</button>`;
  const reportTable = () =>
    table(
      ['Report date / work completed', 'Quantity', 'Workers', 'Weather / notes', 'Status'],
      reports.map((r) => [
        `${date(r.report_date)}<br>${linksReport(r)}`,
        r.quantity == null ? 'Not recorded' : `${formatQuantity(r.quantity)} ${esc(r.unit)}`,
        esc(r.workers),
        `${esc(r.weather)}<br><small>${esc(r.notes)}</small>`,
        badge(r.status),
      ]),
    );
  const taskTable = () =>
    table(
      ['Task / description', 'Assigned to', 'Due date', 'Priority', 'Status / report'],
      tasks.map((t) => [
        `${linksTask(t)}<br><small>${esc(t.description)}</small>`,
        esc(t.assignee),
        date(t.due_date),
        badge(t.priority),
        `${badge(t.status)}${t.linked_report_id ? '<br><small>Attached to report</small>' : ''}`,
      ]),
    );
  const tabs = [
    'Overview',
    'Progress & reports',
    'Timeline',
    ...(uiCan('view:commerce') && uiCan('view:expenses') ? ['Cost reconciliation'] : []),
    'Activity',
    ...(uiCan('view:documents') ? ['Documents'] : []),
    ...(uiCan('view:quality') ? ['Quality & inspections'] : []),
    ...(uiCan('view:safety') ? ['Safety & risks'] : []),
    'Tasks',
    'Staff & time',
    'Labour',
    'Materials',
    'Equipment',
    ...(uiCan('view:expenses') || uiCan('view:commerce') || payVisible
      ? ['Expenses & accounts']
      : []),
  ];
  if (!tabs.includes(selected)) selected = 'Overview';
  const progress = Math.max(0, Math.min(100, Number(p.progress) || 0)),
    planned = Math.max(0, Math.min(100, Number(p.planned) || 0)),
    gap = progress - planned,
    completed = tasks.filter((t) => t.status === 'Done').length,
    overdueTasks = tasks.filter(
      (task) => task.status !== 'Done' && task.due_date && date(task.due_date) < today(),
    ),
    projectMaterials = scoped(resourceData.materials),
    lowMaterials = projectMaterials.filter((item) => Number(item.stock) < Number(item.minimum)),
    pendingMaintenance = scoped(resourceData.equipment_maintenance_requests).filter((request) =>
      ['Pending', 'Approved', 'In progress'].includes(request.status),
    ),
    openSafety = scoped(safetyData.records).filter((record) => record.status !== 'Closed'),
    openQuality = scoped(qualityData.records).filter((record) => record.status !== 'Passed'),
    pendingDecisions =
      reports.filter((record) => record.status === 'Pending').length +
      expenses.filter((record) => record.status === 'Pending').length +
      scoped(procurementData.requests).filter((record) =>
        ['Pending Verification', 'Head Office Review'].includes(record.status),
      ).length,
    criticalCount =
      overdueTasks.length +
      lowMaterials.length +
      openSafety.filter((record) => Number(record.risk_score) >= 15).length,
    healthLabel = openSafety.some((record) => Number(record.risk_score) >= 15)
      ? 'High-risk safety action required'
      : criticalCount
        ? 'Attention required'
        : gap < -5
          ? 'Behind plan'
          : 'On track';
  const approvedUnits = new Map();
  for (const r of reports.filter((r) => r.status === 'Approved' && r.quantity != null && r.unit))
    approvedUnits.set(r.unit, (approvedUnits.get(r.unit) || 0) + Number(r.quantity || 0));
  const progressExplanation = p.opening_progress
    ? p.opening_progress.scope === 'remaining'
      ? 'Opening progress plus completion of the remaining work.'
      : 'Full-project stage progress includes work completed before onboarding. The opening percentage stays visible until the tracked total catches up.'
    : p.progress_source === 'timeline_stage_shares'
      ? 'Calculated from fixed main stage shares and their weighted work-package completion.'
      : p.progress_source === 'work_packages'
        ? 'Calculated from work-package shares × stage completion. Automatic packages share the remaining percentage equally.'
        : 'Showing the recorded project percentage.';
  const openingBlock = projectOpeningSummary(
    p,
    uiCan('create:projects') || uiCan('manage:timeline'),
  );
  const progressBlock = `<div class="project-progress"><div><b>${['work_packages', 'milestones', 'timeline_stage_shares'].includes(p.progress_source) ? 'Calculated project progress' : 'Physical progress'}</b><strong>${progress}%</strong></div><progress max="100" value="${progress}" aria-label="Actual physical progress">${progress}%</progress><div><span>Planned ${planned}%</span><span>${gap === 0 ? 'On plan' : Math.abs(gap) + ' percentage points ' + (gap > 0 ? 'ahead' : 'behind')}</span></div><progress class="planned" max="100" value="${planned}" aria-label="Planned physical progress">${planned}%</progress></div>${note(progressExplanation)}${(p.work_package_progress?.warnings || []).map((w) => `<p class="summary-note">${esc(w)}</p>`).join('')}`;
  const basics = `<dl class="project-facts">${[['Client', p.client], ['Project manager', p.manager], ['Site location', p.location], ['Region', p.district + ' · ' + p.province], ['Start date', date(p.start_date)], ['Target completion', date(p.end_date)], ...(uiCan('view:project_values') ? [['Contract value', money(p.budget)]] : []), ...('spent' in p ? [['Recorded expenditure', money(p.spent)]] : [])].map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`;
  const commandCentre = `<section class="project-command-centre"><div class="command-centre-head"><div><span class="command-eyebrow">Project command centre</span><h2>${esc(healthLabel)}</h2><p>Live operational signals for ${esc(p.name)}.</p></div><div class="command-health ${criticalCount ? 'attention' : ''}"><strong>${criticalCount}</strong><span>open signal${criticalCount === 1 ? '' : 's'}</span></div></div><div class="command-kpis"><article><small>Physical progress</small><strong>${progress}%</strong><span>${gap === 0 ? 'On plan' : `${Math.abs(gap)} points ${gap > 0 ? 'ahead' : 'behind'}`}</span></article><article><small>Pending decisions</small><strong>${pendingDecisions}</strong><span>Reports, expenses and materials</span></article><article class="${overdueTasks.length ? 'risk' : ''}"><small>Overdue tasks</small><strong>${overdueTasks.length}</strong><button data-command-section="Tasks">Review tasks →</button></article><article class="${lowMaterials.length ? 'risk' : ''}"><small>Stock shortages</small><strong>${lowMaterials.length}</strong><button data-command-section="Materials">Review materials →</button></article></div><div class="command-signals"><button data-command-section="Safety & risks" class="${openSafety.some((record) => Number(record.risk_score) >= 15) ? 'critical' : ''}"><span>Safety & risks</span><strong>${openSafety.length} open</strong><small>${openSafety.filter((record) => Number(record.risk_score) >= 15).length} high-risk</small></button><button data-command-section="Quality & inspections"><span>Quality</span><strong>${openQuality.length} open</strong><small>${openQuality.filter((record) => record.due_date && date(record.due_date) < today()).length} overdue</small></button><button data-command-section="Equipment"><span>Equipment</span><strong>${pendingMaintenance.length} issues</strong><small>Maintenance requiring follow-up</small></button><button data-command-section="Progress & reports"><span>Site reporting</span><strong>${reports.filter((record) => record.status === 'Pending').length} pending</strong><small>${reports.length} reports in period</small></button></div>${criticalCount || pendingDecisions ? `<div class="command-priority"><div><strong>Management attention</strong><p>${overdueTasks.length ? `${overdueTasks.length} overdue task${overdueTasks.length === 1 ? '' : 's'}. ` : ''}${lowMaterials.length ? `${lowMaterials.length} material shortage${lowMaterials.length === 1 ? '' : 's'}. ` : ''}${pendingDecisions ? `${pendingDecisions} decision${pendingDecisions === 1 ? '' : 's'} awaiting review.` : ''}</p></div><button class="btn secondary" data-command-section="Activity">Open project activity</button></div>` : '<div class="command-priority clear"><strong>No critical operational exceptions currently recorded.</strong></div>'}</section>`;
  let content = '';
  if (selected === 'Documents') content = '<section id="project-documents-host"></section>';
  if (selected === 'Overview')
    content =
      commandCentre +
      projectStageSummaryHtml(id) +
      progressBlock +
      openingBlock +
      `<div class="project-metrics">${metric('Reports', reports.length, reports.filter((r) => r.status === 'Approved').length + ' approved · ' + reports.filter((r) => r.status === 'Pending').length + ' pending')}${metric('Tasks', completed + ' / ' + tasks.length, 'Completed across the project')}${metric('Assigned staff', staff.length, 'Project staff register')}${metric('Equipment / materials', equipment.length + ' / ' + materials.length, 'Registered equipment / stock items')}</div>` +
      basics +
      section('Recent daily progress', reportTable()) +
      section('Project tasks & discussions', taskTable());
  if (selected === 'Safety & risks') content = '<section id="safety-host"></section>';
  if (selected === 'Quality & inspections') content = '<section id="quality-host"></section>';
  if (selected === 'Cost reconciliation')
    content =
      '<section id="cost-reconciliation" aria-live="polite">Loading project cost reconciliation…</section>';
  if (selected === 'Activity')
    content =
      '<section id="project-activity" aria-live="polite">Loading project activity…</section>';
  if (selected === 'Timeline') content = projectTimelineHtml(id);
  if (selected === 'Progress & reports')
    content =
      (['create:daily_reports', 'verify:site_reports', 'approve:daily_reports'].some(uiCan)
        ? '<div class="actions"><button class="btn secondary" type="button" data-generate-project-report>Generate daily report</button></div>'
        : '') +
      section('Daily report history', reportTable()) +
      progressBlock +
      openingBlock +
      `<div class="project-metrics">${metric('Approved reports', reports.filter((r) => r.status === 'Approved').length, 'Within selected dates')}${metric('Pending review', reports.filter((r) => r.status === 'Pending').length, 'Click a report to inspect or review')}${metric('Rejected reports', reports.filter((r) => r.status === 'Rejected').length, 'Preserved for history')}</div>` +
      section(
        'Approved work quantities',
        table(
          ['Unit', 'Recorded quantity'],
          [...approvedUnits].map(([u, q]) => [esc(u), esc(q)]),
        ) +
          note(
            'Quantities are grouped by unit across approved reports. They are not a BOQ valuation or a percentage of contract completion.',
          ),
      );
  if (selected === 'Tasks')
    content =
      section('All project tasks', taskTable()) +
      note(
        'Open a task to see its discussion, who updated it, completion history, and its daily report attachment. Tasks show all dates.',
      );
  if (selected === 'Staff & time')
    content =
      section(
        'Assigned staff',
        table(
          ['Name', 'Role', 'Location', 'Employment', 'Phone'],
          staff.map((r) => [
            esc(r.name),
            esc(r.role),
            esc(r.location),
            esc(r.employment),
            esc(r.phone),
          ]),
        ),
      ) +
      (session.user.role === 'director'
        ? section(
            'User accounts assigned to this project',
            table(
              ['Name', 'Role', 'Account'],
              teamUsers
                .filter((u) => u.project_ids?.includes(id))
                .map((u) => [
                  esc(u.name),
                  esc(u.role.replaceAll('_', ' ')),
                  badge(u.active ? 'Active' : 'Inactive'),
                ]),
            ),
          )
        : '') +
      section(
        'Recorded work time',
        `<div class="project-metrics">${uiCan('view:labour') ? metric('Individual labour hours', sum(validAttendance, 'hours').toLocaleString(), 'Regular hours from recorded attendance') + metric('Overtime hours', sum(validAttendance, 'overtime_hours').toLocaleString(), 'Recorded individual labour overtime') : ''}${metric('Group labour hours', groups.reduce((n, r) => n + Number(r.workers) * Number(r.hours), 0).toLocaleString(), 'Separate group estimates; not added to individual hours')}</div>` +
          note(
            'Staff clock-in/clock-out timesheets are not recorded in the current staff register. Labour hours above come from attendance; group and individual records may overlap.',
          ),
      );
  if (selected === 'Labour')
    content = uiCan('view:labour')
      ? `<div class="project-metrics">${metric('Registered workers', workers.length, workers.filter((w) => w.active).length + ' active')}${metric('Attendance entries', validAttendance.length, 'Recorded entries in selected dates')}${metric('Regular / overtime hours', sum(validAttendance, 'hours') + ' / ' + sum(validAttendance, 'overtime_hours'), 'Voided entries excluded')}${payVisible ? metric('Earned wages', money(sum(validAttendance, 'earned')), 'Attendance wages in selected dates') : ''}</div>` +
        section(
          'Worker register',
          table(
            ['Worker', 'Trade', 'Code', 'Status', ...(payVisible ? ['Wage basis / rate'] : [])],
            workers.map((w) => [
              `<button class="report-link" data-worker-detail="${esc(w.id)}">${esc(w.name)}</button>`,
              esc(w.trade),
              esc(w.code),
              badge(w.active ? 'Active' : 'Inactive'),
              ...(payVisible
                ? [
                    `${esc(w.wage_basis || 'Daily')} · ${money(w.wage_basis === 'Hourly' ? w.hourly_rate : w.daily_rate)} / ${w.wage_basis === 'Hourly' ? 'hour' : 'day'}`,
                  ]
                : []),
            ]),
          ),
        ) +
        section(
          'Attendance & working status',
          table(
            [
              'Date',
              'Worker',
              'Attendance',
              'Work / status',
              'Regular / OT hours',
              ...(payVisible ? ['Earned'] : []),
              'Record',
            ],
            attendance
              .sort((a, b) => date(b.work_date).localeCompare(date(a.work_date)))
              .map((a) => [
                date(a.work_date),
                `<button class="report-link" data-worker-detail="${esc(a.worker_id)}">${esc(workerName(a.worker_id))}</button>`,
                badge(a.attendance_status),
                `${badge(a.work_status)}<br><small>${esc(a.stage_title || 'Stage not recorded')}<br>${esc(a.work_description)}</small>`,
                `${esc(a.hours)} / ${esc(a.overtime_hours)}`,
                ...(payVisible ? [money(a.earned)] : []),
                `${badge(a.status)}<small>${esc(a.void_reason)}</small>`,
              ]),
          ),
        ) +
        (payVisible
          ? section(
              'Wage payments & advances',
              table(
                ['Date', 'Worker', 'Type', 'Amount', 'Method / reference', 'Status'],
                payments.map((r) => [
                  date(r.payment_date),
                  esc(workerName(r.worker_id)),
                  esc(r.kind),
                  money(r.amount),
                  `${esc(r.method)}<br><small>${esc(r.reference)}</small>`,
                  badge(r.status),
                ]),
              ),
            )
          : note('Wage and payment visibility is restricted for your account.'))
      : note('Individual labour records require labour view permission.');
  if (selected === 'Labour')
    content +=
      section(
        'Group attendance summaries',
        table(
          [
            'Date',
            'Trade',
            'Workers',
            'Hours per worker',
            ...(payVisible ? ['Estimated wages'] : []),
          ],
          groups.map((r) => [
            date(r.work_date),
            esc(r.trade),
            esc(r.workers),
            esc(r.hours),
            ...(payVisible
              ? [money((Number(r.workers) * Number(r.hours) * Number(r.daily_rate)) / 8)]
              : []),
          ]),
        ),
      ) +
      note(
        'Group attendance is a separate summary. It is not added again to individual wages or payments.',
      );
  let projectMaterialContext;
  if (selected === 'Materials') {
    const records = {
      ...resourceData,
      materials: projectMaterials,
      material_transactions: scoped(resourceData.material_transactions).filter((movement) =>
        inRange(movement, 'transaction_date'),
      ),
      material_stock_counts: scoped(resourceData.material_stock_counts),
      material_use_events: scoped(resourceData.material_use_events),
      equipment: scoped(resourceData.equipment),
      equipment_fuel_requests: scoped(resourceData.equipment_fuel_requests),
    };
    const procurement = { ...procurementData };
    for (const key of [
      'requests',
      'purchase_orders',
      'goods_receipts',
      'rfqs',
      'quotations',
      'sourcing_events',
      'supplier_bills',
      'stock_issues',
      'store_requests',
      'store_stages',
      'store_issues',
    ])
      procurement[key] = scoped(procurement[key]);
    const defaultSection = [
      'can_request',
      'can_verify',
      'can_approve',
      'can_order',
      'can_receive',
      'can_manage_sourcing',
      'can_approve_sourcing',
    ].some((permission) => procurement[permission])
      ? 'requests'
      : procurement.can_request_store || procurement.can_issue_store
        ? 'store'
        : 'stock';
    projectMaterialContext = {
      page: 'Materials',
      records,
      projects: [p],
      can: uiCan,
      user: session.user,
      procurement,
      projectId: id,
      materialSection: projectMaterialSections.get(id) || defaultSection,
    };
    content = siteResourcesView(projectMaterialContext);
    if (uiCan('view:commerce')) {
      content += `<details class="project-material-bills"><summary>Purchase bill line items</summary>${table(
        ['Bill / date', 'Party', 'Item', 'Quantity', 'Rate', 'Line amount', 'Bill status'],
        bills
          .filter((bill) => bill.type === 'Purchase')
          .sort((a, b) => date(b.bill_date).localeCompare(date(a.bill_date)))
          .flatMap((bill) =>
            (bill.lines || []).map((line) => [
              `${esc(bill.number)}<br>${date(bill.bill_date)}`,
              esc(partyName(bill.party_id)),
              esc(line.description),
              `${formatQuantity(line.quantity)} ${esc(line.unit)}`,
              money(line.rate),
              money(line.total),
              badge(bill.status),
            ]),
          ),
      )}</details>`;
    }
  }
  if (selected === 'Equipment')
    content =
      section(
        'Equipment assigned to this project',
        table(
          ['Equipment', 'Registration', 'Status', 'Recorded meter hours'],
          equipment.map((r) => [esc(r.name), esc(r.registration), badge(r.status), esc(r.hours)]),
        ),
      ) +
      note(
        'Hours are the recorded cumulative equipment readings. Daily machine logs and approved refill and maintenance records are shown below. Fuel refilled is not measured consumption.',
      );
  if (selected === 'Equipment') {
    const logs = scoped(resourceData.equipment_logs).filter((r) => inRange(r, 'log_date')),
      fuel = scoped(resourceData.equipment_fuel_requests).filter(
        (r) => r.status === 'Fulfilled' && inRange(r, 'fulfilled_date'),
      ),
      maintenance = scoped(resourceData.equipment_maintenance_requests).filter(
        (r) => r.status === 'Completed' && inRange(r, 'completed_date'),
      ),
      name = (assetId) => resourceData.equipment.find((e) => e.id === assetId)?.name || 'Equipment';
    content +=
      section(
        'Daily machine activity',
        table(
          ['Date', 'Machine', 'Status / approval', 'Meter change', 'Operator / work'],
          logs.map((r) => [
            date(r.log_date),
            esc(name(r.equipment_id)),
            badge(r.status) + '<small>' + esc(r.approval_status || 'Approved') + '</small>',
            esc(r.opening_meter) + ' → ' + esc(r.closing_meter),
            esc(r.operator_name) + '<small>' + esc(r.work_description) + '</small>',
          ]),
        ),
      ) +
      section(
        'Confirmed fuel refills',
        table(
          [
            'Date',
            'Machine',
            'Litres',
            'Receipt',
            ...(uiCan('view:resource_costs') ? ['Amount'] : []),
          ],
          fuel.map((r) => [
            date(r.fulfilled_date),
            esc(name(r.equipment_id)),
            formatQuantity(r.fulfilled_quantity),
            esc(r.receipt_reference),
            ...(uiCan('view:resource_costs') ? [money(r.refill_amount || 0)] : []),
          ]),
        ),
      ) +
      section(
        'Completed maintenance',
        table(
          [
            'Date',
            'Machine',
            'Work done',
            'Workshop',
            ...(uiCan('view:resource_costs') ? ['Actual cost'] : []),
          ],
          maintenance.map((r) => [
            date(r.completed_date),
            esc(name(r.equipment_id)),
            esc(r.work_done),
            esc(r.workshop),
            ...(uiCan('view:resource_costs') ? [money(r.actual_cost || 0)] : []),
          ]),
        ),
      );
  }
  if (selected === 'Expenses & accounts') {
    const recordedPayments = payments.filter((r) => r.status === 'Recorded');
    content =
      `<div class="project-metrics">${
        uiCan('view:expenses')
          ? metric(
              'Approved expenses',
              money(
                sum(
                  expenses.filter((r) => r.status === 'Approved'),
                  'amount',
                ),
              ),
              'Expense register only',
            )
          : ''
      }${
        uiCan('view:commerce')
          ? metric(
              'Posted purchases',
              money(
                sum(
                  bills.filter((b) => b.type === 'Purchase' && b.status === 'Posted'),
                  'total',
                ),
              ),
              'Purchase bills in selected dates',
            ) +
            metric(
              'Posted sales',
              money(
                sum(
                  bills.filter((b) => b.type === 'Sale' && b.status === 'Posted'),
                  'total',
                ),
              ),
              'Sales bills in selected dates',
            )
          : ''
      }${payVisible ? metric('Labour paid', money(sum(recordedPayments, 'amount')), 'Recorded wage payments and advances') : ''}</div>` +
      note(
        'Expenses, bills and labour wages can describe overlapping costs. These registers are displayed separately and are not added into a project cost total. Bill outstanding amounts are current balances.',
      );
    if (uiCan('view:expenses'))
      content += section(
        'Expense register',
        table(
          ['Date', 'Description', 'Category', 'Amount', 'Status'],
          expenses.map((r) => [
            date(r.expense_date),
            esc(r.description),
            esc(r.category),
            money(r.amount),
            badge(r.status),
          ]),
        ),
      );
    if (uiCan('view:commerce'))
      content +=
        section(
          'Purchase & sales bills',
          table(
            ['Date / bill', 'Party', 'Type', 'Total', 'Settled', 'Outstanding', 'Status'],
            bills.map((b) => [
              `${date(b.bill_date)}<br>${esc(b.number)}`,
              esc(partyName(b.party_id)),
              esc(b.type),
              money(b.total),
              money(b.settled),
              money(b.outstanding),
              badge(b.status),
            ]),
          ),
        ) +
        section(
          'Payments & receipts',
          table(
            ['Date', 'Party', 'Direction', 'Amount', 'Method / reference', 'Status'],
            transactions.map((r) => [
              date(r.payment_date),
              esc(partyName(r.party_id)),
              esc(r.direction),
              money(r.amount),
              `${esc(r.method)}<br><small>${esc(r.reference)}</small>`,
              badge(r.status),
            ]),
          ),
        );
    if (payVisible)
      content += section(
        'Labour wage payments & advances',
        table(
          ['Date', 'Worker', 'Type', 'Amount', 'Reference', 'Status'],
          payments.map((r) => [
            date(r.payment_date),
            esc(workerName(r.worker_id)),
            esc(r.kind),
            money(r.amount),
            esc(r.reference),
            badge(r.status),
          ]),
        ),
      );
  }
  const host = document.querySelector('#project-dashboard-host');
  const sectionLabel = (section) => (section === 'Progress & reports' ? 'Daily reports' : section);
  host.innerHTML = `<div class="project-workspace project-dashboard-page"><div class="modal-header"><div><h2>${esc(p.name)}</h2><p class="sub">${esc(p.code)} · ${esc(p.type)} · ${esc(p.location)}</p></div><button class="btn secondary" id="back-projects">← All projects</button></div><div class="project-workspace-top">${badge(p.status)}<span>Project dashboard · linked records and reports</span><button class="linkbutton" id="project-reload">Refresh records</button></div><label class="mobile-section-picker">Project section<select id="project-section-picker">${tabs.map((t) => `<option value="${esc(t)}" ${selected === t ? 'selected' : ''}>${esc(sectionLabel(t))}</option>`).join('')}</select></label><nav class="project-tabs" aria-label="Project detail sections">${tabs.map((t) => `<button data-project-section="${esc(t)}" class="${selected === t ? 'active' : ''}" aria-pressed="${selected === t}">${esc(sectionLabel(t))}</button>`).join('')}</nav><details class="project-report-period" ${from || to ? 'open' : ''}><summary>Report period · ${from || to ? esc((from || 'Start') + ' to ' + (to || 'Today')) : 'All dates'}</summary><div class="project-period"><label>From<input type="date" id="project-detail-from" value="${esc(from)}"></label><label>To<input type="date" id="project-detail-to" value="${esc(to)}"></label><button class="btn secondary" id="project-period-apply">Apply dates</button><button class="linkbutton" id="project-period-clear">All dates</button><small>Dates filter reports, attendance, expenses, bills and payments. Registers and task lists show all dates.</small></div></details><div class="project-workspace-body">${content}</div></div>`;
  enhanceDataTables({
    root: host,
    csrf: session.csrf_token,
    company: branding.company_name,
    page,
    toast,
  });
  document.querySelector('#back-projects').onclick = () => {
    projectDashboardState = null;
    history.pushState(null, '', '#projects');
    refresh().catch((e) => toast(e.message));
  };
  host
    .querySelector('[data-edit-opening-progress]')
    ?.addEventListener('click', () =>
      editProjectOpening({ project: p, api, modal, close, refresh, toast }),
    );
  host
    .querySelector('[data-generate-project-report]')
    ?.addEventListener('click', () => openDailySiteReport({ projectId: id }));
  bindWorkerDetails();
  document.querySelectorAll('[data-overview-stage]').forEach(
    (button) =>
      (button.onclick = async () => {
        const stageId = button.dataset.overviewStage;
        await openProjectWorkspace(id, 'Timeline');
        document
          .getElementById('milestone-' + stageId)
          ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }),
  );
  let materialsReady;
  if (projectMaterialContext) {
    const selectSection = (section) => {
      projectMaterialSections.set(id, section);
      return openProjectWorkspace(id, selected, from, to);
    };
    materialsReady = bindSiteResources({
      ...projectMaterialContext,
      api,
      modal,
      close,
      refresh,
      toast,
      enhanceDataTables,
      csrf: session.csrf_token,
      company: branding.company_name,
      transferProjects: data.projects,
      onMaterialSection: selectSection,
    });
    host.querySelectorAll('[data-material-update]').forEach((button) => {
      button.onclick = async () => {
        const { materialUpdate, materialRecord } = button.dataset;
        await selectSection(materialUpdate);
        const row = host.querySelector(
          `#material-panel [data-record-id="${CSS.escape(materialRecord)}"]`,
        );
        if (!row) return;
        row.closest('details')?.setAttribute('open', '');
        if (row.matches('tr')) revealTableRow(row);
        row.scrollIntoView({ block: 'center' });
        row.classList.add('notification-highlight');
        const control = row.querySelector('button, a');
        if (control) control.focus({ preventScroll: true });
        else {
          row.tabIndex = -1;
          row.focus({ preventScroll: true });
        }
      };
    });
  }
  if (selected === 'Safety & risks') openSafetyPanel(id);
  if (selected === 'Quality & inspections') openQualityPanel(id);
  if (selected === 'Cost reconciliation')
    loadCostReconciliation({
      id,
      root: document.querySelector('#cost-reconciliation'),
      api,
      modal,
      close,
      toast,
      enhanceDataTables,
      csrf: session.csrf_token,
      company: branding.company_name,
    });
  if (selected === 'Documents')
    loadProjectDocuments({
      root: document.querySelector('#project-documents-host'),
      projectId: id,
      openId: pendingSearchDocument?.projectId === id ? pendingSearchDocument.id : null,
      openVersionId:
        pendingSearchDocument?.projectId === id ? pendingSearchDocument.versionId : null,
      onOpened: () => {
        pendingSearchDocument = null;
      },
      stages: timelineData,
      api,
      modal,
      close,
      toast,
      enhanceDataTables,
      csrf: session.csrf_token,
      company: branding.company_name,
    });
  if (selected === 'Timeline') bindProjectTimeline(id);
  if (selected === 'Activity') loadProjectActivity(id, from, to);
  const switchSection = (section) => openProjectWorkspace(id, section, from, to);
  const sectionPicker = document.querySelector('#project-section-picker');
  if (sectionPicker)
    sectionPicker.onchange = async () => {
      await switchSection(sectionPicker.value);
      document.querySelector('#project-section-picker')?.focus({ preventScroll: true });
    };
  document.querySelectorAll('[data-project-section]').forEach((button) => {
    button.onclick = () => switchSection(button.dataset.projectSection);
  });
  document
    .querySelectorAll('[data-command-section]')
    .forEach(
      (button) =>
        (button.onclick = () => openProjectWorkspace(id, button.dataset.commandSection, from, to)),
    );
  document
    .querySelectorAll('[data-project-report]')
    .forEach((b) => (b.onclick = () => viewReport(b.dataset.projectReport)));
  document
    .querySelectorAll('[data-project-task]')
    .forEach((b) => (b.onclick = () => viewTask(b.dataset.projectTask)));
  $('#project-period-apply').onclick = () => {
    const f = $('#project-detail-from').value,
      t = $('#project-detail-to').value;
    if (f && t && f > t) return toast('From date must be on or before To date');
    openProjectWorkspace(id, selected, f, t);
  };
  $('#project-period-clear').onclick = () => openProjectWorkspace(id, selected);
  $('#project-reload').onclick = async () => {
    try {
      await refresh();
      openProjectWorkspace(id, selected, from, to);
    } catch (err) {
      toast(err.message);
    }
  };
  return materialsReady;
}

function setupExpenseMilestone(form) {
  const label = document.createElement('label');
  label.className = 'field wide';
  label.innerHTML = 'Project milestone (optional)<select name="milestone_id"></select>';
  form.querySelector('.form-grid').append(label);
  const update = () => {
    const { stages, preferred } = workStageOptions(
      timelineData.filter((stage) => stage.project_id === form.elements.project_id.value),
      today(),
    );
    form.elements.milestone_id.innerHTML =
      '<option value="">General project expense</option>' +
      stages
        .map(
          (stage) =>
            `<option value="${esc(stage.id)}" ${preferred.length === 1 && preferred[0].id === stage.id ? 'selected' : ''}>${esc(stage.title)} · ${date(stage.start_date)} – ${date(stage.end_date)}</option>`,
        )
        .join('');
  };
  form.elements.project_id.addEventListener('change', update);
  update();
}
function projectGanttHtml(id, milestones) {
  const model = buildGanttModel(milestones, today());
  if (!model) return '';
  return `<section class="gantt-card" aria-labelledby="gantt-title"><div class="timeline-heading"><div><h3 id="gantt-title">Interactive Gantt plan</h3><p>Bars show physical completion · ${model.start} to ${model.end}</p></div><div class="gantt-legend"><span class="current">Current</span><span class="baseline">Baseline</span><span class="warning">Date conflict</span></div></div><div class="gantt-scroll"><div class="gantt-chart" style="--gantt-days:${model.span}"><div class="gantt-axis-label">Milestone</div><div class="gantt-axis">${model.ticks.map((tick) => `<span style="left:${tick.left}%">${esc(tick.label)}</span>`).join('')}<i class="gantt-today" style="left:${model.todayLeft}%"><b>Today</b></i></div>${model.rows
    .filter((stage) => !stage.depth || !workStageComplete(stage))
    .map(
      (stage) =>
        `<div class="gantt-label" style="--package-depth:${Math.min(stage.depth || 0, 3)}"><button class="report-link" data-stage-open="${esc(stage.id)}">${esc(stage.title)}</button><small>${stage.depth ? 'Work package · ' : 'Main stage · '}${date(stage.start_date)} → ${date(stage.end_date)}</small></div><div class="gantt-track" data-gantt-track><span class="gantt-baseline" style="left:${stage.baselineLeft}%;width:${stage.baselineWidth}%"></span><button class="gantt-bar${stage.dependencyConflict ? ' has-conflict' : ''}" style="left:${stage.left}%;width:${stage.width}%" data-gantt-stage="${esc(stage.id)}" draggable="${uiCan('manage:timeline')}" aria-label="${esc(stage.title)}: ${stage.displayProgress ?? stage.progress}% complete. ${uiCan('manage:timeline') ? 'Drag to reschedule.' : ''}"><span style="width:${Math.max(0, Math.min(100, Number(stage.displayProgress ?? stage.progress)))}%"></span><b>${esc(stage.displayProgress ?? stage.progress)}%</b></button>${uiCan('manage:timeline') ? `<div class="gantt-nudge"><button type="button" data-gantt-shift="-1" data-stage-id="${esc(stage.id)}" aria-label="Move ${esc(stage.title)} one day earlier">←</button><button type="button" data-gantt-shift="1" data-stage-id="${esc(stage.id)}" aria-label="Move ${esc(stage.title)} one day later">→</button></div>` : ''}${stage.dependencyConflict ? '<em title="Planned start overlaps a predecessor">!</em>' : ''}</div>`,
    )
    .join(
      '',
    )}</div></div><p class="accounts-note">Drag a current-plan bar, or use its arrow controls, to propose a new start date. Saving retains the original baseline and actual dates. A warning marks planned work that starts before a predecessor finishes.</p></section>`;
}
function timelineSharePlan(current, model) {
  const totals = current.timeline_stage_progress;
  const capacity =
    totals?.available ??
    (current.opening_progress?.scope === 'remaining'
      ? 100 - Number(current.opening_progress.percent)
      : 100);
  const rows = model.orderedStages().filter((stage) => stage.depth === 0);
  if (!rows.length) return '';
  return `<section class="project-section timeline-share-plan">
    <div class="timeline-heading"><div><h3>Main stage shares</h3><p>Set each main stage’s share of the whole project. Work packages divide the share of their stage.</p></div></div>
    <p class="timeline-share-total">${
      totals
        ? `<strong>${sharePercent(totals.allocated)} assigned</strong><span>${sharePercent(totals.unallocated)} unassigned</span>${totals.opening ? `<span>${sharePercent(totals.opening)} opening progress</span>` : ''}`
        : `<span>${sharePercent(capacity)} available for main stages. Enter a share to start using timeline weights.</span>`
    }</p>
    <div class="timeline-share-rows">${rows
      .map((stage) => {
        const weighted = model.stageProgress.get(stage.id);
        return `<article class="timeline-share-row">
        <button type="button" class="report-link" data-stage-open="${esc(stage.id)}">${esc(stage.title)}</button>
        <div><small>Share of whole project</small><strong>${stage.project_share == null ? 'Unassigned' : sharePercent(stage.project_share)}</strong></div>
        <div><small>Stage completion</small><strong>${sharePercent(stage.displayProgress)}</strong></div>
        ${totals ? `<div><small>Project contribution</small><strong>${progressPoints(weighted?.contribution || 0)}</strong></div>` : ''}
        ${uiCan('manage:timeline') ? `<button type="button" class="btn secondary" data-stage-share-edit="${esc(stage.id)}">Set project share</button>` : ''}
      </article>`;
      })
      .join('')}</div>
  </section>`;
}
function editStageProjectShare(stage) {
  if (!stage) return;
  const current = project(stage.project_id);
  const budget = current.timeline_stage_progress;
  const capacity =
    budget?.available ??
    (current.opening_progress?.scope === 'remaining'
      ? 100 - Number(current.opening_progress.percent)
      : 100);
  const remaining = capacity - (budget?.allocated || 0) + Number(stage.project_share || 0);
  modal(`<form id="stage-share-form"><div class="modal-header"><h2>Project share · ${esc(stage.title)}</h2><button type="button" data-close aria-label="Close">×</button></div>
    <div class="form-grid"><label class="field wide">Stage share of total project (%)<input type="number" name="project_share" min="0.001" max="${Math.round(remaining * 1000) / 1000}" step="0.001" value="${esc(stage.project_share ?? '')}" placeholder="e.g. 6">
    <small>${sharePercent(remaining)} available for this stage. Leave blank to clear its share.</small></label>
    <p class="accounts-note wide">Enter 6 for a stage that covers 6% of the project. Its packages divide 100% of that stage, so it contributes 6 percentage points when fully complete.</p>
    ${!budget ? '<p class="summary-note wide">Saving the first share switches project progress to timeline weighting. Assign shares to the other main stages to cover the full scope.</p>' : ''}</div>
    <p class="form-error" role="alert"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">Save project share</button></div></form>`);
  const form = $('#stage-share-form');
  form.onsubmit = async (event) => {
    event.preventDefault();
    event.submitter.disabled = true;
    try {
      await api('timeline/' + stage.id, 'PATCH', {
        action: 'project_share',
        project_share: form.elements.project_share.value,
        version: stage.version,
      });
    } catch (error) {
      form.querySelector('.form-error').textContent = error.message;
      event.submitter.disabled = false;
      return;
    }
    close();
    await refresh();
    toast('Stage project share saved');
  };
}
function timelineStagePackages(stage, model) {
  const group = model.packageFor(stage);
  const rows = group ? model.descendants(group) : [];
  const { open, completed, inactive } = packageRowsByStatus(rows, today());
  const history = [...completed, ...inactive];
  const list = (items) =>
    `<ul>${items
      .map(
        ({ pkg, depth, stage: scheduled, progress }) => `<li>
      ${scheduled ? `<button type="button" class="report-link" data-stage-open="${esc(scheduled.id)}">${esc(pkg.name)}</button>` : `<strong>${esc(pkg.name)}</strong>`}
      <span>${progress ? `${sharePercent(progress.weight)} of ${depth ? 'parent package' : 'this stage'} · ` : ''}${scheduled ? `${sharePercent(progress?.progress ?? scheduled.progress)} complete · ${date(scheduled.start_date)} → ${date(scheduled.end_date)}` : 'Unscheduled'}${pkg.active === false ? ' · Inactive' : ''}</span>
    </li>`,
      )
      .join('')}</ul>`;
  return `<section class="timeline-stage-packages" aria-label="Work packages for ${esc(stage.title)}">
    <div class="timeline-heading"><h4>Work packages <small>${open.length} open</small></h4><button type="button" class="btn secondary" data-stage-packages="${esc(stage.id)}">Manage work packages</button></div>
    ${open.length ? list(open) : '<p>No open work packages.</p>'}
    ${history.length ? `<details class="stage-package-history"><summary>Completed / inactive work packages · ${history.length}</summary>${list(history)}</details>` : ''}
  </section>`;
}
function projectTimelineHtml(id) {
  const current = project(id);
  const ms = timelineData
      .filter((m) => m.project_id === id)
      .sort(
        (a, b) =>
          date(a.start_date).localeCompare(date(b.start_date)) || a.title.localeCompare(b.title),
      ),
    packageModel = stagePackageModel(current, ms, workPackageData.packages),
    asOf = new Intl.DateTimeFormat('en-CA', {
      timeZone: project(id)?.review_settings?.time_zone || 'Asia/Kathmandu',
    }).format(new Date());
  const expected = (m) =>
      asOf < date(m.start_date)
        ? 0
        : asOf >= date(m.end_date)
          ? 100
          : Math.min(
              100,
              (stageDayCount(
                date(m.start_date),
                asOf,
                m.work_calendar || 'all',
                project(id)?.review_settings?.holidays,
              ) /
                Math.max(
                  1,
                  stageDayCount(
                    date(m.start_date),
                    date(m.end_date),
                    m.work_calendar || 'all',
                    project(id)?.review_settings?.holidays,
                  ),
                )) *
                100,
            ),
    weight = ms.reduce((n, m) => n + Number(m.weight), 0),
    actual =
      (current.opening_progress || current.timeline_stage_progress
        ? Number(current.progress)
        : current.work_package_progress?.progress) ??
      (weight ? ms.reduce((n, m) => n + Number(m.progress) * Number(m.weight), 0) / weight : 0),
    planned =
      (current.opening_progress || current.timeline_stage_progress
        ? Number(current.planned)
        : current.work_package_progress?.planned) ??
      (weight ? ms.reduce((n, m) => n + expected(m) * Number(m.weight), 0) / weight : 0);
  const calculated =
    current.opening_progress ||
    current.timeline_stage_progress ||
    current.progress_source === 'work_packages';
  const progressBasis = current.timeline_stage_progress
    ? 'From fixed main stage shares'
    : current.opening_progress
      ? current.opening_progress.scope === 'remaining'
        ? 'Opening progress and remaining-work schedule'
        : 'Full-project schedule and opening progress'
      : current.progress_source === 'work_packages'
        ? 'From package shares and stage completion'
        : 'Weighted by milestone work weight';
  const stages = packageModel.orderedStages();
  const unassignedPackages = new Set(packageModel.unattachedPackages().map(({ id }) => id));
  return (
    scheduleControlHtml(stages, packageModel) +
    `<div class="timeline-heading"><div><h3>Timeline stages</h3><p class="accounts-note">Stage schedule · As of ${asOf} (${esc(current.review_settings?.time_zone || 'Asia/Kathmandu')})</p></div>${uiCan('manage:timeline') ? '<button type="button" class="btn" id="add-milestone">Add main stage</button>' : ''}</div><div class="project-metrics"><div class="project-metric"><small>${calculated ? 'Calculated project progress' : 'Milestone progress'}</small><strong>${current.timeline_stage_progress ? sharePercent(actual) : actual.toFixed(1) + '%'}</strong><span>${progressBasis}</span></div><div class="project-metric"><small>Expected by today</small><strong>${planned.toFixed(1)}%</strong><span>Based on the stage schedule</span></div><div class="project-metric"><small>Overdue milestones</small><strong>${stages.filter((m) => date(m.end_date) < asOf && Number(m.displayProgress) < 100).length}</strong><span>${stages.filter((m) => Number(m.displayProgress) === 100).length} / ${ms.length} completed</span></div></div>${timelineSharePlan(current, packageModel)}${projectGanttHtml(id, stages)}${
      stages
        .filter((stage) => stage.depth === 0)
        .map((m) => {
          const start = 0,
            width = 100,
            status =
              Number(m.displayProgress) === 100
                ? 'Completed'
                : m.blocker_reason
                  ? 'Blocked'
                  : m.actual_start || Number(m.displayProgress) > 0
                    ? date(m.end_date) < asOf
                      ? 'Overdue'
                      : Number(m.displayProgress) < expected(m)
                        ? 'Behind plan'
                        : 'In progress'
                    : asOf < date(m.start_date)
                      ? 'Upcoming'
                      : 'Not started',
            expenses = (data.expenses || []).filter(
              (r) => r.project_id === id && r.milestone_id === m.id,
            ),
            approved = expenses
              .filter((r) => r.status === 'Approved')
              .reduce((n, r) => n + Number(r.amount), 0),
            pending = expenses
              .filter((r) => r.status === 'Pending')
              .reduce((n, r) => n + Number(r.amount), 0);
          return `<article class="milestone-card ${Number(m.displayProgress) >= 100 ? 'completed-stage-card' : ''}" id="milestone-${esc(m.id)}">${Number(m.displayProgress) >= 100 ? `<details class="completed-stage"><summary><span class="completed-stage-title">${esc(m.title)}<small>${date(m.start_date)} → ${date(m.end_date)}${m.actual_finish ? ' · Finished ' + date(m.actual_finish) : ''}</small></span><span class="badge Completed">100% completed</span><span class="completed-stage-hint">View details</span></summary><div class="completed-stage-body">` : ''}<div class="timeline-heading"><div><h3><button class="report-link" data-stage-open="${esc(m.id)}">${esc(m.title)}</button></h3><p>${date(m.start_date)} → ${date(m.end_date)} · ${m.target_working_days ? esc(m.target_working_days) + ' working days' : 'Target days not set'} · ${esc(stageCalendars[m.work_calendar || 'all'])}</p></div><div>${badge(status)} ${uiCan('manage:timeline') ? `<button class="linkbutton" data-milestone-edit="${m.id}">Update milestone</button>` : ''}</div></div><div class="milestone-track" aria-label="${esc(m.title)} stage completion"><div class="milestone-span" style="margin-left:${start}%;width:${width}%"><div style="width:${Number(m.displayProgress)}%"></div></div></div><div class="milestone-numbers"><b>${sharePercent(m.displayProgress)} complete</b><span>${expected(m).toFixed(0)}% expected today</span></div><p class="task-description">${esc(m.notes)}</p><div class="actions">${uiCan('manage:timeline') && !m.group ? `<button class="btn" data-stage-progress="${esc(m.id)}">Update completion</button>` : ''}${uiCan('manage:timeline') && !m.actual_start && Number(m.displayProgress) < 100 ? `<button class="btn" data-stage-start="${esc(m.id)}">Start stage</button>` : ''}${['comment:stages', 'manage:timeline', 'create:daily_reports', 'approve:daily_reports', 'create:tasks', 'comment:tasks'].some(uiCan) ? `<button class="btn secondary" data-stage-discuss="${esc(m.id)}">Stage discussion</button>` : ''}${uiCan('create:daily_reports') ? `<button class="btn secondary" data-stage-report="${esc(m.id)}">Create daily report</button>` : ''}</div>${timelineStagePackages(m, packageModel)}<p class="accounts-note">Original baseline: ${date(m.baseline_start || m.history?.[0]?.start_date || m.start_date)} → ${date(m.baseline_end || m.history?.[0]?.end_date || m.end_date)}<br>Actual: ${date(m.actual_start) || 'Not recorded'} → ${date(m.actual_finish) || 'Not finished'}<br>Predecessors: ${(m.dependencies || []).map((id) => esc(timelineData.find((stage) => stage.id === id)?.title || id)).join(', ') || 'Independent stage'}</p>${uiCan('view:expenses') ? `<div class="milestone-costs"><span>Planned cost <b>${money(m.planned_cost)}</b></span><span>Approved expenses <b>${money(approved)}</b></span><span>Pending expenses <b>${money(pending)}</b></span><span>Budget remaining <b>${money(Number(m.planned_cost) - approved)}</b></span></div><details><summary>Linked expenses · ${expenses.length}</summary><div class="table-wrap"><table><thead><tr><th>Date</th><th>Description</th><th>Amount</th><th>Status / timing</th></tr></thead><tbody>${expenses.map((r) => `<tr><td>${date(r.expense_date)}</td><td>${esc(r.description)}</td><td>${money(r.amount)}</td><td>${badge(r.status)}<small>${date(r.expense_date) < date(m.start_date) ? 'Before stage start' : date(r.expense_date) > date(m.end_date) ? 'After stage target' : 'Within stage dates'}</small></td></tr>`).join('') || '<tr><td colspan="4">No linked expenses.</td></tr>'}</tbody></table></div></details>` : ''}${uiCan('view:labour') ? stageWorkerHistory(m) : ''}<details><summary>Linked daily reports · ${(data.daily_reports || []).filter((r) => r.project_id === id && r.milestone_id === m.id).length}</summary>${
            (data.daily_reports || [])
              .filter((r) => r.project_id === id && r.milestone_id === m.id)
              .map(
                (r) =>
                  `<p><button class="report-link" data-project-report="${r.id}">${esc(r.activity)}</button><br>${date(r.report_date)} · ${formatQuantity(r.quantity)} ${esc(r.unit)} · ${esc(r.status)}</p>`,
              )
              .join('') || '<p>No daily reports linked to this stage.</p>'
          }</details><details><summary>Milestone history · ${m.history.length} revisions</summary>${m.history.map((h) => `<p><b>${esc(h.action)} by ${esc(h.actor_name)}</b> · ${esc(h.actor_role)}<br><small>${new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kathmandu', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(h.at))}</small><br>${date(h.start_date)} → ${date(h.end_date)} · ${esc(h.progress)}% · ${esc(h.title)}${h.note ? `<br>${esc(h.note)}` : ''}${h.blocker_reason ? `<br>Blocker: ${esc(h.blocker_reason)} · ${esc(h.blocker_owner)} · Resolve by ${date(h.blocker_due)}` : ''}${h.dependencies?.length ? `<br>Predecessors: ${h.dependencies.map((id) => esc(timelineData.find((stage) => stage.id === id)?.title || id)).join(', ')}` : ''}${h.actual_start || h.actual_finish ? `<br>Actual: ${date(h.actual_start) || 'Not started'} → ${date(h.actual_finish) || 'Not finished'}` : ''}</p>`).join('')}</details>${Number(m.displayProgress) >= 100 ? '</div></details>' : ''}</article>`;
        })
        .join('') ||
      '<div class="empty">Start by adding a main stage and its target dates. Then add work packages under that stage.</div>'
    }${unassignedPackages.size ? `<details id="unattached-package-records"><summary>BOQ groups awaiting a timeline stage</summary>${workPackagesHtml(id, unassignedPackages)}</details>` : ''}<p class="accounts-note">Milestone spending uses linked expense entries only. Bills and labour ledgers remain separate to avoid counting the same cost twice. Select a milestone when entering an expense in Finance. Spending may be entered before or after stage dates; timing is flagged rather than blocked.</p>`
  );
}
function stageWorkerHistory(m) {
  const attendance = (labourData.attendance || []).filter(
      (a) => a.milestone_id === m.id && a.status === 'Recorded',
    ),
    people = new Set(attendance.map((a) => a.worker_id));
  return `<details><summary>Workers & attendance · ${people.size} workers / ${attendance.length} entries</summary><div class="table-wrap" style="max-height:340px;overflow:auto"><table><thead><tr><th>Date</th><th>Worker</th><th>Attendance</th><th>Hours / OT</th><th>Work details</th></tr></thead><tbody>${
    attendance
      .sort((a, b) => date(b.work_date).localeCompare(date(a.work_date)))
      .map(
        (a) =>
          `<tr><td>${date(a.work_date)}</td><td><button class="report-link" data-worker-detail="${esc(a.worker_id)}">${esc(labourData.workers.find((w) => w.id === a.worker_id)?.name || 'Worker')}</button></td><td>${esc(a.attendance_status)} · ${esc(a.work_status)}</td><td>${esc(a.hours)} / ${esc(a.overtime_hours)}</td><td>${esc(a.work_description)}</td></tr>`,
      )
      .join('') ||
    '<tr><td colspan="5">No linked attendance recorded. Earlier untagged records remain in the worker ledger.</td></tr>'
  }</tbody></table></div></details>`;
}
function bindProjectTimeline(id) {
  const unassigned = $('#unattached-package-records');
  if (unassigned) {
    const model = stagePackageModel(project(id), timelineData, workPackageData.packages);
    bindWorkPackages(id, unassigned, new Set(model.unattachedPackages().map((pkg) => pkg.id)));
  }
  let dragStartX = 0;
  document.querySelectorAll('[data-stage-share-edit]').forEach((button) => {
    button.onclick = () =>
      editStageProjectShare(
        timelineData.find(
          (stage) => stage.id === button.dataset.stageShareEdit && stage.project_id === id,
        ),
      );
  });
  document.querySelectorAll('[data-stage-packages]').forEach((button) => {
    button.onclick = () =>
      openProjectWorkspace(id, 'Stage:' + button.dataset.stagePackages + ':Work packages');
  });
  document.querySelectorAll('[data-gantt-stage]').forEach((bar) => {
    bar.addEventListener('dragstart', (event) => {
      dragStartX = event.clientX;
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', bar.dataset.ganttStage);
      bar.classList.add('dragging');
    });
    bar.addEventListener('dragend', (event) => {
      bar.classList.remove('dragging');
      const track = bar.closest('[data-gantt-track]');
      const model = buildGanttModel(
        timelineData.filter((stage) => stage.project_id === id),
        today(),
      );
      if (!track || !model || !event.clientX || !dragStartX) return;
      const days = Math.round(
        ((event.clientX - dragStartX) / track.getBoundingClientRect().width) * model.span,
      );
      if (days) proposeGanttReschedule(id, bar.dataset.ganttStage, days);
    });
  });
  document
    .querySelectorAll('[data-gantt-shift]')
    .forEach(
      (button) =>
        (button.onclick = () =>
          proposeGanttReschedule(id, button.dataset.stageId, Number(button.dataset.ganttShift))),
    );
  document
    .querySelectorAll('[data-stage-open]')
    .forEach(
      (button) =>
        (button.onclick = () =>
          openProjectWorkspace(id, 'Stage:' + button.dataset.stageOpen + ':Overview')),
    );
  document
    .querySelectorAll('[data-stage-progress]')
    .forEach(
      (button) => (button.onclick = () => updateStageCompletion(button.dataset.stageProgress)),
    );
  document
    .querySelectorAll('[data-stage-start]')
    .forEach((button) => (button.onclick = () => startTimelineStage(button.dataset.stageStart)));
  document
    .querySelectorAll('[data-stage-discuss]')
    .forEach((b) => (b.onclick = () => openStageDiscussion(b.dataset.stageDiscuss)));
  document
    .querySelectorAll('[data-stage-report]')
    .forEach((b) => (b.onclick = () => createStageReport(b.dataset.stageReport)));
  $('#add-milestone')?.addEventListener('click', () => editMilestone(id));
  document
    .querySelectorAll('[data-milestone-edit]')
    .forEach((b) => (b.onclick = () => editMilestone(id, b.dataset.milestoneEdit)));
}
function proposeGanttReschedule(projectId, stageId, days) {
  const stage = timelineData.find((item) => item.id === stageId && item.project_id === projectId);
  if (!stage || !Number.isInteger(days) || !days) return;
  const suggested = shiftDate(stage.start_date, days);
  modal(
    `<form id="gantt-reschedule-form"><div class="modal-header"><h2>Reschedule ${esc(stage.title)}</h2><button data-close aria-label="Close">×</button></div><div class="form-grid"><p class="accounts-note wide">Current plan: ${date(stage.start_date)} → ${date(stage.end_date)}. The original baseline and recorded actual dates will not change.</p><label class="field">New planned start<input name="start_date" type="date" value="${suggested}" required></label><label class="field wide">Reason / planning note<textarea name="note" maxlength="1000" rows="3">Moved ${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'} ${days < 0 ? 'earlier' : 'later'} from Gantt plan</textarea></label></div><p class="form-error" id="gantt-reschedule-error" role="alert"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">Save revised plan</button></div></form>`,
  );
  $('#gantt-reschedule-form').onsubmit = async (event) => {
    event.preventDefault();
    event.submitter.disabled = true;
    try {
      const values = Object.fromEntries(new FormData(event.target));
      await api('timeline/' + stage.id, 'PATCH', {
        action: 'reschedule',
        version: stage.version,
        start_date: values.start_date,
        note: values.note,
      });
      close();
      await refresh();
      openProjectWorkspace(projectId, 'Timeline');
      toast('Milestone plan rescheduled');
    } catch (error) {
      $('#gantt-reschedule-error').textContent = error.message;
      event.submitter.disabled = false;
    }
  };
}
function editMilestone(projectId, id, packageId, parentStage) {
  const m = timelineData.find((m) => m.id === id),
    p = project(projectId),
    selectedPackage = m?.cost_code_id || packageId || '',
    pkg = workPackageData.packages.find(
      (item) => item.project_id === projectId && item.id === selectedPackage,
    );
  const model = stagePackageModel(p, timelineData, workPackageData.packages);
  const nested = parentStage || (m && model.parentStage(m));
  const calendar =
    m?.work_calendar || parentStage?.work_calendar || p.review_settings?.calendar || 'all';
  const holidays = p.review_settings?.holidays || [];
  const previous = m
    ? null
    : model.orderedStages().reduce((latest, stage) => {
        const sameSequence = parentStage
          ? pkg?.parent_code && model.packageFor(stage)?.parent_code === pkg.parent_code
          : stage.depth === 0;
        return sameSequence && date(stage.end_date) > date(latest?.end_date) ? stage : latest;
      }, null);
  const referenceDate = date(previous?.end_date || parentStage?.start_date);
  const startDate = m
    ? date(m.start_date)
    : referenceDate
      ? stageStartOnOrAfter(referenceDate, calendar, holidays)
      : '';
  const startHint = previous
    ? `<small>Suggested from ${esc(previous.title)}’s planned finish on ${referenceDate}. You can change this date.</small>`
    : parentStage
      ? '<small>Suggested from the main stage’s planned start. You can change this date.</small>'
      : '';
  const shareField = nested
    ? ''
    : `<label class="field">Stage share of total project (%)<input name="project_share" type="number" min="0.001" max="100" step="0.001" value="${esc(m?.project_share ?? '')}" placeholder="e.g. 3"><small>Enter 3 if this stage covers 3% of the whole project. Its work packages divide 100% of that stage.</small></label>`;
  modal(
    `<form id="milestone-form"><input type="hidden" name="weight" value="${esc(m?.weight || 1)}"><div class="modal-header"><h2>${m ? 'Update project milestone' : parentStage ? 'Plan work package' : 'Add main stage'}</h2><button type="button" data-close aria-label="Close">×</button></div><div class="form-grid"><input type="hidden" name="cost_code_id" value="${esc(selectedPackage)}"><label class="field wide">Stage / milestone name<input name="title" value="${esc(m?.title || pkg?.name || '')}" placeholder="e.g. Basement structure" required maxlength="2000"></label>${shareField}${[['start_date', nested ? 'Work package start date' : 'Stage start date', 'date', startDate], ['target_working_days', 'Target working days', 'number', m?.target_working_days || (m ? stageDayCount(m.start_date, m.end_date, m.work_calendar || 'all') : '')], ['progress', 'Physical completion (%)', 'number', m?.progress || 0], ...(uiCan('view:expenses') ? [['planned_cost', 'Planned stage cost (NPR)', 'number', m?.planned_cost || 0]] : [])].map(([key, label, type, value]) => `<label class="field">${label}<input name="${key}" type="${type}" value="${esc(dateFieldValue(type, value))}" ${type === 'date' ? ' ' : type === 'time' ? 'step="60"' : `min="${key === 'weight' ? 0.01 : key === 'target_working_days' ? 1 : 0}" ${key === 'progress' ? 'max="100"' : key === 'target_working_days' ? 'max="3660"' : ''} step="${key === 'target_working_days' ? 1 : 0.01}"`} ${type === 'time' ? '' : 'required'}>${key === 'start_date' ? startHint : key === 'progress' ? `<small>How much of this ${nested ? 'work package' : 'stage'} is already complete.</small>` : ''}</label>`).join('')}<label class="field">Working calendar<select name="work_calendar">${Object.entries(
      stageCalendars,
    )
      .map(
        ([v, label]) =>
          `<option value="${v}" ${calendar === v ? 'selected' : ''}>${label}</option>`,
      )
      .join(
        '',
      )}</select></label><label class="field">Calculated stage target finish<input type="date" name="end_date" readonly value="${date(m?.end_date)}"><small>Counts the start day. Excludes weekly off-days and configured project holidays.</small></label><label class="field wide">Predecessors (finish before this stage starts)<select name="dependencies" multiple size="4">${timelineData
      .filter((stage) => stage.project_id === projectId && stage.id !== id)
      .map(
        (stage) =>
          `<option value="${esc(stage.id)}" ${(m?.dependencies || []).includes(stage.id) ? 'selected' : ''}>${esc(stage.title)} · ${date(stage.start_date)} → ${date(stage.end_date)} · ${stage.progress}%</option>`,
      )
      .join(
        '',
      )}</select><small>Select multiple stages if needed. Leave unselected for independent work.</small></label><label class="field">Actual start<input name="actual_start" type="date" max="${today()}" value="${date(m?.actual_start)}"></label><label class="field">Actual finish<input name="actual_finish" type="date" max="${today()}" value="${date(m?.actual_finish)}"><small>Requires 100% completion. Blank dates are filled when starting/completing.</small></label><label class="field wide">Blocker / reason work cannot continue<textarea name="blocker_reason" maxlength="2000" rows="2">${esc(m?.blocker_reason)}</textarea></label><label class="field">Person responsible for resolving blocker<input name="blocker_owner" maxlength="200" value="${esc(m?.blocker_owner)}"></label><label class="field">Resolve blocker by<input name="blocker_due" type="date" value="${date(m?.blocker_due)}"></label><p class="accounts-note wide">Clear the blocker after resolution. ${m ? 'Original stage baseline: ' + date(m.baseline_start || m.start_date) + ' → ' + date(m.baseline_end || m.end_date) + '.' : 'Choose this stage’s start date and target working days.'} Dependencies use finish-to-start order; planned dates are not automatically rescheduled.</p><label class="field wide">Work details / progress update<textarea name="notes" maxlength="2000" rows="3">${esc(m?.notes)}</textarea></label><p class="accounts-note wide">Stage dates and working-day targets are independent of the overall project dates. Set optional package shares in Work packages; otherwise they are shared equally. Record measured completion from 0 to 100; changes retain your name and date.</p></div><p class="form-error" id="milestone-error" role="alert"></p><div class="modal-footer"><button type="button" class="btn secondary" id="milestone-cancel">Back to timeline</button><button class="btn">Save milestone</button></div></form>`,
  );
  const stageForm = $('#milestone-form'),
    updateTarget = () => {
      $('#milestone-error').textContent = '';
      if (!stageForm.elements.start_date.value || !stageForm.elements.target_working_days.value) {
        stageForm.elements.end_date.value = '';
        return;
      }
      try {
        stageForm.elements.end_date.value = stageFinish(
          stageForm.elements.start_date.value,
          stageForm.elements.target_working_days.value,
          stageForm.elements.work_calendar.value,
          holidays,
        );
      } catch (error) {
        stageForm.elements.end_date.value = '';
        $('#milestone-error').textContent = error.message;
      }
    };
  let useSuggestedStart = Boolean(referenceDate);
  stageForm.elements.start_date.addEventListener('input', () => {
    useSuggestedStart = false;
    updateTarget();
  });
  stageForm.elements.target_working_days.addEventListener('input', updateTarget);
  stageForm.elements.work_calendar.addEventListener('input', () => {
    if (useSuggestedStart)
      stageForm.elements.start_date.value = stageStartOnOrAfter(
        referenceDate,
        stageForm.elements.work_calendar.value,
        holidays,
      );
    updateTarget();
  });
  updateTarget();
  $('#milestone-cancel').onclick = close;
  $('#milestone-form').onsubmit = async (ev) => {
    ev.preventDefault();
    ev.submitter.disabled = true;
    try {
      const saved = await api('timeline' + (id ? '/' + id : ''), id ? 'PATCH' : 'POST', {
        ...Object.fromEntries(new FormData(ev.target)),
        dependencies: new FormData(ev.target).getAll('dependencies'),
        project_id: projectId,
        version: m?.version,
        start_time: '',
        end_time: '',
      });
      await refresh();
      if (m && nested && Number(saved.progress) === 100) {
        openProjectWorkspace(projectId, 'Stage:' + nested.id + ':Work packages');
        toast(packageCompletionMessage(saved));
      } else {
        returnToStage(projectId);
        toast('Milestone saved');
      }
    } catch (err) {
      $('#milestone-error').textContent = err.message;
      ev.submitter.disabled = false;
    }
  };
}
function aiSettingsCard() {
  const director = session.user.role === 'director';
  return `<div class="card ai-settings-card"><div class="card-head"><div><h2>In-house AI assistant</h2><p>Connect a private OpenAI-compatible server such as llama.cpp or vLLM.</p></div><span class="badge ${aiSettings.enabled ? 'Approved' : 'Pending'}">${aiSettings.enabled ? 'Enabled' : 'Disabled'}</span></div>${
    director
      ? `<form id="ai-settings-form"><div class="form-grid"><label class="field wide">Local AI server URL<input name="base_url" value="${esc(aiSettings.base_url)}" placeholder="http://127.0.0.1:8080/v1" required></label><label class="field">Model name<input name="model" value="${esc(aiSettings.model)}" required maxlength="120"></label><label class="field">Response language<input name="language" value="${esc(aiSettings.language)}" maxlength="120"></label><label class="field">Request timeout (seconds)<input name="timeout_seconds" type="number" min="10" max="300" value="${esc(aiSettings.timeout_seconds)}" required></label><label class="check-row"><input name="enabled" type="checkbox" ${aiSettings.enabled ? 'checked' : ''}> Enable report drafting</label><p class="accounts-note wide">Only localhost and private office-network IP addresses are accepted. The AI creates drafts; staff must review and save them.</p></div><p id="ai-settings-message" class="form-error" role="status"></p><div class="ai-settings-actions"><button class="btn" type="submit">Save AI settings</button><button class="btn secondary" type="button" id="ai-test-connection">Test connection</button></div></form><details class="ai-audit"><summary>AI audit trail · ${aiEvents.length} recent events</summary>${
          aiEvents
            .slice(0, 10)
            .map(
              (x) =>
                `<p><b>${esc(x.action.replaceAll('_', ' '))}</b> · ${esc(x.user_name || 'Former user')}<br><small>${new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kathmandu', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(x.created_at))} · ${esc(x.details?.model || '')}</small></p>`,
            )
            .join('') || '<p>No AI activity yet.</p>'
        }</details>`
      : '<p class="accounts-note">A director controls the AI server configuration. Report drafting follows your daily-report and project permissions.</p>'
  }</div>`;
}
function bindAiSettings() {
  const form = $('#ai-settings-form');
  if (!form) return;
  const message = $('#ai-settings-message');
  form.onsubmit = async (e) => {
    e.preventDefault();
    e.submitter.disabled = true;
    try {
      const fd = new FormData(form);
      aiSettings = await api('ai/settings', 'PATCH', {
        ...Object.fromEntries(fd),
        enabled: fd.has('enabled'),
      });
      await loadAi();
      render();
      toast('AI settings saved');
    } catch (err) {
      message.textContent = err.message;
      e.submitter.disabled = false;
    }
  };
  $('#ai-test-connection').onclick = async (e) => {
    e.target.disabled = true;
    message.textContent = 'Testing the local model…';
    try {
      const result = await api('ai/health', 'POST', {});
      message.textContent = `Connected to ${result.model} in ${result.latency_ms} ms.`;
      toast('Local AI connection successful');
    } catch (err) {
      message.textContent = err.message;
    } finally {
      e.target.disabled = false;
    }
  };
}
async function loadAi() {
  aiSettings = await api('ai/settings');
  aiEvents = page === 'Settings' && session.user.role === 'director' ? await api('ai/events') : [];
}
function addAiReportDrafting(form) {
  if (!aiSettings.enabled) return;
  const box = document.createElement('section');
  box.className = 'ai-draft-box wide';
  box.innerHTML =
    '<div><b>AI report draft</b><p>Describe today’s work, problems and follow-up. The local AI will prepare editable fields.</p></div><label class="field wide">Site update for AI<textarea id="ai-site-notes" rows="4" maxlength="4000" placeholder="Example: 12 workers completed shuttering on the first floor. Rain stopped work after 3 PM."></textarea></label><button class="btn secondary" type="button" id="generate-ai-draft">Generate draft</button><p id="ai-draft-status" class="accounts-note" role="status">Draft only · nothing is saved until you review and submit.</p>';
  form.querySelector('.form-grid').prepend(box);
  $('#generate-ai-draft').onclick = async (e) => {
    const status = $('#ai-draft-status'),
      notes = $('#ai-site-notes').value.trim();
    if (!notes) {
      status.textContent = 'Enter a site update first.';
      return;
    }
    e.target.disabled = true;
    status.textContent = 'Preparing a role-scoped draft on the local AI server…';
    try {
      const result = await api('ai/daily-report-draft', 'POST', {
          project_id: form.elements.project_id.value,
          report_date: form.elements.report_date.value,
          site_notes: notes,
        }),
        d = result.draft;
      for (const key of ['activity', 'workers', 'weather', 'notes'])
        form.elements[key].value = d[key] ?? '';
      form.elements.quantity.value = d.quantity ?? '';
      form.elements.unit.value = d.unit ?? '';
      status.innerHTML = `Draft generated with <b>${esc(result.provenance.model)}</b>. Review every field before saving.${d.warnings.length ? '<br><b>Check:</b> ' + d.warnings.map(esc).join(' · ') : ''}`;
    } catch (err) {
      status.textContent = err.message;
    } finally {
      e.target.disabled = false;
    }
  };
}
function dateFieldValue(type, value) {
  return type === 'date' ? date(value) : value;
}

// Invoice previews use a separate dialog so machine details remain open underneath.
function openInvoicePreview(source, trigger = source) {
  const label = trigger.dataset.invoicePreview || 'Fuel invoice';
  const dialog = document.createElement('dialog');
  dialog.setAttribute('aria-label', label + ' photo');
  dialog.style.cssText =
    'width:min(96vw,1100px);max-width:96vw;max-height:94vh;border:0;border-radius:12px;padding:16px;background:white;';
  const bar = document.createElement('div');
  bar.style.cssText =
    'display:flex;justify-content:space-between;align-items:center;gap:16px;margin-bottom:12px';
  const title = document.createElement('strong');
  title.textContent = label;
  const closeButton = document.createElement('button');
  closeButton.className = 'btn secondary';
  closeButton.textContent = 'Close';
  bar.append(title, closeButton);
  const image = document.createElement('img');
  image.src = source.src;
  image.alt = label + ' enlarged';
  image.style.cssText =
    'display:block;max-width:100%;max-height:78vh;object-fit:contain;margin:auto;';
  dialog.append(bar, image);
  document.body.append(dialog);
  closeButton.onclick = () => dialog.close();
  dialog.onclose = () => {
    dialog.remove();
    trigger.focus();
  };
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) {
      const rect = dialog.getBoundingClientRect();
      if (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      )
        dialog.close();
    }
  });
  dialog.showModal();
  closeButton.focus();
}
document.addEventListener('click', (event) => {
  const preview = event.target.closest('button[data-invoice-preview]');
  if (preview) {
    openInvoicePreview(preview.querySelector('img'), preview);
    return;
  }
  const image = event.target.closest('img[alt="Fuel invoice"]');
  if (image) {
    event.preventDefault();
    openInvoicePreview(image);
  }
});
document.addEventListener('keydown', (event) => {
  if (
    (event.key === 'Enter' || event.key === ' ') &&
    event.target.matches('img[alt="Fuel invoice"]')
  ) {
    event.preventDefault();
    openInvoicePreview(event.target);
  }
});

function maintenanceApprovalView(tabs) {
  const rows = (resourceData.equipment_maintenance_requests || []).filter(
    (r) =>
      r.can_approve &&
      (!filter || r.project_id === filter) &&
      JSON.stringify(r).toLowerCase().includes(search.toLowerCase()),
  );
  const cards = rows.map((record) => {
    const machine = resourceData.equipment.find((item) => item.id === record.equipment_id);
    return `<article class="card approval-review-card" data-record-id="${esc(record.id)}"><div class="approval-review-main"><div class="approval-review-title"><div><span class="approval-type">Maintenance budget request</span><h3>${esc(machine?.name || 'Equipment repair')}</h3><p>${esc(machine?.registration || 'No registration')} · ${esc(pname(record.project_id))}</p></div>${badge('Pending')}</div><div class="approval-review-facts"><div><small>Estimated cost</small><strong>${money(record.estimated_cost)}</strong></div><div><small>Urgency</small><strong>${esc(record.urgency || 'Normal')}</strong></div><div><small>Maintenance type</small><strong>${esc(record.maintenance_type || 'Repair')}</strong></div><div><small>Requested by</small><strong>${esc(record.requested_by_name)}</strong></div><div><small>Request date</small><strong>${date(record.request_date)}</strong></div></div><div class="approval-review-note"><small>Reported problem</small><p>${esc(record.issue)}</p></div></div><div class="approval-review-actions"><button class="btn" data-maintenance-review="${record.id}:Approved:${record.estimated_cost}">Approve budget</button>${!canReviewSubmission(session.user, record.requested_by) ? '' : `<button class="btn secondary danger" data-maintenance-review="${record.id}:Rejected:0">Reject</button>`}</div></article>`;
  });
  return `${heading('Maintenance approvals', 'Review the repair need, urgency and budget before work begins.')}<div class="tabbar">${tabs.map(([key, label]) => `<button data-tab="${key}" class="${tab === key ? 'active' : ''}">${label}</button>`).join('')}</div><section class="approval-focus"><div class="section-toolbar"><div><h2>${rows.length} maintenance request${rows.length === 1 ? '' : 's'} awaiting decision</h2><p class="sub">Approve only after checking the fault description and expected cost.</p></div>${filters()}</div><div class="approval-review-list">${cards.join('')}</div></section>`;
}

function showDecisionDialog({
  title,
  record,
  machine,
  status,
  amountLabel,
  initialValue,
  onSubmit,
}) {
  const reject = status === 'Rejected',
    dialog = document.createElement('dialog');
  dialog.className = 'approval-dialog';
  dialog.setAttribute('aria-label', title);
  dialog.innerHTML = `<form><div class="approval-dialog-head"><span class="approval-dialog-symbol ${reject ? 'reject' : ''}">${reject ? '×' : '✓'}</span><div><small>REVIEW REQUEST</small><h2>${esc(title)}</h2><p>${reject ? 'Explain why this request needs to be changed.' : 'Review the details and confirm your approval.'}</p></div><button type="button" class="approval-close" aria-label="Close">×</button></div><div class="approval-dialog-body"><div class="approval-request-summary"><strong>${esc(machine?.name || 'Site request')}</strong><p>${esc(record.issue || record.purpose || record.work_description || 'Equipment daily log')}</p><div><span>Requested by <b>${esc(record.requested_by_name || record.created_by_name || 'Team member')}</b></span><span>Date <b>${esc(date(record.request_date || record.log_date))}</b></span></div></div>${!reject && amountLabel ? `<label class="field">${esc(amountLabel)}<input name="approved_value" type="number" value="${esc(initialValue)}" min="${amountLabel.includes('litres') ? '0.01' : '0'}" step="0.01" required autofocus></label>` : ''}${reject ? '<label class="field">Reason for rejection<textarea name="reason" rows="4" maxlength="500" placeholder="Explain what needs to be corrected…" required autofocus></textarea></label>' : ''}<p class="form-error" role="alert"></p></div><div class="approval-dialog-footer"><button type="button" class="btn secondary approval-cancel">Cancel</button><button type="submit" class="btn ${reject ? 'approval-reject' : ''}">${reject ? 'Reject request' : 'Confirm approval'}</button></div></form>`;
  document.body.append(dialog);
  const form = dialog.querySelector('form'),
    dismiss = () => dialog.close();
  dialog.querySelector('.approval-close').onclick = dismiss;
  dialog.querySelector('.approval-cancel').onclick = dismiss;
  dialog.onclose = () => dialog.remove();
  dialog.showModal();
  form.onsubmit = async (event) => {
    event.preventDefault();
    const reason = form.elements.reason?.value.trim() || '',
      value = form.elements.approved_value?.value;
    if (reject && !reason) {
      form.querySelector('.form-error').textContent = 'Enter a reason for rejection.';
      return;
    }
    event.submitter.disabled = true;
    try {
      await onSubmit({ value: value == null ? null : Number(value), reason });
      dialog.close();
      await refresh();
      toast(reject ? 'Request rejected' : 'Request approved');
    } catch (error) {
      form.querySelector('.form-error').textContent = error.message;
      event.submitter.disabled = false;
    }
  };
}
document.addEventListener(
  'click',
  (event) => {
    const button = event.target.closest(
      '[data-maintenance-review],[data-fuel-review],[data-equipment-approval],[data-log-review]',
    );
    if (!button) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const maintenance = button.hasAttribute('data-maintenance-review'),
      fuel = button.hasAttribute('data-fuel-review'),
      [id, status] = String(
        button.dataset.maintenanceReview ||
          button.dataset.fuelReview ||
          button.dataset.equipmentApproval ||
          button.dataset.logReview,
      ).split(':');
    const record = (
      maintenance
        ? resourceData.equipment_maintenance_requests
        : fuel
          ? resourceData.equipment_fuel_requests
          : resourceData.equipment_logs
    )?.find((r) => r.id === id);
    if (!record) return toast('Request is no longer available. Refresh the page.');
    const machine = resourceData.equipment.find((e) => e.id === record.equipment_id);
    showDecisionDialog({
      title:
        (status === 'Rejected' ? 'Reject ' : 'Approve ') +
        (maintenance ? 'maintenance' : fuel ? 'fuel request' : 'equipment log'),
      record,
      machine,
      status,
      amountLabel: maintenance ? 'Approved budget (NPR)' : fuel ? 'Approved fuel (litres)' : null,
      initialValue: maintenance ? record.estimated_cost : record.requested_quantity,
      onSubmit: ({ value, reason }) =>
        api(
          'site-resources/' +
            (maintenance
              ? 'equipment-maintenance-requests'
              : fuel
                ? 'equipment-fuel-requests'
                : 'equipment-logs') +
            '/' +
            id,
          'PATCH',
          maintenance
            ? { status, approved_amount: value, rejection_reason: reason }
            : fuel
              ? { status, approved_quantity: value, rejection_reason: reason }
              : { approval_status: status, rejection_reason: reason },
        ),
    });
  },
  true,
);

const workspaceContentObserver = new MutationObserver(() => {
  selectSingleAssignments(document);
  prepareMobileTables(document);
});
workspaceContentObserver.observe(document.querySelector('#app'), {
  childList: true,
  subtree: true,
});
workspaceContentObserver.observe(document.querySelector('#modal-root'), {
  childList: true,
  subtree: true,
});

function expenseVerificationView(tabs, approvalCount) {
  return (
    heading(
      'Verify completed expenses',
      'Check the completed work, refill, and actual invoice before Accounts links a bill.',
    ) +
    '<div class="tabbar">' +
    tabs
      .map(
        ([key, label]) =>
          '<button data-tab="' +
          key +
          '" class="' +
          (tab === key ? 'active' : '') +
          '">' +
          label +
          ' <span>' +
          approvalCount(key) +
          '</span></button>',
      )
      .join('') +
    '</div>' +
    expenseReviewPanel({
      fuel: resourceData.equipment_fuel_requests || [],
      maintenance: resourceData.equipment_maintenance_requests || [],
      reviews: resourceData.equipment_expense_reviews || [],
      equipment: resourceData.equipment || [],
      projects: data.projects,
      can: uiCan,
      user: session.user,
      mode: 'operations',
    })
  );
}

window.addEventListener('popstate', async () => {
  const route = readNavigationRoute(location.hash);
  page = route.page;
  if (isProcurementPage(page)) procurementNavExpanded = true;
  projectDashboardState = route.project;
  search = history.state?.portfolioSearch || '';
  filter = history.state?.portfolioFilter || '';
  close();
  if (!session.user) return;
  try {
    await refresh();
  } catch (error) {
    toast(error.message);
  }
});

function collapseMobileSidebar() {
  if (!globalThis.matchMedia?.('(max-width:750px)').matches || sidebarCollapsed) return;
  sidebarCollapsed = true;
  localStorage.setItem('nirman-sidebar', 'collapsed');
  document.querySelector('.layout')?.classList.add('sidebar-collapsed');
  document.querySelector('#sidebar-toggle')?.setAttribute('aria-expanded', 'false');
}
document.addEventListener(
  'click',
  (event) => {
    const target = event.target;
    if (!target.closest('.notification-menu'))
      document.querySelectorAll('.notification-menu[open]').forEach((menu) => (menu.open = false));
    if (!target.closest('.account-menu'))
      document.querySelectorAll('.account-menu[open]').forEach((menu) => (menu.open = false));
    if (!target.closest('#workspace-sidebar,#sidebar-toggle')) collapseMobileSidebar();
  },
  true,
);
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  if (document.querySelector('dialog[open]')) return;
  if (document.querySelector('#modal-root .modal')) {
    close();
    return;
  }
  const notice = document.querySelector('.notification-menu[open]');
  if (notice) {
    notice.open = false;
    notice.querySelector('summary')?.focus();
    return;
  }
  const menu = document.querySelector('.account-menu[open]');
  if (menu) {
    menu.open = false;
    menu.querySelector('summary')?.focus();
  }
  collapseMobileSidebar();
});

function bindWorkerDetails() {
  document.querySelectorAll('[data-worker-detail]').forEach(
    (button) =>
      (button.onclick = () =>
        openWorkerDetail({
          id: button.dataset.workerDetail,
          records: labourData,
          projects: data.projects,
          can: uiCan,
          modal,
          toast,
          editWorker: (id) =>
            editWorkerProfile(
              {
                records: labourData,
                projects: data.projects,
                can: uiCan,
                modal,
                close,
                refresh,
                render,
                toast,
                api,
              },
              id,
            ),
        })),
  );
}

function attentionRequiredHtml(asItems = false) {
  const items = attentionItems.filter((i) => pageAllowed(i.target));
  if (asItems) return items;
  const age = (item) => {
    if (!item.created_at) return 'Submission time not recorded';
    const days = Math.max(
      0,
      Math.floor((Date.now() - new Date(item.created_at).getTime()) / 86400000),
    );
    return days === 0 ? 'Submitted today' : 'Waiting ' + days + ' day' + (days === 1 ? '' : 's');
  };
  return (
    '<section class="card attention-card"><div class="card-head"><div><h2>Attention required</h2><p>' +
    items.length +
    ' items in your permitted projects</p></div><button class="linkbutton" id="attention-refresh">Refresh records</button></div><div class="attention-list">' +
    (items
      .map(
        (i, index) =>
          '<button class="attention-item" data-attention-index="' +
          index +
          '"><span><strong>' +
          esc(i.title) +
          (i.review_required && i.reminder_stage !== 'pending'
            ? ' · ' + esc(i.reminder_label)
            : i.overdue && !i.deadline_label
              ? ' · Overdue'
              : '') +
          '</strong><small>' +
          esc(i.detail) +
          '</small>' +
          (i.deadline_label
            ? insuranceDeadlineMarkup(i)
            : '<small>' +
              esc(i.reviewer || 'Authorized reviewer') +
              ' · ' +
              esc(age(i)) +
              '</small>') +
          '</span><span aria-hidden="true">→</span></button>',
      )
      .join('') || '<p class="accounts-note">No exceptions found in these checks.</p>') +
    '</div></section>'
  );
}

function scheduleControlHtml(stages, model) {
  const start = today(),
    horizon = new Date(start + 'T12:00:00Z');
  horizon.setUTCDate(horizon.getUTCDate() + 13);
  const end = horizon.toISOString().slice(0, 10);
  const byId = new Map(stages.map((stage) => [stage.id, stage]));
  const predecessors = (stage) =>
    (stage.dependencies || []).map((id) => byId.get(id)).filter(Boolean);
  const waiting = (stage) => predecessors(stage).filter((p) => Number(p.progress) < 100);
  const unfinished = stages.filter((stage) => stage.displayProgress < 100);
  const blocked = unfinished.filter((stage) => stage.blocker_reason);
  const lookahead = unfinished.filter((stage) => date(stage.start_date) <= end);
  const visibleIds = new Set();
  for (const stage of lookahead) {
    for (let row = stage; row && !visibleIds.has(row.id); row = model.parentStage(row))
      visibleIds.add(row.id);
  }
  return `<section class="project-section schedule-lookahead"><h3>Schedule control · two-week look-ahead</h3>
    <p class="accounts-note">${start} to ${end} · Includes upcoming unfinished work and overdue carry-over.</p>
    <p class="accounts-note">A main stage has a share of the whole project. Its work packages divide 100% of that stage. Completion shows how much work is done.</p>
    <div class="project-metrics">
      <div class="project-metric"><small>Items to follow up</small><strong>${lookahead.length}</strong></div>
      <div class="project-metric"><small>Open blockers</small><strong>${blocked.length}</strong></div>
      <div class="project-metric"><small>Waiting for predecessors</small><strong>${unfinished.filter((stage) => waiting(stage).length).length}</strong></div>
    </div>
    <div class="table-wrap"><table class="schedule-hierarchy-table"><thead><tr><th>Stage or work package</th><th>Current plan</th><th>Original baseline / finish shift</th><th>Actual dates</th><th>Dependencies / readiness</th><th>Blocker / responsible person</th><th>Action</th></tr></thead><tbody>
      ${
        stages
          .filter((stage) => visibleIds.has(stage.id))
          .map((stage) => {
            const parent = model.parentStage(stage);
            const packageProgress = model.progressFor(stage);
            const deps = waiting(stage);
            const overlap = predecessors(stage).some(
              (p) => date(stage.start_date) < date(p.end_date),
            );
            const shift = Math.round(
              (Date.parse(date(stage.end_date)) -
                Date.parse(date(stage.baseline_end || stage.end_date))) /
                86400000,
            );
            const status = deps.length
              ? 'Waiting: ' + deps.map((p) => p.title).join(', ')
              : stage.blocker_reason
                ? 'Blocked'
                : stage.displayProgress >= 100
                  ? 'Completed'
                  : stage.displayProgress > 0 || stage.actual_start
                    ? 'In progress'
                    : 'Ready';
            const share = parent
              ? packageProgress?.weight == null
                ? 'Package share unassigned'
                : sharePercent(packageProgress.weight) +
                  (stage.depth === 1 &&
                  model.packageFor(stage)?.parent_code === model.packageFor(parent)?.code
                    ? ' of this stage'
                    : ' of its parent package')
              : stage.project_share == null
                ? 'Project share unassigned'
                : sharePercent(stage.project_share) + ' of the whole project';
            return `<tr class="${parent ? 'schedule-child-row' : 'schedule-main-row'}">
          <td class="schedule-item" style="--schedule-depth:${Math.min(stage.depth, 3)}">
            <small class="schedule-item-type">${parent ? 'Work package' : 'Main stage'}</small>
            <button type="button" class="report-link" data-stage-open="${esc(stage.id)}">${esc(stage.title)}</button>
            ${parent ? `<small>Under ${esc(parent.title)}</small>` : ''}
            <small class="schedule-scope">${share}</small>
            <small>${sharePercent(stage.displayProgress)} ${parent ? 'package' : 'stage'} complete</small>
          </td>
          <td>${date(stage.start_date)} → ${date(stage.end_date)}</td>
          <td>${date(stage.baseline_start || stage.start_date)} → ${date(stage.baseline_end || stage.end_date)}<br>${shift} days</td>
          <td>${date(stage.actual_start) || 'Not started'} → ${date(stage.actual_finish) || 'Not finished'}</td>
          <td>${esc(status)}${overlap ? '<small>Review plan: predecessor finishes after planned start.</small>' : ''}</td>
          <td>${esc(stage.blocker_reason || 'None')}${stage.blocker_reason ? `<br>${esc(stage.blocker_owner)} · Due ${date(stage.blocker_due)}${date(stage.blocker_due) < start ? ' · OVERDUE' : ''}` : ''}</td>
          <td><button type="button" class="linkbutton" data-stage-open="${esc(stage.id)}">Open ${parent ? 'package' : 'stage'} →</button></td>
        </tr>`;
          })
          .join('') ||
        '<tr><td colspan="7" class="empty">No unfinished work due in this window.</td></tr>'
      }
    </tbody></table></div>
    <details><summary>All project blockers · ${blocked.length}</summary>${blocked
      .map(
        (stage) =>
          `<p><b>${esc(stage.title)}</b><br>${esc(stage.blocker_reason)}<br>${esc(stage.blocker_owner)} · Due ${date(stage.blocker_due)}</p>`,
      )
      .join('')}</details></section>`;
}

function openQualityPanel(projectId = '') {
  return loadQuality({
    root: document.querySelector('#quality-host'),
    projectId,
    projects: data.projects,
    packages: workPackageData.packages,
    api,
    modal,
    close,
    toast,
    user: session.user,
    enhanceDataTables,
    csrf: session.csrf_token,
    company: branding.company_name,
    onUpdate: (records) => {
      qualityData = records;
    },
  });
}

function openSafetyPanel(projectId = '') {
  return loadSafety({
    root: document.querySelector('#safety-host'),
    projectId,
    projects: data.projects,
    packages: workPackageData.packages,
    api,
    modal,
    close,
    toast,
    user: session.user,
    enhanceDataTables,
    csrf: session.csrf_token,
    company: branding.company_name,
    onUpdate: (records) => {
      safetyData = records;
    },
  });
}
function stageSubmissionId() {
  const a = crypto.getRandomValues(new Uint8Array(16));
  a[6] = (a[6] & 15) | 64;
  a[8] = (a[8] & 63) | 128;
  const h = Array.from(a, (n) => n.toString(16).padStart(2, '0')).join('');
  return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join('-');
}
async function openStageDiscussion(id) {
  const m = timelineData.find((m) => m.id === id);
  if (m) openProjectWorkspace(m.project_id, 'Stage:' + id + ':Discussion');
}
async function openDailySiteReport(entry) {
  try {
    close();
    siteReportEntry = entry;
    await searchNavigate('Site report builder');
  } catch (error) {
    siteReportEntry = undefined;
    toast(error.message);
  }
}
function createStageReport(id) {
  const stage = timelineData.find((row) => row.id === id);
  if (stage)
    return openDailySiteReport({
      projectId: stage.project_id,
      stage: { id: stage.id, title: stage.title },
    });
}
const materialNotificationSections = {
  stock: 'stock',
  store: 'store',
  'stock-count': 'counts',
  'material-use': 'use',
  transfer: 'transfers',
};
const controlNotificationSections = {
  measurement: 'Measurements',
  client_certificate: 'Client IPC',
  variation: 'Variations',
  subcontract_claim: 'Subcontracts',
};
const notificationDetailButtons = {
  invoice: 'data-received-po-view',
  procurement: 'data-demand-detail',
  sourcing_award: 'data-sourcing-history',
  client_certificate: 'data-open-ipc',
  equipment: 'data-equipment-detail',
  'insurance-claim': 'data-claim-open',
  'site-report-verification': 'data-site-report',
  'site-report-approval': 'data-site-report',
  safety: 'data-safety-id',
  quality: 'data-quality-id',
  'lab-test': 'data-lab-id',
  correspondence: 'data-open',
  attendance: 'data-attendance-review',
  'site-advance-bill': 'data-site-review',
  'head-office-payment': 'data-expense-payment',
};
async function openNotification(item) {
  if (!item) return;
  try {
    if (!pageAllowed(item.target)) return toast('This item is no longer included in your access.');
    close();
    if (item.kind === 'stage') {
      page = 'Projects';
      projectDashboardState = { id: item.projectId, selected: 'Stage:' + item.id + ':Overview' };
      history.pushState(
        null,
        '',
        '#project/' +
          encodeURIComponent(item.projectId) +
          '?section=' +
          encodeURIComponent(projectDashboardState.selected),
      );
      collapseMobileSidebar();
      return await refresh();
    }
    page = item.target;
    projectDashboardState = null;
    search = '';
    filter = item.projectId || '';
    if (item.kind.startsWith('approval:')) tab = item.kind.split(':')[1];
    if (item.kind === 'report') tab = 'daily_reports';
    const materialSection = materialNotificationSections[item.kind];
    if (materialSection) selectMaterialSection(materialSection, filter);
    if (item.kind === 'quality' || item.kind === 'lab-test')
      selectQualitySection(item.kind === 'lab-test' ? 'laboratory' : 'inspections');
    if (item.kind === 'invoice') selectAccountSection('Received POs', filter);
    if (item.kind === 'finance-deadline') selectAccountSection('Treasury & Trade Finance', filter);
    if (item.target === 'Finance') {
      filter = '';
      registerPage.select('expenses', { record_id: item.id });
    }
    if (item.kind === 'attendance' || item.kind === 'payroll')
      selectLabourSection(item.kind === 'payroll' ? 'Payroll' : 'Attendance', filter, item.id);
    if (location.hash !== pageRoute(page)) history.pushState(null, '', pageRoute(page));
    collapseMobileSidebar();
    const generation = refreshGeneration + 1;
    await refresh();
    if (refreshGeneration !== generation || page !== item.target) return;
    if (item.kind === 'report') return await viewReport(item.id);
    if (item.kind === 'task') return await viewTask(item.id);

    const controlSection = controlNotificationSections[item.kind];
    if (controlSection) document.querySelector(`[data-controls-tab="${controlSection}"]`)?.click();
    const id = CSS.escape(
      ['equipment', 'finance-deadline'].includes(item.kind) ? item.id.split(':')[0] : item.id,
    );
    const attribute = notificationDetailButtons[item.kind];
    const button = attribute && document.querySelector(`[${attribute}="${id}"]`);
    if (button) {
      button.click();
      if (item.kind === 'equipment')
        document.querySelector('[data-equipment-tab="documents"]')?.click();
      return;
    }
    const marker = document.querySelector(`[data-record-id="${id}"]`);
    const record = marker?.closest('tr') || marker;
    if (!record) return toast('This record is no longer available in the current register.');
    record.closest('details')?.setAttribute('open', '');
    revealTableRow(record);
    record.scrollIntoView({ behavior: 'smooth', block: 'center' });
    record.classList.add('notification-highlight');
  } catch (error) {
    toast(error.message);
  }
}
function projectStageSummaryHtml(id) {
  const stages = timelineData.filter((m) => m.project_id === id),
    model = stagePackageModel(project(id), stages, workPackageData.packages),
    summaryStages = model.orderedStages(),
    asOf = today(),
    runningPackages = (stage) => {
      const group = model.packageFor(stage);
      return group
        ? model
            .descendants(group)
            .filter(
              ({ pkg, stage: child }) =>
                pkg.active !== false && child && workStageRunning(child, asOf),
            )
        : [];
    },
    unfinished = summaryStages.filter((m) => m.depth === 0 && Number(m.displayProgress) < 100),
    started = (m) =>
      Number(m.displayProgress) > 0 || workStageRunning(m, asOf) || runningPackages(m).length > 0,
    current = unfinished
      .filter(started)
      .sort((a, b) => date(a.end_date).localeCompare(date(b.end_date))),
    pending = unfinished
      .filter((m) => !started(m))
      .sort(
        (a, b) =>
          date(a.start_date).localeCompare(date(b.start_date)) || a.title.localeCompare(b.title),
      ),
    next = pending.filter((m) => date(m.start_date) === date(pending[0]?.start_date));
  const card = (m, isNext) => {
    const pkg = workPackageData.packages.find(
        (w) => w.id === m.cost_code_id && w.project_id === id,
      ),
      waiting = (m.dependencies || [])
        .map((key) => stages.find((s) => s.id === key))
        .filter((s) => !s || Number(s.progress) < 100),
      progress = Math.max(0, Math.min(100, Number(m.displayProgress) || 0)),
      status = m.blocker_reason
        ? 'Blocked'
        : waiting.length
          ? 'Waiting for predecessors'
          : isNext
            ? date(m.start_date) < asOf
              ? 'Planned start overdue'
              : date(m.start_date) === asOf
                ? 'Planned to start today'
                : 'Upcoming'
            : date(m.end_date) < asOf
              ? 'Target finish overdue'
              : 'In progress';
    const packages = runningPackages(m);
    return `<article class="stage-summary-item"><div class="stage-summary-row"><strong>${esc(m.title)}</strong><span class="badge">${esc(status)}</span></div>${pkg ? `<small>${esc(pkg.code)} · ${esc(pkg.name)}</small>` : ''}<div class="stage-summary-progress"><progress value="${progress}" max="100" aria-label="${esc(m.title)} completion">${progress}%</progress><b>${Number(progress.toFixed(1))}%</b></div><p>${isNext ? 'Planned start' : 'Started / planned start'}: <b>${date(isNext ? m.start_date : m.actual_start || m.start_date)}</b><br>Stage target finish: <b>${date(m.end_date)}</b>${m.target_working_days ? ' · ' + esc(m.target_working_days) + ' working days' : ''}</p>${waiting.length ? `<p class="stage-summary-warning">Waiting for: ${waiting.map((s) => esc(s?.title || 'Unresolved predecessor')).join(', ')}</p>` : ''}${m.blocker_reason ? `<p class="stage-summary-warning">${esc(m.blocker_reason)}${m.blocker_owner ? ' · ' + esc(m.blocker_owner) : ''}</p>` : ''}${packages.length ? `<p><strong>Running work packages</strong></p><ul>${packages.map(({ pkg, stage }) => `<li><button type="button" class="report-link" data-overview-stage="${esc(stage.id)}">${esc(pkg.name)}</button></li>`).join('')}</ul>` : ''}<button type="button" class="linkbutton" data-overview-stage="${esc(m.id)}">View stage →</button></article>`;
  };
  return `<section class="stage-summary"><div class="stage-summary-heading"><div><h3>Stage progress & next work</h3><p>Current recorded stage updates and planned starts · ${asOf}</p></div></div><div class="stage-summary-grid"><section class="card"><div class="card-head"><h3>Currently working · ${current.length}</h3></div><div class="stage-summary-scroll">${current.map((m) => card(m, false)).join('') || '<p class="stage-summary-empty">' + (stages.length ? 'No unfinished stage is marked as started. Update its progress or actual start in Timeline.' : 'No stages planned yet. Add work-package stages in Timeline.') + '</p>'}</div></section><section class="card"><div class="card-head"><h3>Next planned stage${next.length > 1 ? 's' : ''}</h3></div><div class="stage-summary-scroll">${next.map((m) => card(m, true)).join('') || '<p class="stage-summary-empty">' + (!stages.length ? 'No stages planned yet.' : unfinished.length ? 'No further unstarted stage is scheduled.' : 'All recorded stages are complete.') + '</p>'}</div></section></div><p class="accounts-note">Stage groups use the weighted completion of their work packages. Other stages use recorded milestone completion.</p></section>`;
}
function packageCompletionMessage(saved) {
  const next = saved.next_work_package;
  return next
    ? 'Work package completed. ' +
        (next.started ? 'Started ' : 'Next planned package is ') +
        next.title
    : 'Work package completed';
}
function updateStageCompletion(id) {
  const m = timelineData.find((stage) => stage.id === id);
  if (!m) return;
  const parent = stagePackageModel(
    project(m.project_id),
    timelineData,
    workPackageData.packages,
  ).parentStage(m);
  modal(
    `<form id="stage-progress-form"><div class="modal-header"><h2>Update completion · ${esc(m.title)}</h2><button type="button" data-close aria-label="Close">×</button></div><div class="form-grid"><label class="field wide">Stage completion (%)<input name="progress" type="number" min="0" max="100" step="0.01" value="${esc(m.progress)}" required></label><label class="field wide">Progress note (optional)<textarea name="note" maxlength="1000" rows="3"></textarea></label><p class="accounts-note wide">Enter measured completion from 0 to 100. Project progress recalculates from package shares. Your name, date and changes are recorded. ${parent ? 'At 100% this package is completed. If no other package is running, the next unblocked package due to start can start automatically.' : 'Completing a stage records its actual finish date.'}</p></div><p class="form-error" id="stage-progress-error" role="alert"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">Save completion</button></div></form>`,
  );
  $('#stage-progress-form').onsubmit = async (event) => {
    event.preventDefault();
    event.submitter.disabled = true;
    try {
      const saved = await api('timeline/' + id, 'PATCH', {
        ...Object.fromEntries(new FormData(event.target)),
        action: 'progress',
        version: m.version,
      });
      close();
      await refresh();
      if (parent && Number(saved.progress) === 100) {
        openProjectWorkspace(m.project_id, 'Stage:' + parent.id + ':Work packages');
        toast(packageCompletionMessage(saved));
      } else {
        returnToStage(m.project_id);
        toast('Stage completion updated');
      }
    } catch (error) {
      $('#stage-progress-error').textContent = error.message;
      event.submitter.disabled = false;
    }
  };
}
function startTimelineStage(id, section = 'Timeline') {
  const m = timelineData.find((m) => m.id === id);
  if (!m) return;
  const waiting = (m.dependencies || [])
    .map((key) => timelineData.find((stage) => stage.id === key))
    .filter((stage) => !stage || Number(stage.progress) < 100);
  modal(
    `<form id="start-stage-form"><div class="modal-header"><h2>Start ${esc(m.title)}</h2><button type="button" data-close>×</button></div><div class="form-grid"><p class="accounts-note wide">This records actual work starting without changing the planned dates, target working days or completion percentage.</p>${waiting.length ? `<p class="form-error wide">Complete predecessor stages first: ${waiting.map((stage) => (stage ? esc(stage.title) + ' (' + date(stage.start_date) + ' → ' + date(stage.end_date) + ')' : 'Missing predecessor')).join(', ')}</p>` : ''}${m.blocker_reason ? `<p class="form-error wide">Resolve the stage blocker first: ${esc(m.blocker_reason)}</p>` : ''}<label class="field">Actual start date<input name="actual_start" type="date" value="${today()}" max="${today()}" required></label><label class="field wide">Start note (optional)<textarea name="note" maxlength="1000" rows="3"></textarea></label></div><p class="form-error" id="start-stage-error" role="alert"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn" ${waiting.length || m.blocker_reason ? 'disabled' : ''}>Confirm start</button></div></form>`,
  );
  $('#start-stage-form').onsubmit = async (event) => {
    event.preventDefault();
    event.submitter.disabled = true;
    try {
      await api('timeline/' + id, 'PATCH', {
        ...Object.fromEntries(new FormData(event.target)),
        action: 'start',
        version: m.version,
      });
      close();
      await refresh();
      openProjectWorkspace(m.project_id, section);
      toast('Stage started. Update completion as work progresses.');
    } catch (error) {
      $('#start-stage-error').textContent = error.message;
      event.submitter.disabled = false;
    }
  };
}
function editPackageWeight(projectId, id, section) {
  const p = workPackageData.packages.find((p) => p.id === id && p.project_id === projectId);
  if (!p) return;
  modal(
    `<form id="package-weight-form"><div class="modal-header"><h2>Package share · ${esc(p.code)}</h2><button type="button" data-close>×</button></div><div class="form-grid"><p class="accounts-note wide">Leave blank for an automatic equal share of the remaining percentage. Four automatic packages share 25% each. With one manual share of 40%, three automatic packages share 20% each. Child-package shares apply within their parent.</p><label class="field">${p.parent_code ? 'Share within parent (%)' : 'Manual share (%)'} — optional<input name="progress_weight" type="number" min="0.001" max="100" step="0.001" value="${esc(p.progress_weight ?? '')}" placeholder="Automatic"></label><p class="accounts-note wide">This controls the package’s importance, not completed work. Update actual completion in its timeline stage. Adding packages or changing shares recalculates the project percentage.</p></div><p class="form-error" role="alert"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">Save share</button></div></form>`,
  );
  $('#package-weight-form').onsubmit = async (event) => {
    event.preventDefault();
    event.submitter.disabled = true;
    try {
      await api('project-controls/cost-codes/' + id, 'PATCH', {
        progress_weight: event.target.elements.progress_weight.value,
        version: p.weight_version || 0,
      });
      close();
      await refresh();
      openProjectWorkspace(projectId, section);
      toast('Project progress recalculated');
    } catch (error) {
      event.target.querySelector('.form-error').textContent = error.message;
      event.submitter.disabled = false;
    }
  };
}

function returnToStage(id) {
  openProjectWorkspace(
    id,
    projectDashboardState?.id === id && projectDashboardState.selected.startsWith('Stage:')
      ? projectDashboardState.selected
      : 'Timeline',
  );
}
function createStageExpense(id) {
  const m = timelineData.find((m) => m.id === id);
  if (!m) return;
  create('expenses');
  const form = $('#record-form');
  form.elements.project_id.value = m.project_id;
  form.elements.project_id.dispatchEvent(new Event('change'));
  if (![...form.elements.milestone_id.options].some((option) => option.value === id))
    form.elements.milestone_id.add(new Option(m.title, id));
  form.elements.milestone_id.value = id;
  form.elements.description.value = m.title + ' · ';
}

async function searchNavigate(target) {
  if (!pageAllowed(target)) throw Error('This record is no longer included in your access.');
  page = target;
  projectDashboardState = null;
  search = '';
  filter = '';
  history.pushState(null, '', pageRoute(page));
  collapseMobileSidebar();
  await refresh();
  if (page !== target) throw Error('Your access changed. Search again to refresh the results.');
}
async function openSearchRecord(item) {
  if (item.type === 'reports') return viewReport(item.id);
  if (item.type === 'tasks') return viewTask(item.id);
  if (item.type === 'projects') {
    await searchNavigate('Projects');
    return openProjectWorkspace(item.id);
  }
  if (item.type === 'documents') {
    await searchNavigate('Projects');
    pendingSearchDocument = { projectId: item.project_id, id: item.id };
    return openProjectWorkspace(item.project_id, 'Documents');
  }
  if (item.type === 'workers') {
    await searchNavigate('Labour & attendance');
    return openWorkerDetail({
      id: item.id,
      records: labourData,
      projects: data.projects,
      can: uiCan,
      modal,
      toast,
      editWorker: (id) =>
        editWorkerProfile(
          {
            records: labourData,
            projects: data.projects,
            can: uiCan,
            modal,
            close,
            refresh,
            render,
            toast,
            api,
          },
          id,
        ),
    });
  }
  if (item.type === 'bills') {
    await searchNavigate('Accounts');
    return openBillRecord(item.id);
  }
  if (item.type === 'equipment') {
    await searchNavigate('Equipment');
    return openEquipmentRecord(item.id);
  }
  if (item.type === 'expenses')
    return openNotification({
      id: item.id,
      projectId: item.project_id,
      target: 'Finance',
      kind: 'expense',
    });
  if (item.type === 'site-advances')
    return openNotification({
      id: item.id,
      projectId: item.project_id,
      target: 'Site advances',
      kind: 'site-advance-bill',
    });
  if (item.type === 'materials') {
    await searchNavigate('Materials');
    const material = resourceData.materials.find((material) => material.id === item.id);
    if (!material) throw Error('Material is unavailable.');
    modal(
      '<div class="modal-header"><h2>' +
        esc(material.name) +
        '</h2><button type="button" data-close aria-label="Close material">×</button></div><div class="detail-body"><p>' +
        esc(pname(material.project_id)) +
        '</p><p>Current stock: <strong>' +
        formatQuantity(material.stock) +
        ' ' +
        esc(material.unit) +
        '</strong><br>Minimum stock: ' +
        formatQuantity(material.minimum) +
        '<br>Store: ' +
        esc(material.store_location || 'Not recorded') +
        '<br>Specification: ' +
        esc(material.specification || 'Not recorded') +
        '</p></div><div class="modal-footer"><button class="btn" type="button" data-close>Close</button></div>',
    );
  }
}
document.addEventListener('keydown', (event) => {
  if (session.user && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    openWorkspaceSearch({
      api,
      projects: data.projects || [],
      modal,
      close,
      onOpen: openSearchRecord,
      toast,
    });
  }
});
let reminderPollBusy = false;
async function refreshAttention() {
  if (
    reminderPollBusy ||
    document.hidden ||
    !session.user ||
    document.querySelector('#modal-root .modal') ||
    document.querySelector('.notification-menu[open]')
  )
    return;
  reminderPollBusy = true;
  const account = session.user.id;
  try {
    const items = await api('attention');
    if (session.user?.id !== account) return;
    attentionItems = items;
    const menu = document.querySelector('.notification-menu');
    if (menu) {
      menu.outerHTML = notificationPanel(attentionRequiredHtml(true), readNotifications(account));
      bindNotifications({
        items: attentionRequiredHtml(true),
        userId: account,
        onOpen: openNotification,
        onRefresh: refresh,
      });
    }
    const count = items.filter(
      (item) => item.review_required && item.reminder_stage !== 'pending',
    ).length;
    const badge = document.querySelector('#approval-reminder-count');
    if (badge) {
      badge.textContent = String(count);
      badge.hidden = count === 0;
    }
    const card = document.querySelector('.attention-card');
    if (card) {
      card.outerHTML = attentionRequiredHtml();
      document
        .querySelectorAll('.attention-card [data-attention-index]')
        .forEach(
          (button) =>
            (button.onclick = () =>
              openNotification(attentionRequiredHtml(true)[Number(button.dataset.attentionIndex)])),
        );
      document
        .querySelector('#attention-refresh')
        ?.addEventListener('click', () => refresh().catch((error) => toast(error.message)));
    }
  } catch {
  } finally {
    reminderPollBusy = false;
  }
}
setInterval(refreshAttention, 60000);
