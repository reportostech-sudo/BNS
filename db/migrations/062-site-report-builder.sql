CREATE TABLE site_report_packages (
 id uuid PRIMARY KEY,
 project_id uuid NOT NULL REFERENCES projects(id),
 report_date date NOT NULL,
 version integer NOT NULL CHECK(version>0),
 revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
 status text NOT NULL CHECK(status IN ('Draft','Pending','Approved','Rejected')),
 executive_summary text NOT NULL DEFAULT '',
 lookahead text NOT NULL DEFAULT '',
 delay_notes text NOT NULL DEFAULT '',
 snapshot jsonb NOT NULL,
 created_by uuid REFERENCES users(id),
 created_by_name text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 submitted_at timestamptz,
 reviewed_by uuid REFERENCES users(id),
 reviewed_by_name text,
 reviewed_at timestamptz,
 review_note text NOT NULL DEFAULT '',
 UNIQUE(project_id,report_date,version)
);
CREATE INDEX site_report_packages_project_date ON site_report_packages(project_id,report_date DESC,version DESC);
CREATE UNIQUE INDEX site_report_one_open ON site_report_packages(project_id,report_date) WHERE status IN ('Draft','Pending');
