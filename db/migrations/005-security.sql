ALTER TABLE users ADD COLUMN IF NOT EXISTS phone text NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS job_title text NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_changed_at timestamptz;
CREATE TABLE IF NOT EXISTS auth_sessions (
 id uuid PRIMARY KEY, token_hash text UNIQUE NOT NULL, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 csrf_token text NOT NULL, credential_version text NOT NULL, created_at timestamptz NOT NULL, last_seen timestamptz NOT NULL,
 expires_at timestamptz NOT NULL, ip text NOT NULL, user_agent text NOT NULL
);
CREATE INDEX IF NOT EXISTS auth_sessions_user ON auth_sessions(user_id);
ALTER TABLE auth_sessions ADD COLUMN IF NOT EXISTS credential_version text NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS security_events (
 id uuid PRIMARY KEY, user_id uuid REFERENCES users(id) ON DELETE SET NULL,
 action text NOT NULL, ip text NOT NULL, user_agent text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS security_events_user_time ON security_events(user_id,created_at DESC);
