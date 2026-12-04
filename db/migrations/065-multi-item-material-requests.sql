ALTER TABLE procurement_requests
  ADD COLUMN batch_id uuid,
  ADD COLUMN batch_no text,
  ADD COLUMN line_no integer CHECK(line_no IS NULL OR line_no>0);

UPDATE procurement_requests
SET batch_id=id, batch_no=request_no, line_no=1
WHERE batch_id IS NULL;

CREATE INDEX procurement_request_batch ON procurement_requests(batch_id,line_no);
