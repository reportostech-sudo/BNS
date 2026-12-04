CREATE TABLE client_progress_certificates (
 id uuid PRIMARY KEY,
 project_id uuid NOT NULL REFERENCES projects(id),
 certificate_no text NOT NULL,
 period_from date NOT NULL,
 period_to date NOT NULL,
 lines jsonb NOT NULL,
 gross_work numeric(18,2) NOT NULL CHECK(gross_work >= 0),
 retention_rate numeric(8,3) NOT NULL CHECK(retention_rate BETWEEN 0 AND 100),
 retention_amount numeric(18,2) NOT NULL CHECK(retention_amount >= 0),
 advance_recovery numeric(18,2) NOT NULL CHECK(advance_recovery >= 0),
 other_deductions numeric(18,2) NOT NULL CHECK(other_deductions >= 0),
 tax_rate numeric(8,3) NOT NULL CHECK(tax_rate BETWEEN 0 AND 100),
 tax_amount numeric(18,2) NOT NULL CHECK(tax_amount >= 0),
 net_receivable numeric(18,2) NOT NULL CHECK(net_receivable >= 0),
 status text NOT NULL CHECK(status IN ('Pending','Approved','Rejected')),
 note text NOT NULL DEFAULT '',
 submitted_by uuid REFERENCES users(id),
 submitted_by_name text NOT NULL,
 submitted_at timestamptz NOT NULL DEFAULT now(),
 reviewed_by uuid REFERENCES users(id),
 reviewed_by_name text,
 reviewed_at timestamptz,
 review_note text NOT NULL DEFAULT '',
 CHECK(period_to >= period_from)
);

CREATE TABLE client_progress_certificate_events (
 id uuid PRIMARY KEY,
 project_id uuid NOT NULL REFERENCES projects(id),
 certificate_id uuid NOT NULL REFERENCES client_progress_certificates(id),
 action text NOT NULL,
 actor_id uuid REFERENCES users(id),
 actor_name text NOT NULL,
 snapshot jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX client_progress_certificate_project_date
 ON client_progress_certificates(project_id, period_to DESC);
CREATE UNIQUE INDEX client_progress_certificate_number
 ON client_progress_certificates(project_id, lower(certificate_no));
CREATE INDEX client_progress_certificate_events_certificate
 ON client_progress_certificate_events(certificate_id, created_at);
