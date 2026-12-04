CREATE TABLE IF NOT EXISTS payroll_batches (
 id uuid PRIMARY KEY,project_id uuid NOT NULL REFERENCES projects(id),number text NOT NULL UNIQUE,
 period_from date NOT NULL,period_to date NOT NULL CHECK(period_to>=period_from),
 status text NOT NULL CHECK(status IN ('Pending','Approved','Rejected','Cancelled')),version integer NOT NULL DEFAULT 1,
 note text NOT NULL,created_by uuid REFERENCES users(id),created_by_name text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 reviewed_by uuid REFERENCES users(id),reviewed_by_name text,reviewed_at timestamptz,review_note text NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS payroll_lines (
 id uuid PRIMARY KEY,batch_id uuid NOT NULL REFERENCES payroll_batches(id),project_id uuid NOT NULL REFERENCES projects(id),worker_id uuid NOT NULL REFERENCES labour_workers(id),
 worker_name text NOT NULL,worker_code text NOT NULL,earned numeric(18,2) NOT NULL CHECK(earned>0),attendance_snapshot jsonb NOT NULL,
 UNIQUE(batch_id,worker_id)
);
CREATE TABLE IF NOT EXISTS payroll_attendance (
 id uuid PRIMARY KEY,project_id uuid NOT NULL REFERENCES projects(id),batch_id uuid NOT NULL REFERENCES payroll_batches(id),line_id uuid NOT NULL REFERENCES payroll_lines(id),
 attendance_id uuid NOT NULL REFERENCES labour_attendance(id),active boolean NOT NULL DEFAULT true
);
CREATE UNIQUE INDEX IF NOT EXISTS payroll_attendance_active ON payroll_attendance(attendance_id) WHERE active;
CREATE TABLE IF NOT EXISTS payroll_events (
 id uuid PRIMARY KEY,project_id uuid NOT NULL REFERENCES projects(id),batch_id uuid NOT NULL REFERENCES payroll_batches(id),
 action text NOT NULL,note text NOT NULL,actor_id uuid REFERENCES users(id),actor_name text NOT NULL,created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE labour_payments ADD COLUMN IF NOT EXISTS payroll_line_id uuid REFERENCES payroll_lines(id);
ALTER TABLE labour_payments ADD COLUMN IF NOT EXISTS proof jsonb NOT NULL DEFAULT '[]';
ALTER TABLE labour_payments ADD COLUMN IF NOT EXISTS receipt_note text NOT NULL DEFAULT '';
ALTER TABLE labour_payments ADD COLUMN IF NOT EXISTS payroll_submission_hash text;
