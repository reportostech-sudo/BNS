ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK(role IN ('director','project_manager','site_supervisor','engineer','accountant','storekeeper','hr','driver','equipment_operator'));

ALTER TABLE equipment ADD COLUMN IF NOT EXISTS assigned_user_id uuid REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE equipment_logs ADD COLUMN IF NOT EXISTS approval_status text NOT NULL DEFAULT 'Approved' CHECK(approval_status IN ('Pending','Approved','Rejected'));
ALTER TABLE equipment_logs ADD COLUMN IF NOT EXISTS reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE equipment_logs ADD COLUMN IF NOT EXISTS reviewed_by_name text;
ALTER TABLE equipment_logs ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;
ALTER TABLE equipment_logs ADD COLUMN IF NOT EXISTS rejection_reason text NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS equipment_assigned_user ON equipment(assigned_user_id);
CREATE INDEX IF NOT EXISTS equipment_log_approval ON equipment_logs(project_id, approval_status, log_date);
