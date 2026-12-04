ALTER TABLE project_milestones ADD COLUMN target_working_days integer CHECK(target_working_days BETWEEN 1 AND 3660);
ALTER TABLE project_milestones ADD COLUMN work_calendar text NOT NULL DEFAULT 'all' CHECK(work_calendar IN ('all','sat','sat_sun'));
