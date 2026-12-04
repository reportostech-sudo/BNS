CREATE UNIQUE INDEX IF NOT EXISTS project_milestones_id_project ON project_milestones(id,project_id);
ALTER TABLE labour_attendance ADD COLUMN milestone_id uuid;
ALTER TABLE labour_attendance ADD COLUMN stage_title text NOT NULL DEFAULT '';
ALTER TABLE labour_attendance ADD CONSTRAINT attendance_stage_project FOREIGN KEY(milestone_id,project_id) REFERENCES project_milestones(id,project_id) ON DELETE RESTRICT;
CREATE INDEX labour_attendance_milestone_idx ON labour_attendance(milestone_id,work_date) WHERE milestone_id IS NOT NULL;
