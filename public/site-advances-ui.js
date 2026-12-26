import { escapeHtml as e, kathmanduToday, shortDate, statusBadge } from './ui-utils.js';
import { newSubmissionId } from './field-drafts.js';
import { pageRoute } from './navigation-state.js';
import { addPartyLookup } from './party-picker.js';

const endpoint = 'site-advances';
const attachmentUrl = (advance, claim) =>
  '/api/' +
  endpoint +
  '/' +
  encodeURIComponent(advance.id) +
  '/claims/' +
  encodeURIComponent(claim.id) +
  '/attachment';
const attachmentLinks = (url) =>
  `<a class="linkbutton" href="${e(url)}?preview=1" target="_blank" rel="noopener">Preview</a>
   <a class="linkbutton" href="${e(url)}" download>Download</a>`;
const rupeeFormat = new Intl.NumberFormat('en-IN');
const money = (minor) => {
  const amount = BigInt(minor);
  const fraction = (amount % 100n).toString().padStart(2, '0').replace(/0$/, '');
  return 'NPR ' + rupeeFormat.format(amount / 100n) + (amount % 100n ? '.' + fraction : '');
};
const option = ({ id, name }) => `<option value="${e(id)}">${e(name)}</option>`;
const amountField = (max) =>
  `<label class="field">Amount (NPR)<input name="amount" type="number" inputmode="decimal" min="0.01" max="${max}" step="0.01" required></label>`;
const dayField = (name, label) =>
  `<label class="field">${label}<input type="date" name="${name}" max="${kathmanduToday()}" value="${kathmanduToday()}" required></label>`;
const fileField = `<label class="field wide">Invoice or receipt<input name="attachment" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" required><small>PDF, JPG, PNG or WebP, up to 5 MB.</small></label>`;

function readAttachment(file) {
  if (!file || !file.size || file.size > 5 * 1024 * 1024)
    throw Error('Choose an invoice or receipt up to 5 MB.');
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(Error('Could not read the attachment. Try selecting it again.'));
    reader.onload = () => resolve({ name: file.name, data: String(reader.result).split(',')[1] });
    reader.readAsDataURL(file);
  });
}

export async function mountSiteAdvances({
  root,
  api,
  modal,
  close,
  toast,
  canManageTeam,
  canReviewBills,
  canAddParty,
  onChanged,
}) {
  if (!root) return;
  let data;
  let view = 'advances';
  let projectFilter = '';
  let managerFilter = '';
  let search = '';
  const expanded = new Set();

  const matches = (fields) =>
    fields.some((field) =>
      String(field || '')
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
    );
  const matchesAdvance = (row) =>
    matches([row.project_name, row.manager_name, row.reviewer_name, row.disbursement_reference]);
  const matchingClaims = (advance) =>
    matchesAdvance(advance)
      ? advance.claims
      : advance.claims.filter((claim) =>
          matches([claim.payee, claim.bill_reference, claim.description, claim.status]),
        );

  function advanceCard(advance) {
    const bills = matchingClaims(advance);
    const reviewerOptions =
      data.projects.find((project) => project.id === advance.project_id)?.reviewers || [];
    const canReassign =
      data.can_issue &&
      reviewerOptions.some(
        (person) =>
          (person.id !== advance.manager_id || person.can_review_own) &&
          person.id !== advance.reviewer_id,
      );
    return `<section class="card security-card" data-record-id="${e(advance.id)}">
      <div class="card-head"><div><h2>${e(advance.project_name)} · ${e(advance.manager_name)}</h2><p>${shortDate(advance.issued_on)} · ${e(advance.disbursement_reference)} · Issued by ${e(advance.issued_by_name)}</p><p>Head Office reviewer <strong>${e(advance.reviewer_name)}</strong></p></div>
      <div class="actions">${advance.can_submit ? `<button type="button" class="btn secondary" data-site-claim="${e(advance.id)}" ${advance.available_minor <= 0 ? 'disabled' : ''}>Submit expenditure bill</button>` : ''}
      ${canReassign ? `<button type="button" class="linkbutton" data-site-reassign="${e(advance.id)}">Change reviewer</button>` : ''}</div></div>
      <div class="table-wrap" data-no-pagination="true"><table aria-label="Site advance balance"><thead><tr>
      <th>Issued</th><th>Approved spending</th><th>Remaining balance</th><th>Pending bills</th><th>Available to submit</th></tr></thead><tbody><tr>
      <td>${money(advance.amount_minor)}</td><td>${money(advance.approved_minor)}</td><td><strong>${money(advance.balance_minor)}</strong></td><td>${money(advance.pending_minor)}</td><td>${money(advance.available_minor)}</td>
      </tr></tbody></table></div>
      <details data-site-bills="${e(advance.id)}" ${expanded.has(advance.id) || (search.trim() && bills.length) ? 'open' : ''} class="site-advance-bills"><summary>Expenditure bills (${bills.length})</summary>
      ${
        bills.length
          ? `<div class="table-wrap" data-no-pagination="true"><table aria-label="Expenditure bills"><thead><tr><th>Payment date</th><th>Payee and bill</th><th>Amount</th><th>Status</th><th>Invoice or receipt</th><th>Review</th></tr></thead><tbody>
      ${bills
        .map(
          (
            claim,
          ) => `<tr data-record-id="${e(claim.id)}"><td>${shortDate(claim.expense_date)}</td><td><strong>${e(claim.payee)} · ${e(claim.bill_reference)}</strong><small>${e(claim.description)}</small></td><td>${money(claim.amount_minor)}</td>
      <td>${statusBadge(claim.status)}</td><td><small>${e(claim.attachment_name)}</small>
      <div class="actions">${attachmentLinks(attachmentUrl(advance, claim))}</div></td>
      <td>${
        claim.status === 'Pending' && advance.can_review
          ? reviewButton(advance, claim)
          : `${e(claim.reviewed_by_name)}${claim.reviewed_at ? `<small>${e(new Date(claim.reviewed_at).toLocaleDateString('en-GB', { timeZone: 'Asia/Kathmandu' }))}</small>` : ''}${claim.review_note ? `<small>${e(claim.review_note)}</small>` : ''}`
      }</td></tr>`,
        )
        .join('')}</tbody></table></div>`
          : '<p class="accounts-note">No bills submitted.</p>'
      }</details></section>`;
  }

  function reviewButton(advance, claim) {
    return `<button type="button" class="btn secondary" data-site-review="${e(claim.id)}" data-site-advance="${e(advance.id)}">Review bill</button>`;
  }

  function draw() {
    if (!root.isConnected) return;
    const { records, can_issue: canIssue } = data;
    const projects = new Map(records.map((row) => [row.project_id, row.project_name]));
    const managers = new Map(records.map((row) => [row.manager_id, row.manager_name]));
    if (!projects.has(projectFilter)) projectFilter = '';
    if (!managers.has(managerFilter)) managerFilter = '';
    const matching = records.filter(
      (row) =>
        (!projectFilter || row.project_id === projectFilter) &&
        (!managerFilter || row.manager_id === managerFilter) &&
        (matchesAdvance(row) || matchingClaims(row).length),
    );
    const pending = matching
      .filter((row) => row.can_review)
      .flatMap((advance) =>
        matchingClaims(advance)
          .filter((claim) => claim.status === 'Pending')
          .map((claim) => ({ advance, claim })),
      )
      .sort((a, b) => new Date(a.claim.created_at) - new Date(b.claim.created_at));
    const metrics = [
      ['Total issued', 'amount_minor'],
      ['Approved spending', 'approved_minor'],
      ['Pending bills', 'pending_minor'],
      ['Remaining balance', 'balance_minor'],
    ];
    const options = (entries, selected) =>
      [...entries]
        .sort((a, b) => String(a[1]).localeCompare(String(b[1])))
        .map(
          ([id, name]) =>
            `<option value="${e(id)}" ${id === selected ? 'selected' : ''}>${e(name)}</option>`,
        )
        .join('');
    root.innerHTML = `<div class="page-heading"><div><h1>Site advances</h1></div>
      <div class="actions"><button type="button" class="btn secondary" data-site-refresh>Refresh balances and bills</button>
      ${canIssue ? '<button type="button" class="btn" data-site-issue>Record site advance</button>' : ''}</div></div>
      ${
        records.length
          ? `<div class="form-grid">
        <label class="field wide">Search advances and bills<input type="search" data-site-search value="${e(search)}" placeholder="Project, manager, payee or bill reference"></label>
        <label class="field">Project<select data-site-project><option value="">All projects</option>${options(projects, projectFilter)}</select></label>
        <label class="field">Project manager<select data-site-manager><option value="">All managers</option>${options(managers, managerFilter)}</select></label>
      </div>
      <div class="resource-stats">${metrics
        .map(
          ([label, key]) =>
            `<article><span>${label}</span><b>${money(matching.reduce((total, advance) => total + BigInt(advance[key]), 0n))}</b></article>`,
        )
        .join('')}</div>`
          : ''
      }
      ${
        canReviewBills
          ? `<nav class="tabbar" aria-label="Site advance views">
      <button type="button" data-site-view="advances" aria-pressed="${view === 'advances'}" class="${view === 'advances' ? 'active' : ''}">Advances</button>
      <button type="button" data-site-view="review" aria-pressed="${view === 'review'}" class="${view === 'review' ? 'active' : ''}">Bills to review (${pending.length})</button></nav>`
          : ''
      }
      ${
        view === 'review'
          ? pending
              .map(
                ({
                  advance,
                  claim,
                }) => `<article class="card security-card" data-record-id="${e(claim.id)}"><div class="card-head"><div>
          <h2>${e(claim.payee)} · ${money(claim.amount_minor)}</h2>
          <p>${e(advance.project_name)} · ${e(advance.manager_name)}</p>
          <p>${e(claim.bill_reference)} · ${shortDate(claim.expense_date)} · ${e(claim.description)}</p>
          </div><div class="actions">${attachmentLinks(attachmentUrl(advance, claim))}
          ${reviewButton(advance, claim)}</div></div></article>`,
              )
              .join('') ||
            '<p class="accounts-note">No bills awaiting your review in this view.</p>'
          : matching.map(advanceCard).join('') ||
            '<p class="accounts-note">No site advances to show.</p>'
      }`;
    root.querySelector('[data-site-search]')?.addEventListener('input', (event) => {
      const cursor = event.target.selectionStart;
      search = event.target.value;
      draw();
      const input = root.querySelector('[data-site-search]');
      input?.focus();
      if (cursor != null) input?.setSelectionRange(cursor, cursor);
    });
    root.querySelector('[data-site-project]')?.addEventListener('change', (event) => {
      projectFilter = event.target.value;
      draw();
      root.querySelector('[data-site-project]')?.focus();
    });
    root.querySelector('[data-site-manager]')?.addEventListener('change', (event) => {
      managerFilter = event.target.value;
      draw();
      root.querySelector('[data-site-manager]')?.focus();
    });
    root.querySelectorAll('[data-site-view]').forEach((button) => {
      button.onclick = () => {
        view = button.dataset.siteView;
        draw();
        root.querySelector(`[data-site-view="${view}"]`)?.focus();
      };
    });
    const find = (id) => records.find((row) => row.id === id);
    root.querySelector('[data-site-refresh]').addEventListener('click', async (event) => {
      event.currentTarget.disabled = true;
      await load();
      root.querySelector('[data-site-refresh]')?.focus();
    });
    root.querySelector('[data-site-issue]')?.addEventListener('click', issue);
    root.querySelectorAll('[data-site-claim]').forEach((button) => {
      button.onclick = () => submitBill(find(button.dataset.siteClaim));
    });
    root.querySelectorAll('[data-site-review]').forEach((button) => {
      button.onclick = () =>
        reviewBill(find(button.dataset.siteAdvance), button.dataset.siteReview);
    });
    root.querySelectorAll('[data-site-reassign]').forEach((button) => {
      button.onclick = () => reassign(find(button.dataset.siteReassign));
    });
    root.querySelectorAll('[data-site-bills]').forEach((details) => {
      details.ontoggle = () => {
        if (details.open) expanded.add(details.dataset.siteBills);
        else expanded.delete(details.dataset.siteBills);
      };
    });
  }

  function editor(title, fields, label, save) {
    modal(`<form id="site-advance-form"><div class="modal-header"><h2>${e(title)}</h2><button type="button" data-close aria-label="Close">×</button></div>
    <div class="form-grid">${fields}</div><p class="form-error" role="alert"></p>
    <div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn" type="submit">${e(label)}</button></div></form>`);
    const form = document.querySelector('#site-advance-form');
    form.onsubmit = async (event) => {
      event.preventDefault();
      const button = event.submitter;
      const error = form.querySelector('.form-error');
      button.disabled = true;
      error.textContent = '';
      try {
        const message = await save(Object.fromEntries(new FormData(form)));
        if (form.isConnected) close();
        toast(message);
        await load();
        await onChanged?.();
      } catch (failure) {
        error.textContent = failure.message;
        button.disabled = false;
      }
    };
    return form;
  }

  function issue() {
    const submission_id = newSubmissionId();
    const projects = data.projects;
    const teamLink = canManageTeam
      ? `<a class="linkbutton" data-advance-setup-link href="${pageRoute('Staff & teams')}">Open Staff &amp; teams</a>`
      : '<small>Ask a director to update the project’s team access.</small>';
    const form = editor(
      'Record site advance',
      `<label class="field wide">Project<select name="project_id" required>${projects.length ? projects.map((p) => option({ ...p, name: p.code + ' · ' + p.name })).join('') : '<option value="">No projects available</option>'}</select></label>
      <label class="field">Project manager<select name="manager_id" required></select></label>
      <label class="field">Head Office reviewer<select name="reviewer_id" required></select></label>
      <div class="wide" data-advance-setup hidden><p class="accounts-note" role="status"></p>${teamLink}</div>
      ${amountField('999999999999.99')}${dayField('issued_on', 'Disbursement date')}
      <label class="field wide">Transfer or cash voucher reference<input name="disbursement_reference" maxlength="100" required></label>`,
      'Record disbursement',
      async (fields) => {
        await api(endpoint, 'POST', { ...fields, submission_id });
        return 'Site advance recorded.';
      },
    );
    const { project_id: project, manager_id: manager, reviewer_id: reviewer } = form.elements;
    const setup = form.querySelector('[data-advance-setup]');
    const submit = form.querySelector('button[type="submit"]');
    const chosen = () => projects.find((p) => p.id === project.value);
    setup.querySelector('[data-advance-setup-link]')?.addEventListener('click', close);
    manager.onchange = () => {
      const selected = chosen();
      const reviewers =
        selected?.reviewers.filter((p) => p.id !== manager.value || p.can_review_own) || [];
      reviewer.innerHTML = reviewers.length
        ? reviewers.map(option).join('')
        : '<option value="">No eligible reviewer</option>';
      reviewer.disabled = !reviewers.length;
      const message = !selected
        ? 'An accessible project is required to record a site advance.'
        : !manager.value
          ? 'Assign an active user with the Project Manager role to this project in Users & logins.'
          : !reviewers.length
            ? 'Assign a separate reviewer with “Review site advance bills assigned to you” for this project.'
            : '';
      setup.hidden = !message;
      setup.querySelector('p').textContent = message;
      submit.disabled = Boolean(message);
    };
    project.onchange = () => {
      const { managers = [] } = chosen() || {};
      manager.innerHTML = managers.length
        ? managers.map(option).join('')
        : '<option value="">No eligible project manager</option>';
      manager.disabled = !managers.length;
      manager.onchange();
    };
    project.onchange();
  }

  function submitBill(advance) {
    const submission_id = newSubmissionId();
    const form = editor(
      'Submit expenditure bill',
      `<p class="wide">${e(advance.project_name)} · ${money(advance.available_minor)} available to submit</p>
      <label class="field">Supplier or payee<input name="payee" maxlength="150" required></label>
      <label class="field">Bill or receipt number<input name="bill_reference" maxlength="100" required></label>
      ${amountField(advance.available_minor / 100)}${dayField('expense_date', 'Payment date')}
      <label class="field wide">Expense purpose<textarea name="description" maxlength="1000" rows="3" required></textarea></label>
      ${fileField}`,
      'Send for review',
      async ({ attachment, ...fields }) => {
        await api(endpoint + '/' + advance.id + '/claims', 'POST', {
          ...fields,
          submission_id,
          attachment: await readAttachment(attachment),
        });
        expanded.add(advance.id);
        return 'Bill submitted for Head Office review.';
      },
    );
    addPartyLookup(form.elements.payee, { api, canAdd: canAddParty });
  }

  function reviewBill(advance, id) {
    const claim = advance.claims.find((row) => row.id === id);
    const path = endpoint + '/' + advance.id + '/claims/' + id;
    const file = attachmentUrl(advance, claim);
    const form = editor(
      'Review expenditure bill',
      `<div class="wide"><strong>${e(advance.project_name)} · ${e(advance.manager_name)} · ${money(claim.amount_minor)}</strong>
      <p>${e(claim.payee)} · ${e(claim.bill_reference)} · ${shortDate(claim.expense_date)}</p>
      <p>${e(claim.description)}</p><div class="actions">
      <button type="button" class="btn secondary" data-bill-preview-toggle aria-expanded="false" aria-controls="site-bill-preview">Preview bill</button>
      <a class="btn secondary" href="${e(file)}" download>Download invoice or receipt</a></div></div>
      <div id="site-bill-preview" class="wide" hidden>
        <div data-bill-preview></div>
        <a class="linkbutton" href="${e(file)}?preview=1" target="_blank" rel="noopener">Open preview in a new tab</a>
      </div>
      <label class="field">Decision<select name="status" required><option value="">Choose a decision</option><option value="Approved">Approve</option><option value="Rejected">Reject</option></select></label>
      <label class="field wide">Review note <small>Required when rejecting a bill.</small><textarea name="note" maxlength="1000" rows="3"></textarea></label>`,
      'Save decision',
      async (fields) => {
        await api(path + '/review', 'PATCH', fields);
        expanded.add(advance.id);
        return fields.status === 'Approved'
          ? 'Bill approved and advance balance updated.'
          : 'Bill rejected.';
      },
    );
    const preview = form.querySelector('#site-bill-preview');
    const previewButton = form.querySelector('[data-bill-preview-toggle]');
    previewButton.onclick = () => {
      const opening = preview.hidden;
      const host = preview.querySelector('[data-bill-preview]');
      if (opening && !host.firstChild) {
        host.innerHTML =
          claim.attachment_type === 'application/pdf'
            ? `<iframe class="site-bill-pdf" src="${e(file)}?preview=1" title="${e(claim.attachment_name)}"></iframe>`
            : `<img class="site-bill-image" src="${e(file)}?preview=1" alt="${e(claim.attachment_name)}">`;
      }
      preview.hidden = !opening;
      previewButton.textContent = opening ? 'Hide preview' : 'Preview bill';
      previewButton.setAttribute('aria-expanded', String(opening));
    };
    form.elements.status.onchange = () => {
      form.elements.note.required = form.elements.status.value === 'Rejected';
    };
  }

  function reassign(advance) {
    const reviewers = data.projects.find((project) => project.id === advance.project_id).reviewers;
    editor(
      'Change Head Office reviewer',
      `<label class="field wide">Head Office reviewer<select name="reviewer_id" required><option value="">Choose a reviewer</option>${reviewers
        .filter(
          (p) => (p.id !== advance.manager_id || p.can_review_own) && p.id !== advance.reviewer_id,
        )
        .map(option)
        .join('')}</select></label>`,
      'Save reviewer',
      async (fields) => {
        await api(endpoint + '/' + advance.id + '/reviewer', 'PATCH', fields);
        return 'Head Office reviewer updated.';
      },
    );
  }

  async function load() {
    try {
      data = await api(endpoint);
      draw();
    } catch (error) {
      if (root.isConnected)
        root.innerHTML = `<h2>Site advances</h2><p role="status">${e(error.message || 'Could not load site advances.')}</p><button type="button" class="btn secondary">Retry</button>`;
      root.querySelector('button')?.addEventListener('click', load, { once: true });
    }
  }
  await load();
}
