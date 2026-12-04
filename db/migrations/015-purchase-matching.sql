ALTER TABLE bills ADD COLUMN IF NOT EXISTS purchase_order_id uuid REFERENCES purchase_orders(id);
ALTER TABLE bills ADD COLUMN IF NOT EXISTS match_status text;
ALTER TABLE bills ADD COLUMN IF NOT EXISTS match_note text NOT NULL DEFAULT '';
ALTER TABLE bills ADD COLUMN IF NOT EXISTS matched_at timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS one_active_bill_per_purchase_order
 ON bills(purchase_order_id) WHERE purchase_order_id IS NOT NULL AND status <> 'Voided';
CREATE INDEX IF NOT EXISTS bills_purchase_order ON bills(purchase_order_id);
