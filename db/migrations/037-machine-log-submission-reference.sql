ALTER TABLE equipment_logs ADD COLUMN IF NOT EXISTS submission_id uuid;
ALTER TABLE equipment_logs ADD COLUMN IF NOT EXISTS submission_hash text;
CREATE UNIQUE INDEX IF NOT EXISTS machine_log_user_submission ON equipment_logs(created_by,submission_id) WHERE submission_id IS NOT NULL;
