CREATE TABLE IF NOT EXISTS variation_orders (
 id uuid PRIMARY KEY, project_id uuid NOT NULL REFERENCES projects(id), cost_code_id uuid REFERENCES cost_codes(id),
 variation_no text NOT NULL, title text NOT NULL, description text NOT NULL DEFAULT '', reason text NOT NULL,
 submitted_date date NOT NULL, cost_impact numeric(18,2) NOT NULL DEFAULT 0,
 time_impact_days integer NOT NULL DEFAULT 0 CHECK(time_impact_days >= 0),
 status text NOT NULL CHECK(status IN ('Pending','Approved','Rejected')),
 submitted_by uuid REFERENCES users(id), submitted_by_name text NOT NULL, submitted_at timestamptz NOT NULL DEFAULT now(),
 reviewed_by uuid REFERENCES users(id), reviewed_by_name text, reviewed_at timestamptz, review_note text NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX IF NOT EXISTS variation_project_number ON variation_orders(project_id, lower(variation_no));
CREATE INDEX IF NOT EXISTS variation_project_status ON variation_orders(project_id,status);
