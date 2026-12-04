CREATE TABLE store_issue_requests (
 id uuid PRIMARY KEY,
 project_id uuid NOT NULL REFERENCES projects(id),
 material_id uuid NOT NULL REFERENCES materials(id),
 request_no text NOT NULL,
 request_date date NOT NULL,
 required_date date NOT NULL,
 quantity numeric(18,6) NOT NULL CHECK(quantity>0),
 purpose text NOT NULL,
 recipient text NOT NULL,
 status text NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending','Partially issued','Issued','Rejected','Cancelled')),
 requested_by uuid REFERENCES users(id), requested_by_name text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 decision_note text NOT NULL DEFAULT '',
 decided_by_name text, decided_at timestamptz
);
CREATE UNIQUE INDEX store_issue_request_number ON store_issue_requests(project_id,lower(request_no));
ALTER TABLE material_transactions ADD COLUMN store_request_id uuid REFERENCES store_issue_requests(id);
CREATE INDEX material_transaction_store_request ON material_transactions(store_request_id);
CREATE UNIQUE INDEX materials_id_project_store_request ON materials(id,project_id);
ALTER TABLE store_issue_requests ADD CONSTRAINT store_request_material_project FOREIGN KEY(material_id,project_id) REFERENCES materials(id,project_id);
CREATE UNIQUE INDEX store_issue_request_id_project ON store_issue_requests(id,project_id);
ALTER TABLE material_transactions ADD CONSTRAINT store_movement_request_project FOREIGN KEY(store_request_id,project_id) REFERENCES store_issue_requests(id,project_id);
