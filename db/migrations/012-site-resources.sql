ALTER TABLE materials ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'General';
ALTER TABLE materials ADD COLUMN IF NOT EXISTS specification text NOT NULL DEFAULT '';
ALTER TABLE materials ADD COLUMN IF NOT EXISTS store_location text NOT NULL DEFAULT '';
ALTER TABLE materials ADD COLUMN IF NOT EXISTS opening_stock numeric NOT NULL DEFAULT 0 CHECK(opening_stock >= 0);
ALTER TABLE materials ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS material_transactions (
 id uuid PRIMARY KEY, project_id uuid NOT NULL REFERENCES projects(id), material_id uuid NOT NULL REFERENCES materials(id),
 transaction_date date NOT NULL, type text NOT NULL CHECK(type IN ('Receipt','Issue','Return','Transfer in','Transfer out','Adjustment +','Adjustment -')),
 quantity numeric NOT NULL CHECK(quantity > 0), unit_rate numeric(18,2) NOT NULL DEFAULT 0 CHECK(unit_rate >= 0),
 reference text NOT NULL, party text NOT NULL DEFAULT '', destination text NOT NULL DEFAULT '', remarks text NOT NULL DEFAULT '',
 created_by uuid REFERENCES users(id), created_by_name text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS material_transaction_reference ON material_transactions(project_id, lower(reference));
CREATE INDEX IF NOT EXISTS material_transaction_date ON material_transactions(project_id, transaction_date);

ALTER TABLE equipment ADD COLUMN IF NOT EXISTS ownership text NOT NULL DEFAULT 'In-house' CHECK(ownership IN ('In-house','Rented'));
ALTER TABLE equipment ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'Machine';
ALTER TABLE equipment ADD COLUMN IF NOT EXISTS make_model text NOT NULL DEFAULT '';
ALTER TABLE equipment ADD COLUMN IF NOT EXISTS owner_supplier text NOT NULL DEFAULT '';
ALTER TABLE equipment ADD COLUMN IF NOT EXISTS rental_basis text CHECK(rental_basis IS NULL OR rental_basis IN ('Hourly','Daily','Monthly'));
ALTER TABLE equipment ADD COLUMN IF NOT EXISTS rental_rate numeric(18,2) NOT NULL DEFAULT 0 CHECK(rental_rate >= 0);
ALTER TABLE equipment ADD COLUMN IF NOT EXISTS operator_name text NOT NULL DEFAULT '';
ALTER TABLE equipment ADD COLUMN IF NOT EXISTS deployed_date date;
ALTER TABLE equipment ADD COLUMN IF NOT EXISTS meter_unit text NOT NULL DEFAULT 'Hours';
ALTER TABLE equipment ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS equipment_logs (
 id uuid PRIMARY KEY, project_id uuid NOT NULL REFERENCES projects(id), equipment_id uuid NOT NULL REFERENCES equipment(id),
 log_date date NOT NULL, status text NOT NULL CHECK(status IN ('Working','Idle','Breakdown','Maintenance','Mobilized','Demobilized')),
 opening_meter numeric NOT NULL CHECK(opening_meter >= 0), closing_meter numeric NOT NULL CHECK(closing_meter >= opening_meter),
 fuel_quantity numeric NOT NULL DEFAULT 0 CHECK(fuel_quantity >= 0), fuel_cost numeric(18,2) NOT NULL DEFAULT 0 CHECK(fuel_cost >= 0),
 rental_charge numeric(18,2) NOT NULL DEFAULT 0 CHECK(rental_charge >= 0), maintenance_cost numeric(18,2) NOT NULL DEFAULT 0 CHECK(maintenance_cost >= 0),
 operator_name text NOT NULL DEFAULT '', work_description text NOT NULL DEFAULT '', reference text NOT NULL,
 created_by uuid REFERENCES users(id), created_by_name text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS equipment_log_reference ON equipment_logs(project_id, lower(reference));
CREATE INDEX IF NOT EXISTS equipment_log_date ON equipment_logs(project_id, log_date);
