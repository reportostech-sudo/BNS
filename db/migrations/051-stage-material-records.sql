ALTER TABLE procurement_requests ADD COLUMN milestone_id uuid;
ALTER TABLE procurement_requests ADD CONSTRAINT request_stage_project FOREIGN KEY(milestone_id,project_id) REFERENCES project_milestones(id,project_id);
ALTER TABLE material_use_events ADD COLUMN milestone_id uuid;
ALTER TABLE material_use_events ADD CONSTRAINT material_use_stage_project FOREIGN KEY(milestone_id,project_id) REFERENCES project_milestones(id,project_id);
CREATE INDEX request_stage_idx ON procurement_requests(milestone_id) WHERE milestone_id IS NOT NULL;
CREATE INDEX material_use_stage_idx ON material_use_events(milestone_id) WHERE milestone_id IS NOT NULL;
