# Reliability and performance improvements

This change strengthens the existing construction workflows and keeps existing account hashes,
records, permissions and approval rules compatible.

## Changes

- PostgreSQL workflow tests now accept `TEST_DATABASE_URL`, create a uniquely named database,
  and remove that database after verification. CI runs the business workflows and concurrent
  payment/stock scenarios rather than only applying migrations. A Linux helper creates an
  entirely temporary PostgreSQL cluster without reading company credentials.
- Syntax checks and unit/API tests discover source files automatically. ESLint and Prettier
  check the source. Desktop and mobile Chromium tests cover screen loading, report submission
  and independent approval, scoped access, register filters, and document upload/preview.
  Browser fixtures run from a temporary copy of the application, including uploaded files.
- The overview API accepts an explicit register list. Project scope is pushed into SQL for the
  core overview and task queries. Finance and Daily Progress use searchable, dated, scoped
  server pagination with a maximum of 200 records per page. Their totals/exports are clearly
  labelled as applying to the loaded page. Other specialized registers retain existing behavior.
- Screen dependencies load in parallel and only when needed. Page navigation reloads its
  dependencies, clears unused module data, and discards superseded refreshes. Notifications
  load independently from a project-scoped summary instead of requiring every register in
  the browser. Static assets revalidate on navigation.
- Password hashing and verification use asynchronous scrypt with the existing salt/hash
  representation. A regression test covers login overlapping a password change.
  PostgreSQL login/reauthentication counters are shared across instances and expire after
  fifteen minutes; local demo counters remain in memory.
- Operator recovery generates a password once, revokes PostgreSQL sessions and writes a
  security event transactionally. The recovery command is included in the Docker image.
  Local demo recovery requires stopping and restarting the app.
- API responses carry request IDs. Structured logs include request duration, unexpected-error
  stack frames and slow database queries, including transaction queries. Bodies, cookies,
  credentials, SQL parameters and URL query strings are excluded.
- Attention items show the responsible role/person where known, waiting age when recorded,
  and overdue status. Cost reconciliation offers an unresolved-source queue grouped by type.
  Project rows identify calculated versus recorded progress. Field forms distinguish device
  drafts, submissions awaiting confirmation, confirmed saves and unconfirmed submissions.
- Transitive dependency overrides address the audited glob-matcher vulnerability while
  preserving tested spreadsheet export and lint workflows.

## Database changes

`056-shared-auth-throttles.sql` adds shared authentication counters.
`057-register-dates.sql` adds an expense submission timestamp and register indexes. Existing
expense submission times remain null; future expenses receive timestamps. Historical migration
files have not been rewritten. The normal checksum-protected setup/startup process applies
the additions. No company database was migrated during development verification.

## Verification

The implementation was verified under Node 24 using syntax, lint, formatting, unit/API,
desktop/mobile browser and isolated PostgreSQL checks. PostgreSQL verification also starts
the real HTTP server and exercises authentication, scoped overview/register endpoints,
request IDs and operator recovery. See README for the exact commands.

## Deployment boundaries

These changes do not deploy the application or configure hosting, verified email, MFA,
shared object storage, scheduled off-server backups or production alert delivery. The app
still needs a single instance while uploads use a local persistent disk. PostgreSQL tests
and browser checks complement company acceptance and destination restore drills. A full
general ledger, statutory payroll/tax calculations and complete offline synchronization
remain outside the implemented product scope.
