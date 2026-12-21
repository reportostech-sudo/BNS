ALTER TABLE equipment ALTER COLUMN project_id DROP NOT NULL;
ALTER TABLE equipment_logs ALTER COLUMN project_id DROP NOT NULL;
ALTER TABLE equipment_fuel_requests ALTER COLUMN project_id DROP NOT NULL;
ALTER TABLE equipment_maintenance_requests ALTER COLUMN project_id DROP NOT NULL;
ALTER TABLE equipment_expense_reviews ALTER COLUMN project_id DROP NOT NULL;
ALTER TABLE equipment_transfers ALTER COLUMN from_project_id DROP NOT NULL;
ALTER TABLE equipment_transfers ALTER COLUMN to_project_id DROP NOT NULL;

ALTER TABLE equipment_transfers ADD CONSTRAINT equipment_transfer_distinct_locations
  CHECK (from_project_id IS DISTINCT FROM to_project_id);
ALTER TABLE equipment ADD CONSTRAINT equipment_office_has_no_stage
  CHECK (project_id IS NOT NULL OR assigned_milestone_id IS NULL);
ALTER TABLE equipment_logs ADD CONSTRAINT equipment_log_office_has_no_stage
  CHECK (project_id IS NOT NULL OR milestone_id IS NULL);
CREATE UNIQUE INDEX equipment_head_office_log_reference
  ON equipment_logs(lower(reference)) WHERE project_id IS NULL;
