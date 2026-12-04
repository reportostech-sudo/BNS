INSERT INTO ledger_accounts(id,code,name,type,system_key) VALUES
 ('10000000-0000-4000-8000-000000000007','1510','Accumulated depreciation','Asset','accumulated_depreciation'),
 ('50000000-0000-4000-8000-000000000003','5200','Depreciation expense','Expense','depreciation_expense');

CREATE TABLE fixed_assets (
 id uuid PRIMARY KEY,
 project_id uuid NOT NULL REFERENCES projects(id),
 asset_code text NOT NULL,
 name text NOT NULL,
 category text NOT NULL,
 purchase_date date NOT NULL,
 cost numeric(18,2) NOT NULL CHECK(cost>0),
 residual_value numeric(18,2) NOT NULL DEFAULT 0 CHECK(residual_value>=0 AND residual_value<=cost),
 useful_life_months integer NOT NULL CHECK(useful_life_months>0),
 accumulated_depreciation numeric(18,2) NOT NULL DEFAULT 0 CHECK(accumulated_depreciation>=0),
 status text NOT NULL DEFAULT 'Active' CHECK(status IN ('Active','Disposed')),
 location text NOT NULL DEFAULT '',
 custodian text NOT NULL DEFAULT '',
 purchase_bill_id uuid REFERENCES bills(id),
 created_by uuid REFERENCES users(id),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX fixed_asset_code ON fixed_assets(lower(asset_code));
CREATE INDEX fixed_asset_project ON fixed_assets(project_id,status);

CREATE TABLE asset_depreciation (
 id uuid PRIMARY KEY,
 asset_id uuid NOT NULL REFERENCES fixed_assets(id),
 project_id uuid NOT NULL REFERENCES projects(id),
 depreciation_date date NOT NULL,
 amount numeric(18,2) NOT NULL CHECK(amount>0),
 journal_voucher_id uuid NOT NULL REFERENCES journal_vouchers(id),
 created_by uuid REFERENCES users(id),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX asset_depreciation_period ON asset_depreciation(asset_id,depreciation_date);

CREATE TABLE accounting_adjustments (
 id uuid PRIMARY KEY,
 project_id uuid NOT NULL REFERENCES projects(id),
 party_id uuid NOT NULL REFERENCES parties(id),
 original_bill_id uuid REFERENCES bills(id),
 adjustment_type text NOT NULL CHECK(adjustment_type IN ('Credit note','Debit note')),
 transaction_type text NOT NULL CHECK(transaction_type IN ('Purchase','Sale')),
 note_number text NOT NULL,
 note_date date NOT NULL,
 net_amount numeric(18,2) NOT NULL CHECK(net_amount>0),
 tax_amount numeric(18,2) NOT NULL DEFAULT 0 CHECK(tax_amount>=0),
 total_amount numeric(18,2) NOT NULL CHECK(total_amount>0),
 reason text NOT NULL,
 status text NOT NULL DEFAULT 'Draft' CHECK(status IN ('Draft','Posted','Voided')),
 created_by uuid REFERENCES users(id),
 created_by_name text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 posted_by uuid REFERENCES users(id),
 posted_by_name text NOT NULL DEFAULT '',
 posted_at timestamptz
);
CREATE UNIQUE INDEX accounting_adjustment_number ON accounting_adjustments(transaction_type,lower(note_number));
CREATE INDEX accounting_adjustment_period ON accounting_adjustments(project_id,status,note_date);
