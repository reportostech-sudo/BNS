import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';

async function login(page, username = 'admin', password = 'Browser-admin-password-2026!') {
  await page.goto('/');
  await page.getByLabel('Username or email').fill(username);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('.layout')).toBeVisible();
}
async function navigate(page, name) {
  if (
    await page
      .locator('.layout')
      .evaluate((element) => element.classList.contains('sidebar-collapsed'))
  )
    await page.locator('#sidebar-toggle').click();
  const button = page.locator('aside [data-page]').filter({ hasText: name }).first();
  await button.evaluate((element) => {
    const group = element.closest('details');
    if (group) group.open = true;
  });
  await button.click();
  await expect(page.locator('.breadcrumb')).toContainText(name);
}
async function openProjectSection(page, section) {
  if (page.viewportSize().width <= 750) {
    const picker = page.locator('#project-section-picker');
    await expect(picker).toBeVisible();
    await picker.selectOption(section);
    await expect(picker).toHaveValue(section);
  } else {
    await page.locator(`[data-project-section="${section}"]`).click();
  }
}

async function openSiteReportSection(page, label) {
  const editor = page.locator('#site-report-edit-form');
  const picker = editor.getByRole('combobox', { name: 'Report section', exact: true });
  if (await picker.isVisible()) await picker.selectOption({ label });
  else await editor.getByRole('button', { name: label, exact: true }).click();
}

async function openAccountsSection(page, name) {
  const picker = page.locator('#accounts-section-picker');
  await expect(picker).toBeAttached();
  if (await picker.isVisible()) {
    await picker.selectOption(name);
  } else {
    const button = page.locator(`[data-account-tab="${name}"]`);
    if (!(await button.isVisible()))
      await button.locator('xpath=ancestor::details[1]/summary').click();
    await button.click();
  }
}

async function openAccountsFilters(page) {
  const filters = page.getByRole('button', { name: /^Filters/ });
  await expect(filters).toBeVisible();
  if ((await filters.getAttribute('aria-expanded')) === 'false') await filters.click();
  await expect(filters).toHaveAttribute('aria-expanded', 'true');
}

async function searchMachineRegister(page, query) {
  const register = page
    .locator('.card')
    .filter({ has: page.getByRole('heading', { name: 'Machine register', exact: true }) });
  const searchToggle = register.getByText('Search, filter & export', { exact: true });
  const search = register.getByRole('searchbox', { name: 'Search this table' });
  await expect(searchToggle).toBeVisible();
  if (!(await search.isVisible())) await searchToggle.click();
  await search.fill(query);
  return register;
}

test('Procurement navigation opens the overview, PO register, and receipt register separately', async ({
  page,
}) => {
  await login(page);
  await navigate(page, 'Procurement');
  const main = page.getByRole('main');
  const orders = main.getByRole('heading', { name: 'Purchase orders', exact: true });
  const receipts = main.getByRole('heading', { name: 'Goods receipts', exact: true });
  const requests = main.getByRole('heading', { name: 'Material requests', exact: true });
  await expect(page).toHaveURL(/#procurement$/);
  await expect(orders).toBeVisible();
  await expect(receipts).toBeVisible();
  await expect(requests).toBeVisible();

  const sidebar = page.locator('#workspace-sidebar');
  const openSidebar = async () => {
    if (await page.locator('.layout.sidebar-collapsed').count())
      await page.locator('#sidebar-toggle').click();
  };
  await openSidebar();
  const toggle = sidebar.getByRole('button', { name: 'Procurement sections' });
  const po = sidebar.getByRole('button', { name: 'PO', exact: true });
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await toggle.click();
  await expect(po).toBeHidden();
  await toggle.click();
  await po.click();
  await expect(page).toHaveURL(/#procurement\/po$/);
  await expect(orders).toBeVisible();
  await expect(receipts).toHaveCount(0);
  await expect(requests).toHaveCount(0);

  await openSidebar();
  await sidebar.getByRole('button', { name: 'Receipt', exact: true }).click();
  await expect(page).toHaveURL(/#procurement\/receipt$/);
  await expect(receipts).toBeVisible();
  await expect(orders).toHaveCount(0);
  await expect(requests).toHaveCount(0);
  await expect(main.getByRole('heading', { name: 'Deliveries to verify' })).toHaveCount(0);
  await page.reload();
  await expect(receipts).toBeVisible();
  await page.goBack();
  await expect(orders).toBeVisible();
  await expect(receipts).toHaveCount(0);
});

async function mutate(page, path, body) {
  const session = await (await page.request.get('/api/session')).json();
  const response = await page.request.post('/api/' + path, {
    headers: { 'X-CSRF-Token': session.csrf_token },
    data: body,
  });
  expect(response.ok(), await response.text()).toBeTruthy();
  return response.json();
}

test('Accounts navigation opens section menus and shows only the relevant creation action', async ({
  page,
}) => {
  await login(page);
  await navigate(page, 'Accounts');
  await expect(page.getByRole('heading', { name: 'Parties, bills & payments' })).toHaveCount(0);
  const creationActions = page.locator('[data-account-add]');
  await expect(creationActions).toHaveCount(0);
  const filters = page.getByRole('button', { name: /^Filters/ });
  const search = page.getByLabel('Search accounts', { exact: true });
  await expect(filters).toHaveAttribute('aria-expanded', 'false');
  await expect(search).toBeHidden();
  await expect(page.getByRole('button', { name: 'Export CSV', exact: true })).toBeVisible();
  await openAccountsFilters(page);
  await search.fill('review test');
  await expect(filters.getByText('1', { exact: true })).toBeVisible();
  await search.press('Escape');
  await expect(filters).toBeFocused();
  await expect(filters).toHaveAttribute('aria-expanded', 'false');
  await expect(search).toBeHidden();
  await openAccountsFilters(page);
  await expect(search).toHaveValue('review test');
  await search.clear();
  await filters.click();
  await expect(search).toBeHidden();

  const nav = page.getByRole('navigation', { name: 'Accounts sections' });
  if (await nav.isVisible()) {
    const transactions = nav.locator('summary').filter({ hasText: 'Transactions' });
    const purchases = nav.getByRole('button', { name: 'Purchases', exact: true });
    const outside = page.locator('.breadcrumb');
    await transactions.hover();
    await expect(purchases).toBeVisible();
    await purchases.hover();
    await expect(purchases).toBeVisible();
    await outside.hover();
    await expect(purchases).toBeHidden();
    await transactions.click();
    await outside.hover();
    await expect(purchases).toBeVisible();
    await outside.click();
    await expect(purchases).toBeHidden();
    await transactions.focus();
    await transactions.press('Enter');
    await expect(purchases).toBeVisible();
    await purchases.focus();
    await purchases.press('Escape');
    await expect(purchases).toBeHidden();
    await expect(transactions).toBeFocused();
  }

  for (const [section, action] of [
    ['Purchases', '+ Purchase bill'],
    ['Sales', '+ Sales bill'],
    ['Payments', '+ Payment / receipt'],
    ['Parties', '+ Party'],
    ['Suppliers', '+ Supplier'],
    ['Customers', '+ Customer'],
  ]) {
    await openAccountsSection(page, section);
    await expect(filters).toHaveAttribute('aria-expanded', 'false');
    await expect(creationActions).toHaveCount(1);
    await expect(creationActions).toHaveText(action);
  }
  await openAccountsSection(page, 'Bank accounts');
  await expect(page.getByRole('button', { name: '+ Bank account', exact: true })).toBeVisible();
  await expect(creationActions).toHaveCount(0);
  await openAccountsSection(page, 'Financial year');
  await expect(creationActions).toHaveCount(0);
});

test('Accounts switches between row and card views without resetting the register', async ({
  page,
}) => {
  await login(page);
  const {
    projects: [project],
  } = await (await page.request.get('/api/data?include=projects')).json();
  const supplier = { id: randomUUID(), name: 'Register layout supplier', type: 'Supplier' };
  await page.route('**/api/commerce', async (route) => {
    const response = await route.fetch();
    const records = await response.json();
    records.parties.push(supplier);
    for (let i = 1; i <= 27; i++) {
      records.bills.push({
        id: randomUUID(),
        project_id: project.id,
        party_id: supplier.id,
        number: `LAYOUT-INVOICE-${i}`,
        bill_date: '2026-12-01',
        type: 'Purchase',
        status: 'Posted',
        total: '100.00',
        settled: '0.00',
        outstanding: '100.00',
      });
    }
    records.fuel_expenses.push({
      id: randomUUID(),
      project_id: project.id,
      equipment_name: 'Layout test excavator',
      status: 'Fulfilled',
      refill_amount: '100.00',
    });
    await route.fulfill({ response, json: records });
  });
  await navigate(page, 'Accounts');
  await openAccountsSection(page, 'Purchases');
  const views = page.getByRole('group', { name: 'Accounts view' });
  const rows = views.getByRole('button', { name: 'Rows' });
  const cards = views.getByRole('button', { name: 'Cards' });
  await expect(page.viewportSize().width <= 750 ? cards : rows).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await rows.click();
  await openAccountsFilters(page);
  await page.getByLabel('Search accounts').fill('LAYOUT-INVOICE');
  const first = page
    .getByRole('row')
    .filter({ has: page.getByText('LAYOUT-INVOICE-1', { exact: true }) });
  const last = page
    .getByRole('row')
    .filter({ has: page.getByText('LAYOUT-INVOICE-27', { exact: true }) });
  await expect(last).toBeHidden();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(last).toHaveCSS('display', 'table-row');
  await cards.click();
  await expect(cards).toHaveAttribute('aria-pressed', 'true');
  await expect(last).toHaveCSS('display', 'grid');
  await expect(first).toBeHidden();
  await expect(page.getByLabel('Search accounts')).toHaveValue('LAYOUT-INVOICE');
  await expect(last.getByRole('button', { name: 'View', exact: true })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV', exact: true }).click();
  let csv = '';
  for await (const chunk of await (await download).createReadStream()) csv += chunk.toString();
  expect(csv).toMatch(/LAYOUT-INVOICE-1[\s\S]*LAYOUT-INVOICE-27/);

  await openAccountsSection(page, 'Fuel expenses');
  await openAccountsFilters(page);
  await page.getByLabel('Search accounts').clear();
  const expense = page.locator('.expense-review-card').filter({ hasText: 'Layout test excavator' });
  await expect(expense).toBeVisible();
  await expect(cards).toHaveAttribute('aria-pressed', 'true');
  await rows.click();
  await expect(expense).toHaveCSS('display', 'grid');
  await cards.click();
  await page.reload();
  await expect(cards).toHaveAttribute('aria-pressed', 'true');
  await expect(expense).toBeVisible();
  await openAccountsSection(page, 'Financial year');
  await expect(cards).toHaveAttribute('aria-pressed', 'true');
});

test('Accounts saves, reopens and removes named views with a rolling month', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-24T08:00:00Z'));
  await login(page);
  const {
    projects: [project],
  } = await (await page.request.get('/api/data?include=projects')).json();
  const supplier = { id: randomUUID(), name: 'Saved view supplier', type: 'Supplier' };
  const customer = { id: randomUUID(), name: 'Saved view customer', type: 'Client' };
  await page.route('**/api/commerce', async (route) => {
    const response = await route.fetch();
    const records = await response.json();
    records.parties.push(supplier, customer);
    const payment = (reference, payment_date, direction, party_id, unallocated) => ({
      id: randomUUID(),
      project_id: project.id,
      party_id,
      reference,
      payment_date,
      direction,
      status: 'Posted',
      method: 'Cash',
      amount: '100.00',
      unallocated,
    });
    records.payments.push(
      payment('SAVED-DEC-ADVANCE', '2026-12-20', 'Paid', supplier.id, '100.00'),
      payment('SAVED-JAN-ADVANCE', '2027-01-04', 'Paid', supplier.id, '100.00'),
      payment('SAVED-JAN-ALLOCATED', '2027-01-04', 'Paid', supplier.id, '0.00'),
      payment('SAVED-JAN-RECEIPT', '2027-01-05', 'Received', customer.id, '100.00'),
    );
    await route.fulfill({ response, json: records });
  });
  await navigate(page, 'Accounts');
  await openAccountsSection(page, 'Payments');
  await openAccountsFilters(page);
  await page.getByLabel('Accounts project filter').selectOption(project.id);
  await page.getByLabel('Payment view').selectOption('supplier-advances');
  const dates = page.getByRole('form', { name: 'Accounts date range' });
  await dates.getByRole('button', { name: 'This month' }).click();
  const cards = page
    .getByRole('group', { name: 'Accounts view' })
    .getByRole('button', { name: 'Cards' });
  await cards.click();
  await expect(page.getByText('SAVED-DEC-ADVANCE', { exact: true })).toBeVisible();
  const menu = page.locator('#accounts-saved-views');
  const trigger = menu.locator('summary');
  await trigger.click();
  await menu.getByLabel('View name').fill('Unused advances this month');
  await menu.getByRole('button', { name: 'Save current view' }).click();
  await expect(page.getByText('Saved view added', { exact: true })).toBeVisible();

  await openAccountsSection(page, 'Purchases');
  await page
    .getByRole('group', { name: 'Accounts view' })
    .getByRole('button', { name: 'Rows' })
    .click();
  await page.clock.setFixedTime(new Date('2027-01-10T08:00:00Z'));
  await page.reload();
  await trigger.click();
  await menu.getByRole('button', { name: /^Unused advances this month/ }).click();
  await expect(cards).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('SAVED-JAN-ADVANCE', { exact: true })).toBeVisible();
  await expect(page.getByText(/SAVED-(DEC-ADVANCE|JAN-ALLOCATED|JAN-RECEIPT)/)).toHaveCount(0);
  await openAccountsFilters(page);
  await expect(page.getByLabel('Accounts project filter')).toHaveValue(project.id);
  await expect(page.getByLabel('Payment view')).toHaveValue('supplier-advances');
  await expect(dates.getByLabel('From date')).toHaveValue('2027-01-01');
  await expect(dates.getByLabel('Through date')).toHaveValue('2027-01-10');
  await page.getByLabel('Payment view').selectOption('receipts');
  await expect(page.getByText('SAVED-JAN-RECEIPT', { exact: true })).toBeVisible();
  await expect(page.getByText('SAVED-JAN-ADVANCE', { exact: true })).toHaveCount(0);
  await trigger.click();
  await menu.getByRole('button', { name: 'Remove saved view Unused advances this month' }).click();
  await trigger.click();
  await expect(menu.getByRole('button', { name: /^Unused advances this month/ })).toHaveCount(0);
});

test('Accounts shows payment totals in Overview, Payments, and the supplier register', async ({
  page,
}) => {
  await login(page);
  const {
    projects: [project, other],
  } = await (await page.request.get('/api/data?include=projects')).json();
  const supplier = {
    id: randomUUID(),
    name: 'Total paid supplier',
    type: 'Supplier',
    address: 'Supplier address fixture',
    email: 'total-paid@example.test',
    phone: '9800000000',
  };
  const second = { id: randomUUID(), name: 'Other paid supplier', type: 'Supplier' };
  await page.route('**/api/commerce', async (route) => {
    const response = await route.fetch();
    const records = await response.json();
    records.parties.push(supplier, second);
    const payment = (projectId, party, amount, status = 'Posted', direction = 'Paid') => ({
      id: randomUUID(),
      project_id: projectId,
      party_id: party.id,
      reference: 'Payment fixture',
      payment_date: '2026-12-15',
      method: 'Bank transfer',
      notes: 'Payment note fixture',
      amount,
      allocated: '0.00',
      unallocated: amount,
      status,
      direction,
    });
    records.payments.push(
      { ...payment(project.id, supplier, '700.00'), allocated: '600.00', unallocated: '100.00' },
      {
        ...payment(project.id, supplier, '50.25'),
        payment_date: '2026-12-14',
        reference: 'Outside selected dates',
      },
      payment(project.id, supplier, '9000.00', 'Voided'),
      payment(project.id, supplier, '300.00', 'Posted', 'Received'),
      payment(project.id, second, '200.00'),
      payment(other.id, supplier, '100.00'),
    );
    await route.fulfill({ response, json: records });
  });
  await navigate(page, 'Accounts');
  await openAccountsFilters(page);
  const paymentSummary = page.locator('.accounts-balance-stats');
  const total = paymentSummary.locator('.stat').filter({ hasText: 'Total paid' });
  await expect(total.locator('.accounts-value')).toHaveText('NPR 1,050.25');
  await page.getByLabel('Accounts project filter').selectOption(project.id);
  await expect(total.locator('.accounts-value')).toHaveText('NPR 950.25');
  await page.getByLabel('Accounts party filter').selectOption(supplier.id);
  await expect(total.locator('.accounts-value')).toHaveText('NPR 750.25');

  for (const name of ['Purchases', 'Sales', 'Trial balance']) {
    await openAccountsSection(page, name);
    await expect(paymentSummary).toHaveCount(0);
  }

  await openAccountsSection(page, 'Suppliers');
  const supplierRow = page.getByRole('row').filter({ hasText: supplier.name });
  await expect(page.getByRole('columnheader', { name: 'Total paid', exact: true })).toBeVisible();
  await expect(supplierRow.getByRole('cell', { name: 'NPR 750.25', exact: true })).toBeVisible();
  await expect(supplierRow.locator('small', { hasText: supplier.address })).toHaveCSS(
    'display',
    'block',
  );
  await expect(supplierRow.locator('small', { hasText: supplier.email })).toHaveCSS(
    'display',
    'block',
  );
  await expect(supplierRow.getByRole('button', { name: 'Ledger', exact: true })).toBeVisible();

  await openAccountsSection(page, 'Payments');
  await expect(total.locator('.accounts-value')).toHaveText('NPR 750.25');
  await expect(paymentSummary.locator('.stat-label')).toHaveText([
    'Total paid',
    'Unallocated paid',
    'Unallocated received',
  ]);
  const paymentRow = page
    .locator('.accounts-register-table tbody tr')
    .filter({ hasText: 'NPR 700' });
  await expect(paymentRow.locator('small', { hasText: 'Payment fixture' })).toHaveCSS(
    'display',
    'block',
  );
  await expect(paymentRow.locator('small', { hasText: project.name })).toHaveCSS(
    'display',
    'block',
  );
  await expect(paymentRow.locator('small', { hasText: 'Payment note fixture' })).toHaveCSS(
    'display',
    'block',
  );
  await expect(paymentRow.getByRole('button', { name: 'Allocate', exact: true })).toBeVisible();

  await openAccountsSection(page, 'Overview');
  await openAccountsFilters(page);
  const dateForm = page.getByRole('form', { name: 'Accounts date range' });
  await dateForm.getByLabel('From date').fill('2026-12-15');
  await dateForm.getByLabel('Through date').fill('2026-12-15');
  await dateForm.getByRole('button', { name: 'Apply dates' }).click();
  await expect(total.locator('.accounts-value')).toHaveText(/NPR 700/);
  await expect(page.getByText('Payment · Outside selected dates', { exact: true })).toHaveCount(0);
  await page
    .getByRole('button', { name: 'Total paid NPR 700. View posted outgoing payments' })
    .click();
  const filters = page.getByRole('button', { name: /^Filters/ });
  await expect(filters).toHaveAttribute('aria-expanded', 'false');
  await expect(filters.getByText('4', { exact: true })).toBeVisible();
  await openAccountsFilters(page);
  const scope = page.getByLabel('Payment view');
  await expect(scope).toHaveValue('posted-outgoing');
  await expect(page.getByLabel('Accounts project filter')).toHaveValue(project.id);
  await expect(page.getByLabel('Accounts party filter')).toHaveValue(supplier.id);
  await expect(dateForm.getByLabel('From date')).toHaveValue('2026-12-15');
  await expect(dateForm.getByLabel('Through date')).toHaveValue('2026-12-15');
  const paymentRows = page.locator('.accounts-register-table tbody tr');
  await expect(paymentRows).toHaveCount(1);
  await expect(paymentRows.first()).toContainText('NPR 700');
  await filters.click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV', exact: true }).click();
  const csv = await (await download).createReadStream();
  let text = '';
  for await (const chunk of csv) text += chunk.toString();
  expect(text).toContain('"700.00"');
  expect(text).not.toMatch(/50\.25|9000\.00|300\.00/);

  await openAccountsFilters(page);
  await scope.selectOption('all');
  await expect(paymentRows).toHaveCount(3);
  await dateForm.getByRole('button', { name: 'All dates' }).click();
  await expect(total.locator('.accounts-value')).toHaveText('NPR 750.25');
});

test('Accounts previews financial-year closing and opening balances at the cutoff', async ({
  page,
}) => {
  await login(page);
  const {
    projects: [project],
  } = await (await page.request.get('/api/data?include=projects')).json();
  await page.route('**/api/commerce', async (route) => {
    const response = await route.fetch();
    const records = await response.json();
    const cash = records.ledger_accounts.find((account) => account.system_key === 'cash').id;
    const equity = records.ledger_accounts.find((account) => account.system_key === 'equity').id;
    const revenue = records.ledger_accounts.find((account) => account.system_key === 'revenue').id;
    records.journal_vouchers = [];
    records.journal_lines = [];
    function voucher(voucher_no, voucher_date, status, amount, creditAccount) {
      const id = randomUUID();
      records.journal_vouchers.push({
        id,
        project_id: project.id,
        voucher_no,
        voucher_date,
        status,
      });
      records.journal_lines.push(
        { voucher_id: id, account_id: cash, debit: amount, credit: '0.00' },
        { voucher_id: id, account_id: creditAccount, debit: '0.00', credit: amount },
      );
    }
    voucher('PRIOR-OPENING', '2025-07-16', 'Posted', '100.01', equity);
    voucher('PRIOR-INCOME', '2025-07-16', 'Posted', '25.00', revenue);
    voucher('ON-CLOSING', '2026-07-16', 'Posted', '300.25', revenue);
    voucher('AFTER-CLOSING', '2026-07-17', 'Posted', '500.00', revenue);
    records.journal_lines.at(-1).credit = '499.00';
    voucher('VOIDED-ON-CLOSING', '2026-07-16', 'Voided', '600.00', revenue);
    voucher('DRAFT-BEFORE-CLOSING', '2026-07-15', 'Draft', '900.00', revenue);
    voucher('DRAFT-AFTER-CLOSING', '2026-07-17', 'Draft', '900.00', revenue);
    records.bills = [
      {
        project_id: project.id,
        number: 'DRAFT-PURCHASE',
        type: 'Purchase',
        bill_date: '2026-07-16',
        status: 'Draft',
      },
    ];
    records.accounting_adjustments = [];
    await route.fulfill({ response, json: records });
  });

  await navigate(page, 'Accounts');
  await openAccountsFilters(page);
  await page.getByLabel('Accounts project filter').selectOption(project.id);
  await openAccountsSection(page, 'Financial year');
  const form = page.getByRole('form', { name: 'Financial year dates' });
  await form.getByLabel('Starting BS year').fill('2082');
  await form.getByLabel('Start date (AD)').fill('2025-07-17');
  await form.getByLabel('Closing date (AD)').fill('2025-07-16');
  await form.getByRole('button', { name: 'Preview year' }).click();
  await expect(form.getByRole('alert')).toContainText(
    'Choose a closing date after the start date.',
  );
  await form.getByLabel('Closing date (AD)').fill('2026-07-16');
  await form.getByRole('button', { name: 'Preview year' }).click();
  const closing = page.getByRole('region', { name: 'FY 2082/83 closing checklist' });
  await expect(closing.getByText('Debits and credits balance', { exact: true })).toBeVisible();
  await closing.getByText('2 drafts need review', { exact: true }).click();
  await expect(closing.getByText(/DRAFT-BEFORE-CLOSING/)).toBeVisible();
  await expect(closing.getByText(/DRAFT-PURCHASE/)).toBeVisible();
  await expect(closing.getByText(/DRAFT-AFTER-CLOSING/)).toHaveCount(0);

  const opening = page.getByRole('region', { name: 'Opening balance preview' });
  await expect(opening.getByText(/Net result for this financial year/)).toContainText('NPR 300.25');
  await expect(
    opening.getByRole('row').filter({ hasText: 'Cash in hand' }).getByRole('cell'),
  ).toHaveText([/Cash in hand/, 'NPR 425.26 Dr', 'NPR 425.26 Dr']);
  await expect(
    opening.getByRole('row').filter({ hasText: 'Construction revenue' }).getByRole('cell'),
  ).toHaveText([/Construction revenue/, 'NPR 325.25 Cr', '—']);
  await expect(
    opening
      .getByRole('row')
      .filter({ hasText: 'Unclosed result for equity review' })
      .getByRole('cell'),
  ).toHaveText(['Unclosed result for equity review', '—', 'NPR 325.25 Cr']);

  await form.getByLabel('Closing date (AD)').fill('2026-07-17');
  await form.getByRole('button', { name: 'Preview year' }).click();
  await expect(closing.getByText('Out of balance by NPR 1', { exact: true })).toBeVisible();
  await expect(
    opening.getByRole('row').filter({ hasText: 'Cash in hand' }).getByRole('cell').last(),
  ).toHaveText('—');
});

test('Accounts supplier due totals open the matching purchase bills', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-23T19:00:00Z'));
  await login(page);
  const {
    projects: [project, other],
  } = await (await page.request.get('/api/data?include=projects')).json();
  const supplier = { id: randomUUID(), name: 'Payment schedule supplier', type: 'Supplier' };
  await page.route('**/api/commerce', async (route) => {
    const response = await route.fetch();
    const records = await response.json();
    records.parties.push(supplier);
    function bill(number, due_date, outstanding, overrides = {}) {
      return {
        id: randomUUID(),
        project_id: project.id,
        party_id: supplier.id,
        bill_date: '2026-12-01',
        type: 'Purchase',
        status: 'Posted',
        number,
        due_date,
        total: outstanding,
        outstanding,
        ...overrides,
      };
    }
    records.bills.push(
      bill('DUE-OVERDUE', '2026-12-23', '120.00'),
      bill('DUE-TODAY', '2026-12-24', '35.50', { total: '100.00', settled: '64.50' }),
      bill('DUE-WEEK', '2026-12-31', '64.50'),
      bill('DUE-NEXT', '2027-01-01', '200.00'),
      bill('DUE-MONTH', '2027-01-23', '300.00'),
      bill('DUE-LATER', '2027-01-24', '400.00'),
      bill('DUE-PAID', '2026-12-25', '0.00', { total: '500.00', settled: '500.00' }),
      bill('DUE-DRAFT', '2026-12-25', '500.00', { status: 'Draft' }),
      bill('DUE-VOIDED', '2026-12-25', '500.00', { status: 'Voided' }),
      bill('DUE-SALE', '2026-12-25', '500.00', { type: 'Sale' }),
      bill('DUE-UNDATED', null, '500.00'),
      bill('DUE-OTHER-PROJECT', '2026-12-25', '500.00', { project_id: other.id }),
      bill('DUE-OLDER-BILL', '2026-12-25', '500.00', { bill_date: '2026-11-30' }),
    );
    await route.fulfill({ response, json: records });
  });

  await navigate(page, 'Accounts');
  await openAccountsFilters(page);
  await page.getByLabel('Accounts project filter').selectOption(project.id);
  await page.getByLabel('Accounts party filter').selectOption(supplier.id);
  const dates = page.getByRole('form', { name: 'Accounts date range' });
  await dates.getByLabel('From date').fill('2026-12-01');
  await dates.getByRole('button', { name: 'Apply dates' }).click();
  const schedule = page.getByRole('region', { name: 'Supplier payments due' });
  await expect(schedule.getByRole('button', { name: /^Overdue NPR 120/ })).toBeVisible();
  await expect(schedule.getByRole('button', { name: /^Due within 7 days NPR 100/ })).toBeVisible();
  await schedule.getByRole('button', { name: /^Due within 30 days NPR 600/ }).click();

  await openAccountsFilters(page);
  const due = page.getByLabel('Purchase bill due date');
  await expect(due).toHaveValue('month');
  await expect(page.getByLabel('Accounts project filter')).toHaveValue(project.id);
  await expect(page.getByLabel('Accounts party filter')).toHaveValue(supplier.id);
  await expect(dates.getByLabel('From date')).toHaveValue('2026-12-01');
  const bills = page.locator('.accounts-register-table tbody strong');
  await expect(bills).toHaveText(['DUE-TODAY', 'DUE-WEEK', 'DUE-NEXT', 'DUE-MONTH']);
  await due.selectOption('week');
  await expect(bills).toHaveText(['DUE-TODAY', 'DUE-WEEK']);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV' }).click();
  let csv = '';
  for await (const chunk of await (await download).createReadStream()) csv += chunk.toString();
  expect(csv).toMatch(/DUE-TODAY[\s\S]+DUE-WEEK/);
  expect(csv).not.toMatch(/DUE-OVERDUE|DUE-NEXT/);
  await due.selectOption('overdue');
  await expect(bills).toHaveText(['DUE-OVERDUE']);
});

test('Accounts reviews matching supplier advances before paying a purchase bill', async ({
  page,
}) => {
  await login(page);
  const {
    projects: [project, other],
  } = await (await page.request.get('/api/data?include=projects')).json();
  const supplier = { id: randomUUID(), name: 'Advance review supplier', type: 'Supplier' };
  const billId = randomUUID();
  const firstAdvance = randomUUID();
  const secondAdvance = randomUUID();
  await page.route('**/api/commerce', async (route) => {
    const response = await route.fetch();
    const records = await response.json();
    records.parties.push(supplier);
    records.bills.push({
      id: billId,
      project_id: project.id,
      party_id: supplier.id,
      number: 'SUPPLIER-ADVANCE-BILL',
      bill_date: '2026-12-01',
      type: 'Purchase',
      status: 'Posted',
      total: '100.00',
      settled: '0.00',
      outstanding: '100.00',
    });
    const payment = (id, reference, payment_date, unallocated, overrides = {}) => ({
      id,
      reference,
      payment_date,
      unallocated,
      amount: unallocated,
      project_id: project.id,
      party_id: supplier.id,
      direction: 'Paid',
      status: 'Posted',
      ...overrides,
    });
    records.payments.push(
      payment(secondAdvance, 'LATER-ADVANCE', '2026-11-20', '140.00'),
      payment(firstAdvance, 'FIRST-ADVANCE', '2026-11-15', '60.00'),
      payment(randomUUID(), 'OTHER-PROJECT', '2026-11-15', '500.00', { project_id: other.id }),
      payment(randomUUID(), 'VOIDED-ADVANCE', '2026-11-15', '500.00', { status: 'Voided' }),
    );
    await route.fulfill({ response, json: records });
  });
  await page.route('**/api/commerce/allocations', (route) => route.fulfill({ json: { ok: true } }));

  await navigate(page, 'Accounts');
  await openAccountsSection(page, 'Purchases');
  await openAccountsFilters(page);
  const dates = page.getByRole('form', { name: 'Accounts date range' });
  await dates.getByLabel('From date').fill('2026-12-01');
  await dates.getByRole('button', { name: 'Apply dates' }).click();
  await page
    .getByRole('group', { name: 'Accounts view' })
    .getByRole('button', { name: 'Cards' })
    .click();
  const row = page.getByRole('row').filter({ hasText: 'SUPPLIER-ADVANCE-BILL' });
  await expect(row.getByText('Supplier advance available · NPR 200')).toBeVisible();
  await expect(row.getByRole('button', { name: 'Review advances' })).toBeVisible();
  await row.getByRole('button', { name: 'Pay', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Supplier advance available · NPR 200')).toBeVisible();
  await dialog.getByRole('button', { name: 'Review advances' }).click();
  const advances = dialog.getByRole('combobox', { name: 'Supplier advance', exact: true });
  const amount = dialog.getByLabel('Amount to allocate (NPR)');
  await expect(advances.locator('option')).toHaveCount(2);
  await expect(advances).toHaveValue(firstAdvance);
  await expect(amount).toHaveValue('60');
  await advances.selectOption(secondAdvance);
  await expect(amount).toHaveAttribute('max', '100');
  await expect(amount).toHaveValue('100');
  const allocation = page.waitForRequest(
    (request) => request.method() === 'POST' && request.url().endsWith('/api/commerce/allocations'),
  );
  await dialog.getByRole('button', { name: 'Allocate advance' }).click();
  expect((await allocation).postDataJSON()).toEqual({
    payment_id: secondAdvance,
    bill_id: billId,
    amount: '100',
  });
  await expect(dialog).toBeHidden();
});

test('Accounts draft notice opens the matching bill and lists multiple drafts', async ({
  page,
}) => {
  await page.addInitScript(() => {
    if (window === window.top) return;
    window.print = () => document.body.setAttribute('data-print-requested', 'true');
  });
  await login(page);
  const {
    projects: [project, other],
  } = await (await page.request.get('/api/data?include=projects')).json();
  const suffix = randomUUID().slice(0, 8);
  const direct = 'DRAFT-DIRECT-' + suffix;
  const second = 'DRAFT-SECOND-' + suffix;
  const party = await mutate(page, 'commerce/parties', {
    name: 'Draft review customer ' + suffix,
    type: 'Client',
  });
  const draft = (number, projectId) =>
    mutate(page, 'commerce/bills', {
      project_id: projectId,
      party_id: party.id,
      number,
      type: 'Sale',
      bill_date: '2026-12-15',
      due_date: '2026-12-31',
      tax_rate: 0,
      lines: [{ description: 'Draft review test', quantity: 1, unit: 'job', rate: 1200 }],
    });
  await draft(direct, project.id);
  await navigate(page, 'Accounts');
  await openAccountsFilters(page);
  await page.getByLabel('Accounts party filter').selectOption(party.id);
  await page.getByRole('button', { name: '1 draft bill awaiting review' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Sale bill · ' + direct })).toBeVisible();
  await expect(dialog.getByText('NPR 1,200', { exact: true }).first()).toBeVisible();
  await dialog.getByRole('button', { name: 'Print / Save PDF' }).click();
  const printDocument = page.frameLocator('.bill-print-frame');
  await expect(printDocument.locator('body')).toHaveAttribute('data-print-requested', 'true');
  await expect(printDocument.locator('h1')).toHaveText('Sale bill · ' + direct);
  await expect(printDocument.getByText('Draft review test', { exact: true })).toBeAttached();
  await expect(printDocument.getByRole('button', { name: 'Edit draft' })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Edit draft', exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Post sales bill', exact: true }).click();
  await expect(dialog.getByRole('heading', { name: 'Post sales bill' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();

  await draft(second, other.id);
  await page.reload();
  await openAccountsFilters(page);
  await page.getByLabel('Accounts party filter').selectOption(party.id);
  await page.getByRole('button', { name: '2 draft bills awaiting review' }).click();
  await expect(dialog.getByRole('heading', { name: 'Draft bills awaiting review' })).toBeVisible();
  await expect(
    dialog.getByRole('button', { name: 'Open draft ' + direct, exact: true }),
  ).toBeVisible();
  await dialog.getByRole('button', { name: 'Open draft ' + second, exact: true }).click();
  await expect(dialog.getByRole('heading', { name: 'Sale bill · ' + second })).toBeVisible();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await openAccountsSection(page, 'Sales');
  const billRow = page.getByRole('row').filter({ hasText: direct });
  await expect(billRow.locator('small', { hasText: 'Due 2026-12-31' })).toHaveCSS(
    'display',
    'block',
  );
  await expect(billRow.locator('small', { hasText: 'VAT:' })).toHaveCSS('display', 'block');
  await billRow.getByRole('button', { name: 'View', exact: true }).click();
  await expect(dialog.getByRole('heading', { name: 'Sale bill · ' + direct })).toBeVisible();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await openAccountsSection(page, 'Overview');
  await openAccountsFilters(page);
  await page.getByLabel('Accounts project filter').selectOption(project.id);
  await page.getByRole('button', { name: '1 draft bill awaiting review' }).click();
  await expect(dialog.getByRole('heading', { name: 'Sale bill · ' + direct })).toBeVisible();
});

test('Accounts lists unlinked projects and records an advance for their customer', async ({
  page,
}) => {
  await login(page);
  const suffix = randomUUID().slice(0, 8);
  const customerName = 'Advance customer ' + suffix;
  const reference = 'ADV-' + suffix;
  const project = await mutate(page, 'projects', {
    name: 'Advance project ' + suffix,
    code: 'PROJECT-' + suffix,
    type: 'Road',
    province: 'Bagmati',
    district: 'Kathmandu',
    location: 'Project site',
    client: 'Original project client ' + suffix,
    manager: 'Fixture manager',
    budget: 100000,
    start_date: '2026-12-01',
    end_date: '2027-04-01',
  });
  // Exercise a legacy project with no client name in its Accounts record.
  await page.route('**/api/commerce', async (route) => {
    const response = await route.fetch();
    const records = await response.json();
    const entry = records.customer_projects.find((row) => row.id === project.id);
    if (entry) entry.client = '';
    await route.fulfill({ response, json: records });
  });

  await navigate(page, 'Accounts');
  await openAccountsSection(page, 'Customers');
  await openAccountsFilters(page);
  await page.getByLabel('Accounts project filter').selectOption(project.id);
  const projectRow = page.getByRole('row').filter({ hasText: project.name });
  await expect(
    page.getByRole('heading', { name: 'Projects without an Accounts customer' }),
  ).toBeVisible();
  await projectRow.getByRole('button', { name: 'Link customer' }).click();
  const linkForm = page.getByRole('dialog', { name: 'Record editor' });
  await expect(linkForm.getByRole('combobox', { name: 'Customer', exact: true })).toHaveValue('');
  await linkForm.getByRole('button', { name: 'Add customer', exact: true }).click();
  const editor = page.getByRole('dialog', { name: 'Add customer' });
  const name = editor.getByLabel('Name', { exact: true });
  await expect(name).toHaveValue('');
  await name.fill(customerName);
  await editor.getByRole('button', { name: 'Save customer', exact: true }).click();
  await expect(editor).toHaveCount(0);
  await linkForm.getByRole('button', { name: 'Save customer link' }).click();
  await expect(page.getByRole('heading', { name: customerName, exact: true })).toBeVisible();

  await projectRow.getByRole('button', { name: 'Record advance' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(project.name + ' · ' + customerName)).toBeVisible();
  await dialog.getByLabel('Amount (NPR)').fill('12500');
  await dialog.getByRole('combobox', { name: 'Method', exact: true }).selectOption('Cash');
  await dialog.getByLabel('Unique payment reference / voucher').fill(reference);
  await dialog.getByRole('button', { name: 'Save advance' }).click();
  const receipt = page.getByRole('row').filter({ hasText: reference });
  await expect(receipt.getByRole('cell', { name: project.name, exact: true })).toBeVisible();
  await expect(receipt.getByRole('cell', { name: 'NPR 12,500', exact: true })).toHaveCount(2);
  await expect(
    page.locator('.customer-account-stats article').filter({ hasText: 'Available advance' }),
  ).toContainText('NPR 12,500');
  const records = await (await page.request.get('/api/commerce')).json();
  const customer = records.parties.find((party) => party.name === customerName);
  expect(customer?.type).toBe('Client');
  expect(records.customer_projects.find((row) => row.id === project.id)?.party_id).toBe(
    customer.id,
  );
  expect(records.payments.find((row) => row.reference === reference)).toMatchObject({
    direction: 'Received',
    project_id: project.id,
    party_id: customer.id,
    unallocated: '12500.00',
  });
});

test('live GPS moves fleet and vehicle map markers when a tracker sends new fixes', async ({
  page,
}) => {
  await page.route('https://tile.openstreetmap.org/**', (route) => route.abort());
  await login(page);
  await page.clock.install();
  const {
    projects: [project],
  } = await (await page.request.get('/api/data?include=projects')).json();
  const suffix = randomUUID().slice(0, 8);
  const name = 'Live tracker ' + suffix;
  const registration = 'LIVE-' + suffix;
  const vehicle = await mutate(page, 'site-resources/equipment', {
    project_id: project.id,
    name,
    category: 'Vehicle',
    registration,
    ownership: 'In-house',
    meter_unit: 'Kilometres',
    opening_meter: 0,
  });
  const { id, token } = await mutate(page, 'vehicle-monitoring/devices', {
    equipment_id: vehicle.id,
    device_reference: suffix,
  });
  const base = Date.now() - 60_000;
  async function sendFix(seconds, longitude, speed) {
    const response = await page.request.post('/api/vehicle-monitoring/telemetry/' + id, {
      headers: { Authorization: 'Bearer ' + token },
      data: {
        recorded_at: new Date(base + seconds * 1000).toISOString(),
        latitude: 27.7,
        longitude,
        speed_kph: speed,
      },
    });
    expect(response.ok(), await response.text()).toBeTruthy();
    expect(await response.json()).toMatchObject({ accepted: true });
    await page.clock.fastForward(5000);
  }

  await navigate(page, 'Vehicle monitoring');
  await page.getByRole('button', { name: 'View details for ' + name }).click();
  await expect(page.getByText('Waiting for the first GPS position.')).toBeVisible();
  await expect(page.getByLabel('Follow vehicle')).toBeDisabled();
  const marker = page.getByRole('button', { name: new RegExp(registration) });

  await sendFix(0, 85.3, 0);
  await expect(marker).toBeVisible({ timeout: 10_000 });
  await expect(page.getByLabel('Follow vehicle')).toBeChecked();
  const firstLeft = await marker.evaluate((element) => element.style.left);
  await sendFix(10, 85.3005, 24);
  const liveMap = page.getByRole('region', { name: 'Live vehicle map' });
  await expect(liveMap).toContainText('24 km/h', { timeout: 10_000 });
  await expect(marker).not.toHaveCSS('left', firstLeft);

  // A distant fix stays in view when following, and can leave view when disabled.
  await sendFix(20, 85.31, 32);
  await expect(liveMap).toContainText('32 km/h', { timeout: 10_000 });
  await expect(marker).toHaveCSS('left', firstLeft);
  await page.getByLabel('Follow vehicle').uncheck();
  await sendFix(30, 85.32, 40);
  await expect(liveMap).toContainText('40 km/h', { timeout: 10_000 });
  await expect(marker).toHaveCount(0);
  await page.getByRole('button', { name: 'Center vehicle' }).click();
  await expect(marker).toBeVisible();

  await page.getByRole('button', { name: /All vehicles/ }).click();
  await page.getByLabel('Search vehicles').fill(name);
  await page.getByRole('button', { name: 'Fleet map' }).click();
  await expect(marker).toBeVisible();
  const fleetLeft = await marker.evaluate((element) => element.style.left);
  await sendFix(40, 85.3205, 48);
  await expect
    .poll(() => marker.evaluate((element) => element.style.left), { timeout: 10_000 })
    .not.toBe(fleetLeft);
});

test('GPS engine settings separate key-only time, running time, and measured fuel', async ({
  page,
}) => {
  await login(page);
  const {
    projects: [project],
  } = await (await page.request.get('/api/data?include=projects')).json();
  const suffix = randomUUID().slice(0, 8);
  const name = 'Engine test ' + suffix;
  const vehicle = await mutate(page, 'site-resources/equipment', {
    project_id: project.id,
    name,
    category: 'Vehicle',
    registration: 'GPS-' + suffix,
    ownership: 'In-house',
    meter_unit: 'Kilometres',
    opening_meter: 0,
  });
  const { id, token } = await mutate(page, 'vehicle-monitoring/devices', {
    equipment_id: vehicle.id,
    device_reference: 'Tracker-' + suffix,
  });
  await navigate(page, 'Vehicle monitoring');
  await page.getByRole('button', { name: 'Manage device for ' + name }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Engine detection', exact: true }).click();
  await dialog.getByRole('checkbox').check();
  await dialog.getByLabel('Maximum key-only voltage (V)').fill('12.9');
  await dialog.getByLabel('Minimum engine-running voltage (V)').fill('13.5');
  await dialog.getByRole('button', { name: 'Save engine settings' }).click();
  await expect(dialog).toBeHidden();

  const base = Date.now() - 3 * 60_000 - 10_000;
  for (const [minute, voltage, fuelUsed] of [
    [0, 12.6, 10],
    [1, 12.6, 10],
    [2, 14.2, 10],
    [3, 14.2, 10.5],
  ]) {
    const reading = await page.request.post('/api/vehicle-monitoring/telemetry/' + id, {
      headers: { Authorization: 'Bearer ' + token },
      data: {
        recorded_at: new Date(base + minute * 60_000).toISOString(),
        latitude: 27.7,
        longitude: 85.3,
        ignition_on: true,
        speed_kph: 0,
        external_voltage: voltage,
        fuel_used_litres_total: fuelUsed,
      },
    });
    expect(reading.ok(), await reading.text()).toBeTruthy();
  }
  await page.getByRole('button', { name: 'Refresh now' }).click();
  const card = page.getByRole('article', { name, exact: true });
  await expect(card.getByText('Likely running', { exact: true })).toBeVisible();
  await expect(card.getByText('Current run', { exact: true }).locator('..')).toContainText('1 min');
  await page.getByRole('button', { name: 'View details for ' + name }).click();
  await expect(page.getByText('Likely running', { exact: true })).toBeVisible();
  await expect(page.getByText('14.2 V', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Activity', exact: true }).click();
  const total = (label) =>
    page
      .locator('.activity-summary article')
      .filter({
        has: page.getByText(label, { exact: true }),
      })
      .locator('strong');
  await expect(total('Key-on time')).toHaveText('3 min');
  await expect(total('Key on, engine likely off')).toHaveText('1 min');
  await expect(total('Estimated engine runtime')).toHaveText('1 min');
  await expect(total('Measured fuel per running hour')).toHaveText('30 L/h');
  if (page.viewportSize().width <= 750) {
    const day = page.getByRole('rowheader').first();
    await expect(day).toHaveCSS('display', 'block');
    await expect(day).toHaveAttribute('data-label', 'Day');
  }

  const stopped = await page.request.post('/api/vehicle-monitoring/telemetry/' + id, {
    headers: { Authorization: 'Bearer ' + token },
    data: {
      recorded_at: new Date().toISOString(),
      latitude: 27.7,
      longitude: 85.3,
      ignition_on: false,
      speed_kph: 0,
      external_voltage: 12.6,
    },
  });
  expect(stopped.ok(), await stopped.text()).toBeTruthy();
  await page.reload();
  await expect(card.getByText('Key off', { exact: true })).toBeVisible();
  await expect(card.getByText('Last detected run', { exact: true }).locator('..')).toContainText(
    '1 min',
  );
});

test('full-day GPS fixes paginate without shortening playback and work evidence separates travel', async ({
  page,
}) => {
  await login(page);
  const {
    projects: [project],
  } = await (await page.request.get('/api/data?include=projects')).json();
  const suffix = randomUUID().slice(0, 8);
  const machine = await mutate(page, 'site-resources/equipment', {
    project_id: project.id,
    name: 'GPS evidence ' + suffix,
    category: 'Excavator',
    registration: 'WORK-' + suffix,
    ownership: 'In-house',
    meter_unit: 'Hours',
    opening_meter: 0,
  });
  const { id, token } = await mutate(page, 'vehicle-monitoring/devices', {
    equipment_id: machine.id,
    device_reference: 'Evidence-' + suffix,
  });
  const session = await (await page.request.get('/api/session')).json();
  const patch = async (path, data) => {
    const response = await page.request.patch('/api/vehicle-monitoring/' + path, {
      data,
      headers: { 'X-CSRF-Token': session.csrf_token },
    });
    expect(response.ok(), await response.text()).toBeTruthy();
  };
  const day = '2026-12-16';
  await patch('devices/' + id, {
    action: 'engine-detection',
    enabled: true,
    key_only_max_volts: 13,
    running_min_volts: 13.5,
  });
  await patch('work-zones/' + project.id, {
    effective_from: day,
    active: true,
    latitude: 27.7,
    longitude: 85.3,
    radius_m: 100,
  });
  const start = Date.parse(day + 'T08:00:00+05:45');
  for (let i = 0; i < 28; i++) {
    const response = await page.request.post('/api/vehicle-monitoring/telemetry/' + id, {
      headers: { Authorization: 'Bearer ' + token },
      data: {
        recorded_at: new Date(start + i * 60_000).toISOString(),
        latitude: 27.7,
        longitude: i === 0 ? 85.3 : i === 1 ? 85.3002 : i === 27 ? 85.302 : 85.3004,
        speed_kph: i < 3 ? 1 : i === 27 ? 8 : 0,
        ignition_on: true,
        external_voltage: 14.1,
      },
    });
    expect(response.ok(), await response.text()).toBeTruthy();
  }
  await navigate(page, 'Vehicle monitoring');
  await page.getByRole('button', { name: 'GPS history for ' + machine.name }).click();
  await page.getByLabel('Date', { exact: true }).fill(day);
  await page.getByRole('button', { name: 'Show day' }).click();
  const fixes = page.getByRole('region', { name: 'Recorded GPS fixes' });
  const trackerRange = page.locator('[data-replay-scrub]');
  await expect(trackerRange).toHaveAttribute('max', '27');
  await expect(fixes.locator('[data-day-fix]')).toHaveCount(25);
  await fixes.getByRole('button', { name: 'Next' }).click();
  await expect(fixes.getByText('Page 2 of 2', { exact: false })).toBeVisible();
  await expect(fixes.locator('[data-day-fix]')).toHaveCount(3);
  await expect(trackerRange).toHaveAttribute('max', '27');
  await fixes.locator('[data-day-fix="25"]').click();
  await expect(fixes.locator('[data-day-fix="25"]')).toHaveAttribute('aria-pressed', 'true');
  await fixes.getByRole('button', { name: 'Previous' }).click();
  await expect(fixes.locator('[data-day-fix]')).toHaveCount(25);

  await page.getByRole('button', { name: 'Work suggestions', exact: true }).click();
  await page.getByLabel('From', { exact: true }).fill(day);
  await page.getByLabel('Through', { exact: true }).fill(day);
  await page.getByRole('button', { name: 'Apply dates' }).click();
  const subtotal = (label) =>
    page
      .locator('.activity-summary article')
      .filter({
        has: page.getByText(label, { exact: true }),
      })
      .locator('strong');
  await expect(subtotal('Suggested work')).toHaveText('2 min');
  await expect(subtotal('On-site time to review')).toHaveText('24 min');
  await expect(subtotal('Travel')).toHaveText('1 min');
});

test('director approves equipment requests and uploads a required receipt for the refill', async ({
  page,
  browser,
}) => {
  test.setTimeout(45000);
  await login(page);
  const {
    projects: [project],
  } = await (await page.request.get('/api/data?include=projects')).json();
  const suffix = randomUUID().slice(0, 8);
  const machine = await mutate(page, 'site-resources/equipment', {
    project_id: project.id,
    name: 'Approval truck ' + suffix,
    category: 'Truck',
    registration: 'APP-' + suffix,
    ownership: 'In-house',
    opening_meter: 0,
  });
  const entry = { equipment_id: machine.id, request_date: '2026-12-16' };
  const fuel = await mutate(page, 'site-resources/equipment-fuel-requests', {
    ...entry,
    requested_quantity: 50,
    purpose: 'Vehicle refuel',
  });
  const maintenance = await mutate(page, 'site-resources/equipment-maintenance-requests', {
    ...entry,
    issue: 'Routine service',
    maintenance_type: 'Service',
    urgency: 'Normal',
    estimated_cost: 3000,
  });
  await navigate(page, 'Approvals');
  for (const [request, tab, action, input, amount, collection] of [
    [
      fuel,
      'fuel_requests',
      'Approve fuel',
      'Approved fuel (litres)',
      '45',
      'equipment_fuel_requests',
    ],
    [
      maintenance,
      'maintenance_requests',
      'Approve budget',
      'Approved budget (NPR)',
      '2900',
      'equipment_maintenance_requests',
    ],
  ]) {
    await page.locator(`[data-tab="${tab}"]`).click();
    const card = page.locator(`[data-record-id="${request.id}"]`);
    await card.getByRole('button', { name: action, exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel(input, { exact: true }).fill(amount);
    await dialog.getByRole('button', { name: 'Confirm approval' }).click();
    await expect(card).toHaveCount(0);
    const records = await (await page.request.get('/api/site-resources')).json();
    expect(records[collection].find((row) => row.id === request.id)).toMatchObject({
      status: 'Approved',
      reviewed_by: request.requested_by,
    });
  }

  await navigate(page, 'Equipment');
  async function openMachine() {
    const register = await searchMachineRegister(page, machine.name);
    await register.getByRole('button', { name: machine.name, exact: true }).click();
  }
  await openMachine();
  await page.getByRole('tab', { name: 'Fuel', exact: true }).click();
  await page.getByRole('button', { name: 'Record refill', exact: true }).click();
  const form = page.locator('#fuel-fulfil-form');
  await form.getByLabel('Refill source').selectOption({ label: 'Fuel station' });
  await form.getByLabel('Receipt / site fuel slip reference').fill('REFILL-' + suffix);
  await form.getByLabel('Total invoice amount (NPR)').fill('5000');
  const receipt = form.getByLabel('Fuel bill or payment receipt');
  const confirm = form.getByRole('button', { name: 'Confirm refill' });
  await confirm.click();
  await expect(receipt).toHaveAttribute('required', '');
  expect(await receipt.evaluate((input) => input.validity.valueMissing)).toBe(true);
  const readFuel = async () =>
    (await (await page.request.get('/api/site-resources')).json()).equipment_fuel_requests.find(
      (row) => row.id === fuel.id,
    );
  expect((await readFuel()).status).toBe('Approved');
  await receipt.setInputFiles({
    name: 'refill-receipt.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+nmN8AAAAASUVORK5CYII=',
      'base64',
    ),
  });
  await confirm.click();
  await expect(form).toHaveCount(0);
  expect(await readFuel()).toMatchObject({
    status: 'Fulfilled',
    invoice_photo: { name: 'refill-receipt.png', type: 'image/png' },
  });

  const completed = await page.request.patch(
    '/api/site-resources/equipment-maintenance-requests/' + maintenance.id,
    {
      headers: {
        'X-CSRF-Token': (await (await page.request.get('/api/session')).json()).csrf_token,
      },
      data: {
        status: 'Completed',
        actual_cost: 2800,
        completed_date: '2026-12-18',
        workshop: 'Site workshop',
        work_done: 'Replaced worn tyre',
        receipt_reference: 'REPAIR-125',
        next_service_meter: 125,
        invoice_photo: {
          name: 'repair.png',
          data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+nmN8AAAAASUVORK5CYII=',
        },
      },
    },
  );
  expect(completed.ok(), await completed.text()).toBeTruthy();
  await page.reload();
  await openMachine();
  await page.getByRole('tab', { name: 'Maintenance', exact: true }).click();
  const repair = page.locator('.maintenance-record');
  await expect(repair.getByText('Completed', { exact: true })).toBeVisible();
  await expect(
    repair
      .locator('dt')
      .filter({ hasText: /^Actual cost$/ })
      .locator('..'),
  ).toHaveText('Actual costNPR 2,800');
  await expect(
    repair
      .locator('dt')
      .filter({ hasText: /^Receipt reference$/ })
      .locator('..'),
  ).toContainText('REPAIR-125');
  await repair.getByRole('button', { name: 'View maintenance invoice' }).click();
  await expect(page.getByRole('dialog', { name: 'Maintenance invoice photo' })).toBeVisible();

  const email = 'verify-equipment-' + suffix + '@test.invalid';
  const password = 'Expense-review-test-2026!';
  await mutate(page, 'users', {
    name: 'Equipment expense reviewer',
    email,
    password,
    role: 'site_supervisor',
    project_ids: [project.id],
    permissions: ['approve:equipment_logs'],
  });
  const context = await browser.newContext({
    baseURL: new URL(page.url()).origin,
    viewport: page.viewportSize(),
  });
  try {
    const reviewer = await context.newPage();
    await login(reviewer, email, password);
    await navigate(reviewer, 'Approvals');
    const tab = reviewer.locator('[data-tab="expense_verification"]');
    await tab.click();
    const count = Number(await tab.locator('span').textContent());
    for (const [index, kind] of ['Fuel refill', 'Maintenance'].entries()) {
      const card = reviewer
        .locator('.expense-review-card')
        .filter({ hasText: 'Approval truck ' + suffix + ' · ' + kind });
      await card.getByRole('button', { name: 'Verify completion' }).click();
      const verification = reviewer.locator('#expense-review-form');
      await verification.getByLabel('Verification note').fill('Reviewed invoice and work');
      await verification.getByRole('button', { name: 'Confirm verification' }).click();
      await expect(verification).toBeHidden();
      await expect(card).toHaveCount(0);
      if (count > index + 1)
        await expect(tab.locator('span')).toHaveText(String(count - index - 1));
      else await expect(tab).toHaveCount(0);
    }
  } finally {
    await context.close();
  }

  await page.reload();
  await expect(page.locator('.layout')).toBeVisible();
  await navigate(page, 'Accounts');
  await openAccountsSection(page, 'Fuel expenses');
  const billedNext = page.locator('.expense-review-card').filter({ hasText: 'REFILL-' + suffix });
  await expect(billedNext.getByText('Verified', { exact: true })).toBeVisible();
  await expect(
    billedNext.getByRole('button', { name: 'Create draft purchase bill' }),
  ).toBeVisible();
  await expect(billedNext.getByRole('button', { name: 'Verify completion' })).toHaveCount(0);
});

test('generated daily site report is verified, approved and downloadable as a PDF', async ({
  page,
}) => {
  await login(page);
  const suffix = randomUUID().slice(0, 8);
  const project = await mutate(page, 'projects', {
    name: 'DPR site ' + suffix,
    code: 'DPR-' + suffix,
    type: 'Road',
    province: 'Bagmati',
    district: 'Kathmandu',
    location: 'Site office',
    client: 'Roads office',
    manager: 'Site manager',
    budget: 100000,
    start_date: '2025-01-01',
    end_date: '2028-01-01',
  });
  const password = 'Dpr-user-password-2026!';
  await mutate(page, 'site-resources/equipment', {
    project_id: project.id,
    name: 'Unlogged site roller',
    category: 'Roller',
    registration: 'ROLLER-' + suffix,
    ownership: 'In-house',
    meter_unit: 'Hours',
  });
  const staff = [];
  for (const [name, report_designation, attendance_status] of [
    ['Anita Sharma', 'Site Engineer', 'Present'],
    ['Suman Thapa', 'Site Engineer', 'Present'],
    ['Rita Rai', 'Surveyor', 'Absent'],
    ['Bikash Karki', 'Project Manager', 'Present'],
  ]) {
    const worker = await mutate(page, 'labour/workers', {
      project_id: project.id,
      name,
      trade: report_designation,
      report_designation,
    });
    staff.push({ worker_id: worker.id, attendance_status });
  }
  for (const role of ['engineer', 'site_supervisor', 'project_manager']) {
    await mutate(page, 'users', {
      name: role,
      email: role + '-' + suffix + '@dpr.test',
      password,
      role,
      project_ids: [project.id],
    });
  }
  await page.context().clearCookies();
  await login(page, 'engineer-' + suffix + '@dpr.test', password);
  await navigate(page, 'Site report builder');
  const generator = page.locator('#site-report-generate');
  await generator.getByLabel('Project').selectOption(project.id);
  const reportDate = await generator.getByLabel('Report date').inputValue();
  await generator.getByRole('button', { name: 'Generate draft' }).click();
  const preview = page.locator('.site-report-preview');
  await expect(
    preview.getByRole('heading', { name: 'G · Visits by employer or other visitors' }),
  ).toBeVisible();
  const manpower = preview.locator('.site-report-section').filter({ hasText: 'Manpower at site' });
  await expect(manpower.getByText('None recorded.')).toBeVisible();
  await expect(manpower.getByText('Authorized Representatives', { exact: true })).toHaveCount(0);
  await expect(preview.getByRole('row').filter({ hasText: 'Unlogged site roller' })).toContainText(
    'No equipment log recorded',
  );
  await expect(preview.getByRole('link', { name: 'Download approved PDF' })).toHaveCount(0);
  await expect(preview.getByRole('button', { name: 'Verify & submit for approval' })).toHaveCount(
    0,
  );
  await preview.getByRole('button', { name: 'Edit report' }).click();
  const editor = page.getByRole('dialog', { name: 'Edit daily site report' });
  const bounds = await editor.boundingBox();
  expect(bounds.width).toBeGreaterThan(page.viewportSize().width * 0.85);
  expect(bounds.height).toBeGreaterThan(page.viewportSize().height * 0.85);
  expect(await editor.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(
    1,
  );
  await editor.getByLabel('Executive summary').fill('Site record prepared for review.');
  await openSiteReportSection(page, 'Visitors');
  const visits = editor.locator('[data-editor-panel="visits"]');
  await visits.getByRole('button', { name: 'Add visitor' }).click();
  await openSiteReportSection(page, 'Overview');
  await editor.getByRole('button', { name: 'Save detailed report' }).click();
  await expect(visits.getByLabel('Employer / visitor')).toBeFocused();
  await visits.getByLabel('Employer / visitor').fill('Client representative');
  await visits.getByLabel('Comments').fill('Observed trial section');
  await openSiteReportSection(page, 'Next-day plan');
  await editor.getByLabel('Look-ahead notes').fill('Prepare the next trial section.');
  await openSiteReportSection(page, 'Visitors');
  await expect(visits.getByLabel('Comments')).toHaveValue('Observed trial section');
  await expect(editor.getByRole('button', { name: 'Save detailed report' })).toBeInViewport();
  await editor.getByRole('button', { name: 'Save detailed report' }).click();
  await expect(preview.getByText('Client representative')).toBeVisible();
  await expect(preview.getByText('Site record prepared for review.')).toBeVisible();
  await expect(preview.getByText('Prepare the next trial section.')).toBeVisible();
  page.once('dialog', (dialog) => dialog.accept());
  await preview.getByRole('button', { name: 'Refresh from registers' }).click();
  await expect(preview.getByText('Client representative')).toBeVisible();
  await expect(page.getByText('Draft refreshed from site records')).toBeVisible();

  await page.context().clearCookies();
  await login(page, 'project_manager-' + suffix + '@dpr.test', password);
  for (const entry of staff) {
    await mutate(page, 'labour/attendance', {
      ...entry,
      work_date: reportDate,
      hours: entry.attendance_status === 'Present' ? '8' : '0',
      work_status: 'Idle',
    });
  }
  await page.getByLabel(/^Notifications,/).click();
  await page.locator('.notification-item').filter({ hasText: project.name }).click();
  page.once('dialog', (dialog) => dialog.accept());
  await preview.getByRole('button', { name: 'Refresh from registers' }).click();
  const engineers = manpower.getByRole('row').filter({ hasText: 'Site Engineer' });
  await expect(engineers.getByRole('cell', { name: '2', exact: true })).toBeVisible();
  await expect(engineers.getByText('Anita Sharma, Suman Thapa')).toBeVisible();
  await expect(manpower.getByRole('row').filter({ hasText: 'Project Manager' })).toContainText(
    'Bikash Karki',
  );
  await expect(manpower.getByText('Rita Rai')).toHaveCount(0);
  await expect(manpower.getByText('Surveyor', { exact: true })).toHaveCount(0);
  page.once('dialog', (dialog) => dialog.accept('Site closed for heavy rain'));
  await preview.getByRole('button', { name: 'Mark no work' }).click();
  await expect(preview.getByText('No work performed')).toBeVisible();
  await expect(preview.getByText('Site closed for heavy rain')).toBeVisible();

  await page.context().clearCookies();
  await login(page, 'site_supervisor-' + suffix + '@dpr.test', password);
  await page.getByLabel(/^Notifications,/).click();
  await page.locator('.notification-item').filter({ hasText: project.name }).click();
  await expect(preview.getByText('Observed trial section')).toBeVisible();
  page.once('dialog', (dialog) => dialog.accept('Register checked against the site diary'));
  await preview.getByRole('button', { name: 'Verify & submit for approval' }).click();
  await expect(preview.getByText('Register checked against the site diary')).toBeVisible();

  await page.context().clearCookies();
  await login(page);
  await navigate(page, 'Approvals');
  await page.getByRole('button', { name: /Generated site reports/ }).click();
  await page
    .getByRole('row')
    .filter({ hasText: project.name })
    .getByRole('button', { name: 'Open report' })
    .click();
  const reportWindow = page.getByRole('dialog', { name: 'Daily Site Report' });
  await expect(reportWindow).toBeVisible();
  const previewBounds = await reportWindow.boundingBox();
  expect(previewBounds.width).toBeGreaterThan(page.viewportSize().width * 0.85);
  expect(previewBounds.height).toBeGreaterThan(page.viewportSize().height * 0.85);
  expect(
    await reportWindow.evaluate((node) => node.scrollWidth - node.clientWidth),
  ).toBeLessThanOrEqual(1);
  await preview.locator('.detail-body').evaluate((node) => {
    node.scrollTop = node.scrollHeight;
  });
  await expect(preview.getByRole('button', { name: 'Approve', exact: true })).toBeInViewport();
  page.once('dialog', (dialog) => dialog.accept('Approved site record'));
  await preview.getByRole('button', { name: 'Approve', exact: true }).click();
  const pdf = preview.getByRole('link', { name: 'Download approved PDF' });
  await expect(pdf).toBeInViewport();
  await expect(preview.getByText('No work performed')).toBeVisible();
  await expect(manpower.getByText('Anita Sharma, Suman Thapa')).toBeVisible();
  const response = await page.request.get(await pdf.getAttribute('href'));
  expect(response.ok()).toBeTruthy();
  expect((await response.body()).subarray(0, 5).toString()).toBe('%PDF-');
});

test('create an ongoing project with opening progress and edit its completed work', async ({
  page,
}) => {
  await login(page);
  await navigate(page, 'Projects');
  const newProject = page.getByRole('button', { name: 'New project' });
  if (!(await newProject.isVisible())) await page.locator('.page-action-menu > summary').click();
  await newProject.click();
  const form = page.locator('#record-form');
  const name = 'Ongoing project ' + randomUUID().slice(0, 8);
  for (const [label, value] of [
    ['Project name', name],
    ['Contract code', randomUUID().slice(0, 8)],
    ['District', 'Kathmandu'],
    ['Site location', 'Site office'],
    ['Client / employer', 'Client'],
    ['Project manager', 'Manager'],
    ['Contract value (NPR)', '150000'],
    ['Start date', '2025-01-01'],
    ['Completion date', '2027-12-01'],
  ]) {
    await form.getByLabel(label, { exact: true }).fill(value);
  }
  await form.getByText('Project already underway?', { exact: true }).click();
  await form.getByLabel('Opening progress (%)').fill('30');
  await form.getByLabel('Progress as of').fill('2025-06-01');
  await form.getByLabel('Work already completed').fill('Site clearance completed');
  await form.getByRole('button', { name: 'Save project' }).click();
  await expect(form).toHaveCount(0);
  const { projects } = await (await page.request.get('/api/data?include=projects')).json();
  const created = projects.find((project) => project.name === name);
  expect(created.progress).toBe(30);
  await page.goto('/#project/' + created.id);
  await expect(page.getByRole('progressbar', { name: 'Actual physical progress' })).toHaveAttribute(
    'value',
    '30',
  );
  await expect(page.getByText('Site clearance completed', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Edit opening progress' }).click();
  await page.locator('#project-opening-form').getByLabel('Opening progress (%)').fill('25');
  await page.getByRole('button', { name: 'Save opening progress' }).click();
  await expect(page.getByRole('progressbar', { name: 'Actual physical progress' })).toHaveAttribute(
    'value',
    '25',
  );
});

test('vehicle damage reports open the insurance claim directly from notifications', async ({
  page,
}) => {
  await login(page);
  const {
    projects: [project],
  } = await (await page.request.get('/api/data?include=projects')).json();
  const suffix = randomUUID().slice(0, 8);
  const vehicle = await mutate(page, 'site-resources/equipment', {
    project_id: project.id,
    name: 'Claim vehicle ' + suffix,
    category: 'Pickup',
    registration: 'CLM-' + suffix,
    ownership: 'In-house',
    meter_unit: 'Kilometres',
    insurer: 'Fleet insurer',
  });
  await navigate(page, 'Equipment');
  await page.getByRole('button', { name: 'Report accident or damage' }).click();
  const incident = page.locator('#insurance-incident-form');
  await incident.getByLabel('Company vehicle or equipment').selectOption(vehicle.id);
  await incident.getByLabel('Incident type').selectOption('Damage');
  await incident.getByLabel('Incident location').fill('Office yard');
  await incident.getByLabel('What happened and what was damaged?').fill('Damaged tailgate');
  await incident.getByRole('button', { name: 'Save incident' }).click();
  await expect(page.locator('[data-insurance-claims]')).toContainText(vehicle.name);
  await page.getByLabel(/^Notifications,/).click();
  await page.locator('.notification-item').filter({ hasText: vehicle.name }).click();
  const form = page.locator('#insurance-claim-form');
  await expect(form.getByRole('heading', { name: 'Damage insurance claim' })).toBeVisible();
  await expect(form.getByText('Damaged tailgate')).toBeVisible();
  await expect(form.getByLabel('Insurer claim number')).toBeHidden();
  const today = await form.getByLabel('Next follow-up date').inputValue();
  await form.getByLabel('Claim status').selectOption('Submitted');
  await form.getByLabel('Claim owner').fill('Fleet manager');
  await form.getByLabel('Insurer claim number').fill('INS-' + suffix);
  await form.getByLabel('Submitted to insurer on').fill(today);
  await form.getByLabel('Follow-up note', { exact: false }).fill('Sent to the insurer');
  await form.getByRole('button', { name: 'Save claim update' }).click();
  await expect(page.locator('[data-insurance-claims]')).toContainText('INS-' + suffix);
});

test('company vehicle repairs can open and link an insurance claim', async ({ page }) => {
  await login(page);
  const {
    projects: [project],
  } = await (await page.request.get('/api/data?include=projects')).json();
  const suffix = randomUUID().slice(0, 8);
  const vehicle = await mutate(page, 'site-resources/equipment', {
    project_id: project.id,
    name: 'Accident repair ' + suffix,
    category: 'Pickup',
    registration: 'RPR-' + suffix,
    ownership: 'In-house',
    meter_unit: 'Kilometres',
  });
  await navigate(page, 'Equipment');
  const openMaintenance = async () => {
    await page.getByRole('button', { name: vehicle.name, exact: true }).click();
    await page.getByRole('tab', { name: 'Maintenance', exact: true }).click();
  };
  await openMaintenance();
  await page.getByRole('button', { name: 'Request maintenance' }).click();
  const form = page.locator('#maintenance-form');
  await form.getByRole('combobox', { name: 'Type', exact: true }).selectOption('Repair');
  await form.getByLabel('Estimated cost (NPR)').fill('25000');
  await form.getByLabel('Problem / required service').fill('Front bumper damaged');
  await expect(form.getByLabel('Incident location')).toBeHidden();
  await form.getByRole('button', { name: 'Submit for approval' }).click();
  await expect(form).toBeVisible();
  await form.getByLabel('Did an accident or damage cause this request?').selectOption('Accident');
  await form.getByLabel('Incident location').fill('Office yard');
  await form.getByRole('button', { name: 'Submit for approval' }).click();
  await expect(page.locator('[data-insurance-claims]')).toContainText(vehicle.name);
  await openMaintenance();
  await page.getByRole('button', { name: 'View insurance claim' }).click();
  const claim = page.locator('#insurance-claim-form');
  await expect(claim.getByRole('heading', { name: 'Accident insurance claim' })).toBeVisible();
  await expect(claim.getByText('Front bumper damaged')).toBeVisible();
});

test('insurance notifications show calendar days and the equipment transfer form moves the machine', async ({
  page,
}) => {
  await login(page);
  const {
    projects: [origin, destination],
  } = await (await page.request.get('/api/data?include=projects')).json();
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kathmandu' }).format(new Date());
  const expiry = (days) => new Date(Date.parse(today) + days * 86400000).toISOString().slice(0, 10);
  const suffix = randomUUID().slice(0, 8);
  const machines = [];
  for (const [offset, description] of [
    [5, '5 days remaining'],
    [0, 'Expires today'],
    [-2, '2 days overdue'],
  ]) {
    const machine = await mutate(page, 'site-resources/equipment', {
      project_id: origin.id,
      name: `Insurance ${offset} ${suffix}`,
      category: 'Excavator',
      registration: `INS-${suffix}-${offset}`,
      ownership: 'In-house',
      meter_unit: 'Hours',
      opening_meter: 10.125,
      insurance_expiry: expiry(offset),
    });
    machines.push({ machine, description, date: expiry(offset) });
  }
  await page.reload();
  await page.getByLabel(/^Notifications,/).click();
  const notice = (machine) => page.locator('.notification-item').filter({ hasText: machine.name });
  for (const { machine, description, date } of machines) {
    await expect(notice(machine)).toContainText(description);
    await expect(notice(machine).locator('time')).toHaveText(date);
  }
  await expect(notice(machines[2].machine).locator('.insurance-overdue-badge')).toHaveCSS(
    'color',
    'rgb(154, 37, 37)',
  );
  await expect(notice(machines[0].machine).locator('.insurance-overdue-badge')).toHaveCount(0);
  await expect(notice(machines[1].machine).locator('.insurance-overdue-badge')).toHaveCount(0);

  const { machine } = machines[0];
  await notice(machine).click();
  await expect(page.getByRole('tab', { name: 'Documents & renewals' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await page.getByRole('button', { name: 'Transfer', exact: true }).click();
  const form = page.locator('#equipment-transfer-form');
  await form.getByLabel('Destination location').selectOption(destination.id);
  await expect(form.getByLabel('Meter at handover')).toHaveValue('10.125');
  await form.getByLabel('Transfer reference').fill('ET-' + suffix);
  await form.getByRole('button', { name: 'Complete transfer' }).click();
  await expect(form).toHaveCount(0);
  const resources = await (await page.request.get('/api/site-resources')).json();
  expect(resources.equipment.find((row) => row.id === machine.id)).toMatchObject({
    project_id: destination.id,
  });
  expect(
    resources.equipment_transfers.find((row) => row.reference === 'ET-' + suffix),
  ).toMatchObject({
    equipment_id: machine.id,
    from_project_id: origin.id,
    to_project_id: destination.id,
  });
});

test('Head Office vehicles can be registered, logged, equipped with GPS and transferred', async ({
  page,
}) => {
  await login(page);
  const {
    projects: [destination],
  } = await (await page.request.get('/api/data?include=projects')).json();
  const suffix = randomUUID().slice(0, 8);
  const name = 'Office motorcycle ' + suffix;
  const getResources = async () => (await page.request.get('/api/site-resources')).json();
  await navigate(page, 'Equipment');
  await page.getByRole('button', { name: 'Register Head Office vehicle', exact: true }).click();
  let form = page.getByRole('dialog');
  await expect(form.getByRole('combobox', { name: 'Location', exact: true })).toHaveValue(
    'head-office',
  );
  await form.getByLabel('Equipment / vehicle name').fill(name);
  await form
    .getByRole('combobox', { name: 'Category', exact: true })
    .selectOption('Motorcycle / bike');
  await expect(form.getByLabel('Meter unit')).toHaveValue('Kilometres');
  await form.getByLabel('Asset / registration no.').fill('OFF-' + suffix);
  await form.getByRole('button', { name: 'Register equipment', exact: true }).click();
  await expect(form).toBeHidden();
  const register = await searchMachineRegister(page, name + ' Motorcycle / bike');
  const officeRow = register
    .getByRole('row')
    .filter({ has: page.getByRole('button', { name, exact: true }) });
  await expect(officeRow.getByText('Head Office', { exact: true })).toBeVisible();
  await expect(officeRow.locator('small', { hasText: 'Motorcycle / bike' })).toHaveCSS(
    'display',
    'block',
  );
  await expect(officeRow).toBeVisible();
  await expect(register.locator('tbody tr:visible')).toHaveCount(1);
  const machine = (await getResources()).equipment.find((row) => row.name === name);
  expect(machine.project_id).toBeNull();

  await officeRow.getByRole('button', { name: 'Add daily log' }).click();
  form = page.getByRole('dialog');
  await expect(form.getByLabel('Work purpose')).toHaveValue('Company work');
  await expect(form.getByLabel('Project stage')).toBeDisabled();
  await form.getByLabel('Closing meter').fill('15');
  await form.getByLabel('Log sheet / reference').fill('OFFICE-LOG-' + suffix);
  await form.getByRole('button', { name: 'Save daily log' }).click();
  await expect(form).toBeHidden();
  expect(
    (await getResources()).equipment_logs.find((log) => log.equipment_id === machine.id),
  ).toMatchObject({ project_id: null, closing_meter: 15, work_purpose: 'Company work' });

  const request = { equipment_id: machine.id, request_date: '2026-12-19' };
  const fuel = await mutate(page, 'site-resources/equipment-fuel-requests', {
    ...request,
    requested_quantity: 5,
    purpose: 'Office errands',
  });
  const repair = await mutate(page, 'site-resources/equipment-maintenance-requests', {
    ...request,
    issue: 'Brake check',
    maintenance_type: 'Service',
    urgency: 'Normal',
    estimated_cost: 1000,
  });
  expect(fuel.project_id).toBeNull();
  expect(repair.project_id).toBeNull();
  await mutate(page, 'vehicle-monitoring/devices', {
    equipment_id: machine.id,
    device_reference: 'Office tracker ' + suffix,
  });
  await navigate(page, 'Vehicle monitoring');
  await expect(
    page.getByRole('article', { name, exact: true }).getByText('Head Office', { exact: true }),
  ).toBeVisible();

  await navigate(page, 'Equipment');
  await searchMachineRegister(page, name);
  await officeRow.getByRole('button', { name, exact: true }).click();
  await page.getByRole('button', { name: 'Transfer', exact: true }).click();
  form = page.locator('#equipment-transfer-form');
  await form.getByLabel('Destination location').selectOption(destination.id);
  await form.getByLabel('Transfer reference').fill('FROM-OFFICE-' + suffix);
  await form.getByRole('button', { name: 'Complete transfer' }).click();
  await expect(form).toHaveCount(0);
  const records = await getResources();
  expect(records.equipment.find((row) => row.id === machine.id)?.project_id).toBe(destination.id);
  expect(records.equipment_transfers.find((row) => row.equipment_id === machine.id)).toMatchObject({
    from_project_id: null,
    to_project_id: destination.id,
  });
  expect(
    records.equipment_logs.find((log) => log.equipment_id === machine.id)?.project_id,
  ).toBeNull();
});

test('an office fleet manager can register a car with no project assignment', async ({
  page,
  browser,
}) => {
  await login(page);
  const suffix = randomUUID().slice(0, 8);
  const email = 'fleet-' + suffix + '@example.test';
  const password = 'Testing-office-fleet-2026!';
  const manager = await mutate(page, 'users', {
    name: 'Office fleet manager ' + suffix,
    email,
    password,
    role: 'accountant',
    project_ids: [],
    permissions: [],
  });
  await navigate(page, 'Staff & teams');
  await page.getByRole('button', { name: 'Users & logins', exact: true }).click();
  await page.locator(`[data-edit-user="${manager.id}"]`).click();
  const settings = page.getByRole('dialog');
  await settings.getByRole('button', { name: 'Add Head Office fleet permissions' }).click();
  await expect(
    settings.getByRole('checkbox', { name: 'Head Office equipment and fleet access' }),
  ).toBeChecked();
  await settings.getByRole('button', { name: 'Save access' }).click();
  await expect(settings).toBeHidden();
  const context = await browser.newContext({ baseURL: new URL(page.url()).origin });
  try {
    const managerPage = await context.newPage();
    await login(managerPage, email, password);
    await navigate(managerPage, 'Equipment');
    await managerPage
      .getByRole('button', { name: 'Register Head Office vehicle', exact: true })
      .click();
    const form = managerPage.getByRole('dialog');
    await expect(form.getByRole('combobox', { name: 'Location', exact: true })).toHaveValue(
      'head-office',
    );
    await form.getByLabel('Equipment / vehicle name').fill('Office car ' + suffix);
    await form.getByRole('combobox', { name: 'Category', exact: true }).selectOption('Car');
    await form.getByLabel('Asset / registration no.').fill('CAR-' + suffix);
    await form.getByRole('button', { name: 'Register equipment', exact: true }).click();
    await expect(form).toBeHidden();
    const records = await (await managerPage.request.get('/api/site-resources')).json();
    expect(records.equipment.find((car) => car.registration === 'CAR-' + suffix)).toMatchObject({
      project_id: null,
      meter_unit: 'Kilometres',
    });
    expect(records.equipment.every((car) => car.project_id === null)).toBe(true);
  } finally {
    await context.close();
  }
});

test('a director can grant and remove self-approval separately from regular permissions', async ({
  page,
}) => {
  await login(page);
  const suffix = randomUUID().slice(0, 8);
  const {
    projects: [project],
  } = await (await page.request.get('/api/data?include=projects')).json();
  const account = await mutate(page, 'users', {
    name: 'Self-approval test ' + suffix,
    email: 'own-review-' + suffix + '@test.invalid',
    password: 'Test-own-review-2026!',
    role: 'project_manager',
    project_ids: [project.id],
    permissions: ['create:daily_reports', 'approve:daily_reports'],
  });
  await navigate(page, 'Staff & teams');
  await page.getByRole('button', { name: 'Users & logins', exact: true }).click();
  const edit = page.locator(`[data-edit-user="${account.id}"]`);
  await edit.click();
  const dialog = page.getByRole('dialog').filter({
    has: page.getByRole('heading', { name: 'Edit team access' }),
  });
  const approval = dialog.getByRole('group', { name: 'Approval permissions' });
  const allow = approval.getByRole('checkbox', { name: 'Verify and approve own submissions' });
  await expect(allow).not.toBeChecked();
  await allow.check();
  await dialog.getByRole('button', { name: 'Save access' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('row').filter({ has: edit })).toContainText('Self-approval enabled');

  await edit.click();
  await expect(allow).toBeChecked();
  await allow.uncheck();
  await dialog.getByRole('button', { name: 'Save access' }).click();
  await expect(dialog).toBeHidden();
  const users = await (await page.request.get('/api/users')).json();
  expect(users.find((user) => user.id === account.id).effective_permissions.sort()).toEqual([
    'approve:daily_reports',
    'create:daily_reports',
  ]);
});

test('director configures email in Settings and captures a development test message', async ({
  page,
}) => {
  test.setTimeout(45000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await login(page);
  await page.getByLabel('Open account menu').click();
  await page.locator('.account-menu [data-page="Settings"]').click();
  const form = page.locator('#email-settings-form');
  await expect(form).toBeVisible();
  await form.getByLabel('Enable outgoing email').check();
  await form.getByLabel('Delivery mode').selectOption('preview');
  await form.getByLabel('Sender email').fill('notifications@nirman.test');
  await form.getByLabel(/^SMTP password/).fill('browser-test-only-secret');
  await form.getByRole('button', { name: 'Save email settings' }).click();
  await expect(form.locator('[data-email-status]')).toHaveText('Email settings saved.');
  await expect(form.getByLabel(/^SMTP password/)).toHaveValue('');
  const saved = await (await page.request.get('/api/email/settings')).json();
  expect(saved.password_configured).toBe(true);
  expect(JSON.stringify(saved)).not.toContain('browser-test-only-secret');
  await expect(async () => {
    await form.getByRole('button', { name: 'Send test to my email' }).click();
    await expect(form.locator('[data-email-status]')).toContainText('No external email was sent.', {
      timeout: 1000,
    });
  }).toPass({ timeout: 20000, intervals: [11000] });
  await page.reload();
  await page.getByLabel('Open account menu').click();
  await page.locator('.account-menu [data-page="Settings"]').click();
  await expect(page.locator('#email-settings-form').getByLabel('Sender email')).toHaveValue(
    'notifications@nirman.test',
  );
  expect(errors).toEqual([]);
});

test('login shell loads without missing assets or browser errors', async ({ page }) => {
  const browserErrors = [];
  page.on('pageerror', (error) => browserErrors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') browserErrors.push(message.text());
  });
  page.on('response', (response) => {
    if (response.status() >= 400)
      browserErrors.push(`${response.status()} ${new URL(response.url()).pathname}`);
  });

  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  await expect(page.locator('.startup-fallback')).toHaveCount(0);
  expect(browserErrors).toEqual([]);
});

test('static serving exposes public assets but not application or environment files', async ({
  request,
}) => {
  const publicModule = await request.get('/ui-utils.js');
  expect(publicModule.status()).toBe(200);
  expect(publicModule.headers()['content-type']).toContain('text/javascript');
  const etag = publicModule.headers().etag;
  expect(etag).toBeTruthy();
  const cachedModule = await request.get('/ui-utils.js', { headers: { 'If-None-Match': etag } });
  expect(cachedModule.status()).toBe(304);

  for (const path of ['/server.js', '/.env', '/package.json', '/../server.js']) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(404);
    expect(await response.text()).toBe('Not found');
  }
});

test('startup guard replaces a stalled shell with a retryable error', async ({ page }) => {
  await page.route('**/app.js*', (route) => route.abort());
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Workspace could not start' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
});

test('login provides password visibility and Caps Lock assistance', async ({ page }) => {
  await page.goto('/');
  const password = page.getByLabel('Password', { exact: true });
  await password.fill('Example-password');
  await page.getByRole('button', { name: 'Show password' }).click();
  await expect(password).toHaveAttribute('type', 'text');
  await expect(page.getByRole('button', { name: 'Hide password' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await password.evaluate((element) => {
    const event = new KeyboardEvent('keydown', { key: 'A', bubbles: true });
    Object.defineProperty(event, 'getModifierState', { value: (key) => key === 'CapsLock' });
    element.dispatchEvent(event);
  });
  await expect(page.getByText('Caps Lock is on.')).toBeVisible();
});

test('runtime errors offer reload and dismiss recovery controls', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => dispatchEvent(new ErrorEvent('error', { message: 'test failure' })));
  const alert = page.getByRole('alert').filter({ hasText: 'Something went wrong' });
  await expect(alert).toBeVisible();
  await alert.getByRole('button', { name: 'Dismiss' }).click();
  await expect(alert).toHaveCount(0);
});

test('portfolio dashboard does not repeat summary and attention data', async ({ page }) => {
  await login(page);
  await expect(page.getByText('Priority watchlist', { exact: true })).toHaveCount(1);
  await expect(page.getByText('Executive analytics', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Portfolio health snapshot', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Needs your attention', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Attention required', { exact: true })).toHaveCount(1);
  await expect(page.getByText('Total contract value', { exact: true })).toHaveCount(1);
  if (page.viewportSize().width <= 750) {
    const progress = page.locator('.mobile-project-progress');
    await expect(progress).toBeVisible();
    await expect(progress.getByText(/^Actual /).first()).toBeVisible();
    await expect(progress.getByText(/^Planned /).first()).toBeVisible();
    expect(
      await progress.evaluate((list) => list.scrollWidth - list.clientWidth),
    ).toBeLessThanOrEqual(1);
  }
});

test('material stock summary opens as a usable responsive workspace', async ({ page }) => {
  await login(page);
  await navigate(page, 'Materials');
  await page.getByRole('button', { name: 'View stock items details' }).click();
  const modal = page.locator('.material-stock-modal');
  await expect(modal).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Stock items across assigned sites' }),
  ).toBeVisible();
  const viewport = page.viewportSize();
  const box = await modal.boundingBox();
  expect(box.width).toBeGreaterThan(Math.min(700, viewport.width - 30));
  expect(box.width).toBeLessThanOrEqual(viewport.width + 1);
  expect(
    await modal.evaluate((element) => element.getBoundingClientRect().right <= innerWidth + 1),
  ).toBe(true);
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(modal).toHaveCount(0);
});

test('stock requests and today’s dashboard attendance show the selected work stage', async ({
  page,
}) => {
  await login(page);
  const suffix = randomUUID().slice(0, 8);
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kathmandu' }).format(new Date());
  const project = await mutate(page, 'projects', {
    name: 'Stage tracking ' + suffix,
    code: 'STOCK-' + suffix,
    type: 'Road',
    province: 'Bagmati',
    district: 'Kathmandu',
    location: 'Site office',
    client: 'Roads office',
    manager: 'Site manager',
    budget: 100000,
    start_date: day,
    end_date: day,
  });
  const stage = await mutate(page, 'timeline', {
    project_id: project.id,
    title: 'Foundation ' + suffix,
    start_date: day,
    end_date: day,
    actual_start: day,
    progress: 10,
    weight: 1,
    planned_cost: 0,
  });
  const stock = await mutate(page, 'site-resources/materials', {
    project_id: project.id,
    name: 'Cement ' + suffix,
    category: 'Cement',
    unit: 'bag',
    store_location: 'Site store',
    opening_stock: 10,
    minimum: 1,
  });
  const workerName = 'Attendance worker ' + suffix;
  const worker = await mutate(page, 'labour/workers', {
    project_id: project.id,
    name: workerName,
    trade: 'Mason',
  });

  await navigate(page, 'Materials');
  const picker = page.locator('#material-section-picker');
  if (await picker.isVisible()) await picker.selectOption('store');
  else await page.locator('[data-material-tab="store"]').click();
  await page.getByRole('button', { name: 'Request stock for work' }).click();
  const request = page.locator('#procurement-form');
  const stagePicker = request.getByLabel('Work stage');
  await expect(stagePicker).toBeDisabled();
  await request.getByLabel('Store stock item').selectOption(stock.id);
  await expect(stagePicker.locator('option')).toHaveCount(3);
  await stagePicker.selectOption(stage.id);
  await request.getByLabel('Quantity needed').fill('2');
  await request.getByLabel('Receiving team / responsible person').fill('Masonry crew');
  await request.getByLabel('Site activity / work location').fill('Mix concrete ' + suffix);
  await request.getByRole('button', { name: 'Save', exact: true }).click();
  const saved = page.getByRole('row').filter({ hasText: 'Mix concrete ' + suffix });
  await expect(saved).toContainText(stage.title);
  await saved.getByRole('button', { name: 'Issue to work team' }).click();
  await expect(page.locator('#procurement-form')).toContainText(stage.title);
  await page.locator('#procurement-form').getByRole('button', { name: 'Cancel' }).click();

  await page.goto(
    '/#project/' +
      project.id +
      '?section=' +
      encodeURIComponent('Stage:' + stage.id + ':Materials'),
  );
  await expect(page.getByRole('heading', { name: 'Stock requests for this stage' })).toBeVisible();
  await expect(
    page.getByRole('cell', { name: 'Mix concrete ' + suffix + ' Masonry crew' }),
  ).toBeVisible();

  await navigate(page, 'Dashboard');
  await page.locator('#dashboard-mark-attendance').click();
  const attendance = page.locator('#dashboard-attendance-form');
  await attendance.getByLabel('Project').selectOption(project.id);
  await attendance.getByLabel('Work stage').selectOption(stage.id);
  await attendance.locator(`[data-worker="${worker.id}"]`).getByRole('checkbox').check();
  await attendance.getByRole('button', { name: 'Save selected as present' }).click();
  await expect(attendance).toBeHidden();
  await page.locator('[data-labour-today]').click();
  const popup = page.locator('.labour-today-body');
  await popup.getByRole('textbox', { name: "Search today's workers" }).fill(stage.title);
  const row = popup.locator('tbody tr').filter({ hasText: workerName });
  await expect(row.locator('[data-label="Work stage"]')).toHaveText(stage.title);
  await expect(row).toContainText('Working');
});

test('purchase order detail matches the document layout and keeps its actions visible', async ({
  page,
}) => {
  await login(page);
  const project = (await (await page.request.get('/api/data?include=projects')).json()).projects[0];
  const requestId = randomUUID();
  const orderId = randomUUID();
  await page.route('**/api/procurement', async (route) => {
    const response = await route.fetch();
    const records = await response.json();
    records.requests.push({
      id: requestId,
      project_id: project.id,
      request_no: 'MR-PO-UI',
      request_date: '2026-11-10',
      required_date: '2026-11-20',
      item_description: 'Reinforcement steel Fe500',
      specification: '12 mm deformed bar',
      unit: 'kg',
      quantity: 5000,
      status: 'Approved',
    });
    records.purchase_orders.push({
      id: orderId,
      request_id: requestId,
      project_id: project.id,
      po_no: 'PO-UI-2026-001',
      po_date: '2026-11-10',
      delivery_date: '2026-11-20',
      supplier_name: 'Professional Steel Suppliers',
      supplier_pan: '600100200',
      quantity: 5000,
      unit_rate: 112,
      tax_rate: 13,
      status: 'Issued',
      terms: 'Delivery at site store after quantity and quality inspection.',
      issued_by_name: 'Procurement Manager',
      cancelled_quantity: 0,
    });
    records.goods_receipts.push({
      id: randomUUID(),
      purchase_order_id: orderId,
      material_id: 'not-in-stock-list',
      grn_no: 'GRN-PO-UI',
      challan_no: 'CH-PO-UI',
      receipt_date: '2026-11-15',
      received_quantity: 3500,
      accepted_quantity: 3000,
      rejected_quantity: 500,
      store_location: 'Main site store',
      received_by_name: 'Test Receiver',
      remaining_action: 'Pending',
      expected_delivery_date: '2026-11-20',
      inspection_note: 'Five hundred kilograms damaged in transit.',
    });
    await route.fulfill({ response, json: records });
  });
  await navigate(page, 'Materials');
  const picker = page.locator('#material-section-picker');
  if (await picker.isVisible()) await picker.selectOption('orders');
  else await page.locator('[data-material-tab="orders"]').click();
  const orderRow = page
    .getByRole('table', { name: 'Purchase orders', exact: true })
    .getByRole('row')
    .filter({ hasText: 'PO-UI-2026-001' });
  await expect(orderRow.locator('.register-quantities > div')).toHaveText([
    'Ordered 5,000 kg',
    'Accepted 3,000 kg',
    'Pending 2,000 kg',
  ]);
  await expect(orderRow.getByText('Professional Steel Suppliers', { exact: true })).toBeVisible();
  await expect(orderRow.getByText('Reinforcement steel Fe500', { exact: true })).toBeVisible();
  await expect(orderRow.getByText('NPR 6,32,800', { exact: true })).toBeVisible();
  await orderRow.getByRole('button', { name: 'View PO', exact: true }).click();
  const modal = page.locator('.purchase-order-modal');
  await expect(modal).toBeVisible();
  await expect(modal.locator('.po-letterhead h3')).toBeVisible();
  await expect(modal.getByRole('heading', { name: 'Vendor', exact: true })).toBeVisible();
  await expect(modal.getByRole('heading', { name: 'Ship to', exact: true })).toBeVisible();
  const items = modal.getByRole('table', { name: 'Order items' });
  await expect(items.getByRole('columnheader', { name: 'Unit price', exact: true })).toBeVisible();
  await expect(items.getByRole('cell', { name: '112', exact: true })).toBeVisible();
  await expect(modal.locator('.po-totals').getByText('6,32,800', { exact: true })).toBeVisible();
  await expect(modal.getByRole('heading', { name: 'Authorized by', exact: true })).toBeVisible();
  await expect(modal.getByRole('link', { name: 'Download PDF', exact: true })).toBeVisible();
  const geometry = await modal.evaluate((element) => {
    const body = element.querySelector(':scope > .detail-body');
    const footer = element.querySelector(':scope > .modal-footer');
    return {
      fitsViewport: element.getBoundingClientRect().right <= innerWidth + 1,
      modalOverflow: getComputedStyle(element).overflow,
      bodyOverflow: getComputedStyle(body).overflowY,
      footerOverflow: getComputedStyle(footer).overflowY,
    };
  });
  expect(geometry.fitsViewport).toBe(true);
  expect(geometry.modalOverflow).toBe('hidden');
  expect(['auto', 'scroll']).toContain(geometry.bodyOverflow);
  expect(geometry.footerOverflow).not.toBe('scroll');
  await modal.getByRole('button', { name: 'Close', exact: true }).click();
  if (await picker.isVisible()) await picker.selectOption('receipts');
  else await page.locator('[data-material-tab="receipts"]').click();
  const receiptRow = page
    .getByRole('table', { name: 'Goods receipts', exact: true })
    .getByRole('row')
    .filter({ hasText: 'GRN-PO-UI' });
  await expect(receiptRow.locator('.register-quantities > div')).toHaveText([
    'Delivered 3,500 kg',
    'Accepted 3,000 kg',
    'Rejected 500 kg',
  ]);
  await expect(receiptRow.getByText('Test Receiver', { exact: true })).toBeVisible();
  await expect(receiptRow.getByText('Balance pending', { exact: true })).toBeVisible();
  await receiptRow.getByText('View notes', { exact: true }).click();
  await expect(receiptRow.getByText('Five hundred kilograms damaged in transit.')).toBeVisible();
  await receiptRow.getByRole('link', { name: 'PO-UI-2026-001', exact: true }).click();
  await expect(modal).toBeVisible();
});

test('collapsed desktop sidebar keeps approval badge and releases content width', async ({
  page,
}) => {
  test.skip(page.viewportSize().width <= 750, 'Phone navigation uses an off-canvas sidebar.');
  await login(page);
  const approval = page.locator('aside [data-page="Approvals"]');
  await expect(approval.locator('.count')).toBeVisible();
  const before = await page
    .locator('.content')
    .evaluate((element) => element.getBoundingClientRect().width);
  await page.locator('#sidebar-toggle').click();
  await expect(page.locator('.layout')).toHaveClass(/sidebar-collapsed/);
  await expect(approval.locator('.count')).toBeVisible();
  await expect(page.locator('.notification-menu .notification-count')).toBeVisible();
  const after = await page
    .locator('.content')
    .evaluate((element) => element.getBoundingClientRect().width);
  expect(after).toBeGreaterThan(before + 80);
});

test('laboratory register remains usable at every supported viewport', async ({ page }) => {
  await login(page);
  const project = (await (await page.request.get('/api/data?include=projects')).json()).projects[0];
  const inspection = await mutate(page, 'quality', {
    project_id: project.id,
    title: 'Concrete sample ' + randomUUID(),
    type: 'Material test',
    location: 'Block A',
    drawing_reference: 'S-04 Rev B',
    acceptance_criteria: 'Compressive strength at least 25 MPa',
    responsible_person: 'QA engineer',
    due_date: '2026-11-08',
    attachments: [],
  });
  const sample = 'BROWSER-' + randomUUID();
  await mutate(page, 'laboratory-tests', {
    inspection_id: inspection.id,
    sample_reference: sample,
    test_name: 'Concrete compressive strength',
    standard: 'IS 516',
    laboratory: 'Site laboratory',
    sample_location: 'Block A column C4',
    sampled_date: '2026-11-08',
    due_date: '2026-11-08',
    sampled_by: 'QA engineer',
  });
  await navigate(page, 'Quality & inspections');
  const inspectionButton = page.locator(`[data-quality-id="${inspection.id}"]`);
  const inspectionRow = inspectionButton.locator('xpath=ancestor::tr[1]');
  const isPhone = page.viewportSize().width <= 750;
  await expect(inspectionRow).toHaveCSS('display', isPhone ? 'grid' : 'table-row');
  if (isPhone) {
    expect(
      await inspectionRow.evaluate((row) => {
        const wrap = row.closest('.table-wrap');
        return wrap.scrollWidth - wrap.clientWidth;
      }),
    ).toBeLessThanOrEqual(1);
    await expect(inspectionRow.locator('td[data-label="Inspection / project"]')).toContainText(
      inspection.title,
    );
  }
  await page.getByRole('button', { name: 'Laboratory tests', exact: true }).click();
  const sampleLink = page.getByText(sample, { exact: true });
  await expect(sampleLink).toBeVisible();
  await sampleLink.click();
  await expect(page.getByRole('heading', { name: sample })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test('commercial tab supports independent measurement approval and hides self-review', async ({
  page,
  browser,
}) => {
  await login(page);
  const project = (await (await page.request.get('/api/data?include=projects')).json()).projects[0];
  const code = await mutate(page, 'project-controls/cost-codes', {
    project_id: project.id,
    name: 'Browser measurement package',
  });
  const item = await mutate(page, 'project-controls/boq-items', {
    project_id: project.id,
    cost_code_id: code.id,
    item_no: randomUUID(),
    description: 'Browser measured work',
    unit: 'm3',
    contract_quantity: 100,
    rate: 10,
  });
  const measurement = await mutate(page, 'project-controls/measurements', {
    boq_item_id: item.id,
    measurement_date: '2026-11-01',
    reference: randomUUID(),
    quantity: 25,
  });
  await navigate(page, 'Approvals');
  await expect(page.locator('[data-tab="commercial_reviews"]')).toHaveCount(0);
  await expect(page.locator(`[data-review-measurement="${measurement.id}:Approved"]`)).toHaveCount(
    0,
  );
  const email = `measurement-review-${randomUUID()}@test.invalid`,
    password = 'Review-test-password-2026!';
  await mutate(page, 'users', {
    name: 'Measurement reviewer',
    email,
    password,
    role: 'project_manager',
    project_ids: [project.id],
    permissions: ['approve:measurements'],
  });
  const context = await browser.newContext({
    baseURL: 'http://127.0.0.1:13150',
    viewport: page.viewportSize(),
  });
  try {
    const reviewer = await context.newPage();
    await login(reviewer, email, password);
    await navigate(reviewer, 'Approvals');
    await expect(reviewer.locator('.tabbar [data-tab]')).toHaveCount(1);
    const approvalBadge = reviewer.locator('.nav-item[data-page="Approvals"] .count'),
      initialApprovalCount = Number(await approvalBadge.textContent());
    expect(initialApprovalCount).toBeGreaterThan(0);
    await reviewer.locator('[data-tab="commercial_reviews"]').click();
    await reviewer.locator(`[data-review-measurement="${measurement.id}:Approved"]`).click();
    await expect(reviewer.locator('#toast')).toContainText('Measurement approved');
    if (initialApprovalCount === 1) {
      await expect(approvalBadge).toHaveCount(0);
      await expect(reviewer.getByText('You’re all caught up')).toBeVisible();
    } else {
      await expect(approvalBadge).toHaveText(String(initialApprovalCount - 1));
    }
    const state = await (await reviewer.request.get('/api/project-controls')).json();
    expect(state.measurements.find((row) => row.id === measurement.id).status).toBe('Approved');
    const variation = await mutate(page, 'project-controls/variations', {
      project_id: project.id,
      cost_code_id: code.id,
      variation_no: 'VO-' + randomUUID().slice(0, 8),
      title: 'Additional office protection work',
      description: 'Additional approved scope requiring review',
      reason: 'Changed site requirement',
      submitted_date: '2026-11-02',
      cost_impact: 25000,
      time_impact_days: 2,
    });
    await navigate(reviewer, 'Approvals');
    await expect(approvalBadge).toHaveText(String(initialApprovalCount));
    await reviewer.locator('[data-tab="commercial_reviews"]').click();
    await expect(reviewer.locator('[data-controls-tab="Variations"]')).toHaveClass(/active/);
    await expect(
      reviewer.locator(`[data-review-variation="${variation.id}:Approved"]`),
    ).toBeVisible();
    expect(
      await reviewer.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  } finally {
    await context.close();
  }
});

test('pending equipment requests appear with their data in central approvals', async ({
  page,
  browser,
}) => {
  await login(page);
  const project = (await (await page.request.get('/api/data?include=projects')).json()).projects[0];
  const machine = await mutate(page, 'site-resources/equipment', {
    project_id: project.id,
    name: 'Approval inbox excavator',
    category: 'Excavator',
    registration: 'APP-' + randomUUID().slice(0, 8),
    ownership: 'In-house',
    meter_unit: 'Hours',
    opening_meter: 12,
  });
  const email = `equipment-request-${randomUUID()}@test.invalid`,
    password = 'Equipment-request-password-2026!';
  await mutate(page, 'users', {
    name: 'Equipment requester',
    email,
    password,
    role: 'site_supervisor',
    project_ids: [project.id],
    permissions: ['request:equipment'],
  });
  const context = await browser.newContext({
    baseURL: 'http://127.0.0.1:13150',
    viewport: page.viewportSize(),
  });
  try {
    const requester = await context.newPage();
    await login(requester, email, password);
    const request = await mutate(requester, 'site-resources/equipment-requests', {
      project_id: project.id,
      request_no: 'ER-' + randomUUID().slice(0, 8),
      machine_type: '20-ton excavator',
      work_description: 'Excavate foundation and load spoil',
      site_location: 'Block B foundation',
      required_from: '2026-11-15',
      required_to: '2026-11-18',
      priority: 'Urgent',
      operator_required: true,
    });
    await navigate(page, 'Approvals');
    const tab = page.locator('[data-tab="equipment_requests"]');
    await expect(tab).toContainText('1');
    await tab.click();
    const row = page.locator(`[data-record-id="${request.id}"]`);
    await expect(row).toContainText('20-ton excavator');
    await expect(row).toContainText('Block B foundation');
    await row.getByRole('button', { name: 'Review & allocate' }).click();
    const form = page.locator('#equipment-request-review-form');
    await form.locator('[name="equipment_id"]').selectOption(machine.id);
    await form.locator('[name="decision_note"]').fill('Available and suitable for this work');
    await form.getByRole('button', { name: 'Confirm decision' }).click();
    await expect(page.locator('#toast')).toContainText('decision recorded');
    await expect(page.locator('[data-tab="equipment_requests"]')).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test('Labour & attendance supports a daily muster and readable worker records', async ({
  page,
}) => {
  await login(page);
  const { projects } = await (await page.request.get('/api/data?include=projects')).json();
  const name = 'Muster worker ' + randomUUID();
  const project = projects[0];
  await mutate(page, 'labour/workers', {
    project_id: project.id,
    name,
    trade: 'Mason',
    daily_rate: 1000,
    standard_hours: 8,
    overtime_rate: 0,
  });
  await navigate(page, 'Labour & attendance');

  const phone = page.viewportSize().width <= 750;
  const workspace = page.locator('.labour-workspace');
  const filters = workspace.locator('.labour-filter-panel');
  const workerRow = workspace.locator('.labour-workers-table tbody tr').filter({ hasText: name });
  await expect(workerRow).toBeVisible();
  if (phone) {
    await expect(workerRow).toHaveCSS('display', 'grid');
    await expect(filters.locator('.labour-filters')).toBeHidden();
    await expect(workspace.locator('.labour-pay-summary .stats')).toBeHidden();
    await filters.locator('summary').click();
  }
  await filters.getByLabel('Labour project').selectOption(project.id);
  await expect(filters.getByLabel('Labour project')).toHaveValue(project.id);

  if (!phone) await workspace.locator('.record-action-menu > summary').click();
  await workspace.getByRole('button', { name: /^Daily muster/ }).click();
  const form = page.locator('#labour-form');
  await expect(form.getByRole('heading', { name: 'Daily labour muster' })).toBeVisible();
  await expect(form.locator('[name="project_id"]')).toHaveValue(project.id);
  const musterRow = form.locator('.muster-row').filter({ hasText: name });
  await expect(musterRow).toBeVisible();
  for (const other of await form.locator('.muster-row').filter({ hasNotText: name }).all()) {
    await other.getByRole('checkbox').uncheck();
  }
  await musterRow.getByLabel('Attendance').selectOption('Half day');
  await expect(musterRow.getByLabel('Regular hours')).toHaveValue('4');
  await expect(form.locator('#muster-selection')).toHaveText('1 selected');
  if (phone) await form.locator('.labour-muster-note > summary').click();
  await form.getByLabel('Work / location / notes for these entries').fill('Checked masonry work');
  if (phone) {
    expect(
      await form.locator('.form-grid').evaluate((body) => body.scrollWidth - body.clientWidth),
    ).toBeLessThanOrEqual(1);
    await expect(form.getByRole('button', { name: 'Save attendance' })).toBeInViewport();
  }
  await form.getByRole('button', { name: 'Save attendance' }).click();
  await expect(form).toHaveCount(0);

  await workspace.getByRole('button', { name: 'Attendance', exact: true }).click();
  const entry = workspace.locator('.labour-attendance-table tbody tr').filter({ hasText: name });
  await expect(entry).toContainText('Half day');
  await expect(entry).toContainText('Checked masonry work');
  if (phone) {
    expect(
      await workspace
        .locator('.labour-attendance-table')
        .evaluate((table) => table.scrollWidth - table.clientWidth),
    ).toBeLessThanOrEqual(1);
    await workspace
      .getByRole('combobox', { name: 'More labour sections' })
      .selectOption('Group summaries');
    await expect(
      workspace.getByRole('heading', { name: 'Group summaries', exact: true }),
    ).toBeVisible();
  }
});

test('subcontract workforce controls remain usable on every supported device', async ({ page }) => {
  await login(page);
  const project = (await (await page.request.get('/api/data?include=projects')).json()).projects[0],
    code = 'SC-UI-' + randomUUID().slice(0, 8);
  const order = await mutate(page, 'project-controls/subcontract-orders', {
    project_id: project.id,
    work_order_no: code,
    subcontractor_name: 'Responsive Labour Contractor',
    subcontractor_pan: '600220099',
    contract_type: 'Labour only',
    scope: 'Labour-only masonry package',
    material_responsibility: 'Company supplies cement, sand and reinforcement',
    equipment_responsibility: 'Subcontractor supplies hand tools',
    safety_requirements: 'Induction and PPE required',
    start_date: '2026-11-10',
    end_date: '2027-03-31',
    contract_value: 100000,
    retention_rate: 5,
    advance_amount: 0,
  });
  await navigate(page, 'Project controls');
  const sectionPicker = page.locator('#controls-section-picker');
  if (await sectionPicker.isVisible()) {
    await sectionPicker.selectOption('Subcontracts');
  } else {
    await page.getByRole('tab', { name: 'Subcontracts', exact: true }).click();
  }
  await expect(
    page.getByRole('heading', { name: 'Subcontract workforce & progress' }),
  ).toBeVisible();
  const row = page
    .getByRole('heading', { name: 'Subcontract workforce & progress' })
    .locator('xpath=ancestor::section[1]')
    .locator('tr')
    .filter({ hasText: code });
  await expect(row).toContainText('Labour only');
  await row.getByRole('button', { name: 'Add worker', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Register subcontract worker' })).toBeVisible();
  await expect(page.getByText('will not create company payroll')).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  const worker = await mutate(page, 'project-controls/subcontract-workers', {
    subcontract_order_id: order.id,
    worker_code: 'WORK-1',
    name: 'Masonry crew worker',
    trade: 'Mason',
    joined_date: '2026-11-10',
  });
  const stage = await mutate(page, 'timeline', {
    project_id: project.id,
    title: 'East masonry ' + code,
    start_date: '2026-11-10',
    end_date: '2027-03-31',
    progress: 0,
    weight: 1,
    planned_cost: 0,
  });
  const email = code.toLowerCase() + '@worker.test';
  const password = 'Test-subcontract-field-2026!';
  await mutate(page, 'users', {
    name: 'Recording Engineer',
    email,
    password,
    role: 'engineer',
    project_ids: [project.id],
  });
  await page.context().clearCookies();
  await login(page, email, password);
  await navigate(page, 'Project controls');
  if (await sectionPicker.isVisible()) await sectionPicker.selectOption('Subcontracts');
  else await page.getByRole('tab', { name: 'Subcontracts', exact: true }).click();
  await page.locator(`[data-subattendance="${worker.id}"]`).click();
  const form = page.locator('#control-form');
  await form.getByLabel('Work date').fill('2026-11-11');
  await form.getByLabel('Work stage').selectOption(stage.id);
  await form.getByLabel('Work performed').fill('Built the east wall');
  await form.getByLabel('Work location').fill('Block B');
  await form.getByRole('button', { name: 'Save', exact: true }).click();
  const register = page.locator('[data-subcontract-attendance-register]');
  const attendance = register.getByRole('row').filter({ hasText: code });
  await expect(attendance).toContainText('Built the east wall');
  await expect(attendance).toContainText('Pending');
  await page.context().clearCookies();
  await login(page);
  await navigate(page, 'Project controls');
  if (await sectionPicker.isVisible()) await sectionPicker.selectOption('Subcontracts');
  else await page.getByRole('tab', { name: 'Subcontracts', exact: true }).click();
  await register.getByLabel('Contractor / work order').selectOption(order.id);
  await attendance.getByRole('button', { name: 'Verify / return' }).click();
  const review = page.locator('#review-subcontract-attendance');
  await review.getByLabel('Review note').fill('Checked at Block B');
  await review.getByRole('button', { name: 'Verify attendance' }).click();
  await expect(attendance).toContainText('Verified');
  await expect(attendance).toContainText('Checked at Block B');
});

test('sourcing history remains readable and closable on each device', async ({ page }) => {
  await login(page);
  await page.route('**/api/procurement', async (route) => {
    const response = await route.fetch();
    const records = await response.json();
    const projectId = (await (await page.request.get('/api/data?include=projects')).json())
      .projects[0].id;
    records.rfqs = [
      {
        id: 'history-rfq',
        project_id: projectId,
        rfq_no: 'RFQ-HISTORY',
        status: 'Cancelled',
        minimum_quotes: 3,
        quotation_due_date: '2026-11-01',
      },
    ];
    records.quotations = [];
    records.sourcing_events = Array.from({ length: 12 }, (_, index) => ({
      rfq_id: 'history-rfq',
      action: index === 11 ? 'RFQ cancelled' : 'Supplier award recommended',
      actor_name: 'Site procurement reviewer',
      created_at: `2026-11-01T${String(index).padStart(2, '0')}:00:00Z`,
      snapshot: {
        status: index === 11 ? 'Cancelled' : 'Pending Award',
        recommendation_note: 'Specification and delivery terms reviewed. '.repeat(12),
        review_note: 'Scope superseded after site review.',
      },
    }));
    await route.fulfill({ response, json: records });
  });
  await navigate(page, 'Procurement');
  await page.locator('[data-sourcing-history="history-rfq"]').click();
  const history = page.locator('.sourcing-history');
  await expect(
    history.getByRole('heading', { name: 'RFQ-HISTORY · Sourcing history' }),
  ).toBeVisible();
  await expect(history.locator('li')).toHaveCount(12);
  await history.locator('li').last().scrollIntoViewIfNeeded();
  await expect(history.locator('li').last()).toContainText('Scope superseded');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await history.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(history).toHaveCount(0);
});

test('material request accepts multiple items through the responsive editor', async ({ page }) => {
  await login(page);
  const project = (await (await page.request.get('/api/data?include=projects')).json()).projects[0];
  const reference = randomUUID();
  await navigate(page, 'Procurement');
  await page.locator('#new-request').click();
  const form = page.locator('#multi-material-request-form');
  await form.locator('[name="project_id"]').selectOption(project.id);
  await form.locator('[name="purpose"]').fill('Footing work ' + reference);
  for (let index = 0; index < 2; index++) {
    if (index) await form.locator('#add-material-request-line').click();
    const line = form.locator('[data-request-line]').nth(index);
    await line.locator('[name="item_description"]').fill(reference + ' item ' + index);
    await line.locator('[name="quantity"]').fill(String(index + 2));
    await line.locator('[name="unit"]').fill('bag');
  }
  await expect(form.locator('[data-item-count]')).toHaveText('2');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await form.getByRole('button', { name: 'Submit request', exact: true }).click();
  await expect(form).toHaveCount(0);
  const requestCard = page.locator('.material-request-card').filter({ hasText: reference }).first();
  await expect(requestCard).toBeVisible();
  await expect(requestCard).not.toContainText('2.000');
  await expect(requestCard.getByRole('button', { name: 'Track request' })).toBeVisible();
  await expect(page.locator('.material-request-register table')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  const state = await (await page.request.get('/api/procurement')).json();
  const saved = state.requests.filter((row) => row.item_description.startsWith(reference));
  expect(saved).toHaveLength(2);
  expect(new Set(saved.map((row) => row.batch_id)).size).toBe(1);
  expect(saved.every((row) => row.status === 'Pending Verification')).toBe(true);
});

test('project Materials shows recent updates and separates in-progress and closed purchase requests', async ({
  page,
}) => {
  await login(page);
  const {
    projects: [project, otherProject],
  } = await (await page.request.get('/api/data?include=projects')).json();
  const suffix = randomUUID().slice(0, 8);
  const old = 'Earlier material ' + suffix;
  const fresh = 'Latest material ' + suffix;
  const closed = 'Closed material ' + suffix;
  await page.route('**/api/site-resources', async (route) => {
    const response = await route.fetch();
    const records = await response.json();
    await route.fulfill({ response, json: { ...records, material_transactions: [] } });
  });
  await page.route('**/api/procurement', async (route) => {
    const response = await route.fetch();
    const records = await response.json();
    records.purchase_orders = [];
    records.goods_receipts = [];
    records.store_requests = [];
    const request = (id, item, submitted_at, status = 'Pending Verification') => ({
      id,
      request_no: id,
      project_id: project.id,
      item_description: item,
      status,
      submitted_at,
      request_date: '2026-11-02',
      required_date: '2026-12-31',
      quantity: 10,
      unit: 'bag',
    });
    records.requests = [
      request('MR-EARLIER', old, '2026-11-09T08:00:00Z'),
      request('MR-LATEST', fresh, '2026-11-09T10:00:00Z'),
      request('MR-CLOSED', closed, '2026-11-09T09:00:00Z', 'Rejected'),
      {
        ...request('MR-OTHER', 'Other project material', '2026-11-09T11:00:00Z'),
        project_id: otherProject?.id || 'other',
      },
    ];
    await route.fulfill({ response, json: records });
  });
  await page.goto('/#project/' + project.id + '?section=Materials');
  const recent = page.locator('.project-material-updates');
  await expect(recent.getByRole('button').first()).toHaveText(fresh);
  await expect(page.locator('.material-request-card:visible').first()).toContainText(fresh);
  await expect(page.getByText('Other project material')).toHaveCount(0);
  await expect(page.getByText(closed, { exact: true }).last()).toBeHidden();
  await recent.getByRole('button', { name: closed }).click();
  await expect(page.locator('.material-request-history')).toHaveAttribute('open', '');
  await expect(page.locator('.material-request-history')).toContainText('Request closed');
  const picker = page.locator('#material-section-picker');
  if (await picker.isVisible()) {
    expect(await picker.locator('optgroup').first().locator('option').allTextContents()).toEqual([
      'Request & approve',
      'Source & order',
      'Receive delivery',
      'Stock issue',
      'Record use & returns',
    ]);
    await picker.selectOption('stock');
  } else {
    expect(
      await page.locator('[role="group"][aria-label="Material workflow"] button').allTextContents(),
    ).toEqual([
      'Request & approve',
      'Source & order',
      'Receive delivery',
      'Stock issue',
      'Record use & returns',
    ]);
    await page.getByRole('button', { name: 'Stock balances', exact: true }).click();
  }
  await expect(page.getByRole('heading', { name: 'Current stock balances' })).toBeVisible();
});

test('material request card continues from RFQ through supplier award and purchase order', async ({
  page,
}) => {
  await login(page);
  const project = (await (await page.request.get('/api/data?include=projects')).json()).projects[0],
    item = 'RFQ follow-through ' + randomUUID().slice(0, 8);
  await mutate(page, 'procurement/requests', {
    project_id: project.id,
    item_description: item,
    request_date: '2026-12-01',
    required_date: '2099-12-31',
    quantity: 5,
    unit: 'bag',
  });
  await navigate(page, 'Materials');
  const picker = page.locator('#material-section-picker');
  if (await picker.isVisible()) await picker.selectOption('requests');
  else await page.locator('[data-material-tab="requests"]').click();
  const card = page.locator('.material-request-card').filter({ hasText: item }),
    form = page.locator('#procurement-form'),
    save = () => form.getByRole('button', { name: 'Save', exact: true }).click();
  await card.getByRole('button', { name: 'Verify request' }).click();
  await save();
  await card.getByRole('button', { name: 'Review & approve' }).click();
  await save();

  await card.getByRole('button', { name: 'Start supplier RFQ' }).click();
  await save();
  const recordQuotation = card.getByRole('button', { name: 'Record quotation' });
  await expect(recordQuotation).toBeVisible();
  await card.getByRole('button', { name: 'Track request' }).click();
  await expect(page.getByRole('heading', { name: 'Record supplier quotations' })).toBeVisible();
  await page.getByRole('button', { name: 'Close tracking' }).click();

  await recordQuotation.click();
  const supplierName = 'Quotation supplier ' + randomUUID().slice(0, 8);
  await form.getByRole('searchbox', { name: 'Search saved supplier' }).fill(supplierName);
  await form.getByRole('button', { name: 'Add supplier' }).click();
  await page
    .getByRole('dialog', { name: 'Add supplier' })
    .getByRole('button', { name: 'Save supplier' })
    .click();
  await expect(form.getByLabel('Supplier name')).toHaveValue(supplierName);
  await form.getByLabel('Quotation reference').fill('REF-001');
  await form.getByLabel('Unit rate').fill('100');
  await form.getByLabel('Delivery lead time').fill('2');
  await form.getByRole('button', { name: 'Save & compare' }).click();

  const comparison = page.locator('#quotation-recommendation'),
    recommend = comparison.getByRole('button', { name: 'Submit recommendation' });
  await expect(recommend).toBeDisabled();
  await comparison.getByRole('button', { name: 'Edit quotation from ' + supplierName }).click();
  await expect(form.getByLabel('Unit rate')).toHaveValue('100');
  await form.getByLabel('Unit rate').fill('120');
  await form.getByRole('checkbox', { name: /technically|compliant/i }).check();
  await form.getByRole('button', { name: 'Save & compare' }).click();

  await expect(comparison.getByRole('radio', { name: supplierName })).toBeChecked();
  await expect(comparison.getByLabel('Exception reason')).toHaveAttribute('required', '');
  await comparison.getByLabel('Exception reason').fill('One compliant local supplier available');
  await recommend.click();
  await card.getByRole('button', { name: 'Approve award' }).click();
  await expect(form).toContainText(supplierName);
  await save();

  await card.getByRole('button', { name: 'Create PO from award' }).click();
  await expect(form).toContainText('Approved supplier award');
  await save();
  const order = page.locator('.purchase-order-modal');
  await expect(order).toContainText(supplierName);
  await expect(order).toContainText('120');
  await expect(card.getByRole('button', { name: 'Receive delivery' })).toBeVisible();
});

test('physical stock count is usable on each device and independently approved', async ({
  page,
  browser,
}) => {
  const openCounts = async (target) => {
    const picker = target.locator('#material-section-picker');
    if (await picker.isVisible()) await picker.selectOption('counts');
    else await target.locator('[data-material-tab="counts"]').click();
  };
  await login(page);
  const project = (await (await page.request.get('/api/data?include=projects')).json()).projects[0],
    material = await mutate(page, 'site-resources/materials', {
      project_id: project.id,
      name: 'Browser count material ' + randomUUID().slice(0, 8),
      category: 'Cement',
      unit: 'bags',
      store_location: 'Browser test store',
      opening_stock: 50,
      minimum: 10,
    }),
    email = `stock-counter-${randomUUID()}@test.invalid`,
    password = 'Stock-count-browser-2026!';
  await mutate(page, 'users', {
    name: 'Physical stock counter',
    email,
    password,
    role: 'site_supervisor',
    project_ids: [project.id],
  });
  const context = await browser.newContext({
    baseURL: 'http://127.0.0.1:13150',
    viewport: page.viewportSize(),
  });
  try {
    const counter = await context.newPage();
    await login(counter, email, password);
    await navigate(counter, 'Materials');
    await openCounts(counter);
    await counter.locator('#new-stock-count').click();
    const form = counter.locator('#resource-form'),
      reference = 'PC-' + randomUUID().slice(0, 8);
    await form.locator('[name="material_id"]').selectOption(material.id);
    await form.locator('[name="count_no"]').fill(reference);
    await form.locator('[name="counted_quantity"]').fill('48');
    await form.locator('[name="note"]').fill('Two damaged bags isolated during physical count');
    await form.getByRole('button', { name: 'Submit count' }).click();
    await expect(counter.locator('#toast')).toContainText('Physical count submitted for review');
    await expect(counter.locator('.stock-count-table')).toContainText(reference);
    expect(
      await counter.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);

    await navigate(page, 'Materials');
    await openCounts(page);
    const row = page.locator('.stock-count-table tr').filter({ hasText: reference });
    await row.getByRole('button', { name: 'Approve' }).click();
    await page.locator('#resource-form [name="decision_note"]').fill('Count checked at store');
    await page.locator('#resource-form').getByRole('button', { name: 'Approved' }).click();
    await expect(page.locator('#toast')).toContainText('approved');
    await expect(
      page.locator('.stock-count-table tr').filter({ hasText: reference }),
    ).toContainText('Approved');
    const state = await (await page.request.get('/api/site-resources')).json();
    expect(state.materials.find((item) => item.id === material.id).stock).toBe(48);
  } finally {
    await context.close();
  }
});

test('commercial approvals stay hidden when no decision remains', async ({ page }) => {
  await login(page);
  await navigate(page, 'Approvals');
  await expect(page.locator('[data-tab="commercial_reviews"]')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});

test('daily report approvals use focused decision cards', async ({ page }) => {
  await login(page);
  await navigate(page, 'Approvals');
  const dailyTab = page.locator('[data-tab="daily_reports"]');
  await expect(dailyTab).toBeVisible();
  await dailyTab.click();
  await expect(page.locator('.approval-review-card')).not.toHaveCount(0);
  await expect(page.locator('.approval-review-card').first()).toContainText(
    'Daily progress report',
  );
  await expect(page.getByRole('button', { name: 'Approve report' }).first()).toBeVisible();
  await expect(page.locator('#records table')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});

test('supplier awards stay hidden when no decision remains', async ({ page }) => {
  await login(page);
  await navigate(page, 'Approvals');
  await expect(page.locator('[data-tab="supplier_awards"]')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});

test('director can see their own material requests in the focused decision inbox', async ({
  page,
}) => {
  await login(page);
  const project = (await (await page.request.get('/api/data?include=projects')).json()).projects[0];
  const { user } = await (await page.request.get('/api/session')).json();
  await page.route('**/api/procurement', async (route) => {
    const response = await route.fetch();
    const records = await response.json();
    records.can_verify = true;
    records.requests = [
      {
        id: 'focused-approval-request',
        project_id: project.id,
        request_no: 'MR-FOCUSED-01',
        item_description: 'Site office printer',
        specification: 'Network duplex printer',
        quantity: 1,
        unit: 'unit',
        priority: 'Urgent',
        purpose: 'Project document control',
        required_date: '2026-11-20',
        status: 'Pending Verification',
        submitted_by: user.id,
        submitted_by_name: user.name,
      },
    ];
    await route.fulfill({ response, json: records });
  });
  await page.reload();
  await navigate(page, 'Approvals');
  await page.locator('[data-tab="material_requests"]').click();
  await expect(page.getByRole('heading', { name: 'Material approvals' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Site office printer' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Verify & forward' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Procurement & receiving' })).toHaveCount(0);
  await expect(page.getByText('Open purchase orders')).toHaveCount(0);
  await page.getByRole('button', { name: 'View history' }).click();
  await expect(page.getByText('Current stage')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Project verification required' })).toBeVisible();
  await expect(page.locator('.tracking-steps li')).toHaveCount(7);
  await expect(page.locator('.tracking-steps .is-current')).toContainText('Approval');
  await expect(page.getByText('Project Manager', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});

test('global search opens tasks, documents, workers and bills in their existing views', async ({
  page,
}, testInfo) => {
  await login(page);
  const project = (await (await page.request.get('/api/data?include=projects')).json()).projects[0];
  const token = randomUUID(),
    title = 'Search audit ' + token;
  await mutate(page, 'tasks', {
    project_id: project.id,
    title,
    assignee: 'Search engineer',
    due_date: '2026-12-01',
    priority: 'Medium',
  });
  if (testInfo.project.name === 'desktop') await page.keyboard.press('Control+k');
  else await page.getByRole('button', { name: 'Search workspace', exact: true }).click();
  await page.getByLabel('Search records', { exact: true }).fill(token);
  await page.locator('#global-search-results button').filter({ hasText: title }).click();
  await expect(page.locator('#modal-root')).toContainText(title);
  await page.locator('#modal-root [data-close]').first().click();

  const drawing = 'Search drawing ' + randomUUID();
  await mutate(page, 'project-documents', {
    project_id: project.id,
    title: drawing,
    category: 'Drawing',
    revision_label: 'Initial',
    reference: 'Search reference',
    submission_id: randomUUID(),
    files: [
      {
        name: 'search.png',
        data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=',
      },
    ],
  });
  await page.getByRole('button', { name: 'Search workspace', exact: true }).click();
  await page.getByLabel('Search records', { exact: true }).fill(drawing);
  await page.locator('#global-search-results button').filter({ hasText: drawing }).click();
  await expect(page.locator('#modal-root h2').first()).toHaveText(drawing);
  await page.locator('#modal-root [data-close]').first().click();

  const worker = 'Search worker ' + randomUUID();
  await mutate(page, 'labour/workers', {
    project_id: project.id,
    name: worker,
    trade: 'Mason',
    daily_rate: 1000,
    standard_hours: 8,
    overtime_rate: 0,
  });
  await page.getByRole('button', { name: 'Search workspace', exact: true }).click();
  await page.getByLabel('Search records', { exact: true }).fill(worker);
  await page.locator('#global-search-results button').filter({ hasText: worker }).click();
  await expect(page.locator('#modal-root h2').first()).toHaveText(worker);
  await page.locator('#modal-root [data-close]').first().click();

  const party = await mutate(page, 'commerce/parties', {
    name: 'Search supplier ' + randomUUID(),
    type: 'Supplier',
  });
  const number = 'SEARCH-' + randomUUID();
  await mutate(page, 'commerce/bills', {
    project_id: project.id,
    party_id: party.id,
    type: 'Purchase',
    number,
    bill_date: '2026-11-03',
    due_date: '2026-12-03',
    tax_rate: 0,
    discount: 0,
    lines: [{ description: 'Site materials', quantity: 1, unit: 'item', rate: 100 }],
  });
  await page.getByRole('button', { name: 'Search workspace', exact: true }).click();
  await page.getByLabel('Search records', { exact: true }).fill(number);
  await page.locator('#global-search-results button').filter({ hasText: number }).click();
  await expect(page.locator('#modal-root h2').first()).toContainText(number);
});

test('global search hides other projects and finance categories from a site supervisor', async ({
  page,
}) => {
  await login(page);
  const projects = (await (await page.request.get('/api/data?include=projects')).json()).projects;
  const secret = 'Restricted search ' + randomUUID();
  await mutate(page, 'tasks', {
    project_id: projects[1].id,
    title: secret,
    assignee: 'Other site',
    due_date: '2026-12-01',
    priority: 'Medium',
  });
  const email = 'search-supervisor-' + randomUUID() + '@test.invalid',
    password = 'Search-supervisor-password!';
  await mutate(page, 'users', {
    name: 'Search supervisor',
    email,
    password,
    role: 'site_supervisor',
    project_ids: [projects[0].id],
  });
  await page.request.post('/api/logout', { data: {} });
  await login(page, email, password);
  await page.getByRole('button', { name: 'Search workspace', exact: true }).click();
  await page.getByLabel('Search records', { exact: true }).fill(secret);
  await expect(page.locator('#global-search-status')).toContainText('No matching records');
  await expect(page.locator('#global-search-type option[value="bills"]')).toHaveCount(0);
  await expect(page.locator('#global-search-type option[value="expenses"]')).toHaveCount(0);
  await page.locator('#modal-root [data-close]').first().click();
  await page.getByRole('button', { name: 'Approval reminders', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Reminder timings', exact: true })).toHaveCount(0);
});

test('approval reminders allow director timing changes and clear independently approved reports', async ({
  page,
  browser,
}) => {
  await login(page);
  const project = (await (await page.request.get('/api/data?include=projects')).json()).projects[0];
  const email = 'reminder-manager-' + randomUUID() + '@test.invalid',
    password = 'Reminder-manager-password!';
  await mutate(page, 'users', {
    name: 'Reminder submitter',
    email,
    password,
    role: 'project_manager',
    project_ids: [project.id],
  });
  const context = await browser.newContext({ baseURL: 'http://127.0.0.1:13150' });
  try {
    await context.request.post('/api/login', { data: { email, password } });
    const activity = 'Reminder report ' + randomUUID();
    const created = await context.request.post('/api/daily_reports', {
      data: {
        project_id: project.id,
        report_date: '2026-11-03',
        activity,
        workers: 1,
        weather: 'Clear',
      },
    });
    expect(created.ok()).toBeTruthy();
    const report = await created.json();
    await page.getByRole('button', { name: 'Approval reminders', exact: true }).click();
    await expect(page.locator('.reminder-results')).toContainText(activity);
    await page.getByRole('button', { name: 'Reminder timings', exact: true }).click();
    await page.getByLabel('Remind after (hours)', { exact: true }).fill('8');
    await page.getByLabel('Escalate after (hours)', { exact: true }).fill('48');
    await page.getByRole('button', { name: 'Save timings', exact: true }).click();
    await expect(page.locator('#modal-root')).toContainText('Remind after 8 hours');
    await page.locator('.reminder-results button').filter({ hasText: activity }).click();
    const reportDialog = page.getByRole('dialog');
    await reportDialog.getByRole('button', { name: 'Approve report', exact: true }).click();
    await expect(reportDialog.locator('.report-title')).toContainText('Approved');
    const remaining = await (await page.request.get('/api/reminders')).json();
    expect(remaining.items.some((item) => item.id === report.id)).toBeFalsy();
  } finally {
    const session = await (await page.request.get('/api/session')).json();
    await page.request.patch('/api/reminders/settings', {
      headers: { 'X-CSRF-Token': session.csrf_token },
      data: { remind_after_hours: 24, escalate_after_hours: 72 },
    });
    await context.close();
  }
});

test('personal dashboards support reordering, visibility, width, persistence and defaults', async ({
  page,
  browser,
}, testInfo) => {
  await login(page);
  const email = `layout-${randomUUID()}@test.invalid`,
    password = 'Dashboard-browser-password!';
  await mutate(page, 'users', {
    name: 'Dashboard owner',
    email,
    password,
    role: 'director',
    project_ids: [],
  });
  await page.request.post('/api/logout', { data: {} });
  await login(page, email, password);
  await page.getByRole('button', { name: 'Customize dashboard', exact: true }).click();
  const form = page.locator('#dashboard-layout-form');
  if (testInfo.project.name === 'desktop') {
    await form
      .locator('[data-layout-id="health"] .dashboard-drag-handle')
      .dragTo(form.locator('[data-layout-id="summary"] .dashboard-drag-handle'));
    await expect(form.locator('[data-layout-id]').first()).toHaveAttribute(
      'data-layout-id',
      'health',
    );
    await form.getByRole('button', { name: 'Restore defaults', exact: true }).click();
  }

  await form.getByLabel('Expenses by category', { exact: true }).uncheck();
  await form.getByLabel('Width for Project performance', { exact: true }).selectOption('full');
  await form.getByRole('button', { name: 'Move Summary cards down', exact: true }).click();
  await form.getByRole('button', { name: 'Save layout', exact: true }).click();
  await expect(page.locator('#toast')).toHaveClass(/toast-success/);
  await expect(page.locator('#toast')).toContainText('saved');
  const sections = page.locator('.personal-dashboard-grid > [data-widget-id]');
  await expect(sections.first()).toHaveAttribute('data-widget-id', 'performance');
  await expect(page.locator('[data-widget-id="expenses"]')).toBeHidden();
  await expect(page.locator('[data-widget-id="performance"]')).toHaveClass(/dashboard-widget-full/);
  await page.reload();
  await expect(sections.first()).toHaveAttribute('data-widget-id', 'performance');
  const otherContext = await browser.newContext({
    baseURL: 'http://127.0.0.1:13150',
    viewport: page.viewportSize(),
  });
  try {
    const other = await otherContext.newPage();
    await login(other, email, password);
    await expect(
      other.locator('.personal-dashboard-grid > [data-widget-id]').first(),
    ).toHaveAttribute('data-widget-id', 'performance');
    await expect(other.locator('[data-widget-id="expenses"]')).toBeHidden();
  } finally {
    await otherContext.close();
  }
  await page.screenshot({ path: testInfo.outputPath('personal-dashboard.png'), fullPage: true });

  await expect(page.locator('[data-widget-id="expenses"]')).toBeHidden();
  await page.getByRole('button', { name: 'Customize dashboard', exact: true }).click();
  await form.getByLabel('Expenses by category', { exact: true }).check();
  await form.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.locator('[data-widget-id="expenses"]')).toBeHidden();
  await page.getByRole('button', { name: 'Customize dashboard', exact: true }).click();
  await form.getByRole('button', { name: 'Restore defaults', exact: true }).click();
  await form.getByRole('button', { name: 'Save layout', exact: true }).click();
  await expect(sections.first()).toHaveAttribute('data-widget-id', 'summary');
  await expect(page.locator('[data-widget-id="expenses"]')).toBeVisible();
});

test('dashboard customization respects permissions and supports hiding all sections', async ({
  page,
}) => {
  await login(page);
  const projects = (await (await page.request.get('/api/data?include=projects')).json()).projects;
  const email = `layout-supervisor-${randomUUID()}@test.invalid`,
    password = 'Supervisor-layout-password!';
  await mutate(page, 'users', {
    name: 'Supervisor dashboard',
    email,
    password,
    role: 'site_supervisor',
    project_ids: [projects[0].id],
  });
  await page.request.post('/api/logout', { data: {} });
  await login(page, email, password);
  const defaults = await (await page.request.get('/api/dashboard/layout')).json();
  expect(defaults.version).toBe(0);
  await page.getByRole('button', { name: 'Customize dashboard', exact: true }).click();
  const form = page.locator('#dashboard-layout-form');
  await expect(form.getByLabel('Expenses by category', { exact: true })).toHaveCount(0);
  await expect(form.getByLabel('Project portfolio', { exact: true })).toHaveCount(0);
  for (const checkbox of await form.locator('input[type="checkbox"]').all())
    await checkbox.uncheck();
  await form.getByRole('button', { name: 'Save layout', exact: true }).click();
  await expect(page.locator('.dashboard-empty')).toContainText('All dashboard sections are hidden');
  await page.getByRole('button', { name: 'Customize dashboard', exact: true }).click();
  await form.getByRole('button', { name: 'Restore defaults', exact: true }).click();
  await form.getByRole('button', { name: 'Save layout', exact: true }).click();
  await expect(page.locator('.dashboard-empty')).toHaveCount(0);
  await expect(page.locator('[data-widget-id="shortcuts"]')).toBeVisible();
});

test('dashboard loads without accounts and profiles load without operational registers', async ({
  page,
}) => {
  const requests = [];
  page.on('request', (request) => {
    if (request.url().includes('/api/')) requests.push(new URL(request.url()).pathname);
  });
  await login(page);
  expect(requests).not.toContain('/api/commerce');
  expect(requests).not.toContain('/api/users');
  requests.length = 0;
  await page.locator('.account-menu summary').click();
  await page.locator('[data-page="Profile"]').click();
  await expect(
    page.getByRole('heading', { name: 'My profile & security', exact: true }),
  ).toBeVisible();
  for (const path of ['/api/commerce', '/api/labour', '/api/site-resources', '/api/procurement'])
    expect(requests).not.toContain(path);
});

test('daily report submission shows confirmation and independent reviewer can approve', async ({
  page,
  browser,
}) => {
  await login(page);
  const projects = (await (await page.request.get('/api/data?include=projects')).json()).projects;
  const email = `reporter-${randomUUID()}@test.invalid`,
    password = 'Reporter-browser-password!';
  await mutate(page, 'users', {
    name: 'Browser Site Reporter',
    email,
    password,
    role: 'site_supervisor',
    project_ids: [projects[0].id],
  });
  const context = await browser.newContext({
    baseURL: 'http://127.0.0.1:13150',
    viewport: page.viewportSize(),
  });
  const reporter = await context.newPage();
  try {
    await login(reporter, email, password);
    const activity = 'Browser concrete inspection ' + randomUUID();
    await mutate(reporter, 'daily_reports', {
      project_id: projects[0].id,
      report_date: '2026-11-03',
      activity,
      workers: 3,
      notes: 'Footing inspection completed.',
      weather: 'Clear',
    });
    await navigate(reporter, 'Site report builder');
    await reporter.getByRole('button', { name: 'Daily progress history', exact: true }).click();
    await expect(reporter.locator('#records')).toContainText(activity);
    await expect(reporter.locator('[data-create="daily_reports"]')).toHaveCount(0);
    await page.reload();
    const attention = page.locator('.attention-item').filter({ hasText: activity });
    await expect(attention).toContainText('Authorized project reviewer');
    await attention.click();
    const reportDialog = page.getByRole('dialog');
    await reportDialog.getByRole('button', { name: 'Approve report', exact: true }).click();
    await expect(reportDialog.locator('.report-title')).toContainText('Approved');
    const records = await (await reporter.request.get('/api/records/daily_reports')).json();
    expect(records.records.find((record) => record.activity === activity).status).toBe('Approved');
  } finally {
    await context.close();
  }
});

test('pilot supervisor submits measured work and manager opens its photo from project history', async ({
  page,
  browser,
}) => {
  test.setTimeout(60000);
  await login(page);
  const [project] = (await (await page.request.get('/api/data?include=projects')).json()).projects;
  const password = 'Pilot-browser-password-2026!';
  const title = 'Footing concrete ' + randomUUID();
  const notes = 'Checked reinforcement spacing. Placed concrete in footing F2. Started curing.';
  const photo = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=',
    'base64',
  );
  for (const role of ['site_supervisor', 'project_manager']) {
    const email = randomUUID() + '@test.invalid';
    await mutate(page, 'users', { name: role, email, password, role, project_ids: [project.id] });
    const context = await browser.newContext({
      baseURL: 'http://127.0.0.1:13150',
      viewport: page.viewportSize(),
    });
    try {
      const user = await context.newPage();
      await login(user, email, password);
      if (role === 'site_supervisor') {
        await mutate(user, 'daily_reports', {
          project_id: project.id,
          report_date: '2026-11-03',
          activity: title,
          workers: 3,
          notes,
          quantity: 6,
          unit: 'm³',
          weather: 'Clear',
          attachments: [{ name: 'footing.png', data: photo.toString('base64') }],
        });
      } else {
        await navigate(user, 'Projects');
        await user
          .locator('[data-detail="' + project.id + '"]:visible')
          .first()
          .click();
        await openProjectSection(user, 'Progress & reports');
        await user.getByRole('button', { name: title, exact: true }).click();
        const report = user.locator('#modal-root');
        await expect(report).toContainText(notes);
        await expect(report).toContainText('6 m³');
        await expect(report.locator('.report-title')).toContainText('Pending');
        const src = await report.getByRole('img', { name: 'footing.png' }).getAttribute('src');
        expect(await (await user.request.get(src)).body()).toEqual(photo);
      }
    } finally {
      await context.close();
    }
  }
});

test('a queued legacy field report still synchronizes once connectivity returns', async ({
  page,
  context,
}) => {
  await login(page);
  await navigate(page, 'Site report builder');
  await page.getByRole('button', { name: 'Daily progress history', exact: true }).click();
  const {
    projects: [project],
  } = await (await page.request.get('/api/data?include=projects')).json();
  const activity = `Offline field report ${randomUUID()}`;
  await context.setOffline(true);
  await page.evaluate(
    ({ activity, projectId, id }) =>
      new Promise((resolve, reject) => {
        const opening = indexedDB.open('nirman-field-v1');
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const transaction = opening.result.transaction('queue', 'readwrite');
          transaction.onerror = () => reject(transaction.error);
          transaction.oncomplete = () => {
            opening.result.close();
            resolve();
          };
          transaction.objectStore('queue').put({
            id,
            account: sessionStorage.getItem('nirman-offline-account'),
            path: 'daily_reports',
            method: 'POST',
            state: 'Queued',
            label: activity,
            project_id: projectId,
            created_at: new Date().toISOString(),
            body: {
              project_id: projectId,
              report_date: '2026-11-03',
              activity,
              workers: 2,
              weather: 'Clear',
              submission_id: id,
            },
          });
        };
      }),
    { activity, projectId: project.id, id: randomUUID() },
  );
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise((resolve, reject) => {
            const opening = indexedDB.open('nirman-field-v1');
            opening.onerror = () => reject(opening.error);
            opening.onsuccess = () => {
              const request = opening.result.transaction('queue').objectStore('queue').count();
              request.onerror = () => reject(request.error);
              request.onsuccess = () => resolve(request.result);
            };
          }),
      ),
    )
    .toBe(1);
  await context.setOffline(false);
  await expect
    .poll(async () => {
      const response = await page.request.get('/api/records/daily_reports');
      if (!response.ok()) return false;
      return (await response.json()).records.some((record) => record.activity === activity);
    })
    .toBe(true);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect
    .poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)))
    .toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('.layout')).toBeVisible();
  await expect(page.locator('.offline-status')).toBeHidden();
  await context.setOffline(false);
});

test('a stage creates one Daily Site Report with linked work and photo evidence', async ({
  page,
}) => {
  await login(page);
  const {
    projects: [project],
  } = await (await page.request.get('/api/data?include=projects')).json();
  const stage = await mutate(page, 'timeline', {
    project_id: project.id,
    title: 'DPR stage ' + randomUUID(),
    start_date: '2026-11-05',
    end_date: '2027-12-01',
    progress: 0,
    weight: 1,
    planned_cost: 0,
  });
  const stageUrl =
    '/#project/' + project.id + '?section=' + encodeURIComponent('Stage:' + stage.id + ':Work');
  await page.goto(stageUrl);
  await page.getByRole('button', { name: 'Create daily report', exact: true }).click();
  const generator = page.locator('#site-report-generate');
  await expect(generator.getByLabel('Project')).toHaveValue(project.id);
  await expect(generator).toContainText(stage.title);
  const date = await generator.getByLabel('Report date').inputValue();
  await generator.getByRole('button', { name: 'Generate draft', exact: true }).click();
  const editor = page.locator('#site-report-edit-form');
  const activity = editor
    .locator('[data-kind="activity"]')
    .filter({ has: page.locator('input[name="milestone_id"][value="' + stage.id + '"]') });
  await expect(activity.getByLabel('Activity', { exact: true })).toHaveValue(stage.title);
  await activity.getByLabel('Approximate quantity').fill('4');
  await activity.getByLabel('Unit', { exact: true }).fill('m³');
  await openSiteReportSection(page, 'Overview');
  const photo = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=',
    'base64',
  );
  const photoName = 'stage-work-' + randomUUID() + '.png';
  await editor
    .locator('[name="site_media"]')
    .setInputFiles({ name: photoName, mimeType: 'image/png', buffer: photo });
  await editor.getByRole('button', { name: 'Save detailed report' }).click();
  const preview = page.locator('.site-report-preview');
  await expect(preview).toContainText(stage.title);
  const image = preview.getByRole('img', { name: photoName });
  const path = await image.getAttribute('src');
  expect(await (await page.request.get(path)).body()).toEqual(photo);
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.goto(stageUrl);
  await page
    .locator('[data-stage-site-reports]')
    .getByRole('button', { name: 'Open report', exact: true })
    .click();
  await expect(preview).toContainText(stage.title);
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.goto(stageUrl);
  await page.getByRole('button', { name: 'Create daily report', exact: true }).click();
  await generator.getByRole('button', { name: 'Generate draft', exact: true }).click();
  await expect(activity).toHaveCount(1);
  await expect(activity.getByLabel('Approximate quantity')).toHaveValue('4');
  const response = await page.request.get(
    '/api/site-report-builder?project_id=' + project.id + '&report_date=' + date,
  );
  const { records } = await response.json();
  expect(records.filter((report) => report.status === 'Draft')).toHaveLength(1);
});

test('site-report builder snapshots, submits, independently approves and exports the day', async ({
  page,
  browser,
}) => {
  await login(page);
  const project = (await (await page.request.get('/api/data?include=projects')).json()).projects[0];
  const email = `site-report-${randomUUID()}@test.invalid`,
    password = 'Site-report-browser-password!';
  await mutate(page, 'users', {
    name: 'Browser Site Report Author',
    email,
    password,
    role: 'site_supervisor',
    project_ids: [project.id],
  });
  const context = await browser.newContext({
    baseURL: 'http://127.0.0.1:13150',
    viewport: page.viewportSize(),
  });
  const author = await context.newPage();
  try {
    await login(author, email, password);
    await navigate(author, 'Site report builder');
    await author.locator('#site-report-generate [name="project_id"]').selectOption(project.id);
    await author.locator('#site-report-generate [name="report_date"]').fill('2026-11-03');
    await author.getByRole('button', { name: 'Generate draft', exact: true }).click();
    await expect(
      author
        .locator('.site-report-preview')
        .getByRole('heading', { name: 'Daily Site Report', exact: true }),
    ).toBeVisible();
    await author.getByRole('button', { name: 'Edit report', exact: true }).click();
    await openSiteReportSection(author, 'Next-day plan');
    await author
      .locator('#site-report-edit-form [name="lookahead"]')
      .fill('Prepare tomorrow’s verified work front.');
    await author.getByRole('button', { name: 'Save detailed report', exact: true }).click();
    author.once('dialog', (dialog) => dialog.accept('Site registers checked.'));
    await author.getByRole('button', { name: 'Verify & submit for approval', exact: true }).click();
    await expect(author.locator('#toast')).toContainText('Report submitted');

    await navigate(page, 'Site report builder');
    await page
      .locator('#records tr, main tr')
      .filter({ hasText: 'Browser Site Report Author' })
      .filter({ hasText: 'Pending' })
      .getByRole('button', { name: 'Open report', exact: true })
      .first()
      .click();
    await expect(page.locator('.site-report-preview')).toContainText('Pending');
    page.once('dialog', (dialog) => dialog.accept('Browser management review complete.'));
    await page.getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(page.locator('#toast')).toContainText('Report approved');
    await expect(page.getByRole('link', { name: 'Download approved PDF' })).toBeVisible();
    const hrefs = await page
      .locator('.site-report-actions a')
      .evaluateAll((links) => links.map((link) => link.getAttribute('href')));
    const pdf = await page.request.get(hrefs.find((href) => href.includes('format=pdf')));
    const excel = await page.request.get(hrefs.find((href) => href.includes('format=xlsx')));
    expect(pdf.ok()).toBeTruthy();
    expect((await pdf.body()).subarray(0, 4).toString()).toBe('%PDF');
    expect(excel.ok()).toBeTruthy();
    expect((await excel.body()).subarray(0, 2).toString()).toBe('PK');
  } finally {
    await context.close();
  }
});

test('RFI register submits, independently answers and exports controlled registers', async ({
  page,
  browser,
}) => {
  await login(page);
  const project = (await (await page.request.get('/api/data?include=projects')).json()).projects[0];
  const email = `rfi-author-${randomUUID()}@test.invalid`,
    password = 'Rfi-browser-password-2026!';
  await mutate(page, 'users', {
    name: 'Browser RFI Author',
    email,
    password,
    role: 'engineer',
    project_ids: [project.id],
  });
  const context = await browser.newContext({
    baseURL: 'http://127.0.0.1:13150',
    viewport: page.viewportSize(),
  });
  const author = await context.newPage();
  try {
    await login(author, email, password);
    await navigate(author, 'RFIs & submittals');
    await author.getByRole('button', { name: 'New item', exact: true }).click();
    const form = author.locator('#correspondence-form'),
      title = `Bearing detail ${randomUUID()}`;
    await form.locator('[name="project_id"]').selectOption(project.id);
    await form.locator('[name="title"]').fill(title);
    await form.locator('[name="description"]').fill('Confirm the bearing reinforcement detail.');
    await form.locator('[name="due_date"]').fill('2026-11-06');
    await form.locator('[name="assigned_to"]').fill('Design consultant');
    await form.locator('[name="schedule_impact"]').check();
    await form.locator('[name="delay_days"]').fill('3');
    await form.getByRole('button', { name: 'Create draft', exact: true }).click();
    await expect(author.locator('.correspondence-detail')).toContainText(title);
    await author.getByRole('button', { name: 'Submit', exact: true }).click();
    await expect(author.locator('#toast')).toContainText('updated');

    await navigate(page, 'RFIs & submittals');
    await page
      .locator('tr')
      .filter({ hasText: title })
      .getByRole('button', { name: 'Open' })
      .click();
    await page.getByRole('button', { name: 'Answer RFI', exact: true }).click();
    const decision = page.locator('#correspondence-decision-form');
    await decision.locator('[name="response"]').fill('Use detail B from drawing revision C.');
    await decision.locator('[name="review_note"]').fill('Design response verified.');
    await decision.getByRole('button', { name: 'Save answered', exact: true }).click();
    await expect(page.locator('#toast')).toContainText('updated');
    const pdf = await page.request.get('/api/correspondence/export?format=pdf');
    const excel = await page.request.get('/api/correspondence/export?format=xlsx');
    expect((await pdf.body()).subarray(0, 4).toString()).toBe('%PDF');
    expect((await excel.body()).subarray(0, 2).toString()).toBe('PK');
  } finally {
    await context.close();
  }
});

test('drawing submittal freezes and independently approves the selected document revision', async ({
  page,
  browser,
}) => {
  await login(page);
  const project = (await (await page.request.get('/api/data?include=projects')).json()).projects[0],
    reference = 'DWG-' + randomUUID().slice(0, 8),
    drawing = await mutate(page, 'project-documents', {
      project_id: project.id,
      title: 'Controlled browser drawing ' + reference,
      category: 'Drawing',
      reference,
      description: 'Drawing submitted for formal review',
      revision_label: 'Rev A',
      submission_id: randomUUID(),
      files: [
        {
          name: 'controlled-drawing.png',
          data: Buffer.from(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nWQAAAAASUVORK5CYII=',
            'base64',
          ).toString('base64'),
        },
      ],
    }),
    email = `drawing-author-${randomUUID()}@test.invalid`,
    password = 'Drawing-author-browser-2026!';
  await mutate(page, 'users', {
    name: 'Drawing submittal author',
    email,
    password,
    role: 'engineer',
    project_ids: [project.id],
  });
  const context = await browser.newContext({
    baseURL: 'http://127.0.0.1:13150',
    viewport: page.viewportSize(),
  });
  try {
    const author = await context.newPage();
    await login(author, email, password);
    await navigate(author, 'RFIs & submittals');
    await author.getByRole('button', { name: 'New item', exact: true }).click();
    const form = author.locator('#correspondence-form'),
      title = 'Formal drawing review ' + reference;
    await form.locator('[name="kind"]').selectOption('Submittal');
    await form.locator('[name="project_id"]').selectOption(project.id);
    await form.locator('[name="document_id"]').selectOption(drawing.id);
    await form.locator('[name="title"]').fill(title);
    await form.locator('[name="category"]').fill('Drawing');
    await form.locator('[name="description"]').fill('Review Rev A for construction use.');
    await form.locator('[name="due_date"]').fill('2026-11-08');
    await form.locator('[name="assigned_to"]').fill('Project manager');
    await form.getByRole('button', { name: 'Create draft', exact: true }).click();
    await expect(author.locator('.correspondence-detail')).toContainText('frozen revision 1');
    await author.getByRole('button', { name: 'Submit', exact: true }).click();
    await expect(author.locator('#toast')).toContainText('updated');
    expect(await author.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );

    await navigate(page, 'RFIs & submittals');
    await page
      .locator('tr')
      .filter({ hasText: title })
      .getByRole('button', { name: 'Open' })
      .click();
    await page.getByRole('button', { name: 'Approve', exact: true }).click();
    const decision = page.locator('#correspondence-decision-form');
    await decision.locator('[name="response"]').fill('Revision checked against design criteria.');
    await decision.getByRole('button', { name: 'Save approved', exact: true }).click();
    await expect(page.locator('#toast')).toContainText('updated');
    const documents = await (await page.request.get('/api/project-documents')).json(),
      saved = documents.records.find((document) => document.id === drawing.id);
    expect(saved.versions[0].approval_status).toBe('Approved');
    expect(saved.versions[0].reviewed_by_name).toBe('Administrator');
    expect(saved.versions[0].submittal_number).toMatch(/^SUB-/);
  } finally {
    await context.close();
  }
});

test('Project portfolio filters the register and keeps the review in a separate view', async ({
  page,
}) => {
  await login(page);
  await page.route(/\/api\/portfolio(?:\?.*)?$/, async (route) => {
    const response = await route.fetch();
    const portfolio = await response.json();
    const project = portfolio.rows[0];
    portfolio.reviews = [
      { project_id: project.id, review_date: project.local_day, metrics: project },
    ];
    await route.fulfill({ response, json: portfolio });
  });
  await navigate(page, 'Projects');
  const register = page.locator('#project-register');
  const review = page.locator('#portfolio-review');
  const views = page.getByRole('group', { name: 'Project views' });
  await expect(views.getByRole('button', { name: 'Project register' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(review).toBeHidden();
  const rows = register.locator('tbody tr');
  await expect(rows.nth(1)).toBeVisible();
  if (page.viewportSize().width <= 750) {
    await expect(rows.first()).toHaveCSS('display', 'grid');
    const first = await rows.first().boundingBox();
    const second = await rows.nth(1).boundingBox();
    expect(second.y - (first.y + first.height)).toBeGreaterThanOrEqual(8);
  }
  expect(
    await register.evaluate((section) => section.scrollWidth - section.clientWidth),
  ).toBeLessThanOrEqual(1);

  await expect(page.locator('.portfolio-metrics dd').first()).toHaveText(/^\d+$/);
  const status = page.locator('#portfolio-status');
  const selected = (await status.locator('option').allTextContents())[1];
  await status.selectOption({ label: selected });
  await expect(register.locator('tbody tr:first-child td[data-label="Status"]')).toHaveText(
    selected,
  );
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(status).toHaveValue('');

  await views.getByRole('button', { name: 'Portfolio review' }).click();
  await expect(register).toBeHidden();
  await expect(review.getByRole('heading', { name: 'Portfolio review' })).toBeVisible();
  const cards = review.locator('.portfolio-review-card');
  await expect(cards.nth(1)).toBeVisible();
  if (page.viewportSize().width > 750) {
    // A sidebar or split view can constrain the review even at a desktop viewport width.
    await review.evaluate((section) => {
      section.style.maxWidth = '602px';
    });
  }
  const firstCard = await cards.nth(0).boundingBox();
  const secondCard = await cards.nth(1).boundingBox();
  expect(secondCard.y).toBeGreaterThanOrEqual(firstCard.y + firstCard.height);
  expect(
    await review.evaluate((section) => section.scrollWidth - section.clientWidth),
  ).toBeLessThanOrEqual(1);
  const savedCard = cards
    .filter({ has: page.getByRole('button', { name: 'View review' }) })
    .first();
  const viewReview = savedCard.getByRole('button', { name: 'View review' });
  await viewReview.click();
  await expect(savedCard.locator('[data-review-detail] h3')).toBeVisible();
  await expect(viewReview).toHaveAttribute('aria-expanded', 'true');
  await viewReview.click();
  await expect(savedCard.locator('[data-review-detail]')).toBeHidden();
  await review.getByLabel('Review as of').fill('2026-12-20');
  await expect(review.getByText('Saved reviews on or before 2026-12-20')).toBeVisible();
  await review.getByRole('button', { name: 'Return to current' }).click();
  await expect(review.getByLabel('Review as of')).toHaveValue('');

  await views.getByRole('button', { name: 'Project register' }).click();
  await expect(review).toBeHidden();
  await rows
    .first()
    .getByRole('button', { name: /^Open / })
    .click();
  if (page.viewportSize().width <= 750)
    await expect(
      page.getByRole('combobox', { name: 'Project section', exact: true }),
    ).toBeInViewport();
  else await expect(page.locator('[data-project-section="Overview"]')).toBeVisible();
  await page.locator('#back-projects').click();
  await expect(register).toBeVisible();
});

test('project document upload and authenticated preview work', async ({ page }) => {
  await login(page);
  await navigate(page, 'Projects');
  await page.locator('[data-detail]:visible').first().click();
  await openProjectSection(page, 'Documents');
  await page.locator('#project-document-new').click();
  const title = 'Browser drawing ' + randomUUID(),
    form = page.locator('#project-document-form');
  await form.locator('[name="title"]').fill(title);
  await form.locator('[name="file"]').setInputFiles({
    name: 'drawing.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=',
      'base64',
    ),
  });
  await form.getByRole('button', { name: 'Upload document', exact: true }).click();
  await expect(page.locator('#modal-root')).toBeEmpty();
  await page.getByRole('button', { name: title, exact: true }).click();
  const image = page.locator('#modal-root img');
  await expect(image).toBeVisible();
  expect((await page.request.get(await image.getAttribute('src'))).ok()).toBeTruthy();
});

test('project overview provides a responsive operational command centre', async ({ page }) => {
  await login(page);
  await navigate(page, 'Projects');
  await page.locator('[data-detail]:visible').first().click();
  await expect(page.getByText('Project command centre')).toBeVisible();
  await expect(page.locator('.command-kpis article')).toHaveCount(4);
  await expect(page.locator('.command-signals button')).not.toHaveCount(0);
  await page.locator('[data-command-section="Materials"]').click();
  await expect(page.locator('[data-project-section="Materials"]')).toHaveClass(/active/);
  await openProjectSection(page, 'Overview');
  await expect(page.locator('.project-command-centre')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('Timeline creates a main stage before adding work packages under it', async ({ page }) => {
  await login(page);
  const {
    projects: [project],
  } = await (await page.request.get('/api/data?include=projects')).json();
  const url = '/#project/' + project.id + '?section=';
  await page.goto(url + 'Work%20packages');
  await expect(page.locator('[data-project-section="Timeline"]')).toHaveClass(/active/);
  await expect(page.locator('[data-project-section="Work packages"]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add work package', exact: true })).toHaveCount(0);

  const suffix = randomUUID().slice(0, 8);
  const stageName = 'Site clearance ' + suffix;
  const name = 'Remove obstructions ' + suffix;
  await page.getByRole('button', { name: 'Add main stage', exact: true }).click();
  const milestone = page.locator('#milestone-form');
  await expect(milestone.locator('[name="cost_code_id"]')).toHaveValue('');
  await milestone.getByLabel('Stage / milestone name').fill(stageName);
  await milestone.getByLabel('Stage start date').fill('2026-11-05');
  await milestone.getByLabel('Target working days').fill('10');
  await milestone.getByRole('button', { name: 'Save milestone' }).click();
  const card = page
    .locator('.milestone-card')
    .filter({ has: page.getByRole('heading', { name: stageName, exact: true }) });
  await card.getByRole('button', { name: 'Manage work packages' }).click();

  const panel = page.locator('.stage-package-panel');
  await panel.getByRole('button', { name: 'Add work package', exact: true }).click();
  const packageForm = page.locator('#package-form');
  await packageForm.getByLabel('Work section / location').fill(name);
  await packageForm.getByRole('button', { name: 'Create package and plan its schedule' }).click();
  await expect(milestone.getByLabel('Stage / milestone name')).toHaveValue(name);

  const { packages } = await (await page.request.get('/api/work-packages')).json();
  const workPackage = packages.find((row) => row.project_id === project.id && row.name === name);
  const stages = await (await page.request.get('/api/timeline')).json();
  const stage = stages.find((row) => row.project_id === project.id && row.title === stageName);
  expect(workPackage.parent_code).toBe(packages.find((row) => row.id === stage.cost_code_id).code);
  await expect(milestone.locator('[name="cost_code_id"]')).toHaveValue(workPackage.id);

  await milestone.getByRole('button', { name: 'Back to timeline' }).click();
  const packageRow = panel.locator('.stage-package-row').filter({ hasText: name });
  await expect(packageRow).toContainText('Unscheduled');
  await packageRow.getByRole('button', { name: 'Plan milestone' }).click();
  await milestone.getByLabel('Target working days').fill('3');
  await milestone.getByRole('button', { name: 'Save milestone' }).click();
  await expect(packageRow.getByRole('button', { name: 'Open milestone' })).toBeVisible();
});

test('the next main stage starts from the previous main stage’s planned finish', async ({
  page,
}) => {
  await login(page);
  const suffix = randomUUID().slice(0, 8);
  const project = await mutate(page, 'projects', {
    name: 'Sequential stages ' + suffix,
    code: 'STAGES-' + suffix,
    type: 'Road',
    province: 'Bagmati',
    district: 'Kathmandu',
    location: 'Site office',
    client: 'Roads office',
    manager: 'Site manager',
    budget: 100000,
    start_date: '2026-10-01',
    end_date: '2027-01-01',
  });
  await page.goto('/#project/' + project.id + '?section=Timeline');
  const addStage = page.getByRole('button', { name: 'Add main stage', exact: true });
  const form = page.locator('#milestone-form');
  const start = form.getByLabel('Stage start date');
  const days = form.getByLabel('Target working days');
  const finish = form.getByLabel('Calculated stage target finish');
  const calendar = form.getByLabel('Working calendar');
  const title = form.getByLabel('Stage / milestone name');
  const save = form.getByRole('button', { name: 'Save milestone' });
  await addStage.click();
  await expect(start).toHaveValue('');
  await calendar.selectOption('all');
  await title.fill('Site clearance');
  await start.fill('2026-10-30');
  await days.fill('2');
  await expect(finish).toHaveValue('2026-10-31');
  await save.click();

  await page.getByRole('button', { name: 'Manage work packages' }).click();
  await page.getByRole('button', { name: 'Add work package', exact: true }).click();
  await page
    .locator('#package-form')
    .getByLabel('Work section / location')
    .fill('Clear vegetation');
  await page.getByRole('button', { name: 'Create package and plan its schedule' }).click();
  await expect(form.getByLabel('Work package start date')).toHaveValue('2026-10-30');
  await days.fill('5');
  await expect(finish).toHaveValue('2026-11-03');
  await save.click();
  await expect(form).toBeHidden();
  await page.getByRole('button', { name: 'Project timeline' }).click();

  await addStage.click();
  await expect(start).toHaveValue('2026-10-31');
  await expect(form.getByText('Suggested from Site clearance')).toBeVisible();
  await calendar.selectOption('sat_sun');
  await expect(start).toHaveValue('2026-11-02');
  await start.fill('2026-11-04');
  await calendar.selectOption('all');
  await expect(start).toHaveValue('2026-11-04');
  await title.fill('Foundation');
  await days.fill('2');
  await expect(finish).toHaveValue('2026-11-05');
  await save.click();
  await expect(form).toBeHidden();
  const stages = await (await page.request.get('/api/timeline')).json();
  const saved = stages.find(
    (stage) => stage.project_id === project.id && stage.title === 'Foundation',
  );
  expect(saved.start_date).toBe('2026-11-04');
});

test('a timeline stage can group work packages and show their weighted completion', async ({
  page,
}) => {
  await login(page);
  const {
    projects: [project],
  } = await (await page.request.get('/api/data?include=projects')).json();
  const suffix = randomUUID().slice(0, 8);
  const stage = await mutate(page, 'timeline', {
    project_id: project.id,
    title: 'Site clearance and mobilization ' + suffix,
    start_date: '2026-11-05',
    end_date: '2027-03-31',
    progress: 0,
    weight: 1,
    planned_cost: 0,
  });
  const url = '/#project/' + project.id + '?section=';
  await page.goto(url + 'Timeline');
  const mainStage = page.locator('.timeline-share-row').filter({ hasText: stage.title });
  await mainStage.getByRole('button', { name: 'Set project share', exact: true }).click();
  await page.getByLabel('Stage share of total project (%)').fill('3');
  await page.getByRole('button', { name: 'Save project share', exact: true }).click();
  await expect(mainStage.getByText('3%', { exact: true })).toBeVisible();
  await page.locator('[data-stage-packages="' + stage.id + '"]').click();
  const panel = page.locator('.stage-package-panel');
  await expect(panel.getByRole('button', { name: 'Add work package', exact: true })).toBeVisible();

  const names = ['Vegetation clearance ' + suffix, 'Equipment mobilization ' + suffix];
  for (const [index, name] of names.entries()) {
    await panel.getByRole('button', { name: 'Add work package', exact: true }).click();
    const pkg = page.locator('#package-form');
    await pkg.getByLabel('Work section / location').fill(name);
    await pkg.getByRole('button', { name: 'Create package and plan its schedule' }).click();
    const milestone = page.locator('#milestone-form');
    const startDate = milestone.getByLabel('Work package start date');
    await expect(startDate).toHaveValue(index === 0 ? '2026-11-05' : '2026-11-07');
    if (index === 1) {
      await expect(milestone.getByText('Suggested from ' + names[0])).toBeVisible();
      await milestone.getByLabel('Working calendar').selectOption('sat_sun');
      await expect(startDate).toHaveValue('2026-11-09');
      await startDate.fill('2026-11-10');
      await milestone.getByLabel('Working calendar').selectOption('all');
      await expect(startDate).toHaveValue('2026-11-10');
    }
    await milestone.getByLabel('Target working days').fill('3');
    await milestone.getByLabel('Physical completion (%)').fill(index === 0 ? '40' : '80');
    await milestone.getByRole('button', { name: 'Save milestone', exact: true }).click();
    await expect(panel.locator('.stage-package-row').filter({ hasText: name })).toContainText(
      'Open milestone',
    );
  }
  const schedule = await (await page.request.get('/api/timeline')).json();
  expect(
    schedule.find((entry) => entry.project_id === project.id && entry.title === names[1])
      .start_date,
  ).toBe('2026-11-10');
  await expect(panel.getByText('Stage completion', { exact: true }).locator('..')).toContainText(
    '60%',
  );
  await expect(
    panel.getByText('Stage share of project', { exact: true }).locator('..'),
  ).toContainText('3%');
  await expect(panel.getByText('Package shares within this stage', { exact: false })).toContainText(
    '100% of 100%',
  );
  await expect(
    panel.getByText('Project progress contributed', { exact: true }).locator('..'),
  ).toContainText('1.8 pts');
  await expect(
    panel.getByText('100% of this stage equals 3% of the whole project.', { exact: false }),
  ).toBeVisible();
  await expect(panel.locator('.stage-package-row').filter({ hasText: names[0] })).toContainText(
    '50% of this stage',
  );
  await expect(panel.locator('.stage-package-totals')).toContainText(
    'Scheduled work packages 2 / 2',
  );
  await page.getByRole('button', { name: 'Project timeline' }).click();
  const lookahead = page.locator('.schedule-lookahead');
  const scheduleRows = lookahead.locator('tbody tr');
  const scheduleText = await scheduleRows.allTextContents();
  const mainIndex = scheduleText.findIndex((text) => text.includes(stage.title));
  const mainRow = scheduleRows.nth(mainIndex);
  await expect(mainRow).toContainText('Main stage');
  await expect(mainRow).toContainText('3% of the whole project');
  await expect(mainRow).toContainText('60% stage complete');
  for (const [index, name] of names.entries()) {
    const packageRow = scheduleRows.filter({ hasText: name });
    await expect(packageRow).toContainText('Work package');
    await expect(packageRow).toContainText('Under ' + stage.title);
    await expect(packageRow).toContainText('50% of this stage');
    await expect(packageRow).toContainText((index === 0 ? '40%' : '80%') + ' package complete');
  }
  expect(
    scheduleText
      .slice(mainIndex + 1, mainIndex + 3)
      .every((text) => text.includes('Under ' + stage.title)),
  ).toBe(true);
  const ganttRows = page.locator('.gantt-label button');
  const titles = await ganttRows.allTextContents();
  const parentIndex = titles.indexOf(stage.title);
  expect(titles.slice(parentIndex + 1, parentIndex + 3).sort()).toEqual([...names].sort());
  await expect(page.locator('[data-gantt-stage="' + stage.id + '"]')).toContainText('60%');
  await expect(mainStage.getByText('1.8 pts', { exact: true })).toBeVisible();
  const packages = page.locator('#milestone-' + stage.id + ' .timeline-stage-packages');
  for (const name of names)
    await expect(packages.getByRole('button', { name, exact: true })).toBeVisible();
  await expect(page.locator('#milestone-' + stage.id)).toContainText('60% complete');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('completed packages move to history and the next running package becomes the default', async ({
  page,
}) => {
  await login(page);
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kathmandu' }).format(new Date());
  const suffix = randomUUID().slice(0, 8);
  const project = await mutate(page, 'projects', {
    name: 'Handoff project ' + suffix,
    code: 'HANDOFF-' + suffix,
    type: 'Road',
    province: 'Bagmati',
    district: 'Kathmandu',
    location: 'Site office',
    client: 'Roads office',
    manager: 'Site manager',
    budget: 100000,
    start_date: day,
    end_date: day,
  });
  const group = await mutate(page, 'project-controls/cost-codes', {
    project_id: project.id,
    code: 'HANDOFF-' + suffix,
    name: 'Work sequence ' + suffix,
    budget: 0,
  });
  const plan = {
    project_id: project.id,
    start_date: day,
    end_date: day,
    weight: 1,
    planned_cost: 0,
  };
  await mutate(page, 'timeline', {
    ...plan,
    cost_code_id: group.id,
    title: group.name,
    progress: 10,
  });
  async function createPackage(title, progress, dependencies = []) {
    const pkg = await mutate(page, 'project-controls/cost-codes', {
      project_id: project.id,
      name: title,
      parent_code: group.code,
      budget: 0,
    });
    return mutate(page, 'timeline', {
      ...plan,
      cost_code_id: pkg.id,
      title,
      progress,
      dependencies,
    });
  }
  const first = await createPackage('A. Clear site ' + suffix, 30);
  const next = await createPackage('B. Set out ' + suffix, 0, [first.id]);
  const spare = await createPackage('C. Prepare storage ' + suffix, 0);
  const open = (id, tab) =>
    page.goto(
      '/#project/' + project.id + '?section=' + encodeURIComponent('Stage:' + id + ':' + tab),
    );
  await open(first.id, 'Overview');
  await page.getByRole('button', { name: 'Update completion', exact: true }).click();
  const form = page.locator('#stage-progress-form');
  await form.getByLabel('Stage completion (%)').fill('100');
  await form.getByRole('button', { name: 'Save completion' }).click();
  const panel = page.locator('.stage-package-panel');
  const history = panel.locator('.stage-package-history');
  const row = (name) => panel.locator('.stage-package-row').filter({ hasText: name });
  await expect(row(next.title).getByText('In progress', { exact: true })).toBeVisible();
  await expect(row(first.title)).toBeHidden();
  await history.locator('summary').click();
  await expect(row(first.title).getByText('Completed', { exact: true })).toBeVisible();
  await expect(row(spare.title).getByRole('button', { name: 'Start package' })).toBeVisible();
  const all = await (await page.request.get('/api/timeline')).json();
  expect(all.find((entry) => entry.id === next.id).actual_start).toBe(day);

  await navigate(page, 'Site report builder');
  const report = page.locator('#site-report-generate');
  await report.locator('[name="project_id"]').selectOption(project.id);
  const selector = report.getByLabel('Work package');
  await expect(selector).toHaveValue(next.id);
  const options = await selector.locator('option').allTextContents();
  expect(options).toContain(next.title);
  expect(options).not.toContain(first.title);
  await selector.selectOption(spare.id);
  await expect(selector).toHaveValue(spare.id);
});

test('Gantt plan reschedules a milestone while retaining its baseline', async ({ page }) => {
  await login(page);
  const project = (await (await page.request.get('/api/data?include=projects')).json()).projects[0];
  const title = 'Gantt stage ' + randomUUID();
  const stage = await mutate(page, 'timeline', {
    project_id: project.id,
    title,
    start_date: '2026-11-05',
    end_date: '2026-11-09',
    target_working_days: 5,
    work_calendar: 'all',
    progress: 0,
    weight: 1,
    planned_cost: 0,
    notes: 'Browser Gantt verification',
  });
  await navigate(page, 'Projects');
  await page.locator(`[data-detail="${project.id}"]:visible`).first().click();
  await openProjectSection(page, 'Timeline');
  await expect(page.locator('.gantt-card')).toContainText(title);
  const row = page.locator('.gantt-label').filter({ hasText: title });
  await row.locator('xpath=following-sibling::div[1]').locator('[data-gantt-shift="1"]').click();
  await expect(page.locator('#gantt-reschedule-form')).toBeVisible();
  await expect(page.locator('#gantt-reschedule-form [name="start_date"]')).toHaveValue(
    '2026-11-06',
  );
  await page.getByRole('button', { name: 'Save revised plan' }).click();
  await expect(page.locator('#modal-root')).toBeEmpty();
  const saved = (await (await page.request.get('/api/timeline')).json()).find(
    (item) => item.id === stage.id,
  );
  expect(saved.start_date).toBe('2026-11-06');
  expect(saved.end_date).toBe('2026-11-10');
  expect(saved.baseline_start).toBe('2026-11-05');
  expect(saved.history.at(-1).action).toBe('Rescheduled');
});

test('configurable workflow routes an expense through sequential reviewers', async ({
  page,
  browser,
}) => {
  await login(page);
  const project = (await (await page.request.get('/api/data?include=projects')).json()).projects[0];
  await page.locator('.account-menu summary').click();
  await page.locator('[data-page="Settings"]').click();
  await expect(page.locator('#approval-workflows-host')).toBeVisible();
  await page.locator('#new-approval-workflow').click();
  const name = 'Browser expense flow ' + randomUUID();
  const form = page.locator('#approval-workflow-form');
  await form.locator('[name="name"]').fill(name);
  await form.locator('[name="project_id"]').selectOption(project.id);
  await form.locator('[name="min_amount"]').fill('7000');
  await form.locator('[name="max_amount"]').fill('7999');
  await form.locator('[name="active"]').check();
  await form.getByRole('button', { name: 'Save workflow' }).click();
  await expect(page.locator('#modal-root')).toBeEmpty();
  const workflowRow = page.locator('#approval-workflows-host tr').filter({ hasText: name });
  await expect(workflowRow).toContainText('v1 · Active');

  const suffix = randomUUID();
  const managerEmail = `workflow-manager-${suffix}@test.invalid`;
  const accountantEmail = `workflow-accountant-${suffix}@test.invalid`;
  for (const [email, role] of [
    [managerEmail, 'project_manager'],
    [accountantEmail, 'accountant'],
  ])
    await mutate(page, 'users', {
      name: 'Workflow ' + role,
      email,
      password: 'Workflow-browser-password!',
      role,
      project_ids: [project.id],
    });

  const accountantContext = await browser.newContext({ baseURL: 'http://127.0.0.1:13150' });
  const accountant = await accountantContext.newPage();
  const managerContext = await browser.newContext({ baseURL: 'http://127.0.0.1:13150' });
  const manager = await managerContext.newPage();
  try {
    await login(accountant, accountantEmail, 'Workflow-browser-password!');
    const expense = await mutate(accountant, 'expenses', {
      project_id: project.id,
      expense_date: '2026-11-03',
      category: 'Site operations',
      description: 'Sequential workflow browser expense',
      amount: 7500,
    });
    let visible = (await (await accountant.request.get('/api/expenses')).json()).find(
      (item) => item.id === expense.id,
    );
    expect(visible.approval_flow.waiting_for).toBe('Project manager review');
    expect(visible.approval_flow.step).toBe(1);

    await login(manager, managerEmail, 'Workflow-browser-password!');
    const managerSession = await (await manager.request.get('/api/session')).json();
    const first = await manager.request.patch('/api/expenses/' + expense.id, {
      headers: { 'X-CSRF-Token': managerSession.csrf_token },
      data: { status: 'Approved' },
    });
    expect(first.ok(), await first.text()).toBeTruthy();
    expect((await first.json()).status).toBe('Pending');

    visible = (await (await page.request.get('/api/expenses')).json()).find(
      (item) => item.id === expense.id,
    );
    expect(visible.status).toBe('Pending');
    expect(visible.approval_flow.waiting_for).toBe('Director approval');
    expect(visible.approval_flow.history).toHaveLength(1);
    const directorSession = await (await page.request.get('/api/session')).json();
    const final = await page.request.patch('/api/expenses/' + expense.id, {
      headers: { 'X-CSRF-Token': directorSession.csrf_token },
      data: { status: 'Approved' },
    });
    expect(final.ok(), await final.text()).toBeTruthy();
    expect((await final.json()).status).toBe('Approved');
  } finally {
    await accountantContext.close();
    await managerContext.close();
    await workflowRow.getByRole('button', { name: 'Deactivate' }).click();
    await expect(workflowRow).toContainText('Inactive');
  }
});

test('cash forecasting provides portfolio drill-down and assigned-project scope', async ({
  page,
  browser,
}) => {
  await login(page);
  await navigate(page, 'Cash forecasting');
  await expect(page.locator('#cash-forecast-host')).toContainText('Project cash outlook');
  const projects = (await (await page.request.get('/api/data?include=projects')).json()).projects;
  const firstRow = page.locator('.cash-project-table tbody tr').first();
  await expect(firstRow).toContainText(projects[0].name);
  await firstRow.getByRole('button', { name: 'Open forecast' }).click();
  await expect(page.locator('.cash-chart-card')).toBeVisible();
  if (page.viewportSize().width <= 750) {
    expect(
      await page.locator('.cash-chart').evaluate((chart) => chart.scrollWidth - chart.clientWidth),
    ).toBeLessThanOrEqual(1);
  }
  await expect(page.locator('#cash-forecast-host')).toContainText('30-day requirement');
  await expect(page.locator('#cash-forecast-host')).toContainText(
    'Provisional subcontract exposure',
  );

  const email = `forecast-manager-${randomUUID()}@test.invalid`;
  await mutate(page, 'users', {
    name: 'Scoped forecast manager',
    email,
    password: 'Forecast-browser-password!',
    role: 'project_manager',
    project_ids: [projects[0].id],
    permissions: ['view:project_costs'],
  });
  const context = await browser.newContext({ baseURL: 'http://127.0.0.1:13150' });
  const manager = await context.newPage();
  try {
    await login(manager, email, 'Forecast-browser-password!');
    const response = await manager.request.get('/api/cash-forecast');
    const scoped = await response.json();
    expect(response.ok(), JSON.stringify(scoped)).toBeTruthy();
    expect(scoped.projects.map((item) => item.project.id)).toEqual([projects[0].id]);
  } finally {
    await context.close();
  }
});

test('server filters search all records and reject out-of-scope projects', async ({ page }) => {
  await login(page);
  await navigate(page, 'Site report builder');
  await page.getByRole('button', { name: 'Daily progress history', exact: true }).click();
  await expect(page.locator('#register-filter-form')).toBeHidden();
  await page.getByText('Search, filter & paging', { exact: true }).click();
  await expect(page.locator('#register-filter-form')).toBeVisible();
  await page
    .locator('#register-filter-form [name="search"]')
    .fill('No such invoice ' + randomUUID());
  await page
    .locator('#register-filter-form')
    .getByRole('button', { name: 'Apply filters' })
    .click();
  await expect(page.locator('.table-pagination').first()).toContainText('0 of 0 matching records');
  const projects = (await (await page.request.get('/api/data?include=projects')).json()).projects;
  const email = `scoped-${randomUUID()}@test.invalid`;
  await mutate(page, 'users', {
    name: 'Scoped browser user',
    email,
    password: 'Scoped-browser-password!',
    role: 'site_supervisor',
    project_ids: [projects[0].id],
  });
  const response = await page.request.post('/api/login', {
    data: { email, password: 'Scoped-browser-password!' },
  });
  expect(response.ok()).toBeTruthy();
  const hidden = await (
    await page.request.get('/api/records/projects?project_id=' + projects[1].id)
  ).json();
  expect(hidden.total).toBe(0);
  expect((await page.request.get('/api/records/expenses')).status()).toBe(403);
});

test('project activity opens the linked procurement record and retains the activity filter', async ({
  page,
}) => {
  await login(page);
  const project = (await (await page.request.get('/api/data?include=projects')).json()).projects[0];
  const title = 'Activity request ' + randomUUID();
  await mutate(page, 'procurement/requests', {
    project_id: project.id,
    request_date: '2026-12-02',
    required_date: '2026-12-03',
    item_description: title,
    quantity: 7,
    unit: 'piece',
    purpose: 'Open the original request from project activity',
  });
  await navigate(page, 'Projects');
  await page.locator(`[data-detail="${project.id}"]:visible`).first().click();
  await openProjectSection(page, 'Activity');
  await page.locator('#activity-category').selectOption('Procurement');
  await page.locator('#activity-results button').filter({ hasText: title }).first().click();
  await expect(page.locator('#modal-root')).toContainText(
    'Open the original request from project activity',
  );
  await expect(page.locator('#modal-root')).toContainText('7');
  await page.reload();
  await expect(page.locator('#modal-root')).toContainText(
    'Open the original request from project activity',
  );
  await page.goBack();
  await expect(page.locator('#modal-root')).toBeEmpty();
  await expect(page.locator('#activity-category')).toHaveValue('Procurement');
  await page.locator('#activity-results button').filter({ hasText: title }).first().click();
  await page.locator('#modal-root button[data-close]').first().click();
  await expect(page.locator('#activity-category')).toHaveValue('Procurement');
  await expect(page.locator('[data-project-section="Activity"]')).toHaveClass(/active/);
});

test('reload retains the main workspace page and Back and Forward load the right screen', async ({
  page,
}) => {
  test.setTimeout(120000);
  await login(page);
  for (const section of ['Tasks', 'Finance', 'Procurement', 'Projects', 'Site report builder']) {
    await navigate(page, section);
    await expect(page).toHaveURL(/#/);
    const url = page.url();
    await page.reload();
    await expect(page.locator('.breadcrumb')).toContainText(section);
    await expect(page).toHaveURL(url);
  }
  await navigate(page, 'Tasks');
  await navigate(page, 'Materials');
  await page.goBack();
  await expect(page.locator('.breadcrumb')).toContainText('Tasks');
  await page.goForward();
  await expect(page.locator('.breadcrumb')).toContainText('Materials');
  await page.reload();
  await expect(page.locator('.breadcrumb')).toContainText('Materials');
});

test('reload retains project activity, project and date range', async ({ page }) => {
  await login(page);
  await navigate(page, 'Projects');
  await page.locator('[data-detail]:visible').first().click();
  await openProjectSection(page, 'Activity');
  await page.locator('.project-report-period summary').click();
  await page.locator('#project-detail-from').fill('2026-11-01');
  await page.locator('#project-detail-to').fill('2026-11-30');
  await page.locator('#project-period-apply').click();
  const url = page.url();
  await page.reload();
  await expect(page.locator('[data-project-section="Activity"]')).toHaveClass(/active/);
  await expect(page.locator('#project-detail-from')).toHaveValue('2026-11-01');
  await expect(page.locator('#project-detail-to')).toHaveValue('2026-11-30');
  await expect(page).toHaveURL(url);
  await navigate(page, 'Procurement');
  await page.goBack();
  await expect(page.locator('[data-project-section="Activity"]')).toHaveClass(/active/);
});

test('site material reaches Accounts and receipt notifications open the matching PO', async ({
  page,
}) => {
  await login(page);
  const project = (await (await page.request.get('/api/data?include=projects')).json()).projects[0];
  const date = '2026-11-08';
  const suffix = randomUUID().slice(0, 8);
  const material = await mutate(page, 'site-resources/materials', {
    project_id: project.id,
    name: 'Receipt cement ' + suffix,
    category: 'Cement',
    unit: 'bag',
    store_location: 'Main store',
    opening_stock: 0,
    minimum: 10,
  });
  const direct = await mutate(page, 'site-resources/material-transactions', {
    material_id: material.id,
    transaction_date: date,
    type: 'Receipt',
    reference: 'CH-' + suffix,
    quantity: 2,
    party: 'Site materials supplier',
  });
  const demand = await mutate(page, 'procurement/requests', {
    project_id: project.id,
    request_date: date,
    required_date: date,
    item_description: material.name,
    unit: 'bag',
    quantity: 3,
    purpose: 'Site receipt verification',
  });
  const session = await (await page.request.get('/api/session')).json();
  for (const action of ['verify', 'approve']) {
    const response = await page.request.patch('/api/procurement/requests/' + demand.id, {
      headers: { 'X-CSRF-Token': session.csrf_token },
      data: { action, quantity: 3 },
    });
    expect(response.ok(), await response.text()).toBeTruthy();
  }
  const order = await mutate(page, 'procurement/purchase-orders', {
    request_id: demand.id,
    po_no: 'PO-' + suffix,
    po_date: date,
    delivery_date: date,
    supplier_name: 'PO materials supplier',
    quantity: 3,
    unit_rate: 100,
    tax_rate: 0,
  });
  const grn = await mutate(page, 'procurement/goods-receipts', {
    purchase_order_id: order.id,
    material_id: material.id,
    grn_no: 'GRN-' + suffix,
    receipt_date: date,
    received_quantity: 3,
    accepted_quantity: 3,
    rejected_quantity: 0,
  });

  await navigate(page, 'Accounts');
  await page.getByRole('button', { name: 'Review received POs' }).click();
  const receivedQueue = page.getByRole('table', { name: 'Received purchase orders' });
  const receivedOrder = receivedQueue.getByRole('row').filter({ hasText: order.po_no });
  await expect(receivedOrder.locator('[data-export-line="Verified date"]')).toHaveText(date);
  await expect(receivedOrder.locator('[data-export-line="GRN"]')).toHaveText(grn.grn_no);
  await expect(receivedOrder.locator('[data-export-line="Accepted"]')).toHaveText('3 bag');
  await expect(receivedOrder.locator('[data-export-line="Pending"]')).toHaveText('0 bag');
  await expect(
    receivedOrder.getByRole('button', { name: 'Record supplier invoice' }),
  ).toBeVisible();
  await receivedOrder.getByRole('button', { name: 'Review PO & GRN' }).click();
  await expect(page.getByRole('dialog')).toContainText(grn.grn_no);
  await page.getByRole('button', { name: 'Close review' }).click();

  await page.getByRole('button', { name: 'View site receipts' }).click();
  const receiptTable = page.getByRole('table').filter({ hasText: direct.reference });
  await expect(receiptTable).toBeVisible();
  await expect(receiptTable).toContainText(material.name);
  await expect(receiptTable).toContainText('2 bag');
  await expect(receiptTable).not.toContainText(grn.grn_no);

  await openAccountsFilters(page);
  await page.getByLabel('Search accounts').fill('stale search');
  await page.locator('.notification-menu summary').click();
  await page.locator('.notification-item').filter({ hasText: order.po_no }).click();
  await expect(page).toHaveURL(/#accounts$/);
  await expect(page.locator('.modal')).toContainText(order.po_no);
  await expect(page.locator('.modal')).toContainText(grn.grn_no);
  await page.getByRole('button', { name: 'Close review' }).click();

  await page.locator('.notification-menu summary').click();
  await page
    .locator('.notification-item')
    .filter({ hasText: 'Low stock: ' + material.name })
    .click();
  await expect(page).toHaveURL(/#materials$/);
  await expect(page.locator('.notification-highlight')).toContainText(material.name);
});

test('an inspection notification opens its record from the laboratory tab', async ({ page }) => {
  await login(page);
  const project = (await (await page.request.get('/api/data?include=projects')).json()).projects[0];
  const inspection = await mutate(page, 'quality', {
    project_id: project.id,
    title: 'Inspection notification ' + randomUUID(),
    type: 'Material test',
    location: 'Block A',
    drawing_reference: 'S-04',
    acceptance_criteria: 'Review the sample',
    responsible_person: 'QA engineer',
    due_date: '2026-11-08',
    attachments: [],
  });
  await navigate(page, 'Quality & inspections');
  await page.getByRole('button', { name: 'Laboratory tests', exact: true }).click();
  await expect(page.locator('#quality-host [data-quality-section="laboratory"]')).not.toHaveClass(
    /secondary/,
  );
  await page.locator('.notification-menu summary').click();
  await page.locator('.notification-item').filter({ hasText: inspection.title }).click();
  await expect(page.locator('.modal')).toContainText(inspection.title);
});

test('purchase bill searches saved suppliers and adds a supplier without losing invoice details', async ({
  page,
}) => {
  await login(page);
  const suffix = randomUUID().slice(0, 8);
  await mutate(page, 'commerce/parties', {
    type: 'Client',
    name: 'Existing customer ' + suffix,
    pan: 'VAT-' + suffix,
  });
  const existingSupplier = await mutate(page, 'commerce/parties', {
    type: 'Supplier',
    name: 'Existing supplier ' + suffix,
    pan: 'SAVED-' + suffix,
  });
  await navigate(page, 'Accounts');
  await openAccountsSection(page, 'Purchases');
  await page.getByRole('button', { name: '+ Purchase bill', exact: true }).click();
  const form = page.locator('#account-form');
  await form.getByLabel('Supplier bill number').fill('INVOICE-' + suffix);
  const search = form.getByRole('searchbox', { name: 'Search supplier' });
  await search.fill('SAVED-' + suffix);
  await search.press('Enter');
  await expect(form.locator('[name="party_id"]')).toHaveValue(existingSupplier.id);

  const supplierName = 'New supplier ' + suffix;
  await search.fill(supplierName);
  await form.getByRole('button', { name: 'Add supplier', exact: true }).click();
  const editor = page.getByRole('dialog', { name: 'Add supplier' });
  await expect(editor.getByLabel('Name', { exact: true })).toHaveValue(supplierName);
  await editor.getByLabel('PAN / VAT').fill('VAT-' + suffix);
  await editor.getByRole('button', { name: 'Save supplier' }).click();
  await expect(editor.getByRole('alert')).toContainText('already registered');
  await editor.getByLabel('PAN / VAT').fill('NEW-' + suffix);
  await editor.getByRole('button', { name: 'Save supplier' }).click();
  await expect(editor).toHaveCount(0);
  await expect(form.locator('[name="party_id"] option:checked')).toContainText(supplierName);
  await expect(form.getByLabel('Supplier bill number')).toHaveValue('INVOICE-' + suffix);
  await form.locator('[data-key="description"]').fill('Aggregate');
  await form.locator('[data-key="rate"]').fill('100');
  await form.getByRole('button', { name: 'Save record', exact: true }).click();
  await expect(form).toHaveCount(0);
  const accounts = await (await page.request.get('/api/commerce')).json();
  const supplier = accounts.parties.find((party) => party.name === supplierName);
  expect(accounts.bills.find((bill) => bill.number === 'INVOICE-' + suffix)?.party_id).toBe(
    supplier.id,
  );
});

test('Accounts adds and links a new customer from the project customer form', async ({ page }) => {
  await login(page);
  await navigate(page, 'Accounts');
  await openAccountsSection(page, 'Customers');
  const link = page.getByRole('button', { name: 'Link customer', exact: true }).first();
  const projectId = await link.getAttribute('data-customer-link-project');
  await link.click();
  const form = page.locator('#account-form');
  const name = 'Project customer ' + randomUUID().slice(0, 8);
  await form.getByRole('searchbox', { name: 'Search customer' }).fill(name);
  await form.getByRole('button', { name: 'Add customer' }).click();
  await page
    .getByRole('dialog', { name: 'Add customer' })
    .getByRole('button', { name: 'Save customer' })
    .click();
  await expect(form.locator('[name="party_id"] option:checked')).toHaveText(name);
  await form.getByRole('button', { name: 'Save customer link' }).click();
  await expect(form).toHaveCount(0);
  const accounts = await (await page.request.get('/api/commerce')).json();
  const customer = accounts.parties.find((party) => party.name === name);
  expect(customer.type).toBe('Client');
  expect(accounts.customer_projects.find((project) => project.id === projectId).party_id).toBe(
    customer.id,
  );
});

test('Accounts accepts three decimals on bill quantities, prices and percentage rates', async ({
  page,
}) => {
  await login(page);
  const {
    projects: [project],
  } = await (await page.request.get('/api/data?include=projects')).json();
  const suffix = randomUUID().slice(0, 8);
  const supplier = await mutate(page, 'commerce/parties', {
    type: 'Supplier',
    name: 'Precision supplier ' + suffix,
  });
  await navigate(page, 'Accounts');
  await openAccountsSection(page, 'Purchases');
  await page.getByRole('button', { name: '+ Purchase bill', exact: true }).click();
  const form = page.locator('#account-form');
  await form.locator('[name="party_id"]').selectOption(supplier.id);
  await form.locator('[name="project_id"]').selectOption(project.id);
  await form.getByLabel('Supplier bill number').fill('PRECISION-' + suffix);
  await form.getByLabel('VAT book classification').selectOption('Taxable');
  await form.getByLabel('Input VAT claimable (%)').fill('50.125');
  await form.getByLabel('Tax rate (%)').fill('13.125');
  await form.locator('[data-key="description"]').fill('Aggregate');
  await form.locator('[data-key="quantity"]').fill('1.125');
  await form.locator('[data-key="rate"]').fill('10.005');
  await expect(form.locator('#bill-preview')).toContainText('NPR 12.74');
  await form.getByRole('button', { name: 'Save record', exact: true }).click();
  await expect(form).toHaveCount(0);
  const accounts = await (await page.request.get('/api/commerce')).json();
  const bill = accounts.bills.find((row) => row.number === 'PRECISION-' + suffix);
  expect(bill.total).toBe('12.74');
  expect(bill.tax_rate).toBe('13.125');
  expect(Number(bill.input_tax_claimable)).toBe(50.125);
});

test('Treasury registers an LC, attaches a document and previews a bank statement', async ({
  page,
}) => {
  await login(page);
  const suffix = randomUUID().slice(0, 8);
  await navigate(page, 'Accounts');
  const selectSection = (name) => openAccountsSection(page, name);
  await selectSection('Bank accounts');
  await page.getByRole('button', { name: '+ Bank account', exact: true }).click();
  let form = page.locator('#account-form');
  await form.getByLabel('Bank name').fill('Test Bank');
  await form.getByLabel('Account nickname').fill('Operating ' + suffix);
  await form.getByLabel('Full account number').fill('001234560024');
  await expect(form.getByRole('combobox', { name: 'Dedicated NPR ledger' })).toHaveValue('');
  await form.getByRole('button', { name: 'Save record' }).click();
  const operatingHeading = page.getByRole('heading', {
    name: 'Operating ' + suffix + ' · ••••0024',
    exact: true,
  });
  await expect(operatingHeading).toBeVisible();
  await page.reload();
  await expect(operatingHeading).toBeVisible();
  await expect(page.getByText('001234560024', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Account number', exact: true }).click();
  await expect(page.getByLabel('Full account number')).toHaveValue('001234560024');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  const operatingData = await (await page.request.get('/api/commerce')).json();
  const operating = operatingData.bank_accounts.find(
    (row) => row.nickname === 'Operating ' + suffix,
  );
  expect(
    operatingData.ledger_accounts.some(
      (row) => row.id === operating.ledger_account_id && row.type === 'Asset',
    ),
  ).toBe(true);
  const {
    projects: [site],
  } = await (await page.request.get('/api/data?include=projects')).json();
  const client = await mutate(page, 'commerce/parties', {
    name: 'Treasury client ' + suffix,
    type: 'Client',
  });
  const paymentDate = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kathmandu' });
  await mutate(page, 'commerce/payments', {
    project_id: site.id,
    party_id: client.id,
    direction: 'Received',
    reference: 'RECEIPT-' + suffix,
    method: 'Bank transfer',
    bank_account_id: operating.id,
    payment_date: paymentDate,
    amount: '250',
  });

  const savingsLedger = await mutate(page, 'commerce/accounts', {
    code: 'TEST-S-' + suffix,
    name: 'Savings test ledger ' + suffix,
    type: 'Asset',
  });
  const savings = await mutate(page, 'commerce/bank-accounts', {
    bank_name: 'Test Bank',
    nickname: 'Savings ' + suffix,
    last_four: '0025',
    ledger_account_id: savingsLedger.id,
  });
  await page.reload();
  await selectSection('Treasury & Trade Finance');
  await page.getByRole('button', { name: 'Record bank transfer' }).click();
  form = page.locator('#account-form');
  await form
    .getByRole('combobox', { name: 'From bank account' })
    .selectOption({ label: 'Test Bank · Operating ' + suffix + ' · ••••0024' });
  await form.getByRole('combobox', { name: 'To bank account' }).selectOption(savings.id);
  await form.getByLabel('Voucher number').fill('TEST-TRANSFER-' + suffix);
  await form.getByLabel('Transferred amount (NPR)').fill('123');
  await form.getByLabel('Bank reference / note').fill('Internal transfer');
  await form.getByRole('button', { name: 'Prepare transfer voucher' }).click();
  await expect(form).toHaveCount(0);
  const accounts = await (await page.request.get('/api/commerce')).json();
  const transfer = accounts.journal_vouchers.find(
    (row) => row.voucher_no === 'TEST-TRANSFER-' + suffix,
  );
  expect(transfer?.status).toBe('Draft');
  expect(
    accounts.journal_lines.some(
      (line) =>
        line.voucher_id === transfer.id &&
        line.account_id === savingsLedger.id &&
        Number(line.debit) === 123,
    ),
  ).toBe(true);

  await page.getByRole('button', { name: '+ Finance instrument' }).click();
  form = page.locator('#account-form');
  await form.getByLabel('Project / Head Office').selectOption('head-office');
  await form.getByRole('combobox', { name: 'Type', exact: true }).selectOption('Letter of credit');
  await form.getByLabel('Bank name').fill('Test Bank');
  await form.getByLabel('Bank reference').fill('LC-' + suffix);
  await form.getByLabel('Facility or instrument purpose').fill('Equipment imports');
  await form.getByLabel('Approved / face amount').fill('7000');
  await form.getByLabel('LC expiry').fill('2027-01-15');
  await form.getByRole('button', { name: 'Save record' }).click();
  const instrument = page.getByRole('row').filter({
    has: page.getByText('LC-' + suffix, { exact: true }),
  });
  await expect(instrument).toBeVisible();
  await instrument.getByRole('button', { name: 'Attach file' }).click();
  form = page.locator('#account-form');
  await form.getByLabel('Document title').fill('LC advice');
  await form.locator('input[type=file]').setInputFiles({
    name: 'advice.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\n%%EOF\n'),
  });
  await form.getByRole('button', { name: 'Save record' }).click();
  const advice = instrument.getByRole('link', { name: 'LC advice · v1' });
  await expect(advice).toBeVisible();
  const file = await page.request.get(await advice.getAttribute('href'));
  expect(file.ok()).toBe(true);
  expect(await file.text()).toBe('%PDF-1.4\n%%EOF\n');

  await selectSection('Bank reconciliation');
  await page.getByRole('button', { name: 'Import statement', exact: true }).click();
  form = page.locator('#account-form');
  await form
    .getByRole('combobox', { name: 'Bank account', exact: true })
    .selectOption({ label: 'Test Bank · Operating ' + suffix + ' · ••••0024' });
  await form.locator('input[type=file]').setInputFiles({
    name: 'bank-' + suffix + '.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('statement_date,reference,debit,credit\n2026-12-15,ABC,0,100\n'),
  });
  await form.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(form.getByText('1 new transactions · 0 duplicates', { exact: false })).toBeVisible();
  await form.getByRole('button', { name: 'Import transactions' }).click();
  await expect(page.getByRole('heading', { name: 'Original statements' })).toBeVisible();
  const statement = page.getByRole('link', { name: 'bank-' + suffix + '.csv', exact: true });
  await expect(statement).toBeVisible();
  const download = await page.request.get(await statement.getAttribute('href'));
  expect(download.ok()).toBe(true);
  expect(await download.text()).toContain('2026-12-15,ABC,0,100');

  await selectSection('Bank accounts');
  await page
    .getByRole('button', { name: 'Operating ' + suffix + ' · ••••0024', exact: true })
    .click();
  await page.getByRole('button', { name: 'All dates', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Posted bank transactions' })).toBeVisible();
  await expect(
    page.locator('.accounts-stats .stat').filter({ hasText: 'Book balance' }),
  ).toContainText('NPR 250');
  await expect(page.getByRole('link', { name: 'bank-' + suffix + '.csv' })).toBeVisible();
  const bankInstrument = page.getByRole('row').filter({ hasText: 'LC-' + suffix });
  await expect(bankInstrument.getByRole('link', { name: 'LC advice · v1' })).toBeVisible();

  await page.getByRole('button', { name: 'All bank accounts', exact: true }).click();
  await page
    .getByRole('button', { name: 'Savings ' + suffix + ' · ••••0025', exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Savings ' + suffix + ' · ••••0025', exact: true }),
  ).toBeVisible();
  await expect(
    page.locator('.accounts-stats .stat').filter({ hasText: 'Book balance' }),
  ).toContainText('NPR 0');
  await expect(page.getByRole('link', { name: 'bank-' + suffix + '.csv' })).toHaveCount(0);
});
