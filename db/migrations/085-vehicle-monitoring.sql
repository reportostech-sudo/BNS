CREATE TABLE vehicle_trackers (
  id uuid PRIMARY KEY,
  equipment_id uuid NOT NULL UNIQUE REFERENCES equipment(id),
  device_reference text NOT NULL,
  token_hash text NOT NULL CHECK (length(token_hash) = 64),
  enabled boolean NOT NULL DEFAULT true,
  offline_after_minutes smallint NOT NULL DEFAULT 10 CHECK (offline_after_minutes BETWEEN 2 AND 1440),
  position jsonb,
  fix_at timestamptz,
  received_at timestamptz,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((position IS NULL) = (fix_at IS NULL)),
  CHECK ((fix_at IS NULL) = (received_at IS NULL))
);
CREATE UNIQUE INDEX vehicle_tracker_device_reference ON vehicle_trackers (lower(device_reference));
