ALTER TABLE bank_accounts ADD COLUMN account_number text;
ALTER TABLE bank_accounts ADD CONSTRAINT bank_account_number_matches_mask
  CHECK (
    account_number IS NULL OR (
      account_number ~ '^[0-9]{5,34}$' AND right(account_number, 4) = last_four
    )
  );
