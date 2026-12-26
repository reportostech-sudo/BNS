ALTER TABLE project_milestones
  ADD COLUMN project_share numeric(6,3) CHECK (project_share > 0 AND project_share <= 100);
