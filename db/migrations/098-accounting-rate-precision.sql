ALTER TABLE bills
  ALTER COLUMN tax_rate TYPE numeric(6,3),
  ALTER COLUMN input_tax_claimable TYPE numeric(6,3);
