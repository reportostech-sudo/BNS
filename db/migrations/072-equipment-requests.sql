CREATE TABLE equipment_requests (
 id uuid PRIMARY KEY,
 project_id uuid NOT NULL REFERENCES projects(id),
 milestone_id uuid,
 request_no text NOT NULL,
 machine_type text NOT NULL,
 work_description text NOT NULL,
 site_location text NOT NULL,
 required_from date NOT NULL,
 required_to date NOT NULL CHECK(required_to>=required_from),
 priority text NOT NULL CHECK(priority IN ('Normal','Urgent','Critical')),
 operator_required boolean NOT NULL DEFAULT false,
 status text NOT NULL CHECK(status IN ('Pending','Approved','Rejected')),
 equipment_id uuid REFERENCES equipment(id),
 decision_note text NOT NULL DEFAULT '',
 requested_by uuid NOT NULL REFERENCES users(id),
 requested_by_name text NOT NULL,
 requested_at timestamptz NOT NULL DEFAULT now(),
 reviewed_by uuid REFERENCES users(id),
 reviewed_by_name text NOT NULL DEFAULT '',
 reviewed_at timestamptz,
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 FOREIGN KEY(milestone_id,project_id) REFERENCES project_milestones(id,project_id),
 CHECK((status='Pending' AND reviewed_by IS NULL AND equipment_id IS NULL) OR
       (status='Approved' AND reviewed_by IS NOT NULL AND equipment_id IS NOT NULL) OR
       (status='Rejected' AND reviewed_by IS NOT NULL AND equipment_id IS NULL))
);
CREATE UNIQUE INDEX equipment_request_reference ON equipment_requests(lower(request_no));
CREATE INDEX equipment_request_queue ON equipment_requests(status,priority,required_from);
CREATE INDEX equipment_request_project ON equipment_requests(project_id,required_from DESC);
