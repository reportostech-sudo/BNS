CREATE TABLE IF NOT EXISTS expense_bill_links (
 id uuid PRIMARY KEY, project_id uuid NOT NULL REFERENCES projects(id),
 expense_id uuid NOT NULL UNIQUE REFERENCES expenses(id), bill_id uuid NOT NULL UNIQUE REFERENCES bills(id),
 linked_by uuid REFERENCES users(id), linked_by_name text NOT NULL,
 linked_at timestamptz NOT NULL DEFAULT now()
);
