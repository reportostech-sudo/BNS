ALTER TABLE vehicle_trackers
  ADD COLUMN engine_detection jsonb;

ALTER TABLE vehicle_ignition_history
  ADD COLUMN external_voltage double precision
    CHECK (external_voltage BETWEEN 0 AND 100);
