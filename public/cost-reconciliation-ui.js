import { loadCostControl } from './cost-control-ui.js?v=commercialposition1';
const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const money = (v) =>
    'NPR ' +
    new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
      Number(v || 0),
    ),
  day = (v) => String(v || '').slice(0, 10);
export async function loadCostReconciliation(context) {
  const { id, root, api, modal, close, toast, enhanceDataTables, csrf, company } = context;
  if (!root) return;
  const path = 'projects/' + encodeURIComponent(id) + '/cost-reconciliation';
  try {
    const data = await api(path);
    if (!root.isConnected) return;
    const s = data.summary,
      metric = (title, value, note) =>
        `<div class="project-metric"><small>${esc(title)}</small><strong>${value === null ? 'Restricted' : money(value)}</strong><span>${esc(note)}</span></div>`,
      table = (headers, rows) =>
        `<div class="table-wrap"><table><thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((c) => `<td>${c ?? '—'}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${headers.length}" class="empty">No records.</td></tr>`}</tbody></table></div>`,
      section = (title, body) =>
        `<section class="project-section"><h3>${esc(title)}</h3>${body}</section>`;
    root.innerHTML = `${data.can_view_cost_control ? '<div id="cost-control-host">Loading cost budget and source reviews…</div>' : ''}<div class="timeline-heading"><h3>Project cost reconciliation</h3><button type="button" class="linkbutton" id="cost-refresh">Refresh costs</button></div><p class="accounts-note">All-time totals for this project. The project report-period filter does not apply here. Purchase bills use tax-inclusive posted totals; drafts and voided bills are excluded. These are purchase-register figures, not stock consumption, a general ledger, or a complete project profit statement.</p><div class="project-metrics">${metric('Posted purchase bills', s.posted_purchase_bills, 'Purchase cost recorded in Accounts')}${metric('Purchase bills outstanding', s.purchase_outstanding, 'Posted bills less allocated posted payments')}${metric('Cash paid in Accounts', s.cash_paid, 'Includes advances; does not add to purchase cost')}${metric('Cash not allocated to bills', s.unallocated_cash, 'Posted outflows awaiting bill allocation')}${metric('Unbilled PO commitments', s.remaining_po_commitments, 'Order value less linked posted purchase bills')}${metric('Expenses needing reconciliation', s.unreconciled_expenses, 'Approved expense requests without a valid confirmed bill match')}</div>${data.labour ? section('Separate labour ledger', `<p>Earned wages: <b>${money(data.labour.earned)}</b> · Recorded payments / advances: <b>${money(data.labour.paid)}</b> · Net wage balance: <b>${money(data.labour.balance)}</b></p><p class="accounts-note">Shown separately because wages or payments may also have been entered in Accounts. This amount is not added to posted purchase bills.</p>`) : ''}${section(
      'Posted purchase bills',
      table(
        ['Bill / date', 'PO reference', 'Purchase total', 'Settled', 'Outstanding'],
        data.bills.map((b) => [
          `${esc(b.number)}<br>${day(b.bill_date)}`,
          esc(
            data.orders.find((o) => o.id === b.purchase_order_id)?.po_no ||
              (b.purchase_order_id ? 'Linked PO' : 'No PO'),
          ),
          money(b.total),
          money(b.paid),
          money(b.outstanding),
        ]),
      ),
    )}${
      data.can_view_commitments
        ? section(
            'Purchase-order commitments',
            table(
              [
                'PO / supplier',
                'Status',
                'Order value',
                'Posted billed',
                'Unbilled commitment',
                'Over-order billed',
              ],
              data.orders.map((o) => [
                `${esc(o.po_no)}<br>${esc(o.supplier_name)}`,
                esc(o.status),
                money(o.total),
                money(o.posted_billed),
                money(o.remaining_commitment),
                money(o.variance),
              ]),
            ) +
              '<p class="accounts-note">Closed means received, not necessarily invoiced or paid. Do not add full purchase-order value to posted bills; the remaining commitment excludes the billed portion.</p>',
          )
        : ''
    }${section(
      'Expense register: confirm source matches',
      `<p class="accounts-note">A same-amount bill is a candidate only. Check supplier, date and invoice evidence before confirming. Matching changes classification here and does not post, pay, approve or void either record.</p>` +
        table(
          ['Expense / date', 'Amount', 'Reconciliation', 'Matching purchase bill', 'Action'],
          data.expenses.map((e) => {
            const bill = data.bills.find((b) => b.id === e.linked_bill_id);
            return [
              `${esc(e.description)}<br>${day(e.expense_date)}`,
              money(e.amount),
              e.linked_bill_id
                ? `Confirmed same transaction<br><small>By ${esc(e.linked_by_name)}</small>`
                : e.stale_link
                  ? 'Previous match invalid: review required'
                  : `${e.candidates.length} same-amount candidates`,
              esc(bill?.number || 'Unmatched'),
              data.can_link
                ? `<button class="linkbutton" data-cost-match="${esc(e.id)}">${e.linked_bill_id ? 'Review / remove match' : 'Reconcile'}</button>`
                : 'Accounts user with bill posting permission required',
            ];
          }),
        ),
    )}${section(
      'Equipment invoice reconciliation',
      table(
        [
          'Source',
          'Invoice / reference',
          'Recorded invoice amount',
          'Operational review',
          'Accounts state',
        ],
        data.equipment.map((e) => [
          esc(e.kind),
          esc(e.reference),
          money(e.amount),
          esc(e.review_status),
          e.match_valid
            ? 'Included in posted purchase bills'
            : e.posted_bill
              ? 'Amount mismatch: review required'
              : e.bill_id
                ? 'Linked bill not posted / no longer active'
                : 'Not linked to an Accounts bill',
        ]),
      ) +
        '<p class="accounts-note">Equipment source amounts are evidence for review, not extra costs added to the purchase-bill total. Open Accounts equipment expenses to verify and link the invoice.</p>',
    )}<p class="accounts-note">The purchase register above remains separate from cost-source reviews. Authorised users can review split source coverage in the cost budget panel. The older expense-to-bill matching action below supports one full approved expense per full posted bill.</p>`;
    if (data.can_view_cost_control)
      await loadCostControl({ ...context, root: root.querySelector('#cost-control-host') });
    enhanceDataTables({ root, csrf, company, page: 'Project cost reconciliation', toast });
    root.querySelector('#cost-refresh').onclick = () => loadCostReconciliation(context);
    root.querySelectorAll('[data-cost-match]').forEach(
      (button) =>
        (button.onclick = () => {
          const expense = data.expenses.find((e) => e.id === button.dataset.costMatch);
          modal(
            `<form id="cost-match-form"><div class="modal-header"><h2>Confirm expense source</h2><button type="button" data-close>×</button></div><div class="form-grid"><p class="wide">${esc(expense.description)} · ${money(expense.amount)}</p><label class="field wide">Posted purchase bill<select name="bill_id"><option value="">Unmatched / remove previous match</option>${data.bills
              .filter((b) => Number(b.total) === Number(expense.amount))
              .map(
                (b) =>
                  `<option value="${esc(b.id)}" ${b.id === expense.linked_bill_id ? 'selected' : ''}>${esc(b.number)} · ${day(b.bill_date)} · ${money(b.total)}</option>`,
              )
              .join(
                '',
              )}</select></label><label class="check-row wide"><input type="checkbox" name="confirmed">I checked the invoice evidence and these records represent the same transaction.</label><p class="accounts-note wide">Equal amounts alone do not prove a match. Unmatched expenses remain flagged for review.</p></div><p class="form-error" role="alert"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">Save reconciliation</button></div></form>`,
          );
          document.querySelector('#cost-match-form').onsubmit = async (event) => {
            event.preventDefault();
            event.submitter.disabled = true;
            const form = event.target,
              body = Object.fromEntries(new FormData(form));
            try {
              await api(path, body.bill_id ? 'POST' : 'DELETE', {
                expense_id: expense.id,
                bill_id: body.bill_id,
                confirmed: form.elements.confirmed.checked,
              });
              close();
              await loadCostReconciliation(context);
              toast('Reconciliation saved');
            } catch (error) {
              form.querySelector('.form-error').textContent = error.message;
              event.submitter.disabled = false;
            }
          };
        }),
    );
  } catch (error) {
    if (root.isConnected) {
      root.innerHTML = `<p class="form-error">${esc(error.message)}</p><button type="button" class="btn secondary" id="cost-retry">Retry</button>`;
      root.querySelector('#cost-retry').onclick = () => loadCostReconciliation(context);
    }
  }
}
