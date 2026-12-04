# Deploying the prepared staging application

Prepared 2026-11-01. No hosting resources have been created. render.yaml provisions a PAID staging web service and disk if applied; review provider plans and charges first. The database is supplied separately. Never point staging at the production database.

## Files

- Dockerfile: Node 24, non-root runtime, fixed runtime paths, readiness probe; starts server.js directly rather than the Windows PostgreSQL helper.
- .dockerignore: source allowlist; excludes .env, company data, uploaded documents, backups, logs and screenshots from the image build.
- render.yaml: staging web-service template, persistent /app/data disk, health check and deployment after CI checks pass. It does not provision a database or copy company records.
- .env.production.example: configuration names only. Set real values using hosting secret settings.
- .github/workflows/checks.yml: Node 24 checks, application tests, migration smoke test against a disposable PostgreSQL 18 service, and production image build. This workflow starts only after the source is placed in a GitHub repository.

## Configure staging

1. Create a PRIVATE Git repository from a reviewed source-only file list. No .env, data/, tmp/, local PostgreSQL cluster, credentials, export files or screenshot files belong in Git. Review staged files before the first push.
2. Choose a managed PostgreSQL service/version and staging web-service region based on service availability and measured site connectivity. PostgreSQL 18 is the current local version; test compatibility before choosing another major version. Give staging separate credentials and a separate database.
3. Review/import the staging template. Set DATABASE_URL, PUBLIC_ORIGIN to the service's HTTPS origin, COOKIE_SECURE=true, HOST=0.0.0.0, and MANAGED_LOCAL_POSTGRES=false. NODE_ENV=production refuses a missing database, non-HTTPS public origin or insecure-cookie setting.
4. Use the bootstrap admin variables only for a fresh empty staging database. Supply them through secret settings, not through a committed file. Remove ADMIN_PASSWORD after first initialization. Importing an existing company database should preserve existing accounts and hashes; do not accidentally bootstrap another account.
5. Mount persistent storage at /app/data. Confirm the non-root runtime user can write there. Test uploading and reopening a photo after a redeploy. Persistence is not a backup.
6. Verify /health/live and /health/ready without logging in. They return only status, not company details. Readiness queries PostgreSQL. Do not publish the internal app port or database port separately from the HTTPS service.
7. The proxy must preserve the public Host header. Configure client-IP handling ONLY after verifying the trusted proxy peer ranges and hop count for the actual platform. Set TRUSTED_PROXY_CIDRS to that explicit IP/subnet allowlist and TRUST_PROXY_HOPS to the trusted hop count. Without configuration, forwarded headers are ignored. Do not use a universal subnet or copy an arbitrary range from an example. Test two clients produce distinct login/session IPs; this remains a launch acceptance item until the hosting network is known.
8. Confirm login, logout, CSRF-protected forms, secure cookies, role restrictions, file previews and PDF/Excel export using the HTTPS domain. Test mobile Android/iOS and slow/interrupted uploads. No field or action should rely on mouse hover.

## Releasing an update

Change -> pull request -> checks -> staging deployment -> operating-staff review -> backup -> controlled production release -> health check and business smoke test.

The current app applies checksum-protected SQL migrations at startup. Test new migrations on staging first, keep historical migrations unchanged, and prefer additive changes compatible with the previous image. Apply production schema changes during a controlled release. Keep the previous image available, but do not assume reverting code can revert the database. Never restore over live records without an explicit data-loss/recovery decision.

Use separate staging and production branches/services or manually approved production deployments. Do not activate automatic production deployment from every development push. Start with one application instance: uploads are local to its persistent disk. Login and reauthentication throttles are shared through PostgreSQL; other filesystem workflows still require a single instance.

Render services with persistent disks have deployment downtime. Schedule a brief maintenance window. Private object storage and shared coordination are later prerequisites for multi-instance scaling / zero-downtime claims.

## Backups and migration from this computer

Use managed PostgreSQL backups/PITR according to the chosen service plan plus encrypted off-server backups. Back up uploaded media as well: data/task-files and data/report-media contain photos/documents linked by database metadata. Retain matching database/media restore points. Provider volume snapshots alone must not be assumed to cover PostgreSQL.

The existing Windows test-postgres-recovery.js is NOT the production backup agent; its paths and database credentials are local-machine-specific. A platform-specific scheduled media backup and managed-database restore drill still need configuration after hosting is chosen. Define retention, recovery-point and recovery-time targets before company rollout.

For cutover: verify a full backup, put local writes into a maintenance window, export the existing PostgreSQL database, restore to the destination, copy the matching upload directories, reconcile table counts/financial control totals/attachment availability, verify real staff logins, and only then direct users to the new domain. Do not copy data/local-postgres into the application container. Retain the original system read-only until reconciliation is accepted.

## Runtime operations

SIGTERM/SIGINT stop accepting new connections, close idle HTTP connections and drain existing requests before closing the database pool, with a bounded shutdown deadline. Configure the provider's stop timeout above 25 seconds. Track health failures, restart counts, failed backups, upload-disk capacity, database capacity and server errors. Do not log secrets, passwords or invoice/file bodies.

## Remaining launch gates

- Node 24 image build/runtime verification and real small-device acceptance.
- Private repository and CI actually connected/running.
- Hosting/domain/database selected; costs reviewed; secrets set.
- Actual reverse-proxy ranges/hops validated.
- Persistent upload permissions and redeploy persistence proven.
- Scheduled off-server media backups and a destination restore drill.
- Staff role and financial opening-balance reconciliation; rollout ownership.

Sources: https://render.com/docs/deploys ; https://render.com/docs/blueprint-spec ; https://render.com/docs/disks ; https://nodejs.org/en/about/previous-releases
