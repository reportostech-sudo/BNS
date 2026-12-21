ALTER TABLE users ADD COLUMN head_office_accounts boolean NOT NULL DEFAULT false;
ALTER TABLE users ADD CONSTRAINT users_head_office_accountant
  CHECK (NOT head_office_accounts OR role = 'accountant');

-- An accounting entry with no project belongs to Head Office.
ALTER TABLE expenses ALTER COLUMN project_id DROP NOT NULL;
ALTER TABLE bills ALTER COLUMN project_id DROP NOT NULL;
ALTER TABLE payments ALTER COLUMN project_id DROP NOT NULL;
ALTER TABLE journal_vouchers ALTER COLUMN project_id DROP NOT NULL;
ALTER TABLE tds_entries ALTER COLUMN project_id DROP NOT NULL;
ALTER TABLE bank_statement_lines ALTER COLUMN project_id DROP NOT NULL;
ALTER TABLE fixed_assets ALTER COLUMN project_id DROP NOT NULL;
ALTER TABLE asset_depreciation ALTER COLUMN project_id DROP NOT NULL;
ALTER TABLE accounting_adjustments ALTER COLUMN project_id DROP NOT NULL;
