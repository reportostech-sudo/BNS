import { runRecoveryDrill } from './recovery-drill.js';
import { randomUUID, createHash } from 'node:crypto';
import { readFile, writeFile, mkdir, readdir, lstat, unlink } from 'node:fs/promises';
import { resolve, relative, sep } from 'node:path';
import { gzip, gunzip } from 'node:zlib';
import { promisify } from 'node:util';
const compress = promisify(gzip),
  decompress = promisify(gunzip),
  digest = (b) => createHash('sha256').update(b).digest('hex');
const sourceFiles = [
  'dashboard-layouts.json',
  'approval-reminders.json',
  'approval-workflows.json',
  'project-documents.json',
  'users.json',
  'branding.json',
  'commerce.json',
  'labour.json',
  'daily-reports.json',
  'timeline.json',
  'site-resources.json',
  'procurement.json',
  'project-controls.json',
  'work-packages.json',
  'cost-reconciliation.json',
  'quality.json',
  'laboratory-tests.json',
  'safety.json',
  'security-events.json',
];
const memoryTables = [
  'user_dashboard_layouts',
  'approval_reminder_policy',
  'approval_workflows',
  'approval_instances',
  'approval_decisions',
  'approval_delegations',
  'project_documents',
  'project_correspondence',
  'project_correspondence_events',
  'projects',
  'users',
  'project_members',
  'staff',
  'attendance',
  'daily_reports',
  'tasks',
  'expenses',
  'site_advances',
  'site_advance_claims',
  'materials',
  'equipment',
  'material_transactions',
  'material_stock_counts',
  'equipment_logs',
  'equipment_transfers',
  'equipment_requests',
  'equipment_fuel_requests',
  'equipment_maintenance_requests',
  'equipment_insurance_claims',
  'equipment_expense_reviews',
  'cost_codes',
  'boq_items',
  'work_measurements',
  'variation_orders',
  'subcontract_orders',
  'subcontract_claims',
  'subcontract_workers',
  'subcontract_attendance',
  'subcontract_measurements',
  'subcontract_material_issues',
  'subcontract_claim_measurements',
  'parties',
  'project_customer_links',
  'customer_payment_plans',
  'bills',
  'payments',
  'payment_allocations',
  'ledger_accounts',
  'journal_vouchers',
  'journal_lines',
  'accounting_periods',
  'tds_entries',
  'bank_statement_lines',
  'fixed_assets',
  'asset_depreciation',
  'accounting_adjustments',
  'project_milestones',
  'task_messages',
  'task_events',
  'labour_workers',
  'labour_attendance',
  'labour_payments',
  'daily_report_events',
  'quality_inspections',
  'laboratory_tests',
  'laboratory_test_events',
  'safety_records',
  'work_package_links',
  'expense_bill_links',
  'store_issue_requests',
  'procurement_requests',
  'procurement_rfqs',
  'procurement_quotations',
  'procurement_sourcing_events',
  'client_progress_certificates',
  'client_progress_certificate_events',
  'purchase_orders',
  'goods_receipts',
  'cost_source_decisions',
  'cost_plan_revisions',
  'cost_control_events',
  'cash_forecast_revisions',
  'site_report_packages',
  'labour_attendance_reviews',
  'payroll_batches',
  'payroll_lines',
  'payroll_attendance',
  'payroll_events',
  'material_use_events',
  'material_use_history',
  'material_transfers',
  'material_transfer_events',
  'material_transfer_losses',
  'material_transfer_corrections',
  'milestone_messages',
];
const maxSource = 64 * 1024 * 1024,
  maxArchive = 100 * 1024 * 1024;
const fail = (message, status = 400) => {
  throw Object.assign(Error(message), { status });
};
export async function verifyLocalArchive(buffer) {
  let archive;
  try {
    archive = JSON.parse(await decompress(buffer, { maxOutputLength: maxArchive }));
  } catch {
    fail('Backup cannot be decompressed or parsed');
  }
  if (
    archive.format !== 'nirman-local-recovery-v1' ||
    !Array.isArray(archive.files) ||
    archive.files.length > 10000
  )
    fail('Unsupported backup format');
  const used = new Set();
  let total = 0;
  for (const file of archive.files) {
    if (
      typeof file.path !== 'string' ||
      file.path.includes('..') ||
      file.path.includes('\\') ||
      file.path.startsWith('/') ||
      used.has(file.path) ||
      typeof file.data !== 'string' ||
      !/^[A-Za-z0-9+/]*={0,2}$/.test(file.data)
    )
      fail('Invalid backup entry');
    used.add(file.path);
    const bytes = Buffer.from(file.data, 'base64');
    total += bytes.length;
    if (total > maxSource || bytes.length !== file.size || digest(bytes) !== file.sha256)
      fail('Backup integrity check failed');
    if (file.path.endsWith('.json'))
      try {
        JSON.parse(bytes);
      } catch {
        fail('Backup contains invalid JSON');
      }
  }
  if (!used.has('runtime-snapshot.json')) fail('Runtime snapshot is missing');
  return {
    file_count: archive.files.length,
    source_bytes: total,
    created_at: archive.created_at,
    integrity: 'Verified',
  };
}
export function createLocalBackups({ root, memory, live, gate }) {
  root = resolve(root);
  const destination = resolve(root, 'backups'),
    inside = (path) => path === root || path.startsWith(root + sep);
  const safeRead = async (path, limit = maxSource) => {
    if (!inside(resolve(path))) fail('Invalid backup source');
    const info = await lstat(path);
    if (info.isSymbolicLink() || !info.isFile()) fail('Only regular files can be backed up');
    if (info.size > limit) fail('A source file exceeds the local backup limit');
    return readFile(path);
  };
  async function list() {
    try {
      const files = await readdir(destination),
        result = [];
      for (const name of files.filter((n) => /^[0-9a-f-]{36}\.json$/.test(n))) {
        try {
          const meta = JSON.parse(await safeRead(resolve(destination, name)));
          result.push(meta);
        } catch {}
      }
      return result.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    } catch (error) {
      if (error.code === 'ENOENT') return [];
      throw error;
    }
  }
  async function load(id) {
    if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id)) fail('Backup not found', 404);
    let meta, bytes;
    try {
      meta = JSON.parse(await safeRead(resolve(destination, id + '.json')));
      bytes = await safeRead(resolve(destination, id + '.nbackup.gz'), maxArchive);
    } catch {
      fail('Backup not found or unreadable', 404);
    }
    if (digest(bytes) !== meta.archive_sha256) fail('Backup archive checksum mismatch', 409);
    return { meta, bytes };
  }
  return {
    async status() {
      return {
        mode: live ? 'postgresql' : 'demo',
        can_create_local: !live,
        busy: gate.busy,
        local_backups: await list(),
        source_limit_mb: 64,
        notes: live
          ? 'Use a PostgreSQL database backup plus media backup and test restoration. This local archiver does not back up PostgreSQL.'
          : 'Local archives include persisted JSON, current runtime business tables and uploaded report/task/quality/safety evidence. Integrity verification is not a restore drill.',
      };
    },
    async create() {
      if (live)
        fail(
          'Local recovery archives are available only in demo mode. Configure PostgreSQL database and media backups separately.',
          409,
        );
      return gate.snapshot(async () => {
        await mkdir(root, { recursive: true });
        if ((await lstat(root)).isSymbolicLink()) fail('Data directory must not be a symlink');
        const files = [],
          missing = [];
        let total = 0;
        const add = (path, bytes) => {
          total += bytes.length;
          if (total > maxSource || files.length >= 10000)
            fail('Workspace exceeds the 64 MB local recovery archive limit', 413);
          files.push({
            path,
            size: bytes.length,
            sha256: digest(bytes),
            data: bytes.toString('base64'),
          });
        };
        const snapshot = Object.fromEntries(
          memoryTables
            .filter((k) => Array.isArray(memory[k]))
            .map((k) => [k, structuredClone(memory[k])]),
        );
        add('runtime-snapshot.json', Buffer.from(JSON.stringify(snapshot)));
        for (const name of sourceFiles)
          try {
            add('data/' + name, await safeRead(resolve(root, name)));
          } catch (error) {
            if (error.code === 'ENOENT') missing.push(name);
            else throw error;
          }
        async function media(dir) {
          let entries;
          try {
            const info = await lstat(dir);
            if (info.isSymbolicLink() || !info.isDirectory())
              fail('Media folder must be a regular directory');
            entries = await readdir(dir, { withFileTypes: true });
          } catch (error) {
            if (error.code === 'ENOENT') return;
            throw error;
          }
          for (const entry of entries) {
            const path = resolve(dir, entry.name);
            if (!inside(path) || entry.isSymbolicLink())
              fail('Media symlinks are not supported in local backups');
            if (entry.isDirectory()) await media(path);
            else add('data/' + relative(root, path).split(sep).join('/'), await safeRead(path));
          }
        }
        for (const dir of ['report-media', 'task-files']) await media(resolve(root, dir));
        const id = randomUUID(),
          created_at = new Date().toISOString(),
          archive = {
            format: 'nirman-local-recovery-v1',
            created_at,
            mode: 'demo',
            missing_optional_files: missing,
            files,
          },
          bytes = await compress(Buffer.from(JSON.stringify(archive)), { level: 6 });
        await verifyLocalArchive(bytes);
        const meta = {
          id,
          created_at,
          mode: 'demo',
          archive_bytes: bytes.length,
          source_bytes: total,
          file_count: files.length,
          archive_sha256: digest(bytes),
          integrity: 'Verified',
          restore_tested: false,
        };
        await mkdir(destination, { recursive: true });
        if ((await lstat(destination)).isSymbolicLink())
          fail('Backup directory must not be a symlink');
        const archivePath = resolve(destination, id + '.nbackup.gz'),
          metaPath = resolve(destination, id + '.json');
        try {
          await writeFile(archivePath, bytes, { flag: 'wx', mode: 0o600 });
          await writeFile(metaPath, JSON.stringify(meta), { flag: 'wx', mode: 0o600 });
        } catch (error) {
          await unlink(archivePath).catch(() => {});
          await unlink(metaPath).catch(() => {});
          throw error;
        }
        return meta;
      });
    },
    async verify(id) {
      const { meta, bytes } = await load(id);
      return {
        ...(await verifyLocalArchive(bytes)),
        id: meta.id,
        archive_sha256: meta.archive_sha256,
        restore_tested: false,
      };
    },
    async drill(id) {
      const { meta, bytes } = await load(id);
      const result = await runRecoveryDrill(bytes);
      return { ...result, id: meta.id };
    },
    download: load,
  };
}
