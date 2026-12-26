ALTER TABLE subcontract_attendance
  ADD COLUMN milestone_id uuid,
  ADD COLUMN verification_status text NOT NULL DEFAULT 'Pending'
    CHECK (verification_status IN ('Pending', 'Verified', 'Returned')),
  ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  ADD COLUMN reviewed_by uuid REFERENCES users(id),
  ADD COLUMN reviewed_by_name text,
  ADD COLUMN reviewed_at timestamptz,
  ADD COLUMN review_note text NOT NULL DEFAULT '',
  ADD COLUMN updated_by uuid REFERENCES users(id),
  ADD COLUMN review_history jsonb NOT NULL DEFAULT '{"entries":[]}',
  ADD CONSTRAINT subcontract_attendance_stage_project
    FOREIGN KEY (milestone_id, project_id) REFERENCES project_milestones(id, project_id);
