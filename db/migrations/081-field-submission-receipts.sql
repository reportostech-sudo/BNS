CREATE TABLE field_submission_receipts (
  user_id uuid NOT NULL REFERENCES users(id),
  operation text NOT NULL,
  submission_id uuid NOT NULL,
  payload_hash text NOT NULL,
  receipt jsonb NOT NULL,
  PRIMARY KEY(user_id,operation,submission_id)
);
