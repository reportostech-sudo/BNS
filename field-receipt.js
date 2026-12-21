import { submissionReference } from './submission-reference.js';

// Called inside the business write transaction after the caller checks project access.
export async function fieldReceipt(db, user, operation, body) {
  const ref = db && submissionReference(body);
  if (!ref) return null;
  const params = [user.id, operation, ref.id];
  await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [params.join('/')]);
  const prior = (
    await db.query(
      'SELECT payload_hash,receipt FROM field_submission_receipts WHERE user_id=$1 AND operation=$2 AND submission_id=$3',
      params,
    )
  ).rows[0];
  if (prior && prior.payload_hash !== ref.hash)
    throw Object.assign(Error('Submission reference already used with different contents'), {
      status: 409,
    });
  return {
    prior: prior?.receipt,
    async save(receipt) {
      await db.query(
        'INSERT INTO field_submission_receipts(user_id,operation,submission_id,payload_hash,receipt) VALUES($1,$2,$3,$4,$5)',
        [...params, ref.hash, receipt],
      );
    },
  };
}
