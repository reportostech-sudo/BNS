ALTER TABLE material_transactions ADD CONSTRAINT material_transaction_id_project_fuel
  UNIQUE (id, project_id);

ALTER TABLE equipment_fuel_requests ADD COLUMN stock_movement_id uuid UNIQUE;
ALTER TABLE equipment_fuel_requests ADD CONSTRAINT equipment_fuel_stock_movement_project
  FOREIGN KEY (stock_movement_id, project_id) REFERENCES material_transactions(id, project_id);
ALTER TABLE equipment_fuel_requests ADD CONSTRAINT equipment_fuel_stock_refill
  CHECK (stock_movement_id IS NULL OR
    (project_id IS NOT NULL AND status = 'Fulfilled' AND refill_amount IS NULL));
