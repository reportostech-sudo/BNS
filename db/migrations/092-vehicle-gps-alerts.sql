ALTER TABLE vehicle_trackers
  ADD COLUMN speed_alert_kph smallint CHECK (speed_alert_kph BETWEEN 1 AND 400),
  ADD COLUMN gt06_alarm_types text[] NOT NULL DEFAULT '{}',
  ADD CONSTRAINT vehicle_tracker_alarm_connection
    CHECK (gt06_imei IS NOT NULL OR cardinality(gt06_alarm_types) = 0);

CREATE TABLE vehicle_gps_alerts (
  tracker_id uuid NOT NULL REFERENCES vehicle_trackers(id) ON DELETE CASCADE,
  project_id uuid REFERENCES projects(id) ON DELETE SET NULL,
  event_at timestamptz NOT NULL,
  kind text NOT NULL,
  source text NOT NULL CHECK (source IN ('speed_rule', 'wanway_s20')),
  position jsonb,
  limit_kph smallint,
  PRIMARY KEY (tracker_id, event_at, source, kind)
);
