# Verification checkpoint — 2026-11-08

This checkpoint records evidence, not completion of the construction-management goal.

- The complete unit/API regression command `npm test` passed 274 tests after adding controlled laboratory results, independent verification and readiness coverage.
- Procurement fixtures now verify Project Manager review followed by independent Head Office approval. Administrators cannot approve their own requests.
- PostgreSQL integration tests cover RFQ recommendation exceptions, independent awards, quotation audit snapshots, locked PO values, and downstream partial receipts. Concurrent measurement approvals are checked against the revised BOQ limit.
- Subcontract contract-value and advance-recovery approval races pass API and dedicated PostgreSQL scenarios. Each conflicting pair produces one approval and one conflict, preserves the unsuccessful claim as pending, and persists the independent reviewer identity.
- Browser profiles cover desktop, 820px tablet, Pixel 7 and 320px small phone. The full browser run passed 88 scenarios across these profiles, including controlled drawing submission/independent approval, responsive RFI decision forms, physical count approval with overflow checks, multi-item material submission, commercial review, sourcing history, reporting, search, scoped access, offline report synchronization and document exports. Coverage does not include every possible operational journey or physical device.
- Migration 069 is applied to the local PostgreSQL database. Its isolated database test proves self-review denial, exactly one adjustment under concurrent approval, stale-balance rejection after an intervening movement, reviewer identity and final quantity. The responsive register uses cards on phones and an audit table on tablet/desktop; pending notifications route to the same visible section.
- Migration 070 is applied to the local PostgreSQL database. The isolated PostgreSQL test proves frozen drawing revisions, mandatory newer revision before resubmission, exact decision propagation to revision history and one successful decision under concurrent review. Legacy unlinked submittals remain readable and are flagged by readiness warnings; new submittals require a controlled document revision.
- Migration 071 is applied to the local PostgreSQL database. Laboratory requests link to an originating same-project inspection; parameter limits derive Pass/Fail, signed evidence is mandatory, submitters cannot verify their own results, stale decisions are rejected and returned results retain an immutable event history. The dedicated responsive browser journey passes desktop, tablet, Pixel 7 and 320px phone profiles without horizontal overflow.
- Recovery inventories include sourcing and client certificate tables. Snapshot capture and relationship checks pass. The readiness audit recognizes the composite membership key, dashboard account key and shared authentication-throttle key instead of incorrectly requiring an `id` column for those tables.
- The local recovery script supports `POSTGRES_BIN` and Linux/Windows executable names. After migration 070 on 2026-11-08 it created a consistent PostgreSQL dump, restored all 80 business tables into a uniquely named temporary database, matched every table count and all financial control totals, found no restored structural errors, and removed the temporary database. It also archived the allowlisted `task-files` and `report-media` stores, restored 125 files (6,050 bytes) into an isolated temporary directory, matched every SHA-256 checksum and byte total, and removed the temporary directory. The retained paired artifacts are `data/postgres-backups/9d325a3d-bbca-4556-8c44-c3b61ef01d02.dump` and `data/postgres-backups/9d325a3d-bbca-4556-8c44-c3b61ef01d02.media.nbackup.gz`.

Remaining acceptance evidence includes physical-device keyboard/Safari behavior, a staging restore of the paired database and media artifacts, production hosting and backup configuration, and a requirement-by-requirement comparison with the original gap assessment. Passing automated tests alone does not close these requirements.

## Purchasing-to-payment checkpoint — 2026-11-24

The focused procurement, commerce, approval-workflow and received-PO checks passed all
35 tests under Node 24. An additional complete API scenario follows a supervisor's
30-bag request through independent project verification and Head Office approval,
PO issue, acceptance of 25 bags with one damaged bag rejected, cancellation of the
five-bag outstanding balance, invoice verification and final payment.

The scenario proves that original PO quantity stays 30, cancelled quantity is five,
and stock increases exactly once by 25. A 30-bag supplier invoice cannot post against
25 accepted bags. The corrected invoice totals NPR 2,825 at NPR 100 per bag plus 13%
tax. Draft payment, unauthorized storekeeper payment, duplicate invoice and duplicate
payment attempts are rejected. After NPR 1,000 is paid, two concurrent NPR 1,825 final
settlements produce exactly one success, leaving zero outstanding and a Paid queue
stage. Failed attempts do not create additional payments or stock movements.

`scripts/run-postgres-tests.js` also passed using a newly initialized temporary cluster,
without reading company database credentials. Its existing checks cover persisted
partial receipts/cancellations, concurrent receipt closure, supplier-invoice journals,
concurrent payment caps and project/permission restrictions. The temporary cluster and
test database were removed afterward. The new single-chain scenario runs through the
HTTP API in ephemeral mode; it is not a physical-user or production acceptance test.

Current limit: one active supplier invoice per PO, matched to cumulative accepted
goods. Additional receipts after invoice posting trigger Receipt changed · review
and block further allocation until reconciled. Multiple invoices against staged
deliveries are not supported. For the current workflow, finish receiving or cancel
the remaining balance before recording the final matched supplier invoice.
