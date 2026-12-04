CREATE TABLE user_dashboard_layouts (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  widgets jsonb NOT NULL CHECK(jsonb_typeof(widgets)='array'),
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
