ALTER TABLE cost_codes ADD COLUMN IF NOT EXISTS subcontractor_name text NOT NULL DEFAULT '';
ALTER TABLE cost_codes ADD COLUMN IF NOT EXISTS subcontractor_pan text NOT NULL DEFAULT '';
ALTER TABLE boq_items ADD COLUMN IF NOT EXISTS source_row integer;
ALTER TABLE boq_items ADD COLUMN IF NOT EXISTS source_file text NOT NULL DEFAULT '';
