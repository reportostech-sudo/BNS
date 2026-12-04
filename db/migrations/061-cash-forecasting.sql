CREATE TABLE cash_forecast_revisions (
 id uuid PRIMARY KEY,
 project_id uuid NOT NULL REFERENCES projects(id),
 version integer NOT NULL CHECK(version>0),
 rows jsonb NOT NULL DEFAULT '[]'::jsonb,
 note text NOT NULL,
 created_by uuid REFERENCES users(id),
 created_by_name text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(project_id,version)
);
CREATE INDEX cash_forecast_revisions_project_version ON cash_forecast_revisions(project_id,version DESC);
