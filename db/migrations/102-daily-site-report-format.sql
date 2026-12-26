ALTER TABLE site_report_packages
  ADD COLUMN site_format jsonb NOT NULL DEFAULT '{}',
  ADD COLUMN verified_by uuid REFERENCES users(id),
  ADD COLUMN verified_by_name text,
  ADD COLUMN verification_note text NOT NULL DEFAULT '';
