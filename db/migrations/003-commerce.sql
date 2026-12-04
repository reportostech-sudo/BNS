CREATE TABLE IF NOT EXISTS parties (
 id uuid PRIMARY KEY, name text NOT NULL, type text NOT NULL CHECK(type IN ('Supplier','Client','Subcontractor','Other')),
 pan text NOT NULL DEFAULT '', phone text NOT NULL DEFAULT '', email text NOT NULL DEFAULT '', address text NOT NULL DEFAULT '',
 created_by uuid REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS parties_name_unique ON parties(lower(name));
CREATE TABLE IF NOT EXISTS bills (
 id uuid PRIMARY KEY, project_id uuid NOT NULL REFERENCES projects(id), party_id uuid NOT NULL REFERENCES parties(id),
 type text NOT NULL CHECK(type IN ('Purchase','Sale')), number text NOT NULL, bill_date date NOT NULL, due_date date NOT NULL,
 notes text NOT NULL DEFAULT '', lines jsonb NOT NULL, subtotal numeric(18,2) NOT NULL CHECK(subtotal>=0),
 discount numeric(18,2) NOT NULL CHECK(discount>=0), tax_rate numeric(5,2) NOT NULL CHECK(tax_rate BETWEEN 0 AND 100),
 tax numeric(18,2) NOT NULL CHECK(tax>=0), total numeric(18,2) NOT NULL CHECK(total>0),
 status text NOT NULL DEFAULT 'Draft' CHECK(status IN ('Draft','Posted','Voided')), void_reason text,
 created_by uuid REFERENCES users(id), posted_by uuid REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS purchase_bill_number_unique ON bills(party_id,lower(number)) WHERE type='Purchase';
CREATE UNIQUE INDEX IF NOT EXISTS sales_bill_number_unique ON bills(lower(number)) WHERE type='Sale';
CREATE TABLE IF NOT EXISTS payments (
 id uuid PRIMARY KEY, project_id uuid NOT NULL REFERENCES projects(id), party_id uuid NOT NULL REFERENCES parties(id),
 direction text NOT NULL CHECK(direction IN ('Paid','Received')), payment_date date NOT NULL,
 amount numeric(18,2) NOT NULL CHECK(amount>0), method text NOT NULL CHECK(method IN ('Bank transfer','Cash','Cheque','Wallet')),
 reference text NOT NULL, notes text NOT NULL DEFAULT '', status text NOT NULL DEFAULT 'Posted' CHECK(status IN ('Posted','Voided')),
 void_reason text, created_by uuid REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS payment_reference_unique ON payments(lower(reference));
CREATE TABLE IF NOT EXISTS payment_allocations (
 id uuid PRIMARY KEY, payment_id uuid NOT NULL REFERENCES payments(id), bill_id uuid NOT NULL REFERENCES bills(id),
 amount numeric(18,2) NOT NULL CHECK(amount>0), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS bills_project_party ON bills(project_id,party_id);
CREATE INDEX IF NOT EXISTS payments_project_party ON payments(project_id,party_id);
