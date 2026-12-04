CREATE TABLE IF NOT EXISTS project_milestones (
 id uuid PRIMARY KEY, project_id uuid NOT NULL REFERENCES projects(id), title text NOT NULL,
 start_date date NOT NULL, end_date date NOT NULL, progress numeric NOT NULL DEFAULT 0 CHECK(progress BETWEEN 0 AND 100),
 weight numeric NOT NULL DEFAULT 1 CHECK(weight>0), planned_cost numeric(18,2) NOT NULL DEFAULT 0 CHECK(planned_cost>=0),
 notes text NOT NULL DEFAULT '', version integer NOT NULL DEFAULT 1, history jsonb NOT NULL DEFAULT '[]',
 CHECK(end_date>=start_date)
);
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS milestone_id uuid REFERENCES project_milestones(id);
CREATE INDEX IF NOT EXISTS milestones_project ON project_milestones(project_id,start_date);
ALTER TABLE daily_reports ADD COLUMN IF NOT EXISTS milestone_id uuid REFERENCES project_milestones(id);
