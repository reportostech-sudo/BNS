ALTER TABLE material_transfer_events DROP CONSTRAINT material_transfer_events_action_check;
ALTER TABLE material_transfer_events ADD CONSTRAINT material_transfer_events_action_check CHECK(action IN ('Dispatched','Received','Note','Returned','Loss requested','Loss approved','Loss rejected','Loss cancelled','Correction requested','Correction rejected','Correction cancelled','Receipt reversed','Return reversed','Loss reversed'));
ALTER TABLE material_transfer_losses DROP CONSTRAINT material_transfer_losses_status_check;
ALTER TABLE material_transfer_losses ADD CONSTRAINT material_transfer_losses_status_check CHECK(status IN ('Pending','Approved','Rejected','Cancelled','Reversed'));
CREATE TABLE material_transfer_corrections (
 id uuid PRIMARY KEY,transfer_id uuid NOT NULL REFERENCES material_transfers(id),event_id uuid NOT NULL REFERENCES material_transfer_events(id),
 project_id uuid NOT NULL REFERENCES projects(id),quantity numeric(18,6) NOT NULL CHECK(quantity>0),status text NOT NULL CHECK(status IN ('Pending','Approved','Rejected','Cancelled')),
 event_date date NOT NULL,note text NOT NULL,created_by uuid REFERENCES users(id),created_by_name text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 reviewed_by uuid REFERENCES users(id),reviewed_by_name text,reviewed_at timestamptz,review_note text
);
CREATE UNIQUE INDEX transfer_correction_active ON material_transfer_corrections(event_id) WHERE status IN ('Pending','Approved');
ALTER TABLE material_transfer_events ADD COLUMN correction_id uuid REFERENCES material_transfer_corrections(id);
