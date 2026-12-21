import { formatNpr } from './ui-utils.js';
import { readFieldFiles } from './field-drafts.js?v=payroll1';
const e = (v) =>
    String(v ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    ),
  money = formatNpr,
  date = (v) => String(v || '').slice(0, 10),
  today = () => new Date(Date.now() + 20700000).toISOString().slice(0, 10);
let selectedProject = '',
  selectedBatch = '';
export async function loadPayroll(context) {
  const { root, api, modal, close, toast, projects, can, enhanceDataTables, csrf, branding } =
    context;
  if (!root) return;
  if (!projects.length) {
    root.innerHTML = '<p class="empty">No assigned projects.</p>';
    return;
  }
  if (context.batchId && projects.some((p) => p.id === context.projectId)) {
    selectedProject = context.projectId;
    selectedBatch = context.batchId;
    context = { ...context, batchId: '' };
  }
  if (!projects.some((p) => p.id === selectedProject)) selectedProject = projects[0].id;
  const project = selectedProject,
    path = 'projects/' + encodeURIComponent(project) + '/payroll';
  try {
    const data = await api(path);
    if (!root.isConnected || project !== selectedProject) return;
    const table = (headers, rows) =>
      `<div class="table-wrap"><table><thead><tr>${headers.map((h) => `<th>${e(h)}</th>`).join('')}</tr></thead><tbody>${rows.join('') || `<tr><td colspan="${headers.length}">No records.</td></tr>`}</tbody></table></div>`;
    if (!data.batches.some((b) => b.id === selectedBatch))
      selectedBatch = data.batches[0]?.id || '';
    const batch = data.batches.find((b) => b.id === selectedBatch),
      lines = data.lines.filter((l) => l.batch_id === selectedBatch);
    root.innerHTML = `<div class="card-head"><label class="field">Payroll project<select id="payroll-project">${projects.map((p) => `<option value="${e(p.id)}" ${p.id === project ? 'selected' : ''}>${e(p.name)}</option>`).join('')}</select></label>${data.can_prepare ? '<button class="btn" id="payroll-prepare">Prepare payroll</button>' : ''}</div><p class="accounts-note">Payroll has its own project and period selection. Only verified attendance with positive earnings can be batched. Wage payments require independent batch approval and receipt evidence. This records money already paid; it does not transfer funds. Existing advances and historical payments stay in the worker ledger.</p>${!data.enabled ? '<p class="summary-note">Payroll batches require PostgreSQL.</p>' : ''}${table(
      ['Batch / period', 'Status', 'Prepared by', 'Reviewed by', 'Action'],
      data.batches
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
        .map(
          (b) =>
            `<tr data-record-id="${e(b.id)}"><td><button class="report-link" data-payroll-batch="${e(b.id)}">${e(b.number)}</button><br>${e(date(b.period_from))} → ${e(date(b.period_to))}</td><td>${e(b.status)}</td><td>${e(b.created_by_name)}</td><td>${e(b.reviewed_by_name || 'Awaiting review')}</td><td>${b.can_review ? `<button class="linkbutton" data-payroll-action="approve:${e(b.id)}">Approve</button> <button class="linkbutton" data-payroll-action="reject:${e(b.id)}">Reject</button>` : ''}${b.can_cancel ? `<button class="linkbutton" data-payroll-action="cancel:${e(b.id)}">Cancel batch</button>` : ''}</td></tr>`,
        ),
    )}${
      batch
        ? `<section class="project-section"><h2>${e(batch.number)} · ${e(batch.status)}</h2><p>${e(batch.note)}<br><small>${e(batch.review_note || 'No review note yet')}</small></p><p class="accounts-note">Payable now is capped by both this batch’s remaining saved earnings and the worker’s recorded Verified/Legacy earnings through period end, less all recorded payments and advances. Reconcile earlier receipts and advances before paying. It is not a deduction schedule or an automatic allocation of historical payments to a specific period.</p>${table(
            [
              'Worker',
              'Approved / prepared earnings',
              'Paid in this batch',
              'Remaining in batch',
              'Available ledger balance',
              'Payable now',
              'Attendance / action',
            ],
            lines.map(
              (l) =>
                `<tr><td>${e(l.worker_name)}<br><small>${e(l.worker_code)}</small></td><td>${e(money(l.earned))}</td><td>${e(money(l.paid))}</td><td>${e(money(l.batch_remaining))}</td><td>${e(money(l.ledger_available))}<br><small>Earlier and current recorded payments: ${e(money(l.all_payments))}</small></td><td>${e(money(l.payable))}</td><td>${l.current ? 'Verified snapshots current' : 'Attendance changed: payment blocked'}<details><summary>${l.attendance_snapshot.length} attendance entries</summary>${l.attendance_snapshot.map((a) => `${e(a.work_date)} · ${e(money(a.earned))}`).join('<br>')}</details>${l.can_pay ? `<button class="btn secondary" data-payroll-pay="${e(l.id)}">Record payment</button>` : ''}</td></tr>`,
            ),
          )}<h3>Payment evidence</h3>${table(
            ['Worker / date', 'Reference / amount', 'Status', 'Proof / receipt note'],
            lines.flatMap((l) =>
              l.payments.map(
                (p) =>
                  `<tr><td>${e(l.worker_name)}<br>${e(date(p.payment_date))}</td><td>${e(p.reference)}<br>${e(money(p.amount))}</td><td>${e(p.status)}${p.void_reason ? '<br>' + e(p.void_reason) : ''}</td><td>${(p.proof || []).map((f) => `<a class="linkbutton" href="/api/payroll-files/${e(f.id)}" target="_blank" rel="noopener">View ${e(f.name)}</a>`).join('<br>')}<br>${e(p.receipt_note)}</td></tr>`,
              ),
            ),
          )}<details><summary>Payroll history</summary>${table(
            ['Date', 'Action', 'User', 'Note'],
            data.events
              .filter((v) => v.batch_id === batch.id)
              .sort((a, b) => new Date(a.created_at) - new Date(b.created_at))
              .map(
                (v) =>
                  `<tr><td>${e(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kathmandu', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(v.created_at)))}</td><td>${e(v.action)}</td><td>${e(v.actor_name)}</td><td>${e(v.note)}</td></tr>`,
              ),
          )}</details></section>`
        : ''
    }`;
    enhanceDataTables?.({
      root,
      csrf,
      company: branding?.company_name,
      page: 'Labour payroll',
      toast,
    });
    root.querySelector('#payroll-project').onchange = (event) => {
      selectedProject = event.target.value;
      selectedBatch = '';
      loadPayroll(context);
    };
    root.querySelectorAll('[data-payroll-batch]').forEach(
      (b) =>
        (b.onclick = () => {
          selectedBatch = b.dataset.payrollBatch;
          loadPayroll(context);
        }),
    );
    const form = (title, body, save) => {
      modal(
        `<form id="payroll-form"><div class="modal-header"><h2>${e(title)}</h2><button type="button" data-close>×</button></div><div class="form-grid">${body}</div><p class="form-error" role="alert"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">Save</button></div></form>`,
      );
      const f = document.querySelector('#payroll-form');
      f.onsubmit = async (event) => {
        event.preventDefault();
        event.submitter.disabled = true;
        try {
          await save(f, Object.fromEntries(new FormData(f)));
          close();
          await context.refresh();
        } catch (error) {
          f.querySelector('.form-error').textContent = error.message;
          event.submitter.disabled = false;
        }
      };
      return f;
    };
    const prepare = root.querySelector('#payroll-prepare');
    if (prepare)
      prepare.onclick = () => {
        const end = today(),
          start = end.slice(0, 7) + '-01';
        form(
          'Prepare verified payroll',
          `<label class="field">Period from<input type="date" name="period_from" value="${start}" required></label><label class="field">Period to<input type="date" name="period_to" value="${end}" max="${end}" required></label><label class="field wide">Preparation note<textarea name="note" required maxlength="1000"></textarea></label><p class="accounts-note wide">This captures all unbatched, Verified positive-wage entries for this project and period. Existing wage amounts are copied without recalculation. Another authorised user must approve the batch.</p>`,
          async (f, body) => {
            const result = await api(path, 'POST', { ...body, action: 'prepare' });
            selectedBatch = result.id;
            toast('Payroll prepared for independent review');
          },
        );
      };
    root.querySelectorAll('[data-payroll-action]').forEach(
      (button) =>
        (button.onclick = () => {
          const [action, id] = button.dataset.payrollAction.split(':'),
            b = data.batches.find((b) => b.id === id);
          form(
            action === 'approve'
              ? 'Approve payroll'
              : action === 'reject'
                ? 'Reject payroll'
                : 'Cancel unpaid payroll',
            `<p class="wide">${e(b.number)} · ${e(date(b.period_from))} to ${e(date(b.period_to))}</p><div class="wide">${table(
              ['Worker', 'Attendance entries', 'Prepared wages', 'Snapshot'],
              data.lines
                .filter((l) => l.batch_id === id)
                .map(
                  (l) =>
                    `<tr><td>${e(l.worker_name)}</td><td>${l.attendance_snapshot.length}</td><td>${e(money(l.earned))}</td><td>${l.current ? 'Current' : 'Changed: approval blocked'}</td></tr>`,
                ),
            )}</div><label class="field wide">Review reason<textarea name="note" required maxlength="1000"></textarea></label><p class="accounts-note wide">Approval authorises recording payments within the batch and ledger limits. Rejection or cancellation releases reserved attendance. A batch with recorded payments cannot be cancelled.</p>`,
            async (f, body) => {
              await api(path, 'POST', { ...body, action, batch_id: id, version: b.version });
              toast('Payroll ' + action + ' saved');
            },
          );
        }),
    );
    root.querySelectorAll('[data-payroll-pay]').forEach(
      (button) =>
        (button.onclick = () => {
          const l = lines.find((l) => l.id === button.dataset.payrollPay);
          form(
            'Record approved wage payment',
            `<p class="wide">${e(l.worker_name)} · ${e(batch.number)}<br>Maximum payable now: <b>${e(money(l.payable))}</b></p><label class="field">Amount paid<input type="number" name="amount" min="0.01" max="${e(l.payable)}" step="0.01" value="${e(l.payable)}" required></label><label class="field">Paid on<input type="date" name="payment_date" min="${e(date(batch.period_to))}" max="${today()}" value="${today()}" required></label><label class="field">Method<select name="method">${['Cash', 'Bank transfer', 'Cheque', 'Wallet'].map((m) => `<option>${m}</option>`).join('')}</select></label><label class="field">Unique reference<input name="reference" maxlength="100" value="${e(batch.number + '-' + l.worker_code + '-' + Date.now().toString(36))}" required></label><label class="field wide">Receipt / payment evidence note<textarea name="receipt_note" maxlength="1000" required></textarea></label><label class="field wide">Signed voucher, receipt or transfer proof<input type="file" name="proof" accept="image/jpeg,image/png,image/webp,application/pdf" multiple required><small>Up to 5 files, 5 MB each, 8 MB total. Uploading proof does not establish a digital worker acknowledgement.</small></label><label class="check-row wide"><input name="reconciled" type="checkbox" required>I checked previous payments and advances and this amount has actually been paid.</label>`,
            async (f, body) => {
              const proof = await readFieldFiles(f, f.elements.proof.files, {
                maxFiles: 5,
                maxFile: 5 * 1024 * 1024,
                maxTotal: 8 * 1024 * 1024,
              });
              await api(path, 'POST', {
                action: 'payment',
                batch_id: batch.id,
                line_id: l.id,
                amount: body.amount,
                payment_date: body.payment_date,
                method: body.method,
                reference: body.reference,
                receipt_note: body.receipt_note,
                reconciled: f.elements.reconciled.checked,
                proof,
              });
              toast('Payroll payment and receipt recorded');
            },
          );
        }),
    );
  } catch (error) {
    if (root.isConnected) root.innerHTML = `<p class="form-error">${e(error.message)}</p>`;
  }
}
