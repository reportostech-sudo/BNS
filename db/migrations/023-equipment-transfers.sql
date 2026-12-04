CREATE TABLE IF NOT EXISTS equipment_transfers (
 id uuid PRIMARY KEY,
 equipment_id uuid NOT NULL REFERENCES equipment(id),
 from_project_id uuid NOT NULL REFERENCES projects(id),
 to_project_id uuid NOT NULL REFERENCES projects(id),
 from_assigned_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
 to_assigned_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
 transfer_date date NOT NULL,
 meter_reading numeric NOT NULL CHECK(meter_reading >= 0),
 reason text NOT NULL DEFAULT '',
 reference text NOT NULL,
 created_by uuid NOT NULL REFERENCES users(id),
 created_by_name text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(from_project_id <> to_project_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS equipment_transfer_reference ON equipment_transfers(lower(reference));
CREATE INDEX IF NOT EXISTS equipment_transfer_asset_date ON equipment_transfers(equipment_id, transfer_date DESC);
