export const ownSubmissionPermission = 'approve:own_submissions';

export function canReviewOwnSubmissions(user) {
  return (
    (user?.effective_permissions ?? user?.permissions)?.includes(ownSubmissionPermission) === true
  );
}

export function canReviewSubmission(user, ...participants) {
  return !participants.includes(user?.id) || canReviewOwnSubmissions(user);
}
