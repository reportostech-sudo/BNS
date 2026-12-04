ALTER TABLE labour_attendance ADD COLUMN IF NOT EXISTS verification_status text NOT NULL DEFAULT 'Legacy' CHECK(verification_status IN ('Legacy','Pending','Verified','Returned'));
ALTER TABLE labour_attendance ADD COLUMN IF NOT EXISTS verification_version integer NOT NULL DEFAULT 1;
ALTER TABLE labour_attendance ADD COLUMN IF NOT EXISTS verified_by uuid REFERENCES users(id);
ALTER TABLE labour_attendance ADD COLUMN IF NOT EXISTS verified_by_name text;
ALTER TABLE labour_attendance ADD COLUMN IF NOT EXISTS verified_at timestamptz;
ALTER TABLE labour_attendance ADD COLUMN IF NOT EXISTS verification_note text NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS labour_attendance_reviews (
 id uuid PRIMARY KEY, project_id uuid NOT NULL REFERENCES projects(id),attendance_id uuid NOT NULL REFERENCES labour_attendance(id),
 previous_status text NOT NULL,status text NOT NULL,version integer NOT NULL,
 note text NOT NULL,reviewed_by uuid REFERENCES users(id),reviewed_by_name text NOT NULL,created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS attendance_review_project ON labour_attendance_reviews(project_id,created_at);
