CREATE TABLE portfolio_reviews (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id),
  review_date date NOT NULL,
  recorded_by uuid NOT NULL REFERENCES users(id),
  captured_at timestamptz NOT NULL DEFAULT now(),
  metrics jsonb NOT NULL,
  commercial jsonb,
  UNIQUE(project_id, review_date)
);
CREATE TABLE portfolio_followups (
  project_id uuid NOT NULL REFERENCES projects(id),
  source_kind text NOT NULL, source_id text NOT NULL, source_info jsonb NOT NULL,
  revision integer NOT NULL, owner_name text NOT NULL, due_date date NOT NULL,
  outcome text NOT NULL, state text NOT NULL CHECK(state IN ('Open','Decided','Verified')),
  updated_by uuid NOT NULL REFERENCES users(id), updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(project_id, source_kind, source_id, revision)
);
CREATE INDEX equipment_booking_dates ON equipment_requests(equipment_id, required_from, required_to)
WHERE status='Approved';
ALTER TABLE projects ADD COLUMN review_settings jsonb NOT NULL DEFAULT '{}';
CREATE TABLE resource_reservations (
  id uuid PRIMARY KEY, project_id uuid NOT NULL REFERENCES projects(id),
  resource_type text NOT NULL CHECK(resource_type IN ('Staff','Equipment')), resource_id uuid NOT NULL,
  starts_on date NOT NULL, ends_on date NOT NULL CHECK(ends_on>=starts_on),
  travel_days integer NOT NULL CHECK(travel_days BETWEEN 0 AND 30),
  purpose text NOT NULL, created_by uuid NOT NULL REFERENCES users(id),
  cancelled_at timestamptz, cancelled_by uuid REFERENCES users(id)
);
CREATE INDEX resource_reservation_window ON resource_reservations(resource_type,resource_id,starts_on,ends_on)
WHERE cancelled_at IS NULL;
