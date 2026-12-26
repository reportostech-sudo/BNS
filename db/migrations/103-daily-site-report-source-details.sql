ALTER TABLE labour_workers
  ADD COLUMN report_skill text NOT NULL DEFAULT '' CHECK (report_skill IN ('', 'Skilled', 'Unskilled')),
  ADD COLUMN report_gender text NOT NULL DEFAULT '' CHECK (report_gender IN ('', 'Male', 'Female', 'Other')),
  ADD COLUMN report_designation text NOT NULL DEFAULT '' CHECK (
    report_designation IN ('', 'Authorized Representatives', 'Site Engineer', 'Sub-Engineer', 'Supervisor', 'Foreman', 'Surveyor', 'Project Manager')
  );

ALTER TABLE site_report_packages
  ADD COLUMN day_status text NOT NULL DEFAULT 'Normal' CHECK (day_status IN ('Normal', 'No work')),
  ADD COLUMN no_work_reason text NOT NULL DEFAULT '';
