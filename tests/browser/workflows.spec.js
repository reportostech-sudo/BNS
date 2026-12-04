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
async function mutate(page, path, body) {
  const session = await (await page.request.get('/api/session')).json();
  const response = await page.request.post('/api/' + path, {
    headers: { 'X-CSRF-Token': session.csrf_token },
    data: body,
  });
  expect(response.ok(), await response.text()).toBeTruthy();
  return response.json();
}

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

test('purchase order detail is professional and uses one clear scroll area', async ({ page }) => {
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
    await route.fulfill({ response, json: records });
  });
  await navigate(page, 'Materials');
  const picker = page.locator('#material-section-picker');
  if (await picker.isVisible()) await picker.selectOption('orders');
  else await page.locator('[data-material-tab="orders"]').click();
  await page.locator('[data-view-po]').first().click();
  const modal = page.locator('.purchase-order-modal');
  await expect(modal).toBeVisible();
  await expect(modal.locator('.invoice-top h1')).toBeVisible();
  await expect(modal.locator('.invoice-parties')).toBeVisible();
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
  await page.getByRole('button', { name: 'Laboratory tests', exact: true }).click();
  await expect(page.getByText(sample, { exact: true })).toBeVisible();
  await page.getByText(sample, { exact: true }).click();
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

test('material approvals use a focused decision inbox instead of the procurement workspace', async ({
  page,
}) => {
  await login(page);
  const project = (await (await page.request.get('/api/data?include=projects')).json()).projects[0];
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
        submitted_by: 'another-user',
        submitted_by_name: 'Site supervisor',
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
    await page.getByRole('button', { name: 'Approve report', exact: true }).click();
    await expect(page.locator('.report-title')).toContainText('Approved');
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
    await page.getByRole('button', { name: 'Approve report', exact: true }).click();
    await expect(page.locator('.report-title')).toContainText('Approved');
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
          .locator('[data-detail="' + project.id + '"]')
          .first()
          .click();
        await user.getByRole('button', { name: 'Daily reports', exact: true }).click();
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

test('project document upload and authenticated preview work', async ({ page }) => {
  await login(page);
  await navigate(page, 'Projects');
  await page.locator('[data-detail]').first().click();
  await page.locator('[data-project-section="Documents"]').click();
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
  await page.locator('[data-detail]').first().click();
  await expect(page.getByText('Project command centre')).toBeVisible();
  await expect(page.locator('.command-kpis article')).toHaveCount(4);
  await expect(page.locator('.command-signals button')).not.toHaveCount(0);
  await page.locator('[data-command-section="Materials"]').click();
  await expect(page.locator('[data-project-section="Materials"]')).toHaveClass(/active/);
  await page.locator('[data-project-section="Overview"]').click();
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
  await page.locator(`[data-detail="${project.id}"]`).first().click();
  await page.locator('[data-project-section="Timeline"]').click();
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
  await page.locator(`[data-detail="${project.id}"]`).first().click();
  await page.locator('[data-project-section="Activity"]').click();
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
  await page.locator('[data-detail]').first().click();
  await page.locator('[data-project-section="Activity"]').click();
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
