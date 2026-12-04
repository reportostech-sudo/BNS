ALTER TABLE procurement_requests DROP CONSTRAINT IF EXISTS procurement_requests_status_check;
UPDATE procurement_requests SET status='Pending Verification' WHERE status='Pending';
ALTER TABLE procurement_requests
  ADD CONSTRAINT procurement_requests_status_check
  CHECK(status IN ('Pending Verification','Head Office Review','Approved','Rejected'));

ALTER TABLE procurement_requests
  ADD COLUMN verified_quantity numeric(18,3) CHECK(verified_quantity IS NULL OR verified_quantity>0),
  ADD COLUMN verified_by uuid REFERENCES users(id),
  ADD COLUMN verified_by_name text,
  ADD COLUMN verified_at timestamptz,
  ADD COLUMN verification_note text NOT NULL DEFAULT '',
  ADD COLUMN approved_quantity numeric(18,3) CHECK(approved_quantity IS NULL OR approved_quantity>0);

UPDATE procurement_requests
SET approved_quantity=quantity,
    verified_quantity=quantity
WHERE status='Approved';
