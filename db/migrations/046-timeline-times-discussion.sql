ALTER TABLE project_milestones ADD COLUMN start_time text CHECK(start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
ALTER TABLE project_milestones ADD COLUMN end_time text CHECK(end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
ALTER TABLE project_milestones ADD CONSTRAINT milestone_time_order CHECK(start_date<>end_date OR start_time IS NULL OR end_time IS NULL OR end_time>=start_time);
CREATE TABLE milestone_messages (
 id uuid PRIMARY KEY,milestone_id uuid NOT NULL REFERENCES project_milestones(id),project_id uuid NOT NULL REFERENCES projects(id),
 message text NOT NULL CHECK(length(message) BETWEEN 1 AND 2000),actor_id uuid REFERENCES users(id),actor_name text NOT NULL,
 request_id uuid NOT NULL UNIQUE,request_hash text NOT NULL,created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX milestone_messages_time ON milestone_messages(milestone_id,created_at);
