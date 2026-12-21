ALTER TABLE vehicle_trackers
  ADD COLUMN gt06_imei text UNIQUE CHECK (gt06_imei ~ '^[0-9]{15}$'),
  ADD COLUMN gt06_contact_at timestamptz;
