# Production and mobile readiness review

Reviewed: 2026-11-01. This is a source/configuration review supplemented by the screenshots supplied in the chat. It is not a completed real-device acceptance test, load test or independent security assessment. No hosting account, DNS, server, production credentials or company records were changed.

## Recommended deployment

Use a private Git repository, a Docker-based managed web service (Render is a suitable first option), managed PostgreSQL, and a persistent upload disk initially. Use a separate staging service/database and a controlled production release after tests pass. This is the lowest operational burden for the present application: the company does not need to maintain its own Linux server and PostgreSQL installation.

Uploads currently live in data/task-files and data/report-media, with metadata in PostgreSQL. A redeployment must never replace or erase those files. Persist the application's data directory at the exact runtime path, back it up separately from PostgreSQL, and import the existing upload folders with the database. Do not include the Windows PostgreSQL cluster, credentials, local dumps or arbitrary development data in the application image. A persistent volume survives container replacement; it is not a backup.

An attached disk on Render prevents zero-downtime deployment. Plan a short maintenance window for initial releases. For reliable multi-instance operation and zero-downtime releases, move uploads to private object storage first and redesign process-local throttles/coordination where necessary. Do not promise horizontal scaling with the current local-files arrangement.

Coolify on a Linux VPS is a reasonable alternative when server control is more important than minimizing maintenance. It supports Git-triggered deployments and persistent mounts, but someone must own host updates, firewalling, storage capacity, database operations and off-server recovery. Kubernetes is unnecessary for the initial rollout.

Sources:
- https://render.com/docs/deploys
- https://render.com/docs/disks
- https://coolify.io/docs/applications/deployments/automatic-deployments
- https://coolify.io/docs/applications/configuration/persistent-storage

## Verified findings and release priorities

| Priority | Current evidence | Required work |
| --- | --- | --- |
| Before public access | Local Node version is v20.10.0; Node 20 is end-of-life | Pin a supported Node LTS in the deployment image; Node 24 is a conservative candidate. Run all tests and PostgreSQL workflows on that version before switching. |
| Before public access | No .git repository, Dockerfile or CI/release configuration in the workspace | Establish a private source repository, clean artifact allowlist, dependency-lock-based builds, staging and versioned releases. Do not upload the workspace wholesale: it contains local data, logs, exports and screenshots. |
| Before public access | scripts/start-app.js and database recovery scripts use Windows PostgreSQL paths | Use externally supplied production environment variables and a portable server entry point. Do not enable MANAGED_LOCAL_POSTGRES on Linux. Replace the Windows-only recovery procedure with a tested cloud backup/restore runbook. |
| Before public access | Uploads are ordinary local files | Configure persistent storage and off-server media backups. Verify a restore containing both database metadata and the matching files. |
| Before public access | Secure cookies are conditional on COOKIE_SECURE=true | Terminate HTTPS on a real domain, enable secure cookies, preserve the public Host header through the proxy, and test login, CSRF and uploads over HTTPS. Expose only HTTPS; keep PostgreSQL and the internal app port private. |
| Before public access | security.js identifies the client by req.socket.remoteAddress; throttles are process-local | Define trusted proxy handling. Do not trust arbitrary forwarded IP headers. Confirm different users behind the proxy do not all share one login throttle. Use one instance initially. |
| Before public access | No dedicated application readiness endpoint or explicit shutdown handler found | Add liveness/readiness checks, database readiness, bounded graceful shutdown, request timeouts and operational logs. Use a non-root runtime container. |
| Before public access | Migrations run automatically during server startup under an advisory lock | Test migrations on staging with a restored dataset. Back up before production migration. Use backward-compatible additive changes where possible. Image rollback alone cannot undo a database migration. |
| Before company rollout | Several material, accounts and detail tables enforce widths of 720–1040px | Convert routine mobile work lists to compact cards or summary rows with a detail view. Keep wide registers for exports/desktop where useful. |
| Before company rollout | Several secondary labels are 10–12px and mobile navigation has many horizontal tabs | Increase important data labels, use a section selector/More menu for small screens, and keep one visible primary action. |
| Before company rollout | Financial/approval workflows are permission-based; this is not a full statutory accounting product | Validate role assignments and company approval rules, reconcile opening balances and test a complete request-to-payment cycle with real operating staff in staging. |
| After initial launch | No mobile offline synchronization workflow has been established | Add upload progress/retry and carefully designed draft recovery for poor site connectivity. Never show an unsent or failed submission as saved. |

Node release reference: https://nodejs.org/en/about/previous-releases

## Mobile acceptance criteria

Keep the existing visual style. Focus on usability rather than adding more dashboards.

1. Test 320, 360, 390 and 430px-wide layouts, plus at least one small Android phone and iPhone Safari. Test with the software keyboard open and enlarged system text.
2. Routine work must not require sideways scrolling: attendance, machine log, fuel request, material request, store handover and GRN receiving should use compact mobile summaries with full details on tap.
3. In forms, use one column where needed, comfortably readable text, touch targets around 44px, short headers, unobstructed errors and a reachable primary submit action. Confirm keyboard focus does not hide the active field or save button.
4. Keep search/date/export controls collapsed until requested. Use a compact section selector when eight horizontal tabs hide the current section.
5. Verify all close/cancel/back actions, outside-tap menu dismissal, photo previews, file selection and notification destinations. Do not accidentally discard an unsaved form during background refresh.
6. Test weak/interrupting connectivity: retry, duplicate-click protection, session expiry during entry, upload failure and a reload after successful save. Clearly distinguish saved, pending and failed work.
7. Exercise each role with actual permissions: driver, supervisor, manager, storekeeper, accountant and administrator. Confirm both screen visibility and API restrictions.

Critical phone journeys: login/logout; attendance; daily report with photo; machine log; fuel request/refill; purchase request; partial GRN with pending/cancelled balance; stock request and partial handover; consumption/return; supplier invoice matching; payment record; task/stage discussion.

## Easy update process

Development change -> automated syntax/unit/API/PostgreSQL checks -> build a versioned image -> deploy the same image to staging -> mobile/user acceptance -> approved production release -> backup and migration -> deploy -> health check and business smoke test.

Production is not edited directly. Keep database and uploads outside the image. Every release should record its version, migration level and backup identifier. Keep the previous image available. For a failed release, roll back code only if the previous image is compatible with the current database; otherwise use a tested forward fix or an explicitly planned coordinated restore. Restoring an old database can discard newer company records and requires a deliberate recovery decision.

Staging must have separate credentials and storage. Prefer sanitized test data rather than making production contact, wage and financial records available to developers by default. Test restore procedures regularly, not only whether a backup file was created.

## Deployment inputs still needed

Before provisioning: company domain, hosting account/provider, budget, expected concurrent users, expected photo/video growth, backup retention/recovery expectations, administrator/recovery ownership and planned rollout window. No cloud purchase or deployment is authorized by this review alone.

## Preparation progress — 2026-11-01

Implemented source-only deployment packaging: Dockerfile, source-allowlist .dockerignore, Render staging template, Node 24 CI workflow, production environment validation, status-only liveness/readiness endpoints, bounded graceful shutdown, explicit trusted-proxy IP handling and deployment runbook. Phone-sized material/procurement/Accounts registers now have card layouts; Materials and Accounts have compact section selectors below 600px.

The local regression suite passed 217 tests before the final section-selector change; its eight relevant UI/configuration checks then passed after that change. Syntax checks passed. Local app and both health probes respond with HTTP 200 on port 3001. This testing used the current local runtime, not the proposed Node 24 container.

Docker Desktop was asked to start, but its Linux engine endpoint remained unavailable. Therefore the Node 24 container build/runtime is NOT yet verified. Browser DOM access also failed during this pass, so new mobile styles need a successful browser check and real-device acceptance before launch. No repository was created/pushed, hosting provisioned, DNS changed or cloud data migrated. Follow deployment-runbook.md for the remaining gates.
