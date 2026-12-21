ALTER TABLE expenses
  ADD COLUMN funding_source text CHECK (funding_source IN ('site_advance', 'head_office')),
  ADD COLUMN advance_id uuid REFERENCES site_advances(id),
  ADD COLUMN payment_recipient text,
  ADD COLUMN paid_on date,
  ADD COLUMN payment_reference text,
  ADD COLUMN paid_by uuid REFERENCES users(id),
  ADD COLUMN request_hash text;

UPDATE expenses e
SET funding_source = 'site_advance', advance_id = c.advance_id, paid_on = c.expense_date
FROM site_advance_claims c
WHERE e.id = c.expense_id;

INSERT INTO expenses (
  id, project_id, expense_date, category, description, amount, status, submitted_by,
  created_at, reviewed_by, reviewed_at, review_note, funding_source, advance_id
)
SELECT c.id, a.project_id, c.expense_date, 'Site operating expenses',
  c.payee || ' · ' || c.bill_reference || ' · ' || c.description,
  c.amount_minor / 100.0, c.status, a.manager_id, c.created_at, c.reviewed_by, c.reviewed_at,
  c.review_note, 'site_advance', c.advance_id
FROM site_advance_claims c JOIN site_advances a ON a.id = c.advance_id
WHERE c.status IN ('Pending', 'Rejected');

ALTER TABLE expenses
  ADD CONSTRAINT expenses_advance_funding CHECK ((funding_source IS NOT DISTINCT FROM 'site_advance') = (advance_id IS NOT NULL)),
  ADD CONSTRAINT expenses_head_office_recipient CHECK (funding_source IS DISTINCT FROM 'head_office' OR payment_recipient IS NOT NULL),
  ADD CONSTRAINT expenses_paid_only_after_approval CHECK (paid_on IS NULL OR (status = 'Approved' AND funding_source IS NOT NULL)),
  ADD CONSTRAINT expenses_head_office_payment_details CHECK (
    funding_source IS DISTINCT FROM 'head_office' OR
    paid_on IS NULL OR (payment_reference IS NOT NULL AND paid_by IS NOT NULL)
  );
