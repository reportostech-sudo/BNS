ALTER TABLE daily_reports ADD COLUMN IF NOT EXISTS submission_id uuid;
ALTER TABLE daily_reports ADD COLUMN IF NOT EXISTS submission_hash text;
CREATE UNIQUE INDEX IF NOT EXISTS report_user_submission ON daily_reports(submitted_by,submission_id) WHERE submission_id IS NOT NULL;
