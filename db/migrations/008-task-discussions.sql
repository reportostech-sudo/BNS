ALTER TABLE tasks ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '';
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES users(id);
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS updated_by uuid REFERENCES users(id);
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS updated_at timestamptz;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS completed_by uuid REFERENCES users(id);
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS completed_at timestamptz;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS linked_report_id uuid REFERENCES daily_reports(id);
CREATE TABLE IF NOT EXISTS task_messages (
 id uuid PRIMARY KEY, task_id uuid NOT NULL REFERENCES tasks(id), author_id uuid REFERENCES users(id),
 author_name text NOT NULL, author_role text NOT NULL, body text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS task_events (
 id uuid PRIMARY KEY, task_id uuid NOT NULL REFERENCES tasks(id), actor_id uuid REFERENCES users(id), actor_name text NOT NULL,
 actor_role text NOT NULL, action text NOT NULL, task_version integer NOT NULL, changes jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS task_messages_task_time ON task_messages(task_id,created_at);
CREATE INDEX IF NOT EXISTS task_events_task_version ON task_events(task_id,task_version);
ALTER TABLE daily_reports ADD COLUMN IF NOT EXISTS task_snapshots jsonb NOT NULL DEFAULT '[]';
ALTER TABLE daily_report_events DROP CONSTRAINT IF EXISTS daily_report_events_action_check;
ALTER TABLE daily_report_events ADD CONSTRAINT daily_report_events_action_check CHECK(action IN ('Submitted','Updated','Approved','Rejected','Tasks attached'));
