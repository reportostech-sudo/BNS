-- Preserve unknown submission times on historical rows; timestamp future expenses.
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE expenses ALTER COLUMN created_at SET DEFAULT now();
CREATE INDEX IF NOT EXISTS tasks_project_due ON tasks(project_id,due_date,id);
CREATE INDEX IF NOT EXISTS reports_project_status ON daily_reports(project_id,status);
