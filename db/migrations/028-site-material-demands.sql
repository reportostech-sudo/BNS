ALTER TABLE procurement_requests ADD COLUMN IF NOT EXISTS priority text NOT NULL DEFAULT 'Normal' CHECK(priority IN ('Normal','Urgent','Work stopped'));
ALTER TABLE procurement_requests ADD COLUMN IF NOT EXISTS work_reference text NOT NULL DEFAULT '';
ALTER TABLE material_transactions ADD COLUMN IF NOT EXISTS request_id uuid REFERENCES procurement_requests(id);
