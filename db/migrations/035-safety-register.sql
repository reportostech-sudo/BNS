CREATE TABLE IF NOT EXISTS safety_records (
 id uuid PRIMARY KEY,project_id uuid NOT NULL REFERENCES projects(id),cost_code_id uuid REFERENCES cost_codes(id),
 occurred_on date NOT NULL,likelihood integer NOT NULL CHECK(likelihood BETWEEN 1 AND 5),impact integer NOT NULL CHECK(impact BETWEEN 1 AND 5),risk_score integer NOT NULL CHECK(risk_score=likelihood*impact),title text NOT NULL,type text NOT NULL,location text NOT NULL,reference text NOT NULL DEFAULT '',
 control_plan text NOT NULL,responsible_person text NOT NULL,due_date date NOT NULL,status text NOT NULL,
 requested_by uuid REFERENCES users(id),requested_by_name text NOT NULL,created_at timestamptz NOT NULL,updated_at timestamptz NOT NULL,
 updated_by uuid REFERENCES users(id),version integer NOT NULL,attachments jsonb NOT NULL DEFAULT '[]',history jsonb NOT NULL DEFAULT '[]',
 review_note text,reviewed_by_name text,reviewed_at timestamptz,correction_note text,
 CHECK(status IN ('Open','Closed','Action required','Ready for closure'))
);
CREATE INDEX IF NOT EXISTS safety_project_status ON safety_records(project_id,status);
