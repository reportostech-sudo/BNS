CREATE TABLE IF NOT EXISTS material_use_events (
 id uuid PRIMARY KEY,project_id uuid NOT NULL REFERENCES projects(id),material_id uuid NOT NULL REFERENCES materials(id),issue_id uuid NOT NULL REFERENCES material_transactions(id),
 type text NOT NULL CHECK(type IN ('Consumed','Waste','Returned','Legacy accounted')),quantity numeric(18,6) NOT NULL CHECK(quantity>0 OR type='Legacy accounted'),
 event_date date NOT NULL,cost_code_id uuid REFERENCES cost_codes(id),reference text NOT NULL,request_hash text NOT NULL,
 status text NOT NULL CHECK(status IN ('Recorded','Pending','Approved','Rejected','Cancelled','Reversed')),version integer NOT NULL DEFAULT 1,
 note text NOT NULL,created_by uuid REFERENCES users(id),created_by_name text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 reviewed_by uuid REFERENCES users(id),reviewed_by_name text,reviewed_at timestamptz,review_note text NOT NULL DEFAULT '',
 stock_movement_id uuid REFERENCES material_transactions(id)
);
CREATE UNIQUE INDEX IF NOT EXISTS material_use_reference ON material_use_events(project_id,lower(reference));
CREATE TABLE IF NOT EXISTS material_use_history (
 id uuid PRIMARY KEY,project_id uuid NOT NULL REFERENCES projects(id),event_id uuid NOT NULL REFERENCES material_use_events(id),
 action text NOT NULL,previous_status text,status text NOT NULL,note text NOT NULL,actor_id uuid REFERENCES users(id),actor_name text NOT NULL,created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE material_transactions ADD COLUMN IF NOT EXISTS usage_event_id uuid REFERENCES material_use_events(id);

ALTER TABLE material_transactions ADD COLUMN IF NOT EXISTS custody_tracked boolean NOT NULL DEFAULT false;
