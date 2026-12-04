CREATE TABLE IF NOT EXISTS auth_throttles (
  key_hash text PRIMARY KEY,
  attempts integer NOT NULL CHECK (attempts > 0),
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS auth_throttles_expiry ON auth_throttles(expires_at);
