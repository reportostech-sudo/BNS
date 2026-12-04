CREATE TABLE project_correspondence (
 id uuid PRIMARY KEY,
 project_id uuid NOT NULL REFERENCES projects(id),
 kind text NOT NULL CHECK(kind IN ('RFI','Submittal')),
 number text NOT NULL,
 title text NOT NULL,
 description text NOT NULL DEFAULT '',
 category text NOT NULL DEFAULT '',
 priority text NOT NULL CHECK(priority IN ('Low','Normal','High','Critical')),
 status text NOT NULL,
 due_date date NOT NULL,
 milestone_id uuid REFERENCES project_milestones(id),
 document_id uuid REFERENCES project_documents(id),
 assigned_to text NOT NULL DEFAULT '',
 schedule_impact boolean NOT NULL DEFAULT false,
 delay_days integer NOT NULL DEFAULT 0 CHECK(delay_days>=0),
 response text NOT NULL DEFAULT '',
 review_note text NOT NULL DEFAULT '',
 attachments jsonb NOT NULL DEFAULT '[]',
 revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
 created_by uuid REFERENCES users(id),
 created_by_name text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 submitted_at timestamptz,
 reviewed_by uuid REFERENCES users(id),
 reviewed_by_name text,
 reviewed_at timestamptz,
 closed_at timestamptz,
 UNIQUE(project_id,kind,number)
);
CREATE INDEX project_correspondence_scope ON project_correspondence(project_id,kind,status,due_date);

CREATE TABLE project_correspondence_events (
 id uuid PRIMARY KEY,
 correspondence_id uuid NOT NULL REFERENCES project_correspondence(id) ON DELETE CASCADE,
 action text NOT NULL,
 from_status text,
 to_status text NOT NULL,
 note text NOT NULL DEFAULT '',
 actor_id uuid REFERENCES users(id),
 actor_name text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX project_correspondence_event_history ON project_correspondence_events(correspondence_id,created_at);
