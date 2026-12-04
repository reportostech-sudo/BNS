ALTER TABLE users ADD COLUMN IF NOT EXISTS permissions jsonb DEFAULT NULL;
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK(role IN ('director','project_manager','site_supervisor','engineer','accountant','storekeeper','hr'));
