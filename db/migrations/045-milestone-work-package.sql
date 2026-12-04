CREATE UNIQUE INDEX IF NOT EXISTS cost_codes_id_project ON cost_codes(id,project_id);
ALTER TABLE project_milestones ADD COLUMN cost_code_id uuid;
ALTER TABLE project_milestones ADD CONSTRAINT milestone_package_project FOREIGN KEY(cost_code_id,project_id) REFERENCES cost_codes(id,project_id);
CREATE INDEX milestone_package ON project_milestones(project_id,cost_code_id);
