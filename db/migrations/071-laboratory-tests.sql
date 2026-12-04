CREATE UNIQUE INDEX quality_inspection_id_project
 ON quality_inspections(id,project_id);

CREATE TABLE laboratory_tests (
 id uuid PRIMARY KEY,
 project_id uuid NOT NULL REFERENCES projects(id),
 inspection_id uuid NOT NULL,
 sample_reference text NOT NULL,
 test_name text NOT NULL,
 standard text NOT NULL,
 laboratory text NOT NULL,
 sample_location text NOT NULL,
 sampled_date date NOT NULL,
 due_date date NOT NULL,
 sampled_by text NOT NULL,
 status text NOT NULL CHECK(status IN ('Awaiting result','Pending verification','Returned','Verified')),
 outcome text CHECK(outcome IN ('Pass','Fail')),
 tested_date date,
 report_reference text NOT NULL DEFAULT '',
 parameters jsonb NOT NULL DEFAULT '[]',
 attachments jsonb NOT NULL DEFAULT '[]',
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 requested_by uuid REFERENCES users(id),
 requested_by_name text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_by uuid REFERENCES users(id),
 updated_at timestamptz NOT NULL DEFAULT now(),
 submitted_by uuid REFERENCES users(id),
 submitted_by_name text NOT NULL DEFAULT '',
 submitted_at timestamptz,
 reviewed_by uuid REFERENCES users(id),
 reviewed_by_name text NOT NULL DEFAULT '',
 reviewed_at timestamptz,
 review_note text NOT NULL DEFAULT '',
 UNIQUE(project_id,sample_reference),
 FOREIGN KEY(inspection_id,project_id) REFERENCES quality_inspections(id,project_id)
);
CREATE INDEX laboratory_test_scope ON laboratory_tests(project_id,status,due_date);

CREATE TABLE laboratory_test_events (
 id uuid PRIMARY KEY,
 test_id uuid NOT NULL REFERENCES laboratory_tests(id) ON DELETE CASCADE,
 action text NOT NULL,
 status text NOT NULL,
 note text NOT NULL DEFAULT '',
 snapshot jsonb NOT NULL DEFAULT '{}',
 actor_id uuid REFERENCES users(id),
 actor_name text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX laboratory_test_event_history ON laboratory_test_events(test_id,created_at);
