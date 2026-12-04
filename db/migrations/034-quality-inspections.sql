CREATE TABLE IF NOT EXISTS quality_inspections (
 id uuid PRIMARY KEY,project_id uuid NOT NULL REFERENCES projects(id),cost_code_id uuid REFERENCES cost_codes(id),
 title text NOT NULL,type text NOT NULL,location text NOT NULL,drawing_reference text NOT NULL DEFAULT '',
 acceptance_criteria text NOT NULL,responsible_person text NOT NULL,due_date date NOT NULL,status text NOT NULL,
 requested_by uuid REFERENCES users(id),requested_by_name text NOT NULL,created_at timestamptz NOT NULL,updated_at timestamptz NOT NULL,
 updated_by uuid REFERENCES users(id),version integer NOT NULL,attachments jsonb NOT NULL DEFAULT '[]',history jsonb NOT NULL DEFAULT '[]',
 review_note text,reviewed_by_name text,reviewed_at timestamptz,correction_note text,
 CHECK(status IN ('Requested','Passed','Rework required','Ready for reinspection'))
);
CREATE INDEX IF NOT EXISTS quality_project_status ON quality_inspections(project_id,status);
