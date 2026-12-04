# Project cleanup

## Production bundle cleanup — 2026-12-02

- Removed generated `playwright-report/` and `test-results/` output from the workspace.
- Added `npm run build:production` to create isolated runtime bundles in ignored
  `releases/production-*` directories. Source tests and maintenance tools remain available.
- Bundles exclude `.env`, company records, local PostgreSQL, uploads, backups,
  installed dependencies and development/test configuration. Symlink sources are rejected.
- Fixed the Docker allowlist to include `scripts/check-email.js`, which the Dockerfile
  copies, and excluded ESLint/Playwright configuration from the image.
- Excluded generated release directories from formatting and linting.
- Raised the existing minimatch override to `^11.0.8` and refreshed its locked
  dependency, and updated cross-spawn in development tooling. The dependency
  audit reports no known vulnerabilities.
- Added runtime bundle generation to CI checks.
- Applied the existing Prettier rules to `public/procurement-ui.js`.

Company data, credentials and the running local application were preserved. Production
hosting, secrets, HTTPS and recovery validation remain deployment tasks in the runbook.

## Earlier cleanup

Removed only obsolete generated previews, temporary logs and one-off debug/reset scripts. Company data, uploads, database files, credentials, backups, application sources and regression tests were preserved.

Files removed: 31
Bytes removed: 1208856

Removed files:

- accounts-preview.png
- daily-report-media-preview.png
- hourly-daily-wages-preview.png
- labour-preview.png
- login-preview.png
- project-milestone-preview.png
- project-workspace-preview.png
- report-history-preview.png
- scripts\inspect-reset-target.js
- scripts\reset-for-user-testing.js
- security-preview.png
- settings-preview.png
- task-discussion-preview.png
- team-access-preview.png
- tmp\attendance-verification-regression.log
- tmp\cost-control-regression.log
- tmp\material-use-regression.log
- tmp\material-workspace-edit.cjs
- tmp\package-progress-regression.log
- tmp\payroll-regression.log
- tmp\postgres-cutover-regression.log
- tmp\priority-regression.log
- tmp\production-prep-tests.log
- tmp\stage-discussion-regression.log
- tmp\store-workflow-tests.log
- tmp\transfer-correction-check.log
- tmp\transfer-correction-regression.log
- tmp\transfer-resolution-check.log
- tmp\transfer-resolution-regression.log
- tmp\transfers-check.log
- tmp\transfers-regression.log

Production packaging also excludes maintenance/test scripts from the build context and runtime image. Required PDF, Excel and PostgreSQL dependencies remain. Operational error logs and security/audit history were not disabled.
