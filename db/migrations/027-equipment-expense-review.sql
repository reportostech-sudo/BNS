CREATE TABLE IF NOT EXISTS equipment_expense_reviews (
 id uuid PRIMARY KEY, source_type text NOT NULL CHECK(source_type IN ('fuel','maintenance')),
 project_id uuid NOT NULL REFERENCES projects(id), operational_status text NOT NULL DEFAULT 'Pending' CHECK(operational_status IN ('Pending','Verified','Returned')),
 verified_by uuid REFERENCES users(id),verified_by_name text,verified_at timestamptz,review_note text NOT NULL DEFAULT '',
 bill_id uuid UNIQUE REFERENCES bills(id),accounted_by uuid REFERENCES users(id),accounted_by_name text,accounted_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
