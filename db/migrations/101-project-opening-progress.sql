ALTER TABLE projects ADD COLUMN opening_progress jsonb;

ALTER TABLE boq_items ADD COLUMN opening_quantity numeric(18,3) NOT NULL DEFAULT 0
  CHECK (opening_quantity >= 0 AND opening_quantity <= revised_quantity);
