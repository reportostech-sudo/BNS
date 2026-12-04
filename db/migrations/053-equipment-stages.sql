ALTER TABLE equipment ADD COLUMN assigned_milestone_id uuid;
ALTER TABLE equipment ADD CONSTRAINT equipment_stage_project FOREIGN KEY(assigned_milestone_id,project_id) REFERENCES project_milestones(id,project_id);
ALTER TABLE equipment_logs ADD COLUMN milestone_id uuid;
ALTER TABLE equipment_logs ADD COLUMN stage_title text NOT NULL DEFAULT '';
ALTER TABLE equipment_logs ADD CONSTRAINT equipment_log_stage_project FOREIGN KEY(milestone_id,project_id) REFERENCES project_milestones(id,project_id);
CREATE INDEX equipment_logs_stage_idx ON equipment_logs(milestone_id,log_date) WHERE milestone_id IS NOT NULL;
