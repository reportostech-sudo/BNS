ALTER TABLE equipment_logs ADD COLUMN IF NOT EXISTS rental_income numeric(18,2) NOT NULL DEFAULT 0 CHECK(rental_income >= 0);
ALTER TABLE equipment_logs ADD COLUMN IF NOT EXISTS maintenance_details text NOT NULL DEFAULT '';
ALTER TABLE equipment_logs ADD COLUMN IF NOT EXISTS next_service_date date;
ALTER TABLE equipment_logs ADD COLUMN IF NOT EXISTS next_service_meter numeric CHECK(next_service_meter IS NULL OR next_service_meter >= 0);
