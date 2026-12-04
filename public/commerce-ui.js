import { expenseReviewPanel, bindExpenseReview } from './expense-review-ui.js?v=1';
const e = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const money = (v) =>
  'NPR ' +
  new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
    Number(v || 0),
  );
const date = (v) => String(v || '').slice(0, 10),
  today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kathmandu' });
let section = 'Overview',
  projectFilter = '',
  partyFilter = '',
  query = '',
  taxFrom = today().slice(0, 8) + '01',
  taxTo = today(),
  ledgerFrom = today().slice(0, 5) + '01-01',
  ledgerTo = today(),
  ledgerAccount = '',
  context,
  receiptPoll;
const tabs = [
  'Overview',
  'Day-to-day expenses',
  'Received POs',
  'Parties',
  'Purchases',
  'Sales',
  'Payments',
  'Fuel expenses',
  'Maintenance expenses',
  'Party ledger',
  'Tax & statutory reports',
  'Chart of accounts',
  'Journal vouchers',
  'General ledger',
  'Trial balance',
  'Financial statements',
  'Accounting periods',
  'TDS register',
  'Bank reconciliation',
  'Fixed assets',
  'Credit & debit notes',
  'Cash & bank book',
  'Cash flow',
];
export function selectAccountSection(nextSection) {
  if (tabs.includes(nextSection)) section = nextSection;
}
const badge = (s) => `<span class="badge ${e(s.replaceAll(' ', '-'))}">${e(s)}</span>`;
const addButton = (label, kind, permission) =>
  context.can(permission)
    ? `<button class="btn" data-account-add="${kind}">+ ${label}</button>`
    : '';
const partyName = (id) => context.records.parties.find((p) => p.id === id)?.name || 'Unknown party';
const projectName = (id) => context.projects.find((p) => p.id === id)?.name || 'Unknown project';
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
function table(headers, rows) {
  return `<div class="card table-wrap"><table><thead><tr>${headers.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.length ? rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${headers.length}" class="empty">No records yet. Use the buttons above to add your first record.</td></tr>`}</tbody></table></div>`;
}
function outstanding(type) {
  return visible(context.records.bills)
    .filter((b) => b.type === type && b.status === 'Posted')
    .reduce((s, b) => s + Number(b.outstanding), 0);
}
const stat = (label, value, sub) =>
  `<div class="stat"><div class="stat-label">${label}</div><div class="accounts-value">${money(value)}</div><div class="stat-foot">${sub}</div></div>`;
function accountStats() {
  return `<div class="stats accounts-stats">${stat('To pay', outstanding('Purchase'), 'Posted purchase bills, less linked payments')}${stat('To receive', outstanding('Sale'), 'Posted sales bills, less linked receipts')}${stat(
    'Unallocated paid',
    visible(context.records.payments)
      .filter((p) => p.direction === 'Paid' && p.status === 'Posted')
      .reduce((s, p) => s + Number(p.unallocated), 0),
    'Advances available to allocate to purchases',
  )}${stat(
    'Unallocated received',
    visible(context.records.payments)
      .filter((p) => p.direction === 'Received' && p.status === 'Posted')
      .reduce((s, p) => s + Number(p.unallocated), 0),
    'Receipts available to allocate to sales',
  )}</div>`;
}
export function commerceView(ctx) {
  context = ctx;
  if (!ctx.can('view:commerce'))
    return '<div class="summary-note">You do not have accounts access. Ask a director to assign the accounts permissions in Settings & access.</div>';
  return `<div class="page-heading accounts-heading"><div><h1>Parties, bills & payments</h1><p class="sub">One place for every supplier, client, bill, and settlement.</p></div><div class="actions">${addButton('Party', 'party', 'manage:parties')}${addButton('Purchase bill', 'purchase', 'create:bills')}${addButton('Sales bill', 'sale', 'create:bills')}${addButton('Payment / receipt', 'payment', 'create:payments')}</div></div><label class="mobile-section-picker">Accounts section<select id="accounts-section-picker">${tabs.map((t) => `<option value="${t}" ${t === section ? 'selected' : ''}>${t}</option>`).join('')}</select></label><div class="tabbar account-tabs">${tabs.map((t) => `<button data-account-tab="${t}" class="${section === t ? 'active' : ''}">${t}${t === 'Received POs' ? ' · ' + (ctx.records.received_po_queue || []).filter((r) => r.stage !== 'Paid').length : ''}</button>`).join('')}</div><div class="accounts-filters"><input id="accounts-search" value="${e(query)}" placeholder="Search accounts…" aria-label="Search accounts"><select id="accounts-project" aria-label="Accounts project filter"><option value="">All assigned projects</option>${ctx.projects.map((p) => `<option value="${p.id}" ${projectFilter === p.id ? 'selected' : ''}>${e(p.name)}</option>`).join('')}</select><select id="accounts-party" aria-label="Accounts party filter"><option value="">All parties</option>${ctx.records.parties.map((p) => `<option value="${p.id}" ${partyFilter === p.id ? 'selected' : ''}>${e(p.name)}</option>`).join('')}</select><button class="btn secondary" id="accounts-export">Export CSV</button></div>${receiptNotice()}${accountStats()}${content()}<p class="accounts-note">Payments here record money paid or received; they do not transfer money. Party contact details are shared with accounts users. Bills, payments, and balances are restricted to assigned projects. Tax rates are entered per bill.</p>`;
}
function content() {
  if (section === 'Day-to-day expenses') return dayToDayExpensesView();
  if (section === 'Tax & statutory reports') return taxReportsView();
  if (section === 'Chart of accounts') return chartOfAccountsView();
  if (section === 'Journal vouchers') return journalVouchersView();
  if (section === 'General ledger') return generalLedgerView();
  if (section === 'Trial balance') return trialBalanceView();
  if (section === 'Financial statements') return financialStatementsView();
  if (section === 'Accounting periods') return accountingPeriodsView();
  if (section === 'TDS register') return tdsRegisterView();
  if (section === 'Bank reconciliation') return bankReconciliationView();
  if (section === 'Fixed assets') return fixedAssetsView();
  if (section === 'Credit & debit notes') return adjustmentsView();
  if (section === 'Cash & bank book') return cashBankView();
  if (section === 'Cash flow') return cashFlowView();
  if (section === 'Received POs') return receivedPOView();
  if (section === 'Maintenance expenses') return reviewedExpensesView('maintenance');
  if (section === 'Fuel expenses') return reviewedExpensesView('fuel');
  if (section === 'Parties') return partiesView();
  if (section === 'Purchases' || section === 'Sales')
    return billsView(section === 'Purchases' ? 'Purchase' : 'Sale');
  if (section === 'Payments') return paymentsView();
  if (section === 'Party ledger') return ledgerView();
  const bills = visible(context.records.bills),
    now = today();
  const overdue = bills
    .filter((b) => b.status === 'Posted' && Number(b.outstanding) > 0 && date(b.due_date) < now)
    .sort((a, b) => date(a.due_date).localeCompare(date(b.due_date)));
  return `<div class="accounts-overview"><div><div class="section-toolbar"><h2>Overdue bills <span>${overdue.length} outstanding</span></h2></div>${billTable(overdue)}</div><div class="card accounts-guide"><h2>Your accounts workflow</h2><ol><li><b>Add a party</b><p>Save supplier, client, or subcontractor details.</p></li><li><b>Create a bill</b><p>Add quantities, rates, discount, and tax. Review before posting.</p></li><li><b>Record the settlement</b><p>Link full or partial payments to posted bills.</p></li><li><b>Reconcile the ledger</b><p>Allocate advances and check outstanding amounts.</p></li></ol><div class="summary-note">${bills.filter((b) => b.status === 'Draft').length} draft bills awaiting review and posting.</div></div></div><div class="section-toolbar" style="margin-top:24px"><h2>Recent transactions</h2></div>${table(
    ['Date', 'Transaction', 'Party', 'Project', 'Amount'],
    ledgerRows()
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
  return `<div class="section-toolbar"><div><h2>Day-to-day expense register</h2><p class="accounts-note">Site and office expenses use one controlled register: record → independent approval or rejection → accounting reconciliation.</p></div>${context.can('create:expenses') ? '<button type="button" class="btn" id="new-day-expense">+ Record expense</button>' : ''}</div><div class="stats accounts-stats">${stat('Approved expenses', approved, 'Approved register value')}${stat('Pending approval', pending, 'Require a different authorized reviewer')}</div>${table(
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
      `<strong>${e(expense.category)}</strong><small>${e(expense.description)}</small>`,
      money(expense.amount),
      e(expense.submitted_by_name || 'Recorded user'),
      `${badge(expense.status)}${expense.reviewed_by_name ? `<small>${e(expense.reviewed_by_name)} · ${date(expense.reviewed_at)}</small>` : '<small>Awaiting independent review</small>'}${expense.review_note ? `<small>${e(expense.review_note)}</small>` : ''}`,
      expense.status === 'Pending' &&
      context.can('approve:expenses') &&
      expense.submitted_by !== context.user?.id
        ? `<div class="account-row-actions"><button class="linkbutton" data-day-expense-review="${e(expense.id)}:Approved">Approve</button><button class="linkbutton danger-link" data-day-expense-review="${e(expense.id)}:Rejected">Reject</button></div>`
        : '—',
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
        `<small>Prepared by ${e(voucher.created_by_name)}</small>${voucher.posted_by_name ? `<small>Posted by ${e(voucher.posted_by_name)}</small>` : ''}${voucher.void_reason ? `<small>${e(voucher.void_reason)}</small>` : ''}<div class="account-row-actions">${voucher.status === 'Draft' && voucher.created_by !== context.user.id && context.can('post:journals') ? `<button class="linkbutton" data-journal-action="${voucher.id}:Posted">Post</button>` : ''}${voucher.status === 'Posted' && context.can('post:journals') ? `<button class="linkbutton danger-link" data-journal-action="${voucher.id}:Voided">Void</button>` : ''}</div>`,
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
function bankReconciliationView() {
  const lines = (context.records.bank_statement_lines || [])
      .filter(
        (line) =>
          date(line.statement_date) >= ledgerFrom &&
          date(line.statement_date) <= ledgerTo &&
          (!projectFilter || line.project_id === projectFilter),
      )
      .sort((a, b) => date(b.statement_date).localeCompare(date(a.statement_date))),
    unmatched = lines.filter((line) => !line.payment_id),
    unmatchedPayments = visible(context.records.payments).filter(
      (payment) =>
        payment.status === 'Posted' &&
        payment.method !== 'Cash' &&
        !lines.some((line) => line.payment_id === payment.id),
    );
  return `${accountingPeriodControl()}<div class="section-toolbar"><div><h2>Bank reconciliation</h2><p class="sub">Match bank statement transactions to posted payments and receipts.</p></div>${context.can('reconcile:bank') ? '<button class="btn" id="new-bank-line">+ Statement transaction</button>' : ''}</div><div class="stats accounts-stats">${stat(
    'Unmatched statement value',
    unmatched.reduce((sum, line) => sum + Number(line.debit) + Number(line.credit), 0),
    unmatched.length + ' statement transactions',
  )}${stat(
    'Unmatched book value',
    unmatchedPayments.reduce((sum, payment) => sum + Number(payment.amount), 0),
    unmatchedPayments.length + ' posted bank transactions',
  )}</div>${table(
    [
      'Statement date / reference',
      'Account / project',
      'Description',
      'Debit',
      'Credit',
      'Reconciliation',
    ],
    lines.map((line) => [
      `${date(line.statement_date)}<small>${e(line.reference)}</small>`,
      `<strong>${e(line.account_name)}</strong><small>${e(projectName(line.project_id))}</small>`,
      e(line.description),
      Number(line.debit) ? money(line.debit) : '—',
      Number(line.credit) ? money(line.credit) : '—',
      line.payment_id
        ? `${badge('Matched')}<small>${e(line.matched_by_name)}</small>`
        : context.can('reconcile:bank')
          ? `<button class="linkbutton" data-bank-match="${line.id}">Match transaction</button>`
          : badge('Unmatched'),
    ]),
  )}`;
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
      `${badge(note.status)}${note.status === 'Draft' && context.can('manage:accounting_adjustments') ? `<small>Prepared by ${e(note.created_by_name)}</small><button class="linkbutton" data-post-adjustment="${note.id}">Post note</button>` : note.posted_by_name ? `<small>Posted by ${e(note.posted_by_name)}</small>` : ''}`,
    ]),
  )}`;
}
function cashBankView() {
  const rows = visible(context.records.payments)
    .filter(
      (payment) =>
        payment.status === 'Posted' &&
        date(payment.payment_date) >= ledgerFrom &&
        date(payment.payment_date) <= ledgerTo,
    )
    .sort((a, b) => date(a.payment_date).localeCompare(date(b.payment_date)));
  let cash = 0,
    bank = 0;
  return `${accountingPeriodControl()}${table(
    ['Date / reference', 'Book', 'Party / project', 'Receipt', 'Payment', 'Running book balance'],
    rows.map((payment) => {
      const isCash = payment.method === 'Cash',
        change = Number(payment.amount) * (payment.direction === 'Received' ? 1 : -1);
      if (isCash) cash += change;
      else bank += change;
      return [
        `${date(payment.payment_date)}<small>${e(payment.reference)}</small>`,
        isCash ? 'Cash' : `Bank · ${e(payment.method)}`,
        `<strong>${e(partyName(payment.party_id))}</strong><small>${e(projectName(payment.project_id))}</small>`,
        payment.direction === 'Received' ? money(payment.amount) : '—',
        payment.direction === 'Paid' ? money(payment.amount) : '—',
        money(isCash ? cash : bank),
      ];
    }),
  )}<p class="accounts-note">The running balance begins at zero for the selected period. Record opening cash and bank balances through a journal voucher for a complete ledger balance.</p>`;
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
  return rows.length
    ? `<div class="summary-note accounts-receipt-notice"><div><strong>${rows.length} received PO${rows.length === 1 ? '' : 's'} to process</strong><br>Storekeeper-verified goods are ready for supplier invoice recording, verification and payment follow-up.</div><button type="button" class="btn secondary" data-account-receipts>Review received POs →</button></div>`
    : '';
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
  return (
    '<div class="section-toolbar"><h2>Received purchase orders</h2><button type="button" class="btn secondary" data-refresh-receipts>Refresh receipts</button></div><div class="summary-note">GRN acceptance → record supplier invoice → verify PO / accepted quantity / rate → post payable → record payment. Receipt alone does not create an invoice or make a payment. For partial deliveries, confirm the supplier invoice covers the accepted quantity; later deliveries may require revising the invoice record.</div>' +
    table(
      [
        'PO / supplier',
        'Project / material',
        'Storekeeper verification',
        'Accepted / pending',
        'Invoice workflow',
        'Next action',
      ],
      rows.map((r) => [
        `<strong>${e(r.po_no)}</strong><small>${e(r.supplier_name)}</small>`,
        `${e(projectName(r.project_id))}<small>${e(r.item_description)}</small>`,
        `${date(r.verified_date)}<small>${e(r.verified_by_name)}</small><small>${r.grns.map((g) => e(g.grn_no)).join(', ')}</small>`,
        `${e(r.accepted_quantity)} ${e(r.unit)} accepted<small>${e(r.remaining_quantity)} pending · ${e(r.cancelled_quantity || 0)} cancelled</small>`,
        `${badge(r.stage)}<small>${e(r.bill_number || 'Supplier invoice not recorded')}</small><small>${r.bill_status === 'Posted' ? 'Outstanding ' + money(r.outstanding) : 'Expected accepted value ' + money(r.expected_total)}</small>`,
        `<div class="account-row-actions"><button class="linkbutton" data-received-po-view="${r.id}">Review PO & GRN</button>${!r.bill_id && context.can('create:bills') ? '<button class="btn secondary" data-po-invoice="' + e(r.id) + '">Record supplier invoice</button>' : ''}${r.bill_id ? '<button class="linkbutton" data-bill-view="' + e(r.bill_id) + '">View supplier invoice</button>' : ''}${r.bill_status === 'Draft' && context.can('create:bills') ? '<button class="linkbutton" data-bill-edit="' + e(r.bill_id) + '">Edit invoice record</button>' : ''}${r.bill_status === 'Draft' && context.can('post:bills') ? '<button class="linkbutton" data-bill-post="' + e(r.bill_id) + '">Verify invoice & post payable</button>' : ''}${r.bill_status === 'Posted' && !r.receipt_changed && Number(r.outstanding) > 0 && context.can('create:payments') ? '<button class="btn secondary" data-bill-pay="' + e(r.bill_id) + '">Record payment</button>' : ''}</div>`,
      ]),
    )
  );
}

function partiesView() {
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
      (!partyFilter || p.id === partyFilter) &&
      (!query || JSON.stringify(p).toLowerCase().includes(query.toLowerCase())),
  );
  return (
    (conflicts.size
      ? '<p class="summary-note" role="status">Some existing suppliers share the same PAN / VAT. Review their records and correct the incorrect PAN. Existing bills, payments and history are preserved; new duplicates are blocked.</p>'
      : '') +
    table(
      ['Party', 'Type', 'PAN / registration', 'Contact', 'To pay', 'To receive', ''],
      ps.map((p) => {
        const bs = visible(context.records.bills).filter(
          (b) => b.party_id === p.id && b.status === 'Posted',
        );
        return [
          `<strong>${e(p.name)}</strong><small>${e(p.address)}</small>`,
          badge(p.type),
          (e(p.pan) || '—') +
            (conflicts.has(p.id)
              ? '<small class="form-error">Duplicate supplier PAN · correct this record</small>'
              : ''),
          `${e(p.phone) || '—'}<br><small>${e(p.email)}</small>`,
          money(
            bs.filter((b) => b.type === 'Purchase').reduce((s, b) => s + Number(b.outstanding), 0),
          ),
          money(bs.filter((b) => b.type === 'Sale').reduce((s, b) => s + Number(b.outstanding), 0)),
          `<button class="linkbutton" data-party-ledger="${p.id}">Ledger</button>${context.can('manage:parties') ? ` <button class="linkbutton" data-party-edit="${p.id}">Edit</button>` : ''}`,
        ];
      }),
    )
  );
}
function billsView(type) {
  return billTable(
    visible(context.records.bills)
      .filter((b) => b.type === type)
      .sort((a, b) => date(b.bill_date).localeCompare(date(a.bill_date))),
  );
}
function billTable(bs) {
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
      const late = b.status === 'Posted' && Number(b.outstanding) > 0 && date(b.due_date) < today();
      return [
        `<strong>${e(b.number)}</strong><small>${e(partyName(b.party_id))} · ${e(b.type)}</small>`,
        e(projectName(b.project_id)),
        `${date(b.bill_date)}<br><small class="${late ? 'overdue-text' : ''}">Due ${date(b.due_date)}</small>`,
        money(b.total),
        money(b.outstanding),
        `${badge(b.status === 'Posted' ? (Number(b.outstanding) === 0 ? 'Paid' : Number(b.settled) > 0 ? 'Part paid' : 'Unpaid') : b.status)}<small>VAT: ${e(b.vat_category || 'Unclassified')}${b.type === 'Purchase' && vatTaxable.has(b.vat_category) ? ' · ' + e(b.input_tax_claimable || 0) + '% claimable' : ''}</small>${b.match_status ? `<small>${e(b.match_status)} · ${e(b.match_note)}</small>` : ''}`,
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
    visible(context.records.payments)
      .slice()
      .sort((a, b) => date(b.payment_date).localeCompare(date(a.payment_date)))
      .map((p) => [
        `${date(p.payment_date)}<br><small>${e(p.reference)}</small>`,
        `<strong>${e(partyName(p.party_id))}</strong><small>${e(projectName(p.project_id))}</small>`,
        badge(p.direction),
        money(p.amount),
        money(p.unallocated),
        `${e(p.method)}<br><small>${e(p.notes)}</small>`,
        badge(p.status),
        `<div class="account-row-actions">${p.status === 'Posted' && Number(p.unallocated) > 0 && context.can('create:payments') ? `<button class="linkbutton" data-payment-allocate="${p.id}">Allocate</button>` : ''}${p.status === 'Posted' && context.can('void:commerce') ? `<button class="linkbutton danger-link" data-account-void="payments:${p.id}">Void</button>` : ''}</div>`,
      ]),
  );
}
function ledgerRows() {
  return [
    ...visible(context.records.bills)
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
    ...visible(context.records.payments)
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
  return `<div class="summary-note">${partyFilter ? e(partyName(partyFilter)) : 'All parties'} · ${projectFilter ? e(projectName(projectFilter)) : 'All assigned projects'}<br>Positive balance: net receivable or advance paid. Negative balance: net payable or advance received. This ledger includes posted bills and payments; allocations affect bill settlement, not this net balance.</div>${table(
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
const field = (name, label, type = 'text', value = '', extra = '') =>
  `<label class="field">${label}<input name="${name}" type="${type}" value="${e(value)}" ${extra} required></label>`;
const select = (name, label, options, value = '') =>
  `<label class="field">${label}<select name="${name}" required>${options.map(([v, l]) => `<option value="${e(v)}" ${v === value ? 'selected' : ''}>${e(l)}</option>`).join('')}</select></label>`;
function formModal(title, contents, onSubmit, submitLabel = 'Save record') {
  context.modal(
    `<form id="account-form"><div class="modal-header"><h2>${title}</h2><button type="button" data-close aria-label="Close">×</button></div><div class="form-grid">${contents}</div><p class="form-error" id="account-error" role="alert"></p><div class="modal-footer"><button class="btn secondary" id="account-cancel" type="button">Cancel</button><button class="btn" type="submit">${e(submitLabel)}</button></div></form>`,
  );
  document.querySelector('#account-cancel').onclick = context.close;
  const f = document.querySelector('#account-form');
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
function partyEditor(id) {
  const p = context.records.parties.find((p) => p.id === id) || {};
  formModal(
    id ? 'Edit party' : 'Add party',
    field('name', 'Party / company name', 'text', p.name, 'maxlength="200"') +
      select(
        'type',
        'Party type',
        ['Supplier', 'Client', 'Subcontractor', 'Other'].map((t) => [t, t]),
        p.type,
      ) +
      `<label class="field">PAN / registration<input name="pan" maxlength="30" value="${e(p.pan)}"></label><label class="field">Phone<input name="phone" maxlength="40" value="${e(p.phone)}"></label><label class="field">Email<input name="email" type="email" maxlength="150" value="${e(p.email)}"></label><label class="field">Address<input name="address" maxlength="500" value="${e(p.address)}"></label>`,
    (b) => context.api('commerce/parties' + (id ? '/' + id : ''), id ? 'PATCH' : 'POST', b),
  );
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
          party_id: row.querySelector('[data-journal="party"]').value,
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
    partyOptions = (context.records.parties || [])
      .map((party) => `<option value="${e(party.id)}">${e(party.name)}</option>`)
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
      row.innerHTML = `<label>Account<select data-journal="account" required>${accountOptions}</select></label><label>Party (optional)<select data-journal="party"><option value="">No party</option>${partyOptions}</select></label><label>Memo<input data-journal="memo" maxlength="500"></label><label>Debit<input data-journal="debit" type="number" min="0" step="0.01" value="0"></label><label>Credit<input data-journal="credit" type="number" min="0" step="0.01" value="0"></label><button type="button" class="remove-line" aria-label="Remove journal line">×</button>`;
      document.querySelector('#journal-lines').append(row);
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
      select(
        'party_id',
        'Withholdee / party',
        context.records.parties.map((party) => [
          party.id,
          party.name + ' · PAN ' + (party.pan || 'missing'),
        ]),
      ) +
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
  formModal(
    'Add bank statement transaction',
    select(
      'project_id',
      'Project',
      context.projects.map((project) => [project.id, project.name]),
    ) +
      field('account_name', 'Bank account / ledger name', 'text', '', 'maxlength="150"') +
      field('statement_date', 'Statement date', 'date', today()) +
      field('reference', 'Bank reference', 'text', '', 'maxlength="150"') +
      field('description', 'Statement description', 'text', '', 'maxlength="500"') +
      field('debit', 'Bank debit / money out', 'number', '0', 'min="0" step="0.01"') +
      field('credit', 'Bank credit / money in', 'number', '0', 'min="0" step="0.01"') +
      '<label class="field">Closing balance (optional)<input name="balance" type="number" step="0.01"></label>',
    (body) => context.api('commerce/bank-lines', 'POST', body),
  );
}
function bankMatchEditor(line) {
  const amount = Number(line.debit) + Number(line.credit),
    payments = context.records.payments.filter(
      (payment) =>
        payment.status === 'Posted' &&
        payment.method !== 'Cash' &&
        payment.project_id === line.project_id &&
        Math.abs(Number(payment.amount) - amount) < 0.005 &&
        !(context.records.bank_statement_lines || []).some(
          (statement) => statement.payment_id === payment.id,
        ),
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
  if (!context.records.parties.length) return context.toast('Add a party first.');
  formModal(
    'Prepare credit / debit note',
    select(
      'project_id',
      'Project',
      context.projects.map((project) => [project.id, project.name]),
    ) +
      select(
        'party_id',
        'Party',
        context.records.parties.map((party) => [party.id, party.name]),
      ) +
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
function billEditor(type, id, sourcePo) {
  const existing = context.records.bills.find((b) => b.id === id);
  if (!context.records.parties.length) return context.toast('Add a party first.');
  if (!context.projects.length) return context.toast('Create or assign a project first.');
  const orders = (context.records.purchase_orders || []).filter(
      (o) =>
        !context.records.bills.some(
          (b) => b.id !== id && b.purchase_order_id === o.id && b.status !== 'Voided',
        ),
    ),
    poField =
      type === 'Purchase'
        ? select(
            'purchase_order_id',
            'Purchase order (optional)',
            [
              ['', 'Direct purchase / no PO'],
              ...orders.map((o) => [o.id, `${o.po_no} · ${o.supplier_name}`]),
            ],
            existing?.purchase_order_id,
          )
        : '';
  const f = formModal(
    sourcePo
      ? 'Record supplier invoice'
      : (existing ? 'Edit draft ' : 'New ') + type.toLowerCase() + ' bill',
    select(
      'party_id',
      'Party',
      context.records.parties.map((p) => [p.id, p.name]),
      existing?.party_id,
    ) +
      select(
        'project_id',
        'Project',
        context.projects.map((p) => [p.id, p.name]),
        existing?.project_id,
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
            'min="0" max="100" step="0.01"',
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
        'min="0" max="100" step="0.01"',
      ) +
      `<label class="field wide">Notes<textarea name="notes" rows="2" maxlength="2000"></textarea></label><div class="bill-preview wide" id="bill-preview"></div><p class="accounts-note wide">Linked PO bills are checked against the supplier, accepted GRN quantity and PO value before posting.</p>`,
    (b) => {
      b.type = type;
      b.lines = [...f.querySelectorAll('.bill-line')].map((row) =>
        Object.fromEntries([...row.querySelectorAll('input')].map((i) => [i.dataset.key, i.value])),
      );
      if (existing) {
        b.project_id = existing.project_id;
        b.party_id = existing.party_id;
      }
      return context.api('commerce/bills' + (id ? '/' + id : ''), id ? 'PATCH' : 'POST', b);
    },
    sourcePo ? 'Save invoice draft' : 'Save record',
  );
  const add = (line) => {
    const row = document.createElement('div');
    row.className = 'bill-line';
    row.innerHTML = `<label>Description<input data-key="description" required maxlength="300" placeholder="Cement, work item, service…"></label><label>Qty<input data-key="quantity" type="number" min="0.001" step="0.001" value="1" required></label><label>Unit<input data-key="unit" value="nos." required maxlength="30"></label><label>Rate (NPR)<input data-key="rate" type="number" min="0" step="0.01" required value="0"></label><button type="button" class="remove-line" aria-label="Remove item">×</button>`;
    document.querySelector('#bill-lines').append(row);
    if (line) row.querySelectorAll('input').forEach((i) => (i.value = line[i.dataset.key]));
    row.querySelector('button').onclick = () => {
      if (f.querySelectorAll('.bill-line').length > 1) {
        row.remove();
        preview();
      }
    };
  };
  function preview() {
    const subtotal = [...f.querySelectorAll('.bill-line')].reduce(
        (s, row) =>
          s +
          Math.round(
            Number(row.querySelector('[data-key="quantity"]').value) *
              Number(row.querySelector('[data-key="rate"]').value) *
              100,
          ) /
            100,
        0,
      ),
      taxable = Math.max(0, subtotal - Number(f.elements.discount.value)),
      tax = Math.round(taxable * Number(f.elements.tax_rate.value)) / 100;
    document.querySelector('#bill-preview').innerHTML =
      `<span>Subtotal <b>${money(subtotal)}</b></span><span>Tax <b>${money(tax)}</b></span><span>Estimated total <b>${money(taxable + tax)}</b></span>`;
  }
  document.querySelector('#add-bill-line').onclick = () => {
    if (f.querySelectorAll('.bill-line').length < 100) add();
  };
  f.addEventListener('input', preview);
  if (existing) {
    existing.lines.forEach(add);
    f.elements.party_id.disabled = true;
    f.elements.project_id.disabled = true;
    f.elements.notes.value = existing.notes || '';
  } else if (sourcePo) {
    const r = (context.records.received_po_queue || []).find((r) => r.id === sourcePo);
    if (!r) return;
    const exact = context.records.parties.filter(
        (p) => p.type === 'Supplier' && p.name.toLowerCase() === r.supplier_name.toLowerCase(),
      ),
      matches = exact.length
        ? exact
        : context.records.parties.filter(
            (p) => p.type === 'Supplier' && p.pan && p.pan === r.supplier_pan,
          );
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
  } else add();
  preview();
}
function paymentEditor(billId) {
  if (!context.records.parties.length || !context.projects.length)
    return context.toast('Add a party and project first.');
  const bill = context.records.bills.find((b) => b.id === billId);
  const f = formModal(
    bill ? 'Record settlement · ' + bill.number : 'Record payment / receipt',
    select(
      'party_id',
      'Party',
      context.records.parties.map((p) => [p.id, p.name]),
      bill?.party_id,
    ) +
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
      ) +
      field('payment_date', 'Payment date', 'date', today()) +
      field('amount', 'Amount (NPR)', 'number', bill?.outstanding || '', 'min="0.01" step="0.01"') +
      select(
        'method',
        'Method',
        ['Bank transfer', 'Cash', 'Cheque', 'Wallet'].map((m) => [m, m]),
      ) +
      field('reference', 'Unique payment reference / voucher', 'text', '', 'maxlength="100"') +
      `<label class="field">Bill allocation<select name="bill_id" id="payment-bill"><option value="">Advance / unallocated</option></select></label><label class="field wide">Notes<textarea name="notes" rows="2" maxlength="2000"></textarea></label><p class="accounts-note wide">Enter a reference you can reconcile with cash or bank records. Recording this entry does not send or transfer money.</p>`,
    (b) => context.api('commerce/payments', 'POST', b),
  );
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
  };
  ['party_id', 'project_id', 'direction'].forEach((k) => (f.elements[k].onchange = update));
  update();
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
function billDetail(id) {
  const b = context.records.bills.find((b) => b.id === id),
    p = context.records.parties.find((p) => p.id === b.party_id);
  context.modal(
    `<div class="modal-header"><h2>${e(b.type)} bill · ${e(b.number)}</h2><button data-close aria-label="Close">×</button></div><div class="print-bill"><div class="invoice-top"><div><h1>${e(context.branding.company_name)}</h1><p>${e(context.branding.tagline)}<br>PAN/VAT: ${e(context.branding.tax_pan || 'Not configured')}</p></div>${badge(b.status)}</div><div class="invoice-parties"><div><h2>${e(p.name)}</h2><p>${e(p.address)}<br>PAN / registration: ${e(p.pan) || '—'}<br>${e(p.phone)}</p></div><div><b>${e(b.number)}</b><p>Date: ${date(b.bill_date)}<br>Due: ${date(b.due_date)}<br>Project: ${e(projectName(b.project_id))}<br>VAT classification: ${e(b.vat_category || 'Unclassified')}</p></div></div>${table(
      ['Description', 'Qty', 'Unit', 'Rate', 'Amount'],
      b.lines.map((l) => [
        e(l.description),
        e(l.quantity),
        e(l.unit),
        money(l.rate),
        money(l.total),
      ]),
    )}<dl class="invoice-totals"><dt>Subtotal</dt><dd>${money(b.subtotal)}</dd><dt>Discount</dt><dd>${money(b.discount)}</dd><dt>Tax (${e(b.tax_rate)}%)</dt><dd>${money(b.tax)}</dd><dt>Total</dt><dd><b>${money(b.total)}</b></dd><dt>Settled</dt><dd>${money(b.settled)}</dd><dt>Outstanding</dt><dd>${money(b.outstanding)}</dd></dl><p>${e(b.notes)}</p>${b.void_reason ? `<p>Void reason: ${e(b.void_reason)}</p>` : ''}${linkedEquipmentProof(id)}<h2>Linked settlements</h2>${
      context.records.allocations
        .filter((a) => a.bill_id === id)
        .map((a) => {
          const p = context.records.payments.find((p) => p.id === a.payment_id);
          return `<p>${e(p?.reference)} · ${money(a.amount)} · ${e(p?.status)}</p>`;
        })
        .join('') || '<p>No payments allocated.</p>'
    }<p class="accounts-note">Internal bill record. Tax rates and statutory details must be checked before external issue.</p></div><div class="modal-footer"><button class="btn secondary" id="print-bill">Print / Save PDF</button></div>`,
  );
  document.querySelector('#print-bill').onclick = () => window.print();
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
        '<label class="field wide">Description / purpose<textarea name="description" rows="3" maxlength="1000" required></textarea></label><p class="accounts-note wide">This is submitted as Pending. A different user with expense-approval permission must approve or reject it.</p>',
      (body) => context.api('expenses', 'POST', body),
      'Submit for approval',
    );
  });
  document.querySelectorAll('[data-day-expense-review]').forEach((button) => {
    button.addEventListener('click', () => {
      const [id, status] = button.dataset.dayExpenseReview.split(':'),
        expense = (context.records.expenses || []).find((record) => record.id === id);
      if (!expense) return context.toast('Expense is no longer available. Refresh the register.');
      formModal(
        `${status} expense`,
        `<div class="summary-note wide"><strong>${e(expense.category)} · ${money(expense.amount)}</strong><br>${e(expense.description)}<br>${e(projectName(expense.project_id))}</div><label class="field wide">${status === 'Rejected' ? 'Rejection reason' : 'Approval note'}<textarea name="note" rows="3" maxlength="1000" ${status === 'Rejected' ? 'required' : ''}></textarea></label><p class="accounts-note wide">The submitter cannot review their own expense. The decision, reviewer and time are retained.</p>`,
        (body) => context.api('expenses/' + id, 'PATCH', { status, note: body.note || '' }),
        status,
      );
    });
  });
  document
    .querySelectorAll('[data-refresh-receipts]')
    .forEach((b) => (b.onclick = () => context.refresh()));
  const heading = document.querySelector('.accounts-heading');
  if (heading && context.api)
    receiptPoll = setInterval(async () => {
      if (!heading.isConnected) {
        clearInterval(receiptPoll);
        return;
      }
      if (
        document.hidden ||
        document.querySelector('.modal') ||
        document.activeElement?.matches('input,textarea,select')
      )
        return;
      try {
        const updated = await context.api('commerce');
        if (!heading.isConnected || document.querySelector('.modal')) return;
        if (
          JSON.stringify(updated.received_po_queue || []) !==
          JSON.stringify(context.records.received_po_queue || [])
        ) {
          Object.assign(context.records, updated);
          context.render();
        }
      } catch {}
    }, 20000);
  document.querySelectorAll('[data-account-receipts]').forEach(
    (b) =>
      (b.onclick = () => {
        section = 'Received POs';
        context.render();
      }),
  );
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
          `<div class="modal-header"><div><h2>${e(r.po_no)} · PO and GRN review</h2><p>${e(r.stage)}</p></div><button type="button" data-close aria-label="Close review">×</button></div><div class="detail-body received-po-review"><div class="received-po-facts"><div><span>Supplier</span><strong>${e(r.supplier_name)}</strong></div><div><span>Project</span><strong>${e(projectName(r.project_id))}</strong></div><div><span>Material</span><strong>${e(r.item_description)}</strong></div><div><span>PO quantity</span><strong>${e(r.quantity)} ${e(r.unit)}</strong></div><div><span>Accepted by store</span><strong>${e(r.accepted_quantity)} ${e(r.unit)}</strong></div><div><span>Expected accepted value</span><strong>${money(r.expected_total)}</strong></div></div>${table(
            ['GRN / date', 'Accepted / rejected', 'Challan / store', 'Verified by / note'],
            r.grns.map((g) => [
              e(g.grn_no) + '<small>' + date(g.receipt_date) + '</small>',
              e(g.accepted_quantity) + ' / ' + e(g.rejected_quantity),
              e(g.challan_no || '—') + '<small>' + e(g.store_location) + '</small>',
              e(g.received_by_name) + '<small>' + e(g.inspection_note) + '</small>',
            ]),
          )}<p class="accounts-note"><strong>Accounting control:</strong> record the invoice received from the supplier, then an independently authorized user verifies it against the PO, GRNs, accepted quantity and rate before posting the payable.</p></div><div class="modal-footer">${!r.bill_id && context.can('create:bills') ? '<button type="button" class="btn" id="review-po-record-invoice">Record supplier invoice</button>' : ''}${r.bill_id ? '<button type="button" class="btn secondary" id="review-po-open-invoice">View supplier invoice</button>' : ''}${r.bill_status === 'Draft' && context.can('post:bills') ? '<button type="button" class="btn" id="review-po-verify-invoice">Verify invoice & post payable</button>' : ''}<button type="button" class="btn secondary" data-close>Close</button></div>`,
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
            section = 'Purchases';
            context.render();
          }
        });
      }),
  );
  document.querySelector('#accounts-section-picker')?.addEventListener('change', (event) => {
    section = event.target.value;
    context.render();
  });
  document.querySelectorAll('[data-account-tab]').forEach(
    (b) =>
      (b.onclick = () => {
        section = b.dataset.accountTab;
        context.render();
      }),
  );
  document.querySelector('#new-ledger-account')?.addEventListener('click', ledgerAccountEditor);
  document.querySelector('#new-journal')?.addEventListener('click', journalEditor);
  document
    .querySelector('#new-accounting-period')
    ?.addEventListener('click', accountingPeriodEditor);
  document.querySelector('#new-tds-entry')?.addEventListener('click', tdsEditor);
  document.querySelector('#new-bank-line')?.addEventListener('click', bankLineEditor);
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
        else if (kind === 'payment') paymentEditor();
        else billEditor(kind === 'purchase' ? 'Purchase' : 'Sale');
      }),
  );
  document
    .querySelectorAll('[data-party-edit]')
    .forEach((b) => (b.onclick = () => partyEditor(b.dataset.partyEdit)));
  document.querySelectorAll('[data-party-ledger]').forEach(
    (b) =>
      (b.onclick = () => {
        partyFilter = b.dataset.partyLedger;
        section = 'Party ledger';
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
  document
    .querySelectorAll('[data-account-void]')
    .forEach((b) => (b.onclick = () => voidEditor(...b.dataset.accountVoid.split(':'))));
  document
    .querySelectorAll('[data-payment-allocate]')
    .forEach((b) => (b.onclick = () => allocateEditor(b.dataset.paymentAllocate)));
  document.querySelectorAll('[data-bill-post]').forEach(
    (b) =>
      (b.onclick = () => {
        const id = b.dataset.billPost;
        const bill = context.records.bills.find((record) => record.id === id);
        const supplierInvoice = bill?.type === 'Purchase';
        formModal(
          supplierInvoice ? 'Verify supplier invoice' : 'Post sales bill',
          `<div class="summary-note wide">${supplierInvoice ? 'Verify the supplier invoice against the PO, accepted GRN quantities, rates, supplier, project and tax. Posting creates the payable.' : 'Verify the client, project, quantities, rates and tax. Posting creates the receivable.'}</div>`,
          () => context.api('commerce/bills/' + id, 'PATCH', { status: 'Posted' }),
          supplierInvoice ? 'Verify & post payable' : 'Post receivable',
        );
      }),
  );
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
    };
  const party = document.querySelector('#accounts-party');
  if (party)
    party.onchange = (ev) => {
      partyFilter = ev.target.value;
      context.render();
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
            Number(bill.input_tax_claimable || 0).toFixed(2),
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
  let rows =
    section === 'Maintenance expenses'
      ? (context.records.maintenance_expenses || []).filter(
          (r) => !projectFilter || r.project_id === projectFilter,
        )
      : section === 'Fuel expenses'
        ? (context.records.fuel_expenses || []).filter(
            (r) => !projectFilter || r.project_id === projectFilter,
          )
        : section === 'Parties'
          ? context.records.parties.filter(
              (p) =>
                (!partyFilter || p.id === partyFilter) &&
                (!query || JSON.stringify(p).toLowerCase().includes(query.toLowerCase())),
            )
          : section === 'Payments'
            ? visible(context.records.payments)
            : section === 'Party ledger'
              ? ledgerRows()
              : visible(context.records.bills).filter((b) =>
                  section === 'Purchases'
                    ? b.type === 'Purchase'
                    : section === 'Sales'
                      ? b.type === 'Sale'
                      : true,
                );
  if (section === 'Accounting periods') rows = context.records.accounting_periods || [];
  else if (section === 'TDS register') rows = context.records.tds_entries || [];
  else if (section === 'Bank reconciliation') rows = context.records.bank_statement_lines || [];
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
        e(r.fulfilled_quantity) + ' L',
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
    userId: context.user?.id,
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
  return (
    '<h2>Linked equipment invoice</h2><p>' +
    e(record.equipment_name) +
    ' · ' +
    e(record.receipt_reference) +
    '<br>Verified by ' +
    e(review.verified_by_name) +
    ' · Linked by ' +
    e(review.accounted_by_name) +
    '</p>' +
    (record.invoice_photo
      ? '<img tabindex="0" role="button" title="Click to view invoice" alt="Fuel invoice" style="max-width:72px;max-height:72px" src="data:' +
        e(record.invoice_photo.type) +
        ';base64,' +
        e(record.invoice_photo.data) +
        '">'
      : '<p>No photo attached.</p>')
  );
}

export function openBillRecord(id) {
  if (!context?.can('view:commerce') || !context.records.bills.some((bill) => bill.id === id))
    return context?.toast('Bill is unavailable. Refresh and try again.');
  billDetail(id);
}
