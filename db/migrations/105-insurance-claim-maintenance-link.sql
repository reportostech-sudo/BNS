ALTER TABLE equipment_insurance_claims
  ADD COLUMN maintenance_request_id uuid UNIQUE REFERENCES equipment_maintenance_requests(id);
