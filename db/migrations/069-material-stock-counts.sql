CREATE TABLE material_stock_counts (
 id uuid PRIMARY KEY,
 project_id uuid NOT NULL REFERENCES projects(id),
 material_id uuid NOT NULL REFERENCES materials(id),
 count_no text NOT NULL,
 counted_date date NOT NULL,
 system_quantity numeric(18,6) NOT NULL CHECK(system_quantity>=0),
 counted_quantity numeric(18,6) NOT NULL CHECK(counted_quantity>=0),
 variance_quantity numeric(18,6) NOT NULL,
 note text NOT NULL DEFAULT '',
 status text NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending','Approved','Rejected')),
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 submitted_by uuid REFERENCES users(id),
 submitted_by_name text NOT NULL,
 submitted_at timestamptz NOT NULL DEFAULT now(),
 reviewed_by uuid REFERENCES users(id),
 reviewed_by_name text NOT NULL DEFAULT '',
 reviewed_at timestamptz,
 decision_note text NOT NULL DEFAULT '',
 adjustment_transaction_id uuid
);
CREATE UNIQUE INDEX material_stock_count_reference
 ON material_stock_counts(project_id,lower(count_no));
CREATE UNIQUE INDEX material_stock_count_pending
 ON material_stock_counts(material_id) WHERE status='Pending';
ALTER TABLE material_transactions
 ADD COLUMN stock_count_id uuid REFERENCES material_stock_counts(id);
ALTER TABLE material_stock_counts
 ADD CONSTRAINT material_stock_count_adjustment
 FOREIGN KEY(adjustment_transaction_id) REFERENCES material_transactions(id);
CREATE UNIQUE INDEX material_stock_count_adjustment_once
 ON material_transactions(stock_count_id) WHERE stock_count_id IS NOT NULL;
