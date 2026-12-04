# Project management improvements

## Delivered in this phase

Existing BOQ cost codes now also serve as project work packages. Open a project and choose **Work packages**. Imported BOQ sections appear automatically. Managers with BOQ management permission can create packages with an optional existing parent, such as Building → Basement → Reinforcement.

Managers with BOQ or timeline management permission can allocate existing project tasks, daily reports, material movements, equipment logs, expense-register entries, material requests and purchase orders. Each whole record can belong to one package. Allocations can be moved or removed, and the server verifies project membership and record visibility. Existing business records and approvals are not rewritten by allocation. Allocation changes are audited; PostgreSQL uses a transaction and local mode uses serialized atomic file persistence.

BOQ items belong through their existing cost-code relationship. Approved measurement quantities are shown per item, preserving units and flagging quantities above revised scope. Financial figures remain permission restricted. Allocated approved expense-register amounts are labelled separately; they are not a reconciled project cost combining purchases, wages, payments and invoices.

The portfolio dashboard now includes a scrollable **Attention required** panel. It checks overdue permitted tasks/milestones, reviewable pending reports/material demands/equipment logs, low stock and equipment renewals/service dates within 30 days. Items open the relevant section. These checks do not cover every operational risk and are refreshed when records reload.

## Important limits

### Pre-migration data audit

Directors can run **Settings & access → Data protection & recovery → Check migration data readiness**. This read-only check inventories business tables and returns structural findings, affected record IDs and financial control totals. Download its JSON report as a baseline before migration, then compare counts/totals after a staging import. Password hashes, full user records and source document contents are not returned in the audit report.

Checks cover missing project/entity references, duplicate identifiers and selected unique business references, cross-project links, duplicate active worker/day attendance, payment/bill allocation inconsistencies and over-allocation, excess accepted PO receipts, negative calculated stock, reversed equipment meters, stale expense/bill matches, invalid source allocations and referenced evidence existence/size. Historical equipment records are not incorrectly treated as cross-project errors when the machine has subsequently transferred. Private labour, quality, safety, report-event and reconciliation state is included rather than relying only on public filtered lists.

In demo mode the audit briefly pauses app mutations and drains current handlers using the backup write gate. It flags runtime staff/group attendance and project codes not found in normal persisted module snapshots, and detects unreadable persisted JSON. Those warnings mean a recovery archive is important before restart; an archive is not itself an automatic startup restore. In PostgreSQL mode the audit reads from a repeatable-read, read-only transaction, without pausing writes. Audit limits are 100,000 records per table and 10,000 evidence files; reaching a limit is reported as incomplete checks.

A clean result means only that these checks found no structural errors. This does not validate all engineering/accounting policies, prove every historical field is correct, test database migration, repair data, or execute a restore. Full staging import, relationship/balance comparison, role tests and actual recovery testing remain required. Findings should be investigated before any manual repair; no records are changed by this action.

### Local recovery archive phase

Directors can open **Settings & access → Data protection & recovery** to see runtime mode, create/download local recovery archives and verify them again. In demo mode, an archive captures allowlisted runtime business tables, persisted module JSON and the report/task evidence folders (including quality/safety uploads). Runtime tables preserve business records that have not otherwise been persisted by older demo modules. It excludes `.env`, active sessions, browser drafts, historical archives and deferred AI settings. Account password hashes and personal/company records are included: archives are not encrypted and require secure storage.

The server rejects new API mutations with a retry response during capture, waits up to 30 seconds for handlers already saving data to finish, captures files, and resumes writes after success or failure. This coordinates this running app process only; external edits or a second app instance are outside the write gate. Each source file and the compressed archive have SHA-256 checksums. Archives are checked before being offered, with repeat verification available. Source data is limited to 64 MB / 10,000 entries; larger workspaces need a production backup system.

Archives are stored in ignored `data/backups/` and can be downloaded as `.nbackup.gz` JSON recovery bundles. Copy a download to a separate protected device. A downloaded copy can be checked without the app: `node scripts/verify-local-backup.js <archive.nbackup.gz>`. Integrity verification detects damaged content; it is not an end-to-end restore test. No automated restore, overwrite, migration or backup schedule is performed. Runtime snapshots and persisted module files require a controlled recovery/import into a staging workspace, then record-count, relationship and balance comparisons before replacing a live workspace.

In PostgreSQL mode the local-create button is disabled. A proper database backup (such as a managed database backup or pg_dump) and media backup, plus an actual restoration drill, remain required. This phase does not change demo mode into PostgreSQL or establish a production backup policy. `BACKUP_DATA_ROOT` can select an isolated data root for tests; normal operation uses the application's `data/` directory.

### Machine-log retry protection

Updated machine-log forms now use the same device-draft submission-reference mechanism as daily reports. The server matches the reference to the authenticated creator and full request payload before applying duplicate-log-reference or meter-progression checks. Identical retries return the saved log, including any later approval/rejection state, rather than creating another entry. Changed content gets a conflict. A retry still requires current equipment access, and financial fields are removed from replay responses when the user lacks cost visibility.

PostgreSQL migration 037 adds the creator/reference unique index. Matching requests acquire a transaction-scoped reference lock; equipment validation, log insertion and reference storage share the existing resource transaction. Local mode uses the serialized resource write queue and atomic file persistence. New submissions without a reference remain compatible and retain the existing log-slip uniqueness and meter validations.

This phase covers daily machine-log creation only, not fuel requests/refill completion, maintenance, expense requests or payments. Restored text drafts exclude financial amounts, so re-enter the same amounts when recovering an uncertain cost-bearing submission, or inspect the saved record first. Starting a deliberately new draft/reference is a new request, not a semantic duplicate check.

### Daily-report retry protection

New daily-report forms attach a random submission reference. The browser keeps it with the same account/context draft after an unconfirmed request and reuses it on retry. The server stores the reference and canonical payload hash with the report. Repeated same-user/reference/content requests return the existing report without saving duplicate media, attaching tasks again or adding another submission event. Changed content using an already committed reference returns a conflict and tells the user to inspect the saved report. Failed rolled-back attempts do not consume the reference.

PostgreSQL migration 036 adds a unique user/reference index; a transaction-scoped advisory lock serializes matching requests and the reference is committed with the report. Local mode uses the existing serialized atomic report persistence. References can be generated on LAN HTTP using `crypto.getRandomValues` when `crypto.randomUUID` is unavailable. Successful confirmation clears the draft/reference; discarding the draft or deliberately starting another submission creates a new reference. This is request-retry protection, not semantic detection of two separately entered reports about the same work.

This protection applies to daily-report creation from updated forms or API clients providing `submission_id`; machine-log support was added in the subsequent phase above. Legacy requests without references remain supported. Fuel, maintenance, payments and other POST workflows do not yet share this mechanism. Files are not cached in device drafts: reselecting different/missing attachments on a retry can trigger the content-conflict check. Always check the saved report after an uncertain response rather than discarding its draft and creating a new one.

### Mobile draft-recovery phase

Supported new-entry forms save a browser-local text draft: daily reports, machine daily logs, individual attendance, fuel requests/refills, maintenance requests/completions, and quality/safety reports. Drafts are separated by signed-in user, form type and available project/equipment/worker or source-record context. Reopen the same form/context and choose **Restore** or **Discard**. Restoration only fills supported, currently available fields; check dates, meter readings and current choices before submitting.

Drafts remain eligible for recovery for seven days and expired account drafts are cleaned when supported forms are opened. Browser storage failure is reported without blocking normal submission. File contents, financial amounts/rates, passwords, hidden/security fields and unrelated forms are excluded. Files and amounts must be entered again. Cancellation does not discard a saved draft. A confirmed successful matching POST/PATCH removes it; failed or unconfirmed requests keep it. If confirmation is lost, check the register before retrying because the server may already have accepted the record.

Daily-report and quality/safety evidence now show file-reading progress before submission. This is local file preparation, not network upload percentage. Existing size/type limits still apply. Drafts are device/browser-local, not server backups, and are unavailable on another device or after browser storage is cleared. They do not provide offline submission, resumable uploads, automatic retry, or full offline synchronization. Daily-report request retry protection was added in the subsequent phase above. Batch labour muster and task chat drafts are not included in this phase.

### Safety and risk phase

Open **Site operations → Safety & risks**, or the same tab within an accessible project dashboard. Report a Hazard, Incident, Near miss or Project risk with event/identified date, location, optional reference/work package, control plan, responsible person, action deadline and photo/PDF evidence. Event dates cannot be in the future and action deadlines cannot precede the event date. Scores use entered likelihood (1–5) × impact (1–5); this initial register flags scores of 15 or higher as High. The score is a user assessment, not an automated engineering or safety determination, and the threshold is not yet configurable.

The workflow is **Open → Ready for closure → Closed / Action required**. Open or returned items require a mitigation/action note before verification. Closure requires a different authorized reviewer from the original reporter and latest action author. Returned items can be corrected and resubmitted. Version checks reject stale changes. History retains submissions, findings, evidence metadata, actors and times. High-risk, overdue, returned and independently reviewable closure requests appear in dashboard attention checks; project activity includes the history. Closed items remain visible under Closed/All.

The permissions `view:safety`, `create:safety` and `approve:safety` are configurable. Default managers receive all three; default supervisors/engineers receive view/report permissions. Explicit custom permission lists remain unchanged. Drivers do not receive unrelated project/safety access by default.

PostgreSQL migration 035 adds the register; local mode persists `data/safety.json`. Evidence uses the protected shared `data/task-files/` store and must be backed up with records. The register does not issue permits, automatically stop/resume work, manage injury/medical records, send external alerts, or replace site emergency procedures. Formal work permits, toolbox talks, owner/deadline reassignment, residual-risk reassessment and configurable risk matrices remain pending.

### Quality-control phase

Open **Site operations → Quality & inspections**, or the same tab in an accessible project dashboard. Request a work inspection, material test or site test with location, drawing/revision reference, acceptance criteria, responsible person, due date and an optional existing work package. Attach photos or PDF evidence (5 files per action, 5 MB each / 10 MB total, 20 files per inspection). Evidence is accessible in the browser only after a server-side quality permission/project check.

The workflow is **Requested → Passed / Rework required → Ready for reinspection → Passed / Rework required**. Rework requires corrective-work notes before resubmission. A reviewer needs approval permission and must differ from the requester and latest corrective-work author. A passed record is not editable through these actions. Optimistic versions reject stale submissions. The history retains each decision/correction, author, role, time and evidence. Overdue/rejected work and reviewable submissions appear in dashboard attention checks; inspection events also appear in project activity.

New permissions are `view:quality`, `create:quality`, and `approve:quality`. Default managers receive all three; default supervisors and engineers can view/submit. Directors receive all permissions. Explicit custom permission lists remain unchanged and can be amended in Settings & access. Assign a separate authorized reviewer; administrator self-acceptance is not enabled.

PostgreSQL migration 034 adds inspections. Local mode persists records in `data/quality.json`; uploaded evidence uses `data/task-files/`, which must be backed up with the records. This phase records inspection evidence/decisions but does not validate engineering specifications, automatically gate construction activities, or approve BOQ quantities/bills. Formal drawing revision approval is delivered through controlled document submittals. Structured laboratory results are now delivered through the inspection-linked register in `docs/laboratory-tests.md`. Configurable inspection checklists, workflow reassignment and formal work-permit registers remain pending.

### Schedule-control phase

Open **Project → Timeline**. The two-week look-ahead shows unfinished milestones planned by the next 14 calendar days, including overdue carry-over. It highlights waiting predecessors, unresolved blockers, current versus original baseline dates and actual dates. A separate list includes blockers outside the look-ahead window. Blocked milestones also appear in the dashboard attention panel for timeline managers.

In **Add/Update milestone**, select predecessor stages for finish-to-start dependencies. Cross-project/self references and dependency cycles are rejected. Work cannot be marked started while a predecessor is incomplete; a predecessor cannot be reopened while dependent work is already underway. Known predecessor actual finish dates cannot be after the dependent actual start. Planned-date conflicts are shown for review, not automatically rescheduled. This is not a critical-path scheduling engine.

Blockers require a description, responsible person and resolution target date. Clear the blocker when resolved; its previous details remain in milestone revision history. A blocked stage cannot be marked complete. Actual start/finish dates can be supplied; blank dates are filled when progress first starts/reaches 100%. Future actual dates and finish-before-start dates are rejected. Existing legacy milestones do not receive invented actual dates until updated. Baselines are preserved from the initial recorded plan (or current plan when older history is unavailable), and subsequent changes retain their actor and date. Progress remains separately entered by managers, not automatically derived from BOQ quantities.

PostgreSQL migration 033 adds schedule fields. Local mode uses the existing timeline JSON persistence. Task dependencies, working-day calendars, resource leveling, baseline approval, task-to-milestone links and automatic notifications are still pending.

### Cost reconciliation phase

Open **Project → Cost reconciliation** with both Accounts and expense visibility. Accounts users with those permissions can now open their assigned project dashboards without gaining contract-value visibility. The tab uses all-time figures; the project report-period filter does not apply.

Posted purchase bills provide the purchase-register subtotal. Purchase outstanding is calculated from allocations against posted matching payments. Cash outflows are separate from costs, and include advances. Remaining purchase-order commitments are order totals less linked posted purchase bills, floored at zero; receipts closing an order do not remove its unbilled commitment. Draft/voided bills and voided payments are excluded. Equipment invoices and the optional labour wage ledger are displayed separately to expose missing links without adding them twice.

Users with bill-posting permission can explicitly match an approved expense-register entry to one posted purchase bill from the same project, with exactly the same total. The user must confirm the same underlying transaction after checking evidence. A matching amount alone never creates a link. Links can be removed, are audited, and become invalid in this view when a bill is voided or totals cease to match. Partial matches and several expense records to one bill are not implemented. Matching does not post, pay, approve or void either source record. Local matching records persist in `data/cost-reconciliation.json`; PostgreSQL uses migration 032 and transactional writes.

This is an initial source-reconciliation layer, not a complete general ledger, profitability statement or consumption-based costing system. The next cost phase still needs labour/subcontract source reconciliation, split allocations, approved cost budgets, forecasts and accounting-period controls. Database-backed migration and acceptance tests remain required.

- Allocation is currently performed from the project Work packages tab after record creation. Split allocations, labour allocation and accounting invoice allocations are not implemented.
- Work packages reuse BOQ sections; a bill-of-quantities section is not automatically a schedule activity or a cost budget. Approved expense totals must not be added to purchase orders or invoices as if all were new costs.
- This phase does not change the running demo into PostgreSQL. Local data and uploaded files must be preserved during a deliberate production migration and verified after import. A schema migration alone does not migrate local JSON business data.
- Local JSON services do not form one shared database transaction. Use PostgreSQL and run database-backed acceptance tests before company rollout.
- Work packages show BOQ quantities when the account has project-controls access. Contract rates and budgets remain protected independently.

## Next implementation sequence

1. **Production persistence:** inventory local records and uploads, provision an isolated PostgreSQL staging database, migrate with identifier mapping, compare counts and financial balances, test role access and backup restoration, then cut over with a rollback copy.
2. **Cost reconciliation:** assign unique source references across expenses, wages, equipment invoices, purchase bills and subcontract certificates. Distinguish approved budget, commitments, incurred cost, paid cash and outstanding liabilities. Introduce links before computing consolidated totals.
3. **Schedule control:** link work packages to milestones and tasks; add dependencies, baseline/actual dates, look-ahead plans, blocker ownership and change reasons. Keep quantity-based certified progress separate from subjective schedule progress.
4. **Labour control:** company worker identity with project assignments, attendance verification, payroll approval and payment evidence/acknowledgement. Maintain effective-date rates and immutable saved attendance earnings.
5. **Material control:** issue-to-team versus actual consumption, wastage, returns, stock counts, transfer acceptance and quantity reconciliation to work packages.
6. **Commercial control:** client measurement certificates and running bills, collection tracking, retention/advance recovery and reconciliation to accounting. Validate company-specific deductions and external document requirements before issue.
7. **Field assurance:** drawing revisions, inspection/test requests, rejected work and corrective actions; then safety incidents, permits and a risk register.
8. **Mobile resilience:** saved drafts, resumable attachment handling, idempotent submission and explicit sync states before offline synchronization.

AI features remain deferred as requested.

## Recovery and schema setup hardening (2026-10-29)

`npm run db:setup` now discovers all numbered SQL migrations, including 019–037, and applies schema plus migrations in one transaction under an advisory lock. A failure rolls back setup. This does not import local JSON records or switch the running app to PostgreSQL.

Settings & Access → Data protection & recovery → **Test file recovery** extracts a selected archive into a newly created temporary folder and verifies every recovered file by size and SHA-256. The command-line equivalent is `npm run backup:drill -- <archive.nbackup.gz>`. It rejects unexpected paths and never overwrites the live data directory. The returned inventory contains table names/counts, not record contents. Recovered folders contain sensitive company data and must be stored securely. This tests file extraction only: application startup and PostgreSQL restoration remain separate acceptance tests.

Production migration remains pending selection/configuration of the target PostgreSQL database. There is no `.env` configuration in this workspace. Do not use another application's bundled database without explicitly selecting an isolated database and account.

## PostgreSQL cutover completed (2026-10-29)

The app now runs against its own local PostgreSQL 18 database on port 55432. Existing application logins were preserved. All 146 regression tests passed after startup migration tracking was introduced, and actual PostgreSQL role/access acceptance checks passed. Database backup restoration and separate media extraction were tested successfully. See `docs/local-postgresql.md` for operation, evidence and remaining backup automation limitations. This completes the initial persistence/cutover phase; it does not complete the remaining business workflow priorities listed above.

## Project cost review and forecast (2026-10-29)

Open **Projects → project → Cost reconciliation**. Administrators and default Accounts users see the new cost budget/forecast panel. Custom access profiles need Accounts and expense visibility to open this tab, plus `view:project_costs` for the detailed panel and `manage:project_costs` to change reviews or plans. These permissions include wage and subcontract source values; they do not grant client contract-value visibility. Existing explicit custom permission arrays are not automatically expanded.

The panel starts with posted purchase bills, each counted once. It lists recorded positive labour attendance earnings, approved gross subcontract claims, approved expense-register entries, fulfilled fuel invoices and completed maintenance invoices. Fuel/maintenance costs must first be operationally Verified in the existing equipment expense workflow. Labour payments and advances are excluded from incurred-cost calculation.

For each source, review the evidence and split its entire amount between:

- Portions already represented in posted purchase bills (one source may reference several bills, several sources may cover portions of a bill).
- Additional incurred cost outside those bills.
- Duplicate/excluded amounts, with the review reason explaining the evidence and exclusion.

The full split must equal the source total. No bill may be allocated beyond its total. Existing full expense-to-bill and equipment invoice links are respected as coverage and edited in their original workflows. A changed source amount, a voided bill, excessive coverage or missing operational verification invalidates the review. Inactive sources such as rejected expenses have obsolete reviews flagged for explicit removal; review history remains. Saving requires evidence confirmation, permission and the current source/review version. Concurrent stale edits return a refresh/retry message.

**Reviewed cost = posted purchase totals + valid reviewed additional costs.** Excluded amounts and bill-covered source amounts are not added. Forecast = reviewed cost + the manually maintained estimate to complete. The working cost budget is independent from client contract value. Remaining PO commitments and the unclaimed subcontract value must be considered when preparing the estimate; they are not automatically added again. Unclaimed subcontract value is contract value less approved gross claims, not an invoice-level liability.

Cost plans retain dated versions, author and reason. Source changes retain prior/current review snapshots and actor in the costing activity log (latest 100 shown). Shared table tools provide pagination, search and exports. Figures cover all dates; the project report-period filter does not apply to the costing panel.

The forecast is labelled provisional whenever recorded sources are unreviewed, obsolete or conflicting. Even a fully reviewed register cannot establish that every real-world cost has been entered. This is management costing on recorded tax-inclusive purchase totals, not inventory-consumption accounting, depreciation, recoverable-tax calculation, a complete general ledger or profit certification. Payroll verification/approval and inventory consumption/waste controls remain separate pending phases.

PostgreSQL migration 038 stores source decisions, immutable plan revisions and review events. Production cost writes require PostgreSQL; ephemeral demo writes are used only in isolated tests. Backups now inventory current public business tables rather than only the original import tables. A synthetic PostgreSQL database test covers split allocations, persisted reviews, concurrent plan revisions, voided bills, audit history and permissions.

## Attendance site verification (2026-10-29)

Open **Labour → Attendance**. New individual and muster entries start Pending verification. Earlier records are explicitly Legacy, not automatically Verified. Project managers and HR have the new `verify:attendance` permission by default; directors retain all permissions. Explicit custom access profiles must be granted this permission separately. Site supervisors continue to record attendance and may be granted verification rights if appropriate.

The original recorder cannot verify their own attendance entry, including an administrator. Another authorised person from the same project checks the attendance/work/hours and chooses Verified or Returned with a mandatory note. Verified attendance can be returned to revoke a mistaken verification. Returned records must be voided and corrected through a new attendance entry; they cannot be directly re-approved. Voided and future attendance cannot be verified. Review version checks prevent stale approvals. Each transition retains reviewer, timestamp, previous/new status and note. Verification never recalculates or edits the saved wage snapshot.

The Attendance table shows status, reviewer, reason and review history. Worker details show the site-check status. Project Activity includes review events and the dashboard attention panel counts Pending/Legacy entries the current user can independently review. Wage figures remain hidden from users without wage visibility; review history contains no wage snapshots.

This phase adds the site-check foundation only. Recorded attendance still contributes to the existing ledger regardless of verification status, and the existing payment recorder is unchanged. Payroll batches, payroll approval, payment blocking, receipt evidence and worker acknowledgements are not yet implemented. Use the verification status to identify records needing correction before making payroll decisions; do not assume this feature automatically authorises payment.

PostgreSQL migration 039 stores review metadata on attendance and append-only review event records. Local demo mode persists review history alongside existing labour records. Database recovery tests include the new table.

Costing integration: new Pending/Returned labour attendance cannot be reviewed as additional incurred cost until site verification. Legacy attendance remains available for explicit historical cost review. A revocation invalidates an existing cost decision through the source eligibility hash. Posted Accounts bills still remain in the purchase baseline, with unresolved sources flagged; this does not alter accounting entries or the wage ledger.

## Approved payroll and payment evidence (2026-10-29)

Payroll batches, independent approval and wage-payment blocking are now implemented. This supersedes the earlier attendance-phase note that these controls were pending. New wage payments must use **Labour → Payroll**, with verified attendance, an approved batch, a checked ledger cap and receipt proof. Advances and historic payments are preserved separately. See `docs/payroll.md` for the workflow, permission assignments, financial-balance limits and correction procedures. Statutory payroll calculations, worker digital acknowledgement, company-wide worker identity and automatic advance-to-period allocations remain pending.

## Material custody, consumption and returns (2026-10-29)

**Materials → Site use & returns** now connects each new issue slip to recorded consumption, independently reviewed waste and physical returns. Store stock is not deducted a second time for consumption. Returns update the ledger atomically, and manager corrections retain history. Legacy openings require a physically checked reconciliation and remain explicitly unclassified. See `docs/site-material-use.md` for the workflow, access rules and remaining stock-count/transfer limitations. This does not introduce inventory-consumption valuation or new financial expense postings.

## Controlled inter-project stock transfers
Added Materials → Project transfers with dispatch, destination-confirmed partial receipts, quantities in transit, and immutable movement history with follow-up notes. New free-text transfers are blocked; prior records remain. See [material-transfers.md](material-transfers.md). Undelivered returns and loss requests now use the resolution controls below. Transfer reversal remains a separate follow-up; no financial valuation or expense is posted.

## Transfer returns and loss resolution
Added source-store confirmation of undelivered returns and independent review of in-transit loss requests. Pending losses reserve quantity; approval records lost quantity, while rejection/cancellation releases it. Quantity histories remain immutable and no financial expense is posted. See material-transfers.md. Corrections of mistaken receipts/returns/approved losses remain a separate workflow.

## Audited transfer corrections
Added independent approval of full receipt, return and approved-loss reversals. Compensating stock movements require sufficient stock; completed reversals reopen quantities in transit and preserve original events. Dashboard review alerts link to Materials. No financial posting, partial event editing or dispatch cancellation is included.

New work packages created through the project workspace or Project controls receive an automatic project-local code (`WP-0001`, `WP-0002`, …). The server assigns it under the project transaction lock, including concurrent saves. Existing and imported section codes are preserved; numbering continues after the highest existing WP code and includes inactive packages. Parent packages remain optional.

## Timeline work-package tags
In a project’s Work packages tab, choose **Plan timeline stage** to create a milestone with the package preselected. Alternatively, add/update a milestone in Timeline and choose its **Work package**. One package can have multiple milestones; general project stages may remain untagged. The timeline displays the package code/name on each stage. Tags can be changed or cleared with versioned history. Existing milestones are not assigned automatically, and dates/progress/dependencies are unchanged by tagging. Only same-project packages are accepted; inactive existing tags can be retained, but new assignments require active packages. The PostgreSQL relationship also enforces project scope.

## Stage scheduling and discussion
New milestone forms no longer prefill the entire project period: select the stage dates, with optional start/target-finish times in Nepal local time. Times are preserved in stage history. Existing untimed stages remain untimed. Date-based expected-progress calculations remain unchanged.

A work package can now be newly assigned to only one timeline stage. The package’s timeline button opens an existing stage, and other assigned packages are excluded from the new-stage selector. Serialized server checks reject repeat package creation and identical general-stage submissions. Existing duplicates are preserved for review; no business records are automatically removed or merged. This supersedes the previous multiple-milestones-per-package creation behavior.

Stage discussion is available to assigned users with timeline, daily-report or task participation permissions. Messages retain author/time, are retry safe, and display the latest 200 entries. **Create daily report** opens the regular report form with the project and milestone selected and stage context plus up to ten of today’s recent discussion entries copied into an editable notes draft (within the existing 2,000-character notes limit). It does not generate verified work, submit automatically or approve the report. Review actual work, worker count, weather and attachments before submission. Existing report permissions and approval rules apply; no AI generation is used.

## Stage working-day targets (clarification)
Clock-time inputs have been removed from the stage editor. Set a stage start date, target whole working days (1–3660) and its weekly calendar; the finish date is calculated inclusively from the first day. Options are Every day, Saturday off, or Saturday/Sunday off. Choose a working start day. Public holidays are not automatically excluded. Stage planning no longer uses the overall project start/finish as defaults, validation limits or visual bar span: each stage displays its own completion bar, target days and dates. Discussion, daily-report drafts and duplicate prevention are retained. Prior dates are unchanged until edited; old clock values remain in history but are not shown or used by the new form.

## Notification panel
The top-bar bell opens a scrollable attention panel, including pending reviews, overdue/blocked work, low stock and equipment renewals within the existing permission/project scope. Reports and tasks open their record; stage alerts open the project Timeline and highlight the milestone. Other notifications open the relevant section or approval tab. Outside taps and Escape dismiss the panel. Clicking an item or Mark all read saves read markers for the current account in this browser only; it does not resolve or approve the underlying record. Refresh notifications reloads current records. This panel reflects current operational checks, not a persistent notification history or external push service.

## Project overview stage summary
Overview now shows unfinished stages with recorded progress or an actual start as Currently working, including completion, package, target finish and blockers. Next planned stage lists the earliest unstarted stage(s), planned start date and predecessor readiness. Overdue planned starts are labelled rather than claimed to have started. Each View stage button opens Timeline at that milestone. The summary uses current schedule records, independent of the report-period filter; recorded project-level physical progress remains separate. Users with project workspace visibility load the existing project-scoped, cost-redacted timeline read endpoint. Update milestone progress/actual start to maintain the summary.

## Start a planned stage
Timeline now has an explicit **Start stage** action for unfinished, unstarted stages. Confirm the actual start date and optional note. It preserves planned dates, working-day targets and recorded completion, adds a Started history entry and updates the overview’s active-stage classification. Timeline management permission, same-project scope and current version are required. Unfinished predecessors, unresolved stage blockers, future actual dates and repeat starts are rejected. A predecessor cannot be reopened after a dependent stage has actually started even when that dependent remains at 0%. Predecessor selectors include date ranges to distinguish older same-name stages; existing duplicate records are not automatically deleted or relinked.

## Automatic project progress from work packages
Projects with active work packages now show calculated progress in the portfolio, overview and timeline headline. With four automatic sibling packages, each has 25% weight; a package stage at 60% completion contributes 15 percentage points to its project when its project share is 25%. Unscheduled packages contribute zero until a linked stage records progress. Starting work alone does not assert completed work. BOQ quantities and daily-report quantities do not automatically replace the stage percentage.

**Work packages → Set share / use automatic** allows an optional manual weight. Automatic siblings divide the percentage remaining after manual shares. Manual shares may not exceed 100% together, and if every sibling has a manual share their total must be 100%. Shares are version checked and retain actor/time/history. Parent groups roll up children, so nested packages subdivide their parent’s share rather than counting the parent again. Inactive packages are excluded. Adding packages or changing shares recalculates progress and can change the displayed project percentage.

Each package displays share, completion and project contribution. Where legacy duplicate stages remain, the lowest completion is used once and a warning is shown until they are reviewed. Invalid/cyclic legacy hierarchies are flagged; they must be reviewed. Previously recorded project progress/planned percentages remain stored and are used only where there are no active packages. Planned package progress follows linked stage dates and weekly calendars. These are operational progress estimates, not certified BOQ measurements or financial valuation.


### Stage completion update fix
Timeline stages now have a dedicated Update completion form. It saves measured progress without requiring plan fields, preserves targets and package links, and records actor, time, previous completion and a note. Existing permission, version, predecessor, blocker and downstream reopening checks still apply. Completion sets the actual finish; reopening clears it. Validation: syntax checks and 21 targeted tests passed.


### Stage-linked worker attendance and dashboard muster
Attendance stores the timeline stage ID and title snapshot. Present/half-day entries automatically tag a single stage active on the work date; overlapping stages require an explicit choice, scoped to the same project and working interval. Earlier untagged attendance is preserved. Both single entries and daily muster support tags. The dashboard provides a permission-based today attendance panel, selected-worker present entry with agreed hours, and a scrollable today list. Timeline stage details retain worker attendance and work notes after completion; worker and project labour views show the stage. PostgreSQL migration049 adds a composite project/stage foreign key and index. Backup restore checked before migration; PostgreSQL isolated workflow and stage persistence tests passed.


### Project document register
Projects now have a Documents tab for drawings, government documents, site photos, contracts and reports. Users can search/filter and browse ten documents per page, preview images/PDFs, download a chosen revision and upload an immutable new revision. Metadata includes a reference, description, optional timeline stage, uploader and Nepal display time. View/upload permissions are separate and default to project managers, supervisors and engineers within assigned projects. Explicit custom permissions remain authoritative. PDF/JPG/PNG/WebP up to5MB use the existing authenticated evidence storage. Migration050 adds project_documents with a same-project stage foreign key; backup inventories and evidence auditing include document files and revision metadata. Upload references protect retries, versions reject stale uploads, and each upload is audited.


### Mobile layout polish
A final mobile stylesheet now resolves feature stylesheet conflicts across the app. It keeps popup headers compact, reserves space for the scrollable form body, wraps footer actions into touch-friendly rows, and prevents background scrolling while a dialog is open. Project tabs and wide tables stay horizontally scrollable; headings, filenames, filters, dates, attendance rows and document previews fit narrow widths. Full project-page headings scroll normally. Dashboard charts retain readable label sizes with sideways scrolling. Verified report forms and PO previews at390x844 and320x568 using an isolated demo app; no company test records were created.


### Compact mobile controls and project cards
Table search/date/row-count/export controls are now inside an expandable panel, collapsed initially on mobile. Search and date filter indicators remain visible when active. Header actions and page-level search/project filters are also expandable. Project portfolio tables display as labeled cards on phones, with full-width, non-sticky Open workspace buttons. Desktop retains table presentation. Hidden rows remain hidden under card display rules so pagination and filtering still work. Verified the live project list at503x884 and320x568 and checked search reduced the list to one matching card.


### Individual timeline stage workspace
Stage names in the two-week look-ahead and timeline cards now open a full page within the project. Tabs cover overview/history, inline discussion, stage-linked work reports, worker attendance, materials and expenses. Actions preserve project scope and existing role permissions; plan/completion edits return to the stage workspace. Attendance is bound to the selected stage and keeps existing working-date validation. Material requests and custody consumption/waste/returns now have explicit milestone links with same-project PostgreSQL constraints in migration051. The workspace separates request, receipt and consumption records and retains normal approvals/stock controls. Earlier untagged records are not guessed into a stage.


### LAN discussion submission and explicit access
Stage workspace messages/material references and document uploads now use the existing getRandomValues-compatible newSubmissionId helper rather than calling crypto.randomUUID directly, fixing insecure local-IP HTTP browser failures. Added an administrator-selectable comment:stages permission for assigned-project stage discussions and project navigation. Existing role defaults and explicit user permission records were not modified. Prior authorized discussion permissions remain supported. Validation:22 targeted tests passed, including LAN ID generation, scoped participant chat and denial of stage editing/cross-project chat.


### Stage chat with photos
Stage discussions now use a shared chat component with sender-aligned bubbles, Nepal timestamps, Enter/Shift+Enter on desktop, automatic8-second refresh while visible, and a composer retained during refresh. Users may send text, photos or both; selected photos have previews/removal controls. Up to5 JPG/PNG/WebP photos,5MB each and10MB combined use existing validated evidence storage. Tap thumbnails for an authenticated full-photo viewer. Migration052 stores attachments on milestone_messages and permits photo-only messages. File GET checks stage discussion permissions and project membership; response metadata hides storage paths and retry hashes. Upload failures clean up created files, and submission references prevent duplicate attachment writes. Backup/readiness checks include stage message photos.


### Equipment assigned to timeline stages
Equipment details now support an assigned timeline stage. New logs retain a stage ID and title: the assigned stage is the default, a single running stage can be selected automatically, and projects with several/no running stages require a deliberate choice when stages exist. Stage references are validated against the equipment project and protected by composite PostgreSQL foreign keys in migration053. Transfers clear the current stage assignment while historical logs retain their source project/stage; source project users can still see their authorized historical logs after the asset moves. Equipment/log forms show stage selection and saved stage names. The stage workspace Equipment tab lists assigned machines, stage meter usage, approval status and permitted costs, with a stage-bound log entry action. Log approvals and manual rental charge accounting remain unchanged.

### Independently approved physical stock counts (2026-11-08)

Materials → Physical counts now records the ledger snapshot, physical quantity, variance reason and independent decision. The submitter cannot review their own count. Approval locks both the count and material, rejects stale snapshots after intervening movements, and posts at most one linked adjustment; concurrent approvals produce one success and one conflict. Rejection changes no stock. Pending counts appear in reviewer notifications and route directly to the count register.

Migration 069 adds the versioned count register, one-Pending-count-per-material constraint and one-to-one adjustment link. Backup/readiness inventories include the table and both relationships. The register uses mobile cards at phone widths and a full audit table on tablet/desktop. API, PostgreSQL concurrency and browser tests cover permissions, stale balances, replay/concurrent review and balance reconciliation.

### Controlled document revision approval (2026-11-08)

Project Documents and RFIs & submittals now form one controlled workflow. Every new submittal selects a same-project document and freezes its exact revision. Submission marks only that revision Pending review; an independent decision propagates Approved, Approved with comments, Revise and resubmit or Rejected back to that revision with reviewer, time, note and submittal number. Earlier revision outcomes remain immutable when a new file is uploaded.

Revise and resubmit cannot reuse the returned file: a newer document revision must exist, and only the original author can resubmit it. Concurrent reviewers produce one decision and one stale-version conflict. Readiness checks verify the revision exists and agrees with the correspondence status. Migration 070 adds the frozen revision field and preserves unlinked historical submittals as explicit readiness warnings. See `docs/controlled-documents.md` for operation and limits.

The correspondence register now renders as labeled cards on phones, keeps its audit table on larger screens, and uses responsive decision forms instead of browser prompts. The full browser matrix verifies RFI and drawing decisions on desktop, tablet, Pixel 7 and 320px phone.
