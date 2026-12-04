import { createHash } from 'node:crypto';
const canonical = (value) =>
  Array.isArray(value)
    ? value.map(canonical)
    : value && typeof value === 'object'
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, canonical(value[key])]),
        )
      : value;
export function submissionReference(body) {
  if (body.submission_id == null) return null;
  if (
    typeof body.submission_id !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      body.submission_id,
    )
  )
    throw Object.assign(Error('Invalid submission reference'), { status: 400 });
  const { submission_id, ...payload } = body;
  return {
    id: submission_id.toLowerCase(),
    hash: createHash('sha256')
      .update(JSON.stringify(canonical(payload)))
      .digest('hex'),
  };
}
