ALTER TABLE equipment_fuel_requests ADD COLUMN IF NOT EXISTS refill_amount numeric(18,2) CHECK(refill_amount IS NULL OR refill_amount >= 0);
ALTER TABLE equipment_fuel_requests ADD COLUMN IF NOT EXISTS invoice_photo jsonb;
