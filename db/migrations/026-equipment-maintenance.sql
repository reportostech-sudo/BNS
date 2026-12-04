CREATE TABLE IF NOT EXISTS equipment_maintenance_requests (
 id uuid PRIMARY KEY,project_id uuid NOT NULL REFERENCES projects(id),equipment_id uuid NOT NULL REFERENCES equipment(id),
 request_date date NOT NULL,issue text NOT NULL,maintenance_type text NOT NULL,urgency text NOT NULL,
 estimated_cost numeric(18,2) NOT NULL CHECK(estimated_cost>=0),approved_amount numeric(18,2),
 status text NOT NULL CHECK(status IN ('Pending','Approved','Rejected','Completed')),
 requested_by uuid NOT NULL REFERENCES users(id),requested_by_name text NOT NULL,
 reviewed_by uuid REFERENCES users(id),reviewed_by_name text,reviewed_at timestamptz,rejection_reason text,
 actual_cost numeric(18,2),completed_date date,workshop text,work_done text,receipt_reference text,invoice_photo jsonb,
 next_service_date date,next_service_meter numeric,completed_by uuid REFERENCES users(id),completed_by_name text,
 created_at timestamptz NOT NULL DEFAULT now()
);
