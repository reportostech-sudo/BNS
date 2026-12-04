CREATE TABLE IF NOT EXISTS cost_source_decisions (
 id uuid PRIMARY KEY, project_id uuid NOT NULL REFERENCES projects(id),
 source_type text NOT NULL CHECK(source_type IN ('Labour','Subcontract','Expense','Fuel','Maintenance')),
 source_id uuid NOT NULL, source_hash text NOT NULL,
 allocations jsonb NOT NULL DEFAULT '[]', additional_cost numeric(18,2) NOT NULL CHECK(additional_cost>=0),
 excluded_cost numeric(18,2) NOT NULL CHECK(excluded_cost>=0), note text NOT NULL,
 version integer NOT NULL CHECK(version>0), reviewed_by uuid REFERENCES users(id),reviewed_by_name text NOT NULL,
 reviewed_at timestamptz NOT NULL DEFAULT now(), UNIQUE(project_id,source_type,source_id)
);
CREATE TABLE IF NOT EXISTS cost_plan_revisions (
 id uuid PRIMARY KEY,project_id uuid NOT NULL REFERENCES projects(id),version integer NOT NULL CHECK(version>0),
 cost_budget numeric(18,2) NOT NULL CHECK(cost_budget>=0), remaining_estimate numeric(18,2) NOT NULL CHECK(remaining_estimate>=0),
 note text NOT NULL,created_by uuid REFERENCES users(id),created_by_name text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(project_id,version)
);
CREATE TABLE IF NOT EXISTS cost_control_events (
 id uuid PRIMARY KEY,project_id uuid NOT NULL REFERENCES projects(id),source_type text,source_id uuid,
 action text NOT NULL,snapshot jsonb NOT NULL,actor_id uuid REFERENCES users(id),actor_name text NOT NULL,created_at timestamptz NOT NULL DEFAULT now()
);
