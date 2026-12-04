ALTER TABLE purchase_orders
 ADD COLUMN cancelled_quantity numeric(18,3) NOT NULL DEFAULT 0 CHECK(cancelled_quantity >= 0 AND cancelled_quantity <= quantity),
 ADD COLUMN balance_note text NOT NULL DEFAULT '',
 ADD COLUMN balance_closed_by_name text,
 ADD COLUMN balance_closed_at timestamptz;
ALTER TABLE goods_receipts
 ADD COLUMN remaining_action text NOT NULL DEFAULT 'Pending' CHECK(remaining_action IN ('Pending','Cancel','Complete')),
 ADD COLUMN remaining_note text NOT NULL DEFAULT '',
 ADD COLUMN expected_delivery_date date,
 ADD COLUMN cancelled_quantity numeric(18,3) NOT NULL DEFAULT 0 CHECK(cancelled_quantity >= 0);
