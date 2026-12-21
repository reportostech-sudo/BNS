import { escapeHtml as e, formatNpr, kathmanduToday, shortDate } from './ui-utils.js';
import { newSubmissionId } from './field-drafts.js';
import { addPartyLookup } from './party-picker.js';

const sources = {
  site_advance: 'Site advance',
  head_office: 'Head Office payment request',
};

export const expenseFundingLabel = (expense) => sources[expense.funding_source] || 'Other expense';

export function expensePaymentStatus(expense) {
  if (!expense.funding_source || expense.status === 'Rejected') return '';
  if (expense.paid_on)
    return `<small>Paid ${e(shortDate(expense.paid_on))}${expense.payment_reference ? ' · ' + e(expense.payment_reference) : ''}</small>`;
  if (expense.funding_source === 'head_office' && expense.status === 'Approved')
    return '<small>Awaiting Head Office payment</small>';
  return '';
}

export function expensePaymentAction(expense, canPay) {
  return canPay &&
    expense.funding_source === 'head_office' &&
    expense.status === 'Approved' &&
    !expense.paid_on
    ? `<button type="button" class="linkbutton" data-expense-payment="${e(expense.id)}">Record payment</button>`
    : '';
}

export function expenseFundingSummary(totals) {
  const amount = (key) => Number(totals[key] || 0);
  const measures = [
    ['Total paid', amount('advance_paid') + amount('office_paid')],
    ['Paid from advances', amount('advance_paid')],
    ['Paid by Head Office', amount('office_paid')],
    ['Approved, awaiting payment', amount('office_to_pay')],
    ['Head Office requests pending approval', amount('office_pending')],
    ['Advance bills pending review', amount('advance_pending')],
  ];
  return `<section aria-label="Expense funding totals"><div class="resource-stats expense-funding-stats">${measures
    .map(
      ([label, total]) => `<article><span>${label}</span><b>${formatNpr(total, 2)}</b></article>`,
    )
    .join(
      '',
    )}</div><p class="accounts-note">Totals cover all matching expenses. Advance spending is counted as paid after its bill is approved.</p></section>`;
}

function readReceipt(file) {
  if (!file?.size || file.size > 5 * 1024 * 1024) throw Error('Attach a PDF or photo up to 5 MB.');
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(Error('Could not read the attached bill.'));
    reader.onload = () => resolve({ name: file.name, data: String(reader.result).split(',')[1] });
    reader.readAsDataURL(file);
  });
}

export function bindExpenseFunding({ form, api, projectManager, canAddParty }) {
  const submission_id = newSubmissionId();
  form.querySelector('.form-grid').insertAdjacentHTML(
    'beforeend',
    `
    <label class="field wide">How is this expense funded?<select name="expense_funding">
      ${projectManager ? '' : '<option value="recorded">Other recorded expense</option>'}
      ${projectManager ? '<option value="site_advance">Use my site advance</option>' : ''}
      <option value="head_office">Request payment from Head Office</option>
    </select></label>
    <fieldset class="access-section wide" data-advance-fields hidden>
      <legend>Bill paid from your advance</legend>
      <div class="form-grid">
        <label class="field wide">Site advance<select name="advance_id" required></select></label>
        <label class="field">Supplier or payee<input name="payee" maxlength="150" required></label>
        <label class="field">Bill or receipt number<input name="bill_reference" maxlength="100" required></label>
        <label class="field wide">Invoice or receipt<input name="attachment" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" required><small>PDF, JPG, PNG or WebP, up to 5 MB.</small></label>
      </div>
      <p class="accounts-note" data-advance-note role="status"></p>
    </fieldset>
    <div class="wide" data-recipient hidden><label class="field">Who should Head Office pay?<input name="payment_recipient" maxlength="160" required><small>Enter the supplier or the person to reimburse.</small></label></div>
  `,
  );
  const source = form.elements.expense_funding;
  const project = form.elements.project_id;
  const amount = form.elements.amount;
  const advanceFields = form.querySelector('[data-advance-fields]');
  const recipient = form.querySelector('[data-recipient]');
  const note = form.querySelector('[data-advance-note]');
  const picker = form.elements.advance_id;
  const submit = form.querySelector('button[type="submit"]');
  addPartyLookup(form.elements.payee, { api, canAdd: canAddParty });
  addPartyLookup(form.elements.payment_recipient, { api, canAdd: canAddParty });
  let advances = [];
  let loading = projectManager;
  let loadError = '';
  let chosenByUser = false;
  const matching = () => advances.filter((row) => row.project_id === project.value);

  function draw() {
    const usingAdvance = source.value === 'site_advance';
    advanceFields.hidden = !usingAdvance;
    advanceFields.disabled = !usingAdvance;
    recipient.hidden = source.value !== 'head_office';
    form.elements.payment_recipient.disabled = recipient.hidden;
    submit.textContent = usingAdvance
      ? 'Submit bill'
      : recipient.hidden
        ? 'Save expense'
        : 'Send payment request';
    amount.step = source.value === 'recorded' ? 'any' : '0.01';
    amount.min = '0.01';
    const selected = matching().find((row) => row.id === picker.value);
    if (usingAdvance && selected) amount.max = Number(selected.available_minor) / 100;
    else amount.removeAttribute('max');
    if (!usingAdvance) return;
    note.textContent = loading
      ? 'Checking your available advances…'
      : loadError ||
        (selected
          ? 'The amount is reserved on submission and deducted from the balance when Head Office approves the bill.'
          : 'There is no available advance for this project. Choose Head Office payment to submit a request.');
  }

  function showAdvances() {
    const previous = picker.value;
    const choices = matching();
    picker.innerHTML = choices.length
      ? choices
          .map(
            (row) =>
              `<option value="${e(row.id)}">${e(row.disbursement_reference)} · ${formatNpr(row.available_minor / 100, 2)} available</option>`,
          )
          .join('')
      : '<option value="">No advance available</option>';
    if (choices.some((row) => row.id === previous)) picker.value = previous;
    draw();
  }
  if (projectManager) source.value = 'head_office';
  project.addEventListener('change', showAdvances);
  source.addEventListener('change', () => {
    chosenByUser = true;
    draw();
  });
  picker.addEventListener('change', draw);
  if (projectManager) {
    api('site-advances')
      .then((data) => {
        advances = data.records.filter((row) => row.can_submit && row.available_minor > 0);
        if (!chosenByUser && matching().length) source.value = 'site_advance';
      })
      .catch((error) => {
        loadError = error.message || 'Could not load your advances.';
      })
      .finally(() => {
        loading = false;
        if (form.isConnected) showAdvances();
      });
  }
  showAdvances();
  return async ({ expense_funding, advance_id, attachment, ...fields }) => {
    if (expense_funding === 'site_advance') {
      const file = await readReceipt(attachment);
      await api('site-advances/' + encodeURIComponent(advance_id) + '/claims', 'POST', {
        ...fields,
        submission_id,
        attachment: file,
      });
      return 'Bill submitted. The amount is reserved for review.';
    }
    if (expense_funding === 'head_office') {
      await api('expenses', 'POST', { ...fields, funding_source: 'head_office', submission_id });
      return 'Head Office payment request submitted.';
    }
    await api('expenses', 'POST', fields);
    return 'Expense saved.';
  };
}

export function openExpensePayment({ expense, api, modal, close, refresh, toast }) {
  modal(`<form id="expense-payment-form"><div class="modal-header"><h2>Record Head Office payment</h2><button type="button" data-close aria-label="Close">×</button></div>
  <div class="form-grid"><p class="wide">${formatNpr(expense.amount, 2)} · ${e(expense.payment_recipient)}<br>${e(expense.description)}</p>
  <label class="field">Payment date<input type="date" name="paid_on" value="${kathmanduToday()}" max="${kathmanduToday()}" required></label>
  <label class="field">Transfer or cash voucher reference<input name="payment_reference" maxlength="100" required></label></div>
  <p class="form-error" role="alert"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button type="submit" class="btn">Confirm payment</button></div></form>`);
  const form = document.querySelector('#expense-payment-form');
  form.onsubmit = async (event) => {
    event.preventDefault();
    event.submitter.disabled = true;
    try {
      await api('expenses/' + expense.id, 'PATCH', {
        ...Object.fromEntries(new FormData(form)),
        action: 'record_payment',
      });
    } catch (error) {
      form.querySelector('.form-error').textContent = error.message;
      event.submitter.disabled = false;
      return;
    }
    close();
    toast('Head Office payment recorded.');
    try {
      await refresh();
    } catch (error) {
      toast(error.message);
    }
  };
}
