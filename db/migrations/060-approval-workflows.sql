CREATE TABLE approval_workflows (
 id uuid PRIMARY KEY,
 family_id uuid NOT NULL,
 version integer NOT NULL CHECK(version>0),
 name text NOT NULL,
 entity_type text NOT NULL CHECK(entity_type IN ('expenses')),
 project_id uuid REFERENCES projects(id),
 min_amount numeric(18,2) CHECK(min_amount IS NULL OR min_amount>=0),
 max_amount numeric(18,2) CHECK(max_amount IS NULL OR max_amount>=0),
 steps jsonb NOT NULL,
 active boolean NOT NULL DEFAULT false,
 created_by uuid REFERENCES users(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(family_id,version)
);
CREATE UNIQUE INDEX approval_workflow_active_family ON approval_workflows(family_id) WHERE active;
CREATE INDEX approval_workflow_match ON approval_workflows(entity_type,project_id,active,min_amount,max_amount);

CREATE TABLE approval_instances (
 id uuid PRIMARY KEY,
 entity_type text NOT NULL,
 entity_id uuid NOT NULL,
 workflow_id uuid NOT NULL REFERENCES approval_workflows(id),
 workflow_version integer NOT NULL,
 workflow_name text NOT NULL,
 steps jsonb NOT NULL,
 current_step integer NOT NULL DEFAULT 0 CHECK(current_step>=0),
 status text NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending','Approved','Rejected','Cancelled')),
 submitted_by uuid REFERENCES users(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 completed_at timestamptz,
 UNIQUE(entity_type,entity_id)
);
CREATE INDEX approval_instance_pending ON approval_instances(status,current_step,entity_type);

CREATE TABLE approval_decisions (
 id uuid PRIMARY KEY,
 instance_id uuid NOT NULL REFERENCES approval_instances(id),
 step_index integer NOT NULL CHECK(step_index>=0),
 decision text NOT NULL CHECK(decision IN ('Approved','Rejected')),
 actor_id uuid REFERENCES users(id),
 acting_for_role text NOT NULL,
 delegated boolean NOT NULL DEFAULT false,
 note text NOT NULL DEFAULT '',
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(instance_id,step_index)
);

CREATE TABLE approval_delegations (
 id uuid PRIMARY KEY,
 role text NOT NULL,
 project_id uuid REFERENCES projects(id),
 delegate_user_id uuid NOT NULL REFERENCES users(id),
 starts_at timestamptz NOT NULL,
 ends_at timestamptz NOT NULL,
 active boolean NOT NULL DEFAULT true,
 created_by uuid REFERENCES users(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(ends_at>starts_at)
);
CREATE INDEX approval_delegation_lookup ON approval_delegations(role,project_id,active,starts_at,ends_at);
