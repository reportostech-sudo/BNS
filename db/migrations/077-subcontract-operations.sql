ALTER TABLE subcontract_orders
  ADD COLUMN IF NOT EXISTS contract_type text NOT NULL DEFAULT 'Labour only'
    CHECK(contract_type IN ('Labour only','Labour and material','Hybrid')),
  ADD COLUMN IF NOT EXISTS material_responsibility text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS equipment_responsibility text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS safety_requirements text NOT NULL DEFAULT '';

CREATE TABLE subcontract_workers (
 id uuid PRIMARY KEY,
 project_id uuid NOT NULL REFERENCES projects(id),
 subcontract_order_id uuid NOT NULL REFERENCES subcontract_orders(id),
 worker_code text NOT NULL,
 name text NOT NULL,
 trade text NOT NULL,
 phone text NOT NULL DEFAULT '',
 identity_reference text NOT NULL DEFAULT '',
 emergency_contact text NOT NULL DEFAULT '',
 joined_date date NOT NULL,
 released_date date,
 safety_inducted boolean NOT NULL DEFAULT false,
 ppe_issued boolean NOT NULL DEFAULT false,
 status text NOT NULL DEFAULT 'Active' CHECK(status IN ('Active','Released')),
 created_by uuid REFERENCES users(id),
 created_by_name text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(released_date IS NULL OR released_date>=joined_date)
);
CREATE UNIQUE INDEX subcontract_worker_code
 ON subcontract_workers(subcontract_order_id,lower(worker_code));
CREATE INDEX subcontract_worker_project_status
 ON subcontract_workers(project_id,status);

CREATE TABLE subcontract_attendance (
 id uuid PRIMARY KEY,
 project_id uuid NOT NULL REFERENCES projects(id),
 subcontract_order_id uuid NOT NULL REFERENCES subcontract_orders(id),
 worker_id uuid NOT NULL REFERENCES subcontract_workers(id),
 work_date date NOT NULL,
 attendance_status text NOT NULL CHECK(attendance_status IN ('Present','Half day','Absent')),
 hours numeric(6,2) NOT NULL DEFAULT 0 CHECK(hours>=0 AND hours<=24),
 overtime_hours numeric(6,2) NOT NULL DEFAULT 0 CHECK(overtime_hours>=0 AND overtime_hours<=12),
 work_location text NOT NULL DEFAULT '',
 work_description text NOT NULL DEFAULT '',
 created_by uuid REFERENCES users(id),
 created_by_name text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(worker_id,work_date)
);
CREATE INDEX subcontract_attendance_project_date
 ON subcontract_attendance(project_id,work_date);

CREATE TABLE subcontract_measurements (
 id uuid PRIMARY KEY,
 project_id uuid NOT NULL REFERENCES projects(id),
 subcontract_order_id uuid NOT NULL REFERENCES subcontract_orders(id),
 boq_item_id uuid NOT NULL REFERENCES boq_items(id),
 reference text NOT NULL,
 measurement_date date NOT NULL,
 location text NOT NULL,
 quantity numeric(18,3) NOT NULL CHECK(quantity>0),
 rate numeric(18,2) NOT NULL CHECK(rate>=0),
 amount numeric(18,2) NOT NULL CHECK(amount>=0),
 note text NOT NULL DEFAULT '',
 status text NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending','Approved','Rejected')),
 submitted_by uuid REFERENCES users(id),
 submitted_by_name text NOT NULL,
 submitted_at timestamptz NOT NULL DEFAULT now(),
 reviewed_by uuid REFERENCES users(id),
 reviewed_by_name text,
 reviewed_at timestamptz,
 review_note text NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX subcontract_measurement_reference
 ON subcontract_measurements(subcontract_order_id,lower(reference));
CREATE INDEX subcontract_measurement_order_status
 ON subcontract_measurements(subcontract_order_id,status);

CREATE TABLE subcontract_material_issues (
 id uuid PRIMARY KEY,
 project_id uuid NOT NULL REFERENCES projects(id),
 subcontract_order_id uuid NOT NULL REFERENCES subcontract_orders(id),
 material_transaction_id uuid NOT NULL UNIQUE REFERENCES material_transactions(id),
 claim_id uuid REFERENCES subcontract_claims(id),
 recoverable boolean NOT NULL DEFAULT false,
 recovery_rate numeric(18,2) NOT NULL DEFAULT 0 CHECK(recovery_rate>=0),
 recovery_amount numeric(18,2) NOT NULL DEFAULT 0 CHECK(recovery_amount>=0),
 note text NOT NULL DEFAULT '',
 created_by uuid REFERENCES users(id),
 created_by_name text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX subcontract_material_order ON subcontract_material_issues(subcontract_order_id);

ALTER TABLE subcontract_claims
 ADD COLUMN IF NOT EXISTS measurement_value numeric(18,2) NOT NULL DEFAULT 0,
 ADD COLUMN IF NOT EXISTS material_recovery numeric(18,2) NOT NULL DEFAULT 0,
 ADD COLUMN IF NOT EXISTS other_deductions numeric(18,2) NOT NULL DEFAULT 0;

CREATE TABLE subcontract_claim_measurements (
 id uuid PRIMARY KEY,
 project_id uuid NOT NULL REFERENCES projects(id),
 claim_id uuid NOT NULL REFERENCES subcontract_claims(id),
 measurement_id uuid NOT NULL UNIQUE REFERENCES subcontract_measurements(id),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX subcontract_claim_measurement_claim ON subcontract_claim_measurements(claim_id);
