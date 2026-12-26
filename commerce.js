import { canReviewSubmission } from './public/review-access.js';
import { createTreasury, lockTreasury, treasuryTables } from './treasury.js';
import { reviewEquipmentExpense } from './equipment-expense-review.js';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { can, hasCompanyAccountingScope } from './access.js';
const fail = (message, status = 400) => {
  throw Object.assign(Error(message), { status });
};
const str = (v, label, max = 200) => {
  if (typeof v !== 'string' || !v.trim() || v.length > max) fail('Enter a valid ' + label);
  return v.trim();
};
const day = (v, label) => {
  if (
    typeof v !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(v) ||
    !Number.isFinite(Date.parse(v)) ||
    new Date(v).toISOString().slice(0, 10) !== v
  )
    fail('Enter a valid ' + label);
  return v;
};
export function cents(value, label = 'amount') {
  const s = String(value ?? '');
  if (!/^\d{1,11}(?:\.\d{1,2}0?)?$/.test(s))
    fail('Enter a non-negative ' + label + ' with up to 2 decimal places');
  return Math.round(Number(s) * 100);
}
const amount = (n) => (n / 100).toFixed(2);
const thousandths = (value, label) => {
  const input = String(value ?? '');
  if (!/^\d{1,11}(\.\d{1,3})?$/.test(input))
    fail('Enter a non-negative ' + label + ' with up to 3 decimal places');
  const [whole, fraction = ''] = input.split('.');
  return Number(whole) * 1000 + Number(fraction.padEnd(3, '0'));
};
const rateText = (scaled) => (scaled / 1000).toFixed(scaled % 10 ? 3 : 2);
function applyPercentage(centsValue, scaledPercent) {
  return Number((BigInt(centsValue) * BigInt(scaledPercent) + 50000n) / 100000n);
}

export function calculateBill(body) {
  if (!Array.isArray(body.lines) || body.lines.length < 1 || body.lines.length > 100)
    fail('A bill needs 1–100 line items');
  const lines = body.lines.map((l) => {
    const description = str(l.description, 'line description', 300),
      unit = str(l.unit, 'unit', 30),
      q = String(l.quantity ?? '');
    if (!/^\d{1,7}(\.\d{1,3})?$/.test(q) || Number(q) <= 0)
      fail('Quantity must be positive with at most 3 decimal places');
    const rate = thousandths(l.rate, 'unit rate');
    const scaled = BigInt(thousandths(q, 'quantity'));
    const total = Number((scaled * BigInt(rate) + 5000n) / 10000n);
    if (!Number.isSafeInteger(total) || total > 9999999999999)
      fail('Line amount exceeds supported limit');
    return { description, unit, quantity: q, rate: rateText(rate), total: amount(total) };
  });
  const subtotal = lines.reduce((s, l) => s + cents(l.total), 0),
    discount = cents(body.discount ?? '0', 'discount'),
    rate = thousandths(body.tax_rate ?? '0', 'tax rate');
  if (!Number.isSafeInteger(subtotal)) fail('Bill amount exceeds supported limit');
  if (rate > 100000) fail('Tax rate must be between 0 and 100');
  if (discount > subtotal) fail('Discount cannot exceed subtotal');
  const tax = applyPercentage(subtotal - discount, rate),
    total = subtotal - discount + tax;
  if (total <= 0 || total > 9999999999999)
    fail('Bill total must be positive and within supported limit');
  return {
    lines,
    subtotal: amount(subtotal),
    discount: amount(discount),
    tax_rate: rateText(rate),
    tax: amount(tax),
    total: amount(total),
  };
}
const vatCategories = [
  'Unclassified',
  'Taxable',
  'Exempt',
  'Zero-rated',
  'Taxable import',
  'Exempt import',
  'Capital taxable',
  'Capital taxable import',
];
const defaultLedgerAccounts = [
  ['10000000-0000-4000-8000-000000000001', '1000', 'Cash in hand', 'Asset', 'cash'],
  ['10000000-0000-4000-8000-000000000002', '1010', 'Bank accounts', 'Asset', 'bank'],
  ['10000000-0000-4000-8000-000000000003', '1100', 'Trade receivables', 'Asset', 'receivables'],
  ['10000000-0000-4000-8000-000000000004', '1200', 'Input VAT credit', 'Asset', 'input_vat'],
  [
    '10000000-0000-4000-8000-000000000005',
    '1300',
    'Supplier advances',
    'Asset',
    'supplier_advances',
  ],
  [
    '10000000-0000-4000-8000-000000000006',
    '1500',
    'Property, plant and equipment',
    'Asset',
    'fixed_assets',
  ],
  ['20000000-0000-4000-8000-000000000001', '2000', 'Trade payables', 'Liability', 'payables'],
  ['20000000-0000-4000-8000-000000000002', '2100', 'Output VAT payable', 'Liability', 'output_vat'],
  ['20000000-0000-4000-8000-000000000003', '2200', 'TDS payable', 'Liability', 'tds_payable'],
  [
    '20000000-0000-4000-8000-000000000004',
    '2300',
    'Client advances',
    'Liability',
    'client_advances',
  ],
  [
    '30000000-0000-4000-8000-000000000001',
    '3000',
    'Opening balance and equity',
    'Equity',
    'equity',
  ],
  ['40000000-0000-4000-8000-000000000001', '4000', 'Construction revenue', 'Income', 'revenue'],
  [
    '50000000-0000-4000-8000-000000000001',
    '5000',
    'Project materials and services',
    'Expense',
    'project_cost',
  ],
  [
    '50000000-0000-4000-8000-000000000002',
    '5100',
    'General and administrative expense',
    'Expense',
    'general_expense',
  ],
  [
    '10000000-0000-4000-8000-000000000007',
    '1510',
    'Accumulated depreciation',
    'Asset',
    'accumulated_depreciation',
  ],
  [
    '50000000-0000-4000-8000-000000000003',
    '5200',
    'Depreciation expense',
    'Expense',
    'depreciation_expense',
  ],
].map(([id, code, name, type, system_key]) => ({
  id,
  code,
  name,
  type,
  system_key,
  active: true,
}));
function taxDetails(body, type, calculated) {
  const vat_category = vatCategories.includes(body.vat_category)
      ? body.vat_category
      : Number(calculated.tax) > 0
        ? 'Taxable'
        : 'Unclassified',
    taxable = ['Taxable', 'Taxable import', 'Capital taxable', 'Capital taxable import'].includes(
      vat_category,
    );
  if (Number(calculated.tax) > 0 && !taxable)
    fail('A bill with VAT must use a taxable VAT classification');
  if (taxable && Number(calculated.tax_rate) <= 0)
    fail('Enter a VAT rate for a taxable bill classification');
  if (type === 'Sale' && vat_category.includes('import'))
    fail('Import VAT classifications are only available for purchase bills');
  if (type === 'Sale' && vat_category.startsWith('Capital'))
    fail('Capital purchase classifications are only available for purchase bills');
  const claim =
    type === 'Purchase'
      ? thousandths(body.input_tax_claimable ?? 0, 'input VAT claim percentage')
      : 0;
  if (claim > 100000) fail('Input VAT claim percentage must be between 0 and 100');
  if (!taxable && claim !== 0) fail('Only taxable purchases can claim input VAT');
  return { vat_category, input_tax_claimable: claim / 1000 };
}
export function summarizeCommerce({ parties, bills, payments, allocations }) {
  const sums = new Map();
  for (const a of allocations) {
    const p = payments.find((p) => p.id === a.payment_id);
    if (p?.status === 'Posted') sums.set(a.bill_id, (sums.get(a.bill_id) || 0) + cents(a.amount));
  }
  const mapped = bills.map((b) => {
    const settled = b.status === 'Posted' ? sums.get(b.id) || 0 : 0;
    return {
      ...b,
      settled: amount(settled),
      outstanding: amount(b.status === 'Posted' ? cents(b.total) - settled : 0),
    };
  });
  const ps = payments.map((p) => {
    const used =
      p.status === 'Posted'
        ? allocations.filter((a) => a.payment_id === p.id).reduce((s, a) => s + cents(a.amount), 0)
        : 0;
    return {
      ...p,
      allocated: amount(used),
      unallocated: amount(p.status === 'Posted' ? cents(p.amount) - used : 0),
    };
  });
  return { parties, bills: mapped, payments: ps, allocations };
}
export function receivedPOQueue({ orders = [], receipts = [], bills = [], requests = [] }) {
  return orders.flatMap((order) => {
    const grns = receipts.filter((r) => r.purchase_order_id === order.id),
      accepted =
        Math.round(grns.reduce((n, r) => n + Number(r.accepted_quantity), 0) * 1000) / 1000;
    if (accepted <= 0) return [];
    const bill = bills.find(
        (b) => b.purchase_order_id === order.id && b.type === 'Purchase' && b.status !== 'Voided',
      ),
      request = requests.find((r) => r.id === order.request_id),
      last = grns
        .slice()
        .sort((a, b) =>
          String(b.received_at || b.receipt_date).localeCompare(
            String(a.received_at || a.receipt_date),
          ),
        )[0],
      expected =
        (Math.round(accepted * Number(order.unit_rate) * 100) / 100) *
        (1 + Number(order.tax_rate || 0) / 100),
      changed =
        !!bill &&
        Math.abs((bill.lines || []).reduce((n, l) => n + Number(l.quantity), 0) - accepted) >
          0.000001;
    const stage = !bill
      ? 'Awaiting invoice'
      : bill.status === 'Draft'
        ? 'Invoice verification'
        : changed
          ? 'Receipt changed · review'
          : Number(bill.outstanding) > 0
            ? 'Payment pending'
            : 'Paid';
    return [
      {
        ...order,
        accepted_quantity: accepted,
        rejected_quantity: grns.reduce((n, r) => n + Number(r.rejected_quantity), 0),
        remaining_quantity: Math.max(
          0,
          Number(order.quantity) - accepted - Number(order.cancelled_quantity || 0),
        ),
        item_description: request?.item_description || 'Material',
        unit: request?.unit || '',
        grns: grns.map((r) => ({
          id: r.id,
          grn_no: r.grn_no,
          receipt_date: r.receipt_date,
          accepted_quantity: r.accepted_quantity,
          rejected_quantity: r.rejected_quantity,
          challan_no: r.challan_no,
          store_location: r.store_location,
          received_by_name: r.received_by_name,
          inspection_note: r.inspection_note,
        })),
        verified_by_name: last?.received_by_name,
        verified_date: last?.receipt_date,
        expected_total: Math.round(expected * 100) / 100,
        bill_id: bill?.id || null,
        bill_number: bill?.number || '',
        bill_status: bill?.status || '',
        outstanding: bill?.outstanding || '0',
        stage,
        receipt_changed: changed,
      },
    ];
  });
}
async function purchaseMatch({ bill, party, rows, db }) {
  const review = (await rows('equipment_expense_reviews', db)).find((r) => r.bill_id === bill.id);
  if (review) {
    const source = (
        await rows(
          review.source_type === 'fuel'
            ? 'equipment_fuel_requests'
            : 'equipment_maintenance_requests',
          db,
        )
      ).find((r) => r.id === review.id),
      sourceAmount = Number(
        review.source_type === 'fuel' ? source?.refill_amount : source?.actual_cost,
      );
    if (!source || Math.round(Number(bill.total) * 100) !== Math.round(sourceAmount * 100))
      fail('Linked equipment invoice total must match the recorded expense', 409);
  }
  if (bill.type !== 'Purchase' || !bill.purchase_order_id)
    return { match_status: null, match_note: '', matched_at: null };
  const order = (await rows('purchase_orders', db)).find((o) => o.id === bill.purchase_order_id);
  if (!order || order.project_id !== bill.project_id)
    fail('Select a purchase order from the same project');
  const duplicate = (await rows('bills', db)).find(
    (b) => b.id !== bill.id && b.purchase_order_id === order.id && b.status !== 'Voided',
  );
  if (duplicate) fail('This purchase order already has an active supplier bill', 409);
  const supplierMatches =
    (party.pan &&
      order.supplier_pan &&
      party.pan.toLowerCase() === order.supplier_pan.toLowerCase()) ||
    party.name.toLowerCase() === order.supplier_name.toLowerCase();
  const accepted = (await rows('goods_receipts', db))
    .filter((r) => r.purchase_order_id === order.id)
    .reduce((sum, r) => sum + Number(r.accepted_quantity), 0);
  const billed = bill.lines.reduce((sum, line) => sum + Number(line.quantity), 0);
  const expected =
    Math.round(accepted * Number(order.unit_rate) * 100) * (1 + Number(order.tax_rate) / 100);
  const actual = cents(bill.total),
    expectedCents = Math.round(expected);
  let match_status = 'Matched',
    match_note = `${accepted} accepted · NPR ${(expectedCents / 100).toFixed(2)} expected`;
  if (!supplierMatches) {
    match_status = 'Supplier variance';
    match_note = 'The bill party does not match the PO supplier name or PAN.';
  } else if (accepted <= 0) {
    match_status = 'No receipt';
    match_note = 'Receive and inspect goods before posting this bill.';
  } else if (Math.abs(billed - accepted) > 0.000001) {
    match_status = 'Quantity variance';
    match_note = `Bill quantity ${billed} differs from accepted quantity ${accepted}.`;
  } else if (Math.abs(actual - expectedCents) > 1) {
    match_status = 'Value variance';
    match_note = `Bill total NPR ${(actual / 100).toFixed(2)} differs from expected NPR ${(expectedCents / 100).toFixed(2)}.`;
  }
  return { match_status, match_note, matched_at: new Date().toISOString() };
}
export async function createCommerce({ pool, memory }) {
  for (const t of [
    'parties',
    'bills',
    'payments',
    'payment_allocations',
    'equipment_expense_reviews',
    'project_customer_links',
    'customer_payment_plans',
    'ledger_accounts',
    'journal_vouchers',
    'journal_lines',
    'accounting_periods',
    'tds_entries',
    'bank_statement_lines',
    ...treasuryTables,
    'fixed_assets',
    'asset_depreciation',
    'accounting_adjustments',
  ])
    memory[t] ??= [];
  if (!pool && !memory.ledger_accounts.length)
    memory.ledger_accounts.push(...structuredClone(defaultLedgerAccounts));
  const local = !pool && process.env.COMMERCE_EPHEMERAL !== 'true';
  if (local) {
    try {
      const saved = JSON.parse(
        await readFile(new URL('./data/commerce.json', import.meta.url), 'utf8'),
      );
      const projectIds = new Map(
        memory.projects.map((p) => [
          p.id,
          saved.projects.find((s) => s.code === p.code)?.id || p.id,
        ]),
      );
      for (const list of Object.values(memory))
        if (Array.isArray(list))
          for (const row of list)
            if (row.project_id && projectIds.has(row.project_id))
              row.project_id = projectIds.get(row.project_id);
      for (const table of [
        'projects',
        'parties',
        'bills',
        'payments',
        'payment_allocations',
        'equipment_expense_reviews',
        'project_customer_links',
        'customer_payment_plans',
        'ledger_accounts',
        'journal_vouchers',
        'journal_lines',
        'accounting_periods',
        'tds_entries',
        'bank_statement_lines',
        ...treasuryTables,
        'fixed_assets',
        'asset_depreciation',
        'accounting_adjustments',
      ])
        if (Array.isArray(saved[table])) memory[table] = saved[table];
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
  }
  async function persist() {
    if (!local) return;
    const saved = Object.fromEntries(
      [
        'projects',
        'parties',
        'bills',
        'payments',
        'payment_allocations',
        'equipment_expense_reviews',
        'project_customer_links',
        'customer_payment_plans',
        'ledger_accounts',
        'journal_vouchers',
        'journal_lines',
        'accounting_periods',
        'tds_entries',
        'bank_statement_lines',
        ...treasuryTables,
        'fixed_assets',
        'asset_depreciation',
        'accounting_adjustments',
      ].map((t) => [t, memory[t]]),
    );
    await mkdir(new URL('./data/', import.meta.url), { recursive: true });
    await writeFile(new URL('./data/commerce.tmp', import.meta.url), JSON.stringify(saved));
    await rename(
      new URL('./data/commerce.tmp', import.meta.url),
      new URL('./data/commerce.json', import.meta.url),
    );
  }
  let queue = Promise.resolve();
  async function rows(table, db = pool) {
    return db ? (await db.query('SELECT * FROM ' + table)).rows : memory[table] || [];
  }
  async function insert(table, row, db) {
    row.created_at ??= new Date().toISOString();
    if (db) {
      const keys = Object.keys(row);
      await db.query(
        `INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map((_, i) => '$' + (i + 1)).join(',')})`,
        keys.map((k) => (k === 'lines' ? JSON.stringify(row[k]) : row[k])),
      );
    } else memory[table].push(row);
  }
  async function patch(table, id, changes, db) {
    if (db) {
      const keys = Object.keys(changes);
      await db.query(
        `UPDATE ${table} SET ${keys.map((k, i) => k + '=$' + (i + 1)).join(',')} WHERE id=$${keys.length + 1}`,
        [...keys.map((key) => (key === 'lines' ? JSON.stringify(changes[key]) : changes[key])), id],
      );
    } else
      Object.assign(
        memory[table].find((r) => r.id === id),
        changes,
      );
  }
  async function transaction(partyId, fn) {
    if (pool) {
      const db = await pool.connect();
      try {
        await db.query('BEGIN');
        if (partyId) await db.query('SELECT id FROM parties WHERE id=$1 FOR UPDATE', [partyId]);
        const result = await fn(db);
        await db.query('COMMIT');
        return result;
      } catch (e) {
        await db.query('ROLLBACK');
        if (e.code === '23505')
          fail('This party name, bill number or payment reference already exists.', 409);
        if (e.code === '22P02') fail('Invalid record identifier');
        throw e;
      } finally {
        db.release();
      }
    }
    let release;
    const previous = queue;
    queue = new Promise((r) => (release = r));
    await previous;
    const snapshot = structuredClone(
      Object.fromEntries(
        [
          'parties',
          'bills',
          'payments',
          'payment_allocations',
          'equipment_expense_reviews',
          'project_customer_links',
          'customer_payment_plans',
          'ledger_accounts',
          'journal_vouchers',
          'journal_lines',
          'accounting_periods',
          'tds_entries',
          'bank_statement_lines',
          ...treasuryTables,
          'fixed_assets',
          'asset_depreciation',
          'accounting_adjustments',
          'audit_log',
        ].map((t) => [t, memory[t]]),
      ),
    );
    try {
      const result = await fn(null);
      await persist();
      return result;
    } catch (e) {
      Object.assign(memory, snapshot);
      throw e;
    } finally {
      release();
    }
  }

  async function equipmentWorkLine(db, ids, project, type, party, rate) {
    const logs = db
      ? (
          await db.query(
            `SELECT l.*, l.log_date::text AS service_date, e.registration, e.name FROM equipment_logs l
         JOIN equipment e ON e.id=l.equipment_id WHERE l.id=ANY($1::uuid[]) AND l.project_id=$2
         ORDER BY l.id FOR UPDATE OF l`,
            [ids, project],
          )
        ).rows
      : (memory.equipment_logs || [])
          .filter((row) => ids.includes(row.id))
          .map((row) => {
            const equipment = (memory.equipment || []).find((item) => item.id === row.equipment_id);
            return { ...row, name: equipment?.name, registration: equipment?.registration };
          });
    const purpose = type === 'Sale' ? 'Client work' : 'Supplier work';
    const partyTypes = type === 'Sale' ? ['Client'] : ['Supplier', 'Client'];
    if (!partyTypes.includes(party.type))
      fail('Choose the client or equipment supplier for this bill.');
    if (
      logs.length !== ids.length ||
      logs.some(
        (row) =>
          row.project_id !== project ||
          row.equipment_id !== logs[0].equipment_id ||
          row.approval_status !== 'Approved' ||
          row.status !== 'Working' ||
          row.work_purpose !== purpose ||
          Number(row.work_hours) <= 0,
      )
    )
      fail('Select approved on-site work for one vehicle, project and billing direction.', 409);
    const alreadyBilled = db
      ? (
          await db.query(
            `SELECT 1 FROM bills WHERE status <> 'Voided' AND equipment_log_ids && $1::uuid[] LIMIT 1`,
            [ids],
          )
        ).rowCount
      : memory.bills.some(
          (bill) =>
            bill.status !== 'Voided' && bill.equipment_log_ids?.some((id) => ids.includes(id)),
        );
    if (alreadyBilled) fail('One or more work logs are already on a draft or posted bill.', 409);
    const hours = logs.reduce((sum, row) => sum + Math.round(Number(row.work_hours) * 1000), 0);
    const dates = logs.map((row) => row.service_date || String(row.log_date).slice(0, 10)).sort();
    const machine = logs[0];
    return {
      description:
        `${machine.name} · ${machine.registration} · On-site work · ${dates[0]} to ${dates.at(-1)}`.slice(
          0,
          300,
        ),
      quantity: (hours / 1000).toFixed(3),
      unit: 'hr',
      rate,
    };
  }
  async function audit(db, user, action, entity, id) {
    if (db)
      await db.query('INSERT INTO audit_log(user_id,action,entity,entity_id) VALUES($1,$2,$3,$4)', [
        user.id,
        action,
        entity,
        id,
      ]);
    else memory.audit_log.push({ user_id: user.id, action, entity, entity_id: id });
  }
  async function systemVoucher(db, user, sourceType, sourceId, details, lines) {
    const existing = (await rows('journal_vouchers', db)).find(
      (voucher) =>
        voucher.source_type === sourceType &&
        voucher.source_id === sourceId &&
        voucher.status !== 'Voided',
    );
    if (existing) return existing;
    const accounts = await rows('ledger_accounts', db),
      accountId = (key) => {
        const found = accounts.find((account) => account.system_key === key);
        if (!found) fail('Accounting control account is not configured', 409);
        return found.id;
      },
      voucher = {
        id: randomUUID(),
        project_id: details.project_id,
        voucher_no: details.voucher_no,
        voucher_date: details.voucher_date,
        description: details.description,
        source_type: sourceType,
        source_id: sourceId,
        status: 'Posted',
        created_by: user.id,
        created_by_name: user.name,
        posted_by: user.id,
        posted_by_name: user.name + ' · automatic posting',
        posted_at: new Date().toISOString(),
        voided_by: null,
        voided_by_name: '',
        voided_at: null,
        void_reason: '',
      };
    await insert('journal_vouchers', voucher, db);
    for (const line of lines)
      if (line.debit > 0 || line.credit > 0)
        await insert(
          'journal_lines',
          {
            id: randomUUID(),
            voucher_id: voucher.id,
            account_id: line.account_id || accountId(line.account),
            party_id: details.party_id || null,
            memo: line.memo || details.description,
            debit: amount(line.debit || 0),
            credit: amount(line.credit || 0),
          },
          db,
        );
    return voucher;
  }
  async function voidSystemVoucher(db, user, sourceType, sourceId, reason) {
    const voucher = (await rows('journal_vouchers', db)).find(
      (item) =>
        item.source_type === sourceType && item.source_id === sourceId && item.status === 'Posted',
    );
    if (voucher)
      await patch(
        'journal_vouchers',
        voucher.id,
        {
          status: 'Voided',
          voided_by: user.id,
          voided_by_name: user.name,
          voided_at: new Date().toISOString(),
          void_reason: reason,
        },
        db,
      );
  }
  async function assertOpenPeriod(value, db) {
    const closed = (await rows('accounting_periods', db)).find(
      (period) =>
        period.status === 'Closed' &&
        value >= String(period.period_from) &&
        value <= String(period.period_to),
    );
    if (closed) fail(`Accounting period ${closed.name} is closed`, 409);
  }
  async function data(allowed, db = pool, canReadBankStatements = false) {
    const bills = (await rows('bills', db)).filter((b) => allowed(b.project_id)),
      payments = (await rows('payments', db)).filter((p) => allowed(p.project_id)),
      ids = new Set(payments.map((p) => p.id)),
      summary = summarizeCommerce({
        parties: await rows('parties', db),
        bills,
        payments,
        allocations: (await rows('payment_allocations', db)).filter((a) => ids.has(a.payment_id)),
      });
    summary.equipment_expense_reviews = (await rows('equipment_expense_reviews', db)).filter((r) =>
      allowed(r.project_id),
    );
    const movements = (await rows('material_transactions', db)).filter(
      (movement) => movement.type === 'Receipt' && allowed(movement.project_id),
    );
    summary.purchase_orders = (await rows('purchase_orders', db)).filter((o) =>
      allowed(o.project_id),
    );
    summary.goods_receipts = (await rows('goods_receipts', db)).filter((r) =>
      allowed(r.project_id),
    );
    summary.received_po_queue = receivedPOQueue({
      orders: summary.purchase_orders,
      receipts: summary.goods_receipts,
      bills: summary.bills,
      requests: (await rows('procurement_requests', db)).filter((r) => allowed(r.project_id)),
    });
    const grnMovements = new Set(
      summary.goods_receipts
        .filter((receipt) => Number(receipt.accepted_quantity) > 0)
        .map((receipt) =>
          JSON.stringify([receipt.project_id, receipt.material_id, 'GRN:' + receipt.grn_no]),
        ),
    );
    const materials = new Map((await rows('materials', db)).map((item) => [item.id, item]));
    summary.site_material_receipts = movements
      .filter(
        (movement) =>
          !grnMovements.has(
            JSON.stringify([movement.project_id, movement.material_id, movement.reference]),
          ),
      )
      .map((movement) => {
        const material = materials.get(movement.material_id);
        return {
          ...movement,
          material_name: material?.name || 'Material',
          unit: material?.unit || '',
        };
      })
      .sort((a, b) => String(b.transaction_date).localeCompare(String(a.transaction_date)));
    summary.ledger_accounts = (await rows('ledger_accounts', db)).filter(
      (account) => account.active,
    );
    summary.journal_vouchers = (await rows('journal_vouchers', db)).filter((voucher) =>
      allowed(voucher.project_id),
    );
    const voucherIds = new Set(summary.journal_vouchers.map((voucher) => voucher.id));
    summary.journal_lines = (await rows('journal_lines', db)).filter((line) =>
      voucherIds.has(line.voucher_id),
    );
    summary.accounting_periods = await rows('accounting_periods', db);
    summary.tds_entries = (await rows('tds_entries', db)).filter((entry) =>
      allowed(entry.project_id),
    );
    summary.bank_statement_lines = (await rows('bank_statement_lines', db)).filter((line) =>
      line.bank_account_id ? canReadBankStatements : allowed(line.project_id),
    );
    summary.fixed_assets = (await rows('fixed_assets', db)).filter((asset) =>
      allowed(asset.project_id),
    );
    summary.asset_depreciation = (await rows('asset_depreciation', db)).filter((entry) =>
      allowed(entry.project_id),
    );
    summary.accounting_adjustments = (await rows('accounting_adjustments', db)).filter((entry) =>
      allowed(entry.project_id),
    );
    return summary;
  }

  async function customerWorkspace(allowed, user) {
    const canViewCertificates =
      can(user, 'prepare:client_certificates') || can(user, 'approve:client_certificates');
    const [projects, links, milestones, plans, certificates] = await Promise.all([
      rows('projects'),
      rows('project_customer_links'),
      rows('project_milestones'),
      rows('customer_payment_plans'),
      canViewCertificates ? rows('client_progress_certificates') : [],
    ]);
    const customersByProject = new Map(links.map((link) => [link.project_id, link.party_id]));
    const projectRows = projects
      .filter((project) => allowed(project.id))
      .map((project) => ({
        id: project.id,
        name: project.name,
        client: project.client,
        end_date: project.end_date,
        party_id: customersByProject.get(project.id) ?? null,
      }));
    const projectById = new Map(projectRows.map((project) => [project.id, project]));
    const stageRows = milestones
      .filter((milestone) => projectById.has(milestone.project_id))
      .map(({ id, project_id, title, end_date, actual_finish }) => ({
        id,
        project_id,
        title,
        end_date,
        actual_finish,
      }));
    const stageById = new Map(stageRows.map((stage) => [stage.id, stage]));
    return {
      customer_projects: projectRows,
      customer_milestones: stageRows,
      customer_certificates: certificates
        .filter((certificate) => projectById.has(certificate.project_id))
        .map(
          ({
            id,
            project_id,
            certificate_no,
            period_to,
            net_receivable,
            advance_recovery,
            status,
          }) => ({
            id,
            project_id,
            certificate_no,
            period_to,
            net_receivable,
            advance_recovery,
            status,
          }),
        ),
      customer_payment_plans: plans
        .filter((plan) => projectById.has(plan.project_id))
        .map((plan) => {
          const stage = stageById.get(plan.milestone_id);
          const base =
            plan.fixed_date ??
            (plan.trigger_type === 'Project finish'
              ? projectById.get(plan.project_id).end_date
              : stage?.actual_finish || stage?.end_date);
          const timestamp = Date.parse(base);
          return {
            ...plan,
            target_date: Number.isFinite(timestamp)
              ? new Date(timestamp + plan.offset_days * 86_400_000).toISOString().split('T')[0]
              : null,
            estimated: plan.trigger_type !== 'Date' && !stage?.actual_finish,
          };
        }),
    };
  }

  async function lockCustomerProject(id, allowed, db) {
    if (!id || !allowed(id)) fail('Project access denied', 403);
    const project = db
      ? (await db.query('SELECT id, client FROM projects WHERE id=$1 FOR UPDATE', [id])).rows[0]
      : memory.projects.find((row) => row.id === id);
    if (!project) fail('Project not found', 404);
    return project;
  }

  function linkProjectCustomer(id, body, user, allowed) {
    if (!can(user, 'manage:parties')) fail('Customer management access required', 403);
    return transaction(null, async (db) => {
      const project = await lockCustomerProject(id, allowed, db);
      const link = (await rows('project_customer_links', db)).find((row) => row.project_id === id);
      if (db)
        await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['supplier-pan-uniqueness']);
      const parties = await rows('parties', db);
      let customer;
      if (body.party_id) {
        customer = parties.find((party) => party.id === body.party_id);
        if (customer?.type !== 'Client') fail('Select an existing customer');
      } else {
        const name = str(body.customer_name ?? project.client, 'project customer name');
        customer = parties.find((party) => party.name.trim().toLowerCase() === name.toLowerCase());
        if (customer && customer.type !== 'Client')
          fail(
            'This name is already used by another party type. Choose an existing customer or enter a different name.',
            409,
          );
        if (!customer) {
          customer = {
            id: randomUUID(),
            name,
            type: 'Client',
            pan: '',
            phone: '',
            email: '',
            address: '',
            created_by: user.id,
          };
          await insert('parties', customer, db);
          await audit(db, user, 'create_party', 'parties', customer.id);
        }
      }
      const linkId = link?.id || randomUUID();
      if (link) await patch('project_customer_links', linkId, { party_id: customer.id }, db);
      else
        await insert(
          'project_customer_links',
          { id: linkId, project_id: id, party_id: customer.id, created_by: user.id },
          db,
        );
      await audit(db, user, 'link_project_customer', 'project_customer_links', linkId);
      return { party_id: customer.id };
    });
  }

  function saveCustomerPaymentPlan(id, body, user, allowed) {
    if (!can(user, 'create:bills')) fail('Customer payment planning access required', 403);
    const trigger = body.trigger_type;
    if (!['Date', 'Project finish', 'Milestone'].includes(trigger))
      fail('Choose a payment trigger');
    const offset = trigger === 'Date' ? 0 : Number(body.offset_days || 0);
    if (!Number.isInteger(offset) || offset < 0 || offset > 3650)
      fail('Enter a whole number of days from 0 to 3650');
    const expected =
      body.expected_amount == null || body.expected_amount === ''
        ? null
        : cents(body.expected_amount, 'expected payment amount');
    if (expected === 0) fail('Expected payment amount must be greater than zero');
    const status = body.status || 'Planned';
    if (!['Planned', 'Closed', 'Cancelled'].includes(status)) fail('Choose a valid plan status');
    const values = {
      description: str(body.description, 'payment description'),
      trigger_type: trigger,
      fixed_date: trigger === 'Date' ? day(body.fixed_date, 'payment date') : null,
      milestone_id: trigger === 'Milestone' ? str(body.milestone_id, 'milestone') : null,
      offset_days: offset,
      expected_amount: expected === null ? null : amount(expected),
      status,
      updated_at: new Date().toISOString(),
    };
    return transaction(null, async (db) => {
      const plan = id && (await rows('customer_payment_plans', db)).find((row) => row.id === id);
      if (id && !plan) fail('Payment plan not found', 404);
      const projectId = plan ? plan.project_id : str(body.project_id, 'project');
      await lockCustomerProject(projectId, allowed, db);
      const partyId = plan
        ? plan.party_id
        : (await rows('project_customer_links', db)).find((link) => link.project_id === projectId)
            ?.party_id;
      if (!partyId) fail('Link the project to an Accounts customer first', 409);
      if (!plan && body.party_id !== partyId)
        fail('The linked customer changed. Refresh the project before scheduling payment.', 409);
      if (
        values.milestone_id &&
        !(await rows('project_milestones', db)).some(
          (stage) => stage.id === values.milestone_id && stage.project_id === projectId,
        )
      )
        fail('Choose a timeline milestone for this project');
      const planId = plan?.id || randomUUID();
      if (plan) await patch('customer_payment_plans', planId, values, db);
      else
        await insert(
          'customer_payment_plans',
          {
            id: planId,
            project_id: projectId,
            party_id: partyId,
            created_by: user.id,
            ...values,
          },
          db,
        );
      await audit(
        db,
        user,
        plan ? 'edit_customer_payment_plan' : 'create_customer_payment_plan',
        'customer_payment_plans',
        planId,
      );
      return { id: planId };
    });
  }

  async function allocate(db, payment, bill, allocated) {
    if (payment.status !== 'Posted' || bill.status !== 'Posted')
      fail('Only posted payments and bills can be allocated');
    if (
      payment.party_id !== bill.party_id ||
      payment.project_id !== bill.project_id ||
      payment.direction !== (bill.type === 'Purchase' ? 'Paid' : 'Received')
    )
      fail('Payment and bill must match party, project and payment direction');
    if (bill.purchase_order_id) {
      if (db) await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['site-material-stock']);
      const party = (await rows('parties', db)).find((p) => p.id === bill.party_id),
        match = await purchaseMatch({ bill, party, rows, db });
      if (match.match_status !== 'Matched')
        fail(
          'Review the supplier invoice against current received goods before payment: ' +
            match.match_note,
          409,
        );
    }
    const snapshot = await data(() => true, db),
      p = snapshot.payments.find((p) => p.id === payment.id),
      b = snapshot.bills.find((b) => b.id === bill.id);
    if (allocated <= 0 || allocated > cents(p.unallocated) || allocated > cents(b.outstanding))
      fail('Allocation exceeds the available payment or outstanding bill');
    const allocation = {
      id: randomUUID(),
      payment_id: p.id,
      bill_id: b.id,
      amount: amount(allocated),
    };
    await insert('payment_allocations', allocation, db);
    return allocation;
  }
  const statementImports = async () =>
    pool
      ? (
          await pool.query(
            'SELECT id,bank_account_id,filename,period_from,period_to,transaction_count,created_at FROM bank_statement_imports',
          )
        ).rows
      : memory.bank_statement_imports.map(({ file_data, ...row }) => row);
  const statementImport = async (id) =>
    pool
      ? (
          await pool.query(
            'SELECT filename,file_data FROM bank_statement_imports WHERE id::text=$1',
            [id],
          )
        ).rows[0]
      : memory.bank_statement_imports.find((row) => row.id === id);
  const treasury = createTreasury({
    rows,
    statementImports,
    statementImport,
    insert,
    patch,
    transaction,
    audit,
    fail,
    str,
    day,
    cents,
  });
  const treasuryRoutes = new Set([
    'bank-accounts',
    'bank-transactions',
    'bank-import',
    'bank-reconciliations',
    'finance-instruments',
    'finance-documents',
  ]);
  return {
    treasuryFile: treasury.file,
    bankStatementFile: treasury.bankFile,
    financeDeadlines: treasury.deadlines,
    async handle({ path, method, body, user, allowed: inScope }) {
      const canUseOffice = hasCompanyAccountingScope(user);
      const allowed = (id) => (id === null ? canUseOffice : inScope(id));
      const projectId = async () => {
        const id =
          body.project_id === 'head-office' || body.project_id === null
            ? null
            : str(body.project_id, 'project');
        if (!allowed(id) || (id !== null && (await rows('projects')).every((p) => p.id !== id)))
          fail('Project or Head Office access denied', 403);
        return id;
      };
      if (path.startsWith('/api/commerce/equipment-expenses/') && method === 'PATCH')
        return transaction(null, async (db) => {
          if (db)
            await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
              'equipment-expense-review',
            ]);
          return reviewEquipmentExpense({
            body,
            id: path.split('/')[4],
            user,
            allowed: (id) =>
              allowed(id) ||
              (id === null &&
                ['verify', 'return'].includes(body.action) &&
                can(user, 'access:head_office_equipment')),
            rows,
            insert,
            patch,
            audit,
            db,
          });
        });
      if (path === '/api/commerce/parties' && method === 'GET') {
        const accountsAccess = can(user, 'view:commerce');
        const customerLookup = can(user, 'create:projects') || can(user, 'create:equipment');
        if (
          !accountsAccess &&
          ![
            'create:projects',
            'create:materials',
            'create:equipment',
            'submit:equipment_logs',
            'create:expenses',
          ].some((permission) => can(user, permission)) &&
          user.role !== 'project_manager'
        )
          fail('Party lookup access denied', 403);
        return (await rows('parties'))
          .filter(
            (party) =>
              accountsAccess ||
              party.type === 'Supplier' ||
              (customerLookup && party.type === 'Client'),
          )
          .map(({ id, name, type, pan }) => ({
            id,
            name,
            type,
            ...(accountsAccess ? { pan } : {}),
          }));
      }
      if (!can(user, 'view:commerce')) fail('Accounts access denied', 403);
      if (path === '/api/commerce' && method === 'GET') {
        const [summary, customers, finance] = await Promise.all([
          data(allowed, pool, canUseOffice && can(user, 'reconcile:bank')),
          customerWorkspace(allowed, user),
          treasury.data(user, allowed),
        ]);
        return { ...summary, ...customers, ...finance };
      }
      const action = path.split('/')[3],
        id = path.split('/')[4];
      if (method === 'POST' && id) fail('Invalid accounts route', 404);
      if (treasuryRoutes.has(action))
        return treasury.handle({ action, id, method, body, user, allowed, projectId });
      if (action === 'project-customers' && method === 'PATCH' && id)
        return linkProjectCustomer(id, body, user, allowed);
      if (action === 'customer-payment-plans' && (method === 'POST' || (method === 'PATCH' && id)))
        return saveCustomerPaymentPlan(id, body, user, allowed);
      if (
        ![
          'parties',
          'bills',
          'payments',
          'allocations',
          'accounts',
          'journals',
          'periods',
          'tds',
          'bank-lines',
          'assets',
          'adjustments',
        ].includes(action)
      )
        fail('Not found', 404);
      const required =
        action === 'parties'
          ? 'manage:parties'
          : action === 'bills'
            ? method === 'PATCH' && body.status
              ? body.status === 'Voided'
                ? 'void:commerce'
                : 'post:bills'
              : 'create:bills'
            : action === 'periods'
              ? 'manage:accounting_periods'
              : action === 'assets'
                ? 'manage:fixed_assets'
                : action === 'adjustments'
                  ? 'manage:accounting_adjustments'
                  : action === 'tds'
                    ? 'manage:tds'
                    : action === 'bank-lines'
                      ? 'reconcile:bank'
                      : action === 'journals'
                        ? method === 'PATCH'
                          ? 'post:journals'
                          : 'create:journals'
                        : action === 'accounts'
                          ? 'create:journals'
                          : action === 'payments' && method === 'PATCH'
                            ? 'void:commerce'
                            : 'create:payments';
      if (!can(user, required)) fail('You do not have permission for this accounts action', 403);
      if (method !== 'POST' && method !== 'PATCH') fail('Method not allowed', 405);
      if (action === 'assets') {
        if (method === 'POST') {
          const project_id = await projectId(),
            purchase_date = day(body.purchase_date, 'purchase date'),
            cost = cents(body.cost, 'asset cost'),
            residual = cents(body.residual_value || '0', 'residual value'),
            life = Number(body.useful_life_months);
          if (!Number.isInteger(life) || life <= 0 || life > 1200)
            fail('Enter a valid useful life in months');
          if (residual > cost) fail('Residual value cannot exceed asset cost');
          return transaction(null, async (db) => {
            await assertOpenPeriod(purchase_date, db);
            const asset_code = str(body.asset_code, 'asset code', 100);
            if (
              (await rows('fixed_assets', db)).some(
                (asset) => asset.asset_code.toLowerCase() === asset_code.toLowerCase(),
              )
            )
              fail('Asset code already exists', 409);
            const row = {
              id: randomUUID(),
              project_id,
              asset_code,
              name: str(body.name, 'asset name', 200),
              category: str(body.category, 'asset category', 100),
              purchase_date,
              cost: amount(cost),
              residual_value: amount(residual),
              useful_life_months: life,
              accumulated_depreciation: '0.00',
              status: 'Active',
              location: String(body.location || '')
                .trim()
                .slice(0, 300),
              custodian: String(body.custodian || '')
                .trim()
                .slice(0, 200),
              purchase_bill_id: body.purchase_bill_id || null,
              created_by: user.id,
            };
            if (row.purchase_bill_id) {
              const bill = (await rows('bills', db)).find(
                (item) =>
                  item.id === row.purchase_bill_id &&
                  item.project_id === project_id &&
                  item.type === 'Purchase' &&
                  item.status === 'Posted',
              );
              if (!bill) fail('Select a posted purchase bill from the same project');
            }
            await insert('fixed_assets', row, db);
            await audit(db, user, 'create_fixed_asset', 'fixed_assets', row.id);
            return row;
          });
        }
        return transaction(null, async (db) => {
          const asset = (await rows('fixed_assets', db)).find(
            (item) => item.id === id && allowed(item.project_id),
          );
          if (!asset) fail('Fixed asset not found', 404);
          if (body.action !== 'Depreciate') fail('Invalid fixed asset action');
          if (asset.status !== 'Active') fail('Only active assets can be depreciated', 409);
          const depreciation_date = day(body.depreciation_date, 'depreciation date');
          await assertOpenPeriod(depreciation_date, db);
          const depreciable = cents(asset.cost) - cents(asset.residual_value),
            remaining = depreciable - cents(asset.accumulated_depreciation),
            regular = Math.round(depreciable / Number(asset.useful_life_months)),
            depreciation = Math.min(remaining, regular);
          if (depreciation <= 0) fail('This asset is fully depreciated', 409);
          if (
            (await rows('asset_depreciation', db)).some(
              (entry) =>
                entry.asset_id === asset.id && entry.depreciation_date === depreciation_date,
            )
          )
            fail('Depreciation is already posted for this asset and date', 409);
          const entryId = randomUUID(),
            voucher = await systemVoucher(
              db,
              user,
              'Depreciation',
              entryId,
              {
                project_id: asset.project_id,
                party_id: null,
                voucher_no: 'AUTO-D-' + entryId,
                voucher_date: depreciation_date,
                description: 'Depreciation · ' + asset.asset_code + ' · ' + asset.name,
              },
              [
                { account: 'depreciation_expense', debit: depreciation, credit: 0 },
                { account: 'accumulated_depreciation', debit: 0, credit: depreciation },
              ],
            );
          await insert(
            'asset_depreciation',
            {
              id: entryId,
              asset_id: asset.id,
              project_id: asset.project_id,
              depreciation_date,
              amount: amount(depreciation),
              journal_voucher_id: voucher.id,
              created_by: user.id,
            },
            db,
          );
          await patch(
            'fixed_assets',
            asset.id,
            {
              accumulated_depreciation: amount(
                cents(asset.accumulated_depreciation) + depreciation,
              ),
            },
            db,
          );
          await audit(db, user, 'post_depreciation', 'fixed_assets', asset.id);
          return { ok: true };
        });
      }
      if (action === 'adjustments') {
        if (method === 'POST') {
          const project_id = await projectId(),
            party_id = str(body.party_id, 'party'),
            note_date = day(body.note_date, 'note date'),
            net = cents(body.net_amount, 'net amount'),
            tax = cents(body.tax_amount || '0', 'tax amount');
          if (!['Credit note', 'Debit note'].includes(body.adjustment_type))
            fail('Invalid adjustment type');
          if (!['Purchase', 'Sale'].includes(body.transaction_type))
            fail('Invalid transaction type');
          return transaction(null, async (db) => {
            await assertOpenPeriod(note_date, db);
            if (!(await rows('parties', db)).some((party) => party.id === party_id))
              fail('Party not found');
            const note_number = str(body.note_number, 'note number', 100);
            if (
              (await rows('accounting_adjustments', db)).some(
                (note) =>
                  note.transaction_type === body.transaction_type &&
                  note.note_number.toLowerCase() === note_number.toLowerCase(),
              )
            )
              fail('Adjustment note number already exists', 409);
            const row = {
              id: randomUUID(),
              project_id,
              party_id,
              original_bill_id: body.original_bill_id || null,
              adjustment_type: body.adjustment_type,
              transaction_type: body.transaction_type,
              note_number,
              note_date,
              net_amount: amount(net),
              tax_amount: amount(tax),
              total_amount: amount(net + tax),
              reason: str(body.reason, 'adjustment reason', 1000),
              status: 'Draft',
              created_by: user.id,
              created_by_name: user.name,
              posted_by: null,
              posted_by_name: '',
              posted_at: null,
            };
            await insert('accounting_adjustments', row, db);
            await audit(db, user, 'create_accounting_adjustment', 'accounting_adjustments', row.id);
            return row;
          });
        }
        return transaction(null, async (db) => {
          const note = (await rows('accounting_adjustments', db)).find(
            (item) => item.id === id && allowed(item.project_id),
          );
          if (!note) fail('Accounting adjustment not found', 404);
          if (note.status !== 'Draft' || body.status !== 'Posted')
            fail('Only draft adjustments can be posted', 409);
          if (!canReviewSubmission(user, note.created_by))
            fail('A different authorized user must post this adjustment', 403);
          await assertOpenPeriod(note.note_date, db);
          const net = cents(note.net_amount),
            tax = cents(note.tax_amount),
            total = net + tax,
            reverse = note.adjustment_type === 'Credit note',
            sale = note.transaction_type === 'Sale',
            standard = sale
              ? [
                  { account: 'receivables', debit: total, credit: 0 },
                  { account: 'revenue', debit: 0, credit: net },
                  { account: 'output_vat', debit: 0, credit: tax },
                ]
              : [
                  { account: 'project_cost', debit: net, credit: 0 },
                  { account: 'input_vat', debit: tax, credit: 0 },
                  { account: 'payables', debit: 0, credit: total },
                ],
            lines = reverse
              ? standard.map((line) => ({ ...line, debit: line.credit, credit: line.debit }))
              : standard;
          await systemVoucher(
            db,
            user,
            'Adjustment',
            note.id,
            {
              project_id: note.project_id,
              party_id: note.party_id,
              voucher_no: 'AUTO-N-' + note.id,
              voucher_date: note.note_date,
              description: note.adjustment_type + ' · ' + note.note_number,
            },
            lines,
          );
          await patch(
            'accounting_adjustments',
            note.id,
            {
              status: 'Posted',
              posted_by: user.id,
              posted_by_name: user.name,
              posted_at: new Date().toISOString(),
            },
            db,
          );
          await audit(db, user, 'post_accounting_adjustment', 'accounting_adjustments', note.id);
          return { ok: true };
        });
      }
      if (action === 'periods') {
        if (method === 'POST') {
          const period_from = day(body.period_from, 'period start'),
            period_to = day(body.period_to, 'period end');
          if (period_to < period_from) fail('Period end cannot precede period start');
          return transaction(null, async (db) => {
            if (
              (await rows('accounting_periods', db)).some(
                (period) => period_from <= period.period_to && period_to >= period.period_from,
              )
            )
              fail('Accounting periods cannot overlap', 409);
            const row = {
              id: randomUUID(),
              name: str(body.name, 'period name', 100),
              period_from,
              period_to,
              status: 'Open',
              closed_by: null,
              closed_by_name: '',
              closed_at: null,
              close_note: '',
              created_by: user.id,
            };
            await insert('accounting_periods', row, db);
            await audit(db, user, 'create_accounting_period', 'accounting_periods', row.id);
            return row;
          });
        }
        return transaction(null, async (db) => {
          const period = (await rows('accounting_periods', db)).find((item) => item.id === id);
          if (!period) fail('Accounting period not found', 404);
          if (body.status === 'Closed') {
            if (period.status !== 'Open') fail('Accounting period is already closed', 409);
            const drafts = (await rows('journal_vouchers', db)).filter(
              (voucher) =>
                voucher.status === 'Draft' &&
                voucher.voucher_date >= period.period_from &&
                voucher.voucher_date <= period.period_to,
            );
            if (drafts.length)
              fail('Post or resolve draft journals before closing this period', 409);
            await patch(
              'accounting_periods',
              id,
              {
                status: 'Closed',
                closed_by: user.id,
                closed_by_name: user.name,
                closed_at: new Date().toISOString(),
                close_note: str(body.note, 'period close note', 1000),
              },
              db,
            );
          } else if (body.status === 'Open') {
            if (user.role !== 'director') fail('Only a director can reopen a closed period', 403);
            if (period.status !== 'Closed') fail('Accounting period is already open', 409);
            await patch(
              'accounting_periods',
              id,
              {
                status: 'Open',
                closed_by: null,
                closed_by_name: '',
                closed_at: null,
                close_note: str(body.note, 'reopen reason', 1000),
              },
              db,
            );
          } else fail('Choose Open or Closed');
          await audit(
            db,
            user,
            body.status === 'Closed' ? 'close_period' : 'reopen_period',
            'accounting_periods',
            id,
          );
          return { ok: true };
        });
      }
      if (action === 'tds') {
        if (method === 'POST') {
          const project_id = await projectId(),
            party_id = str(body.party_id, 'party'),
            transaction_date = day(body.transaction_date, 'transaction date'),
            gross = cents(body.gross_amount, 'gross amount'),
            rate = Number(body.rate);
          if (!(await rows('parties')).some((party) => party.id === party_id))
            fail('Party not found');
          if (!Number.isFinite(rate) || rate < 0 || rate > 100) fail('Enter a valid TDS rate');
          return transaction(null, async (db) => {
            await assertOpenPeriod(transaction_date, db);
            const reference = str(body.reference, 'TDS reference', 100);
            if (
              (await rows('tds_entries', db)).some(
                (entry) => entry.reference.toLowerCase() === reference.toLowerCase(),
              )
            )
              fail('TDS reference already exists', 409);
            const row = {
              id: randomUUID(),
              project_id,
              party_id,
              payment_id: body.payment_id || null,
              reference,
              transaction_date,
              category: str(body.category, 'TDS category', 150),
              gross_amount: amount(gross),
              rate,
              tax_amount: amount(Math.round((gross * rate) / 100)),
              status: 'Pending',
              voucher_no: '',
              voucher_date: null,
              submission_no: '',
              transaction_no: '',
              note: String(body.note || '')
                .trim()
                .slice(0, 1000),
              created_by: user.id,
              created_by_name: user.name,
              updated_by: null,
              updated_by_name: '',
              updated_at: null,
            };
            await insert('tds_entries', row, db);
            await audit(db, user, 'create_tds', 'tds_entries', row.id);
            return row;
          });
        }
        return transaction(null, async (db) => {
          const entry = (await rows('tds_entries', db)).find(
            (item) => item.id === id && allowed(item.project_id),
          );
          if (!entry) fail('TDS entry not found', 404);
          if (!['Deposited', 'Filed', 'Voided'].includes(body.status)) fail('Invalid TDS status');
          const changes = {
            status: body.status,
            updated_by: user.id,
            updated_by_name: user.name,
            updated_at: new Date().toISOString(),
            note: String(body.note || entry.note || '')
              .trim()
              .slice(0, 1000),
          };
          if (body.status === 'Deposited') {
            changes.voucher_no = str(body.voucher_no, 'deposit voucher number', 100);
            changes.voucher_date = day(body.voucher_date, 'deposit voucher date');
          }
          if (body.status === 'Filed') {
            if (entry.status !== 'Deposited') fail('Record the TDS deposit before filing', 409);
            changes.submission_no = str(body.submission_no, 'e-TDS submission number', 100);
            changes.transaction_no = str(body.transaction_no, 'e-TDS transaction number', 100);
          }
          await patch('tds_entries', id, changes, db);
          await audit(db, user, 'update_tds_' + body.status.toLowerCase(), 'tds_entries', id);
          return { ok: true };
        });
      }
      if (action === 'bank-lines') {
        if (method === 'POST') {
          const project_id = await projectId(),
            statement_date = day(body.statement_date, 'statement date'),
            debit = cents(body.debit || '0', 'bank debit'),
            credit = cents(body.credit || '0', 'bank credit');
          if (debit > 0 === credit > 0) fail('Enter either a bank debit or credit');
          return transaction(null, async (db) => {
            await lockTreasury(db);
            if ((await rows('bank_accounts', db)).length)
              fail('Use a registered bank account for new statement transactions', 409);
            const row = {
              id: randomUUID(),
              project_id,
              account_name: str(body.account_name, 'bank account', 150),
              statement_date,
              reference: str(body.reference, 'bank reference', 150),
              description: String(body.description || '')
                .trim()
                .slice(0, 500),
              debit: amount(debit),
              credit: amount(credit),
              balance:
                body.balance === '' || body.balance == null
                  ? null
                  : amount(cents(body.balance, 'balance')),
              payment_id: null,
              matched_by: null,
              matched_by_name: '',
              matched_at: null,
              created_by: user.id,
            };
            await insert('bank_statement_lines', row, db);
            return row;
          });
        }
        return transaction(null, async (db) => {
          const line = (await rows('bank_statement_lines', db)).find(
            (item) => item.id === id && !item.bank_account_id && allowed(item.project_id),
          );
          if (!line) fail('Bank statement line not found', 404);
          if (line.payment_id) fail('Bank statement line is already reconciled', 409);
          const payment = (await rows('payments', db)).find(
            (item) =>
              item.id === body.payment_id &&
              item.project_id === line.project_id &&
              !item.bank_account_id &&
              item.method !== 'Cash' &&
              item.status === 'Posted',
          );
          if (!payment) fail('Select a posted payment from the same project');
          if (
            (await rows('bank_statement_lines', db)).some((item) => item.payment_id === payment.id)
          )
            fail('This payment is already reconciled', 409);
          const statementAmount = cents(line.debit) + cents(line.credit);
          if (statementAmount !== cents(payment.amount))
            fail('Bank and payment amounts must match', 409);
          if (
            (Number(line.debit) > 0 && payment.direction !== 'Paid') ||
            (Number(line.credit) > 0 && payment.direction !== 'Received')
          )
            fail('Bank debit must match a payment and bank credit must match a receipt', 409);
          await patch(
            'bank_statement_lines',
            id,
            {
              payment_id: payment.id,
              matched_by: user.id,
              matched_by_name: user.name,
              matched_at: new Date().toISOString(),
            },
            db,
          );
          await audit(db, user, 'reconcile_bank_line', 'bank_statement_lines', id);
          return { ok: true };
        });
      }
      if (action === 'accounts' && method === 'POST') {
        const code = str(body.code, 'account code', 30),
          name = str(body.name, 'account name', 150),
          type = str(body.type, 'account type', 30);
        if (!['Asset', 'Liability', 'Equity', 'Income', 'Expense'].includes(type))
          fail('Invalid account type');
        return transaction(null, async (db) => {
          await lockTreasury(db);
          if (
            (await rows('ledger_accounts', db)).some(
              (account) => account.code.toLowerCase() === code.toLowerCase(),
            )
          )
            fail('Account code already exists', 409);
          const row = { id: randomUUID(), code, name, type, system_key: null, active: true };
          await insert('ledger_accounts', row, db);
          await audit(db, user, 'create_ledger_account', 'ledger_accounts', row.id);
          return row;
        });
      }
      if (action === 'journals' && method === 'POST') {
        const project_id = await projectId();
        if (!Array.isArray(body.lines) || body.lines.length < 2 || body.lines.length > 100)
          fail('A journal voucher needs 2–100 lines');
        const accounts = await rows('ledger_accounts'),
          parties = await rows('parties'),
          lines = body.lines.map((line) => {
            if (!accounts.some((account) => account.id === line.account_id && account.active))
              fail('Select an active ledger account');
            const debit = cents(line.debit || '0', 'debit'),
              credit = cents(line.credit || '0', 'credit');
            if (debit > 0 === credit > 0)
              fail('Each journal line must contain either a debit or a credit');
            if (line.party_id && !parties.some((party) => party.id === line.party_id))
              fail('Select a valid party');
            return {
              id: randomUUID(),
              account_id: line.account_id,
              party_id: line.party_id || null,
              memo: String(line.memo || '')
                .trim()
                .slice(0, 500),
              debit: amount(debit),
              credit: amount(credit),
            };
          }),
          debit = lines.reduce((sum, line) => sum + cents(line.debit), 0),
          credit = lines.reduce((sum, line) => sum + cents(line.credit), 0);
        if (debit !== credit) fail('Journal debit and credit totals must be equal');
        if (debit <= 0) fail('Journal total must be positive');
        const row = {
          id: randomUUID(),
          project_id,
          voucher_no: str(body.voucher_no, 'voucher number', 100),
          voucher_date: day(body.voucher_date, 'voucher date'),
          description: str(body.description, 'journal description', 1000),
          source_type: 'Manual',
          source_id: null,
          status: 'Draft',
          created_by: user.id,
          created_by_name: user.name,
          posted_by: null,
          posted_by_name: '',
          posted_at: null,
          voided_by: null,
          voided_by_name: '',
          voided_at: null,
          void_reason: '',
        };
        return transaction(null, async (db) => {
          if (
            (await rows('journal_vouchers', db)).some(
              (voucher) => voucher.voucher_no.toLowerCase() === row.voucher_no.toLowerCase(),
            )
          )
            fail('Journal voucher number already exists', 409);
          await insert('journal_vouchers', row, db);
          for (const line of lines)
            await insert('journal_lines', { ...line, voucher_id: row.id }, db);
          await audit(db, user, 'create_journal', 'journal_vouchers', row.id);
          return { ...row, lines };
        });
      }
      if (action === 'journals' && method === 'PATCH') {
        const found = (await rows('journal_vouchers')).find(
          (voucher) => voucher.id === id && allowed(voucher.project_id),
        );
        if (!found) fail('Journal voucher not found', 404);
        return transaction(null, async (db) => {
          await lockTreasury(db);
          const voucher = (await rows('journal_vouchers', db)).find((item) => item.id === id);
          if (['Posted', 'Voided'].includes(body.status))
            await treasury.assertVoucherChange(voucher, body.status === 'Voided', db);
          if (body.status === 'Posted') {
            if (voucher.status !== 'Draft') fail('Only draft journals can be posted', 409);
            if (!canReviewSubmission(user, voucher.created_by))
              fail('A different authorized user must post this journal voucher', 403);
            const lines = (await rows('journal_lines', db)).filter(
                (line) => line.voucher_id === voucher.id,
              ),
              debit = lines.reduce((sum, line) => sum + cents(line.debit), 0),
              credit = lines.reduce((sum, line) => sum + cents(line.credit), 0);
            if (!debit || debit !== credit) fail('Journal voucher is not balanced', 409);
            await patch(
              'journal_vouchers',
              id,
              {
                status: 'Posted',
                posted_by: user.id,
                posted_by_name: user.name,
                posted_at: new Date().toISOString(),
              },
              db,
            );
          } else if (body.status === 'Voided') {
            if (voucher.status !== 'Posted') fail('Only posted journals can be voided', 409);
            await patch(
              'journal_vouchers',
              id,
              {
                status: 'Voided',
                voided_by: user.id,
                voided_by_name: user.name,
                voided_at: new Date().toISOString(),
                void_reason: str(body.reason, 'void reason', 500),
              },
              db,
            );
          } else fail('Invalid journal action');
          await audit(
            db,
            user,
            body.status === 'Posted' ? 'post_journal' : 'void_journal',
            'journal_vouchers',
            id,
          );
          return { ok: true };
        });
      }
      if (action === 'parties') {
        const name = str(body.name, 'party name'),
          type = str(body.type, 'party type');
        if (!['Supplier', 'Client', 'Subcontractor', 'Other'].includes(type))
          fail('Invalid party type');
        const row = {
          name,
          type,
          pan: String(body.pan || '')
            .trim()
            .slice(0, 30),
          phone: String(body.phone || '')
            .trim()
            .slice(0, 40),
          email: String(body.email || '')
            .trim()
            .slice(0, 150),
          address: String(body.address || '')
            .trim()
            .slice(0, 500),
        };
        return transaction(id, async (db) => {
          if (db)
            await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
              'supplier-pan-uniqueness',
            ]);
          const parties = await rows('parties', db);
          const panKey = (value) =>
            String(value || '')
              .replace(/\s+/g, '')
              .toUpperCase();
          const pan = panKey(row.pan);
          if (pan && parties.some((p) => p.id !== id && panKey(p.pan) === pan))
            fail('This PAN / VAT is already registered to another party.', 409);
          if (parties.some((p) => p.id !== id && p.name.toLowerCase() === name.toLowerCase()))
            fail('Party name already exists', 409);
          if (method === 'PATCH') {
            if (!parties.some((p) => p.id === id)) fail('Party not found', 404);
            if (
              type !== 'Client' &&
              ((await rows('project_customer_links', db)).some((link) => link.party_id === id) ||
                (await rows('customer_payment_plans', db)).some((plan) => plan.party_id === id))
            )
              fail('This customer is linked to a project or payment plan', 409);
            await patch('parties', id, row, db);
          } else {
            row.id = randomUUID();
            row.created_by = user.id;
            await insert('parties', row, db);
          }
          await audit(
            db,
            user,
            method === 'PATCH' ? 'edit_party' : 'create_party',
            'parties',
            id || row.id,
          );
          return { ok: true, id: id || row.id };
        });
      }
      if (action === 'bills' && method === 'POST') {
        const project_id = await projectId(),
          party_id = str(body.party_id, 'party');
        if (!['Purchase', 'Sale'].includes(body.type)) fail('Invalid bill type');
        const bill_date = day(body.bill_date, 'bill date'),
          due_date = day(body.due_date, 'due date');
        if (due_date < bill_date) fail('Due date cannot precede bill date');
        const workIds = body.equipment_log_ids;
        if (
          workIds !== undefined &&
          (!Array.isArray(workIds) ||
            workIds.length === 0 ||
            workIds.length > 100 ||
            new Set(workIds).size !== workIds.length ||
            workIds.some(
              (id) =>
                typeof id !== 'string' ||
                !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id),
            ))
        )
          fail('Select 1–100 different equipment work logs.');
        return transaction(party_id, async (db) => {
          await assertOpenPeriod(bill_date, db);
          const party = (await rows('parties', db)).find((p) => p.id === party_id);
          if (!party) fail('Party not found');
          const lines = workIds
            ? [
                await equipmentWorkLine(
                  db,
                  workIds,
                  project_id,
                  body.type,
                  party,
                  body.lines?.[0]?.rate,
                ),
              ]
            : body.lines;
          const calculated = calculateBill({ ...body, lines });
          const row = {
            id: randomUUID(),
            project_id,
            party_id,
            type: body.type,
            number: str(body.number, 'bill number', 80),
            bill_date,
            due_date,
            notes: String(body.notes || '').slice(0, 2000),
            ...calculated,
            ...taxDetails(body, body.type, calculated),
            purchase_order_id:
              !workIds && body.type === 'Purchase' && body.purchase_order_id
                ? str(body.purchase_order_id, 'purchase order')
                : null,
            status: 'Draft',
            created_by: user.id,
            ...(workIds ? { equipment_log_ids: workIds } : {}),
          };
          if (
            (await rows('bills', db)).some(
              (b) =>
                b.type === row.type &&
                b.number.toLowerCase() === row.number.toLowerCase() &&
                (row.type === 'Sale' || b.party_id === party_id),
            )
          )
            fail('Bill number already exists', 409);
          Object.assign(row, await purchaseMatch({ bill: row, party, rows, db }));
          await insert('bills', row, db);
          await audit(db, user, 'create_bill', 'bills', row.id);
          return row;
        });
      }
      if (action === 'bills' && method === 'PATCH') {
        const found = (await rows('bills')).find((b) => b.id === id);
        if (!found || !allowed(found.project_id)) fail('Bill not found', 404);
        if (!body.status)
          return transaction(found.party_id, async (db) => {
            const b = (await rows('bills', db)).find((b) => b.id === id);
            if (b.status !== 'Draft') fail('Only draft bills can be edited', 409);
            if (
              body.party_id !== b.party_id ||
              (body.project_id === 'head-office' ? null : body.project_id) !== b.project_id ||
              body.type !== b.type
            )
              fail(
                'Party, project and bill type cannot change. Void and recreate the draft if needed.',
              );
            const number = str(body.number, 'bill number', 80),
              bill_date = day(body.bill_date, 'bill date'),
              due_date = day(body.due_date, 'due date');
            if (due_date < bill_date) fail('Due date cannot precede bill date');
            await assertOpenPeriod(bill_date, db);
            if (
              (await rows('bills', db)).some(
                (other) =>
                  other.id !== id &&
                  other.type === b.type &&
                  other.number.toLowerCase() === number.toLowerCase() &&
                  (b.type === 'Sale' || other.party_id === b.party_id),
              )
            )
              fail('Bill number already exists', 409);
            const lines = b.equipment_log_ids?.length
              ? [{ ...b.lines[0], rate: body.lines?.[0]?.rate }]
              : body.lines;
            const calculated = calculateBill({ ...body, lines }),
              changes = {
                number,
                bill_date,
                due_date,
                notes: String(body.notes || '').slice(0, 2000),
                ...calculated,
                ...taxDetails(body, b.type, calculated),
                purchase_order_id:
                  !b.equipment_log_ids?.length && b.type === 'Purchase' && body.purchase_order_id
                    ? str(body.purchase_order_id, 'purchase order')
                    : null,
              };
            const party = (await rows('parties', db)).find((p) => p.id === b.party_id);
            Object.assign(
              changes,
              await purchaseMatch({ bill: { ...b, ...changes }, party, rows, db }),
            );
            await patch('bills', id, changes, db);
            await audit(db, user, 'edit_draft_bill', 'bills', id);
            return { ok: true };
          });
        return transaction(found.party_id, async (db) => {
          const b = (await rows('bills', db)).find((b) => b.id === id);
          if (body.status === 'Posted') {
            if (b.status !== 'Draft') fail('Only draft bills can be posted', 409);
            await assertOpenPeriod(b.bill_date, db);
            const party = (await rows('parties', db)).find((p) => p.id === b.party_id),
              match = await purchaseMatch({ bill: b, party, rows, db });
            if (b.purchase_order_id && match.match_status !== 'Matched')
              fail('Purchase bill cannot be posted: ' + match.match_note, 409);
            await patch('bills', id, { ...match, status: 'Posted', posted_by: user.id }, db);
            const net = cents(b.subtotal) - cents(b.discount),
              tax = cents(b.tax),
              total = cents(b.total);
            if (b.type === 'Sale')
              await systemVoucher(
                db,
                user,
                'Bill',
                b.id,
                {
                  project_id: b.project_id,
                  party_id: b.party_id,
                  voucher_no: 'AUTO-B-' + b.id,
                  voucher_date: b.bill_date,
                  description: 'Sales bill ' + b.number,
                },
                [
                  { account: 'receivables', debit: total, credit: 0 },
                  { account: 'revenue', debit: 0, credit: net },
                  { account: 'output_vat', debit: 0, credit: tax },
                ],
              );
            else {
              const claimable = applyPercentage(
                  tax,
                  thousandths(b.input_tax_claimable || 0, 'input VAT claim percentage'),
                ),
                expense = net + tax - claimable,
                costAccount = String(b.vat_category || '').startsWith('Capital')
                  ? 'fixed_assets'
                  : 'project_cost';
              await systemVoucher(
                db,
                user,
                'Bill',
                b.id,
                {
                  project_id: b.project_id,
                  party_id: b.party_id,
                  voucher_no: 'AUTO-B-' + b.id,
                  voucher_date: b.bill_date,
                  description: 'Purchase bill ' + b.number,
                },
                [
                  { account: costAccount, debit: expense, credit: 0 },
                  { account: 'input_vat', debit: claimable, credit: 0 },
                  { account: 'payables', debit: 0, credit: total },
                ],
              );
            }
          } else if (body.status === 'Voided') {
            if (b.status === 'Voided') fail('Bill already voided', 409);
            const payments = await rows('payments', db),
              allocs = await rows('payment_allocations', db);
            if (
              allocs.some(
                (a) =>
                  a.bill_id === id &&
                  payments.some((p) => p.id === a.payment_id && p.status === 'Posted'),
              )
            )
              fail('Void allocated payments before voiding this bill', 409);
            const reason = str(body.reason, 'void reason', 500);
            await patch('bills', id, { status: 'Voided', void_reason: reason }, db);
            await voidSystemVoucher(db, user, 'Bill', b.id, reason);
          } else fail('Invalid bill action');
          await audit(db, user, body.status === 'Posted' ? 'post_bill' : 'void_bill', 'bills', id);
          return { ok: true };
        });
      }
      if (action === 'payments' && method === 'POST') {
        const project_id = await projectId(),
          party_id = str(body.party_id, 'party');
        if (
          !['Paid', 'Received'].includes(body.direction) ||
          !['Bank transfer', 'Cash', 'Cheque', 'Wallet'].includes(body.method)
        )
          fail('Invalid payment direction or method');
        const value = cents(body.amount);
        if (value <= 0) fail('Payment amount must be positive');
        const row = {
          id: randomUUID(),
          project_id,
          party_id,
          direction: body.direction,
          payment_date: day(body.payment_date, 'payment date'),
          amount: amount(value),
          method: body.method,
          reference: str(body.reference, 'unique payment reference', 100),
          notes: String(body.notes || '').slice(0, 2000),
          status: 'Posted',
          created_by: user.id,
        };
        return transaction(party_id, async (db) => {
          await lockTreasury(db);
          await assertOpenPeriod(row.payment_date, db);
          const accounts = await rows('bank_accounts', db);
          const bank = accounts.find((item) => item.id === body.bank_account_id);
          if (row.method === 'Cash' && body.bank_account_id)
            fail('Cash payments do not use a bank account');
          if (row.method !== 'Cash' && (body.bank_account_id || accounts.length) && !bank)
            fail('Choose the bank account used for this payment');
          if (bank) {
            await treasury.assertBookOpen([bank.ledger_account_id], row.payment_date, db);
            row.bank_account_id = bank.id;
          }
          if (!(await rows('parties', db)).some((p) => p.id === party_id)) fail('Party not found');
          if (
            (await rows('payments', db)).some(
              (p) => p.reference.toLowerCase() === row.reference.toLowerCase(),
            )
          )
            fail('Payment reference already recorded', 409);
          await insert('payments', row, db);
          let linkedBill = null;
          if (body.bill_id) {
            linkedBill = (await rows('bills', db)).find((b) => b.id === body.bill_id);
            if (!linkedBill) fail('Bill not found');
            await allocate(db, row, linkedBill, value);
          }
          const moneyAccount = bank
              ? { account_id: bank.ledger_account_id }
              : { account: row.method === 'Cash' ? 'cash' : 'bank' },
            counterAccount = linkedBill
              ? row.direction === 'Paid'
                ? 'payables'
                : 'receivables'
              : row.direction === 'Paid'
                ? 'supplier_advances'
                : 'client_advances';
          await systemVoucher(
            db,
            user,
            'Payment',
            row.id,
            {
              project_id: row.project_id,
              party_id: row.party_id,
              voucher_no: 'AUTO-P-' + row.id,
              voucher_date: row.payment_date,
              description: row.direction + ' · ' + row.reference,
            },
            row.direction === 'Paid'
              ? [
                  { account: counterAccount, debit: value, credit: 0 },
                  { ...moneyAccount, debit: 0, credit: value },
                ]
              : [
                  { ...moneyAccount, debit: value, credit: 0 },
                  { account: counterAccount, debit: 0, credit: value },
                ],
          );
          await audit(db, user, 'record_payment', 'payments', row.id);
          return row;
        });
      }
      if (action === 'payments' && method === 'PATCH') {
        const found = (await rows('payments')).find((p) => p.id === id);
        if (!found || !allowed(found.project_id)) fail('Payment not found', 404);
        return transaction(found.party_id, async (db) => {
          await lockTreasury(db);
          const p = (await rows('payments', db)).find((p) => p.id === id);
          if (p.bank_account_id) {
            const voucher = (await rows('journal_vouchers', db)).find(
              (v) => v.source_type === 'Payment' && v.source_id === p.id && v.status === 'Posted',
            );
            if (voucher) await treasury.assertVoucherChange(voucher, true, db);
          }
          if (p.status !== 'Posted' || body.status !== 'Voided')
            fail('Invalid payment action', 409);
          const reason = str(body.reason, 'void reason', 500);
          await patch('payments', id, { status: 'Voided', void_reason: reason }, db);
          await voidSystemVoucher(db, user, 'Payment', p.id, reason);
          await audit(db, user, 'void_payment', 'payments', id);
          return { ok: true };
        });
      }
      if (action === 'allocations' && method === 'POST') {
        const payment = (await rows('payments')).find((p) => p.id === body.payment_id);
        if (!payment || !allowed(payment.project_id)) fail('Payment not found', 404);
        return transaction(payment.party_id, async (db) => {
          const p = (await rows('payments', db)).find((p) => p.id === payment.id),
            bill = (await rows('bills', db)).find((b) => b.id === body.bill_id);
          if (!bill || !allowed(bill.project_id)) fail('Bill not found', 404);
          const allocated = cents(body.amount),
            allocation = await allocate(db, p, bill, allocated);
          await systemVoucher(
            db,
            user,
            'Allocation',
            allocation.id,
            {
              project_id: p.project_id,
              party_id: p.party_id,
              voucher_no: 'AUTO-A-' + allocation.id,
              voucher_date: p.payment_date,
              description: 'Advance allocation to bill ' + bill.number,
            },
            p.direction === 'Paid'
              ? [
                  { account: 'payables', debit: allocated, credit: 0 },
                  { account: 'supplier_advances', debit: 0, credit: allocated },
                ]
              : [
                  { account: 'client_advances', debit: allocated, credit: 0 },
                  { account: 'receivables', debit: 0, credit: allocated },
                ],
          );
          await audit(db, user, 'allocate_payment', 'payments', p.id);
          return { ok: true };
        });
      }
      fail('Method not allowed', 405);
    },
  };
}
