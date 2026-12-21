CREATE TABLE bank_accounts (
  id uuid PRIMARY KEY,
  bank_name text NOT NULL,
  branch text NOT NULL DEFAULT '',
  nickname text NOT NULL,
  last_four text NOT NULL CHECK (last_four ~ '^[0-9]{4}$'),
  ledger_account_id uuid NOT NULL UNIQUE REFERENCES ledger_accounts(id),
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX bank_account_nickname ON bank_accounts(lower(nickname));

CREATE TABLE bank_statement_imports (
  id uuid PRIMARY KEY,
  bank_account_id uuid NOT NULL REFERENCES bank_accounts(id),
  filename text NOT NULL,
  file_data text NOT NULL,
  period_from date NOT NULL,
  period_to date NOT NULL,
  transaction_count integer NOT NULL CHECK (transaction_count > 0),
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE payments ADD COLUMN bank_account_id uuid REFERENCES bank_accounts(id);
ALTER TABLE payments ADD CONSTRAINT cash_without_bank_account
  CHECK (method <> 'Cash' OR bank_account_id IS NULL);
ALTER TABLE bank_statement_lines
  ADD COLUMN bank_account_id uuid REFERENCES bank_accounts(id),
  ADD COLUMN statement_import_id uuid REFERENCES bank_statement_imports(id),
  ADD CONSTRAINT named_statement_separate_from_legacy CHECK (bank_account_id IS NULL OR payment_id IS NULL);
CREATE UNIQUE INDEX named_bank_statement_reference
  ON bank_statement_lines(bank_account_id, statement_date, lower(reference))
  WHERE bank_account_id IS NOT NULL;
CREATE TABLE bank_match_allocations (
  id uuid PRIMARY KEY,
  statement_line_id uuid NOT NULL REFERENCES bank_statement_lines(id),
  journal_line_id uuid NOT NULL REFERENCES journal_lines(id),
  amount numeric(18,2) NOT NULL CHECK (amount > 0),
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  removed_at timestamptz,
  removed_by uuid REFERENCES users(id)
);
CREATE UNIQUE INDEX active_bank_match_pair
  ON bank_match_allocations(statement_line_id, journal_line_id) WHERE removed_at IS NULL;
CREATE INDEX active_bank_match_journal
  ON bank_match_allocations(journal_line_id) WHERE removed_at IS NULL;

CREATE TABLE bank_reconciliations (
  id uuid PRIMARY KEY,
  bank_account_id uuid NOT NULL REFERENCES bank_accounts(id),
  period_from date NOT NULL,
  period_to date NOT NULL CHECK (period_to >= period_from),
  statement_opening numeric(18,2) NOT NULL,
  statement_closing numeric(18,2) NOT NULL,
  book_closing numeric(18,2) NOT NULL,
  outstanding numeric(18,2) NOT NULL,
  note text NOT NULL DEFAULT '',
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_by uuid REFERENCES users(id),
  reviewed_at timestamptz,
  reopened_at timestamptz,
  UNIQUE (bank_account_id, period_from, period_to)
);

CREATE TABLE bank_reconciliation_events (
  id uuid PRIMARY KEY,
  reconciliation_id uuid NOT NULL REFERENCES bank_reconciliations(id),
  action text NOT NULL CHECK (action IN ('Submit', 'Approve', 'Reopen')),
  snapshot jsonb NOT NULL,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE finance_instruments (
  id uuid PRIMARY KEY,
  project_id uuid REFERENCES projects(id),
  bank_name text NOT NULL,
  reference text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('Loan', 'Letter of credit', 'Bank guarantee')),
  purpose text NOT NULL,
  counterparty text NOT NULL DEFAULT '',
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  face_amount numeric(18,2) NOT NULL CHECK (face_amount > 0),
  owner text NOT NULL,
  issued_on date NOT NULL,
  status text NOT NULL CHECK (status IN ('Active', 'Closed', 'Cancelled')),
  terms jsonb NOT NULL,
  note text NOT NULL DEFAULT '',
  revision integer NOT NULL DEFAULT 1,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX finance_instrument_reference
  ON finance_instruments(lower(bank_name), kind, lower(reference));

CREATE TABLE finance_instrument_revisions (
  id uuid PRIMARY KEY,
  instrument_id uuid NOT NULL REFERENCES finance_instruments(id),
  revision integer NOT NULL,
  snapshot jsonb NOT NULL,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (instrument_id, revision)
);

CREATE TABLE finance_documents (
  id uuid PRIMARY KEY,
  instrument_id uuid NOT NULL REFERENCES finance_instruments(id),
  title text NOT NULL,
  revision integer NOT NULL,
  expires_on date,
  original_location text NOT NULL DEFAULT '',
  attachment jsonb NOT NULL,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX finance_document_revision
  ON finance_documents(instrument_id, lower(title), revision);
