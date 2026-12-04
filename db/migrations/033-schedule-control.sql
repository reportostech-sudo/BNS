ALTER TABLE project_milestones ADD COLUMN IF NOT EXISTS dependencies jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE project_milestones ADD COLUMN IF NOT EXISTS baseline_start date;
ALTER TABLE project_milestones ADD COLUMN IF NOT EXISTS baseline_end date;
ALTER TABLE project_milestones ADD COLUMN IF NOT EXISTS actual_start date;
ALTER TABLE project_milestones ADD COLUMN IF NOT EXISTS actual_finish date;
ALTER TABLE project_milestones ADD COLUMN IF NOT EXISTS blocker_reason text NOT NULL DEFAULT '';
ALTER TABLE project_milestones ADD COLUMN IF NOT EXISTS blocker_owner text NOT NULL DEFAULT '';
ALTER TABLE project_milestones ADD COLUMN IF NOT EXISTS blocker_due date;
UPDATE project_milestones SET baseline_start=COALESCE((history->0->>'start_date')::date,start_date),baseline_end=COALESCE((history->0->>'end_date')::date,end_date) WHERE baseline_start IS NULL OR baseline_end IS NULL;
