CREATE TABLE vehicle_position_history (
  tracker_id uuid NOT NULL REFERENCES vehicle_trackers(id) ON DELETE CASCADE,
  project_id uuid REFERENCES projects(id) ON DELETE SET NULL,
  fix_at timestamptz NOT NULL,
  received_at timestamptz NOT NULL,
  position jsonb NOT NULL,
  source text NOT NULL CHECK (source IN ('gt06', 'nirman', 'traccar', 'snapshot')),
  PRIMARY KEY (tracker_id, fix_at)
);

INSERT INTO vehicle_position_history(tracker_id, project_id, fix_at, received_at, position, source)
SELECT t.id, e.project_id, t.fix_at, t.received_at, t.position, 'snapshot'
FROM vehicle_trackers t JOIN equipment e ON e.id=t.equipment_id
WHERE t.fix_at IS NOT NULL;

CREATE INDEX vehicle_fuel_requests_by_equipment ON equipment_fuel_requests(equipment_id, request_date);
CREATE INDEX vehicle_fuel_logs_by_equipment ON equipment_logs(equipment_id, log_date);
