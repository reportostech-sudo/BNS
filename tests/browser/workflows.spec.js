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

test('Accounts and Suppliers show posted outgoing payments once, with project and party filters', async ({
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
      payment(project.id, supplier, '50.25'),
      payment(project.id, supplier, '9000.00', 'Voided'),
      payment(project.id, supplier, '300.00', 'Posted', 'Received'),
      payment(project.id, second, '200.00'),
      payment(other.id, supplier, '100.00'),
    );
    await route.fulfill({ response, json: records });
  });
  await navigate(page, 'Accounts');
  const total = page.locator('.accounts-stats .stat').filter({ hasText: 'Total paid' });
  await expect(total.locator('.accounts-value')).toHaveText('NPR 1,050.25');
  await page.getByLabel('Accounts project filter').selectOption(project.id);
  await expect(total.locator('.accounts-value')).toHaveText('NPR 950.25');
  await page.getByLabel('Accounts party filter').selectOption(supplier.id);
  await expect(total.locator('.accounts-value')).toHaveText('NPR 750.25');

  const picker = page.locator('#accounts-section-picker');
  if (await picker.isVisible()) await picker.selectOption('Suppliers');
  else await page.getByRole('button', { name: 'Suppliers', exact: true }).click();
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

  if (await picker.isVisible()) await picker.selectOption('Payments');
  else await page.getByRole('button', { name: 'Payments', exact: true }).click();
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
  await page.getByLabel('Accounts party filter').selectOption(party.id);
  await page.getByRole('button', { name: '2 draft bills awaiting review' }).click();
  await expect(dialog.getByRole('heading', { name: 'Draft bills awaiting review' })).toBeVisible();
  await expect(
    dialog.getByRole('button', { name: 'Open draft ' + direct, exact: true }),
  ).toBeVisible();
  await dialog.getByRole('button', { name: 'Open draft ' + second, exact: true }).click();
  await expect(dialog.getByRole('heading', { name: 'Sale bill · ' + second })).toBeVisible();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  const picker = page.locator('#accounts-section-picker');
  if (await picker.isVisible()) await picker.selectOption('Sales');
  else await page.getByRole('button', { name: 'Sales', exact: true }).click();
  const billRow = page.getByRole('row').filter({ hasText: direct });
  await expect(billRow.locator('small', { hasText: 'Due 2026-12-31' })).toHaveCSS(
    'display',
    'block',
  );
  await expect(billRow.locator('small', { hasText: 'VAT:' })).toHaveCSS('display', 'block');
  await billRow.getByRole('button', { name: 'View', exact: true }).click();
  await expect(dialog.getByRole('heading', { name: 'Sale bill · ' + direct })).toBeVisible();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  if (await picker.isVisible()) await picker.selectOption('Overview');
  else await page.getByRole('button', { name: 'Overview', exact: true }).click();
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
  const picker = page.locator('#accounts-section-picker');
  if (await picker.isVisible()) await picker.selectOption('Customers');
  else await page.getByRole('button', { name: 'Customers', exact: true }).click();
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
}) => {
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
  await mutate(page, 'project-controls/subcontract-orders', {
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
    await expect(counter.locator('#toast')).toContainText('independent review');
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
    await navigate(reporter, 'Daily progress');
    const add = reporter.locator('[data-create="daily_reports"]').first();
    await add.evaluate((element) => {
      const group = element.closest('details');
      if (group) group.open = true;
    });
    await add.click();
    const form = reporter.locator('#record-form'),
      activity = 'Browser concrete inspection ' + randomUUID();
    await form.locator('[name="activity"]').fill(activity);
    await form.locator('[name="workers"]').fill('3');
    await form.locator('[name="notes"]').fill('Footing inspection completed.');
    await expect(form.locator('.field-draft-bar')).toContainText('saved');
    await form.getByRole('button', { name: 'Save record' }).click();
    await expect(reporter.locator('#modal-root')).toBeEmpty();
    await expect(reporter.locator('#records')).toContainText(activity);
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
        await navigate(user, 'Daily progress');
        const add = user.locator('[data-create="daily_reports"]').first();
        await add.evaluate((el) => {
          const menu = el.closest('details');
          if (menu) menu.open = true;
        });
        await add.click();
        const form = user.locator('#record-form');
        for (const [field, value] of Object.entries({
          activity: title,
          workers: '3',
          notes,
          quantity: '6',
          unit: 'm³',
        }))
          await form.locator('[name="' + field + '"]').fill(value);
        await form
          .locator('[name="site_media"]')
          .setInputFiles({ name: 'footing.png', mimeType: 'image/png', buffer: photo });
        await form.getByRole('button', { name: 'Save record' }).click();
        await expect(user.locator('#records')).toContainText(title);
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

test('field report queues offline and synchronizes once connectivity returns', async ({
  page,
  context,
}) => {
  await login(page);
  await navigate(page, 'Daily progress');
  const activity = `Offline field report ${randomUUID()}`;
  await context.setOffline(true);
  const add = page.locator('[data-create="daily_reports"]').first();
  await add.evaluate((element) => {
    const group = element.closest('details');
    if (group) group.open = true;
  });
  await add.click();
  const form = page.locator('#record-form');
  await form.locator('[name="activity"]').fill(activity);
  await form.locator('[name="workers"]').fill('2');
  await form.locator('[name="notes"]').fill('Captured while the site connection was unavailable.');
  await form.getByRole('button', { name: 'Save record' }).click();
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
      author.getByRole('heading', { name: 'Daily site management report' }),
    ).toBeVisible();
    await author.getByRole('button', { name: 'Edit narrative', exact: true }).click();
    await author
      .locator('#site-report-edit-form [name="lookahead"]')
      .fill('Prepare tomorrow’s verified work front.');
    await author.getByRole('button', { name: 'Save detailed report', exact: true }).click();
    await author.getByRole('button', { name: 'Submit for review', exact: true }).click();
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
    await page.getByRole('button', { name: 'Open report', exact: true }).first().click();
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

test('mobile Projects separates the project register from portfolio review', async ({ page }) => {
  test.skip(page.viewportSize().width > 750, 'Project view switcher is for phones');
  await login(page);
  await page.route('**/api/portfolio', async (route) => {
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
  await expect(rows.first()).toHaveCSS('display', 'grid');
  const first = await rows.first().boundingBox();
  const second = await rows.nth(1).boundingBox();
  expect(second.y - (first.y + first.height)).toBeGreaterThanOrEqual(8);
  expect(
    await register.evaluate((section) => section.scrollWidth - section.clientWidth),
  ).toBeLessThanOrEqual(1);

  await views.getByRole('button', { name: 'Portfolio review' }).click();
  await expect(register).toBeHidden();
  await expect(review.getByRole('heading', { name: 'Portfolio review' })).toBeVisible();
  await review.getByRole('button', { name: 'View review' }).first().click();
  await expect(review.locator('[data-review-detail] h3')).toBeVisible();

  await views.getByRole('button', { name: 'Project register' }).click();
  await expect(review).toBeHidden();
  await rows
    .first()
    .getByRole('button', { name: /^Open / })
    .click();
  await expect(
    page.getByRole('combobox', { name: 'Project section', exact: true }),
  ).toBeInViewport();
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
  await navigate(page, 'Daily progress');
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
  for (const section of ['Tasks', 'Finance', 'Procurement', 'Projects', 'Daily progress']) {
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

  await page.locator('#accounts-search').fill('stale search');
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
  const section = page.locator('#accounts-section-picker');
  if (await section.isVisible()) await section.selectOption('Customers');
  else await page.locator('[data-account-tab="Customers"]').click();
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
  const selectSection = async (name) => {
    const picker = page.locator('#accounts-section-picker');
    await expect(picker).toBeAttached();
    if (await picker.isVisible()) await picker.selectOption(name);
    else await page.locator('[data-account-tab]').filter({ hasText: name }).click();
  };
  await page.locator('.accounts-heading [data-bank-directory]').click();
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
