const e = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const cash = (v) => 'NPR ' + Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 });
export function expenseReviewPanel({
  fuel = [],
  maintenance = [],
  reviews = [],
  bills = [],
  equipment = [],
  projects = [],
  can,
  userId,
  mode = 'accounts',
}) {
  const records = [
    ...fuel
      .filter((r) => r.status === 'Fulfilled')
      .map((r) => ({
        ...r,
        kind: 'fuel',
        value: r.refill_amount,
        work: r.purpose,
        expense_date: r.fulfilled_date,
      })),
    ...maintenance
      .filter((r) => r.status === 'Completed')
      .map((r) => ({
        ...r,
        kind: 'maintenance',
        value: r.actual_cost,
        work: r.work_done,
        expense_date: r.completed_date,
      })),
  ];
  return `<div class="resource-grid">${
    records
      .map((r) => {
        const review = reviews.find((v) => v.id === r.id),
          bill = bills.find((b) => b.id === review?.bill_id),
          state = bill
            ? bill.status === 'Voided'
              ? 'Bill voided'
              : bill.status === 'Draft'
                ? 'Draft bill'
                : Number(bill.outstanding) <= 0
                  ? 'Paid'
                  : Number(bill.settled) > 0
                    ? 'Partially paid'
                    : 'Unpaid'
            : review?.operational_status || 'Pending verification',
          self = [r.requested_by, r.fulfilled_by, r.completed_by].includes(userId),
          machine = equipment.find((m) => m.id === r.equipment_id);
        return `<article class="card"><div class="card-head"><div><h2>${e(r.equipment_name || machine?.name || 'Equipment')} · ${r.kind === 'fuel' ? 'Fuel refill' : 'Maintenance'}</h2><p>${e(String(r.expense_date || '').slice(0, 10))} · ${e(projects.find((p) => p.id === r.project_id)?.name || 'Assigned project')} · ${e(r.receipt_reference)}</p></div><strong>${r.value == null ? 'Amount missing' : cash(r.value)}</strong></div><div style="padding:0 20px 20px"><p>${e(r.work)}</p><p><b>${e(state)}</b>${review?.verified_by_name ? ' · Verified by ' + e(review.verified_by_name) : ''}</p>${review?.review_note ? `<p>${e(review.review_note)}</p>` : ''}${r.invoice_photo ? `<img tabindex="0" role="button" title="Click to view invoice" alt="Fuel invoice" style="max-width:72px;max-height:72px" src="data:${e(r.invoice_photo.type)};base64,${e(r.invoice_photo.data)}">` : '<small>Invoice photo missing</small>'}<div class="actions" style="margin-top:12px;flex-wrap:wrap">${can('approve:equipment_logs') && !self && !review?.bill_id ? `<button class="btn secondary" data-expense-action="verify:${r.kind}:${r.id}">Verify completion</button><button class="btn secondary" data-expense-action="return:${r.kind}:${r.id}">Return for clarification</button>` : ''}${mode === 'accounts' && can('create:bills') && review?.operational_status === 'Verified' && !review.bill_id ? `<button class="btn" data-expense-action="create:${r.kind}:${r.id}">Create draft purchase bill</button><button class="btn secondary" data-expense-action="link:${r.kind}:${r.id}">Link existing bill</button>` : ''}${bill ? `<button class="btn secondary" data-bill-view="${bill.id}">View bill ${e(bill.number)}</button>${bill.status === 'Draft' && can('post:bills') ? `<button class="btn" data-bill-post="${bill.id}">Review and post</button>` : ''}${bill.status === 'Posted' && Number(bill.outstanding) > 0 && can('create:payments') ? `<button class="btn" data-bill-pay="${bill.id}">Record payment</button>` : ''}<small>Settled ${cash(bill.settled)} · Outstanding ${cash(bill.outstanding)}</small>` : ''}</div>${!review?.bill_id ? '<p class="accounts-note">Verify the actual work and invoice before linking a bill. No payment has been recorded by this submission.</p>' : ''}</div></article>`;
      })
      .join('') ||
    '<div class="empty">No completed fuel or maintenance submissions to verify.</div>'
  }</div>`;
}
export function bindExpenseReview({ root = document, records, api, modal, close, refresh, toast }) {
  root.querySelectorAll('[data-expense-action]').forEach(
    (button) =>
      (button.onclick = () => {
        const [action, kind, id] = button.dataset.expenseAction.split(':'),
          source = (kind === 'fuel' ? records.fuel : records.maintenance)?.find((r) => r.id === id);
        if (!source) return;
        const candidates = (records.bills || []).filter(
          (b) =>
            b.type === 'Purchase' &&
            b.status !== 'Voided' &&
            b.project_id === source.project_id &&
            Math.round(Number(b.total) * 100) ===
              Math.round(
                Number(kind === 'fuel' ? source.refill_amount : source.actual_cost) * 100,
              ) &&
            !(records.reviews || []).some((r) => r.bill_id === b.id),
        );
        const labels = {
          verify: 'Verify equipment expense',
          return: 'Return expense for clarification',
          create: 'Create linked purchase bill',
          link: 'Link existing purchase bill',
        };
        modal(
          `<form id="expense-review-form"><div class="modal-header"><h2>${labels[action]}</h2><button type="button" data-close>×</button></div><div class="form-grid">${
            action === 'create'
              ? `<label class="field">Supplier<select name="party_id" required><option value="">Choose supplier</option>${(
                  records.parties || []
                )
                  .filter((p) => ['Supplier', 'Other'].includes(p.type))
                  .map((p) => `<option value="${e(p.id)}">${e(p.name)}</option>`)
                  .join(
                    '',
                  )}</select></label><label class="field">Invoice number<input name="number" value="${e(source.receipt_reference)}" maxlength="80" required></label><p class="accounts-note wide">A draft bill uses the recorded total. Check the supplier, tax breakdown, and invoice before posting it. Payment is recorded separately.</p>`
              : action === 'link'
                ? `<label class="field wide">Purchase bill<select name="bill_id" required><option value="">Choose matching bill</option>${candidates.map((b) => `<option value="${e(b.id)}">${e(b.number)} · ${cash(b.total)} · ${e(b.status)}</option>`).join('')}</select><small>Only bills for the same project and exact invoice amount are listed.</small></label>`
                : `<label class="field wide">${action === 'return' ? 'Reason / required correction' : 'Verification note'}<textarea name="note" maxlength="1000" rows="3" ${action === 'return' ? 'required' : ''}></textarea></label>`
          }</div><p class="form-error"></p><div class="modal-footer"><button type="button" class="btn secondary" id="cancel-expense-review">Cancel</button><button class="btn">${action === 'verify' ? 'Confirm verification' : action === 'return' ? 'Return record' : action === 'create' ? 'Create draft bill' : 'Link bill'}</button></div></form>`,
        );
        document.querySelector('#cancel-expense-review').onclick = close;
        const form = document.querySelector('#expense-review-form');
        form.onsubmit = async (event) => {
          event.preventDefault();
          event.submitter.disabled = true;
          try {
            await api('commerce/equipment-expenses/' + id, 'PATCH', {
              ...Object.fromEntries(new FormData(form)),
              action,
              source_type: kind,
            });
            close();
            await refresh();
            toast('Equipment expense updated');
          } catch (error) {
            form.querySelector('.form-error').textContent = error.message;
            event.submitter.disabled = false;
          }
        };
      }),
  );
}
