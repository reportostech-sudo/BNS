CREATE TABLE approval_reminder_policy (
  id integer PRIMARY KEY CHECK(id=1),
  remind_after_hours integer NOT NULL CHECK(remind_after_hours BETWEEN 1 AND 720),
  escalate_after_hours integer NOT NULL CHECK(escalate_after_hours>remind_after_hours AND escalate_after_hours<=2160),
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
