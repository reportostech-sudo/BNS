CREATE TABLE project_customer_links (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL UNIQUE REFERENCES projects(id),
  party_id uuid NOT NULL REFERENCES parties(id),
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX project_customer_links_party ON project_customer_links(party_id);

CREATE TABLE customer_payment_plans (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id),
  party_id uuid NOT NULL REFERENCES parties(id),
  description text NOT NULL CHECK (length(trim(description)) BETWEEN 1 AND 200),
  trigger_type text NOT NULL CHECK (trigger_type IN ('Date', 'Project finish', 'Milestone')),
  fixed_date date,
  milestone_id uuid,
  offset_days integer NOT NULL DEFAULT 0 CHECK (offset_days BETWEEN 0 AND 3650),
  expected_amount numeric(18,2) CHECK (expected_amount > 0),
  status text NOT NULL DEFAULT 'Planned' CHECK (status IN ('Planned', 'Closed', 'Cancelled')),
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (milestone_id, project_id) REFERENCES project_milestones(id, project_id),
  CHECK ((trigger_type = 'Date') = (fixed_date IS NOT NULL)),
  CHECK ((trigger_type = 'Milestone') = (milestone_id IS NOT NULL)),
  CHECK (trigger_type <> 'Date' OR offset_days = 0)
);
CREATE INDEX customer_payment_plans_project_party ON customer_payment_plans(project_id, party_id);
