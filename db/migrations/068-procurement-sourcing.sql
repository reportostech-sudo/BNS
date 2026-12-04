CREATE TABLE procurement_rfqs (
 id uuid PRIMARY KEY,
 project_id uuid NOT NULL REFERENCES projects(id),
 request_id uuid NOT NULL REFERENCES procurement_requests(id),
 rfq_no text NOT NULL,
 issue_date date NOT NULL,
 quotation_due_date date NOT NULL,
 terms text NOT NULL DEFAULT '',
 minimum_quotes integer NOT NULL DEFAULT 3 CHECK(minimum_quotes BETWEEN 1 AND 5),
 status text NOT NULL CHECK(status IN ('Open','Evaluation','Pending Award','Awarded','Rejected','Cancelled')),
 recommended_quotation_id uuid,
 recommendation_note text NOT NULL DEFAULT '',
 recommended_by uuid REFERENCES users(id),
 recommended_by_name text,
 recommended_at timestamptz,
 created_by uuid REFERENCES users(id),
 created_by_name text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 reviewed_by uuid REFERENCES users(id),
 reviewed_by_name text,
 reviewed_at timestamptz,
 review_note text NOT NULL DEFAULT '',
 CHECK(quotation_due_date >= issue_date)
);

CREATE TABLE procurement_quotations (
 id uuid PRIMARY KEY,
 project_id uuid NOT NULL REFERENCES projects(id),
 rfq_id uuid NOT NULL REFERENCES procurement_rfqs(id),
 supplier_name text NOT NULL,
 supplier_pan text NOT NULL DEFAULT '',
 quotation_reference text NOT NULL,
 quotation_date date NOT NULL,
 quantity numeric(18,3) NOT NULL CHECK(quantity > 0),
 unit_rate numeric(18,2) NOT NULL CHECK(unit_rate >= 0),
 tax_rate numeric(8,3) NOT NULL CHECK(tax_rate BETWEEN 0 AND 100),
 delivery_days integer NOT NULL CHECK(delivery_days >= 0),
 technically_compliant boolean NOT NULL,
 commercial_note text NOT NULL DEFAULT '',
 total_amount numeric(18,2) NOT NULL CHECK(total_amount >= 0),
 created_by uuid REFERENCES users(id),
 created_by_name text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE procurement_rfqs
 ADD CONSTRAINT procurement_rfq_recommended_quote
 FOREIGN KEY(recommended_quotation_id) REFERENCES procurement_quotations(id);

ALTER TABLE purchase_orders
 ADD COLUMN sourcing_quotation_id uuid REFERENCES procurement_quotations(id);

CREATE TABLE procurement_sourcing_events (
 id uuid PRIMARY KEY,
 project_id uuid NOT NULL REFERENCES projects(id),
 rfq_id uuid NOT NULL REFERENCES procurement_rfqs(id),
 action text NOT NULL,
 actor_id uuid REFERENCES users(id),
 actor_name text NOT NULL,
 snapshot jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX procurement_rfq_request ON procurement_rfqs(request_id);
CREATE UNIQUE INDEX procurement_rfq_number ON procurement_rfqs(project_id,lower(rfq_no));
CREATE INDEX procurement_quote_rfq ON procurement_quotations(rfq_id);
CREATE UNIQUE INDEX procurement_quote_supplier ON procurement_quotations(rfq_id,lower(supplier_name));
CREATE UNIQUE INDEX procurement_quote_reference ON procurement_quotations(rfq_id,lower(quotation_reference));
CREATE INDEX procurement_sourcing_event_rfq ON procurement_sourcing_events(rfq_id,created_at);
