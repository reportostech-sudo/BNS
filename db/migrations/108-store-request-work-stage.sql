ALTER TABLE store_issue_requests
  ADD COLUMN milestone_id uuid,
  ADD COLUMN stage_title text NOT NULL DEFAULT '',
  ADD CONSTRAINT store_request_stage_project
    FOREIGN KEY (milestone_id, project_id) REFERENCES project_milestones (id, project_id)
    ON DELETE SET NULL (milestone_id);

CREATE INDEX store_request_stage ON store_issue_requests (project_id, milestone_id)
  WHERE milestone_id IS NOT NULL;
