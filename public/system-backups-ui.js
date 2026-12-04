const e = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
export function readinessHtml(data) {
  const table = (headers, rows) =>
    `<div class="table-wrap"><table><thead><tr>${headers.map((h) => `<th>${e(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((c) => `<td>${e(c)}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${headers.length}">No findings in these checks.</td></tr>`}</tbody></table></div>`;
  return `<h3>Migration data audit</h3><p><b>${e(data.status)}</b> · ${data.summary.errors} errors · ${data.summary.warnings} warnings</p><p class="accounts-note">${e(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kathmandu', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(data.checked_at)))} · Mode: ${e(data.mode)}. These checks do not prove production readiness or test restoration. Resolve findings and compare inventory/control totals after a staging import.</p><button type="button" class="btn secondary" id="system-audit-download">Download audit JSON</button><details open><summary>Findings</summary>${table(
    ['Severity', 'Module / table', 'Record ID', 'Finding'],
    data.issues.map((i) => [i.severity, i.table, i.record_id, i.message]),
  )}</details><details><summary>Record inventory · ${data.inventory.length} tables</summary>${table(
    ['Table', 'Records scanned'],
    data.inventory.map((i) => [i.table, i.count]),
  )}</details><details><summary>Financial control totals (NPR)</summary>${table(
    ['Control', 'Amount'],
    Object.entries(data.control_totals).map(([key, value]) => [key.replaceAll('_', ' '), value]),
  )}</details>`;
}
export async function loadSystemBackups({ root, api, toast, enhanceDataTables, csrf, company }) {
  if (!root) return;
  try {
    const status = await api('system/status');
    if (!root.isConnected) return;
    root.innerHTML = `<section class="card" style="margin-bottom:24px"><div class="card-head"><div><h2>Data protection & recovery</h2><p>${status.mode === 'demo' ? 'Demo mode · PostgreSQL migration pending' : 'PostgreSQL mode · database and uploaded-file backups are managed separately'}</p></div><button type="button" class="btn secondary" id="system-refresh">Refresh status</button></div><div style="padding:0 20px 20px"><p class="accounts-note">${e(status.notes)}</p><p class="accounts-note">Local recovery archives contain company records, personal information and password hashes. They are not encrypted: keep downloads in a secure location. Device drafts, active sessions and .env secrets are excluded. Downloading a backup does not test restoration.</p><button type="button" class="btn" id="system-create-backup" ${status.can_create_local && !status.busy ? '' : 'disabled'}>Create verified local recovery archive</button><p id="system-backup-status" role="status" class="accounts-note">${status.busy ? 'A backup is being captured.' : ''}</p><p class="accounts-note">During capture, new submissions receive a retry message while active saves finish. Local archive limit: ${e(status.source_limit_mb)} MB of source data. Download a copy to a separate device after creation.</p><div style="margin:18px 0"><button type="button" class="btn secondary" id="system-audit-run">Check migration data readiness</button><div id="system-audit-results" aria-live="polite"></div></div><div class="table-wrap"><table><thead><tr><th>Created (Nepal)</th><th>Archive</th><th>Integrity</th><th>Restore test</th><th>Actions</th></tr></thead><tbody>${status.local_backups.map((b) => `<tr><td>${e(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kathmandu', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(b.created_at)))}</td><td>${e((Number(b.archive_bytes) / 1024 / 1024).toFixed(2))} MB · ${e(b.file_count)} files</td><td>${e(b.integrity)}</td><td>Not performed</td><td><a class="linkbutton" href="/api/system/backups/${e(b.id)}/download">Download</a> <button type="button" class="linkbutton" data-backup-verify="${e(b.id)}">Verify again</button> <button type="button" class="linkbutton" data-backup-drill="${e(b.id)}">Test file recovery</button></td></tr>`).join('') || '<tr><td colspan="5" class="empty">No local recovery archives yet.</td></tr>'}</tbody></table></div></div></section>`;
    const reload = () => loadSystemBackups({ root, api, toast, enhanceDataTables, csrf, company });
    root.querySelector('#system-refresh').onclick = reload;
    root.querySelector('#system-create-backup').onclick = async (event) => {
      event.target.disabled = true;
      const hint = root.querySelector('#system-backup-status');
      hint.textContent = 'Waiting for active saves, then capturing records and uploaded files…';
      try {
        await api('system/backups', 'POST', {});
        await reload();
        toast('Recovery archive created and integrity checked. Download a separate copy.');
      } catch (error) {
        hint.textContent = error.message;
        event.target.disabled = false;
      }
    };
    root.querySelector('#system-audit-run').onclick = async (event) => {
      event.target.disabled = true;
      const results = root.querySelector('#system-audit-results');
      results.textContent =
        'Read-only audit running. Local writes pause briefly for a consistent check…';
      try {
        const data = await api('system/readiness', 'POST', {});
        if (!root.isConnected) return;
        results.innerHTML = readinessHtml(data);
        enhanceDataTables?.({ root: results, csrf, company, page: 'Migration audit', toast });
        results.querySelector('#system-audit-download').onclick = () => {
          const url = URL.createObjectURL(
              new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
            ),
            a = document.createElement('a');
          a.href = url;
          a.download = 'nirman-data-audit-' + data.checked_at.slice(0, 10) + '.json';
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        };
      } catch (error) {
        results.textContent = error.message;
      } finally {
        event.target.disabled = false;
      }
    };
    root.querySelectorAll('[data-backup-drill]').forEach(
      (button) =>
        (button.onclick = async () => {
          button.disabled = true;
          const hint = root.querySelector('#system-backup-status');
          hint.textContent =
            'Extracting into a new isolated recovery folder and checking every file…';
          try {
            const result = await api(
              'system/backups/' + button.dataset.backupDrill + '/drill',
              'POST',
              {},
            );
            hint.textContent =
              'File recovery passed: ' +
              result.file_count +
              ' files. Isolated folder: ' +
              result.destination +
              '. Application and database restoration are still untested.';
          } catch (error) {
            hint.textContent = error.message;
          } finally {
            button.disabled = false;
          }
        }),
    );
    root.querySelectorAll('[data-backup-verify]').forEach(
      (button) =>
        (button.onclick = async () => {
          button.disabled = true;
          try {
            await api('system/backups/' + button.dataset.backupVerify + '/verify', 'POST', {});
            toast('Archive and file checksums verified. A restore test is still required.');
          } catch (error) {
            toast(error.message);
          } finally {
            button.disabled = false;
          }
        }),
    );
  } catch (error) {
    if (root.isConnected) root.innerHTML = `<p class="form-error">${e(error.message)}</p>`;
  }
}
