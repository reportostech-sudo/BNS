CREATE TABLE equipment_insurance_claims (
  id uuid PRIMARY KEY,
  project_id uuid REFERENCES projects(id),
  equipment_id uuid NOT NULL REFERENCES equipment(id),
  equipment_name text NOT NULL,
  registration text NOT NULL,
  incident_date date NOT NULL,
  incident_type text NOT NULL CHECK (incident_type IN ('Accident', 'Damage', 'Theft', 'Other')),
  incident_location text NOT NULL,
  description text NOT NULL,
  reported_by uuid NOT NULL REFERENCES users(id),
  reported_by_name text NOT NULL,
  created_at timestamptz NOT NULL,
  insurer text NOT NULL,
  policy_number text NOT NULL,
  document_references text NOT NULL,
  filing_deadline date,
  follow_up_date date,
  owner_name text NOT NULL,
  status text NOT NULL CHECK (status IN ('To file', 'Submitted', 'Under review', 'Approved', 'Settled', 'Rejected', 'Not claimed')),
  claim_number text NOT NULL,
  submitted_date date,
  claimed_amount numeric(14,2) CHECK (claimed_amount >= 0),
  settlement_amount numeric(14,2) CHECK (settlement_amount >= 0),
  settled_date date,
  activity jsonb NOT NULL DEFAULT '{"updates":[]}',
  submission_hash text,
  version integer NOT NULL DEFAULT 1
);

CREATE INDEX equipment_insurance_claims_project_status
  ON equipment_insurance_claims (project_id, status);
