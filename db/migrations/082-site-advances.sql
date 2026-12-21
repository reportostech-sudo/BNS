CREATE TABLE site_advances (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id),
  manager_id uuid NOT NULL REFERENCES users(id),
  reviewer_id uuid NOT NULL REFERENCES users(id),
  issued_by uuid NOT NULL REFERENCES users(id),
  issued_on date NOT NULL,
  disbursement_reference text NOT NULL,
  amount_minor bigint NOT NULL CHECK (amount_minor BETWEEN 1 AND 99999999999999),
  request_hash text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (manager_id <> reviewer_id AND manager_id <> issued_by)
);
CREATE INDEX site_advances_manager ON site_advances(manager_id, project_id);
CREATE INDEX site_advances_reviewer ON site_advances(reviewer_id, project_id);
CREATE UNIQUE INDEX site_advances_disbursement
  ON site_advances(project_id, manager_id, lower(disbursement_reference));

CREATE TABLE site_advance_claims (
  id uuid PRIMARY KEY,
  advance_id uuid NOT NULL REFERENCES site_advances(id),
  amount_minor bigint NOT NULL CHECK (amount_minor BETWEEN 1 AND 99999999999999),
  expense_date date NOT NULL,
  payee text NOT NULL,
  bill_reference text NOT NULL,
  description text NOT NULL,
  attachment_name text NOT NULL,
  attachment_type text NOT NULL CHECK (attachment_type IN ('application/pdf','image/jpeg','image/png','image/webp')),
  attachment_bytes bytea NOT NULL CHECK (octet_length(attachment_bytes) BETWEEN 1 AND 5242880),
  status text NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending','Approved','Rejected')),
  reviewed_by uuid REFERENCES users(id),
  reviewed_at timestamptz,
  review_note text NOT NULL DEFAULT '',
  expense_id uuid UNIQUE REFERENCES expenses(id),
  request_hash text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'Pending') = (reviewed_by IS NULL AND reviewed_at IS NULL)),
  CHECK (status = 'Pending' OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)),
  CHECK ((status = 'Approved') = (expense_id IS NOT NULL))
);
CREATE INDEX site_advance_claims_advance ON site_advance_claims(advance_id, created_at DESC);
CREATE UNIQUE INDEX site_advance_claims_bill
  ON site_advance_claims(advance_id, lower(payee), lower(bill_reference)) WHERE status <> 'Rejected';
