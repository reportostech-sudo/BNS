CREATE TABLE accounting_periods (
 id uuid PRIMARY KEY,
 name text NOT NULL,
 period_from date NOT NULL,
 period_to date NOT NULL CHECK(period_to>=period_from),
 status text NOT NULL DEFAULT 'Open' CHECK(status IN ('Open','Closed')),
 closed_by uuid REFERENCES users(id),
 closed_by_name text NOT NULL DEFAULT '',
 closed_at timestamptz,
 close_note text NOT NULL DEFAULT '',
 created_by uuid REFERENCES users(id),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX accounting_period_dates ON accounting_periods(period_from,period_to);
CREATE INDEX accounting_period_status ON accounting_periods(status,period_from);

CREATE TABLE tds_entries (
 id uuid PRIMARY KEY,
 project_id uuid NOT NULL REFERENCES projects(id),
 party_id uuid NOT NULL REFERENCES parties(id),
 payment_id uuid REFERENCES payments(id),
 reference text NOT NULL,
 transaction_date date NOT NULL,
 category text NOT NULL,
 gross_amount numeric(18,2) NOT NULL CHECK(gross_amount>0),
 rate numeric(7,4) NOT NULL CHECK(rate>=0 AND rate<=100),
 tax_amount numeric(18,2) NOT NULL CHECK(tax_amount>=0),
 status text NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending','Deposited','Filed','Voided')),
 voucher_no text NOT NULL DEFAULT '',
 voucher_date date,
 submission_no text NOT NULL DEFAULT '',
 transaction_no text NOT NULL DEFAULT '',
 note text NOT NULL DEFAULT '',
 created_by uuid REFERENCES users(id),
 created_by_name text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_by uuid REFERENCES users(id),
 updated_by_name text NOT NULL DEFAULT '',
 updated_at timestamptz
);
CREATE UNIQUE INDEX tds_reference_unique ON tds_entries(lower(reference));
CREATE INDEX tds_period ON tds_entries(project_id,status,transaction_date);

CREATE TABLE bank_statement_lines (
 id uuid PRIMARY KEY,
 project_id uuid NOT NULL REFERENCES projects(id),
 account_name text NOT NULL,
 statement_date date NOT NULL,
 reference text NOT NULL,
 description text NOT NULL DEFAULT '',
 debit numeric(18,2) NOT NULL DEFAULT 0 CHECK(debit>=0),
 credit numeric(18,2) NOT NULL DEFAULT 0 CHECK(credit>=0),
 balance numeric(18,2),
 payment_id uuid REFERENCES payments(id),
 matched_by uuid REFERENCES users(id),
 matched_by_name text NOT NULL DEFAULT '',
 matched_at timestamptz,
 created_by uuid REFERENCES users(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK((debit>0 AND credit=0) OR (credit>0 AND debit=0))
);
CREATE UNIQUE INDEX bank_statement_reference ON bank_statement_lines(project_id,account_name,statement_date,lower(reference));
CREATE INDEX bank_statement_match ON bank_statement_lines(payment_id,statement_date);
