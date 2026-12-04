CREATE TABLE project_documents (
 id uuid PRIMARY KEY, project_id uuid NOT NULL REFERENCES projects(id),
 title text NOT NULL, category text NOT NULL CHECK(category IN ('Drawing','Government document','Site photo','Contract','Report','Other')),
 reference text NOT NULL DEFAULT '', description text NOT NULL DEFAULT '',
 milestone_id uuid, version integer NOT NULL DEFAULT 1 CHECK(version>0),
 versions jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(versions)='array'),
 created_by uuid REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT document_stage_project FOREIGN KEY(milestone_id,project_id) REFERENCES project_milestones(id,project_id)
);
CREATE INDEX project_documents_project ON project_documents(project_id,created_at DESC);
