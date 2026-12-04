CREATE TABLE ledger_accounts (
 id uuid PRIMARY KEY,
 code text NOT NULL,
 name text NOT NULL,
 type text NOT NULL CHECK(type IN ('Asset','Liability','Equity','Income','Expense')),
 system_key text,
 active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ledger_account_code ON ledger_accounts(lower(code));
CREATE UNIQUE INDEX ledger_account_system_key ON ledger_accounts(system_key) WHERE system_key IS NOT NULL;

INSERT INTO ledger_accounts(id,code,name,type,system_key) VALUES
 ('10000000-0000-4000-8000-000000000001','1000','Cash in hand','Asset','cash'),
 ('10000000-0000-4000-8000-000000000002','1010','Bank accounts','Asset','bank'),
 ('10000000-0000-4000-8000-000000000003','1100','Trade receivables','Asset','receivables'),
 ('10000000-0000-4000-8000-000000000004','1200','Input VAT credit','Asset','input_vat'),
 ('10000000-0000-4000-8000-000000000005','1300','Supplier advances','Asset','supplier_advances'),
 ('10000000-0000-4000-8000-000000000006','1500','Property, plant and equipment','Asset','fixed_assets'),
 ('20000000-0000-4000-8000-000000000001','2000','Trade payables','Liability','payables'),
 ('20000000-0000-4000-8000-000000000002','2100','Output VAT payable','Liability','output_vat'),
 ('20000000-0000-4000-8000-000000000003','2200','TDS payable','Liability','tds_payable'),
 ('20000000-0000-4000-8000-000000000004','2300','Client advances','Liability','client_advances'),
 ('30000000-0000-4000-8000-000000000001','3000','Opening balance and equity','Equity','equity'),
 ('40000000-0000-4000-8000-000000000001','4000','Construction revenue','Income','revenue'),
 ('50000000-0000-4000-8000-000000000001','5000','Project materials and services','Expense','project_cost'),
 ('50000000-0000-4000-8000-000000000002','5100','General and administrative expense','Expense','general_expense');

CREATE TABLE journal_vouchers (
 id uuid PRIMARY KEY,
 project_id uuid NOT NULL REFERENCES projects(id),
 voucher_no text NOT NULL,
 voucher_date date NOT NULL,
 description text NOT NULL,
 source_type text NOT NULL DEFAULT 'Manual',
 source_id uuid,
 status text NOT NULL DEFAULT 'Draft' CHECK(status IN ('Draft','Posted','Voided')),
 created_by uuid REFERENCES users(id),
 created_by_name text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 posted_by uuid REFERENCES users(id),
 posted_by_name text NOT NULL DEFAULT '',
 posted_at timestamptz,
 voided_by uuid REFERENCES users(id),
 voided_by_name text NOT NULL DEFAULT '',
 voided_at timestamptz,
 void_reason text NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX journal_voucher_number ON journal_vouchers(lower(voucher_no));
CREATE UNIQUE INDEX journal_source_once ON journal_vouchers(source_type,source_id) WHERE source_id IS NOT NULL AND status<>'Voided';
CREATE INDEX journal_voucher_period ON journal_vouchers(project_id,status,voucher_date);

CREATE TABLE journal_lines (
 id uuid PRIMARY KEY,
 voucher_id uuid NOT NULL REFERENCES journal_vouchers(id) ON DELETE CASCADE,
 account_id uuid NOT NULL REFERENCES ledger_accounts(id),
 party_id uuid REFERENCES parties(id),
 memo text NOT NULL DEFAULT '',
 debit numeric(18,2) NOT NULL DEFAULT 0 CHECK(debit>=0),
 credit numeric(18,2) NOT NULL DEFAULT 0 CHECK(credit>=0),
 CHECK((debit>0 AND credit=0) OR (credit>0 AND debit=0))
);
CREATE INDEX journal_lines_account ON journal_lines(account_id,voucher_id);
