CREATE TABLE IF NOT EXISTS work_package_links (
 id uuid PRIMARY KEY, project_id uuid NOT NULL REFERENCES projects(id),
 cost_code_id uuid NOT NULL REFERENCES cost_codes(id), entity_type text NOT NULL,
 entity_id uuid NOT NULL, allocated_by uuid REFERENCES users(id),
 allocated_by_name text NOT NULL, allocated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(entity_type,entity_id)
);
CREATE INDEX IF NOT EXISTS work_package_project ON work_package_links(project_id,cost_code_id);
