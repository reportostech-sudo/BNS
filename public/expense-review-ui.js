import { canReviewSubmission } from './review-access.js';
import { bindPartyPickers, partyPicker } from './party-picker.js';
import { escapeHtml as e, formatNpr as cash, shortDate } from './ui-utils.js';

function equipmentExpenseRows({ fuel = [], maintenance = [], reviews = [], can, user }) {
  const byId = new Map(reviews.map((review) => [review.id, review]));
  const canVerify = can('approve:equipment_logs');
  return [
    ...fuel
      .filter((r) => r.status === 'Fulfilled' && !r.stock_movement_id)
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
  ].map((record) => {
    const review = byId.get(record.id);
    return {
      ...record,
      review,
      can_verify:
        canVerify &&
        !review?.bill_id &&
        review?.operational_status !== 'Verified' &&
        canReviewSubmission(user, record.requested_by, record.fulfilled_by, record.completed_by),
    };
  });
}

export function pendingEquipmentExpenseCount(context) {
  return equipmentExpenseRows(context).filter((record) => record.can_verify).length;
}

export function expenseReviewPanel({
  fuel = [],
  maintenance = [],
  reviews = [],
  bills = [],
  equipment = [],
  projects = [],
  can,
  user,
  mode = 'accounts',
}) {
  const records = equipmentExpenseRows({ fuel, maintenance, reviews, can, user });
  const visible = mode === 'operations' ? records.filter((record) => record.can_verify) : records;
  return `<div class="expense-review-list">${
    visible
      .map((r) => {
        const review = r.review,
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
            : review?.operational_status === 'Pending'
              ? 'Pending verification'
              : review?.operational_status || 'Pending verification',
          machine = equipment.find((m) => m.id === r.equipment_id);
        const actions = [
          r.can_verify
            ? `<button type="button" class="btn secondary" data-expense-action="verify:${r.kind}:${e(r.id)}">Verify completion</button>
                <button type="button" class="btn secondary" data-expense-action="return:${r.kind}:${e(r.id)}">Return for clarification</button>`
            : '',
          mode === 'accounts' &&
          can('create:bills') &&
          review?.operational_status === 'Verified' &&
          !review.bill_id
            ? `<button type="button" class="btn" data-expense-action="create:${r.kind}:${e(r.id)}">Create draft purchase bill</button>
                <button type="button" class="btn secondary" data-expense-action="link:${r.kind}:${e(r.id)}">Link existing bill</button>`
            : '',
          bill
            ? `<button type="button" class="btn secondary" data-bill-view="${e(bill.id)}">View bill ${e(bill.number)}</button>`
            : '',
          bill?.status === 'Draft' && can('post:bills')
            ? `<button type="button" class="btn" data-bill-post="${e(bill.id)}">Review and post</button>`
            : '',
          bill?.status === 'Posted' && Number(bill.outstanding) > 0 && can('create:payments')
            ? `<button type="button" class="btn" data-bill-pay="${e(bill.id)}">Record payment</button>`
            : '',
        ]
          .join('')
          .trim();
        const project = projects.find((p) => p.id === r.project_id)?.name || 'Assigned project';
        const expenseDate = shortDate(r.expense_date);
        return `<article class="card expense-review-card">
          <header class="expense-review-head">
            <div>
              <h2>${e(r.equipment_name || machine?.name || 'Equipment')} · ${r.kind === 'fuel' ? 'Fuel refill' : 'Maintenance'}</h2>
              <ul class="expense-review-meta">
                <li>${e(project)}</li>
                ${expenseDate ? `<li><time datetime="${e(expenseDate)}">${e(expenseDate)}</time></li>` : ''}
                ${r.receipt_reference ? `<li>Receipt ${e(r.receipt_reference)}</li>` : ''}
              </ul>
            </div>
            <strong class="expense-review-amount">${r.value == null ? 'Amount missing' : cash(r.value)}</strong>
          </header>
          <div class="expense-review-body">
            <div class="expense-review-details">
              ${r.work ? `<p class="expense-review-work">${e(r.work)}</p>` : ''}
              <div class="expense-review-verification">
                <span class="expense-review-status" data-status="${e(state)}">${e(state)}</span>
                ${review?.verified_by_name ? `<span>${review.operational_status === 'Returned' ? 'Returned by' : 'Verified by'} ${e(review.verified_by_name)}</span>` : ''}
              </div>
              ${review?.review_note ? `<p class="expense-review-note">${e(review.review_note)}</p>` : ''}
            </div>
            ${
              r.invoice_photo
                ? `<button type="button" class="expense-review-invoice" data-invoice-preview="${r.kind === 'fuel' ? 'Fuel invoice' : 'Maintenance invoice'}">
              <img alt="" src="data:${e(r.invoice_photo.type)};base64,${e(r.invoice_photo.data)}">
              <span>View invoice photo</span>
            </button>`
                : '<span class="expense-review-no-invoice">Invoice photo missing</span>'
            }
          </div>
          ${
            actions || bill
              ? `<footer class="expense-review-footer">
            ${actions ? `<div class="expense-review-actions">${actions}</div>` : ''}
            ${bill ? `<p class="expense-review-balances">Settled <strong>${cash(bill.settled)}</strong> · Outstanding <strong>${cash(bill.outstanding)}</strong></p>` : ''}
          </footer>`
              : ''
          }
        </article>`;
      })
      .join('') ||
    (mode === 'operations'
      ? '<div class="empty">No equipment expenses awaiting verification.</div>'
      : '<div class="empty">No completed fuel or maintenance expenses.</div>')
  }</div>`;
}
export function bindExpenseReview({
  root = document,
  records,
  can,
  api,
  modal,
  close,
  refresh,
  toast,
}) {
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
              ? `${partyPicker({
                  name: 'party_id',
                  label: 'Supplier',
                  parties: (records.parties || []).filter((p) =>
                    ['Supplier', 'Other'].includes(p.type),
                  ),
                  value: records.parties?.find(
                    (party) =>
                      party.type === 'Supplier' &&
                      party.name.toLowerCase() === source.workshop?.trim().toLowerCase(),
                  )?.id,
                  canAdd: can?.('manage:parties'),
                  addType: 'Supplier',
                })}<label class="field">Invoice number<input name="number" value="${e(source.receipt_reference)}" maxlength="80" required></label><p class="accounts-note wide">A draft bill uses the recorded total. Check the supplier, tax breakdown, and invoice before posting it. Payment is recorded separately.</p>`
              : action === 'link'
                ? `<label class="field wide">Purchase bill<select name="bill_id" required><option value="">Choose matching bill</option>${candidates.map((b) => `<option value="${e(b.id)}">${e(b.number)} · ${cash(b.total)} · ${e(b.status)}</option>`).join('')}</select><small>Only bills for the same project and exact invoice amount are listed.</small></label>`
                : `<label class="field wide">${action === 'return' ? 'Reason / required correction' : 'Verification note'}<textarea name="note" maxlength="1000" rows="3" ${action === 'return' ? 'required' : ''}></textarea></label>`
          }</div><p class="form-error"></p><div class="modal-footer"><button type="button" class="btn secondary" id="cancel-expense-review">Cancel</button><button class="btn">${action === 'verify' ? 'Confirm verification' : action === 'return' ? 'Return record' : action === 'create' ? 'Create draft bill' : 'Link bill'}</button></div></form>`,
        );
        document.querySelector('#cancel-expense-review').onclick = close;
        const form = document.querySelector('#expense-review-form');
        bindPartyPickers(form, {
          api,
          parties: records.parties || [],
          defaults: () => ({ name: source.workshop }),
        });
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
            toast(action === 'verify' ? 'Equipment expense verified' : 'Equipment expense updated');
          } catch (error) {
            form.querySelector('.form-error').textContent = error.message;
            event.submitter.disabled = false;
          }
        };
      }),
  );
}
