CREATE TABLE project_gps_work_zones (
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  effective_from date NOT NULL,
  active boolean NOT NULL DEFAULT true,
  latitude double precision,
  longitude double precision,
  radius_m integer,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, effective_from),
  CHECK (
    NOT active OR (
      latitude IS NOT NULL AND latitude BETWEEN -90 AND 90
      AND longitude IS NOT NULL AND longitude BETWEEN -180 AND 180
      AND radius_m IS NOT NULL AND radius_m BETWEEN 1 AND 20000000
    )
  )
);
