CREATE TABLE IF NOT EXISTS procurement_requests (
 id uuid PRIMARY KEY, project_id uuid NOT NULL REFERENCES projects(id), request_no text NOT NULL,
 request_date date NOT NULL, required_date date NOT NULL, item_description text NOT NULL, specification text NOT NULL DEFAULT '',
 unit text NOT NULL, quantity numeric(18,3) NOT NULL CHECK(quantity > 0), purpose text NOT NULL DEFAULT '',
 status text NOT NULL CHECK(status IN ('Pending','Approved','Rejected')),
 submitted_by uuid REFERENCES users(id), submitted_by_name text NOT NULL, submitted_at timestamptz NOT NULL DEFAULT now(),
 reviewed_by uuid REFERENCES users(id), reviewed_by_name text, reviewed_at timestamptz, review_note text NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX IF NOT EXISTS procurement_request_no ON procurement_requests(project_id, lower(request_no));

CREATE TABLE IF NOT EXISTS purchase_orders (
 id uuid PRIMARY KEY, project_id uuid NOT NULL REFERENCES projects(id), request_id uuid NOT NULL REFERENCES procurement_requests(id),
 po_no text NOT NULL, po_date date NOT NULL, supplier_name text NOT NULL, supplier_pan text NOT NULL DEFAULT '',
 quantity numeric(18,3) NOT NULL CHECK(quantity > 0), unit_rate numeric(18,2) NOT NULL CHECK(unit_rate >= 0),
 tax_rate numeric(8,3) NOT NULL DEFAULT 0 CHECK(tax_rate >= 0), delivery_date date NOT NULL,
 terms text NOT NULL DEFAULT '', status text NOT NULL CHECK(status IN ('Issued','Closed','Cancelled')),
 issued_by uuid REFERENCES users(id), issued_by_name text NOT NULL, issued_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS purchase_order_no ON purchase_orders(project_id, lower(po_no));

CREATE TABLE IF NOT EXISTS goods_receipts (
 id uuid PRIMARY KEY, project_id uuid NOT NULL REFERENCES projects(id), purchase_order_id uuid NOT NULL REFERENCES purchase_orders(id),
 material_id uuid NOT NULL REFERENCES materials(id), grn_no text NOT NULL, receipt_date date NOT NULL,
 challan_no text NOT NULL DEFAULT '', received_quantity numeric(18,3) NOT NULL CHECK(received_quantity > 0),
 accepted_quantity numeric(18,3) NOT NULL CHECK(accepted_quantity >= 0 AND accepted_quantity <= received_quantity),
 rejected_quantity numeric(18,3) NOT NULL CHECK(rejected_quantity >= 0),
 store_location text NOT NULL DEFAULT '', inspection_note text NOT NULL DEFAULT '',
 received_by uuid REFERENCES users(id), received_by_name text NOT NULL, received_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS goods_receipt_no ON goods_receipts(project_id, lower(grn_no));
CREATE INDEX IF NOT EXISTS goods_receipt_po ON goods_receipts(purchase_order_id);

-- Preserve stock entered before the transaction ledger was introduced.
UPDATE materials m
SET opening_stock = m.stock
WHERE m.opening_stock = 0
  AND m.stock <> 0
  AND NOT EXISTS (
    SELECT 1 FROM material_transactions t WHERE t.material_id = m.id
  );
