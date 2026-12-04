ALTER TABLE daily_reports ADD COLUMN IF NOT EXISTS updated_by uuid REFERENCES users(id);
ALTER TABLE daily_reports ADD COLUMN IF NOT EXISTS updated_at timestamptz;
ALTER TABLE daily_reports ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;
CREATE TABLE IF NOT EXISTS daily_report_events (
 id uuid PRIMARY KEY, report_id uuid NOT NULL REFERENCES daily_reports(id), actor_id uuid REFERENCES users(id),
 actor_name text NOT NULL, actor_role text NOT NULL, action text NOT NULL CHECK(action IN ('Submitted','Updated','Approved','Rejected')),
 report_version integer NOT NULL, snapshot jsonb NOT NULL, changes jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS report_events_report_time ON daily_report_events(report_id,created_at);
