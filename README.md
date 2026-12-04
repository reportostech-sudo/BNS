# Nirman · Construction OS

A local web application for a multi-project construction business in Nepal. Node.js serves a responsive browser interface and JSON API; PostgreSQL stores production records. No paid service is required.

## Outbound email setup

Directors can open **Settings → Email / SMTP** to enable email, select development
preview or SMTP, and save sender/server/port/username/password. **Test connection**
uses saved settings without sending; **Send test to my email** uses the signed-in
director's account address (preview mode captures it locally). Tests are limited to
one per account every ten seconds. Save changes before testing.

Saved settings override `.env` email values and take effect immediately. They persist in
private `data/email-settings.json` with owner-only permissions, including the SMTP secret;
the API returns only whether a password is configured. Keep this file on the persistent
server disk, restrict operator access, and back it up separately as a secret. Ordinary
business recovery archives do not include it. A blank password preserves the existing
secret; select Remove saved SMTP password to clear it. The CLI checks use saved settings too.

For development without a domain or SMTP account, use these values in `.env`:

```dotenv
EMAIL_ENABLED=true
EMAIL_TRANSPORT=preview
EMAIL_FROM=notifications@nirman.test
```

Run `npm run email:check`, then `npm run email:preview` on Node 24. The latter writes
four sample message JSON files into ignored, private `data/email-preview/`; inspect them
locally. Nothing is delivered externally, no account changes, and sample reset/invitation
messages contain no usable tokens. This mode tests message capture only, not SMTP,
inbox delivery or application workflows. It is rejected when `NODE_ENV=production`.
Preview files can contain private content when used by future workflows; remove them
when no longer needed and never expose this directory as public web assets.

The shared SMTP service is in `email.js`. Email is disabled by default. This is transport
setup only: approval reminder delivery, invitations, self-service password reset links and
document sending are not yet connected to application workflows. Existing reminders remain
in-app and existing password recovery remains administrator/operator managed.

1. Choose a mail provider that supplies authenticated SMTP and verify a company sender
   address/domain there. Provisioning a company inbox is a separate provider task.
2. Set these values in the private `.env` file for local use, or in hosting secrets for production:

   ```dotenv
   EMAIL_ENABLED=true
   EMAIL_TRANSPORT=smtp
   EMAIL_FROM=notifications@your-company-domain.example
   SMTP_HOST=smtp.your-provider.example
   SMTP_PORT=587
   SMTP_USER=your-provider-username
   SMTP_PASSWORD=your-provider-smtp-secret
   ```

3. Publish the provider's SPF and DKIM DNS records and configure DMARC. Use the provider's
   exact values; do not create multiple SPF records for the same domain. See
   [Google's sender guidelines](https://support.google.com/mail/answer/81126).
4. On Node 24, run `npm run email:check`. For production-injected environment variables,
   run `node scripts/check-email.js`. This checks connection, TLS and authentication without
   sending mail; success does not prove sender authorization or inbox delivery.

Port 587 requires STARTTLS; port 465 uses TLS from connection establishment. Certificate
validation is always enabled. Keep credentials out of browser settings, source control and
chat. The service accepts one recipient and a plain-text body and uses the configured sender.
It does not accept arbitrary file/URL attachments. Document delivery should use a reviewed,
project-authorized export or authenticated link when that workflow is implemented.

Before enabling all email workflows, add a durable PostgreSQL outbox with retry/backoff and
duplicate suppression, a worker that runs without an open browser, permission-scoped reminder
recipients, notification preferences, delivery status, and audited document dispatch. Invitations
and password resets also need expiring single-use hashed tokens, request throttling, neutral
responses that do not expose account existence, and session revocation after password reset.
All action links must use the configured HTTPS `PUBLIC_ORIGIN` and recheck authorization.
SMTP acceptance must be tracked separately from actual delivery/bounces.

## Production preparation

Run `npm run build:production` to create a fresh runtime bundle under
`releases/production-*`. It includes application modules, public assets, SQL migrations,
locked dependency manifests, Docker files, production environment template, the deployment
runbook and password-recovery/email-check commands. Credentials, local databases, uploads,
backups, installed dependencies, tests and development tools are excluded. The source
workspace retains its tests and maintenance tools for ongoing development.

On the deployment host, use Node.js 24, run `npm ci --omit=dev --ignore-scripts` in the
bundle, supply production environment variables, then run `npm run start:production`.
Alternatively, build the included Dockerfile. Follow the runbook for persistent storage,
HTTPS, database migration and backup requirements. A runtime bundle is not a data backup.

See [deployment-runbook.md](docs/deployment-runbook.md) for the Docker/Render staging template, CI, persistent uploads, HTTPS, trusted proxy configuration, health checks and release procedure. These files prepare deployment; they do not provision hosting or certify a completed production rollout. The local Windows PostgreSQL startup/recovery helpers must not be used as Linux production deployment commands.

## Run the demo

Node.js 24 LTS is the deployment target. Run `npm install`, then `npm run dev`. Open http://localhost:3000. To access the app from other devices on the same trusted Wi-Fi/LAN, set `HOST=0.0.0.0` in `.env`, restart the app, and open `http://<computer-local-IP>:3000` from the other device (for example, `http://192.168.1.25:3000`). Find the computer's local IP with `hostname -I` on Linux or `ipconfig` on Windows. Allow inbound TCP port 3000 in the computer's firewall only on a private network if needed; do not configure internet/port forwarding to this demo server. The local preview uses sample road, water supply, and building projects and requires login. Run `node scripts/create-local-admin.js` once to create an administrator; it prints a generated password once. User accounts and project assignments are stored with password hashes in ignored data/users.json. Accounts records are stored in data/commerce.json. Other site records remain demo data and reset on restart. Use PostgreSQL for production.

## Connect PostgreSQL

1. Install/start PostgreSQL 15 or newer and create a dedicated database: `createdb -U postgres nirman`.
2. Copy `.env.example` to `.env`. Set your database connection string, administrator email, a unique administrator password of at least 12 characters, and a random session secret. Keep `.env` private.
3. Run `npm run db:setup` to apply `db/schema.sql`.
4. Run `npm start`. The first start creates the configured administrator. Sign in at http://localhost:3000.
5. Create your real projects, then add users in Settings & access and select their project assignments (Ctrl/Cmd-click for several). Accounts without assignments see no project records. Other directors have all-project access.

Production starts with empty business data. The administrator can create projects and staff, then site users can enter records. Changing ADMIN_PASSWORD after initial creation does not reset an existing account. Authorized server operators can use the recovery command documented below.

## Project management improvements

The current implementation includes project work packages built on BOQ cost codes and a dashboard attention panel. See [management-improvements.md](docs/management-improvements.md) for operating instructions, current limits and the remaining rollout sequence. Some older module descriptions below predate later additions; use that implementation note for the new work-package scope.

## Included workflows

### Individual labour attendance, work status and wage payments

Open **Labour & attendance**, or `/#labour`. Add project-enrolled workers with a unique code, trade, contact information, agreed daily wage, standard day length and agreed overtime hourly rate. Daily attendance supports Present, Half day, Absent, Paid leave and Unpaid leave, plus working/idle/completed status and work notes. Wage calculations prorate the daily rate by recorded regular hours, add overtime at the agreed hourly rate, and apply entered allowances/deductions. A deduction needs a reason. Absent/unpaid-leave records earn zero. Paid leave earns the rate for the entered regular hours. These are operational wage records, not statutory payroll calculations.

Daily muster lets the site team mark up to 100 selected workers together. The whole submission succeeds or fails as a unit, and duplicate attendance for a worker/date is blocked. Wage rates and standard hours are saved on each attendance record: changing a worker's current rate does not rewrite history. Voiding requires separate permission and a reason, preserves the original entry, and removes its effect. An attendance correction is entered again after voiding the original.

Record wage payments or advances with date, amount, method and unique reference. They update the worker ledger immediately. Period reports show opening balance, wages, payments and closing balance. Negative balances are advances/credit; positive balances are wages due. Worker ledgers can be exported and printed. Payments are records of payments already made; the app does not transfer funds. Individual labour payments remain in the labour ledger and are not automatically entered a second time in Accounts or expense requests.

Managers/HR can manage labour and wages; supervisors can manage basic profiles and attendance without seeing wage/payment fields. New workers created by a supervisor have a zero rate until an authorized manager/HR/accountant sets the rate. Accountants/directors can record payments by default. All access is restricted to assigned projects, with separate wage visibility/payment/void permissions configurable under Settings & access. A new project requires a separate worker enrolment; history stays with the original project. This is staff-managed tracking, not a worker self-service login or biometric attendance system.

Earlier group attendance is preserved under Group summaries; it is not counted in individual earnings. The dashboard uses individual attendance for today when available and otherwise labels the older group estimate. PostgreSQL migration `006-labour.sql` runs on setup/startup; local labour records and correction audit entries persist in ignored `data/labour.json`. Production PostgreSQL and company payroll policy still require validation. Tax, SSF/PF, payroll approvals, monthly salaries, payslip signatures and statutory deductions are not automatically calculated.

### Accounts: parties, purchase/sales bills, payments

Open **Accounts** in the sidebar, or visit `http://localhost:3000/#accounts` (use your running port). Accounts includes a company party master (suppliers, clients, subcontractors, others), editable contact/PAN information, purchase and sales bill line items, draft editing, posting, discounts and manually entered tax rates, due dates, printable internal bill records, payment and receipt vouchers, partial settlement, unallocated advances and later allocation, party ledgers, outstanding balances, and CSV exports. Payment records do not transfer money. Amounts use two-decimal NPR rounding on the server; quantities support three decimals. Tax is calculated on the subtotal after discount, with rounding per line and on bill tax.

Bills belong to a single project and party. Drafts do not affect balances. Posting freezes bill content. Voids preserve records and require a reason. A settled bill cannot be voided while it has active payment allocations. Voiding a payment reopens linked bill balances. Payment reference numbers are unique; sales bill numbers are unique company-wide; purchase bill numbers are unique per party. Bills cannot be overpaid through allocations. One payment can be allocated across several matching bills; each allocation requires the same party, project and payment direction. Accounts permissions are configurable in Management → Staff & teams → Users & logins. Managers default to accounts viewing, party maintenance and draft bill creation; accountants additionally default to bill posting and recording payments. Voiding is a separate permission, granted by default only to directors. Party contact details are shared with accounts users; transaction amounts and balances respect assigned projects.

PostgreSQL migration `db/migrations/003-commerce.sql` runs during setup and startup. Production writes and audit logs use database transactions, with party-row locking to serialize settlements and prevent concurrent over-allocation. In demo mode, accounts data and project references persist in ignored `data/commerce.json` using atomic file replacement. Other demo site records reset at restart; local user accounts now persist. Back up the data folder if you use the local preview, and use PostgreSQL for company deployment. Existing expense requests remain separate from the new bills/payment records; entering the same transaction in both places will not reconcile them automatically.

This is an operational accounts register, not a full general ledger or tax filing system. Opening balances, credit/debit notes, purchase returns, TDS/retention, bank reconciliation, bank integrations, attachments, statutory invoice numbering/validation, stock movements from purchase bills, and accounting journal entries are not implemented. The printed bill is an internal record; verify statutory fields and rates before external issue. PostgreSQL integration must be verified against your configured database before company rollout.

Company branding is editable under Settings & access → Company name & logo. Directors can save a company name, tagline, and PNG/JPEG/WebP logo up to 500 KB. Production stores branding in PostgreSQL `company_settings`; demo mode stores branding in ignored `data/branding.json`, so branding survives demo restarts. The top-left menu button switches between an expanded Gmail-style navigation and an icon rail; its preference is remembered per browser. Text and form controls have been enlarged for readability.

- Portfolio dashboard with budget-weighted physical progress, province coverage, workforce, stock warnings, and approval inbox.
- Road, water supply, and building project registers with contracts, locations, managers, dates, budgets, progress targets, and project details.
- Daily reports with activity, quantity/unit, workforce, weather, notes, submission, approval/rejection.
- Head-office/site staff directory, trade-level labour attendance and estimated wages normalized to an eight-hour day.
- Opening material inventory with minimum stock alerts; equipment register with meter hours and operating status.
- Expense requests and approvals; task assignment and completion; filtered CSV exports.
- Administrator-created users, seven roles, project membership checks, server-side validation, scrypt password hashing, rate-limited login, HTTP-only sessions, origin checks, and create/review audit records in PostgreSQL.

## Permission model

Directors administer the company. Project managers manage assigned sites and review reports/expenses. Engineers record work, labour, equipment, and tasks. Accountants record/review expenses. Storekeepers record material inventory. HR records staff/attendance. Financial expense records are returned only to directors, project managers, and accountants. Contract summary fields require the separate project-value permission. Recorded expenditure requires expense visibility. A user cannot approve their own daily report or expense in PostgreSQL mode. Demo director can review sample submissions.

## Validation

Use Node 24. Run `npm ci`, `npm run check`, `npm run lint`, `npm run format:check` and `npm test`. Tests are discovered automatically under `tests/*.test.js`. Browser workflows run with `npx playwright install chromium` then `npm run test:browser`; they use a temporary copy of the app and isolated uploads, on desktop and mobile Chromium.

For database workflows, point `TEST_DATABASE_URL` at a disposable PostgreSQL cluster whose user can create test databases, then run `npm run test:postgres`. The runner creates a uniquely named test database, covers payroll, payment/stock concurrency, procurement, documents, scope and throttles, and drops only that database. It does not use `DATABASE_URL` in this mode. On Linux with PostgreSQL 16 binaries, `node scripts/run-postgres-tests.js` starts and removes a temporary cluster without reading company credentials; set `POSTGRES_BIN` for another binary directory. CI runs these checks plus the production image build. A passing CI run does not replace acceptance against company policy and the intended hosting environment.

Finance and Daily Progress search, date and project filters run on the server, with up to 200 rows per page. Totals and exports on those screens cover the loaded page. Other screens retain their existing register behavior. `GET /api/records/:table` supports `project_id`, `from`, `to`, `search`, `limit` and `offset`, enforces assigned projects and existing permissions, and strips private attachment paths. Materials/equipment retain their specialized resource endpoints.

## Current scope and rollout requirements

This is an operational construction workspace. The capability table below is the current implementation reference; older module notes describe historical rollout stages.

| Area | Implemented | Remaining limits |
| --- | --- | --- |
| Planning | Work packages, BOQ quantities, measurements, weighted progress, timelines and stage discussions | Progress is an operational estimate; certified valuation requires company review |
| Materials | Receipts/issues, stock ledgers, purchase orders, partial deliveries, custody, consumption, transfers and corrections | Controlled custody and transfer workflows require PostgreSQL |
| Labour | Individual attendance, verification, daily/hourly wages, advances and independently approved payroll batches | No biometric collection or automatic statutory payroll calculation |
| Accounts | Bills, payment allocation, party ledgers, invoice matching and cost-source reconciliation | No complete general ledger or statutory tax filing |
| Evidence | Authenticated project documents, revisions, report media, quality and safety evidence | Uploaded files remain on the server filesystem |
| Field use | Responsive forms, device text drafts, submission confirmation and retry references | No full offline synchronization; files and financial amounts are not saved in drafts |
| Access | Project assignments, independent permissions, hashed sessions, CSRF, asynchronous password hashing and shared PostgreSQL login throttles | MFA/passkeys and verified-email self-service recovery are not implemented |

Use PostgreSQL for company records. Configure HTTPS, secure cookies, supervised startup, least-privilege database access, matching database/media backups, restore drills and company acceptance before rollout. PostgreSQL sessions persist across restarts; local demo sessions end when Node restarts. Both enforce idle and absolute deadlines. Unexpected API errors return a request ID that can be correlated with structured logs.

Authorized server operators can recover an account with `node --env-file=.env scripts/reset-password.js user@example.com`. PostgreSQL recovery updates the password, revokes sessions and records a security event atomically. For local demo recovery, stop the application first, run the command, then restart. A generated password is printed once and must be delivered privately; the owner should change it in Profile. The command never accepts a password in shell arguments.

The application binds to localhost by default. To make it available on a trusted office LAN, set `HOST=0.0.0.0`, keep authentication enabled, allow the selected TCP port through the host firewall for the private network only, and open `http://<server-private-ip>:<port>` from another device. Do not expose the Node port directly to the public internet; use HTTPS through a reverse proxy for wider access. No hosted deployment or live company database is configured automatically. Keep a secure database backup schedule and test restoration before storing company records.

## Team accounts and custom permissions

Directors can add staff login accounts in Management → Staff & teams → Users & logins, assign projects, select individual permissions, edit access, and deactivate accounts. Role defaults can be restored in the account editor. Supervisors default to daily reports, attendance, materials, equipment and tasks. Managers also receive finance and approval permissions. A user cannot approve their own submission. Access changes apply on the next request, including existing sessions. Local accounts now persist in data/users.json; production accounts persist in PostgreSQL. The migration db/migrations/002-user-access.sql runs on startup and database setup. PostgreSQL integration still requires validation against your configured database.


## Login and logout

All modes now require login. Username or email can be used. The local bootstrap administrator has username admin and full director permissions. node scripts/create-local-admin.js creates it once and prints the generated password; rerunning does not change an existing admin password. Passwords are hashed using scrypt and sessions use HttpOnly/SameSite cookies, expire after eight hours, and are invalidated on logout (local sessions also end on server restart). The Log out button is available in the top bar and the sidebar sign-out control. User accounts and project assignments persist locally; do not delete data/users.json. In PostgreSQL mode, ADMIN_USERNAME (default admin) aliases the configured ADMIN_EMAIL administrator. Protect data backups; operator password recovery is documented above. Verified-email self-service recovery remains a future feature.

## Profile, password and session security

Open My profile & security in the sidebar, or /#profile. Every user can edit their own name, job title, phone, email and optional username. Role/permissions cannot be changed through this endpoint. Changing email or username requires the current password and signs out other sessions. Password changes require the current password and matching new password (12–128 characters; obvious weak values rejected), prevent immediate reuse, and sign out all sessions including the current one. Password version checks invalidate stale sessions even if a concurrent login overlaps the password change.

Users can view their own active sessions, revoke one session, log out other sessions, or log out everywhere. Logging out other/all sessions requires the current password. Sessions have a 30-minute idle timeout, an eight-hour absolute deadline, and a maximum of ten active sessions per user. Browser inactivity locks the workspace, and logout broadcasts to other tabs in the same browser. Session tokens are hashed before server-side storage. PostgreSQL sessions persist in auth_sessions; local sessions are held in memory and expire on server restart. User accounts, profile changes, password hashes and local security events persist under data/.

Security events include sign-ins/failures, reauthentication failures, profile/password changes and session revocations. Each user sees only their own last thirty events. Local storage retains the most recent 2,000 events company-wide; PostgreSQL retention is an operational policy to configure. Browser JSON mutations require a session CSRF token when Origin is present, in addition to same-origin checks, strict SameSite cookies and JSON-only request bodies. Security headers prevent framing, restrict browser capabilities, restrict forms/base URLs and apply HSTS when COOKIE_SECURE=true. Failed login counters limit attempts by identifier and IP; reauthentication is throttled. Deactivated accounts cannot retain valid sessions.

Remaining rollout work: MFA/passkeys, verified-email/password-recovery delivery, shared upload storage before multiple app instances, company-specific PostgreSQL acceptance, HTTPS and secure-cookie deployment, and an independent security review. The local preview is not a substitute for a production security assessment. No real user password is changed during automated tests.

## Optional project value access

Directors control the View project contract values and portfolio total permission under Settings & access → Team accounts & permissions → Edit access. Project managers (and other non-director roles) do not get it by default. Explicitly enable the checkbox to reveal contract values for assigned projects, or disable it to remove them. Directors always have full visibility. The user register shows whether project values are visible or hidden for each account.

Without this permission, the API omits project budget fields, the dashboard replaces the contract-total card with an operational health card, project tables/details omit contract amounts, and CSV export excludes budget columns. Overall progress becomes an unweighted average instead of using hidden contract weights. Existing sessions are checked against current permissions on every API request, and browser activity checks refresh cached data when permissions change. Previously viewed or downloaded data cannot be recalled. Accounts/bills, expenses (including recorded expenditure), and labour wage visibility are separately controlled; hiding contract values does not revoke those independent permissions. Creating projects requires project-value access. No database migration is needed for this permission.

## Daily report details and revision history

Click a report title in Daily progress, Approvals, dashboard attention cards, or project details. The detail view shows submission, latest update and review identities/timestamps, complete work details, and a chronological action history. Assigned project managers and directors can view it within the normal project scope. Pending reports can be edited by the submitter or a director/project manager with report-entry permission. Each edit preserves the changed fields, name, role and revision snapshot. Review is limited to authorized users other than the submitter and latest editor. Reviewed reports are locked; stale versions and duplicate concurrent decisions are rejected.

New reports and all later changes/reviews are tracked. Legacy or sample reports may lack earlier names/timestamps and are labelled not recorded rather than fabricated. Local daily reports and history now persist in data/daily-reports.json; PostgreSQL uses daily_reports and daily_report_events via migration 007-report-history.sql. Record and history writes are transactional in PostgreSQL. Test fixtures run separately from real user data. PostgreSQL integration still requires company-environment verification.


## Task discussions and report attachments

Click a task title to view task details, who created/updated/completed it, revision history, and its discussion. Directors, project managers, site supervisors and engineers can participate by default; directors can separately grant or remove Participate in task discussions in account permissions. Project assignments govern task and chat access. Messages preserve author name, role and Nepal timestamp. Active task discussions refresh every ten seconds; idle/hidden tabs stop polling. Messages cannot be edited or deleted through the app.

Mark a task completed to include it automatically in the next daily report for the same project with a report date on or after completion. The report form lists eligible completed tasks. Task details also allow attachment to an existing editable pending report. A saved attachment contains task details, completion identity, discussion and task history at attachment time. Later chat remains on the task and cannot rewrite the saved report copy. Attached task details are locked; rejected-report tasks can be reopened or included in a replacement report. Earlier completed sample tasks without a recorded completion timestamp require manual attachment rather than an invented completion date.

Task/report changes share a transaction so failed attachments leave no partial report or task links. Tasks, chat, report snapshots and histories persist together in data/daily-reports.json in local mode. PostgreSQL migration 008-task-discussions.sql adds task messages/events and JSON report snapshots; PostgreSQL integration requires validation against the configured company database. Local tests verify access, actor attribution, stale revisions, immutable snapshots, duplicate prevention, rejected-report resubmission and rollback.

## Project workspace

Workspace navigation uses URL routes so reloading preserves the current main page.
Project links also retain the selected project section and date range. Browser Back
and Forward reload the appropriate screen data; unavailable pages or projects fall
back to an accessible view after permission checks.

In a project's **Activity** tab, select an activity title to open its source record.
Reports and tasks open their existing detail views, and documents open the revision
listed in the activity. Other operational entries open record details without losing
the activity category or date filters. Access follows existing project and feature permissions.

Open a project name or View details in Projects or the dashboard portfolio. The expanded view brings together physical progress against plan, approved work quantities by unit, all daily reports with review history, tasks and discussions, assigned staff and user accounts (directors), labour attendance/working status and hours, material stock and purchase line items, equipment readings, and permitted expenses, bills and payments. Project scope and existing independent financial permissions are retained. Date filters apply to reports, attendance and dated financial entries; current registers and tasks remain visible across all dates. Refresh records reloads data without closing the project view.

Physical progress remains the recorded project percentage. Mixed quantities and task counts do not change it automatically. Group attendance estimates are separate from individual wage records; expense, purchase and wage registers are not added into a duplicate cost total. Equipment hours are cumulative readings, material stock is not a consumption ledger, and staff clock-in/out timesheets are not part of the current register. These limitations are stated in the relevant views.

## Hourly and daily labour wages

Add/edit a worker and select Wage basis: Daily or Hourly. Daily workers use the agreed daily wage prorated by recorded regular hours / standard hours; hourly workers use hourly rate × recorded regular hours. Overtime uses the separately agreed overtime hourly rate for either basis. Regular hours must fit the agreed standard day (half-day entries allow up to half of it), with total regular + overtime at most 24 hours. Paid leave uses the same basis for the recorded paid hours; absent/unpaid leave earns zero. Allowances/deductions and existing rounding rules apply.

Existing workers and attendance without a basis are treated as Daily. Migration 009-hourly-labour.sql adds basis/hourly rate to workers and attendance without recalculating past earned wages. Every new attendance entry snapshots both wage basis and rates. Changing a worker's basis/rate affects future entries only. Workers, attendance, project labour register and CSV show the chosen basis/rate; hourly rates are hidden without wage permission. Payments, advances and worker ledgers continue to work with either basis. PostgreSQL integration still requires environment verification.

## Project milestone timeline

Open Projects → a project name → Timeline. Directors and project managers can add/update milestones by default; the Create and update project milestones permission is independently assignable. A milestone has a name, planned start/finish within project dates, measured completion (0–100), work weight, notes, and optional planned cost (expense visibility required). Dates may overlap. The schedule visualizes stage spans within the project, weighted actual/expected progress, overdue stages, and behind-plan status. Expected progress assumes linear work between stage dates as of today's Nepal date. Timeline progress does not rewrite the project's separate recorded physical percentage. Changes preserve actor name/role, timestamps and revision snapshots; stale updates fail.

Select an optional project milestone when submitting an expense in Finance or a daily progress report. Cross-project links are rejected. Each stage shows linked reports and, with expense visibility, planned cost, approved/pending expenses, budget remaining, and before/during/after-stage timing. Expense review still requires a different authorized user. Stage costs use expense entries only; bills and wage ledgers are not double-counted. Existing unlinked records stay general project records. Timeline and expense writes persist atomically in data/timeline.json locally; migration 010-project-timeline.sql supplies PostgreSQL tables/links. PostgreSQL environment validation is still required before production rollout.

## Optional report quantities and site media

Daily report quantity/unit are optional. A unit is required only when a quantity (including zero) is provided. Unmeasured reports display Not recorded and do not contribute to quantity totals. Title/activity, date, worker count and weather remain required; site notes hold the work completion details.

New reports and pending report edits accept JPG/PNG/WebP photos and MP4/WebM videos: up to six files per submission, 20 MB combined, and twelve attachments total per report. Files are signature checked, saved under random names in data/report-media/, and exposed only through authenticated project-scoped endpoints. Image galleries and video controls appear below report notes. Range responses support video seeking. Names, sizes, upload timestamps and attachment metadata are retained in report revisions; edits append files and reviewed reports remain locked. Failed transactions remove newly written files. Back up report-media/ together with report metadata/database; it is private server filesystem storage even in PostgreSQL mode. External object storage, antivirus/transcoding and large/resumable uploads are not configured. Migration 011-report-media.sql makes quantities nullable and adds JSON attachment metadata. PostgreSQL deployment validation remains required.
## In-house AI assistant

The application can draft daily reports through a private OpenAI-compatible model server. Sign in as a director, open **Settings & access**, and configure **In-house AI assistant** with a private endpoint such as `http://127.0.0.1:8080/v1`, its loaded model name, and the preferred response language. Use **Test connection** before enabling report drafting.

After it is enabled, a user who has permission to create daily reports can open **Add daily report**, select a project and date, enter a plain-language site update, and choose **Generate draft**. The generated activity, optional measurement, worker count, weather, and notes remain editable and are not saved until the user submits the normal report form.

Security controls:

- AI endpoints are limited to localhost and private IPv4 office-network addresses.
- The server supplies only role-scoped operational context for the selected project.
- Contract values, payments, wages, phone numbers, credentials, and unrestricted SQL access are excluded.
- Structured model output is validated before it reaches the form.
- Settings changes, connection tests, and draft generation are recorded in the AI audit trail.
- AI output never approves reports, changes stock, posts accounts, or saves a report automatically.

PostgreSQL installations create `ai_settings` and `ai_audit_events` through migration `019-ai-assistant.sql` during server startup. Protect the model server with the office firewall. Keep any future model-server token in a server-side environment secret rather than in browser settings.


Local PostgreSQL deployment and verified cutover: see [docs/local-postgresql.md](docs/local-postgresql.md). Use `npm start` to start the managed database and application. Existing login credentials remain valid.

Staff & teams separates **Users & logins** (administrator-only login accounts, roles, project assignments and permissions) from the **Staff register** (contact/employment records). New accounts sign in using their email and the password set during creation. Adding a staff register record does not automatically grant login access. Settings retains company configuration and recovery tools.

## Personal dashboard layouts

Open **Dashboard → Customize dashboard** to show/hide sections, rearrange them by dragging or
using the up/down buttons, and select half or full width. Half-width sections stack on phones.
Choose **Save layout** to apply your changes. **Cancel** keeps your existing dashboard;
**Restore defaults** restores the standard sections, order and widths in the editor, then
**Save layout** applies them. You can hide every section and still reopen customization.
Hidden dashboard alerts remain in Notifications.

Layouts belong to the signed-in account and load on other browsers/devices after refresh.
Only sections available under your current permissions appear in the editor. Layout choices
cannot grant access to projects or financial information. A concurrent edit from another tab
or device is rejected with a reload message instead of silently overwriting the other layout.

PostgreSQL migration `058-dashboard-layouts.sql` stores personal layouts separately from user
access settings. Local mode persists them in ignored `data/dashboard-layouts.json`, included
in local backups. New accounts start with the default layout.

## Workspace search and approval reminders

Use **Search** in the top bar, or **Ctrl/⌘ K**, to find projects, tasks, daily reports, workers,
equipment, documents, bills, materials and expenses. Enter at least two characters; use the
category and project filters to narrow results. Search matches names, codes, references and
other visible record text. Select a result to open its existing view. Results respect current
project and feature permissions; drivers/operators see only assigned equipment. Search
results omit wages, amounts, phone numbers, private file paths and credentials. Close an
open editor before using the keyboard shortcut so unfinished work stays intact.

Open **Reminders** in the top bar to review **All pending**, **Overdue** or **Escalated** items.
The default policy flags reviews after **24 hours** and escalates them after **72 hours**.
Directors can change these values under **Reminders → Reminder timings**; escalation must
be later than the first reminder. Authorized reviewers, including managers/directors in
assigned projects, see escalation flags. Existing independent approval rules still apply.
Reviewed records disappear from the queue on refresh. Records without a known submission
instant are labelled honestly rather than assigned an invented waiting age.

These are in-app reminders. The visible workspace checks for updates about once a minute
when no editor or notification menu is open; **Refresh** checks immediately. Marking a
notification read does not approve its record. Overdue/escalated review notifications become
unread again on the next Nepal calendar day until resolved. Email/SMS delivery and reminders
outside an active workspace are not configured.

Migration `059-approval-reminders.sql` stores the company policy and its update identity.
PostgreSQL policy changes are audited transactionally. Local mode persists policy in ignored
`data/approval-reminders.json`, included in local recovery archives. Pending reviews remain
in their original registers; there is no second approval state to reconcile.
