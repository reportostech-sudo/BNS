ALTER TABLE labour_workers ADD COLUMN IF NOT EXISTS wage_basis text NOT NULL DEFAULT 'Daily' CHECK (wage_basis IN ('Daily','Hourly'));
ALTER TABLE labour_workers ADD COLUMN IF NOT EXISTS hourly_rate numeric(18,2) NOT NULL DEFAULT 0 CHECK (hourly_rate>=0);
ALTER TABLE labour_attendance ADD COLUMN IF NOT EXISTS wage_basis text NOT NULL DEFAULT 'Daily' CHECK (wage_basis IN ('Daily','Hourly'));
ALTER TABLE labour_attendance ADD COLUMN IF NOT EXISTS hourly_rate numeric(18,2) NOT NULL DEFAULT 0 CHECK (hourly_rate>=0);
