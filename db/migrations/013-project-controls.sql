CREATE TABLE IF NOT EXISTS cost_codes (
 id uuid PRIMARY KEY, project_id uuid NOT NULL REFERENCES projects(id), code text NOT NULL, name text NOT NULL,
 parent_code text, budget numeric(18,2) NOT NULL DEFAULT 0 CHECK(budget >= 0), active boolean NOT NULL DEFAULT true,
 created_by uuid REFERENCES users(id), created_by_name text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS cost_code_project_code ON cost_codes(project_id, lower(code));

CREATE TABLE IF NOT EXISTS boq_items (
 id uuid PRIMARY KEY, project_id uuid NOT NULL REFERENCES projects(id), cost_code_id uuid REFERENCES cost_codes(id),
 item_no text NOT NULL, description text NOT NULL, unit text NOT NULL,
 contract_quantity numeric(18,3) NOT NULL CHECK(contract_quantity > 0), revised_quantity numeric(18,3) NOT NULL CHECK(revised_quantity > 0),
 rate numeric(18,2) NOT NULL CHECK(rate >= 0), active boolean NOT NULL DEFAULT true,
 created_by uuid REFERENCES users(id), created_by_name text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS boq_project_item_no ON boq_items(project_id, lower(item_no));

CREATE TABLE IF NOT EXISTS work_measurements (
 id uuid PRIMARY KEY, project_id uuid NOT NULL REFERENCES projects(id), boq_item_id uuid NOT NULL REFERENCES boq_items(id),
 measurement_date date NOT NULL, reference text NOT NULL, location text NOT NULL DEFAULT '', quantity numeric(18,3) NOT NULL CHECK(quantity > 0),
 notes text NOT NULL DEFAULT '', status text NOT NULL CHECK(status IN ('Pending','Approved','Rejected')),
 submitted_by uuid REFERENCES users(id), submitted_by_name text NOT NULL, submitted_at timestamptz NOT NULL DEFAULT now(),
 reviewed_by uuid REFERENCES users(id), reviewed_by_name text, reviewed_at timestamptz, review_note text NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX IF NOT EXISTS measurement_project_reference ON work_measurements(project_id, lower(reference));
CREATE INDEX IF NOT EXISTS measurement_project_date ON work_measurements(project_id, measurement_date);
