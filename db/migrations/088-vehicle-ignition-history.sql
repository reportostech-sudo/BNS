CREATE TABLE vehicle_ignition_history (
  tracker_id uuid NOT NULL REFERENCES vehicle_trackers(id) ON DELETE CASCADE,
  project_id uuid REFERENCES projects(id) ON DELETE SET NULL,
  recorded_at timestamptz NOT NULL,
  ignition_on boolean NOT NULL,
  PRIMARY KEY (tracker_id, recorded_at)
);
