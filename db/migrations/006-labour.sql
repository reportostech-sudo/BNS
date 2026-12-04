CREATE TABLE IF NOT EXISTS labour_workers (
 id uuid PRIMARY KEY, project_id uuid NOT NULL REFERENCES projects(id), code text UNIQUE NOT NULL,
 name text NOT NULL, trade text NOT NULL, phone text NOT NULL DEFAULT '',
 daily_rate numeric(18,2) NOT NULL CHECK(daily_rate>=0), standard_hours numeric(5,2) NOT NULL CHECK(standard_hours>0 AND standard_hours<=12),
 overtime_rate numeric(18,2) NOT NULL CHECK(overtime_rate>=0), active boolean NOT NULL DEFAULT true,
 created_by uuid REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS labour_attendance (
 id uuid PRIMARY KEY, project_id uuid NOT NULL REFERENCES projects(id), worker_id uuid NOT NULL REFERENCES labour_workers(id),
 work_date date NOT NULL, attendance_status text NOT NULL CHECK(attendance_status IN ('Present','Half day','Absent','Paid leave','Unpaid leave')),
 work_status text NOT NULL, work_description text NOT NULL DEFAULT '', hours numeric(5,2) NOT NULL CHECK(hours>=0),
 overtime_hours numeric(5,2) NOT NULL CHECK(overtime_hours>=0), daily_rate numeric(18,2) NOT NULL,
 standard_hours numeric(5,2) NOT NULL, overtime_rate numeric(18,2) NOT NULL, allowance numeric(18,2) NOT NULL DEFAULT 0,
 deduction numeric(18,2) NOT NULL DEFAULT 0, deduction_reason text NOT NULL DEFAULT '', earned numeric(18,2) NOT NULL CHECK(earned>=0),
 status text NOT NULL DEFAULT 'Recorded' CHECK(status IN ('Recorded','Voided')), void_reason text,
 created_by uuid REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(), CHECK(hours+overtime_hours<=24)
);
CREATE UNIQUE INDEX IF NOT EXISTS labour_daily_unique ON labour_attendance(worker_id,work_date) WHERE status='Recorded';
CREATE TABLE IF NOT EXISTS labour_payments (
 id uuid PRIMARY KEY, project_id uuid NOT NULL REFERENCES projects(id), worker_id uuid NOT NULL REFERENCES labour_workers(id),
 payment_date date NOT NULL, kind text NOT NULL CHECK(kind IN ('Wage payment','Advance')), amount numeric(18,2) NOT NULL CHECK(amount>0),
 method text NOT NULL CHECK(method IN ('Cash','Bank transfer','Cheque','Wallet')), reference text UNIQUE NOT NULL,
 notes text NOT NULL DEFAULT '', status text NOT NULL DEFAULT 'Recorded' CHECK(status IN ('Recorded','Voided')),
 void_reason text, created_by uuid REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS labour_worker_project ON labour_workers(project_id);
CREATE INDEX IF NOT EXISTS labour_work_date ON labour_attendance(project_id,work_date);
CREATE INDEX IF NOT EXISTS labour_payment_date ON labour_payments(project_id,payment_date);
CREATE UNIQUE INDEX IF NOT EXISTS labour_payment_reference_unique ON labour_payments(lower(reference));
