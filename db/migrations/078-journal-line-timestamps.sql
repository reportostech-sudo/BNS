-- Shared accounting inserts attach creation timestamps to every immutable ledger row.
-- The original journal_lines migration omitted this column, causing PostgreSQL bill
-- posting to fail while the in-memory implementation continued to work.
ALTER TABLE journal_lines
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
