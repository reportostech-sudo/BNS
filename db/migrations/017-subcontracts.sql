CREATE TABLE IF NOT EXISTS subcontract_orders (
 id uuid PRIMARY KEY, project_id uuid NOT NULL REFERENCES projects(id), subcontractor_name text NOT NULL,
 subcontractor_pan text NOT NULL DEFAULT '', work_order_no text NOT NULL, scope text NOT NULL, start_date date NOT NULL, end_date date NOT NULL,
 contract_value numeric(18,2) NOT NULL CHECK(contract_value > 0),
 retention_rate numeric(8,3) NOT NULL DEFAULT 0 CHECK(retention_rate BETWEEN 0 AND 100),
 advance_amount numeric(18,2) NOT NULL DEFAULT 0 CHECK(advance_amount >= 0),
 status text NOT NULL CHECK(status IN ('Active','Closed','Cancelled')),
 created_by uuid REFERENCES users(id), created_by_name text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS subcontract_order_number ON subcontract_orders(project_id,lower(work_order_no));

CREATE TABLE IF NOT EXISTS subcontract_claims (
 id uuid PRIMARY KEY, project_id uuid NOT NULL REFERENCES projects(id), subcontract_order_id uuid NOT NULL REFERENCES subcontract_orders(id),
 claim_no text NOT NULL, period_end date NOT NULL, work_description text NOT NULL,
 gross_amount numeric(18,2) NOT NULL CHECK(gross_amount > 0), retention_amount numeric(18,2) NOT NULL CHECK(retention_amount >= 0),
 advance_recovery numeric(18,2) NOT NULL DEFAULT 0 CHECK(advance_recovery >= 0),
 tds_rate numeric(8,3) NOT NULL DEFAULT 0 CHECK(tds_rate BETWEEN 0 AND 100), tds_amount numeric(18,2) NOT NULL CHECK(tds_amount >= 0),
 net_payable numeric(18,2) NOT NULL CHECK(net_payable >= 0), status text NOT NULL CHECK(status IN ('Pending','Approved','Rejected')),
 submitted_by uuid REFERENCES users(id), submitted_by_name text NOT NULL, submitted_at timestamptz NOT NULL DEFAULT now(),
 reviewed_by uuid REFERENCES users(id), reviewed_by_name text, reviewed_at timestamptz, review_note text NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX IF NOT EXISTS subcontract_claim_number ON subcontract_claims(subcontract_order_id,lower(claim_no));
CREATE INDEX IF NOT EXISTS subcontract_claim_project_status ON subcontract_claims(project_id,status);
