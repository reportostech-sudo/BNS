import { canReviewSubmission } from './public/review-access.js';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import ExcelJS from 'exceljs';
import { can, hasCompanyAccountingScope } from './access.js';
import { readTaskFile, removeTaskFiles, saveTaskFiles } from './task-files.js';

export const treasuryTables = [
  'bank_accounts',
  'bank_reconciliations',
  'bank_reconciliation_events',
  'bank_statement_imports',
  'bank_match_allocations',
  'finance_instruments',
  'finance_instrument_revisions',
  'finance_documents',
];
export const instrumentDates = {
  Loan: ['next_payment_on', 'matures_on', 'renewal_on', 'covenant_due_on'],
  'Letter of credit': [
    'latest_shipment_on',
    'presentation_due_on',
    'expires_on',
    'settlement_due_on',
  ],
  'Bank guarantee': ['expires_on', 'claim_due_on', 'renewal_on', 'release_due_on'],
};

const dateValue = (value) =>
  value instanceof Date ? value.toISOString().slice(0, 10) : String(value || '').slice(0, 10);
const normalize = (value) => String(value ?? '').trim();
const minor = (value) => Math.round(Number(value || 0) * 100);
const money = (value) => (value / 100).toFixed(2);
const documentSummary = ({ attachment, ...doc }) => ({ ...doc, name: attachment.name });

export async function lockTreasury(db) {
  if (db) await db.query('SELECT pg_advisory_xact_lock(729496)');
}

export function createTreasury({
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
}) {
  function accountNumber(value) {
    const raw = str(value, 'full account number', 64);
    const digits = raw.replace(/[ -]/g, '');
    if (!/^\d{5,34}$/.test(digits)) fail('Enter a full account number with 5 to 34 digits');
    return digits;
  }
  const maskedBank = ({ account_number, ...row }) => row;
  const optionalDate = (value, label) => (value ? day(value, label) : null);
  const signed = (value, label) =>
    normalize(value).startsWith('-')
      ? -cents(normalize(value).slice(1), label)
      : cents(normalize(value), label);
  const bankFor = async (id, db) => {
    const bank = (await rows('bank_accounts', db)).find((row) => row.id === id);
    if (!bank) fail('Choose a registered bank account');
    return bank;
  };
  const approvedOn = (sessions, account, date) =>
    sessions.some(
      (r) =>
        r.bank_account_id === account &&
        r.reviewed_at &&
        !r.reopened_at &&
        date >= dateValue(r.period_from) &&
        date <= dateValue(r.period_to),
    );
  function editableStatement(sessions, account, date) {
    if (approvedOn(sessions, account, date))
      fail('Reopen the bank reconciliation before changing this statement period', 409);
  }
  function statementRow(input, bank, user) {
    const statement_date = day(normalize(input.statement_date), 'statement date');
    const debit = cents(normalize(input.debit) || '0', 'money out');
    const credit = cents(normalize(input.credit) || '0', 'money in');
    if (debit > 0 === credit > 0) fail('Enter either money out or money in');
    return {
      id: randomUUID(),
      project_id: null,
      bank_account_id: bank.id,
      account_name: bank.nickname,
      statement_date,
      reference: str(normalize(input.reference), 'bank reference', 150),
      description: normalize(input.description).slice(0, 500),
      debit: money(debit),
      credit: money(credit),
      balance: normalize(input.balance) ? money(signed(input.balance, 'statement balance')) : null,
      created_by: user.id,
    };
  }
  async function statementRows(body) {
    if (!body.file || typeof body.file.data !== 'string' || body.file.data.length > 700000)
      fail('Choose a CSV or Excel statement under 500 KB');
    const bytes = Buffer.from(body.file.data, 'base64');
    if (!bytes.length || bytes.length > 500000)
      fail('Choose a CSV or Excel statement under 500 KB');
    const workbook = new ExcelJS.Workbook();
    let sheet;
    try {
      if (/\.xlsx$/i.test(body.file.name)) {
        await workbook.xlsx.load(bytes);
        sheet = workbook.worksheets[0];
      } else if (/\.csv$/i.test(body.file.name)) {
        sheet = await workbook.csv.read(Readable.from([bytes]), { map: (v) => v });
      } else fail('Choose a CSV or XLSX file');
    } catch {
      fail('Could not read the statement as CSV or XLSX');
    }
    if (!sheet || sheet.rowCount > 1001 || sheet.columnCount > 60)
      fail('Use a statement with up to 1,000 transactions and 60 columns');
    const required = ['statement_date', 'reference', 'debit', 'credit'];
    const fields = [...required, 'description', 'balance'];
    const headings = sheet.getRow(1).values.map((value) =>
      normalize(value)
        .replace(/^\uFEFF/, '')
        .toLowerCase(),
    );
    const columns = Object.fromEntries(
      fields.map((field) => [
        field,
        headings.indexOf(normalize(body.columns?.[field] || field).toLowerCase()),
      ]),
    );
    if (required.some((field) => columns[field] < 1))
      fail('Map statement date, bank reference, money out and money in to the file headers');
    const entries = [];
    sheet.eachRow((row, index) => {
      if (index === 1) return;
      entries.push(
        Object.fromEntries(
          fields.map((field) => {
            const value = columns[field] > 0 ? row.getCell(columns[field]).value : null;
            return [
              field,
              value instanceof Date ? dateValue(value) : (value?.result ?? value ?? ''),
            ];
          }),
        ),
      );
    });
    if (!entries.length) fail('The statement has no transactions');
    return entries;
  }
  const statementKey = (line) =>
    dateValue(line.statement_date) + ':' + line.reference.toLowerCase();
  const movement = (line) => minor(line.credit) - minor(line.debit);
  async function postedBankLines(bank, db) {
    const vouchers = new Map(
      (await rows('journal_vouchers', db))
        .filter((v) => v.status === 'Posted')
        .map((v) => [v.id, v]),
    );
    return (await rows('journal_lines', db))
      .filter((line) => line.account_id === bank.ledger_account_id && vouchers.has(line.voucher_id))
      .map((line) => ({ ...line, voucher: vouchers.get(line.voucher_id) }));
  }
  async function activeMatches(db) {
    return (await rows('bank_match_allocations', db)).filter((row) => !row.removed_at);
  }
  function matchTotals(matches, key) {
    const totals = new Map();
    for (const match of matches)
      totals.set(match[key], (totals.get(match[key]) || 0) + minor(match.amount));
    return totals;
  }
  async function reconciliationValues(bank, from, to, opening, closing, db) {
    if (to < from) fail('The reconciliation end date must be on or after its start date');
    const allLines = (await rows('bank_statement_lines', db)).filter(
      (line) => line.bank_account_id === bank.id,
    );
    const lines = allLines.filter((line) => dateValue(line.statement_date) <= to);
    const previous = (await rows('bank_reconciliations', db))
      .filter(
        (session) =>
          session.bank_account_id === bank.id &&
          !session.reopened_at &&
          dateValue(session.period_to) < from,
      )
      .sort((a, b) => dateValue(a.period_to).localeCompare(dateValue(b.period_to)));
    const cutover = previous.length ? dateValue(previous[0].period_from) : from;
    const preceding = previous.at(-1);
    if (preceding) {
      const next = new Date(dateValue(preceding.period_to) + 'T00:00:00Z');
      next.setUTCDate(next.getUTCDate() + 1);
      if (
        !preceding.reviewed_at ||
        from !== dateValue(next) ||
        opening !== minor(preceding.statement_closing)
      )
        fail(
          'Continue from the last approved reconciliation using its closing balance and next date',
          409,
        );
    }
    const lineIds = new Set(lines.map((line) => line.id));
    const matches = (await activeMatches(db)).filter((match) =>
      lineIds.has(match.statement_line_id),
    );
    const matchedStatement = matchTotals(matches, 'statement_line_id');
    const matchedBook = matchTotals(matches, 'journal_line_id');
    const periodLines = lines.filter((line) => dateValue(line.statement_date) >= from);
    if (
      periodLines.some((line) => (matchedStatement.get(line.id) || 0) !== Math.abs(movement(line)))
    )
      fail('Match all statement transactions in the period before submitting', 409);
    if (opening + periodLines.reduce((sum, line) => sum + movement(line), 0) !== closing)
      fail('Opening balance plus statement activity must equal the closing balance', 409);
    const ledger = await postedBankLines(bank, db);
    if (
      ledger.some((line) => matchedBook.has(line.id) && dateValue(line.voucher.voucher_date) > to)
    )
      fail('A statement line is matched to a book entry dated after this closing date', 409);
    const book = ledger.filter((line) => dateValue(line.voucher.voucher_date) <= to);
    const bookClosing = book.reduce((sum, line) => sum - movement(line), 0);
    const outstanding = book
      .filter((line) => dateValue(line.voucher.voucher_date) >= cutover)
      .reduce((sum, line) => {
        const change = -movement(line);
        return sum + change - Math.sign(change) * (matchedBook.get(line.id) || 0);
      }, 0);
    if (closing + outstanding !== bookClosing)
      fail(
        'The statement closing balance plus outstanding book transactions must equal the ledger closing balance',
        409,
      );
    return { book_closing: money(bookClosing), outstanding: money(outstanding) };
  }
  async function reconciliationEvent(snapshot, action, user, db) {
    await insert(
      'bank_reconciliation_events',
      {
        id: randomUUID(),
        reconciliation_id: snapshot.id,
        action,
        snapshot,
        created_by: user.id,
      },
      db,
    );
    await audit(
      db,
      user,
      action.toLowerCase() + '_bank_reconciliation',
      'bank_reconciliations',
      snapshot.id,
    );
  }
  function instrumentBody(body) {
    const kind = body.kind;
    if (!Object.hasOwn(instrumentDates, kind)) fail('Choose a finance instrument type');
    const currency = normalize(body.currency || 'NPR').toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) fail('Enter a three-letter currency code');
    const face = cents(body.face_amount, 'facility or instrument amount');
    if (!face) fail('Enter a positive facility or instrument amount');
    const issued_on = day(body.issued_on, 'issue or facility start date');
    const status = body.status || 'Active';
    if (!['Active', 'Closed', 'Cancelled'].includes(status)) fail('Choose a valid status');
    const terms = Object.fromEntries(
      instrumentDates[kind].map((key) => [key, optionalDate(body[key], key.replaceAll('_', ' '))]),
    );
    terms.rule_set = normalize(body.rule_set).slice(0, 100);
    terms.expiry_event = normalize(body.expiry_event).slice(0, 500);
    if (
      status === 'Active' &&
      !instrumentDates[kind].some((key) => terms[key]) &&
      !terms.expiry_event
    )
      fail('Enter at least one deadline or an expiry event');
    return {
      bank_name: str(body.bank_name, 'bank name', 150),
      reference: str(body.reference, 'instrument reference', 150),
      kind,
      purpose: str(body.purpose, 'facility or instrument purpose', 200),
      counterparty: normalize(body.counterparty).slice(0, 150),
      currency,
      face_amount: money(face),
      owner: str(body.owner, 'responsible person', 150),
      issued_on,
      status,
      terms,
      note: normalize(body.note).slice(0, 2000),
    };
  }

  async function assertBookOpen(ledgerIds, date, db) {
    const sessions = await rows('bank_reconciliations', db);
    const banks = (await rows('bank_accounts', db)).filter((bank) =>
      ledgerIds.includes(bank.ledger_account_id),
    );
    if (
      banks.some((bank) =>
        sessions.some(
          (session) =>
            session.bank_account_id === bank.id &&
            session.reviewed_at &&
            !session.reopened_at &&
            date <= dateValue(session.period_to),
        ),
      )
    )
      fail('Reopen the affected bank reconciliation before changing its book balance', 409);
  }
  return {
    assertBookOpen,
    async assertVoucherChange(voucher, voiding, db) {
      const lines = (await rows('journal_lines', db)).filter(
        (line) => line.voucher_id === voucher.id,
      );
      await assertBookOpen(
        lines.map((line) => line.account_id),
        dateValue(voucher.voucher_date),
        db,
      );
      if (voiding) {
        const ids = new Set(lines.map((line) => line.id));
        if ((await activeMatches(db)).some((match) => ids.has(match.journal_line_id)))
          fail('Unmatch this entry from the bank statement before voiding it', 409);
      }
    },
    async deadlines(user, allowed, today) {
      if (!can(user, 'view:commerce') || !can(user, 'manage:finance_instruments')) return [];
      const instruments = (await rows('finance_instruments')).filter(
        (row) =>
          row.status === 'Active' &&
          (row.project_id === null ? hasCompanyAccountingScope(user) : allowed(row.project_id)),
      );
      const ids = new Set(instruments.map((row) => row.id));
      const latest = new Map();
      for (const doc of await rows('finance_documents')) {
        if (!ids.has(doc.instrument_id)) continue;
        const key = doc.instrument_id + ':' + doc.title.toLowerCase();
        if (!latest.has(key) || latest.get(key).revision < doc.revision) latest.set(key, doc);
      }
      const deadlineLabels = {
        next_payment_on: 'Loan installment',
        matures_on: 'Loan maturity',
        renewal_on: 'Facility or guarantee renewal',
        covenant_due_on: 'Covenant review',
        latest_shipment_on: 'Latest shipment',
        presentation_due_on: 'LC presentation',
        expires_on: 'Instrument expiry',
        settlement_due_on: 'LC settlement',
        claim_due_on: 'Guarantee claim',
        release_due_on: 'Guarantee release',
      };
      return instruments.flatMap((row) => {
        const dates = instrumentDates[row.kind].map((key) => ({
          key,
          label: deadlineLabels[key],
          due: row.terms[key],
        }));
        for (const doc of latest.values())
          if (doc.instrument_id === row.id)
            dates.push({
              key: doc.id,
              label: doc.title + ' expiry',
              due: dateValue(doc.expires_on),
            });
        return dates
          .filter((item) => item.due)
          .flatMap(({ key, label, due }) => {
            const days = (Date.parse(due) - Date.parse(today)) / 86400000;
            if (days > 60) return [];
            const band = days < 0 ? 'overdue' : [0, 1, 7, 15, 30, 60].find((n) => days <= n);
            return [
              {
                ...row,
                id: [row.id, key, due, band].join(':'),
                due,
                label: label + (days < 0 ? ' overdue' : days === 0 ? ' today' : ' due soon'),
              },
            ];
          });
      });
    },
    async data(user, allowed) {
      const company = hasCompanyAccountingScope(user) && can(user, 'reconcile:bank');
      const instruments = can(user, 'manage:finance_instruments')
        ? (await rows('finance_instruments')).filter((row) => allowed(row.project_id))
        : [];
      const ids = new Set(instruments.map((row) => row.id));
      return {
        bank_accounts: (await rows('bank_accounts')).map(maskedBank),
        bank_reconciliations: company ? await rows('bank_reconciliations') : [],
        bank_match_allocations: company ? await activeMatches() : [],
        bank_statement_imports: company ? await statementImports() : [],
        finance_instruments: instruments,
        finance_instrument_revisions: (await rows('finance_instrument_revisions')).filter((row) =>
          ids.has(row.instrument_id),
        ),
        finance_documents: (await rows('finance_documents'))
          .filter((doc) => ids.has(doc.instrument_id))
          .map(documentSummary),
      };
    },
    async bankFile(id, user) {
      if (
        !hasCompanyAccountingScope(user) ||
        !can(user, 'view:commerce') ||
        !can(user, 'reconcile:bank')
      )
        fail('Bank statement access denied', 403);
      const record = await statementImport(id);
      if (!record) fail('Original bank statement not found', 404);
      await transaction(null, (db) =>
        audit(db, user, 'download_bank_statement', 'bank_statement_imports', id),
      );
      return {
        meta: { name: record.filename, type: 'application/octet-stream' },
        bytes: Buffer.from(record.file_data, 'base64'),
      };
    },
    async file(id, user, allowed) {
      if (!can(user, 'view:commerce') || !can(user, 'manage:finance_instruments'))
        fail('Accounts access denied', 403);
      const doc = (await rows('finance_documents')).find((row) => row.id === id);
      const instrument =
        doc && (await rows('finance_instruments')).find((row) => row.id === doc.instrument_id);
      if (
        !instrument ||
        !(instrument.project_id === null
          ? hasCompanyAccountingScope(user)
          : allowed(instrument.project_id))
      )
        fail('Finance document not found', 404);
      const bytes = await readTaskFile(doc.attachment);
      await transaction(null, (db) =>
        audit(db, user, 'download_finance_document', 'finance_documents', id),
      );
      return { meta: doc.attachment, bytes };
    },
    async handle({ action, id, method, body, user, allowed, projectId }) {
      const accountNumberRequest = action === 'bank-accounts' && Boolean(id);
      if (!['POST', 'PATCH'].includes(method) && !(accountNumberRequest && method === 'GET'))
        fail('Method not allowed', 405);
      const banking = action.startsWith('bank-');
      const permission = banking ? 'reconcile:bank' : 'manage:finance_instruments';
      if (!can(user, permission) || (banking && !hasCompanyAccountingScope(user)))
        fail('Treasury access denied', 403);
      if (accountNumberRequest && method === 'GET') {
        return transaction(null, async (db) => {
          const bank = await bankFor(id, db);
          await audit(db, user, 'view_bank_account_number', 'bank_accounts', id);
          return { account_number: bank.account_number ?? null };
        });
      }
      const instrumentProject =
        action === 'finance-instruments' && method === 'POST' ? await projectId() : null;
      const imported =
        action === 'bank-import' && method === 'POST' ? await statementRows(body) : null;
      const createdFiles = [];
      try {
        return await transaction(null, async (db) => {
          await lockTreasury(db);
          if (accountNumberRequest && method === 'PATCH') {
            const bank = await bankFor(id, db);
            const account_number = accountNumber(body.account_number);
            const changes = { account_number, last_four: account_number.slice(-4) };
            if (bank.account_number !== account_number) {
              await patch('bank_accounts', id, changes, db);
              await audit(db, user, 'update_bank_account_number', 'bank_accounts', id);
            }
            return maskedBank({ ...bank, ...changes });
          }
          if (action === 'bank-accounts' && method === 'POST') {
            const account_number =
              body.account_number == null ? null : accountNumber(body.account_number);
            const last_four =
              account_number?.slice(-4) ?? str(body.last_four, 'last four account digits', 4);
            if (!/^\d{4}$/.test(last_four)) fail('Enter exactly four account digits');
            const row = {
              id: randomUUID(),
              bank_name: str(body.bank_name, 'bank name', 150),
              branch: normalize(body.branch).slice(0, 100),
              nickname: str(body.nickname, 'account nickname', 100),
              last_four,
              account_number,
              ledger_account_id: normalize(body.ledger_account_id) || null,
              created_by: user.id,
            };
            const accounts = await rows('bank_accounts', db);
            if (
              accounts.some(
                (account) => account.nickname.toLowerCase() === row.nickname.toLowerCase(),
              )
            )
              fail('The bank account nickname is already in use', 409);
            const ledgers = await rows('ledger_accounts', db);
            if (row.ledger_account_id) {
              const ledger = ledgers.find((item) => item.id === row.ledger_account_id);
              if (!ledger?.active || ledger.type !== 'Asset' || ledger.system_key)
                fail('Choose an active dedicated asset ledger from the chart of accounts');
              if (accounts.some((account) => account.ledger_account_id === ledger.id))
                fail('This ledger already belongs to a bank account', 409);
            } else {
              if (!can(user, 'create:journals'))
                fail('Choose an existing ledger or ask a user with journal setup access', 403);
              const codes = new Set(ledgers.map((ledger) => ledger.code.toLowerCase()));
              const prefix = 'BANK-';
              let next = 1;
              while (codes.has(prefix.toLowerCase() + next)) next++;
              const ledger = {
                id: randomUUID(),
                code: prefix + next,
                name: (row.bank_name + ' · ' + row.nickname).slice(0, 150),
                type: 'Asset',
                system_key: null,
                active: true,
              };
              await insert('ledger_accounts', ledger, db);
              await audit(db, user, 'create_ledger_account', 'ledger_accounts', ledger.id);
              row.ledger_account_id = ledger.id;
            }
            await insert('bank_accounts', row, db);
            await audit(db, user, 'create_bank_account', 'bank_accounts', row.id);
            return maskedBank(row);
          }
          if ((action === 'bank-import' || action === 'bank-transactions') && method === 'POST') {
            const bank = await bankFor(body.bank_account_id, db);
            const existing = new Map(
              (await rows('bank_statement_lines', db))
                .filter((line) => line.bank_account_id === bank.id)
                .map((line) => [statementKey(line), line]),
            );
            const sessions = await rows('bank_reconciliations', db);
            const records = [];
            let duplicates = 0;
            for (const input of imported || [body]) {
              const line = statementRow(input, bank, user);
              const key = statementKey(line);
              const previous = existing.get(key);
              if (previous) {
                if (
                  movement(previous) !== movement(line) ||
                  (previous.balance != null &&
                    line.balance != null &&
                    minor(previous.balance) !== minor(line.balance))
                )
                  fail('Conflicting statement transaction for ' + line.reference, 409);
                duplicates++;
                continue;
              }
              editableStatement(sessions, bank.id, line.statement_date);
              records.push(line);
              existing.set(key, line);
            }
            if (body.preview === true && imported) return { records, duplicates };
            let statementId;
            if (imported && records.length) {
              const dates = imported.map((line) => normalize(line.statement_date)).sort();
              statementId = randomUUID();
              await insert(
                'bank_statement_imports',
                {
                  id: statementId,
                  bank_account_id: bank.id,
                  filename: normalize(body.file.name)
                    .replace(/[\r\n]/g, '')
                    .slice(0, 160),
                  file_data: body.file.data,
                  period_from: dates[0],
                  period_to: dates.at(-1),
                  transaction_count: records.length,
                  created_by: user.id,
                },
                db,
              );
              await audit(db, user, 'import_bank_statement', 'bank_statement_imports', statementId);
            }
            for (const line of records) {
              if (statementId) line.statement_import_id = statementId;
              await insert('bank_statement_lines', line, db);
              await audit(db, user, 'record_bank_transaction', 'bank_statement_lines', line.id);
            }
            return { inserted: records.length, duplicates };
          }
          if (action === 'bank-transactions' && method === 'PATCH') {
            const lines = await rows('bank_statement_lines', db);
            const line = lines.find((item) => item.id === id && item.bank_account_id);
            if (!line) fail('Bank transaction not found', 404);
            editableStatement(
              await rows('bank_reconciliations', db),
              line.bank_account_id,
              dateValue(line.statement_date),
            );
            const active = await activeMatches(db);
            const alreadyMatched = active.filter((match) => match.statement_line_id === id);
            if (body.unmatch === true) {
              for (const match of alreadyMatched)
                await patch(
                  'bank_match_allocations',
                  match.id,
                  {
                    removed_at: new Date().toISOString(),
                    removed_by: user.id,
                  },
                  db,
                );
              await patch(
                'bank_statement_lines',
                id,
                { matched_at: null, matched_by: null, matched_by_name: '' },
                db,
              );
              await audit(db, user, 'unmatch_bank_transaction', 'bank_statement_lines', id);
              return { ok: true };
            }
            const bank = await bankFor(line.bank_account_id, db);
            const ledger = new Map(
              (await postedBankLines(bank, db)).map((entry) => [entry.id, entry]),
            );
            const totals = matchTotals(active, 'journal_line_id');
            const expected = Math.abs(movement(line));
            const remaining =
              expected - alreadyMatched.reduce((sum, match) => sum + minor(match.amount), 0);
            const proposed = body.allocations;
            if (!Array.isArray(proposed) || !proposed.length || proposed.length > 50)
              fail('Choose 1 to 50 book entries to allocate');
            const selected = new Set(alreadyMatched.map((match) => match.journal_line_id));
            const allocations = proposed.map((item) => {
              const candidate = ledger.get(item?.journal_line_id);
              const value = cents(item?.amount, 'match amount');
              if (!candidate || Math.sign(movement(candidate)) !== -Math.sign(movement(line)))
                fail('Choose posted entries from this account with the same direction');
              if (!value || value > Math.abs(movement(candidate)) - (totals.get(candidate.id) || 0))
                fail('The allocation exceeds the available amount on the book entry', 409);
              if (selected.has(candidate.id))
                fail('This book entry is already allocated to the statement transaction', 409);
              selected.add(candidate.id);
              return {
                id: randomUUID(),
                statement_line_id: id,
                journal_line_id: candidate.id,
                amount: money(value),
                created_by: user.id,
              };
            });
            if (allocations.reduce((sum, match) => sum + minor(match.amount), 0) > remaining)
              fail('Allocations exceed the unmatched statement amount', 409);
            for (const match of allocations) await insert('bank_match_allocations', match, db);
            await patch(
              'bank_statement_lines',
              id,
              {
                matched_by: user.id,
                matched_by_name: user.name,
                matched_at: new Date().toISOString(),
              },
              db,
            );
            await audit(db, user, 'match_bank_transaction', 'bank_statement_lines', id);
            return { ok: true };
          }
          if (action === 'bank-reconciliations') {
            const sessions = await rows('bank_reconciliations', db);
            const prior = id && sessions.find((row) => row.id === id);
            if (method === 'PATCH' && !prior) fail('Reconciliation not found', 404);
            const bank = await bankFor(prior?.bank_account_id || body.bank_account_id, db);
            const from = prior
              ? dateValue(prior.period_from)
              : day(body.period_from, 'period start');
            const to = prior ? dateValue(prior.period_to) : day(body.period_to, 'period end');
            if (method === 'PATCH' && body.action === 'reopen') {
              if (
                sessions.some(
                  (row) =>
                    row.bank_account_id === bank.id &&
                    !row.reopened_at &&
                    dateValue(row.period_to) > to,
                )
              )
                fail('Reopen later reconciliations first', 409);
              if (prior.reopened_at) fail('This reconciliation is already open', 409);
              const reason = str(body.reason, 'reason for reopening', 500);
              const reopen = { reopened_at: new Date().toISOString() };
              await patch('bank_reconciliations', id, reopen, db);
              await reconciliationEvent(
                { ...prior, ...reopen, reopen_reason: reason },
                'Reopen',
                user,
                db,
              );
              return { ok: true };
            }
            if (method === 'PATCH' && body.action === 'approve') {
              if (
                prior.reopened_at ||
                prior.reviewed_at ||
                !canReviewSubmission(user, prior.created_by)
              )
                fail('An independent reviewer must approve a submitted reconciliation', 409);
              const values = await reconciliationValues(
                bank,
                from,
                to,
                minor(prior.statement_opening),
                minor(prior.statement_closing),
                db,
              );
              if (
                values.book_closing !== prior.book_closing ||
                values.outstanding !== prior.outstanding
              )
                fail('Reopen and resubmit because the book balance changed', 409);
              const review = { reviewed_by: user.id, reviewed_at: new Date().toISOString() };
              await patch('bank_reconciliations', id, review, db);
              await reconciliationEvent({ ...prior, ...review }, 'Approve', user, db);
              return { ok: true };
            }
            if (method !== 'POST') fail('Choose a reconciliation action');
            const existing = sessions.find(
              (row) =>
                row.bank_account_id === bank.id &&
                dateValue(row.period_from) === from &&
                dateValue(row.period_to) === to,
            );
            if (
              sessions.some(
                (row) =>
                  row.bank_account_id === bank.id &&
                  !row.reopened_at &&
                  dateValue(row.period_to) >= from,
              )
            )
              fail(
                'Use a new period after the last reconciliation or reopen the existing period',
                409,
              );
            const opening = signed(body.statement_opening, 'statement opening balance');
            const closing = signed(body.statement_closing, 'statement closing balance');
            const balances = await reconciliationValues(bank, from, to, opening, closing, db);
            const note = normalize(body.note).slice(0, 2000);
            const changes = {
              statement_opening: money(opening),
              statement_closing: money(closing),
              ...balances,
              note,
              created_by: user.id,
              reviewed_at: null,
              reviewed_by: null,
              reopened_at: null,
            };
            const row = {
              id: existing?.id || randomUUID(),
              bank_account_id: bank.id,
              period_from: from,
              period_to: to,
              ...changes,
            };
            if (existing) await patch('bank_reconciliations', existing.id, changes, db);
            else await insert('bank_reconciliations', row, db);
            await reconciliationEvent(row, 'Submit', user, db);
            return row;
          }
          if (action === 'finance-instruments' && ['POST', 'PATCH'].includes(method)) {
            const all = await rows('finance_instruments', db);
            const prior = id && all.find((row) => row.id === id && allowed(row.project_id));
            if (method === 'PATCH' && !prior) fail('Finance instrument not found', 404);
            if (prior && Number(body.revision) !== prior.revision)
              fail('Instrument changed. Refresh and retry.', 409);
            const changes = instrumentBody(body);
            if (prior && changes.kind !== prior.kind) fail('Instrument type cannot be changed');
            if (
              all.some(
                (row) =>
                  row.id !== id &&
                  row.kind === changes.kind &&
                  row.bank_name.toLowerCase() === changes.bank_name.toLowerCase() &&
                  row.reference.toLowerCase() === changes.reference.toLowerCase(),
              )
            )
              fail('This bank instrument reference is already registered', 409);
            const row = {
              id: prior?.id || randomUUID(),
              project_id: prior ? prior.project_id : instrumentProject,
              ...changes,
              revision: (prior?.revision || 0) + 1,
              created_by: prior?.created_by || user.id,
            };
            if (prior)
              await patch('finance_instruments', id, { ...changes, revision: row.revision }, db);
            else await insert('finance_instruments', row, db);
            await insert(
              'finance_instrument_revisions',
              {
                id: randomUUID(),
                instrument_id: row.id,
                revision: row.revision,
                snapshot: row,
                created_by: user.id,
              },
              db,
            );
            await audit(
              db,
              user,
              prior ? 'revise_finance_instrument' : 'register_finance_instrument',
              'finance_instruments',
              row.id,
            );
            return row;
          }
          if (action === 'finance-documents' && method === 'POST') {
            const instrument = (await rows('finance_instruments', db)).find(
              (row) => row.id === body.instrument_id && allowed(row.project_id),
            );
            if (!instrument) fail('Finance instrument not found', 404);
            const title = str(body.title, 'document title', 150);
            const prior = (await rows('finance_documents', db)).filter(
              (row) =>
                row.instrument_id === instrument.id &&
                row.title.toLowerCase() === title.toLowerCase(),
            );
            const expires_on = optionalDate(body.expires_on, 'document expiry');
            const [attachment] = await saveTaskFiles(body.file ? [body.file] : [], createdFiles);
            if (!attachment) fail('Choose a supporting document');
            const row = {
              id: randomUUID(),
              instrument_id: instrument.id,
              title,
              revision: Math.max(0, ...prior.map((doc) => doc.revision)) + 1,
              expires_on,
              original_location: normalize(body.original_location).slice(0, 200),
              attachment,
              created_by: user.id,
            };
            await insert('finance_documents', row, db);
            await audit(db, user, 'attach_finance_document', 'finance_documents', row.id);
            return documentSummary(row);
          }
          fail('Treasury route not found', 404);
        });
      } catch (error) {
        await removeTaskFiles(createdFiles);
        throw error;
      }
    },
  };
}
