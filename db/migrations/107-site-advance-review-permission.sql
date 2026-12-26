ALTER TABLE site_advances
  DROP CONSTRAINT site_advances_check,
  ADD CONSTRAINT site_advances_distinct_issuer CHECK (manager_id <> issued_by);
