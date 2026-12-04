ALTER TABLE labour_workers ADD COLUMN IF NOT EXISTS rate_history jsonb NOT NULL DEFAULT '[]'::jsonb;
