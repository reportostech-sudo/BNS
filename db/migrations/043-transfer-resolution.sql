ALTER TABLE material_transfers ADD COLUMN returned numeric(18,6) NOT NULL DEFAULT 0 CHECK(returned>=0);
ALTER TABLE material_transfers ADD COLUMN lost numeric(18,6) NOT NULL DEFAULT 0 CHECK(lost>=0);
ALTER TABLE material_transfers ADD CONSTRAINT transfer_resolved_quantity CHECK(received+returned+lost<=quantity);
ALTER TABLE material_transfer_events DROP CONSTRAINT material_transfer_events_action_check;
ALTER TABLE material_transfer_events ADD CONSTRAINT material_transfer_events_action_check CHECK(action IN ('Dispatched','Received','Note','Returned','Loss requested','Loss approved','Loss rejected','Loss cancelled'));
CREATE TABLE material_transfer_losses (
 id uuid PRIMARY KEY, transfer_id uuid NOT NULL REFERENCES material_transfers(id), quantity numeric(18,6) NOT NULL CHECK(quantity>0),
 status text NOT NULL CHECK(status IN ('Pending','Approved','Rejected','Cancelled')),event_date date NOT NULL,note text NOT NULL,
 created_by uuid REFERENCES users(id),created_by_name text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 reviewed_by uuid REFERENCES users(id),reviewed_by_name text,reviewed_at timestamptz,review_note text
);
CREATE INDEX transfer_loss_parent ON material_transfer_losses(transfer_id);
ALTER TABLE material_transfer_events ADD COLUMN loss_id uuid REFERENCES material_transfer_losses(id);
