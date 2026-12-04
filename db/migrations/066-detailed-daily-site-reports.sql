ALTER TABLE site_report_packages
 ADD COLUMN activity_lines jsonb NOT NULL DEFAULT '[]'::jsonb,
 ADD COLUMN delays jsonb NOT NULL DEFAULT '[]'::jsonb,
 ADD COLUMN site_instructions jsonb NOT NULL DEFAULT '[]'::jsonb,
 ADD COLUMN tomorrow_plan jsonb NOT NULL DEFAULT '[]'::jsonb;
