CREATE TABLE IF NOT EXISTS equipment_fuel_requests (
 id uuid PRIMARY KEY,
 project_id uuid NOT NULL REFERENCES projects(id),
 equipment_id uuid NOT NULL REFERENCES equipment(id),
 request_date date NOT NULL,
 requested_quantity numeric NOT NULL CHECK(requested_quantity > 0),
 approved_quantity numeric CHECK(approved_quantity IS NULL OR approved_quantity > 0),
 purpose text NOT NULL,
 destination text NOT NULL DEFAULT '',
 status text NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending','Approved','Rejected','Fulfilled')),
 requested_by uuid NOT NULL REFERENCES users(id),
 requested_by_name text NOT NULL,
 reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
 reviewed_by_name text,
 reviewed_at timestamptz,
 rejection_reason text NOT NULL DEFAULT '',
 fulfilled_quantity numeric CHECK(fulfilled_quantity IS NULL OR fulfilled_quantity > 0),
 fulfilled_date date,
 receipt_reference text NOT NULL DEFAULT '',
 fulfilled_by uuid REFERENCES users(id) ON DELETE SET NULL,
 fulfilled_by_name text,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS equipment_fuel_request_status ON equipment_fuel_requests(project_id,status,request_date);
