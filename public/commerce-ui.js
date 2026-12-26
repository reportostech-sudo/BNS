import { canReviewSubmission } from './review-access.js';
import {
  expenseFundingLabel,
  expensePaymentAction,
  expensePaymentStatus,
  openExpensePayment,
} from './expense-funding-ui.js';
import { expenseReviewPanel, bindExpenseReview } from './expense-review-ui.js?v=verified-expense1';
import { addPartyLookup, bindPartyPickers, partyPicker } from './party-picker.js';
import { formatAmount, formatNpr as money, formatQuantity } from './ui-utils.js';
const e = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const date = (v) => String(v || '').slice(0, 10),
  today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kathmandu' });
const validAccountDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
const validSavedDateRange = (range) =>
  Array.isArray(range) &&
  range.length === 2 &&
  range.every((day) => day === '' || validAccountDate(day));
let section = 'Overview',
  customerSelection = '',
  projectFilter = '',
  partyFilter = '',
  query = '',
  filtersOpen = false,
  accountsLayout = 'rows',
  accountFrom = '',
  accountTo = '',
  accountDatePreset = '',
  paymentView = 'all',
  savedAccountsViews = [],
  purchaseDueWindow = '',
  taxFrom = today().slice(0, 8) + '01',
  taxTo = today(),
  ledgerFrom = today().slice(0, 5) + '01-01',
  ledgerTo = today(),
  ledgerAccount = '',
  financialYear = null,
  bankFilter = '',
  bankSelection = '',
  navigationOwner,
  pendingSection = false,
  context,
  receiptPoll;
const sectionGroups = {
  Transactions: [
    'Purchases',
    'Sales',
    'Payments',
    'Day-to-day expenses',
    'Received POs',
    'Site receipts',
    'Fuel expenses',
    'Maintenance expenses',
    'Credit & debit notes',
  ],
  Contacts: ['Suppliers', 'Customers', 'Parties', 'Party ledger'],
  Banking: ['Bank accounts', 'Bank reconciliation', 'Cash & bank book', 'Treasury & Trade Finance'],
  Reports: [
    'Trial balance',
    'Financial statements',
    'Cash flow',
    'Tax & statutory reports',
    'TDS register',
  ],
  Accounting: [
    'Chart of accounts',
    'Journal vouchers',
    'General ledger',
    'Accounting periods',
    'Financial year',
    'Fixed assets',
  ],
};
const tabs = ['Overview', ...Object.values(sectionGroups).flat()];
const paymentViews = {
  all: 'All payments and receipts',
  'posted-outgoing': 'Posted outgoing payments',
  receipts: 'Posted customer receipts',
  'supplier-advances': 'Unused supplier advances',
};
const datedSections = ['Overview', 'Payments', 'Purchases', 'Sales', 'Suppliers', 'Parties'];
const sectionCreateActions = {
  Parties: ['Party', 'party', 'manage:parties'],
  Purchases: ['Purchase bill', 'purchase', 'create:bills'],
  Sales: ['Sales bill', 'sale', 'create:bills'],
  Payments: ['Payment / receipt', 'payment', 'create:payments'],
};
const purchaseDueWindows = {
  overdue: { label: 'Overdue' },
  week: { label: 'Due within 7 days', days: 7 },
  month: { label: 'Due within 30 days', days: 30 },
};
export function selectAccountSection(nextSection, projectId) {
  if (tabs.includes(nextSection)) {
    if (section !== nextSection) filtersOpen = false;
    section = nextSection;
    customerSelection = '';
    bankSelection = '';
    paymentView = 'all';
    purchaseDueWindow = '';
    pendingSection = true;
  }
  if (projectId !== undefined) {
    projectFilter = projectId;
    partyFilter = '';
    query = '';
  }
}
function rememberAccountsView(user, records) {
  if (!user?.id) return;
  const key = 'nirman-accounts-view:' + user.id;
  if (navigationOwner !== user.id) {
    filtersOpen = false;
    financialYear = null;
    let saved;
    try {
      saved = JSON.parse(localStorage.getItem(key) || 'null');
    } catch {
      saved = null;
    }
    savedAccountsViews = readSavedAccountsViews(user.id);
    accountsLayout = ['rows', 'cards'].includes(saved?.layout)
      ? saved.layout
      : globalThis.matchMedia?.('(max-width: 750px)').matches
        ? 'cards'
        : 'rows';
    accountFrom = validAccountDate(saved?.from) ? saved.from : '';
    accountTo = validAccountDate(saved?.to) ? saved.to : '';
    accountDatePreset = saved?.datePreset === 'this-month' ? 'this-month' : '';
    if (accountDatePreset) [accountFrom, accountTo] = currentMonthDates();
    if (accountFrom && accountTo && accountFrom > accountTo) accountFrom = accountTo = '';
    if (!pendingSection) {
      section = tabs.includes(saved?.section) ? saved.section : 'Overview';
      bankSelection = section === 'Bank accounts' ? saved?.bankId || '' : '';
      customerSelection = section === 'Customers' ? saved?.customerId || '' : '';
      paymentView =
        section === 'Payments'
          ? Object.hasOwn(paymentViews, saved?.paymentView)
            ? saved.paymentView
            : saved?.postedOutgoingOnly === true
              ? 'posted-outgoing'
              : 'all'
          : 'all';
      purchaseDueWindow =
        section === 'Purchases' && Object.hasOwn(purchaseDueWindows, saved?.purchaseDueWindow)
          ? saved.purchaseDueWindow
          : '';
      projectFilter = '';
      partyFilter = '';
      query = '';
    }
    navigationOwner = user.id;
  }
  pendingSection = false;
  if (bankSelection && !(records.bank_accounts || []).some((bank) => bank.id === bankSelection))
    bankSelection = '';
  if (
    customerSelection &&
    !records.parties.some((party) => party.id === customerSelection && party.type === 'Client')
  )
    customerSelection = '';
  try {
    localStorage.setItem(
      key,
      JSON.stringify({
        section,
        layout: accountsLayout,
        bankId: bankSelection,
        customerId: customerSelection,
        from: accountFrom,
        to: accountTo,
        datePreset: accountDatePreset,
        paymentView: section === 'Payments' ? paymentView : 'all',
        purchaseDueWindow: section === 'Purchases' ? purchaseDueWindow : '',
      }),
    );
  } catch {
    // The Accounts workspace also works when browser storage is unavailable.
  }
}
function readSavedAccountsViews(userId) {
  try {
    const views = JSON.parse(localStorage.getItem('nirman-accounts-saved-views:' + userId) || '[]');
    return Array.isArray(views)
      ? views.filter((view) => typeof view?.name === 'string' && tabs.includes(view.section))
      : [];
  } catch {
    return [];
  }
}
function saveAccountsViews(views) {
  try {
    localStorage.setItem('nirman-accounts-saved-views:' + context.user.id, JSON.stringify(views));
    savedAccountsViews = views;
    return true;
  } catch {
    context.toast('This browser could not save Accounts views.');
    return false;
  }
}
function currentMonthDates() {
  const day = today();
  return [day.slice(0, 8) + '01', day];
}
function openSavedAccountsView(view) {
  if (
    (view.projectId && !context.projects.some((row) => row.id === view.projectId)) ||
    [view.partyId, view.customerId].some(
      (id) => id && !context.records.parties.some((row) => row.id === id),
    ) ||
    [view.bankId, view.bankFilter].some(
      (id) => id && !(context.records.bank_accounts || []).some((row) => row.id === id),
    )
  ) {
    context.toast('A project, party, or bank account in this view is no longer available.');
    return false;
  }
  selectAccountSection(view.section, view.projectId || '');
  filtersOpen = false;
  partyFilter = view.partyId || '';
  query = typeof view.query === 'string' ? view.query : '';
  accountsLayout = view.layout === 'cards' ? 'cards' : 'rows';
  bankSelection = view.bankId || '';
  customerSelection = view.customerId || '';
  if (datedSections.includes(section)) {
    accountDatePreset = view.datePreset === 'this-month' ? 'this-month' : '';
    [accountFrom, accountTo] = accountDatePreset
      ? currentMonthDates()
      : [view.from, view.to].map((value) => (validAccountDate(value) ? value : ''));
  }
  if (section === 'Payments' && Object.hasOwn(paymentViews, view.paymentView))
    paymentView = view.paymentView;
  if (section === 'Purchases' && Object.hasOwn(purchaseDueWindows, view.purchaseDueWindow))
    purchaseDueWindow = view.purchaseDueWindow;
  if (validSavedDateRange(view.taxDates)) [taxFrom, taxTo] = view.taxDates;
  if (validSavedDateRange(view.ledgerDates)) {
    [ledgerFrom, ledgerTo] = view.ledgerDates;
    ledgerAccount = (context.records.ledger_accounts || []).some(
      (row) => row.id === view.ledgerAccount,
    )
      ? view.ledgerAccount
      : '';
  }
  if (section === 'Bank reconciliation') bankFilter = view.bankFilter || '';
  if (section === 'Financial year') {
    const year = view.financialYear;
    financialYear =
      /^[1-9]\d{3}$/.test(year?.bsYear) &&
      validAccountDate(year?.from) &&
      validAccountDate(year?.to) &&
      year.from < year.to
        ? year
        : null;
  }
  return true;
}
const badge = (s) => `<span class="badge ${e(s.replaceAll(' ', '-'))}">${e(s)}</span>`;
const addButton = (label, kind, permission) =>
  context.can(permission)
    ? `<button type="button" class="btn" data-account-add="${kind}">+ ${label}</button>`
    : '';
const partyName = (id) => context.records.parties.find((p) => p.id === id)?.name || 'Unknown party';
const projectName = (id) => context.projects.find((p) => p.id === id)?.name || 'Unknown project';
const visibleDrafts = () =>
  accountBills()
    .filter((bill) => bill.status === 'Draft')
    .sort((a, b) => date(b.bill_date).localeCompare(date(a.bill_date)));
function visible(rows) {
  return rows.filter(
    (r) =>
      (!projectFilter || r.project_id === projectFilter) &&
      (!partyFilter || r.party_id === partyFilter) &&
      (!query ||
        JSON.stringify({ ...r, party: partyName(r.party_id), project: projectName(r.project_id) })
          .toLowerCase()
          .includes(query.toLowerCase())),
  );
}
function withinAccountDates(value) {
  const day = date(value);
  return (
    (!accountFrom && !accountTo) ||
    Boolean(day && (!accountFrom || day >= accountFrom) && (!accountTo || day <= accountTo))
  );
}
const accountBills = () =>
  visible(context.records.bills).filter((bill) => withinAccountDates(bill.bill_date));
const accountPayments = () =>
  visible(context.records.payments).filter((payment) => withinAccountDates(payment.payment_date));
function table(headers, rows, { registerName, print = false } = {}) {
  const tableAttributes = print
    ? ''
    : registerName
      ? ` class="procurement-register-table" aria-label="${e(registerName)}" data-export-layout="register"`
      : ' class="accounts-register-table"';
  return `<div class="${registerName ? '' : 'card '}table-wrap"><table${tableAttributes}><thead><tr>${headers.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.length ? rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${headers.length}" class="empty">${registerName ? 'No matching records.' : 'No records to display.'}</td></tr>`}</tbody></table></div>`;
}
function outstanding(type) {
  return accountBills()
    .filter((b) => b.type === type && b.status === 'Posted')
    .reduce((s, b) => s + Number(b.outstanding), 0);
}
function postedOutgoingPayments() {
  return accountPayments().filter(
    (payment) => payment.direction === 'Paid' && payment.status === 'Posted',
  );
}
function visiblePayments() {
  if (paymentView === 'posted-outgoing') return postedOutgoingPayments();
  if (paymentView === 'receipts') {
    const customers = new Set(
      context.records.parties.filter((party) => party.type === 'Client').map((party) => party.id),
    );
    return accountPayments().filter(
      (payment) =>
        payment.direction === 'Received' &&
        payment.status === 'Posted' &&
        customers.has(payment.party_id),
    );
  }
  if (paymentView === 'supplier-advances') {
    const suppliers = new Set(
      context.records.parties.filter((party) => party.type === 'Supplier').map((party) => party.id),
    );
    return accountPayments().filter(
      (payment) => availableSupplierAdvance(payment) && suppliers.has(payment.party_id),
    );
  }
  return accountPayments();
}
function stat(label, value, sub, action = '') {
  const amount = money(value);
  const contents = `<span class="stat-label">${label}</span><span class="accounts-value">${amount}</span><span class="stat-foot">${sub}</span>`;
  const destination = action === 'paid' ? 'View posted outgoing payments' : 'View purchase bills';
  return action
    ? `<button class="stat account-stat-link" type="button" data-account-stat="${e(action)}" aria-label="${e(label)} ${e(amount)}. ${destination}">${contents}</button>`
    : `<div class="stat">${contents}</div>`;
}
function accountStats(overview = false) {
  if (!overview && ['receipts', 'supplier-advances'].includes(paymentView)) {
    const payments = visiblePayments();
    const unallocated = payments.reduce((sum, payment) => sum + Number(payment.unallocated), 0);
    return `<div class="stats accounts-stats accounts-balance-stats">${
      paymentView === 'receipts'
        ? stat(
            'Total received',
            payments.reduce((sum, payment) => sum + Number(payment.amount), 0),
            'Posted customer receipts',
          ) + stat('Unallocated received', unallocated, 'Receipts available to allocate to sales')
        : stat('Unallocated paid', unallocated, 'Available supplier advances')
    }</div>`;
  }
  const outgoing = postedOutgoingPayments();
  return `<div class="stats accounts-stats accounts-balance-stats">${overview ? stat('To pay', outstanding('Purchase'), 'Current balance on posted purchase bills') : ''}${stat(
    'Total paid',
    outgoing.reduce((sum, payment) => sum + Number(payment.amount), 0),
    'Posted outgoing payments, including advances',
    overview || paymentView === 'all' ? 'paid' : '',
  )}${overview ? stat('To receive', outstanding('Sale'), 'Current balance on posted sales bills') : ''}${stat(
    'Unallocated paid',
    outgoing.reduce((sum, payment) => sum + Number(payment.unallocated), 0),
    'Advances available to allocate to purchases',
  )}${
    overview || paymentView === 'all'
      ? stat(
          'Unallocated received',
          accountPayments()
            .filter((p) => p.direction === 'Received' && p.status === 'Posted')
            .reduce((s, p) => s + Number(p.unallocated), 0),
          'Receipts available to allocate to sales',
        )
      : ''
  }</div>`;
}
function accountsNavigation() {
  const option = (name) =>
    `<option value="${e(name)}" ${name === section ? 'selected' : ''}>${e(name)}</option>`;
  const queued = (context.records.received_po_queue || []).filter(
    (row) => row.stage !== 'Paid',
  ).length;
  const button = (name) =>
    `<button type="button" data-account-tab="${e(name)}"${name === section ? ' aria-current="page"' : ''}>${e(name)}${name === 'Received POs' ? ' · ' + queued : ''}</button>`;
  return `<label class="mobile-section-picker">Accounts section<select id="accounts-section-picker">${option('Overview')}${Object.entries(
    sectionGroups,
  )
    .map(
      ([label, sections]) =>
        `<optgroup label="${e(label)}">${sections.map(option).join('')}</optgroup>`,
    )
    .join(
      '',
    )}</select></label><nav class="account-tabs" id="accounts-navigation" aria-label="Accounts sections">
      ${button('Overview')}
      ${Object.entries(sectionGroups)
        .map(
          ([label, sections]) => `<details class="account-tab-group" name="accounts-navigation">
        <summary${sections.includes(section) ? ' class="active"' : ''}>${e(label)}</summary>
        <div class="account-tab-menu">${sections.map(button).join('')}</div>
      </details>`,
        )
        .join('')}
      ${section === 'Overview' ? '' : `<span class="account-current-section">${e(section)}</span>`}
    </nav>`;
}
function accountsToolbar(companyScope, filterParties, bankPage, customerDetailOpen) {
  const bankDetailOpen = bankPage && Boolean(bankSelection);
  const showSearch = !customerDetailOpen && !bankDetailOpen;
  const showParty = !bankPage && !customerDetailOpen;
  const showDates = datedSections.includes(section);
  const createAction = sectionCreateActions[section];
  const activeCount = [
    showSearch && query.trim(),
    !bankPage && projectFilter,
    showParty && partyFilter,
    showDates && (accountFrom || accountTo),
    section === 'Payments' && paymentView !== 'all',
    section === 'Purchases' && purchaseDueWindow,
  ].filter(Boolean).length;
  const filterButton = bankDetailOpen
    ? ''
    : `<button type="button" class="btn secondary accounts-filter-toggle" id="accounts-filter-toggle" aria-expanded="${filtersOpen}" aria-controls="accounts-filter-panel"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h16l-6 7v5l-4 2v-7z"/></svg>Filters${activeCount ? `<span aria-label="${activeCount} active">${activeCount}</span>` : ''}</button>`;
  const exportLabel = customerDetailOpen
    ? 'Export payment schedule'
    : bankDetailOpen
      ? 'Export transactions'
      : 'Export CSV';
  return `<div class="accounts-toolbar"><div class="accounts-filter-actions">${filterButton}${savedAccountsMenu()}${accountsLayoutControl()}</div><div class="accounts-filter-actions"><button type="button" class="btn secondary" id="accounts-export">${exportLabel}</button>${createAction ? addButton(...createAction) : ''}</div></div>${
    bankDetailOpen
      ? ''
      : `<div class="accounts-filter-panel" id="accounts-filter-panel"${filtersOpen ? '' : ' hidden'}>
    <div class="accounts-filters">
      ${showSearch ? `<input id="accounts-search" value="${e(query)}" placeholder="Search accounts…" aria-label="Search accounts">` : ''}
      ${bankPage ? '' : `<select id="accounts-project" aria-label="Accounts project filter"><option value="">${companyScope ? 'All sites &amp; Head Office' : 'All assigned projects'}</option>${context.projects.map((p) => `<option value="${p.id}" ${projectFilter === p.id ? 'selected' : ''}>${e(p.name)}</option>`).join('')}</select>`}
      ${showParty ? `<select id="accounts-party" aria-label="Accounts party filter"><option value="">All parties</option>${filterParties.map((p) => `<option value="${p.id}" ${partyFilter === p.id ? 'selected' : ''}>${e(p.name)}</option>`).join('')}</select>` : ''}
      ${section === 'Payments' ? paymentViewFilter() : ''}${section === 'Purchases' ? purchaseDueFilter() : ''}
    </div>${showDates ? accountsDateFilter() : ''}</div>`
  }`;
}
function savedAccountsMenu() {
  return `<details id="accounts-saved-views" class="accounts-saved-views">
    <summary class="btn secondary">Saved views</summary>
    <div class="accounts-saved-menu">
      ${savedAccountsViews.length ? `<ul>${savedAccountsViews.map((view, index) => `<li><button type="button" class="accounts-saved-choice" data-open-accounts-view="${index}">${e(view.name)}<small>${e(view.section)}</small></button><button type="button" class="linkbutton" data-remove-accounts-view="${index}" aria-label="Remove saved view ${e(view.name)}">Remove</button></li>`).join('')}</ul>` : ''}
      <form id="save-accounts-view"><label for="accounts-view-name">View name</label><input id="accounts-view-name" name="name" maxlength="60" required><button type="submit" class="btn">Save current view</button><p class="form-error" role="alert" hidden></p></form>
    </div>
  </details>`;
}
function accountsLayoutControl() {
  return `<div class="accounts-layout-control" role="group" aria-label="Accounts view">${[
    ['rows', 'Rows'],
    ['cards', 'Cards'],
  ]
    .map(
      ([layout, label]) =>
        `<button type="button" data-accounts-layout="${layout}" aria-pressed="${accountsLayout === layout}" aria-controls="accounts-records">${label}</button>`,
    )
    .join('')}</div>`;
}
function accountsDateFilter() {
  return `<form id="accounts-date-filter" class="accounting-period accounts-date-filter" aria-label="Accounts date range">
    <label>From date<input type="date" name="from" value="${e(accountFrom)}"></label>
    <label>Through date<input type="date" name="to" value="${e(accountTo)}"></label>
    <div class="accounts-date-actions">
      <button type="submit" class="btn secondary">Apply dates</button>
      <button type="button" class="btn secondary" id="accounts-this-month">This month</button>
      <button type="button" class="btn secondary" id="accounts-all-dates">All dates</button>
    </div>
    <p class="form-error" role="alert" hidden></p>
  </form>`;
}
function paymentViewFilter() {
  return `<label class="accounts-payment-filter">Payment view<select id="accounts-payment-view">
    ${Object.entries(paymentViews)
      .map(
        ([value, label]) =>
          `<option value="${value}"${value === paymentView ? ' selected' : ''}>${label}</option>`,
      )
      .join('')}
  </select></label>`;
}
function purchaseDueFilter() {
  return `<label class="accounts-payment-filter">Purchase bill due date<select id="accounts-purchase-due">
    <option value=""${purchaseDueWindow ? '' : ' selected'}>All purchase bills</option>
    ${Object.entries(purchaseDueWindows)
      .map(
        ([key, { label }]) =>
          `<option value="${key}"${key === purchaseDueWindow ? ' selected' : ''}>${label}</option>`,
      )
      .join('')}
  </select></label>`;
}
function duePurchaseBills(bills, window, day) {
  let through = day;
  if (window.days) {
    const end = new Date(day + 'T00:00:00Z');
    end.setUTCDate(end.getUTCDate() + window.days);
    through = date(end.toISOString());
  }
  return bills.filter((bill) => {
    const due = date(bill.due_date);
    return (
      bill.type === 'Purchase' &&
      bill.status === 'Posted' &&
      Number(bill.outstanding) > 0 &&
      Boolean(due) &&
      (window.days ? due >= day && due <= through : due < day)
    );
  });
}
function purchaseBills() {
  const bills = accountBills();
  return purchaseDueWindow
    ? duePurchaseBills(bills, purchaseDueWindows[purchaseDueWindow], today()).sort((a, b) =>
        date(a.due_date).localeCompare(date(b.due_date)),
      )
    : bills
        .filter((bill) => bill.type === 'Purchase')
        .sort((a, b) => date(b.bill_date).localeCompare(date(a.bill_date)));
}
function supplierPaymentSchedule(bills, day) {
  const cards = Object.entries(purchaseDueWindows).map(([key, window]) => {
    const due = duePurchaseBills(bills, window, day);
    return stat(
      window.label,
      due.reduce((total, bill) => total + Number(bill.outstanding), 0),
      `${due.length} ${due.length === 1 ? 'bill' : 'bills'}`,
      key,
    );
  });
  return `<section aria-labelledby="supplier-payments-title">
    <div class="section-toolbar"><div><h2 id="supplier-payments-title">Supplier payments due</h2>
      <p class="sub">Open balances on posted purchase bills. The 30-day total includes the next 7 days.</p>
    </div></div>
    <div class="stats accounts-stats accounts-balance-stats">${cards.join('')}</div>
  </section>`;
}
export function commerceView(ctx) {
  const companyScope = ctx.user?.role === 'director' || ctx.user?.head_office_accounts === true;
  if (companyScope) {
    const records = Object.fromEntries(
      Object.entries(ctx.records).map(([key, rows]) => [
        key,
        Array.isArray(rows)
          ? rows.map((row) =>
              row?.project_id === null ? { ...row, project_id: 'head-office' } : row,
            )
          : rows,
      ]),
    );
    ctx = {
      ...ctx,
      records,
      projects: [...ctx.projects, { id: 'head-office', name: 'Head Office' }],
    };
  } else if (projectFilter === 'head-office') {
    projectFilter = '';
  }
  context = ctx;
  if (!ctx.can('view:commerce'))
    return '<div class="summary-note">You do not have accounts access. Ask a director to assign the accounts permissions in Settings & access.</div>';
  rememberAccountsView(ctx.user, ctx.records);
  const recordsView = (html) =>
    `<div id="accounts-records" data-accounts-view="${accountsLayout}">${html}</div>`;
  if (section === 'Financial year')
    return `${accountsNavigation()}<div class="section-toolbar accounts-toolbar"><h1>Financial year</h1><div class="accounts-filter-actions">${savedAccountsMenu()}${accountsLayoutControl()}</div></div>${recordsView(financialYearView())}`;
  const bankPage = section === 'Bank accounts';
  const customerDetailOpen = section === 'Customers' && Boolean(customerSelection);
  const directoryType =
    section === 'Customers' ? 'Client' : section === 'Suppliers' ? 'Supplier' : '';
  const filterParties = directoryType
    ? ctx.records.parties.filter((party) => party.type === directoryType)
    : ctx.records.parties;
  if (directoryType && partyFilter && !filterParties.some((party) => party.id === partyFilter))
    partyFilter = '';
  return `${accountsNavigation()}${accountsToolbar(companyScope, filterParties, bankPage, customerDetailOpen)}${bankPage ? '' : receiptNotice()}${recordsView(content())}<p class="accounts-note">Payments here record money paid or received; they do not transfer money. Party contact details are shared with accounts users. ${companyScope ? 'Choose Head Office for office bills, payments, and journal entries.' : 'Bills, payments, and balances are restricted to assigned projects.'} Tax rates are entered per bill.</p>`;
}
function content() {
  if (section === 'Bank accounts') return bankAccountsView();
  if (section === 'Day-to-day expenses') return dayToDayExpensesView();
  if (section === 'Tax & statutory reports') return taxReportsView();
  if (section === 'Chart of accounts') return chartOfAccountsView();
  if (section === 'Journal vouchers') return journalVouchersView();
  if (section === 'General ledger') return generalLedgerView();
  if (section === 'Trial balance') return trialBalanceView();
  if (section === 'Financial statements') return financialStatementsView();
  if (section === 'Accounting periods') return accountingPeriodsView();
  if (section === 'TDS register') return tdsRegisterView();
  if (section === 'Treasury & Trade Finance') return treasuryView();
  if (section === 'Bank reconciliation') return bankReconciliationView();
  if (section === 'Fixed assets') return fixedAssetsView();
  if (section === 'Credit & debit notes') return adjustmentsView();
  if (section === 'Cash & bank book') return cashBankView();
  if (section === 'Cash flow') return cashFlowView();
  if (section === 'Received POs') return receivedPOView();
  if (section === 'Site receipts') return siteReceiptsView();
  if (section === 'Maintenance expenses') return reviewedExpensesView('maintenance');
  if (section === 'Fuel expenses') return reviewedExpensesView('fuel');
  if (section === 'Parties') return partiesView();
  if (section === 'Suppliers')
    return (
      `<div class="section-toolbar"><h2>Suppliers</h2>${addButton('Supplier', 'supplier', 'manage:parties')}</div>` +
      partiesView('Supplier')
    );
  if (section === 'Customers') return customersView();
  if (section === 'Purchases' || section === 'Sales')
    return billsView(section === 'Purchases' ? 'Purchase' : 'Sale');
  if (section === 'Payments') return accountStats() + paymentsView();
  if (section === 'Party ledger') return ledgerView();
  const bills = accountBills(),
    now = today();
  const overdue = bills
    .filter(
      (b) =>
        b.status === 'Posted' &&
        Number(b.outstanding) > 0 &&
        date(b.due_date) &&
        date(b.due_date) < now,
    )
    .sort((a, b) => date(a.due_date).localeCompare(date(b.due_date)));
  const drafts = visibleDrafts().length;
  return `${accountStats(true)}${supplierPaymentSchedule(bills, now)}<div class="section-toolbar"><h2>Overdue bills <span>${overdue.length} outstanding</span></h2>${drafts ? `<button type="button" class="btn secondary" id="open-draft-bills" aria-haspopup="dialog">${drafts} draft ${drafts === 1 ? 'bill' : 'bills'} awaiting review <span aria-hidden="true">→</span></button>` : ''}</div>${billTable(overdue)}<div class="section-toolbar" style="margin-top:24px"><h2>Recent transactions</h2></div>${table(
    ['Date', 'Transaction', 'Party', 'Project', 'Amount'],
    ledgerRows(true)
      .slice()
      .reverse()
      .slice(0, 8)
      .map((r) => [
        date(r.date),
        e(r.description),
        e(partyName(r.party_id)),
        e(projectName(r.project_id)),
        money(Math.abs(r.value)),
      ]),
  )}`;
}

const hasHeadOfficeAccounting = () =>
  context.user?.role === 'director' || context.user?.head_office_accounts === true;
const canRecordHeadOfficePayment = () =>
  hasHeadOfficeAccounting() && context.can('create:payments');

function dayToDayExpensesView() {
  if (!context.can('view:expenses'))
    return '<div class="summary-note">Expense-register access has not been assigned to this account.</div>';
  const expenses = visible(context.records.expenses || [])
      .slice()
      .sort((a, b) => date(b.expense_date).localeCompare(date(a.expense_date))),
    pending = expenses.filter((expense) => expense.status === 'Pending').length,
    approved = expenses
      .filter((expense) => expense.status === 'Approved')
      .reduce((sum, expense) => sum + Number(expense.amount), 0);
  return `<div class="section-toolbar"><div><h2>Day-to-day expense register</h2></div>${context.can('create:expenses') ? '<button type="button" class="btn" id="new-day-expense">+ Record expense</button>' : ''}</div><div class="stats accounts-stats">${stat('Approved expenses', approved, 'Approved register value')}${stat('Pending approval', pending, 'Require a different authorized reviewer')}</div>${table(
    [
      'Date / project',
      'Category / description',
      'Amount',
      'Submitted by',
      'Status / review',
      'Action',
    ],
    expenses.map((expense) => [
      `${date(expense.expense_date)}<small>${e(projectName(expense.project_id))}</small>`,
      `<strong>${e(expense.category)}</strong><small>${e(expense.description)}</small><small>${e(expenseFundingLabel(expense))}${expense.payment_recipient ? ' · Pay to ' + e(expense.payment_recipient) : ''}</small>`,
      money(expense.amount),
      e(expense.submitted_by_name || 'Recorded user'),
      `${badge(expense.status)}${expensePaymentStatus(expense)}${expense.reviewed_by_name ? `<small>${e(expense.reviewed_by_name)} · ${date(expense.reviewed_at)}</small>` : '<small>Awaiting review</small>'}${expense.review_note ? `<small>${e(expense.review_note)}</small>` : ''}`,
      expensePaymentAction(expense, canRecordHeadOfficePayment()) ||
        (expense.status === 'Pending' &&
        expense.funding_source !== 'site_advance' &&
        (expense.funding_source !== 'head_office' || hasHeadOfficeAccounting()) &&
        context.can('approve:expenses') &&
        canReviewSubmission(context.user, expense.submitted_by)
          ? `<div class="account-row-actions"><button class="linkbutton" data-day-expense-review="${e(expense.id)}:Approved">Approve</button><button class="linkbutton danger-link" data-day-expense-review="${e(expense.id)}:Rejected">Reject</button></div>`
          : '—'),
    ]),
  )}<p class="accounts-note">Approval confirms the expense request and evidence. It does not duplicate a supplier bill or payment. Reconcile invoice-backed costs through Purchase bills; record actual cash or bank movement through Payments.</p>`;
}

const accountName = (id) => {
  const account = (context.records.ledger_accounts || []).find((item) => item.id === id);
  return account ? account.code + ' · ' + account.name : 'Unknown account';
};
function accountingPeriodControl(account = false) {
  return `<div class="accounting-period"><label>From<input id="ledger-period-from" type="date" value="${ledgerFrom}"></label><label>To<input id="ledger-period-to" type="date" value="${ledgerTo}"></label>${account ? `<label>Ledger account<select id="ledger-account-filter"><option value="">All accounts</option>${(context.records.ledger_accounts || []).map((item) => `<option value="${e(item.id)}" ${ledgerAccount === item.id ? 'selected' : ''}>${e(item.code)} · ${e(item.name)}</option>`).join('')}</select></label>` : ''}</div>`;
}
function postedJournalLines() {
  const vouchers = new Map(
    (context.records.journal_vouchers || [])
      .filter(
        (voucher) =>
          voucher.status === 'Posted' &&
          date(voucher.voucher_date) >= ledgerFrom &&
          date(voucher.voucher_date) <= ledgerTo &&
          (!projectFilter || voucher.project_id === projectFilter),
      )
      .map((voucher) => [voucher.id, voucher]),
  );
  return (context.records.journal_lines || [])
    .filter(
      (line) =>
        vouchers.has(line.voucher_id) && (!ledgerAccount || line.account_id === ledgerAccount),
    )
    .map((line) => ({ ...line, voucher: vouchers.get(line.voucher_id) }))
    .sort(
      (a, b) =>
        date(a.voucher.voucher_date).localeCompare(date(b.voucher.voucher_date)) ||
        a.voucher.voucher_no.localeCompare(b.voucher.voucher_no),
    );
}
function chartOfAccountsView() {
  const accounts = [...(context.records.ledger_accounts || [])].sort((a, b) =>
    a.code.localeCompare(b.code),
  );
  return `<div class="section-toolbar"><div><h2>Chart of accounts</h2><p class="sub">Controlled account codes used by journal vouchers and financial reports.</p></div>${context.can('create:journals') ? '<button class="btn" id="new-ledger-account">+ Ledger account</button>' : ''}</div>${table(
    ['Code', 'Account', 'Type', 'Control account', 'Status'],
    accounts.map((account) => [
      `<strong>${e(account.code)}</strong>`,
      e(account.name),
      badge(account.type),
      e(
        account.system_key
          ? 'System · ' + account.system_key.replaceAll('_', ' ')
          : 'Manual account',
      ),
      account.active ? 'Active' : 'Inactive',
    ]),
  )}`;
}
function journalVouchersView() {
  const vouchers = [...(context.records.journal_vouchers || [])].sort((a, b) =>
      date(b.voucher_date).localeCompare(date(a.voucher_date)),
    ),
    billSources = new Set(
      vouchers
        .filter((voucher) => voucher.source_type === 'Bill')
        .map((voucher) => voucher.source_id),
    ),
    paymentSources = new Set(
      vouchers
        .filter((voucher) => voucher.source_type === 'Payment')
        .map((voucher) => voucher.source_id),
    ),
    legacy = [
      ...(context.records.bills || []).filter(
        (bill) => bill.status === 'Posted' && !billSources.has(bill.id),
      ),
      ...(context.records.payments || []).filter(
        (payment) => payment.status === 'Posted' && !paymentSources.has(payment.id),
      ),
    ].length;
  return `<div class="section-toolbar"><div><h2>Journal vouchers</h2><p class="sub">Draft, independently post and preserve balanced accounting entries.</p></div>${context.can('create:journals') ? '<button class="btn" id="new-journal">+ Journal voucher</button>' : ''}</div>${legacy ? `<p class="summary-note" role="alert"><b>${legacy} historical bill/payment record${legacy === 1 ? '' : 's'} predate automatic ledger posting.</b> Enter an audited opening or migration journal before relying on final balances.</p>` : ''}${table(
    ['Voucher / date', 'Project', 'Description', 'Debit / credit', 'Status', 'Audit / action'],
    vouchers.map((voucher) => {
      const lines = (context.records.journal_lines || []).filter(
          (line) => line.voucher_id === voucher.id,
        ),
        debit = lines.reduce((sum, line) => sum + Number(line.debit), 0),
        credit = lines.reduce((sum, line) => sum + Number(line.credit), 0);
      return [
        `<strong>${e(voucher.voucher_no)}</strong><small>${date(voucher.voucher_date)} · ${e(voucher.source_type)}</small>`,
        e(projectName(voucher.project_id)),
        `${e(voucher.description)}<details><summary>${lines.length} accounting lines</summary>${lines.map((line) => `${e(accountName(line.account_id))} · Dr ${money(line.debit)} · Cr ${money(line.credit)}`).join('<br>')}</details>`,
        `${money(debit)}<small>Credit ${money(credit)}</small>`,
        badge(voucher.status),
        `<small>Prepared by ${e(voucher.created_by_name)}</small>${voucher.posted_by_name ? `<small>Posted by ${e(voucher.posted_by_name)}</small>` : ''}${voucher.void_reason ? `<small>${e(voucher.void_reason)}</small>` : ''}<div class="account-row-actions">${voucher.status === 'Draft' && canReviewSubmission(context.user, voucher.created_by) && context.can('post:journals') ? `<button class="linkbutton" data-journal-action="${voucher.id}:Posted">Post</button>` : ''}${voucher.status === 'Posted' && context.can('post:journals') ? `<button class="linkbutton danger-link" data-journal-action="${voucher.id}:Voided">Void</button>` : ''}</div>`,
      ];
    }),
  )}`;
}
function generalLedgerView() {
  const lines = postedJournalLines();
  let balance = 0;
  return `${accountingPeriodControl(true)}${table(
    ['Date / voucher', 'Account', 'Project / description', 'Debit', 'Credit', 'Running net'],
    lines.map((line) => {
      balance += Number(line.debit) - Number(line.credit);
      return [
        `${date(line.voucher.voucher_date)}<small>${e(line.voucher.voucher_no)}</small>`,
        e(accountName(line.account_id)),
        `${e(projectName(line.voucher.project_id))}<small>${e(line.memo || line.voucher.description)}</small>`,
        Number(line.debit) ? money(line.debit) : '—',
        Number(line.credit) ? money(line.credit) : '—',
        money(balance),
      ];
    }),
  )}`;
}
function trialBalanceView() {
  const lines = postedJournalLines(),
    rows = (context.records.ledger_accounts || [])
      .map((account) => {
        const accountLines = lines.filter((line) => line.account_id === account.id),
          debit = accountLines.reduce((sum, line) => sum + Number(line.debit), 0),
          credit = accountLines.reduce((sum, line) => sum + Number(line.credit), 0),
          net = debit - credit;
        return { account, debit, credit, net };
      })
      .filter((row) => row.debit || row.credit),
    totalDebit = rows.reduce((sum, row) => sum + row.debit, 0),
    totalCredit = rows.reduce((sum, row) => sum + row.credit, 0);
  return `${accountingPeriodControl()}<div class="summary-note"><b>${Math.abs(totalDebit - totalCredit) < 0.005 ? 'Balanced' : 'Out of balance'}</b> · Total debit ${money(totalDebit)} · Total credit ${money(totalCredit)}</div>${table(
    [
      'Code / account',
      'Type',
      'Debit movement',
      'Credit movement',
      'Debit balance',
      'Credit balance',
    ],
    rows.map((row) => [
      `<strong>${e(row.account.code)}</strong><small>${e(row.account.name)}</small>`,
      e(row.account.type),
      money(row.debit),
      money(row.credit),
      row.net > 0 ? money(row.net) : '—',
      row.net < 0 ? money(-row.net) : '—',
    ]),
  )}`;
}
function financialStatementsView() {
  const lines = postedJournalLines(),
    balances = (context.records.ledger_accounts || []).map((account) => {
      const accountLines = lines.filter((line) => line.account_id === account.id),
        debit = accountLines.reduce((sum, line) => sum + Number(line.debit), 0),
        credit = accountLines.reduce((sum, line) => sum + Number(line.credit), 0);
      return { account, debit, credit, balance: debit - credit };
    }),
    income = balances
      .filter((row) => row.account.type === 'Income')
      .reduce((sum, row) => sum + row.credit - row.debit, 0),
    expenses = balances
      .filter((row) => row.account.type === 'Expense')
      .reduce((sum, row) => sum + row.debit - row.credit, 0),
    profit = income - expenses,
    assets = balances.filter((row) => row.account.type === 'Asset'),
    liabilities = balances.filter((row) => row.account.type === 'Liability'),
    equity = balances.filter((row) => row.account.type === 'Equity'),
    assetTotal = assets.reduce((sum, row) => sum + row.balance, 0),
    liabilityTotal = liabilities.reduce((sum, row) => sum + row.credit - row.debit, 0),
    equityTotal = equity.reduce((sum, row) => sum + row.credit - row.debit, 0) + profit;
  return `${accountingPeriodControl()}<div class="stats accounts-stats">${stat('Ledger income', income, 'Posted income-account credits less debits')}${stat('Ledger expenses', expenses, 'Posted expense-account debits less credits')}${stat(profit >= 0 ? 'Net profit' : 'Net loss', Math.abs(profit), 'For the selected ledger period')}${stat('Balance-sheet difference', Math.abs(assetTotal - liabilityTotal - equityTotal), 'Should be zero after opening balances')}</div><div class="accounts-overview"><section><div class="section-toolbar"><h2>Profit and loss</h2></div>${table(
    ['Account', 'Amount'],
    balances
      .filter((row) => ['Income', 'Expense'].includes(row.account.type) && row.balance)
      .map((row) => [
        e(row.account.code + ' · ' + row.account.name),
        money(row.account.type === 'Income' ? row.credit - row.debit : row.debit - row.credit),
      ]),
  )}</section><section><div class="section-toolbar"><h2>Balance sheet</h2></div>${table(
    ['Account', 'Amount'],
    [
      ...assets.filter((row) => row.balance).map((row) => [row.account, row.balance]),
      ...liabilities
        .filter((row) => row.balance)
        .map((row) => [row.account, row.credit - row.debit]),
      ...equity.filter((row) => row.balance).map((row) => [row.account, row.credit - row.debit]),
    ].map(([account, value]) => [
      e(account.code + ' · ' + account.name + ' · ' + account.type),
      money(value),
    ]),
  )}</section></div><p class="accounts-note">Management statements from posted journals only. Enter and approve opening balances, depreciation, accruals, inventory adjustments and year-end tax journals before finalization.</p>`;
}
function financialYearView() {
  const { bsYear = '', from = '', to = '' } = financialYear || {};
  const scope =
    context.user?.role === 'director'
      ? 'All sites and Head Office'
      : hasHeadOfficeAccounting()
        ? 'Assigned projects and Head Office'
        : 'Assigned projects';
  return `<p class="sub">Review year-end balances and see what would carry into the next year. ${scope}.</p>
    <form id="financial-year-form" class="accounting-period financial-year-form" aria-label="Financial year dates" aria-describedby="financial-year-date-help">
      <p class="accounts-note" id="financial-year-date-help">Enter the AD dates for Shrawan 1 and the last day of Ashad from your approved calendar.</p>
      <label>Starting BS year<input name="bsYear" inputmode="numeric" pattern="[1-9][0-9]{3}" maxlength="4" placeholder="e.g. 2083" value="${e(bsYear)}" required></label>
      <label>Start date (AD)<input name="from" type="date" value="${e(from)}" required></label>
      <label>Closing date (AD)<input name="to" type="date" max="9999-12-30" value="${e(to)}" required></label>
      <button type="submit" class="btn">Preview year</button>
      <p class="form-error" role="alert" hidden></p>
    </form>${financialYear ? financialYearPreview(financialYear) : ''}`;
}

function financialYearPreview({ bsYear, from, to }) {
  const records = context.records;
  const throughCutoff = (value) => Boolean(date(value) && date(value) <= to);
  const vouchers = (records.journal_vouchers || []).filter((row) =>
    throughCutoff(row.voucher_date),
  );
  const posted = new Map(
    vouchers.filter((row) => row.status === 'Posted').map((row) => [row.id, row]),
  );
  const accounts = new Map((records.ledger_accounts || []).map((account) => [account.id, account]));
  const balances = new Map();
  const postedWithLines = new Set();
  let periodResult = 0;
  let periodLineCount = 0;
  for (const line of records.journal_lines || []) {
    const voucher = posted.get(line.voucher_id);
    if (!voucher) continue;
    postedWithLines.add(voucher.id);
    const net = Math.round(Number(line.debit) * 100) - Math.round(Number(line.credit) * 100);
    balances.set(line.account_id, (balances.get(line.account_id) || 0) + net);
    if (date(voucher.voucher_date) >= from) {
      periodLineCount++;
      if (['Income', 'Expense'].includes(accounts.get(line.account_id)?.type)) periodResult -= net;
    }
  }
  const rows = Array.from(balances, ([id, closing]) => ({
    account: accounts.get(id),
    closing,
  }))
    .filter((row) => row.closing)
    .sort((a, b) => (a.account?.code || '').localeCompare(b.account?.code || ''));
  const isTemporary = (row) => ['Income', 'Expense'].includes(row.account?.type);
  const missingAccounts = [...balances.keys()].some((id) => !accounts.has(id));
  const difference = rows.reduce((sum, row) => sum + row.closing, 0);
  const residualResult = rows.filter(isTemporary).reduce((sum, row) => sum + row.closing, 0);
  const drafts = [
    ...vouchers
      .filter((row) => row.status === 'Draft')
      .map((row) => [row.voucher_no, row.voucher_date, row.project_id, 'Journal']),
    ...records.bills
      .filter((row) => row.status === 'Draft' && throughCutoff(row.bill_date))
      .map((row) => [row.number, row.bill_date, row.project_id, row.type + ' bill']),
    ...(records.accounting_adjustments || [])
      .filter((row) => row.status === 'Draft' && throughCutoff(row.note_date))
      .map((row) => [row.note_number, row.note_date, row.project_id, 'Credit / debit note']),
  ].sort((a, b) => date(a[1]).localeCompare(date(b[1])));
  const balanceLabel = (value) =>
    value ? `${money(Math.abs(value) / 100)} ${value > 0 ? 'Dr' : 'Cr'}` : '—';
  const missingLines = postedWithLines.size !== posted.size;
  const trialBalanceCheck = !posted.size
    ? 'No posted journals through the closing date'
    : missingLines
      ? 'Some posted vouchers have no ledger lines'
      : difference
        ? `Out of balance by ${money(Math.abs(difference) / 100)}`
        : missingAccounts
          ? 'Review missing ledger accounts'
          : 'Debits and credits balance';
  const canPreview = posted.size && !missingLines && !difference && !missingAccounts;
  const openingRows = rows.map((row) => [
    row.account
      ? `<strong>${e(row.account.code)} · ${e(row.account.name)}</strong><small>${e(row.account.type)}</small>`
      : 'Unknown ledger account',
    balanceLabel(row.closing),
    canPreview ? balanceLabel(isTemporary(row) ? 0 : row.closing) : '—',
  ]);
  if (canPreview && residualResult)
    openingRows.push([
      '<strong>Unclosed result for equity review</strong>',
      '—',
      balanceLabel(residualResult),
    ]);
  const nextYear = Number(bsYear) + 1;
  const openingDate = new Date(Date.parse(to) + 86400000).toISOString().slice(0, 10);
  return `<section class="financial-year-section" aria-labelledby="year-closing-title">
    <div class="section-toolbar"><div><h2 id="year-closing-title" tabindex="-1">FY ${e(bsYear)}/${String(nextYear).slice(-2)} closing checklist</h2>
    <p class="sub">Shrawan 1, ${e(bsYear)} to end of Ashad, ${nextYear} BS · ${e(from)} to ${e(to)} AD</p></div></div>
    <ul class="financial-year-checks">
      <li><strong>Posted trial balance through closing date</strong><span>${trialBalanceCheck}${canPreview && !periodLineCount ? ' · No posted journal lines in this financial year' : ''}</span></li>
      <li><strong>Draft records through closing date</strong>${drafts.length ? `<details><summary>${drafts.length} ${drafts.length === 1 ? 'draft needs' : 'drafts need'} review</summary><ul>${drafts.map(([number, day, project, type]) => `<li>${e(type)} ${e(number)} · ${e(date(day))} · ${e(projectName(project))}</li>`).join('')}</ul></details>` : '<span>No drafts found</span>'}</li>
      <li><strong>Cash, bank and party balances</strong><span>Manually reconcile statements, receivables, payables and advances at the cutoff.</span></li>
      <li><strong>Inventory, assets and year-end adjustments</strong><span>Manually review stock, depreciation, project retentions and tax adjustments.</span></li>
    </ul>
  </section>
  <section class="financial-year-section" aria-labelledby="year-opening-title">
    <div class="section-toolbar"><div><h2 id="year-opening-title">Opening balance preview</h2>
    <p class="sub">Shrawan 1, ${nextYear} BS · ${openingDate} AD. Based on current posted journals through the closing date.</p></div></div>
    ${canPreview && periodLineCount ? `<p class="summary-note">${periodResult < 0 ? 'Net loss' : 'Net result'} for this financial year · <strong>${money(Math.abs(periodResult) / 100)}</strong></p>` : ''}
    ${rows.length ? table(['Ledger account', 'Closing balance', 'Proposed opening'], openingRows) : '<p class="summary-note">No nonzero ledger balances through the closing date.</p>'}
    ${rows.length && !canPreview ? '<p class="accounts-note">Resolve the trial balance check before using proposed opening amounts.</p>' : ''}
    ${canPreview && residualResult ? '<p class="accounts-note">The equity review line combines income and expense balances still open at the cutoff, including any from prior years. The accountant must confirm the treatment.</p>' : ''}
  </section>`;
}

function accountingPeriodsView() {
  const periods = [...(context.records.accounting_periods || [])].sort((a, b) =>
    date(b.period_from).localeCompare(date(a.period_from)),
  );
  return `<div class="section-toolbar"><div><h2>Accounting periods</h2><p class="sub">Close reviewed periods to stop back-dated bills, payments, journals and TDS entries.</p></div>${context.can('manage:accounting_periods') ? '<button class="btn" id="new-accounting-period">+ Accounting period</button>' : ''}</div>${table(
    ['Period', 'Dates', 'Status', 'Closed by / note', 'Action'],
    periods.map((period) => [
      `<strong>${e(period.name)}</strong>`,
      `${date(period.period_from)} → ${date(period.period_to)}`,
      badge(period.status),
      period.closed_by_name
        ? `${e(period.closed_by_name)}<small>${e(period.close_note)}</small>`
        : 'Not closed',
      context.can('manage:accounting_periods')
        ? `<button class="linkbutton ${period.status === 'Closed' ? '' : 'danger-link'}" data-period-action="${period.id}:${period.status === 'Open' ? 'Closed' : 'Open'}">${period.status === 'Open' ? 'Close period' : 'Reopen'}</button>`
        : '—',
    ]),
  )}`;
}
function tdsRegisterView() {
  const entries = (context.records.tds_entries || [])
      .filter(
        (entry) =>
          date(entry.transaction_date) >= ledgerFrom &&
          date(entry.transaction_date) <= ledgerTo &&
          (!projectFilter || entry.project_id === projectFilter),
      )
      .sort((a, b) => date(b.transaction_date).localeCompare(date(a.transaction_date))),
    pending = entries
      .filter((entry) => entry.status === 'Pending')
      .reduce((sum, entry) => sum + Number(entry.tax_amount), 0),
    deposited = entries
      .filter((entry) => entry.status === 'Deposited')
      .reduce((sum, entry) => sum + Number(entry.tax_amount), 0);
  return `${accountingPeriodControl()}<div class="section-toolbar"><div><h2>TDS and e-TDS register</h2><p class="sub">Deductions, deposits, submission numbers and transaction references.</p></div>${context.can('manage:tds') ? '<button class="btn" id="new-tds-entry">+ TDS deduction</button>' : ''}</div><div class="stats accounts-stats">${stat('Pending deposit', pending, 'Deducted but deposit voucher not recorded')}${stat('Deposited / unfiled', deposited, 'Deposit recorded; e-TDS reference pending')}</div>${table(
    [
      'Date / reference',
      'Withholdee / project',
      'Category / gross',
      'Rate / TDS',
      'Status / references',
      'Action',
    ],
    entries.map((entry) => [
      `${date(entry.transaction_date)}<small>${e(entry.reference)}</small>`,
      `<strong>${e(partyName(entry.party_id))}</strong><small>${e(projectName(entry.project_id))}</small>`,
      `${e(entry.category)}<small>Gross ${money(entry.gross_amount)}</small>`,
      `${e(entry.rate)}%<small>${money(entry.tax_amount)}</small>`,
      `${badge(entry.status)}${entry.voucher_no ? `<small>Voucher ${e(entry.voucher_no)} · ${date(entry.voucher_date)}</small>` : ''}${entry.submission_no ? `<small>Submission ${e(entry.submission_no)} · Transaction ${e(entry.transaction_no)}</small>` : ''}`,
      entry.status === 'Pending' && context.can('manage:tds')
        ? `<button class="linkbutton" data-tds-action="${entry.id}:Deposited">Record deposit</button>`
        : entry.status === 'Deposited' && context.can('manage:tds')
          ? `<button class="linkbutton" data-tds-action="${entry.id}:Filed">Record e-TDS filing</button>`
          : '—',
    ]),
  )}`;
}
const companyBanking = () =>
  context.can('reconcile:bank') &&
  (context.user?.role === 'director' || context.user?.head_office_accounts === true);
const bankAccounts = () => context.records.bank_accounts || [];
const bankLabel = (bank) => `${bank.bank_name} · ${bank.nickname} · ••••${bank.last_four}`;
const bankNameFor = (id) => {
  const bank = bankAccounts().find((item) => item.id === id);
  return bank ? bankLabel(bank) : 'Unassigned bank account';
};
const bankOptions = () => bankAccounts().map((bank) => [bank.id, bankLabel(bank)]);
const bankPicker = () =>
  select(
    'bank_account_id',
    'Bank account',
    [['', 'Choose an account'], ...bankOptions()],
    section === 'Bank accounts' ? bankSelection : bankFilter,
  );
const matchingBankAccounts = () =>
  bankAccounts().filter((bank) =>
    [
      bank.bank_name,
      bank.branch,
      bank.nickname,
      bank.last_four,
      accountName(bank.ledger_account_id),
    ]
      .join(' ')
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
function bankDirectory(rows) {
  if (!rows.length) {
    return `<p class="summary-note">${
      bankAccounts().length
        ? 'No bank accounts match your search.'
        : companyBanking()
          ? 'Add your first bank account to start recording bank transactions.'
          : 'No bank accounts have been added. A director or Head Office accountant can add one.'
    }</p>`;
  }
  return table(
    ['Bank / branch', 'Account', 'Ledger', 'Currency'],
    rows.map((bank) => [
      `${e(bank.bank_name)}<small>${e(bank.branch)}</small>`,
      `<button type="button" class="linkbutton" data-bank-account="${e(bank.id)}">${e(bank.nickname)} · ••••${e(bank.last_four)}</button>`,
      e(accountName(bank.ledger_account_id)),
      'NPR',
    ]),
  );
}
function bankAccountsView() {
  const bank = bankAccounts().find((row) => row.id === bankSelection);
  if (!bank) {
    return `<div class="section-toolbar"><h2>Bank accounts</h2><div class="actions">
      ${companyBanking() ? '<button type="button" class="btn" id="new-bank-account">+ Bank account</button>' : ''}
      ${companyBanking() && context.can('create:journals') && bankAccounts().length >= 2 ? '<button class="btn secondary" id="new-bank-transfer">Record bank transfer</button>' : ''}
      </div></div>${bankDirectory(matchingBankAccounts())}`;
  }
  const book = bankBook(new Set([bank.ledger_account_id]));
  const lastReconciliation = (context.records.bank_reconciliations || [])
    .filter((row) => row.bank_account_id === bank.id && row.reviewed_at && !row.reopened_at)
    .sort((a, b) => date(b.period_to).localeCompare(date(a.period_to)))[0];
  const instruments = (context.records.finance_instruments || []).filter(
    (row) => row.bank_name.trim().toLowerCase() === bank.bank_name.trim().toLowerCase(),
  );
  const documents = context.records.finance_documents || [];
  return `<div class="section-toolbar"><div><button type="button" class="linkbutton" data-bank-directory>All bank accounts</button>
    <h2>${e(bank.nickname)} · ••••${e(bank.last_four)}</h2>
    <p class="sub">${e(bank.bank_name)}${bank.branch ? ' · ' + e(bank.branch) : ''} · NPR · ${e(accountName(bank.ledger_account_id))}</p></div>
    <div class="actions">${companyBanking() ? '<button type="button" class="btn secondary" id="bank-account-number">Account number</button>' : ''}
    <button type="button" class="btn secondary" id="bank-view-all-dates">All dates</button></div></div>
    ${accountingPeriodControl()}
    <div class="stats accounts-stats">
      ${stat(companyBanking() ? 'Book balance' : 'Book balance for accessible projects', (book.balances.get(bank.ledger_account_id) || 0) / 100, 'As of ' + e(ledgerTo))}
      ${stat('Money in', book.entries.reduce((sum, item) => sum + Math.max(0, item.delta), 0) / 100, 'Posted in selected dates')}
      ${stat('Money out', book.entries.reduce((sum, item) => sum + Math.max(0, -item.delta), 0) / 100, 'Posted in selected dates')}
      ${
        lastReconciliation
          ? stat(
              'Last approved statement balance',
              lastReconciliation.statement_closing,
              'As of ' + e(date(lastReconciliation.period_to)),
            )
          : ''
      }
    </div>
    <div class="section-toolbar"><h2>Posted bank transactions</h2></div>
    ${table(
      [
        'Date / reference',
        'Description / project',
        'Money in',
        'Money out',
        'Running book balance',
      ],
      book.entries
        .slice()
        .reverse()
        .map(({ voucher, payment, delta, balance }) => [
          `${date(voucher.voucher_date)}<small>${e(payment?.reference || voucher.voucher_no)}</small>`,
          `${e(voucher.description)}<small>${e(projectName(voucher.project_id))}${payment?.party_id ? ' · ' + e(partyName(payment.party_id)) : ''}</small>`,
          delta > 0 ? money(delta / 100) : '—',
          delta < 0 ? money(-delta / 100) : '—',
          money(balance / 100),
        ]),
    )}
    ${companyBanking() ? bankReconciliationView(bank) : '<p class="accounts-note">Bank statements and reconciliation history are available to authorized Head Office finance users.</p>'}
    ${
      instruments.length
        ? `<div class="section-toolbar"><h2>Loans, LCs &amp; guarantees with ${e(bank.bank_name)}</h2></div>
      ${table(
        ['Reference / type', 'Status', 'Amount', 'Deadlines', 'Documents'],
        instruments.map((row) => [
          `${e(row.reference)}<small>${e(row.kind)} · ${e(projectName(row.project_id))}</small>`,
          badge(row.status),
          `${e(row.currency)} ${e(formatAmount(row.face_amount))}`,
          instrumentDueDates(row)
            .map(({ label, due }) => `<small>${e(label)} · ${e(due)}</small>`)
            .join('') || '—',
          documents
            .filter((doc) => doc.instrument_id === row.id)
            .map(
              (doc) =>
                `<small><a href="/api/commerce/finance-files/${e(doc.id)}">${e(doc.title)} · v${e(doc.revision)}</a></small>`,
            )
            .join('') || '—',
        ]),
      )}`
        : ''
    }`;
}
const financeDates = {
  Loan: {
    next_payment_on: 'Next installment',
    matures_on: 'Maturity',
    renewal_on: 'Facility renewal',
    covenant_due_on: 'Covenant review',
  },
  'Letter of credit': {
    latest_shipment_on: 'Latest shipment',
    presentation_due_on: 'Presentation deadline',
    expires_on: 'LC expiry',
    settlement_due_on: 'Settlement maturity',
  },
  'Bank guarantee': {
    expires_on: 'Guarantee expiry',
    claim_due_on: 'Claim deadline',
    renewal_on: 'Extension / renewal',
    release_due_on: 'Expected release',
  },
};
const instrumentDueDates = (row) =>
  Object.entries(financeDates[row.kind] || {})
    .filter(([key]) => row.terms[key])
    .map(([key, label]) => ({ label, due: date(row.terms[key]) }));
function deadlineText(due) {
  const days = Math.round((Date.parse(due) - Date.parse(today())) / 86400000);
  if (days < 0) return 'Overdue';
  if (days === 0) return 'Due today';
  return days <= 60 ? `In ${days} days` : '';
}
function treasuryView() {
  const bankRows = bankAccounts();
  const instruments = visible(context.records.finance_instruments || []);
  const documents = context.records.finance_documents || [];
  const versions = context.records.finance_instrument_revisions || [];
  const latest = documents.filter(
    (doc) =>
      !documents.some(
        (other) =>
          other.instrument_id === doc.instrument_id &&
          other.title.toLowerCase() === doc.title.toLowerCase() &&
          other.revision > doc.revision,
      ),
  );
  const deadlines = instruments
    .filter((row) => row.status === 'Active')
    .flatMap((row) =>
      [
        ...instrumentDueDates(row),
        ...latest
          .filter((doc) => doc.instrument_id === row.id && doc.expires_on)
          .map((doc) => ({ label: doc.title + ' expiry', due: date(doc.expires_on) })),
      ].map((item) => ({ ...item, row })),
    )
    .filter((item) => deadlineText(item.due))
    .sort((a, b) => a.due.localeCompare(b.due));
  return `<div class="section-toolbar"><h2>Bank accounts</h2><div class="actions">${companyBanking() ? '<button class="btn" id="new-bank-account">+ Bank account</button>' : ''}
  ${companyBanking() && context.can('create:journals') && bankRows.length >= 2 ? '<button class="btn secondary" id="new-bank-transfer">Record bank transfer</button>' : ''}</div></div>
  ${bankDirectory(bankRows)}
  <div class="section-toolbar"><h2>Upcoming and overdue deadlines</h2></div>
  ${table(
    ['Status', 'Date', 'Deadline', 'Instrument', 'Owner'],
    deadlines.map(({ row, label, due }) => [
      badge(deadlineText(due)),
      e(due),
      e(label),
      `${e(row.reference)}<small>${e(row.bank_name)}</small>`,
      e(row.owner),
    ]),
  )}
  <div class="section-toolbar"><h2>Loans, letters of credit &amp; guarantees</h2>${context.can('manage:finance_instruments') ? '<button class="btn" id="new-finance-instrument">+ Finance instrument</button>' : ''}</div>
  ${table(
    ['Instrument', 'Amount / owner', 'Deadlines', 'Documents', 'Actions'],
    instruments.map((row) => [
      `<strong data-record-id="${e(row.id)}">${e(row.reference)}</strong> ${badge(row.status)}<small>${e(row.kind)} · ${e(row.bank_name)} · ${e(projectName(row.project_id))}</small><small>${e(row.purpose)}${row.counterparty ? ' · ' + e(row.counterparty) : ''}</small>`,
      `${e(row.currency)} ${e(formatAmount(row.face_amount))}<small>${e(row.owner)}</small>`,
      `${instrumentDueDates(row)
        .map(({ label, due }) => `<small>${e(label)} · ${e(due)}</small>`)
        .join('')}${row.terms.expiry_event ? `<small>${e(row.terms.expiry_event)}</small>` : ''}`,
      documents
        .filter((doc) => doc.instrument_id === row.id)
        .sort((a, b) => b.revision - a.revision)
        .map(
          (doc) =>
            `<small><a href="/api/commerce/finance-files/${e(doc.id)}">${e(doc.title)} · v${e(doc.revision)}</a>${doc.original_location ? ' · ' + e(doc.original_location) : ''}</small>`,
        )
        .join('') || '—',
      `<div class="account-row-actions"><button class="linkbutton" data-finance-edit="${e(row.id)}">Revise</button><button class="linkbutton" data-finance-document="${e(row.id)}">Attach file</button>${versions.some((v) => v.instrument_id === row.id && v.revision < row.revision) ? `<button class="linkbutton" data-finance-history="${e(row.id)}">History</button>` : ''}</div>`,
    ]),
  )}`;
}
function bankAccountEditor() {
  const used = new Set(bankAccounts().map((account) => account.ledger_account_id));
  const accounts = (context.records.ledger_accounts || []).filter(
    (account) => account.type === 'Asset' && !account.system_key && !used.has(account.id),
  );
  const canCreateLedger = context.can('create:journals');
  if (!accounts.length && !canCreateLedger)
    return context.toast('Ask an accountant with journal setup access to create the bank ledger.');
  const ledgerOptions = [
    ['', canCreateLedger ? 'Create a dedicated ledger automatically' : 'Choose a ledger'],
    ...accounts.map((account) => [account.id, `${account.code} · ${account.name}`]),
  ];
  formModal(
    'Add bank account',
    field('bank_name', 'Bank name', 'text', '', 'maxlength="150"') +
      field('branch', 'Branch (optional)', 'text', '', 'maxlength="100"', false) +
      field('nickname', 'Account nickname', 'text', '', 'maxlength="100"') +
      fullAccountNumberField() +
      select('ledger_account_id', 'Dedicated NPR ledger', ledgerOptions, '', !canCreateLedger),
    async (body) => {
      const bank = await context.api('commerce/bank-accounts', 'POST', body);
      if (section === 'Bank accounts') bankSelection = bank.id;
    },
  );
}
function fullAccountNumberField(value = '') {
  return field(
    'account_number',
    'Full account number',
    'text',
    value,
    'inputmode="numeric" autocomplete="off" maxlength="64"',
  );
}
async function bankAccountNumberEditor(id) {
  try {
    const path = 'commerce/bank-accounts/' + id;
    const { account_number } = await context.api(path);
    if (section !== 'Bank accounts' || bankSelection !== id) return;
    formModal(
      'Bank account number',
      fullAccountNumberField(account_number || ''),
      (body) => context.api(path, 'PATCH', body),
      'Save account number',
    );
  } catch (error) {
    context.toast(error.message);
  }
}
function bankTransferEditor() {
  const options = [['', 'Choose a bank account'], ...bankOptions()];
  formModal(
    'Record bank transfer',
    select(
      'project_id',
      'Project / Head Office',
      context.projects.map((p) => [p.id, p.name]),
      'head-office',
    ) +
      select('from', 'From bank account', options) +
      select('to', 'To bank account', options) +
      field('voucher_date', 'Transfer date', 'date', today()) +
      field('voucher_no', 'Voucher number', 'text', '', 'maxlength="100"') +
      field('amount', 'Transferred amount (NPR)', 'number', '', 'min="0.01" step="0.01"') +
      field('description', 'Bank reference / note', 'text', '', 'maxlength="500"') +
      '<p class="accounts-note wide">An authorized reviewer posts the voucher in Journal vouchers. Finance can then reconcile each bank side separately.</p>',
    ({ project_id, from, to, voucher_date, voucher_no, amount, description }) => {
      if (from === to) throw Error('Choose two different bank accounts.');
      const source = bankAccounts().find((bank) => bank.id === from);
      const destination = bankAccounts().find((bank) => bank.id === to);
      return context.api('commerce/journals', 'POST', {
        project_id,
        voucher_date,
        voucher_no,
        description: 'Bank transfer · ' + description,
        lines: [
          { account_id: destination.ledger_account_id, debit: amount, credit: 0 },
          { account_id: source.ledger_account_id, debit: 0, credit: amount },
        ],
      });
    },
    'Prepare transfer voucher',
  );
}
function financeEditor(instrument) {
  const row = instrument || {};
  const kind = row.kind || 'Loan';
  const f = formModal(
    instrument ? 'Revise finance instrument' : 'Register finance instrument',
    (instrument
      ? `<p class="summary-note wide">${e(kind)} · Revision ${e(row.revision)} · ${e(projectName(row.project_id))}</p>`
      : select(
          'project_id',
          'Project / Head Office',
          context.projects.map((p) => [p.id, p.name]),
          projectFilter,
        ) +
        select(
          'kind',
          'Type',
          Object.keys(financeDates).map((key) => [key, key]),
          kind,
        )) +
      field(
        'bank_name',
        'Bank name',
        'text',
        row.bank_name,
        'maxlength="150" list="finance-bank-options"',
      ) +
      `<datalist id="finance-bank-options">${[...new Set(bankAccounts().map((bank) => bank.bank_name))].map((name) => `<option value="${e(name)}"></option>`).join('')}</datalist>` +
      field('reference', 'Bank reference', 'text', row.reference, 'maxlength="150"') +
      field('purpose', 'Facility or instrument purpose', 'text', row.purpose, 'maxlength="200"') +
      field(
        'counterparty',
        'Supplier / client / beneficiary',
        'text',
        row.counterparty,
        'maxlength="150"',
        false,
      ) +
      field(
        'currency',
        'Currency code',
        'text',
        row.currency || 'NPR',
        'pattern="[A-Za-z]{3}" maxlength="3"',
      ) +
      field(
        'face_amount',
        'Approved / face amount',
        'number',
        row.face_amount,
        'min="0.01" step="0.01"',
      ) +
      field('issued_on', 'Issue / start date', 'date', date(row.issued_on) || today()) +
      field(
        'owner',
        'Responsible person',
        'text',
        row.owner || context.user?.name,
        'maxlength="150"',
      ) +
      select(
        'status',
        'Status',
        ['Active', 'Closed', 'Cancelled'].map((status) => [status, status]),
        row.status || 'Active',
      ) +
      '<div class="form-grid wide" id="finance-date-fields"></div>' +
      field(
        'rule_set',
        'Rules or terms reference',
        'text',
        row.terms?.rule_set,
        'maxlength="100"',
        false,
      ) +
      field(
        'expiry_event',
        'Expiry event (if specified)',
        'text',
        row.terms?.expiry_event,
        'maxlength="500"',
        false,
      ) +
      `<label class="field wide">Notes<textarea name="note" rows="3" maxlength="2000">${e(row.note)}</textarea></label>`,
    (body) =>
      context.api(
        'commerce/finance-instruments' + (row.id ? '/' + row.id : ''),
        row.id ? 'PATCH' : 'POST',
        { ...body, kind: row.kind || body.kind, revision: row.revision },
      ),
  );
  addPartyLookup(f.elements.counterparty, {
    api: context.api,
    canAdd: context.can('manage:parties'),
    type: '',
  });
  const updateDates = () => {
    f.querySelector('#finance-date-fields').innerHTML = Object.entries(
      financeDates[row.kind || f.elements.kind.value],
    )
      .map(([key, label]) => field(key, label, 'date', date(row.terms?.[key]), '', false))
      .join('');
  };
  if (f.elements.kind) f.elements.kind.onchange = updateDates;
  updateDates();
}
function readFinanceFile(file, limit) {
  if (!(file instanceof File) || !file.size || file.size > limit)
    throw Error('Choose a file within the size limit shown.');
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(Error('Could not read the selected file.'));
    reader.onload = () => resolve({ name: file.name, data: String(reader.result).split(',')[1] });
    reader.readAsDataURL(file);
  });
}
function financeDocumentEditor(id) {
  formModal(
    'Attach finance document',
    field('title', 'Document title', 'text', '', 'maxlength="150"') +
      field('expires_on', 'Document expiry', 'date', '', '', false) +
      field('original_location', 'Location of original', 'text', '', 'maxlength="200"', false) +
      '<label class="field wide">PDF or image (up to 5 MB)<input required name="file" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp"><small>Use the same title to add a new revision.</small></label>',
    async (body) =>
      context.api('commerce/finance-documents', 'POST', {
        ...body,
        instrument_id: id,
        file: await readFinanceFile(body.file, 5 * 1024 * 1024),
      }),
  );
}
function financeHistory(id) {
  const rows = (context.records.finance_instrument_revisions || [])
    .filter((row) => row.instrument_id === id)
    .sort((a, b) => b.revision - a.revision);
  context.modal(
    `<div class="modal-header"><h2>Instrument history</h2><button type="button" data-close aria-label="Close">×</button></div>${table(
      ['Revision', 'Status and purpose', 'Deadlines', 'Notes'],
      rows.map(({ snapshot, revision, created_at }) => [
        `v${e(revision)}<small>${e(date(created_at))}</small>`,
        `${e(snapshot.status)}<small>${e(snapshot.purpose)}</small><small>${e(snapshot.currency)} ${e(snapshot.face_amount)}</small>`,
        instrumentDueDates(snapshot)
          .map(({ label, due }) => `<small>${e(label)} · ${e(due)}</small>`)
          .join(''),
        e(snapshot.note),
      ]),
    )}`,
  );
}
function bankImportEditor() {
  const labels = {
    statement_date: 'Date header',
    reference: 'Reference header',
    debit: 'Money-out header',
    credit: 'Money-in header',
    description: 'Description header',
    balance: 'Running balance header',
  };
  let prepared;
  const form = formModal(
    'Import bank statement',
    bankPicker() +
      '<label class="field wide">CSV or Excel (.xlsx), up to 500 KB<input required type="file" name="file" accept=".csv,.xlsx"><small>Use ISO dates (YYYY-MM-DD), plain amounts and a unique transaction reference per day. Put the column names on the first row.</small></label>' +
      Object.entries(labels)
        .map(([key, label]) => field(key, label, 'text', key, 'maxlength="100"', false))
        .join('') +
      '<div id="bank-import-preview" class="wide"></div>',
    async () => {
      if (!prepared) throw Error('Preview the statement before importing.');
      const result = await context.api('commerce/bank-import', 'POST', prepared);
      context.toast(
        `${result.inserted} transactions added · ${result.duplicates} duplicates skipped`,
      );
    },
    'Import transactions',
  );
  const submit = form.querySelector('[type="submit"]');
  submit.disabled = true;
  const preview = document.createElement('button');
  preview.type = 'button';
  preview.className = 'btn secondary';
  preview.textContent = 'Preview';
  submit.before(preview);
  const display = form.querySelector('#bank-import-preview');
  form.oninput = () => {
    prepared = null;
    submit.disabled = true;
    display.innerHTML = '';
  };
  preview.onclick = async () => {
    const values = Object.fromEntries(new FormData(form));
    if (!form.reportValidity()) return;
    const error = form.querySelector('#account-error');
    error.textContent = '';
    preview.disabled = true;
    for (const input of form.querySelectorAll('input, select')) input.disabled = true;
    try {
      const body = {
        bank_account_id: values.bank_account_id,
        file: await readFinanceFile(values.file, 500000),
        columns: Object.fromEntries(Object.keys(labels).map((key) => [key, values[key]])),
      };
      const result = await context.api('commerce/bank-import', 'POST', { ...body, preview: true });
      display.innerHTML =
        `<p>${result.records.length} new transactions · ${result.duplicates} duplicates. Showing up to 10 rows.</p>` +
        table(
          ['Date', 'Reference', 'Money out', 'Money in'],
          result.records
            .slice(0, 10)
            .map((row) => [
              e(row.statement_date),
              e(row.reference),
              money(row.debit),
              money(row.credit),
            ]),
        );
      prepared = body;
      submit.disabled = !result.records.length;
    } catch (err) {
      error.textContent = err.message;
    } finally {
      preview.disabled = false;
      for (const input of form.querySelectorAll('input, select')) input.disabled = false;
    }
  };
}
function reconciliationEditor() {
  formModal(
    'Submit bank reconciliation',
    bankPicker() +
      field('period_from', 'Period start', 'date', ledgerFrom) +
      field('period_to', 'Period end', 'date', ledgerTo) +
      field('statement_opening', 'Statement opening balance', 'number', '', 'step="0.01"') +
      field('statement_closing', 'Statement closing balance', 'number', '', 'step="0.01"') +
      '<label class="field wide">Notes<textarea name="note" rows="2" maxlength="2000"></textarea></label>',
    (body) => context.api('commerce/bank-reconciliations', 'POST', body),
  );
}
function bankReconciliationView(bank) {
  const accountFilter = bank?.id || bankFilter;
  const named = bankAccounts().length > 0;
  const canEnter = named ? companyBanking() : context.can('reconcile:bank');
  const lines = (context.records.bank_statement_lines || [])
    .filter(
      (line) =>
        date(line.statement_date) >= ledgerFrom &&
        date(line.statement_date) <= ledgerTo &&
        (!accountFilter || line.bank_account_id === accountFilter) &&
        (line.bank_account_id || !projectFilter || line.project_id === projectFilter),
    )
    .sort((a, b) => date(b.statement_date).localeCompare(date(a.statement_date)));
  const allocations = context.records.bank_match_allocations || [];
  const remaining = (line) =>
    line.payment_id
      ? 0
      : Math.round(
          (Number(line.debit) +
            Number(line.credit) -
            allocations
              .filter((match) => match.statement_line_id === line.id)
              .reduce((sum, match) => sum + Number(match.amount), 0)) *
            100,
        ) / 100;
  const unmatched = lines.filter((line) => remaining(line) > 0);
  const actions = (line) => {
    const outstanding = remaining(line);
    const matched = outstanding < Number(line.debit) + Number(line.credit);
    const canMatch = line.bank_account_id ? canEnter : context.can('reconcile:bank');
    return `<div>${matched ? badge(outstanding ? 'Partially matched' : 'Matched') : badge('Unmatched')}
      ${matched && outstanding ? `<small>${money(outstanding)} left</small>` : ''}
      ${line.matched_by_name ? `<small>${e(line.matched_by_name)}</small>` : ''}
      <div class="account-row-actions">${outstanding && canMatch ? `<button class="linkbutton" data-bank-match="${e(line.id)}">Match transaction</button>` : ''}
      ${matched && line.bank_account_id && canEnter ? `<button class="linkbutton" data-bank-unmatch="${e(line.id)}">Unmatch</button>` : ''}</div></div>`;
  };
  const imports = (context.records.bank_statement_imports || [])
    .filter((row) => !accountFilter || row.bank_account_id === accountFilter)
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  const sessions = (context.records.bank_reconciliations || [])
    .filter((row) => !accountFilter || row.bank_account_id === accountFilter)
    .sort((a, b) => date(b.period_to).localeCompare(date(a.period_to)));
  return `${bank ? '' : accountingPeriodControl()}
  <div class="section-toolbar"><div><h2>${bank ? 'Bank statement transactions' : 'Bank reconciliation'}</h2><p class="sub">${named && !canEnter ? 'Head Office finance reconciles company bank statements.' : 'Match posted entries against each bank statement.'}</p></div>
  <div class="actions">${canEnter ? '<button class="btn" id="new-bank-line">+ Statement transaction</button>' : ''}
  ${named && canEnter ? '<button class="btn secondary" id="import-bank-statement">Import statement</button><button class="btn secondary" id="reconcile-bank-period">Submit reconciliation</button>' : ''}</div></div>
  ${
    named && canEnter && !bank
      ? `<div class="accounting-period"><label>Bank account<select id="bank-account-filter"><option value="">All bank accounts</option>${bankOptions()
          .map(
            ([id, label]) =>
              `<option value="${e(id)}" ${bankFilter === id ? 'selected' : ''}>${e(label)}</option>`,
          )
          .join('')}</select></label></div>`
      : ''
  }
  <div class="stats accounts-stats">${stat(
    'Unmatched statement value',
    unmatched.reduce((sum, line) => sum + remaining(line), 0),
    unmatched.length + ' statement transactions',
  )}</div>
  ${table(
    [
      'Statement date / reference',
      'Account / project',
      'Description',
      'Money out',
      'Money in',
      'Statement balance',
      'Reconciliation',
    ],
    lines.map((line) => [
      `${date(line.statement_date)}<small>${e(line.reference)}</small>`,
      `<strong>${e(line.bank_account_id ? bankNameFor(line.bank_account_id) : line.account_name)}</strong>${line.bank_account_id ? '' : `<small>${e(projectName(line.project_id))}</small>`}`,
      e(line.description),
      Number(line.debit) ? money(line.debit) : '—',
      Number(line.credit) ? money(line.credit) : '—',
      line.balance == null ? '—' : money(line.balance),
      actions(line),
    ]),
  )}
  ${
    imports.length
      ? `<div class="section-toolbar"><h2>Original statements</h2></div>${table(
          ['Bank account', 'Statement dates', 'New transactions', 'Original file'],
          imports.map((row) => [
            e(bankNameFor(row.bank_account_id)),
            `${date(row.period_from)} to ${date(row.period_to)}`,
            e(row.transaction_count),
            `<a href="/api/commerce/bank-statement-files/${e(row.id)}">${e(row.filename)}</a>`,
          ]),
        )}`
      : ''
  }
  ${
    sessions.length
      ? `<div class="section-toolbar"><h2>Reconciliation reviews</h2></div>${table(
          [
            'Bank account',
            'Period',
            'Statement closing',
            'Outstanding book items',
            'Ledger closing',
            'Review',
          ],
          sessions.map((row) => [
            e(bankNameFor(row.bank_account_id)),
            `${date(row.period_from)} to ${date(row.period_to)}`,
            money(row.statement_closing),
            money(row.outstanding),
            money(row.book_closing),
            `${badge(row.reopened_at ? 'Reopened' : row.reviewed_at ? 'Approved' : 'Awaiting review')}
      ${row.note ? `<small>${e(row.note)}</small>` : ''}${
        row.reopened_at
          ? ''
          : `<div class="account-row-actions">${!row.reviewed_at && canReviewSubmission(context.user, row.created_by) ? `<button class="linkbutton" data-bank-review="${e(row.id)}:approve">Approve</button>` : ''}
        <button class="linkbutton" data-bank-review="${e(row.id)}:reopen">Reopen</button></div>`
      }`,
          ]),
        )}`
      : ''
  }`;
}
function fixedAssetsView() {
  const assets = visible(context.records.fixed_assets || []).sort((a, b) =>
    String(a.asset_code).localeCompare(String(b.asset_code)),
  );
  return `<div class="section-toolbar"><div><h2>Fixed-asset register</h2><p class="sub">Track custody, carrying value and posted depreciation by project.</p></div>${context.can('manage:fixed_assets') ? '<button class="btn" id="new-fixed-asset">+ Fixed asset</button>' : ''}</div>${table(
    ['Asset', 'Project / custody', 'Purchase', 'Cost', 'Accumulated', 'Net book value', 'Action'],
    assets.map((asset) => [
      `<strong>${e(asset.asset_code)} · ${e(asset.name)}</strong><small>${e(asset.category)} · ${badge(asset.status)}</small>`,
      `${e(projectName(asset.project_id))}<small>${e(asset.location || 'No location')} · ${e(asset.custodian || 'No custodian')}</small>`,
      date(asset.purchase_date),
      money(asset.cost),
      money(asset.accumulated_depreciation),
      money(Number(asset.cost) - Number(asset.accumulated_depreciation)),
      asset.status === 'Active' && context.can('manage:fixed_assets')
        ? `<button class="linkbutton" data-depreciate-asset="${asset.id}">Post depreciation</button>`
        : '—',
    ]),
  )}`;
}
function adjustmentsView() {
  const notes = visible(context.records.accounting_adjustments || []).sort((a, b) =>
    date(b.note_date).localeCompare(date(a.note_date)),
  );
  return `<div class="section-toolbar"><div><h2>Credit & debit notes</h2><p class="sub">Controlled corrections with VAT and independent posting.</p></div>${context.can('manage:accounting_adjustments') ? '<button class="btn" id="new-adjustment">+ Credit / debit note</button>' : ''}</div>${table(
    ['Date / note', 'Type', 'Party / project', 'Net', 'Tax', 'Total', 'Status / action'],
    notes.map((note) => [
      `${date(note.note_date)}<small>${e(note.note_number)}</small>`,
      `${e(note.adjustment_type)}<small>${e(note.transaction_type)}</small>`,
      `<strong>${e(partyName(note.party_id))}</strong><small>${e(projectName(note.project_id))}</small>`,
      money(note.net_amount),
      money(note.tax_amount),
      money(note.total_amount),
      `${badge(note.status)}${note.status === 'Draft' && context.can('manage:accounting_adjustments') && canReviewSubmission(context.user, note.created_by) ? `<small>Prepared by ${e(note.created_by_name)}</small><button class="linkbutton" data-post-adjustment="${note.id}">Post note</button>` : note.posted_by_name ? `<small>Posted by ${e(note.posted_by_name)}</small>` : ''}`,
    ]),
  )}`;
}
function bankBook(accountIds, scopedProject = '') {
  const vouchers = new Map(
    (context.records.journal_vouchers || [])
      .filter(
        (row) =>
          row.status === 'Posted' &&
          (!scopedProject || row.project_id === scopedProject) &&
          date(row.voucher_date) <= ledgerTo,
      )
      .map((row) => [row.id, row]),
  );
  const payments = new Map((context.records.payments || []).map((row) => [row.id, row]));
  const lines = (context.records.journal_lines || [])
    .filter((line) => accountIds.has(line.account_id) && vouchers.has(line.voucher_id))
    .map((line) => ({ ...line, voucher: vouchers.get(line.voucher_id) }))
    .sort(
      (a, b) =>
        date(a.voucher.voucher_date).localeCompare(date(b.voucher.voucher_date)) ||
        a.voucher.voucher_no.localeCompare(b.voucher.voucher_no) ||
        a.id.localeCompare(b.id),
    );
  const balances = new Map([...accountIds].map((id) => [id, 0]));
  const entries = [];
  for (const line of lines) {
    const delta = Math.round((Number(line.debit) - Number(line.credit)) * 100);
    const balance = balances.get(line.account_id) + delta;
    const voucher = line.voucher;
    balances.set(line.account_id, balance);
    if (date(voucher.voucher_date) >= ledgerFrom)
      entries.push({
        voucher,
        accountId: line.account_id,
        delta,
        balance,
        payment: voucher.source_type === 'Payment' ? payments.get(voucher.source_id) : null,
      });
  }
  return { balances, entries };
}
function cashBankView() {
  const books = new Map(bankAccounts().map((bank) => [bank.ledger_account_id, bankLabel(bank)]));
  for (const account of context.records.ledger_accounts || []) {
    if (account.system_key === 'cash') books.set(account.id, 'Cash in hand');
    if (account.system_key === 'bank') books.set(account.id, 'Legacy / unassigned bank');
  }
  const { balances, entries } = bankBook(new Set(books.keys()), projectFilter);
  const rows = entries.map(({ voucher, accountId, delta, balance }) => [
    `${date(voucher.voucher_date)}<small>${e(voucher.voucher_no)}</small>`,
    e(books.get(accountId)),
    `${e(voucher.description)}<small>${e(projectName(voucher.project_id))}</small>`,
    delta > 0 ? money(delta / 100) : '—',
    delta < 0 ? money(-delta / 100) : '—',
    money(balance / 100),
  ]);
  return `${accountingPeriodControl()}
    <p class="accounts-note">${projectFilter ? 'Balances reflect posted journals for the selected project.' : 'Balances reflect all posted journals you can access.'} Opening journals and prior entries carry forward.</p>
    ${table(
      ['Book', 'Book balance as of ' + e(ledgerTo)],
      [...books].map(([id, label]) => [e(label), money(balances.get(id) / 100)]),
    )}
    ${table(['Date / voucher', 'Book', 'Description / project', 'Receipt', 'Payment', 'Running book balance'], rows)}`;
}
function cashFlowView() {
  const payments = visible(context.records.payments).filter(
      (payment) =>
        payment.status === 'Posted' &&
        date(payment.payment_date) >= ledgerFrom &&
        date(payment.payment_date) <= ledgerTo,
    ),
    receipts = payments
      .filter((payment) => payment.direction === 'Received')
      .reduce((sum, payment) => sum + Number(payment.amount), 0),
    paid = payments
      .filter((payment) => payment.direction === 'Paid')
      .reduce((sum, payment) => sum + Number(payment.amount), 0),
    cashReceipts = payments
      .filter((payment) => payment.direction === 'Received' && payment.method === 'Cash')
      .reduce((sum, payment) => sum + Number(payment.amount), 0),
    cashPaid = payments
      .filter((payment) => payment.direction === 'Paid' && payment.method === 'Cash')
      .reduce((sum, payment) => sum + Number(payment.amount), 0);
  return `${accountingPeriodControl()}<div class="stats accounts-stats">${stat('Total cash inflow', receipts, 'Posted receipts in selected period')}${stat('Total cash outflow', paid, 'Posted payments in selected period')}${stat(receipts >= paid ? 'Net increase' : 'Net decrease', Math.abs(receipts - paid), 'Cash and cash-equivalent movement')}${stat('Physical cash movement', cashReceipts - cashPaid, 'Cash receipts less cash payments')}</div>${table(
    ['Cash-flow category', 'Inflow', 'Outflow', 'Net movement'],
    [
      ['Operating activities', receipts, paid, receipts - paid],
      ['Investing activities', 0, 0, 0],
      ['Financing activities', 0, 0, 0],
    ].map(([label, inflow, outflow, net]) => [e(label), money(inflow), money(outflow), money(net)]),
  )}<p class="accounts-note">Direct-method working statement. Payments are currently treated as operating cash flow. Use journal vouchers and dedicated account classifications before treating this as a final statutory cash-flow statement.</p>`;
}

const vatTaxable = new Set([
  'Taxable',
  'Taxable import',
  'Capital taxable',
  'Capital taxable import',
]);
function taxPeriodBills(type) {
  return context.records.bills
    .filter(
      (bill) =>
        bill.type === type &&
        bill.status === 'Posted' &&
        date(bill.bill_date) >= taxFrom &&
        date(bill.bill_date) <= taxTo &&
        (!projectFilter || bill.project_id === projectFilter),
    )
    .sort((a, b) => date(a.bill_date).localeCompare(date(b.bill_date)));
}
function taxPeriodAdjustments(type) {
  return (context.records.accounting_adjustments || []).filter(
    (note) =>
      note.transaction_type === type &&
      note.status === 'Posted' &&
      date(note.note_date) >= taxFrom &&
      date(note.note_date) <= taxTo &&
      (!projectFilter || note.project_id === projectFilter),
  );
}
const adjustmentSign = (note) => (note.adjustment_type === 'Credit note' ? -1 : 1);
const netValue = (bill) => Number(bill.subtotal) - Number(bill.discount);
function taxReportsView() {
  const sales = taxPeriodBills('Sale'),
    purchases = taxPeriodBills('Purchase'),
    all = [...sales, ...purchases],
    unclassified = all.filter((bill) => bill.vat_category === 'Unclassified'),
    missingPan = all.filter(
      (bill) => !context.records.parties.find((p) => p.id === bill.party_id)?.pan,
    ),
    taxableSales = sales.filter((bill) => vatTaxable.has(bill.vat_category)),
    taxablePurchases = purchases.filter((bill) => vatTaxable.has(bill.vat_category)),
    output = taxableSales.reduce((sum, bill) => sum + Number(bill.tax), 0),
    inputRecorded = taxablePurchases.reduce((sum, bill) => sum + Number(bill.tax), 0),
    inputClaimable = taxablePurchases.reduce(
      (sum, bill) => sum + (Number(bill.tax) * Number(bill.input_tax_claimable || 0)) / 100,
      0,
    ),
    exemptSales = sales
      .filter((bill) => bill.vat_category === 'Exempt')
      .reduce((sum, bill) => sum + netValue(bill), 0),
    zeroSales = sales
      .filter((bill) => bill.vat_category === 'Zero-rated')
      .reduce((sum, bill) => sum + netValue(bill), 0),
    exemptPurchases = purchases
      .filter((bill) => ['Exempt', 'Exempt import'].includes(bill.vat_category))
      .reduce((sum, bill) => sum + netValue(bill), 0),
    ready = Boolean(context.branding.tax_pan) && !unclassified.length && !missingPan.length;
  return `<section class="tax-workspace"><div class="card tax-period-card"><div class="card-head"><div><h2>VAT period working paper</h2><p>${e(context.branding.company_name)} · PAN/VAT ${e(context.branding.tax_pan || 'not configured')} · ${e(context.branding.vat_filing_frequency || 'Monthly')}</p></div><span class="badge ${ready ? 'Available' : 'Pending'}">${ready ? 'Ready for review' : 'Action required'}</span></div><div class="tax-period-controls"><label>From<input id="tax-period-from" type="date" value="${taxFrom}"></label><label>To<input id="tax-period-to" type="date" value="${taxTo}"></label><button class="btn secondary" data-tax-export="sales">Download Sales Book CSV</button><button class="btn secondary" data-tax-export="purchases">Download Purchase Book CSV</button><button class="btn" data-tax-export="summary">Download VAT working paper</button></div>${!context.branding.tax_pan ? '<p class="summary-note">Add the company PAN/VAT number and filing frequency in Settings before using these reports for filing.</p>' : ''}${unclassified.length ? `<p class="summary-note" role="alert"><b>${unclassified.length} posted bill${unclassified.length === 1 ? '' : 's'} require VAT classification.</b> Open Purchases or Sales, void and recreate incorrect posted documents, or classify draft bills before posting.</p>` : ''}${missingPan.length ? `<p class="summary-note" role="alert"><b>${missingPan.length} bill${missingPan.length === 1 ? '' : 's'} have a party without PAN/VAT.</b> Update the party master before final review.</p>` : ''}</div><div class="stats accounts-stats">${stat('Output VAT', output, 'Tax collected on taxable sales')}${stat('Recorded input VAT', inputRecorded, 'VAT shown on taxable purchases')}${stat('Claimable input VAT', inputClaimable, 'After claimable percentage')}${stat(output >= inputClaimable ? 'Indicative VAT payable' : 'Indicative credit', Math.abs(output - inputClaimable), 'Before previous credit and manual adjustments')}</div><div class="card vat-return-table"><div class="card-head"><div><h2>VAT return reference</h2><p>System-calculated figures from posted, classified bills for the selected period</p></div></div>${table(
    ['IRD category', 'Transaction value', 'Input VAT credit', 'Output VAT'],
    [
      ['Taxable sales', taxableSales.reduce((s, b) => s + netValue(b), 0), 0, output],
      ['Zero-rated sales / export', zeroSales, 0, 0],
      ['Exempt sales', exemptSales, 0, 0],
      [
        'Taxable purchases / imports',
        taxablePurchases.reduce((s, b) => s + netValue(b), 0),
        inputClaimable,
        0,
      ],
      ['Exempt purchases / imports', exemptPurchases, 0, 0],
    ].map(([label, value, input, outputTax]) => [
      e(label),
      money(value),
      money(input),
      money(outputTax),
    ]),
  )}<p class="accounts-note">Working paper only. Previous-period credit, VAT adjustments, refunds and IRD submission status are not inferred. An authorized accountant must reconcile these figures before filing.</p></div></section>`;
}
function receiptNotice() {
  const rows = (context.records.received_po_queue || []).filter((r) => r.stage !== 'Paid');
  const purchaseOrders = rows.length
    ? `<div class="summary-note accounts-receipt-notice"><div><strong>${rows.length} received PO${rows.length === 1 ? '' : 's'} to process</strong></div><button type="button" class="btn secondary" data-account-receipts>Review received POs →</button></div>`
    : '';
  const siteReceipts = context.records.site_material_receipts?.length
    ? '<div class="summary-note accounts-receipt-notice"><strong>Material received at site</strong><button type="button" class="btn secondary" data-account-site-receipts>View site receipts →</button></div>'
    : '';
  return purchaseOrders + siteReceipts;
}
function visibleSiteReceipts() {
  return (context.records.site_material_receipts || []).filter(
    (r) =>
      (!projectFilter || r.project_id === projectFilter) &&
      (!partyFilter ||
        context.records.parties.some(
          (p) => p.id === partyFilter && p.name.toLowerCase() === (r.party || '').toLowerCase(),
        )) &&
      (!query ||
        JSON.stringify({ ...r, project: projectName(r.project_id) })
          .toLowerCase()
          .includes(query.toLowerCase())),
  );
}
function siteReceiptsView() {
  return (
    '<div class="section-toolbar"><h2>Site material receipts</h2><button type="button" class="btn secondary" data-refresh-receipts>Refresh receipts</button></div>' +
    table(
      [
        'Reference / date',
        'Project / store',
        'Material / quantity',
        'Supplier',
        'Recorded by / notes',
      ],
      visibleSiteReceipts().map((r) => [
        `<strong>${e(r.reference)}</strong><small>${date(r.transaction_date)}</small>`,
        `${e(projectName(r.project_id))}<small>${e(r.destination)}</small>`,
        `${e(r.material_name)}<small>${formatQuantity(r.quantity)} ${e(r.unit)}</small>`,
        e(r.party || '—'),
        `${e(r.created_by_name)}<small>${e(r.remarks)}</small>`,
      ]),
    )
  );
}
function receivedPOView() {
  const rows = (context.records.received_po_queue || []).filter(
    (r) =>
      (!projectFilter || r.project_id === projectFilter) &&
      (!partyFilter ||
        context.records.parties.some(
          (p) => p.id === partyFilter && p.name.toLowerCase() === r.supplier_name.toLowerCase(),
        )) &&
      (!query || JSON.stringify(r).toLowerCase().includes(query.toLowerCase())),
  );
  const fact = (label, value) =>
    `<div><dt>${e(label)}</dt> <dd data-export-line="${e(label)}">${e(value)}</dd></div>`;
  return `<section class="card procurement-register received-po-register">
    <div class="card-head"><h2>Received purchase orders</h2><button type="button" class="btn secondary" data-refresh-receipts>Refresh receipts</button></div>
    ${table(
      [
        'PO / supplier',
        'Project / material',
        'Storekeeper verification',
        'Quantities',
        'Invoice workflow',
        'Actions',
      ],
      rows.map((r) => {
        const quantity = (value) => [formatQuantity(value), r.unit].filter(Boolean).join(' ');
        const posted = r.bill_status === 'Posted';
        const grns = (r.grns || []).map((receipt) => receipt.grn_no).filter(Boolean);
        return [
          `<strong class="register-primary" data-export-line>${e(r.po_no)}</strong>
           <span class="register-item" data-export-line>${e(r.supplier_name)}</span>`,
          `<strong class="register-primary" data-export-line>${e(projectName(r.project_id))}</strong>
           <span class="register-item" data-export-line>${e(r.item_description)}</span>`,
          `<dl class="register-facts register-location">
            ${fact('Verified date', date(r.verified_date) || '—')}
            ${fact('Storekeeper', r.verified_by_name || '—')}
            ${fact(grns.length > 1 ? 'GRNs' : 'GRN', grns.join(', ') || '—')}
          </dl>`,
          `<dl class="register-facts register-quantities">
            ${fact('Accepted', quantity(r.accepted_quantity))}
            ${fact('Pending', quantity(r.remaining_quantity))}
            ${Number(r.cancelled_quantity) > 0 ? fact('Cancelled', quantity(r.cancelled_quantity)) : ''}
          </dl>`,
          `<div class="register-money"><div data-export-line>${badge(r.stage)}</div>
            <dl class="register-facts register-location">
              ${fact('Invoice', r.bill_number || 'Supplier invoice not recorded')}
              ${fact(posted ? 'Outstanding' : 'Expected accepted value', money(posted ? r.outstanding : r.expected_total))}
            </dl>
          </div>`,
          `<div class="register-actions">
            <button type="button" class="btn secondary" data-received-po-view="${e(r.id)}">Review PO & GRN</button>
            ${!r.bill_id && context.can('create:bills') ? `<button type="button" class="btn" data-po-invoice="${e(r.id)}">Record supplier invoice</button>` : ''}
            ${r.bill_id ? `<button type="button" class="linkbutton" data-bill-view="${e(r.bill_id)}">View supplier invoice</button>` : ''}
            ${r.bill_status === 'Draft' && context.can('create:bills') ? `<button type="button" class="linkbutton" data-bill-edit="${e(r.bill_id)}">Edit invoice record</button>` : ''}
            ${r.bill_status === 'Draft' && context.can('post:bills') ? `<button type="button" class="btn" data-bill-post="${e(r.bill_id)}">Verify invoice & post payable</button>` : ''}
            ${posted && !r.receipt_changed && Number(r.outstanding) > 0 && context.can('create:payments') ? `<button type="button" class="btn" data-bill-pay="${e(r.bill_id)}">Record payment</button>` : ''}
          </div>`,
        ];
      }),
      { registerName: 'Received purchase orders' },
    )}
  </section>`;
}

function partiesView(type) {
  const panKey = (v) =>
      String(v || '')
        .replace(/\s+/g, '')
        .toUpperCase(),
    conflicts = new Set();
  const suppliers = context.records.parties.filter((p) => p.type === 'Supplier' && panKey(p.pan));
  for (const p of suppliers)
    if (suppliers.some((other) => other.id !== p.id && panKey(other.pan) === panKey(p.pan)))
      conflicts.add(p.id);
  const ps = context.records.parties.filter(
    (p) =>
      (!type || p.type === type) &&
      (!partyFilter || p.id === partyFilter) &&
      (!query || JSON.stringify(p).toLowerCase().includes(query.toLowerCase())),
  );
  const paidByParty = new Map();
  const bills = accountBills().filter((bill) => bill.status === 'Posted');
  for (const payment of postedOutgoingPayments())
    paidByParty.set(
      payment.party_id,
      (paidByParty.get(payment.party_id) || 0) + Number(payment.amount),
    );
  return (
    (conflicts.size
      ? '<p class="summary-note" role="status">Some existing suppliers share the same PAN / VAT. Review their records and correct the incorrect PAN. Existing bills, payments and history are preserved; new duplicates are blocked.</p>'
      : '') +
    table(
      [
        'Party',
        'Type',
        'PAN / registration',
        'Contact',
        'To pay',
        'Total paid',
        'To receive',
        'Actions',
      ],
      ps.map((p) => {
        const bs = bills.filter((bill) => bill.party_id === p.id);
        return [
          `<strong>${e(p.name)}</strong><small>${e(p.address)}</small>`,
          badge(p.type),
          (e(p.pan) || '—') +
            (conflicts.has(p.id)
              ? '<small class="form-error">Duplicate supplier PAN · correct this record</small>'
              : ''),
          `${e(p.phone) || (p.email ? '' : '—')}<small>${e(p.email)}</small>`,
          money(
            bs.filter((b) => b.type === 'Purchase').reduce((s, b) => s + Number(b.outstanding), 0),
          ),
          money(paidByParty.get(p.id)),
          money(bs.filter((b) => b.type === 'Sale').reduce((s, b) => s + Number(b.outstanding), 0)),
          `<div class="account-row-actions"><button class="linkbutton" data-party-ledger="${p.id}">Ledger</button>${context.can('manage:parties') ? `<button class="linkbutton" data-party-edit="${p.id}">Edit</button>` : ''}</div>`,
        ];
      }),
    )
  );
}

function customerDirectory() {
  const matches = (value) => value.toLowerCase().includes(query.trim().toLowerCase());
  const projects = (context.records.customer_projects || []).filter(
    (project) => !projectFilter || project.id === projectFilter,
  );
  const activity = [
    ...context.records.bills,
    ...context.records.payments,
    ...(context.records.customer_payment_plans || []),
  ].filter((row) => !projectFilter || row.project_id === projectFilter);
  const customers = context.records.parties.filter(
    (party) =>
      party.type === 'Client' &&
      (!partyFilter || party.id === partyFilter) &&
      (!projectFilter ||
        projects.some((project) => project.party_id === party.id) ||
        activity.some((row) => row.party_id === party.id)) &&
      matches(
        [
          party.name,
          party.pan,
          party.email,
          ...projects
            .filter((project) => project.party_id === party.id)
            .map((project) => project.name),
        ].join(' '),
      ),
  );
  const unlinked = partyFilter
    ? []
    : projects.filter(
        (project) =>
          !project.party_id && matches([project.client, project.name].filter(Boolean).join(' ')),
      );
  return { projects, customers, unlinked };
}

const customerPlanStatus = (plan) =>
  plan.status === 'Planned' && plan.target_date && plan.target_date < today()
    ? plan.estimated
      ? 'Past forecast'
      : 'Overdue'
    : plan.status;

function customersView() {
  const customer = context.records.parties.find(
    (party) => party.id === customerSelection && party.type === 'Client',
  );
  if (customer) return customerDetail(customer);
  const { projects, customers, unlinked } = customerDirectory();
  return `<section class="customer-accounts">
    <div class="section-toolbar"><h2>Customers</h2>${addButton('Customer', 'customer', 'manage:parties')}</div>
    ${table(
      ['Customer', 'Projects', 'PAN / contact', 'Actions'],
      customers.map((party) => [
        `<strong>${e(party.name)}</strong>`,
        e(
          projects
            .filter((project) => project.party_id === party.id)
            .map((project) => project.name)
            .join(', ') || '—',
        ),
        [party.pan, party.email, party.phone]
          .filter(Boolean)
          .map((value) => `<div>${e(value)}</div>`)
          .join('') || '—',
        `<button type="button" class="btn secondary" data-customer-detail="${e(party.id)}">Customer details</button>`,
      ]),
    )}
    ${
      unlinked.length
        ? `<div class="section-toolbar"><div><h2>Projects without an Accounts customer</h2><p class="sub">Link a customer to record advances for the project.</p></div></div>
      ${table(
        ['Project', 'Client on project', 'Actions'],
        unlinked.map((project) => [
          e(project.name),
          e(project.client?.trim() || '—'),
          context.can('manage:parties')
            ? `<button type="button" class="btn secondary" data-customer-link-project="${e(project.id)}">Link customer</button>`
            : 'Awaiting customer link',
        ]),
      )}`
        : ''
    }
  </section>`;
}

function customerDetail(customer) {
  const { projects } = customerDirectory();
  const linked = projects.filter((project) => project.party_id === customer.id);
  const projectIds = new Set(linked.map((project) => project.id));
  const inView = (row) =>
    row.party_id === customer.id && (!projectFilter || row.project_id === projectFilter);
  const bills = context.records.bills
    .filter((row) => inView(row) && row.type === 'Sale')
    .sort((a, b) => date(b.bill_date).localeCompare(date(a.bill_date)));
  const receipts = context.records.payments
    .filter((row) => inView(row) && row.direction === 'Received' && row.status === 'Posted')
    .sort((a, b) => date(b.payment_date).localeCompare(date(a.payment_date)));
  const certificates = (context.records.customer_certificates || [])
    .filter((row) => projectIds.has(row.project_id))
    .sort((a, b) => date(b.period_to).localeCompare(date(a.period_to)));
  const plans = (context.records.customer_payment_plans || [])
    .filter(inView)
    .sort((a, b) => (a.target_date || '9999').localeCompare(b.target_date || '9999'));
  const next = plans.find((plan) => plan.status === 'Planned' && plan.target_date);
  const planDates = (plan) =>
    plan.target_date
      ? `${e(plan.target_date)}${plan.estimated ? '<small>Estimated</small>' : ''}`
      : '—';
  return `<section class="customer-accounts">
    <div class="section-toolbar"><div><h2>${e(customer.name)}</h2><p class="accounts-note">${[customer.pan && 'PAN ' + customer.pan, customer.email, customer.phone].filter(Boolean).map(e).join(' · ')}</p></div>
      <div class="actions"><button type="button" class="btn secondary" data-customer-return>All customers</button>
      ${context.can('manage:parties') ? `<button type="button" class="btn secondary" data-party-edit="${e(customer.id)}">Edit customer</button>` : ''}</div>
    </div>
    <div class="stats customer-account-stats">
      <article><small>Outstanding sales bills</small><strong>${money(bills.filter((bill) => bill.status === 'Posted').reduce((sum, bill) => sum + Number(bill.outstanding), 0))}</strong></article>
      <article><small>Available advance</small><strong>${money(receipts.reduce((sum, receipt) => sum + Number(receipt.unallocated), 0))}</strong></article>
      <article><small>Next expected payment</small><strong>${next ? e(next.target_date) : '—'}</strong>
        ${next ? `<span>${e(next.description)}${next.estimated ? ' · Estimated' : ''}</span>` : ''}</article>
    </div>
    <div class="section-toolbar"><h2>Linked projects</h2>${context.can('manage:parties') && projects.some((project) => !project.party_id) ? `<button type="button" class="btn secondary" data-customer-add-project="${e(customer.id)}">Link a project</button>` : ''}</div>
    ${table(
      ['Project', 'Planned finish', 'Actions'],
      linked.map((project) => [
        e(project.name),
        e(date(project.end_date)),
        `<div class="account-row-actions">${context.can('create:bills') ? `<button type="button" class="btn secondary" data-customer-plan-project="${e(project.id)}">Schedule payment</button>` : ''}
      ${context.can('create:payments') ? `<button type="button" class="btn secondary" data-customer-advance-project="${e(project.id)}">Record advance</button>` : ''}
      ${context.can('manage:parties') ? `<button type="button" class="linkbutton" data-customer-link-project="${e(project.id)}">Change customer</button>` : ''}</div>`,
      ]),
    )}
    <div class="section-toolbar"><h2>Payment schedule</h2></div>
    ${table(
      ['Expected payment', 'Project / trigger', 'Expected date', 'Amount', 'Status', 'Actions'],
      plans.map((plan) => [
        e(plan.description),
        `${e(projectName(plan.project_id))}<small>${e(plan.trigger_type === 'Milestone' ? (context.records.customer_milestones || []).find((stage) => stage.id === plan.milestone_id)?.title || 'Timeline milestone' : plan.trigger_type)}${plan.offset_days ? ' · ' + e(plan.offset_days) + ' days after' : ''}</small>`,
        planDates(plan),
        plan.expected_amount == null ? '—' : money(plan.expected_amount),
        badge(customerPlanStatus(plan)),
        context.can('create:bills')
          ? `<button type="button" class="linkbutton" data-customer-plan-edit="${e(plan.id)}">Edit schedule</button>`
          : '',
      ]),
    )}
    <div class="section-toolbar"><h2>Sales and running bills</h2></div>
    ${billTable(bills)}
    <div class="section-toolbar"><h2>Receipts and advances</h2></div>
    ${table(
      ['Receipt', 'Project', 'Date', 'Received', 'Allocated', 'Available advance'],
      receipts.map((receipt) => [
        e(receipt.reference),
        e(projectName(receipt.project_id)),
        e(date(receipt.payment_date)),
        money(receipt.amount),
        money(receipt.allocated),
        money(receipt.unallocated),
      ]),
    )}
    ${
      certificates.length
        ? `<div class="section-toolbar"><h2>Project progress certificates</h2></div>
      ${table(
        [
          'Certificate',
          'Project',
          'Period through',
          'Advance recovered',
          'Certified amount',
          'Status',
        ],
        certificates.map((row) => [
          e(row.certificate_no),
          e(projectName(row.project_id)),
          e(date(row.period_to)),
          money(row.advance_recovery),
          money(row.net_receivable),
          badge(row.status),
        ]),
      )}`
        : ''
    }
  </section>`;
}
function billsView(type) {
  if (type === 'Purchase') {
    const bills = purchaseBills();
    return purchaseDueWindow && !bills.length
      ? '<p class="empty">No outstanding purchase bills match this due-date filter.</p>'
      : billTable(bills);
  }
  return billTable(
    accountBills()
      .filter((b) => b.type === type)
      .sort((a, b) => date(b.bill_date).localeCompare(date(a.bill_date))),
  );
}
const openPurchaseBill = (bill) =>
  bill?.type === 'Purchase' && bill.status === 'Posted' && Number(bill.outstanding) > 0;
const availableSupplierAdvance = (payment) =>
  payment.direction === 'Paid' && payment.status === 'Posted' && Number(payment.unallocated) > 0;
const supplierProjectKey = (row) => `${row.project_id}:${row.party_id}`;
function supplierAdvancesFor(bill) {
  if (!openPurchaseBill(bill)) return [];
  return context.records.payments.filter(
    (payment) =>
      availableSupplierAdvance(payment) &&
      payment.party_id === bill.party_id &&
      payment.project_id === bill.project_id,
  );
}
function billTable(bs) {
  const advances = new Map();
  if (bs.some(openPurchaseBill)) {
    for (const payment of context.records.payments.filter(availableSupplierAdvance)) {
      const key = supplierProjectKey(payment);
      advances.set(key, (advances.get(key) || 0) + Number(payment.unallocated));
    }
  }
  const canAllocate = context.can('create:payments');
  return table(
    [
      'Bill / party',
      'Project',
      'Bill date / due',
      'Total',
      'Outstanding',
      'Status / match',
      'Actions',
    ],
    bs.map((b) => {
      const due = date(b.due_date);
      const late = b.status === 'Posted' && Number(b.outstanding) > 0 && due && due < today();
      const advance = openPurchaseBill(b) ? advances.get(supplierProjectKey(b)) : 0;
      return [
        `<strong>${e(b.number)}</strong><small>${e(partyName(b.party_id))} · ${e(b.type)}</small>`,
        e(projectName(b.project_id)),
        `${date(b.bill_date)}${due ? `<small class="${late ? 'overdue-text' : ''}">Due ${e(due)}</small>` : ''}`,
        `<span class="bill-register-amount">${money(b.total)}</span>`,
        `<span class="bill-register-amount">${money(b.outstanding)}</span>${advance ? `<small>Supplier advance available · ${money(advance)}</small>${canAllocate ? `<button type="button" class="linkbutton" data-review-supplier-advance="${e(b.id)}">Review advances</button>` : ''}` : ''}`,
        `${badge(b.status === 'Posted' ? (Number(b.outstanding) === 0 ? 'Paid' : Number(b.settled) > 0 ? 'Part paid' : 'Unpaid') : b.status)}<small>VAT: ${e(b.vat_category || 'Unclassified')}${b.type === 'Purchase' && vatTaxable.has(b.vat_category) ? ' · ' + formatQuantity(b.input_tax_claimable || 0, 3) + '% claimable' : ''}</small>${b.match_status ? `<small>${e(b.match_status)} · ${e(String(b.match_note || '').replace(/NPR (-?\d+\.\d{2})\b/g, (_, amount) => money(amount)))}</small>` : ''}`,
        `<div class="account-row-actions"><button class="linkbutton" data-bill-view="${b.id}">View</button>${b.status === 'Draft' && context.can('create:bills') ? `<button class="linkbutton" data-bill-edit="${b.id}">Edit</button>` : ''}${b.status === 'Draft' && context.can('post:bills') ? `<button class="linkbutton" data-bill-post="${b.id}">${b.type === 'Purchase' ? 'Verify & post' : 'Post'}</button>` : ''}${b.status === 'Posted' && Number(b.outstanding) > 0 && context.can('create:payments') ? `<button class="linkbutton" data-bill-pay="${b.id}">${b.type === 'Purchase' ? 'Pay' : 'Receive'}</button>` : ''}${b.status !== 'Voided' && context.can('void:commerce') ? `<button class="linkbutton danger-link" data-account-void="bills:${b.id}">Void</button>` : ''}</div>`,
      ];
    }),
  );
}
function paymentsView() {
  return table(
    [
      'Date / reference',
      'Party / project',
      'Direction',
      'Amount',
      'Unallocated',
      'Method',
      'Status',
      'Actions',
    ],
    visiblePayments()
      .slice()
      .sort((a, b) => date(b.payment_date).localeCompare(date(a.payment_date)))
      .map((p) => [
        `${date(p.payment_date)}<small>${e(p.reference)}</small>`,
        `<strong>${e(partyName(p.party_id))}</strong><small>${e(projectName(p.project_id))}</small>`,
        badge(p.direction),
        money(p.amount),
        money(p.unallocated),
        `${e(p.method)}${p.method !== 'Cash' ? `<small>${e(bankNameFor(p.bank_account_id))}</small>` : ''}<small>${e(p.notes)}</small>`,
        badge(p.status),
        `<div class="account-row-actions">${p.status === 'Posted' && Number(p.unallocated) > 0 && context.can('create:payments') ? `<button class="linkbutton" data-payment-allocate="${p.id}">Allocate</button>` : ''}${p.status === 'Posted' && context.can('void:commerce') ? `<button class="linkbutton danger-link" data-account-void="payments:${p.id}">Void</button>` : ''}</div>`,
      ]),
  );
}
function ledgerRows(dateFiltered = false) {
  return [
    ...(dateFiltered ? accountBills() : visible(context.records.bills))
      .filter((b) => b.status === 'Posted')
      .map((b) => ({
        id: b.id,
        date: b.bill_date,
        created: b.created_at || b.id,
        description: `${b.type} bill · ${b.number}`,
        party_id: b.party_id,
        project_id: b.project_id,
        value: Number(b.total) * (b.type === 'Sale' ? 1 : -1),
      })),
    ...(dateFiltered ? accountPayments() : visible(context.records.payments))
      .filter((p) => p.status === 'Posted')
      .map((p) => ({
        id: p.id,
        date: p.payment_date,
        created: p.created_at || p.id,
        description: `${p.direction === 'Paid' ? 'Payment' : 'Receipt'} · ${p.reference}`,
        party_id: p.party_id,
        project_id: p.project_id,
        value: Number(p.amount) * (p.direction === 'Paid' ? 1 : -1),
      })),
  ].sort((a, b) => date(a.date).localeCompare(date(b.date)) || a.created.localeCompare(b.created));
}
function ledgerView() {
  const rows = ledgerRows();
  let running = 0;
  return `<div class="summary-note">${partyFilter ? e(partyName(partyFilter)) : 'All parties'} · ${projectFilter ? e(projectName(projectFilter)) : context.user?.role === 'director' || context.user?.head_office_accounts ? 'All sites and Head Office' : 'All assigned projects'}<br>Positive balance: net receivable or advance paid. Negative balance: net payable or advance received. This ledger includes posted bills and payments; allocations affect bill settlement, not this net balance.</div>${table(
    ['Date', 'Party / project', 'Transaction', 'Debit (+)', 'Credit (−)', 'Net balance'],
    rows.map((r) => {
      running = Math.round((running + r.value) * 100) / 100;
      return [
        date(r.date),
        `<strong>${e(partyName(r.party_id))}</strong><small>${e(projectName(r.project_id))}</small>`,
        e(r.description),
        r.value > 0 ? money(r.value) : '—',
        r.value < 0 ? money(-r.value) : '—',
        money(running),
      ];
    }),
  )}`;
}
const field = (name, label, type = 'text', value = '', extra = '', required = true) =>
  `<label class="field">${label}<input name="${name}" type="${type}" value="${e(value)}" ${extra} ${required ? 'required' : ''}></label>`;
const select = (name, label, options, value = '', required = true) =>
  `<label class="field">${label}<select name="${name}" ${required ? 'required' : ''}>${options.map(([v, l]) => `<option value="${e(v)}" ${v === value ? 'selected' : ''}>${e(l)}</option>`).join('')}</select></label>`;
function accountPartyPicker(options) {
  return partyPicker({
    name: 'party_id',
    label: 'Party',
    parties: context.records.parties,
    canAdd: context.can('manage:parties'),
    ...options,
  });
}

function bindAccountPartyPickers(root, defaults, shareNewParties = false) {
  bindPartyPickers(root, {
    api: context.api,
    parties: context.records.parties,
    defaults: () => defaults || {},
    shareNewParties,
  });
}

function formModal(title, contents, onSubmit, submitLabel = 'Save record', partyDefaults) {
  context.modal(
    `<form id="account-form"><div class="modal-header"><h2>${title}</h2><button type="button" data-close aria-label="Close">×</button></div><div class="form-grid">${contents}</div><p class="form-error" id="account-error" role="alert"></p><div class="modal-footer"><button class="btn secondary" id="account-cancel" type="button">Cancel</button><button class="btn" type="submit">${e(submitLabel)}</button></div></form>`,
  );
  document.querySelector('#account-cancel').onclick = context.close;
  const f = document.querySelector('#account-form');
  bindAccountPartyPickers(f, partyDefaults);
  f.onsubmit = async (ev) => {
    ev.preventDefault();
    const btn = ev.submitter;
    btn.disabled = true;
    try {
      await onSubmit(Object.fromEntries(new FormData(f)), f);
      context.close();
      await context.refresh();
      context.toast('Accounts record saved');
    } catch (err) {
      document.querySelector('#account-error').textContent = err.message;
      btn.disabled = false;
    }
  };
  return f;
}
function partyEditor(id, type = '') {
  const p = context.records.parties.find((p) => p.id === id) || {};
  formModal(
    id ? 'Edit party' : 'Add party',
    field('name', 'Party / company name', 'text', p.name, 'maxlength="200"') +
      select(
        'type',
        'Party type',
        ['Supplier', 'Client', 'Subcontractor', 'Other'].map((t) => [t, t]),
        p.type || type,
      ) +
      `<label class="field">PAN / VAT<input name="pan" maxlength="30" value="${e(p.pan)}"></label><label class="field">Phone<input name="phone" maxlength="40" value="${e(p.phone)}"></label><label class="field">Email<input name="email" type="email" maxlength="150" value="${e(p.email)}"></label><label class="field">Address<input name="address" maxlength="500" value="${e(p.address)}"></label>`,
    (b) => context.api('commerce/parties' + (id ? '/' + id : ''), id ? 'PATCH' : 'POST', b),
  );
}

function projectCustomerEditor(projectId, customerId) {
  const projects = context.records.customer_projects || [];
  const project = projects.find((row) => row.id === projectId);
  const customers = context.records.parties.filter((party) => party.type === 'Client');
  const customer = customers.find((party) => party.id === customerId);
  if (!project && !customer) return;
  const projectField = project
    ? `<p class="summary-note wide">${e(project.name)}${project.client ? ' · Project client ' + e(project.client) : ''}</p>`
    : select('project_id', 'Project', [
        ['', 'Choose a project'],
        ...projects.filter((row) => !row.party_id).map((row) => [row.id, row.name]),
      ]);
  const customerField = customer
    ? `<p class="wide">Customer <strong>${e(customer.name)}</strong></p>`
    : accountPartyPicker({
        label: 'Customer',
        parties: customers,
        value:
          project.party_id ||
          customers.find(
            (party) => party.name.toLowerCase() === project.client?.trim().toLowerCase(),
          )?.id,
        addType: 'Client',
      });
  formModal(
    'Link project customer',
    projectField + customerField,
    async (body) => {
      const id = project?.id || body.project_id;
      const result = await context.api('commerce/project-customers/' + id, 'PATCH', {
        party_id: customer?.id || body.party_id,
      });
      customerSelection = result.party_id;
    },
    'Save customer link',
    { name: project?.client },
  );
}

function customerPlanEditor(projectId, planId) {
  const plan = (context.records.customer_payment_plans || []).find((row) => row.id === planId);
  const project = (context.records.customer_projects || []).find(
    (row) => row.id === (plan?.project_id || projectId),
  );
  if (!project) return;
  const stages = (context.records.customer_milestones || []).filter(
    (row) => row.project_id === project.id,
  );
  const form = formModal(
    plan ? 'Edit expected payment' : 'Schedule expected payment',
    `<p class="summary-note wide">${e(project.name)} · ${e(partyName(plan?.party_id || project.party_id))}</p>` +
      field('description', 'Payment description', 'text', plan?.description, 'maxlength="200"') +
      '<label class="field">Expected amount (NPR, optional)<input type="number" name="expected_amount" min="0.01" max="99999999999.99" step="0.01" value="' +
      e(plan?.expected_amount) +
      '"></label>' +
      select(
        'trigger_type',
        'Payment timing',
        [
          ['Date', 'On a fixed date'],
          ['Project finish', 'After planned project finish'],
          ['Milestone', 'After a timeline milestone'],
        ],
        plan?.trigger_type || 'Date',
      ) +
      field('fixed_date', 'Expected date', 'date', date(plan?.fixed_date)) +
      select(
        'milestone_id',
        'Timeline milestone',
        [
          ['', stages.length ? 'Choose a milestone' : 'No timeline milestones for this project'],
          ...stages.map((stage) => [
            stage.id,
            stage.title + ' · ' + date(stage.actual_finish || stage.end_date),
          ]),
        ],
        plan?.milestone_id || '',
      ) +
      field(
        'offset_days',
        'Calendar days after finish',
        'number',
        plan?.offset_days ?? 0,
        'min="0" max="3650" step="1"',
      ) +
      (plan
        ? select(
            'status',
            'Plan status',
            [
              ['Planned', 'Planned'],
              ['Closed', 'Closed'],
              ['Cancelled', 'Cancelled'],
            ],
            plan.status,
          )
        : '') +
      '<p class="accounts-note wide">Milestone payment dates follow the timeline until an actual finish is recorded. Schedule entries are forecasts. Record payments and advances separately in Accounts.</p>',
    (body) =>
      context.api(
        'commerce/customer-payment-plans' + (plan ? '/' + plan.id : ''),
        plan ? 'PATCH' : 'POST',
        {
          ...body,
          project_id: project.id,
          party_id: plan?.party_id || project.party_id,
        },
      ),
    'Save payment schedule',
  );
  const trigger = form.elements.trigger_type;
  const updateTimingFields = () => {
    for (const [name, visible] of [
      ['fixed_date', trigger.value === 'Date'],
      ['milestone_id', trigger.value === 'Milestone'],
      ['offset_days', trigger.value !== 'Date'],
    ]) {
      form.elements[name].disabled = !visible;
      form.elements[name].closest('label').hidden = !visible;
    }
  };
  trigger.addEventListener('change', updateTimingFields);
  updateTimingFields();
}
function ledgerAccountEditor() {
  formModal(
    'Add ledger account',
    field('code', 'Account code', 'text', '', 'maxlength="30"') +
      field('name', 'Account name', 'text', '', 'maxlength="150"') +
      select(
        'type',
        'Account type',
        ['Asset', 'Liability', 'Equity', 'Income', 'Expense'].map((value) => [value, value]),
      ) +
      '<p class="accounts-note wide">System control accounts cannot be replaced. Use a unique code for project-specific or reporting accounts.</p>',
    (body) => context.api('commerce/accounts', 'POST', body),
  );
}
function journalEditor() {
  if (!(context.records.ledger_accounts || []).length)
    return context.toast('Create the chart of accounts first.');
  const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 12),
    form = formModal(
      'Prepare journal voucher',
      select(
        'project_id',
        'Project',
        context.projects.map((project) => [project.id, project.name]),
      ) +
        field('voucher_no', 'Voucher number', 'text', 'JV-' + stamp, 'maxlength="100"') +
        field('voucher_date', 'Voucher date', 'date', today()) +
        `<label class="field wide">Narration<textarea name="description" rows="3" required maxlength="1000"></textarea></label><div class="journal-lines wide"><div class="section-toolbar"><h2>Debit and credit lines</h2><button type="button" class="btn secondary" id="add-journal-line">+ Line</button></div><div id="journal-lines"></div><div class="journal-total" id="journal-total"></div></div><p class="accounts-note wide">Every line must contain either a debit or credit. Totals must be equal. A different authorized user must post the completed draft.</p>`,
      (body) => {
        body.lines = [...form.querySelectorAll('.journal-line')].map((row) => ({
          account_id: row.querySelector('[data-journal="account"]').value,
          party_id: row.querySelector('[data-party-picker] select').value,
          memo: row.querySelector('[data-journal="memo"]').value,
          debit: row.querySelector('[data-journal="debit"]').value || '0',
          credit: row.querySelector('[data-journal="credit"]').value || '0',
        }));
        return context.api('commerce/journals', 'POST', body);
      },
    ),
    accountOptions = (context.records.ledger_accounts || [])
      .map(
        (account) =>
          `<option value="${e(account.id)}">${e(account.code)} · ${e(account.name)}</option>`,
      )
      .join(''),
    updateTotal = () => {
      const rows = [...form.querySelectorAll('.journal-line')],
        debit = rows.reduce(
          (sum, row) => sum + Number(row.querySelector('[data-journal="debit"]').value || 0),
          0,
        ),
        credit = rows.reduce(
          (sum, row) => sum + Number(row.querySelector('[data-journal="credit"]').value || 0),
          0,
        );
      document.querySelector('#journal-total').innerHTML =
        `<span>Debit <b>${money(debit)}</b></span><span>Credit <b>${money(credit)}</b></span><span class="${Math.abs(debit - credit) < 0.005 && debit > 0 ? '' : 'form-error'}">Difference <b>${money(Math.abs(debit - credit))}</b></span>`;
    },
    addLine = () => {
      const row = document.createElement('div');
      row.className = 'journal-line';
      row.innerHTML = `<label>Account<select data-journal="account" required>${accountOptions}</select></label>${accountPartyPicker({ name: '', required: false, placeholder: 'No party' })}<label>Memo<input data-journal="memo" maxlength="500"></label><label>Debit<input data-journal="debit" type="number" min="0" step="0.01" value="0"></label><label>Credit<input data-journal="credit" type="number" min="0" step="0.01" value="0"></label><button type="button" class="remove-line" aria-label="Remove journal line">×</button>`;
      document.querySelector('#journal-lines').append(row);
      bindAccountPartyPickers(row, undefined, true);
      row.querySelector('.remove-line').onclick = () => {
        if (form.querySelectorAll('.journal-line').length > 2) row.remove();
        updateTotal();
      };
      row.addEventListener('input', updateTotal);
      updateTotal();
    };
  document.querySelector('#add-journal-line').onclick = addLine;
  addLine();
  addLine();
}
function accountingPeriodEditor() {
  formModal(
    'Create accounting period',
    field('name', 'Period name', 'text', '', 'maxlength="100" placeholder="e.g. Kartik 2083"') +
      field('period_from', 'Period from', 'date', today().slice(0, 8) + '01') +
      field('period_to', 'Period to', 'date', today()) +
      '<p class="accounts-note wide">Periods cannot overlap. Closing a period blocks back-dated accounting transactions until a director records a reopening reason.</p>',
    (body) => context.api('commerce/periods', 'POST', body),
  );
}
function tdsEditor() {
  formModal(
    'Record TDS deduction',
    select(
      'project_id',
      'Project',
      context.projects.map((project) => [project.id, project.name]),
    ) +
      accountPartyPicker({ label: 'Withholdee / party', placeholder: 'Choose party' }) +
      field('reference', 'TDS reference', 'text', '', 'maxlength="100"') +
      field('transaction_date', 'Deduction date', 'date', today()) +
      field(
        'category',
        'TDS category',
        'text',
        '',
        'maxlength="150" placeholder="Contract, rent, service, remuneration…"',
      ) +
      field('gross_amount', 'Gross payment / accrual', 'number', '', 'min="0.01" step="0.01"') +
      field('rate', 'TDS rate (%)', 'number', '', 'min="0" max="100" step="0.0001"') +
      '<label class="field wide">Note<textarea name="note" rows="3" maxlength="1000"></textarea></label><p class="accounts-note wide">Select the rate applicable to the transaction and fiscal year. Rates are not guessed by the system.</p>',
    (body) => context.api('commerce/tds', 'POST', body),
  );
}
function tdsActionEditor(entry, status) {
  formModal(
    status === 'Deposited' ? 'Record TDS deposit' : 'Record e-TDS filing',
    status === 'Deposited'
      ? field('voucher_no', 'Deposit voucher number', 'text', '', 'maxlength="100"') +
          field('voucher_date', 'Voucher date', 'date', today())
      : field('submission_no', 'e-TDS submission number', 'text', '', 'maxlength="100"') +
          field('transaction_no', 'IRD transaction number', 'text', '', 'maxlength="100"') +
          '<label class="field wide">Filing note<textarea name="note" rows="3" maxlength="1000"></textarea></label>',
    (body) => context.api('commerce/tds/' + entry.id, 'PATCH', { ...body, status }),
  );
}
function bankLineEditor() {
  const named = bankAccounts().length > 0;
  formModal(
    'Add bank statement transaction',
    (named
      ? bankPicker()
      : select(
          'project_id',
          'Project',
          context.projects.map((project) => [project.id, project.name]),
        ) + field('account_name', 'Bank account / ledger name', 'text', '', 'maxlength="150"')) +
      field('statement_date', 'Statement date', 'date', today()) +
      field('reference', 'Bank reference', 'text', '', 'maxlength="150"') +
      field('description', 'Statement description', 'text', '', 'maxlength="500"', false) +
      field('debit', 'Bank debit / money out', 'number', '0', 'min="0" step="0.01"') +
      field('credit', 'Bank credit / money in', 'number', '0', 'min="0" step="0.01"') +
      field('balance', 'Statement balance (optional)', 'number', '', 'step="0.01"', false),
    (body) => context.api('commerce/' + (named ? 'bank-transactions' : 'bank-lines'), 'POST', body),
  );
}
function bankMatchEditor(line) {
  const amount = Number(line.debit) + Number(line.credit);
  const lines = context.records.bank_statement_lines || [];
  if (line.bank_account_id) {
    const bank = bankAccounts().find((item) => item.id === line.bank_account_id);
    const allocations = context.records.bank_match_allocations || [];
    const current = allocations.filter((match) => match.statement_line_id === line.id);
    const currentIds = new Set(current.map((match) => match.journal_line_id));
    const remaining = amount - current.reduce((sum, match) => sum + Number(match.amount), 0);
    const vouchers = new Map(
      (context.records.journal_vouchers || [])
        .filter((voucher) => voucher.status === 'Posted')
        .map((voucher) => [voucher.id, voucher]),
    );
    const ledger = (context.records.journal_lines || []).filter(
      (entry) =>
        entry.account_id === bank?.ledger_account_id &&
        vouchers.has(entry.voucher_id) &&
        !currentIds.has(entry.id) &&
        Math.sign(Number(entry.debit) - Number(entry.credit)) ===
          (Number(line.credit) > 0 ? 1 : -1),
    );
    const candidates = ledger
      .map((entry) => {
        const used = allocations
          .filter((match) => match.journal_line_id === entry.id)
          .reduce((sum, match) => sum + Number(match.amount), 0);
        const available =
          Math.round((Number(entry.debit) + Number(entry.credit) - used) * 100) / 100;
        return { entry, voucher: vouchers.get(entry.voucher_id), available };
      })
      .filter((candidate) => candidate.available > 0)
      .sort((a, b) => Math.abs(a.available - remaining) - Math.abs(b.available - remaining));
    if (!candidates.length)
      return context.toast('No unmatched posted book entry has this bank account and direction.');
    formModal(
      'Match bank transaction',
      `<p class="summary-note wide">${e(line.reference)} · ${money(remaining)} left. Enter the amount to apply to each book entry.</p>
      <div class="wide">${table(
        ['Date / posted entry', 'Available', 'Apply amount'],
        candidates.map(({ entry, voucher, available }) => [
          `${date(voucher.voucher_date)}<small>${e(voucher.description)} · ${e(projectName(voucher.project_id))}</small>`,
          money(available),
          `<input type="number" name="allocation-${e(entry.id)}" aria-label="Amount to apply for ${e(voucher.description)}"
            min="0" max="${Math.min(remaining, available).toFixed(2)}" step="0.01">`,
        ]),
      )}</div>`,
      (body) =>
        context.api('commerce/bank-transactions/' + line.id, 'PATCH', {
          allocations: Object.entries(body)
            .filter(([, value]) => Number(value) > 0)
            .map(([name, value]) => ({
              journal_line_id: name.slice('allocation-'.length),
              amount: value,
            })),
        }),
    );
    return;
  }
  const payments = context.records.payments.filter(
    (payment) =>
      payment.status === 'Posted' &&
      payment.method !== 'Cash' &&
      !payment.bank_account_id &&
      payment.project_id === line.project_id &&
      Math.abs(Number(payment.amount) - amount) < 0.005 &&
      payment.direction === (Number(line.debit) > 0 ? 'Paid' : 'Received') &&
      !lines.some((statement) => statement.payment_id === payment.id),
  );
  if (!payments.length)
    return context.toast('No unmatched posted bank transaction has this amount.');
  formModal(
    'Match bank transaction',
    `<div class="summary-note wide">${date(line.statement_date)} · ${e(line.reference)} · ${money(amount)}</div>` +
      select(
        'payment_id',
        'Posted payment / receipt',
        payments.map((payment) => [
          payment.id,
          `${payment.reference} · ${partyName(payment.party_id)} · ${payment.direction} · ${date(payment.payment_date)}`,
        ]),
      ),
    (body) => context.api('commerce/bank-lines/' + line.id, 'PATCH', body),
  );
}
function fixedAssetEditor() {
  const purchaseBills = context.records.bills.filter(
    (bill) => bill.type === 'Purchase' && bill.status === 'Posted',
  );
  formModal(
    'Add fixed asset',
    select(
      'project_id',
      'Project',
      context.projects.map((project) => [project.id, project.name]),
    ) +
      field('asset_code', 'Asset code', 'text', '', 'maxlength="100"') +
      field('name', 'Asset name', 'text', '', 'maxlength="200"') +
      field('category', 'Category', 'text', '', 'maxlength="100"') +
      field('purchase_date', 'Purchase date', 'date', today()) +
      field('cost', 'Original cost (NPR)', 'number', '', 'min="0.01" step="0.01"') +
      field('residual_value', 'Residual value (NPR)', 'number', '0', 'min="0" step="0.01"') +
      field(
        'useful_life_months',
        'Useful life (months)',
        'number',
        '60',
        'min="1" max="1200" step="1"',
      ) +
      `<label class="field">Purchase bill (optional)<select name="purchase_bill_id"><option value="">No linked bill</option>${purchaseBills.map((bill) => `<option value="${e(bill.id)}">${e(bill.number)} · ${e(partyName(bill.party_id))}</option>`).join('')}</select></label>` +
      `<label class="field">Location<input name="location" maxlength="300"></label><label class="field">Custodian<input name="custodian" maxlength="200"></label><p class="accounts-note wide">Cost is recorded in the asset register. Link the purchase bill or post an opening/transfer journal so the general ledger agrees with the register.</p>`,
    (body) => context.api('commerce/assets', 'POST', body),
  );
}
function depreciateAssetEditor(asset) {
  const depreciable = Number(asset.cost) - Number(asset.residual_value),
    estimate = Math.min(
      depreciable - Number(asset.accumulated_depreciation),
      depreciable / Number(asset.useful_life_months),
    );
  formModal(
    'Post depreciation · ' + asset.asset_code,
    `<div class="summary-note wide">Estimated straight-line charge: ${money(estimate)}. The system caps the final charge at residual value and posts the balanced journal automatically.</div>` +
      field('depreciation_date', 'Depreciation date', 'date', today()),
    (body) =>
      context.api('commerce/assets/' + asset.id, 'PATCH', { ...body, action: 'Depreciate' }),
  );
}
function adjustmentEditor() {
  formModal(
    'Prepare credit / debit note',
    select(
      'project_id',
      'Project',
      context.projects.map((project) => [project.id, project.name]),
    ) +
      accountPartyPicker() +
      select('transaction_type', 'Related book', [
        ['Purchase', 'Purchase book'],
        ['Sale', 'Sales book'],
      ]) +
      select('adjustment_type', 'Note type', [
        ['Credit note', 'Credit note'],
        ['Debit note', 'Debit note'],
      ]) +
      field('note_number', 'Note number', 'text', '', 'maxlength="100"') +
      field('note_date', 'Note date', 'date', today()) +
      field('net_amount', 'Net amount (NPR)', 'number', '', 'min="0.01" step="0.01"') +
      field('tax_amount', 'VAT amount (NPR)', 'number', '0', 'min="0" step="0.01"') +
      `<label class="field wide">Reason<textarea name="reason" required rows="3" maxlength="1000"></textarea></label><p class="accounts-note wide">A different authorized user must post the note. Posting creates its journal and preserves the preparer/reviewer trail.</p>`,
    (body) => context.api('commerce/adjustments', 'POST', body),
  );
}
function billEditor(type, id, sourcePo, sourceWork) {
  const existing = context.records.bills.find((b) => b.id === id);
  const receivedOrder = (context.records.received_po_queue || []).find((r) => r.id === sourcePo);
  const fromWork = sourceWork || existing?.equipment_log_ids?.length;
  const parties = sourceWork
    ? context.records.parties.filter(
        (party) => party.type === 'Client' || (type === 'Purchase' && party.type === 'Supplier'),
      )
    : context.records.parties;
  if (!context.projects.length) return context.toast('Create or assign a project first.');
  const orders = (context.records.purchase_orders || []).filter(
      (o) =>
        !context.records.bills.some(
          (b) => b.id !== id && b.purchase_order_id === o.id && b.status !== 'Voided',
        ),
    ),
    poField =
      type === 'Purchase' && !fromWork
        ? select(
            'purchase_order_id',
            'Purchase order (optional)',
            [
              ['', 'Direct purchase / no PO'],
              ...orders.map((o) => [o.id, `${o.po_no} · ${o.supplier_name}`]),
            ],
            existing?.purchase_order_id,
            false,
          )
        : '';
  const f = formModal(
    sourcePo
      ? 'Record supplier invoice'
      : (existing ? 'Edit draft ' : 'New ') + type.toLowerCase() + ' bill',
    (existing
      ? select(
          'party_id',
          'Party',
          parties.map((p) => [p.id, p.name]),
          existing.party_id,
        )
      : accountPartyPicker({
          label:
            type === 'Purchase' && !sourceWork
              ? 'Supplier'
              : type === 'Sale'
                ? 'Customer'
                : 'Party',
          addType: type === 'Purchase' ? 'Supplier' : 'Client',
          parties,
        })) +
      select(
        'project_id',
        'Project',
        context.projects.map((p) => [p.id, p.name]),
        existing?.project_id ?? sourceWork?.projectId,
      ) +
      poField +
      field(
        'number',
        type === 'Purchase' ? 'Supplier bill number' : 'Sales bill number',
        'text',
        existing?.number || '',
        'maxlength="80"',
      ) +
      field('bill_date', 'Bill date', 'date', date(existing?.bill_date) || today()) +
      field('due_date', 'Due date', 'date', date(existing?.due_date) || today()) +
      select(
        'vat_category',
        'VAT book classification',
        (type === 'Sale'
          ? ['Unclassified', 'Taxable', 'Exempt', 'Zero-rated']
          : [
              'Unclassified',
              'Taxable',
              'Exempt',
              'Taxable import',
              'Exempt import',
              'Capital taxable',
              'Capital taxable import',
            ]
        ).map((value) => [value, value]),
        existing?.vat_category || 'Unclassified',
      ) +
      (type === 'Purchase'
        ? field(
            'input_tax_claimable',
            'Input VAT claimable (%)',
            'number',
            existing?.input_tax_claimable ?? 0,
            'min="0" max="100" step="0.001"',
          )
        : '') +
      `<div class="bill-lines wide"><div class="section-toolbar"><h2>Bill items</h2><button class="btn secondary" id="add-bill-line" type="button">+ Add item</button></div><div id="bill-lines"></div></div>` +
      field(
        'discount',
        'Bill discount (NPR)',
        'number',
        existing?.discount || '0',
        'min="0" step="0.01"',
      ) +
      field(
        'tax_rate',
        'Tax rate (%)',
        'number',
        existing?.tax_rate || '0',
        'min="0" max="100" step="0.001"',
      ) +
      `<label class="field wide">Notes<textarea name="notes" rows="2" maxlength="2000"></textarea></label><div class="bill-preview wide" id="bill-preview"></div><p class="accounts-note wide">${
        fromWork
          ? 'The approved equipment work logs set the billable quantity. Enter the agreed hourly rate.'
          : 'Linked PO bills are checked against the supplier, accepted GRN quantity and PO value before posting.'
      }</p>`,
    (b) => {
      b.type = type;
      b.lines = [...f.querySelectorAll('.bill-line')].map((row) =>
        Object.fromEntries([...row.querySelectorAll('input')].map((i) => [i.dataset.key, i.value])),
      );
      if (existing) {
        b.project_id = existing.project_id;
        b.party_id = existing.party_id;
      }
      if (sourceWork) {
        b.project_id = sourceWork.projectId;
        b.equipment_log_ids = sourceWork.ids;
      }
      return context.api('commerce/bills' + (id ? '/' + id : ''), id ? 'PATCH' : 'POST', b);
    },
    sourcePo ? 'Save invoice draft' : 'Save record',
    { name: receivedOrder?.supplier_name, pan: receivedOrder?.supplier_pan },
  );
  const add = (line) => {
    const row = document.createElement('div');
    row.className = 'bill-line';
    row.innerHTML = `<label>Description<input data-key="description" required maxlength="300" placeholder="Cement, work item, service…"></label><label>Qty<input data-key="quantity" type="number" min="0.001" step="0.001" value="1" required></label><label>Unit<input data-key="unit" value="nos." required maxlength="30"></label><label>Rate (NPR)<input data-key="rate" type="number" min="0" step="0.001" required value="0"></label><button type="button" class="remove-line" aria-label="Remove item">×</button>`;
    document.querySelector('#bill-lines').append(row);
    if (line) row.querySelectorAll('input').forEach((i) => (i.value = line[i.dataset.key]));
    if (fromWork) {
      row
        .querySelectorAll('[data-key="description"], [data-key="quantity"], [data-key="unit"]')
        .forEach((input) => {
          input.readOnly = true;
        });
      row.querySelector('button').hidden = true;
    }
    row.querySelector('button').onclick = () => {
      if (f.querySelectorAll('.bill-line').length > 1) {
        row.remove();
        preview();
      }
    };
  };
  function preview() {
    const scaled = (value, units) => {
      const integer = Math.round(Number(value) * units);
      return Number.isSafeInteger(integer) && integer > 0 ? BigInt(integer) : 0n;
    };
    const subtotal = [...f.querySelectorAll('.bill-line')].reduce((sum, row) => {
      const quantity = scaled(row.querySelector('[data-key="quantity"]').value, 1000);
      const rate = scaled(row.querySelector('[data-key="rate"]').value, 1000);
      return sum + (quantity * rate + 5000n) / 10000n;
    }, 0n);
    const discount = scaled(f.elements.discount.value, 100);
    const taxable = subtotal > discount ? subtotal - discount : 0n;
    const tax = (taxable * scaled(f.elements.tax_rate.value, 1000) + 50000n) / 100000n;
    document.querySelector('#bill-preview').innerHTML =
      `<span>Subtotal <b>${money(Number(subtotal) / 100)}</b></span><span>Tax <b>${money(Number(tax) / 100)}</b></span><span>Estimated total <b>${money(Number(taxable + tax) / 100)}</b></span>`;
  }
  document.querySelector('#add-bill-line').hidden = Boolean(fromWork);
  document.querySelector('#add-bill-line').onclick = () => {
    if (f.querySelectorAll('.bill-line').length < 100) add();
  };
  f.addEventListener('input', preview);
  const selectLinkedCustomer = () => {
    const linked =
      type === 'Sale' &&
      (context.records.customer_projects || []).find(
        (project) => project.id === f.elements.project_id.value,
      )?.party_id;
    if (linked && parties.some((party) => party.id === linked)) {
      f.elements.party_id.value = linked;
      return true;
    }
    return false;
  };
  if (existing) {
    existing.lines.forEach(add);
    f.elements.party_id.disabled = true;
    f.elements.project_id.disabled = true;
    f.elements.notes.value = existing.notes || '';
  } else if (sourceWork) {
    f.elements.project_id.value = sourceWork.projectId;
    f.elements.project_id.disabled = true;
    const project = context.projects.find((row) => row.id === sourceWork.projectId);
    const matches =
      sourceWork.type === 'Sale' && project
        ? parties.filter((p) => p.name.toLowerCase() === String(project.client || '').toLowerCase())
        : [];
    if (!selectLinkedCustomer() && matches.length === 1) f.elements.party_id.value = matches[0].id;
    f.elements.notes.value = sourceWork.notes;
    add({
      description: sourceWork.description,
      quantity: sourceWork.quantity,
      unit: 'hr',
      rate: sourceWork.rate ?? '',
    });
  } else if (sourcePo) {
    const r = receivedOrder;
    if (!r) return;
    const exact = context.records.parties.filter(
        (p) => p.type === 'Supplier' && p.name.toLowerCase() === r.supplier_name.toLowerCase(),
      ),
      matches = exact.length
        ? exact
        : context.records.parties.filter((p) => {
            const orderPan = String(r.supplier_pan || '')
              .replace(/\s/g, '')
              .toUpperCase();
            return (
              p.type === 'Supplier' &&
              orderPan &&
              p.pan?.replace(/\s/g, '').toUpperCase() === orderPan
            );
          });
    f.elements.party_id.value = matches.length === 1 ? matches[0].id : '';
    f.elements.project_id.value = r.project_id;
    f.elements.purchase_order_id.value = r.id;
    f.elements.tax_rate.value = r.tax_rate || 0;
    f.elements.vat_category.value = Number(r.tax_rate) > 0 ? 'Taxable' : 'Unclassified';
    if (f.elements.input_tax_claimable)
      f.elements.input_tax_claimable.value = Number(r.tax_rate) > 0 ? 100 : 0;
    f.elements.notes.value =
      'PO ' +
      r.po_no +
      ' · GRNs ' +
      r.grns.map((g) => g.grn_no).join(', ') +
      ' · Verified by ' +
      r.verified_by_name;
    add({
      description: r.item_description,
      quantity: r.accepted_quantity,
      unit: r.unit,
      rate: r.unit_rate,
    });
  } else {
    if (type === 'Sale') {
      selectLinkedCustomer();
      f.elements.project_id.addEventListener('change', selectLinkedCustomer);
    }
    add();
  }
  preview();
}
function paymentEditor(billId, advanceProject) {
  if (!context.projects.length) return context.toast('Create or assign a project first.');
  const bill = context.records.bills.find((b) => b.id === billId);
  const advance = advanceProject && {
    project_id: advanceProject.id,
    party_id: advanceProject.party_id,
    direction: 'Received',
  };
  const target = advance
    ? `<p class="summary-note wide">${e(advanceProject.name)} · ${e(partyName(advance.party_id))}</p>`
    : accountPartyPicker({ value: bill?.party_id }) +
      select(
        'project_id',
        'Project',
        context.projects.map((p) => [p.id, p.name]),
        bill?.project_id,
      ) +
      select(
        'direction',
        'Direction',
        [
          ['Paid', 'Paid to party'],
          ['Received', 'Received from party'],
        ],
        bill?.type === 'Sale' ? 'Received' : 'Paid',
      );
  const title = advance
    ? 'Record customer advance'
    : bill
      ? 'Record settlement · ' + e(bill.number)
      : 'Record payment / receipt';
  const f = formModal(
    title,
    target +
      field('payment_date', 'Payment date', 'date', today()) +
      field('amount', 'Amount (NPR)', 'number', bill?.outstanding || '', 'min="0.01" step="0.01"') +
      select(
        'method',
        'Method',
        ['Bank transfer', 'Cash', 'Cheque', 'Wallet'].map((m) => [m, m]),
      ) +
      (bankAccounts().length ? bankPicker() : '') +
      field('reference', 'Unique payment reference / voucher', 'text', '', 'maxlength="100"') +
      (advance
        ? ''
        : '<label class="field">Bill allocation<select name="bill_id" id="payment-bill"><option value="">Advance / unallocated</option></select></label>') +
      (advance
        ? ''
        : '<div id="payment-available-advance" class="summary-note wide" hidden></div>') +
      '<label class="field wide">Notes<textarea name="notes" rows="2" maxlength="2000"></textarea></label>' +
      `<p class="accounts-note wide">${advance ? 'This receipt will appear as an available advance for this customer and project.' : 'Enter a reference you can reconcile with cash or bank records. Recording this entry does not send or transfer money.'}</p>`,
    (body) => context.api('commerce/payments', 'POST', advance ? { ...body, ...advance } : body),
    advance ? 'Save advance' : undefined,
  );
  if (f.elements.bank_account_id) {
    const bank = f.elements.bank_account_id;
    const updateBank = () => {
      const cash = f.elements.method.value === 'Cash';
      bank.disabled = cash;
      bank.required = !cash;
      bank.closest('label').hidden = cash;
    };
    f.elements.method.onchange = updateBank;
    updateBank();
  }
  if (advance) return;
  const notice = f.querySelector('#payment-available-advance');
  function updateAdvanceNotice() {
    const bill = context.records.bills.find((row) => row.id === f.elements.bill_id.value);
    const advances = supplierAdvancesFor(bill);
    notice.hidden = !advances.length;
    if (!advances.length) return;
    const total = advances.reduce((sum, payment) => sum + Number(payment.unallocated), 0);
    notice.innerHTML = `<strong>Supplier advance available · ${money(total)}</strong>
      <p>Review the advance before recording another payment for this bill.</p>
      <button type="button" class="btn secondary" data-review-supplier-advance="${e(bill.id)}">Review advances</button>`;
    notice.querySelector('button').onclick = () => reviewSupplierAdvances(bill.id);
  }
  const update = () => {
    const previous = f.elements.bill_id.value || billId;
    const bs = context.records.bills.filter(
      (b) =>
        b.status === 'Posted' &&
        Number(b.outstanding) > 0 &&
        b.party_id === f.elements.party_id.value &&
        b.project_id === f.elements.project_id.value &&
        (b.type === 'Purchase' ? 'Paid' : 'Received') === f.elements.direction.value,
    );
    f.elements.bill_id.innerHTML =
      '<option value="">Advance / unallocated</option>' +
      bs
        .map(
          (b) =>
            `<option value="${b.id}" ${b.id === previous ? 'selected' : ''}>${e(b.number)} · ${money(b.outstanding)} due</option>`,
        )
        .join('');
    updateAdvanceNotice();
  };
  ['party_id', 'project_id', 'direction'].forEach((k) => (f.elements[k].onchange = update));
  f.elements.bill_id.onchange = updateAdvanceNotice;
  update();
}
function reviewSupplierAdvances(billId) {
  const bill = context.records.bills.find((row) => row.id === billId);
  const advances = supplierAdvancesFor(bill).sort((a, b) =>
    date(a.payment_date).localeCompare(date(b.payment_date)),
  );
  if (!advances.length) return context.toast('No available supplier advances match this bill.');
  const maximum = (payment) => Math.min(Number(bill.outstanding), Number(payment.unallocated));
  const form = formModal(
    'Review supplier advances · ' + e(bill.number),
    `<p class="summary-note wide">${e(partyName(bill.party_id))} · ${e(projectName(bill.project_id))}<br><strong>Bill outstanding ${money(bill.outstanding)}</strong></p>` +
      select(
        'payment_id',
        'Supplier advance',
        advances.map((payment) => [
          payment.id,
          `${payment.reference} · ${date(payment.payment_date)} · ${money(payment.unallocated)} available`,
        ]),
      ) +
      field(
        'amount',
        'Amount to allocate (NPR)',
        'number',
        maximum(advances[0]),
        `min="0.01" max="${maximum(advances[0])}" step="0.01"`,
      ) +
      '<p class="accounts-note wide">Allocating this advance reduces the outstanding bill balance using the recorded payment.</p>',
    (body) => context.api('commerce/allocations', 'POST', { ...body, bill_id: bill.id }),
    'Allocate advance',
  );
  form.elements.payment_id.onchange = () => {
    const payment = advances.find((row) => row.id === form.elements.payment_id.value);
    const limit = maximum(payment);
    form.elements.amount.max = String(limit);
    form.elements.amount.value = String(limit);
  };
}
function allocateEditor(id) {
  const p = context.records.payments.find((p) => p.id === id),
    bs = context.records.bills.filter(
      (b) =>
        b.status === 'Posted' &&
        Number(b.outstanding) > 0 &&
        b.party_id === p.party_id &&
        b.project_id === p.project_id &&
        (b.type === 'Purchase' ? 'Paid' : 'Received') === p.direction,
    );
  if (!bs.length) return context.toast('No matching outstanding bills for this payment.');
  formModal(
    'Allocate advance · ' + p.reference,
    `<div class="summary-note wide">Available: ${money(p.unallocated)} · ${e(partyName(p.party_id))}</div>` +
      select(
        'bill_id',
        'Outstanding bill',
        bs.map((b) => [b.id, b.number + ' · ' + money(b.outstanding) + ' due']),
      ) +
      field(
        'amount',
        'Amount to allocate (NPR)',
        'number',
        Math.min(Number(p.unallocated), Number(bs[0].outstanding)),
        'min="0.01" step="0.01"',
      ),
    (b) => context.api('commerce/allocations', 'POST', { ...b, payment_id: id }),
  );
}
function voidEditor(kind, id) {
  formModal(
    'Void ' + (kind === 'bills' ? 'bill' : 'payment record'),
    '<div class="summary-note wide">Voiding preserves the original record and removes its effect from balances. Voiding a payment reopens its linked bill balances.</div>' +
      field('reason', 'Reason for voiding', 'text', '', 'maxlength="500"'),
    (b) =>
      context.api('commerce/' + kind + '/' + id, 'PATCH', { status: 'Voided', reason: b.reason }),
  );
}
function openDraftBills() {
  const drafts = visibleDrafts();
  if (!drafts.length) return context.toast('No draft bills match these filters.');
  if (drafts.length === 1) return billDetail(drafts[0].id);
  context.modal(
    `<div class="modal-header"><h2>Draft bills awaiting review</h2><button type="button" data-close aria-label="Close">×</button></div>
    <div class="detail-body">${table(
      ['Bill / type', 'Party', 'Project', 'Total', 'Actions'],
      drafts.map((bill) => [
        `<strong>${e(bill.number)}</strong><small>${e(bill.type)} · ${e(date(bill.bill_date))}</small>`,
        e(partyName(bill.party_id)),
        e(projectName(bill.project_id)),
        money(bill.total),
        `<button type="button" class="btn secondary" data-review-draft="${e(bill.id)}" aria-label="Open draft ${e(bill.number)}">Open draft</button>`,
      ]),
    )}</div>
    <div class="modal-footer"><button type="button" class="btn secondary" data-close>Close</button></div>`,
  );
  document.querySelectorAll('[data-review-draft]').forEach((button) => {
    button.onclick = () => billDetail(button.dataset.reviewDraft);
  });
}

function postBillEditor(id) {
  const bill = context.records.bills.find((record) => record.id === id);
  if (bill?.status !== 'Draft') return context.toast('This bill is no longer a draft.');
  const supplierInvoice = bill.type === 'Purchase';
  formModal(
    supplierInvoice ? 'Verify supplier invoice' : 'Post sales bill',
    `<div class="summary-note wide">${supplierInvoice ? 'Verify the supplier invoice against the PO, accepted GRN quantities, rates, supplier, project and tax. Posting creates the payable.' : 'Verify the client, project, quantities, rates and tax. Posting creates the receivable.'}</div>`,
    () => context.api('commerce/bills/' + id, 'PATCH', { status: 'Posted' }),
    supplierInvoice ? 'Verify & post payable' : 'Post receivable',
  );
}

function printBill(title, content) {
  document.querySelector('.bill-print-frame')?.remove();
  const frame = document.createElement('iframe');
  frame.className = 'bill-print-frame';
  frame.title = title;
  frame.tabIndex = -1;
  frame.setAttribute('aria-hidden', 'true');
  frame.srcdoc = `<!doctype html><html lang="en"><head><meta charset="utf-8">
    <title>${e(title)}</title><link rel="stylesheet" href="/commerce.css?v=bill-documents1">
    <style>@page { size: A4; margin: 14mm; }</style>
    </head><body class="bill-print-page">${content}</body></html>`;
  frame.onload = () => {
    const printWindow = frame.contentWindow;
    printWindow.addEventListener('afterprint', () => frame.remove(), { once: true });
    printWindow.focus();
    printWindow.print();
  };
  document.body.append(frame);
}

function billDetail(id) {
  const b = context.records.bills.find((b) => b.id === id);
  if (!b) return context.toast('This bill is no longer available.');
  const party = context.records.parties.find((p) => p.id === b.party_id) || {};
  const branding = context.branding;
  const title = `${b.type} bill · ${b.number}`;
  const settlements = context.records.allocations
    .filter((a) => a.bill_id === id)
    .map((a) => {
      const payment = context.records.payments.find((p) => p.id === a.payment_id);
      return `<li>${e(payment?.reference)} · ${money(a.amount)} · ${e(payment?.status)}</li>`;
    });
  const content = `<article class="print-bill">
    <header class="invoice-top">
      <div>
        <p class="invoice-company">${e(branding.company_name)}</p>
        <p>PAN / VAT ${e(branding.tax_pan || 'Not configured')}</p>
        <h1>${e(title)}</h1>
      </div>
      ${badge(b.status)}
    </header>
    <div class="invoice-parties">
      <section>
        <h2>${b.type === 'Purchase' ? 'Supplier' : 'Customer'}</h2>
        <p><strong>${e(party.name)}</strong></p>
        ${party.address ? `<p>${e(party.address)}</p>` : ''}
        <p>PAN / registration ${e(party.pan || '—')}</p>
        ${party.phone ? `<p>${e(party.phone)}</p>` : ''}
      </section>
      <section>
        <h2>Bill details</h2>
        <dl class="invoice-facts">
          <dt>Bill date</dt><dd>${e(date(b.bill_date))}</dd>
          <dt>Due date</dt><dd>${e(date(b.due_date) || '—')}</dd>
          <dt>Project</dt><dd>${e(projectName(b.project_id))}</dd>
          <dt>VAT classification</dt><dd>${e(b.vat_category || 'Unclassified')}</dd>
        </dl>
      </section>
    </div>
    ${table(
      ['Description', 'Qty', 'Unit', 'Rate', 'Amount'],
      b.lines.map((l) => [
        e(l.description),
        formatQuantity(l.quantity),
        e(l.unit),
        money(l.rate, 3),
        money(l.total),
      ]),
      { print: true },
    )}
    <dl class="invoice-totals">
      <dt>Subtotal</dt><dd>${money(b.subtotal)}</dd>
      <dt>Discount</dt><dd>${money(b.discount)}</dd>
      <dt>Tax (${formatQuantity(b.tax_rate || 0, 3)}%)</dt><dd>${money(b.tax)}</dd>
      <dt class="invoice-total">Total</dt><dd class="invoice-total">${money(b.total)}</dd>
      <dt>Settled</dt><dd>${money(b.settled)}</dd>
      <dt>Outstanding</dt><dd><strong>${money(b.outstanding)}</strong></dd>
    </dl>
    ${b.notes ? `<section class="invoice-section"><h2>Notes</h2><p>${e(b.notes)}</p></section>` : ''}
    ${b.void_reason ? `<section class="invoice-section"><h2>Void reason</h2><p>${e(b.void_reason)}</p></section>` : ''}
    ${linkedEquipmentProof(id)}
    <section class="invoice-section">
      <h2>Linked settlements</h2>
      ${settlements.length ? `<ul>${settlements.join('')}</ul>` : '<p>No payments allocated.</p>'}
    </section>
    <p class="accounts-note">Internal bill record. Tax rates and statutory details must be checked before external issue.</p>
  </article>`;
  context.modal(
    `<div class="modal-header"><h2>${e(title)}</h2><button type="button" data-close aria-label="Close">×</button></div>
    <div class="detail-body bill-detail-body">${content}</div>
    <div class="modal-footer">
      <button type="button" class="btn secondary" id="print-bill">Print / Save PDF</button>
      ${b.status === 'Draft' && context.can('create:bills') ? '<button type="button" class="btn secondary" id="edit-draft-bill">Edit draft</button>' : ''}
      ${b.status === 'Draft' && context.can('post:bills') ? `<button type="button" class="btn" id="review-draft-bill">${b.type === 'Purchase' ? 'Verify & post' : 'Post sales bill'}</button>` : ''}
    </div>`,
  );
  document.querySelector('#print-bill').onclick = () => printBill(title, content);
  document
    .querySelector('#edit-draft-bill')
    ?.addEventListener('click', () => billEditor(b.type, id));
  document.querySelector('#review-draft-bill')?.addEventListener('click', () => postBillEditor(id));
}
function bindAccountMenus(navigation) {
  for (const group of navigation.querySelectorAll('.account-tab-group')) {
    const trigger = group.querySelector('summary');
    const menu = group.querySelector('.account-tab-menu');
    let hoverOpened = false;
    let hovered = false;
    group.addEventListener('pointermove', (event) => {
      if (event.pointerType !== 'mouse' || hovered) return;
      hovered = true;
      if (group.open) return;
      const focusedMenu = document.activeElement?.closest('.account-tab-menu');
      if (focusedMenu && focusedMenu !== menu) return;
      hoverOpened = true;
      group.open = true;
    });
    group.addEventListener('pointerleave', () => {
      hovered = false;
      if (hoverOpened && !menu.contains(document.activeElement)) group.open = false;
    });
    trigger.addEventListener('click', (event) => {
      if (hoverOpened && group.open) {
        event.preventDefault();
        hoverOpened = false;
      }
    });
    group.addEventListener('toggle', () => {
      if (!group.open) {
        hoverOpened = false;
        return;
      }
      menu.style.removeProperty('--accounts-menu-shift');
      const overflow =
        menu.getBoundingClientRect().right - navigation.getBoundingClientRect().right;
      if (overflow > 0) menu.style.setProperty('--accounts-menu-shift', `${-overflow}px`);
    });
    group.addEventListener('focusout', (event) => {
      if (event.relatedTarget && !group.contains(event.relatedTarget)) group.open = false;
    });
    group.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !group.open) return;
      event.preventDefault();
      group.open = false;
      trigger.focus();
    });
  }
  navigation.closest('.layout')?.addEventListener('pointerdown', (event) => {
    if (!navigation.contains(event.target)) {
      const openGroup = navigation.querySelector('.account-tab-group[open]');
      if (openGroup) openGroup.open = false;
    }
  });
}

function bindSavedAccountsViews() {
  const menu = document.querySelector('#accounts-saved-views');
  if (!menu) return;
  const form = menu.querySelector('form');
  const trigger = menu.querySelector('summary');
  const render = () => {
    context.render();
    document.querySelector('#accounts-saved-views > summary')?.focus({ preventScroll: true });
  };
  form.onsubmit = (event) => {
    event.preventDefault();
    const name = form.elements.name.value.trim();
    const views = readSavedAccountsViews(context.user.id);
    const duplicate = views.some((view) => view.name.toLowerCase() === name.toLowerCase());
    if (!name || duplicate) {
      const error = form.querySelector('[role="alert"]');
      error.textContent = duplicate ? 'A view already uses this name.' : 'Enter a view name.';
      error.hidden = false;
      form.elements.name.focus();
      return;
    }
    const view = {
      name,
      section,
      query,
      layout: accountsLayout,
      projectId: projectFilter,
      partyId: partyFilter,
      bankId: bankSelection,
      customerId: customerSelection,
      from: accountFrom,
      to: accountTo,
      datePreset: accountDatePreset,
      paymentView,
      purchaseDueWindow,
      ...(document.querySelector('#ledger-period-from')
        ? { ledgerDates: [ledgerFrom, ledgerTo], ledgerAccount }
        : {}),
      ...(section === 'Tax & statutory reports' ? { taxDates: [taxFrom, taxTo] } : {}),
      ...(section === 'Bank reconciliation' ? { bankFilter } : {}),
      ...(section === 'Financial year' ? { financialYear } : {}),
    };
    if (saveAccountsViews([...views, view])) {
      render();
      context.toast('Saved view added');
    }
  };
  menu.querySelectorAll('[data-open-accounts-view]').forEach((button) => {
    button.onclick = () => {
      if (openSavedAccountsView(savedAccountsViews[button.dataset.openAccountsView])) render();
    };
  });
  menu.querySelectorAll('[data-remove-accounts-view]').forEach((button) => {
    button.onclick = () => {
      const { name } = savedAccountsViews[button.dataset.removeAccountsView];
      if (
        saveAccountsViews(
          readSavedAccountsViews(context.user.id).filter((view) => view.name !== name),
        )
      )
        render();
    };
  });
  menu.onkeydown = (event) => {
    if (event.key !== 'Escape' || !menu.open) return;
    event.stopPropagation();
    menu.open = false;
    trigger.focus();
  };
  menu.closest('.layout')?.addEventListener('pointerdown', (event) => {
    if (!menu.contains(event.target)) menu.open = false;
  });
}

export function bindCommerce() {
  clearInterval(receiptPoll);
  if (context)
    bindExpenseReview({
      ...context,
      records: {
        fuel: context.records.fuel_expenses,
        maintenance: context.records.maintenance_expenses,
        reviews: context.records.equipment_expense_reviews,
        bills: context.records.bills,
        parties: context.records.parties,
      },
    });
  if (!context || !context.can('view:commerce')) return;
  document.querySelector('#open-draft-bills')?.addEventListener('click', openDraftBills);
  document.querySelector('#new-day-expense')?.addEventListener('click', () => {
    formModal(
      'Record day-to-day expense',
      select(
        'project_id',
        'Project',
        context.projects.map((project) => [project.id, project.name]),
      ) +
        field('expense_date', 'Expense date', 'date', today()) +
        select(
          'category',
          'Expense category',
          ['Materials', 'Labour', 'Equipment', 'Transport', 'Subcontractor', 'Office', 'Other'].map(
            (category) => [category, category],
          ),
        ) +
        field('amount', 'Amount (NPR)', 'number', '', 'min="0.01" step="0.01"') +
        '<label class="field wide">Description / purpose<textarea name="description" rows="3" maxlength="1000" required></textarea></label><p class="accounts-note wide">This is submitted as Pending. An authorized reviewer must approve or reject it.</p>',
      (body) => context.api('expenses', 'POST', body),
      'Submit for approval',
    );
  });
  document.querySelectorAll('[data-expense-payment]').forEach((button) => {
    button.onclick = () => {
      const expense = context.records.expenses.find(
        (row) => row.id === button.dataset.expensePayment,
      );
      if (expense) openExpensePayment({ ...context, expense });
    };
  });
  document.querySelectorAll('[data-day-expense-review]').forEach((button) => {
    button.addEventListener('click', () => {
      const [id, status] = button.dataset.dayExpenseReview.split(':'),
        expense = (context.records.expenses || []).find((record) => record.id === id);
      if (!expense) return context.toast('Expense is no longer available. Refresh the register.');
      formModal(
        `${status} expense`,
        `<div class="summary-note wide"><strong>${e(expense.category)} · ${money(expense.amount)}</strong><br>${e(expense.description)}<br>${e(projectName(expense.project_id))}</div><label class="field wide">${status === 'Rejected' ? 'Rejection reason' : 'Approval note'}<textarea name="note" rows="3" maxlength="1000" ${status === 'Rejected' ? 'required' : ''}></textarea></label><p class="accounts-note wide">The decision, reviewer and time are retained.</p>`,
        (body) => context.api('expenses/' + id, 'PATCH', { status, note: body.note || '' }),
        status,
      );
    });
  });
  document
    .querySelectorAll('[data-refresh-receipts]')
    .forEach((b) => (b.onclick = () => context.refresh()));
  const navigation = document.querySelector('#accounts-navigation');
  if (navigation && context.api)
    receiptPoll = setInterval(async () => {
      if (!navigation.isConnected) {
        clearInterval(receiptPoll);
        return;
      }
      if (
        document.hidden ||
        document.querySelector('.modal') ||
        navigation.querySelector('details[open]') ||
        document.querySelector('#accounts-saved-views[open]') ||
        document.activeElement?.matches('input,textarea,select')
      )
        return;
      try {
        const updated = await context.api('commerce');
        if (
          !navigation.isConnected ||
          document.querySelector('.modal') ||
          navigation.querySelector('details[open]') ||
          document.querySelector('#accounts-saved-views[open]') ||
          document.activeElement?.closest('#accounts-filter-panel')
        )
          return;
        if (
          JSON.stringify(updated.received_po_queue || []) !==
            JSON.stringify(context.records.received_po_queue || []) ||
          JSON.stringify(updated.site_material_receipts || []) !==
            JSON.stringify(context.records.site_material_receipts || [])
        ) {
          Object.assign(context.records, updated);
          context.onUpdate?.(updated);
          context.render();
        }
      } catch {}
    }, 20000);
  document.querySelectorAll('[data-account-receipts]').forEach(
    (b) =>
      (b.onclick = () => {
        selectAccountSection('Received POs');
        context.render();
      }),
  );
  document.querySelector('[data-account-site-receipts]')?.addEventListener('click', () => {
    selectAccountSection('Site receipts', '');
    context.render();
  });
  document
    .querySelectorAll('[data-po-invoice]')
    .forEach((b) => (b.onclick = () => billEditor('Purchase', null, b.dataset.poInvoice)));
  document.querySelectorAll('[data-received-po-view]').forEach(
    (b) =>
      (b.onclick = () => {
        const r = context.records.received_po_queue.find((r) => r.id === b.dataset.receivedPoView);
        if (!r) {
          context.toast(
            'This received purchase order is no longer available. Refreshing accounts…',
          );
          return context.refresh();
        }
        context.modal(
          `<div class="modal-header"><div><h2>${e(r.po_no)} · PO and GRN review</h2><p>${e(r.stage)}</p></div><button type="button" data-close aria-label="Close review">×</button></div><div class="detail-body received-po-review"><div class="received-po-facts"><div><span>Supplier</span><strong>${e(r.supplier_name)}</strong></div><div><span>Project</span><strong>${e(projectName(r.project_id))}</strong></div><div><span>Material</span><strong>${e(r.item_description)}</strong></div><div><span>PO quantity</span><strong>${formatQuantity(r.quantity)} ${e(r.unit)}</strong></div><div><span>Accepted by store</span><strong>${formatQuantity(r.accepted_quantity)} ${e(r.unit)}</strong></div><div><span>Expected accepted value</span><strong>${money(r.expected_total)}</strong></div></div>${table(
            ['GRN / date', 'Accepted / rejected', 'Challan / store', 'Verified by / note'],
            r.grns.map((g) => [
              e(g.grn_no) + '<small>' + date(g.receipt_date) + '</small>',
              formatQuantity(g.accepted_quantity) + ' / ' + formatQuantity(g.rejected_quantity),
              e(g.challan_no || '—') + '<small>' + e(g.store_location) + '</small>',
              e(g.received_by_name) + '<small>' + e(g.inspection_note) + '</small>',
            ]),
          )}</div><div class="modal-footer">${!r.bill_id && context.can('create:bills') ? '<button type="button" class="btn" id="review-po-record-invoice">Record supplier invoice</button>' : ''}${r.bill_id ? '<button type="button" class="btn secondary" id="review-po-open-invoice">View supplier invoice</button>' : ''}${r.bill_status === 'Draft' && context.can('post:bills') ? '<button type="button" class="btn" id="review-po-verify-invoice">Verify invoice & post payable</button>' : ''}<button type="button" class="btn secondary" data-close>Close</button></div>`,
        );
        document.querySelector('#review-po-record-invoice')?.addEventListener('click', () => {
          context.close();
          billEditor('Purchase', null, r.id);
        });
        document.querySelector('#review-po-open-invoice')?.addEventListener('click', () => {
          context.close();
          billDetail(r.bill_id);
        });
        document.querySelector('#review-po-verify-invoice')?.addEventListener('click', () => {
          context.close();
          const button = [...document.querySelectorAll('[data-bill-post]')].find(
            (candidate) => candidate.dataset.billPost === r.bill_id,
          );
          if (button) button.click();
          else {
            selectAccountSection('Purchases');
            context.render();
          }
        });
      }),
  );
  document.querySelector('#accounts-section-picker')?.addEventListener('change', (event) => {
    selectAccountSection(event.target.value);
    context.render();
    document.querySelector('#accounts-section-picker')?.focus({ preventScroll: true });
  });
  document.querySelectorAll('[data-account-tab]').forEach(
    (b) =>
      (b.onclick = () => {
        selectAccountSection(b.dataset.accountTab);
        context.render();
        document
          .querySelector(
            '.account-tab-group summary.active, [data-account-tab="Overview"][aria-current]',
          )
          ?.focus({ preventScroll: true });
      }),
  );
  if (navigation) bindAccountMenus(navigation);
  bindSavedAccountsViews();
  const layoutButtons = document.querySelectorAll('[data-accounts-layout]');
  for (const button of layoutButtons) {
    button.onclick = () => {
      accountsLayout = button.dataset.accountsLayout;
      document.querySelector('#accounts-records').dataset.accountsView = accountsLayout;
      for (const choice of layoutButtons)
        choice.setAttribute('aria-pressed', String(choice === button));
      rememberAccountsView(context.user, context.records);
    };
  }
  const filterToggle = document.querySelector('#accounts-filter-toggle');
  if (filterToggle) {
    const panel = document.querySelector('#accounts-filter-panel');
    const showFilters = (open) => {
      filtersOpen = open;
      filterToggle.setAttribute('aria-expanded', String(open));
      panel.hidden = !open;
    };
    filterToggle.onclick = () => showFilters(!filtersOpen);
    panel.onkeydown = (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.stopPropagation();
      showFilters(false);
      filterToggle.focus();
    };
  }
  document.querySelectorAll('[data-account-stat]').forEach((button) => {
    button.onclick = () => {
      const action = button.dataset.accountStat;
      const paid = action === 'paid';
      selectAccountSection(paid ? 'Payments' : 'Purchases');
      if (paid) paymentView = 'posted-outgoing';
      else purchaseDueWindow = action;
      context.render();
      const focus = filtersOpen
        ? paid
          ? '#accounts-payment-view'
          : '#accounts-purchase-due'
        : '#accounts-filter-toggle';
      document.querySelector(focus)?.focus({ preventScroll: true });
    };
  });
  const yearForm = document.querySelector('#financial-year-form');
  if (yearForm) {
    yearForm.onsubmit = (event) => {
      event.preventDefault();
      const { bsYear, from, to } = yearForm.elements;
      if (to.valueAsNumber <= from.valueAsNumber) {
        const error = yearForm.querySelector('[role="alert"]');
        error.textContent = 'Choose a closing date after the start date.';
        error.hidden = false;
        to.focus();
        return;
      }
      financialYear = { bsYear: bsYear.value, from: from.value, to: to.value };
      context.render();
      document.querySelector('#year-closing-title')?.focus();
    };
  }
  document.querySelector('#accounts-payment-view')?.addEventListener('change', (event) => {
    paymentView = event.target.value;
    context.render();
    document.querySelector('#accounts-payment-view')?.focus({ preventScroll: true });
  });
  document.querySelector('#accounts-purchase-due')?.addEventListener('change', (event) => {
    purchaseDueWindow = event.target.value;
    context.render();
    document.querySelector('#accounts-purchase-due')?.focus({ preventScroll: true });
  });
  const dates = document.querySelector('#accounts-date-filter');
  if (dates) {
    const applyDates = (from, to, focus, preset = '') => {
      accountFrom = from;
      accountTo = to;
      accountDatePreset = preset;
      context.render();
      document.querySelector(focus)?.focus({ preventScroll: true });
    };
    dates.onsubmit = (event) => {
      event.preventDefault();
      const from = dates.elements.from.value;
      const to = dates.elements.to.value;
      if (from && to && from > to) {
        const error = dates.querySelector('[role="alert"]');
        error.textContent = 'Choose a through date on or after the from date.';
        error.hidden = false;
        dates.elements.to.focus();
        return;
      }
      applyDates(from, to, '#accounts-date-filter button[type="submit"]');
    };
    dates.querySelector('#accounts-this-month').onclick = () => {
      applyDates(...currentMonthDates(), '#accounts-this-month', 'this-month');
    };
    dates.querySelector('#accounts-all-dates').onclick = () => {
      applyDates('', '', '#accounts-all-dates');
    };
  }
  document.querySelector('#new-ledger-account')?.addEventListener('click', ledgerAccountEditor);
  document.querySelector('#new-journal')?.addEventListener('click', journalEditor);
  document
    .querySelector('#new-accounting-period')
    ?.addEventListener('click', accountingPeriodEditor);
  document.querySelector('#new-tds-entry')?.addEventListener('click', tdsEditor);
  document.querySelector('#new-bank-line')?.addEventListener('click', bankLineEditor);
  document.querySelector('#new-bank-account')?.addEventListener('click', bankAccountEditor);
  document.querySelectorAll('[data-bank-directory]').forEach((button) => {
    button.onclick = () => {
      selectAccountSection('Bank accounts');
      query = '';
      context.render();
    };
  });
  document.querySelectorAll('[data-bank-account]').forEach((button) => {
    button.onclick = () => {
      selectAccountSection('Bank accounts');
      bankSelection = button.dataset.bankAccount;
      context.render();
    };
  });
  document
    .querySelector('#bank-account-number')
    ?.addEventListener('click', () => bankAccountNumberEditor(bankSelection));
  document.querySelector('#bank-view-all-dates')?.addEventListener('click', () => {
    const bank = bankAccounts().find((row) => row.id === bankSelection);
    const relevantVouchers = new Set(
      (context.records.journal_lines || [])
        .filter((line) => line.account_id === bank.ledger_account_id)
        .map((line) => line.voucher_id),
    );
    const dates = [
      today(),
      ...(context.records.journal_vouchers || [])
        .filter((row) => row.status === 'Posted' && relevantVouchers.has(row.id))
        .map((row) => date(row.voucher_date)),
      ...(context.records.bank_statement_lines || [])
        .filter((line) => line.bank_account_id === bank.id)
        .map((line) => date(line.statement_date)),
    ].sort();
    ledgerFrom = dates[0];
    ledgerTo = dates.at(-1);
    context.render();
  });
  document.querySelector('#new-bank-transfer')?.addEventListener('click', bankTransferEditor);
  document
    .querySelector('#new-finance-instrument')
    ?.addEventListener('click', () => financeEditor());
  document.querySelector('#import-bank-statement')?.addEventListener('click', bankImportEditor);
  document.querySelector('#reconcile-bank-period')?.addEventListener('click', reconciliationEditor);
  document.querySelector('#bank-account-filter')?.addEventListener('change', (event) => {
    bankFilter = event.target.value;
    context.render();
  });
  document.querySelectorAll('[data-finance-edit]').forEach((button) => {
    button.onclick = () =>
      financeEditor(
        context.records.finance_instruments.find((row) => row.id === button.dataset.financeEdit),
      );
  });
  document.querySelectorAll('[data-finance-document]').forEach((button) => {
    button.onclick = () => financeDocumentEditor(button.dataset.financeDocument);
  });
  document.querySelectorAll('[data-finance-history]').forEach((button) => {
    button.onclick = () => financeHistory(button.dataset.financeHistory);
  });
  document.querySelectorAll('[data-bank-unmatch]').forEach((button) => {
    button.onclick = () =>
      formModal(
        'Unmatch bank transaction',
        '<p class="wide">The book entry and statement transaction will be available for matching again.</p>',
        () =>
          context.api('commerce/bank-transactions/' + button.dataset.bankUnmatch, 'PATCH', {
            unmatch: true,
          }),
        'Unmatch',
      );
  });
  document.querySelectorAll('[data-bank-review]').forEach((button) => {
    button.onclick = () => {
      const [id, action] = button.dataset.bankReview.split(':');
      const reopen = action === 'reopen';
      formModal(
        reopen ? 'Reopen reconciliation' : 'Approve reconciliation',
        reopen
          ? field('reason', 'Reason for reopening', 'text', '', 'maxlength="500"')
          : '<p class="wide">Approve the reviewed statement and ledger balances for this period.</p>',
        (body) => context.api('commerce/bank-reconciliations/' + id, 'PATCH', { ...body, action }),
        reopen ? 'Reopen' : 'Approve',
      );
    };
  });
  document.querySelector('#new-fixed-asset')?.addEventListener('click', fixedAssetEditor);
  document.querySelector('#new-adjustment')?.addEventListener('click', adjustmentEditor);
  document.querySelectorAll('[data-depreciate-asset]').forEach((button) => {
    button.onclick = () => {
      const asset = (context.records.fixed_assets || []).find(
        (item) => item.id === button.dataset.depreciateAsset,
      );
      if (asset) depreciateAssetEditor(asset);
    };
  });
  document.querySelectorAll('[data-post-adjustment]').forEach((button) => {
    button.onclick = () =>
      formModal(
        'Post credit / debit note',
        '<div class="summary-note wide">Posting creates the final general-ledger entry. The posting user must be different from the preparer.</div>',
        () =>
          context.api('commerce/adjustments/' + button.dataset.postAdjustment, 'PATCH', {
            status: 'Posted',
          }),
      );
  });
  document.querySelectorAll('[data-period-action]').forEach((button) => {
    button.onclick = () => {
      const [id, status] = button.dataset.periodAction.split(':');
      formModal(
        status === 'Closed' ? 'Close accounting period' : 'Reopen accounting period',
        `<div class="summary-note wide">${status === 'Closed' ? 'Closing blocks new transactions dated inside this period.' : 'Reopening is restricted to directors and must be justified.'}</div><label class="field wide">${status === 'Closed' ? 'Close note' : 'Reopen reason'}<textarea name="note" required rows="4" maxlength="1000"></textarea></label>`,
        (body) => context.api('commerce/periods/' + id, 'PATCH', { ...body, status }),
      );
    };
  });
  document.querySelectorAll('[data-tds-action]').forEach((button) => {
    button.onclick = () => {
      const [id, status] = button.dataset.tdsAction.split(':'),
        entry = (context.records.tds_entries || []).find((item) => item.id === id);
      if (entry) tdsActionEditor(entry, status);
    };
  });
  document.querySelectorAll('[data-bank-match]').forEach((button) => {
    button.onclick = () => {
      const line = (context.records.bank_statement_lines || []).find(
        (item) => item.id === button.dataset.bankMatch,
      );
      if (line) bankMatchEditor(line);
    };
  });
  document.querySelectorAll('[data-journal-action]').forEach((button) => {
    button.onclick = () => {
      const [id, status] = button.dataset.journalAction.split(':');
      formModal(
        status === 'Posted' ? 'Post journal voucher' : 'Void journal voucher',
        `<div class="summary-note wide">${status === 'Posted' ? 'Posting makes this balanced voucher part of the general ledger. The preparer cannot post their own voucher.' : 'The original voucher and audit trail remain visible, but it is excluded from ledger reports.'}</div>${status === 'Voided' ? field('reason', 'Void reason', 'text', '', 'maxlength="500"') : ''}`,
        (body) => context.api('commerce/journals/' + id, 'PATCH', { ...body, status }),
      );
    };
  });
  document.querySelectorAll('[data-account-add]').forEach(
    (b) =>
      (b.onclick = () => {
        const kind = b.dataset.accountAdd;
        if (kind === 'party') partyEditor();
        else if (kind === 'supplier' || kind === 'customer')
          partyEditor(undefined, kind === 'supplier' ? 'Supplier' : 'Client');
        else if (kind === 'payment') paymentEditor();
        else billEditor(kind === 'purchase' ? 'Purchase' : 'Sale');
      }),
  );
  document
    .querySelectorAll('[data-party-edit]')
    .forEach((b) => (b.onclick = () => partyEditor(b.dataset.partyEdit)));
  document.querySelectorAll('[data-customer-detail]').forEach((button) => {
    button.onclick = () => {
      customerSelection = button.dataset.customerDetail;
      context.render();
    };
  });
  document.querySelector('[data-customer-return]')?.addEventListener('click', () => {
    customerSelection = '';
    context.render();
  });
  document
    .querySelectorAll('[data-customer-link-project], [data-customer-add-project]')
    .forEach((button) => {
      button.onclick = () =>
        projectCustomerEditor(
          button.dataset.customerLinkProject,
          button.dataset.customerAddProject,
        );
    });
  document.querySelectorAll('[data-customer-advance-project]').forEach((button) => {
    button.onclick = () => {
      const project = (context.records.customer_projects || []).find(
        (row) =>
          row.id === button.dataset.customerAdvanceProject && row.party_id === customerSelection,
      );
      if (project) paymentEditor(undefined, project);
    };
  });
  document
    .querySelectorAll('[data-customer-plan-project], [data-customer-plan-edit]')
    .forEach((button) => {
      button.onclick = () =>
        customerPlanEditor(button.dataset.customerPlanProject, button.dataset.customerPlanEdit);
    });
  document.querySelectorAll('[data-party-ledger]').forEach(
    (b) =>
      (b.onclick = () => {
        partyFilter = b.dataset.partyLedger;
        selectAccountSection('Party ledger');
        context.render();
      }),
  );
  document.querySelectorAll('[data-bill-edit]').forEach(
    (b) =>
      (b.onclick = () => {
        const bill = context.records.bills.find((r) => r.id === b.dataset.billEdit);
        billEditor(bill.type, bill.id);
      }),
  );
  document
    .querySelectorAll('[data-bill-view]')
    .forEach((b) => (b.onclick = () => billDetail(b.dataset.billView)));
  document
    .querySelectorAll('[data-bill-pay]')
    .forEach((b) => (b.onclick = () => paymentEditor(b.dataset.billPay)));
  document.querySelectorAll('[data-review-supplier-advance]').forEach((button) => {
    button.onclick = () => reviewSupplierAdvances(button.dataset.reviewSupplierAdvance);
  });
  document
    .querySelectorAll('[data-account-void]')
    .forEach((b) => (b.onclick = () => voidEditor(...b.dataset.accountVoid.split(':'))));
  document
    .querySelectorAll('[data-payment-allocate]')
    .forEach((b) => (b.onclick = () => allocateEditor(b.dataset.paymentAllocate)));
  document
    .querySelectorAll('[data-bill-post]')
    .forEach((b) => (b.onclick = () => postBillEditor(b.dataset.billPost)));
  const sf = document.querySelector('#accounts-search');
  if (sf)
    sf.oninput = (ev) => {
      const pos = ev.target.selectionStart;
      query = ev.target.value;
      context.render();
      const input = document.querySelector('#accounts-search');
      input.focus();
      input.setSelectionRange(pos, pos);
    };
  const pf = document.querySelector('#accounts-project');
  if (pf)
    pf.onchange = (ev) => {
      projectFilter = ev.target.value;
      context.render();
      document.querySelector('#accounts-project')?.focus({ preventScroll: true });
    };
  const party = document.querySelector('#accounts-party');
  if (party)
    party.onchange = (ev) => {
      partyFilter = ev.target.value;
      context.render();
      document.querySelector('#accounts-party')?.focus({ preventScroll: true });
    };
  const exp = document.querySelector('#accounts-export');
  if (exp) exp.onclick = exportAccounts;
  const taxFromInput = document.querySelector('#tax-period-from'),
    taxToInput = document.querySelector('#tax-period-to');
  if (taxFromInput)
    taxFromInput.onchange = () => {
      taxFrom = taxFromInput.value;
      context.render();
    };
  if (taxToInput)
    taxToInput.onchange = () => {
      taxTo = taxToInput.value;
      context.render();
    };
  document
    .querySelectorAll('[data-tax-export]')
    .forEach((button) => (button.onclick = () => exportTaxReport(button.dataset.taxExport)));
  const ledgerFromInput = document.querySelector('#ledger-period-from'),
    ledgerToInput = document.querySelector('#ledger-period-to'),
    ledgerAccountInput = document.querySelector('#ledger-account-filter');
  if (ledgerFromInput)
    ledgerFromInput.onchange = () => {
      ledgerFrom = ledgerFromInput.value;
      context.render();
    };
  if (ledgerToInput)
    ledgerToInput.onchange = () => {
      ledgerTo = ledgerToInput.value;
      context.render();
    };
  if (ledgerAccountInput)
    ledgerAccountInput.onchange = () => {
      ledgerAccount = ledgerAccountInput.value;
      context.render();
    };
}
const csvCell = (value) =>
  '"' +
  String(value ?? '')
    .replace(/^[=+@\-]/, "'$&")
    .replaceAll('"', '""') +
  '"';
function downloadCsv(filename, headers, rows) {
  const csv = [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n'),
    url = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' })),
    link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
function exportTaxReport(kind) {
  if (!taxFrom || !taxTo || taxTo < taxFrom) return context.toast('Select a valid tax period.');
  const party = (bill) => context.records.parties.find((item) => item.id === bill.party_id) || {},
    value = (bill, category) =>
      bill.vat_category === category ? netValue(bill).toFixed(2) : '0.00',
    period = taxFrom + '-to-' + taxTo;
  if (kind === 'sales') {
    const bills = taxPeriodBills('Sale'),
      notes = taxPeriodAdjustments('Sale');
    if (!bills.length && !notes.length)
      return context.toast('No posted sales records in this period.');
    downloadCsv(
      'sales-book-' + period + '.csv',
      [
        'Invoice date',
        'Invoice number',
        'Buyer',
        'Buyer PAN/VAT',
        'Total sales',
        'Exempt sales',
        'Zero-rated sales/export',
        'Taxable sales value',
        'Output VAT',
        'VAT classification',
        'Project',
      ],
      [
        ...bills.map((bill) => [
          date(bill.bill_date),
          bill.number,
          party(bill).name,
          party(bill).pan,
          Number(bill.total).toFixed(2),
          value(bill, 'Exempt'),
          value(bill, 'Zero-rated'),
          vatTaxable.has(bill.vat_category) ? netValue(bill).toFixed(2) : '0.00',
          vatTaxable.has(bill.vat_category) ? Number(bill.tax).toFixed(2) : '0.00',
          bill.vat_category,
          projectName(bill.project_id),
        ]),
        ...notes.map((note) => {
          const sign = adjustmentSign(note),
            p = context.records.parties.find((item) => item.id === note.party_id) || {};
          return [
            date(note.note_date),
            note.note_number,
            p.name,
            p.pan,
            (sign * Number(note.total_amount)).toFixed(2),
            '0.00',
            '0.00',
            (sign * Number(note.net_amount)).toFixed(2),
            (sign * Number(note.tax_amount)).toFixed(2),
            note.adjustment_type,
            projectName(note.project_id),
          ];
        }),
      ],
    );
    return;
  }
  if (kind === 'purchases') {
    const bills = taxPeriodBills('Purchase'),
      notes = taxPeriodAdjustments('Purchase');
    if (!bills.length && !notes.length)
      return context.toast('No posted purchase records in this period.');
    downloadCsv(
      'purchase-book-' + period + '.csv',
      [
        'Invoice date',
        'Invoice number',
        'Supplier',
        'Supplier PAN/VAT',
        'Total purchase',
        'Exempt purchase',
        'Taxable purchase value',
        'Purchase VAT',
        'Taxable import value',
        'Import VAT',
        'Capital taxable purchase/import',
        'Capital VAT',
        'Input VAT claimable percent',
        'Claimable input VAT',
        'VAT classification',
        'Project',
      ],
      [
        ...bills.map((bill) => {
          const category = bill.vat_category,
            taxable = vatTaxable.has(category),
            imported = category.includes('import'),
            capital = category.startsWith('Capital'),
            tax = taxable ? Number(bill.tax) : 0;
          return [
            date(bill.bill_date),
            bill.number,
            party(bill).name,
            party(bill).pan,
            Number(bill.total).toFixed(2),
            ['Exempt', 'Exempt import'].includes(category) ? netValue(bill).toFixed(2) : '0.00',
            taxable && !imported && !capital ? netValue(bill).toFixed(2) : '0.00',
            taxable && !imported && !capital ? tax.toFixed(2) : '0.00',
            taxable && imported && !capital ? netValue(bill).toFixed(2) : '0.00',
            taxable && imported && !capital ? tax.toFixed(2) : '0.00',
            capital ? netValue(bill).toFixed(2) : '0.00',
            capital ? tax.toFixed(2) : '0.00',
            Number(bill.input_tax_claimable || 0).toFixed(3),
            ((tax * Number(bill.input_tax_claimable || 0)) / 100).toFixed(2),
            category,
            projectName(bill.project_id),
          ];
        }),
        ...notes.map((note) => {
          const sign = adjustmentSign(note),
            p = context.records.parties.find((item) => item.id === note.party_id) || {};
          return [
            date(note.note_date),
            note.note_number,
            p.name,
            p.pan,
            (sign * Number(note.total_amount)).toFixed(2),
            '0.00',
            (sign * Number(note.net_amount)).toFixed(2),
            (sign * Number(note.tax_amount)).toFixed(2),
            '0.00',
            '0.00',
            '0.00',
            '0.00',
            '100.00',
            (sign * Number(note.tax_amount)).toFixed(2),
            note.adjustment_type,
            projectName(note.project_id),
          ];
        }),
      ],
    );
    return;
  }
  const sales = taxPeriodBills('Sale'),
    purchases = taxPeriodBills('Purchase'),
    salesNotes = taxPeriodAdjustments('Sale'),
    purchaseNotes = taxPeriodAdjustments('Purchase'),
    output =
      sales
        .filter((bill) => vatTaxable.has(bill.vat_category))
        .reduce((sum, bill) => sum + Number(bill.tax), 0) +
      salesNotes.reduce((sum, note) => sum + adjustmentSign(note) * Number(note.tax_amount), 0),
    input =
      purchases
        .filter((bill) => vatTaxable.has(bill.vat_category))
        .reduce(
          (sum, bill) => sum + (Number(bill.tax) * Number(bill.input_tax_claimable || 0)) / 100,
          0,
        ) +
      purchaseNotes.reduce((sum, note) => sum + adjustmentSign(note) * Number(note.tax_amount), 0);
  downloadCsv(
    'vat-working-paper-' + period + '.csv',
    ['Field', 'Value'],
    [
      ['Company', context.branding.company_name],
      ['PAN/VAT', context.branding.tax_pan || 'NOT CONFIGURED'],
      ['Tax office', context.branding.tax_office || 'NOT CONFIGURED'],
      ['Filing frequency', context.branding.vat_filing_frequency || 'Monthly'],
      ['Period from', taxFrom],
      ['Period to', taxTo],
      [
        'Taxable sales value',
        sales
          .filter((b) => vatTaxable.has(b.vat_category))
          .reduce((s, b) => s + netValue(b), 0)
          .toFixed(2),
      ],
      ['Output VAT', output.toFixed(2)],
      [
        'Taxable purchase/import value',
        purchases
          .filter((b) => vatTaxable.has(b.vat_category))
          .reduce((s, b) => s + netValue(b), 0)
          .toFixed(2),
      ],
      ['Claimable input VAT', input.toFixed(2)],
      ['Posted sales credit/debit notes', salesNotes.length],
      ['Posted purchase credit/debit notes', purchaseNotes.length],
      ['Indicative VAT payable/(credit)', (output - input).toFixed(2)],
      [
        'Unclassified posted bills',
        [...sales, ...purchases].filter((b) => b.vat_category === 'Unclassified').length,
      ],
      [
        'Disclaimer',
        'Working paper only; reconcile previous credit, adjustments and IRD submission separately.',
      ],
    ],
  );
}
function exportAccounts() {
  if (section === 'Customers') {
    if (customerSelection) {
      const plans = (context.records.customer_payment_plans || []).filter(
        (plan) =>
          plan.party_id === customerSelection &&
          (!projectFilter || plan.project_id === projectFilter),
      );
      return downloadCsv(
        'customer-payment-schedule.csv',
        ['Payment', 'Project', 'Expected date', 'Estimated', 'Expected amount', 'Status'],
        plans.map((plan) => [
          plan.description,
          projectName(plan.project_id),
          plan.target_date,
          plan.estimated ? 'Yes' : 'No',
          plan.expected_amount,
          customerPlanStatus(plan),
        ]),
      );
    }
    const { customers, projects, unlinked } = customerDirectory();
    return downloadCsv(
      'customers.csv',
      ['Customer', 'Projects', 'PAN', 'Email', 'Phone', 'Record'],
      [
        ...customers.map((party) => [
          party.name,
          projects
            .filter((p) => p.party_id === party.id)
            .map((p) => p.name)
            .join(', '),
          party.pan,
          party.email,
          party.phone,
          'Customer',
        ]),
        ...unlinked.map((project) => [
          project.client,
          project.name,
          '',
          '',
          '',
          'Unlinked project client',
        ]),
      ],
    );
  }
  let rows =
    section === 'Maintenance expenses'
      ? (context.records.maintenance_expenses || []).filter(
          (r) => !projectFilter || r.project_id === projectFilter,
        )
      : section === 'Fuel expenses'
        ? (context.records.fuel_expenses || []).filter(
            (r) => !projectFilter || r.project_id === projectFilter,
          )
        : ['Parties', 'Suppliers'].includes(section)
          ? context.records.parties.filter(
              (p) =>
                (section !== 'Suppliers' || p.type === 'Supplier') &&
                (!partyFilter || p.id === partyFilter) &&
                (!query || JSON.stringify(p).toLowerCase().includes(query.toLowerCase())),
            )
          : section === 'Payments'
            ? visiblePayments()
            : section === 'Purchases'
              ? purchaseBills()
              : section === 'Party ledger'
                ? ledgerRows()
                : (datedSections.includes(section)
                    ? accountBills()
                    : visible(context.records.bills)
                  ).filter((b) => section !== 'Sales' || b.type === 'Sale');
  if (section === 'Site receipts')
    rows = visibleSiteReceipts().map((receipt) => ({
      reference: receipt.reference,
      date: date(receipt.transaction_date),
      project: projectName(receipt.project_id),
      store: receipt.destination,
      material: receipt.material_name,
      quantity: receipt.quantity,
      unit: receipt.unit,
      supplier: receipt.party,
      recorded_by: receipt.created_by_name,
      remarks: receipt.remarks,
    }));
  else if (section === 'Accounting periods') rows = context.records.accounting_periods || [];
  else if (section === 'TDS register') rows = context.records.tds_entries || [];
  else if (section === 'Bank accounts') {
    const bank = bankAccounts().find((row) => row.id === bankSelection);
    rows = bank
      ? bankBook(new Set([bank.ledger_account_id])).entries.map(
          ({ voucher, payment, delta, balance }) => ({
            date: date(voucher.voucher_date),
            reference: payment?.reference || voucher.voucher_no,
            description: voucher.description,
            project: projectName(voucher.project_id),
            money_in: (Math.max(0, delta) / 100).toFixed(2),
            money_out: (Math.max(0, -delta) / 100).toFixed(2),
            balance: (balance / 100).toFixed(2),
          }),
        )
      : matchingBankAccounts().map((row) => ({
          bank: row.bank_name,
          branch: row.branch,
          account: row.nickname,
          last_four: row.last_four,
          ledger: accountName(row.ledger_account_id),
          currency: 'NPR',
        }));
  } else if (section === 'Treasury & Trade Finance')
    rows = visible(context.records.finance_instruments || []).map(({ terms, ...row }) => ({
      ...row,
      ...terms,
    }));
  else if (section === 'Bank reconciliation')
    rows = (context.records.bank_statement_lines || []).filter(
      (row) =>
        (!bankFilter || row.bank_account_id === bankFilter) &&
        date(row.statement_date) >= ledgerFrom &&
        date(row.statement_date) <= ledgerTo &&
        (row.bank_account_id || !projectFilter || row.project_id === projectFilter),
    );
  else if (section === 'Fixed assets') rows = context.records.fixed_assets || [];
  else if (section === 'Credit & debit notes') rows = context.records.accounting_adjustments || [];
  else if (section === 'Chart of accounts') rows = context.records.ledger_accounts || [];
  else if (section === 'Journal vouchers') rows = context.records.journal_vouchers || [];
  else if (section === 'General ledger')
    rows = postedJournalLines().map((line) => ({
      date: date(line.voucher.voucher_date),
      voucher_no: line.voucher.voucher_no,
      project: projectName(line.voucher.project_id),
      account: accountName(line.account_id),
      party: line.party_id ? partyName(line.party_id) : '',
      memo: line.memo || line.voucher.description,
      debit: line.debit,
      credit: line.credit,
    }));
  if (!rows.length) return context.toast('No records to export.');
  const keys = Object.keys(rows[0]).filter(
    (k) => !['lines', 'created_by', 'posted_by', 'invoice_photo'].includes(k),
  );
  const cell = (v) =>
    '"' +
    String(v ?? '')
      .replace(/^[=+@\-]/, "'$&")
      .replaceAll('"', '""') +
    '"';
  const csv = [
    keys.map(cell).join(','),
    ...rows.map((r) => keys.map((k) => cell(r[k])).join(',')),
  ].join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'nirman-accounts-' + section.replaceAll(' ', '-') + '.csv';
  a.click();
  URL.revokeObjectURL(url);
}

function fuelExpensesView() {
  const rows = (context.records.fuel_expenses || []).filter(
    (r) =>
      (!projectFilter || r.project_id === projectFilter) &&
      (!query ||
        [r.equipment_name, r.receipt_reference, r.fulfilled_by_name, r.destination]
          .join(' ')
          .toLowerCase()
          .includes(query.toLowerCase())),
  );
  return (
    '<div class="summary-note">Recorded refill expenses: <b>' +
    money(rows.reduce((n, r) => n + Number(r.refill_amount || 0), 0)) +
    '</b> · These are linked equipment records. Supplier bills and payments are recorded separately.</div>' +
    table(
      [
        'Refill date',
        'Machine / project',
        'Litres',
        'Invoice amount',
        'Receipt / source',
        'Recorded by',
        'Invoice proof',
      ],
      rows.map((r) => [
        date(r.fulfilled_date),
        e(r.equipment_name) + '<small>' + e(projectName(r.project_id)) + '</small>',
        formatQuantity(r.fulfilled_quantity) + ' L',
        r.refill_amount == null ? 'Amount not recorded' : money(r.refill_amount),
        e(r.receipt_reference) + '<small>' + e(r.destination) + '</small>',
        e(r.fulfilled_by_name || r.requested_by_name),
        r.invoice_photo
          ? '<img tabindex="0" role="button" title="Click to view invoice" alt="Fuel invoice" style="max-width:180px;max-height:160px;object-fit:contain" src="data:' +
            e(r.invoice_photo.type) +
            ';base64,' +
            e(r.invoice_photo.data) +
            '">'
          : 'No photo attached',
      ]),
    )
  );
}

function maintenanceExpensesView() {
  const rows = (context.records.maintenance_expenses || []).filter(
    (r) =>
      (!projectFilter || r.project_id === projectFilter) &&
      (!query ||
        [r.equipment_name, r.workshop, r.work_done, r.receipt_reference]
          .join(' ')
          .toLowerCase()
          .includes(query.toLowerCase())),
  );
  return (
    '<div class="summary-note">Completed maintenance: <b>' +
    money(rows.reduce((n, r) => n + Number(r.actual_cost || 0), 0)) +
    '</b> · Linked maintenance records; bills and payments are separate.</div>' +
    table(
      ['Date', 'Machine / project', 'Repair / workshop', 'Actual cost', 'Receipt', 'Invoice'],
      rows.map((r) => [
        date(r.completed_date),
        e(r.equipment_name) + '<small>' + e(projectName(r.project_id)) + '</small>',
        e(r.work_done) + '<small>' + e(r.workshop) + '</small>',
        money(r.actual_cost),
        e(r.receipt_reference),
        r.invoice_photo
          ? '<img tabindex="0" role="button" title="Click to view invoice" alt="Fuel invoice" style="max-width:180px;max-height:160px;object-fit:contain" src="data:' +
            e(r.invoice_photo.type) +
            ';base64,' +
            e(r.invoice_photo.data) +
            '">'
          : 'No photo',
      ]),
    )
  );
}

function reviewedExpensesView(kind) {
  const filtered = (rows) =>
    rows.filter(
      (r) =>
        (!projectFilter || r.project_id === projectFilter) &&
        (!query ||
          [r.equipment_name, r.receipt_reference, r.workshop, r.destination]
            .join(' ')
            .toLowerCase()
            .includes(query.toLowerCase())),
    );
  return expenseReviewPanel({
    fuel: kind === 'fuel' ? filtered(context.records.fuel_expenses || []) : [],
    maintenance: kind === 'maintenance' ? filtered(context.records.maintenance_expenses || []) : [],
    reviews: context.records.equipment_expense_reviews || [],
    bills: context.records.bills,
    equipment: [],
    projects: context.projects,
    can: context.can,
    user: context.user,
  });
}

function linkedEquipmentProof(billId) {
  const review = (context.records.equipment_expense_reviews || []).find(
    (r) => r.bill_id === billId,
  );
  if (!review) return '';
  const record = (
    review.source_type === 'fuel'
      ? context.records.fuel_expenses
      : context.records.maintenance_expenses
  )?.find((r) => r.id === review.id);
  if (!record) return '';
  return `<section class="invoice-section invoice-proof">
    <h2>Linked equipment invoice</h2>
    <p>${e(record.equipment_name)} · ${e(record.receipt_reference)}<br>
      Verified by ${e(review.verified_by_name)} · Linked by ${e(review.accounted_by_name)}</p>
    ${
      record.invoice_photo
        ? `<button type="button" class="invoice-proof-preview" data-invoice-preview="Equipment invoice">
      <img alt="" src="data:${e(record.invoice_photo.type)};base64,${e(record.invoice_photo.data)}">
      <span>View invoice photo</span>
    </button>`
        : '<p>Invoice photo missing.</p>'
    }
  </section>`;
}

export function openBillRecord(id) {
  if (!context?.can('view:commerce') || !context.records.bills.some((bill) => bill.id === id))
    return context?.toast('Bill is unavailable. Refresh and try again.');
  billDetail(id);
}

export function openEquipmentWorkBill(source) {
  if (context?.can('create:bills') && context.projects.some((row) => row.id === source.projectId))
    billEditor(source.type, undefined, undefined, source);
  else context?.toast('Bill creation access is unavailable for this project.');
}
