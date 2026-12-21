ALTER TABLE equipment_logs
  ADD COLUMN work_purpose text NOT NULL DEFAULT 'Unclassified',
  ADD COLUMN work_hours numeric(10,3),
  ADD CONSTRAINT equipment_log_work_purpose CHECK (
    work_purpose IN ('Unclassified', 'Company work', 'Travel', 'Client work', 'Supplier work')
  ),
  ADD CONSTRAINT equipment_log_work_hours CHECK (
    (work_purpose IN ('Client work', 'Supplier work') AND status = 'Working'
      AND work_hours IS NOT NULL AND work_hours > 0 AND work_hours <= closing_meter - opening_meter)
    OR (work_purpose NOT IN ('Client work', 'Supplier work') AND work_hours IS NULL)
  );

ALTER TABLE bills ADD COLUMN equipment_log_ids uuid[];
CREATE INDEX active_equipment_bill_logs ON bills USING gin(equipment_log_ids)
  WHERE status <> 'Voided' AND equipment_log_ids IS NOT NULL;
