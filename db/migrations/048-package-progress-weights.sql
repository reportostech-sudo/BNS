ALTER TABLE cost_codes ADD COLUMN progress_weight numeric(6,3) CHECK(progress_weight>0 AND progress_weight<=100);
ALTER TABLE cost_codes ADD COLUMN weight_version integer NOT NULL DEFAULT 0;
ALTER TABLE cost_codes ADD COLUMN weight_history jsonb NOT NULL DEFAULT '[]';
