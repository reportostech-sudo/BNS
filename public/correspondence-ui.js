import { canReviewSubmission } from './review-access.js';
const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const day = (value) => String(value || '').slice(0, 10);
const badge = (value) => `<span class="badge ${esc(value)}">${esc(value)}</span>`;
const files = async (input) =>
  Promise.all(
    [...input.files].map(
      (file) =>
        new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = reject;
          reader.onload = () =>
            resolve({
              name: file.name,
              type: file.type,
              data: String(reader.result).split(',')[1],
            });
          reader.readAsDataURL(file);
        }),
    ),
  );

export async function loadCorrespondence({
  root,
  api,
  modal,
  close,
  toast,
  projects,
  user,
  enhanceDataTables,
  csrf,
  company,
}) {
  if (!root) return;
  let data,
    filter = 'All';
  const reload = async () => {
    data = await api('correspondence');
    draw();
  };
  const projectName = (id) => projects.find((p) => p.id === id)?.name || 'Project';
  const draw = () => {
    const rows = data.records.filter((r) => filter === 'All' || r.kind === filter);
    const overdue = rows.filter(
      (r) =>
        !['Closed', 'Approved', 'Approved with comments', 'Rejected'].includes(r.status) &&
        day(r.due_date) < data.today,
    ).length;
    root.innerHTML = `<div class="page-heading"><div><h1>RFIs & submittals</h1><p class="sub">Controlled technical correspondence, reviews and schedule impacts</p></div><div class="heading-actions"><a class="btn secondary" href="/api/correspondence/export?format=pdf" download>PDF register</a><a class="btn secondary" href="/api/correspondence/export?format=xlsx" download>Excel register</a><button class="btn" id="correspondence-new" ${data.can_create ? '' : 'disabled'}>New item</button></div></div><div class="summary-grid correspondence-summary"><div class="summary-card"><small>Open items</small><strong>${rows.filter((r) => !['Closed', 'Approved', 'Approved with comments', 'Rejected'].includes(r.status)).length}</strong></div><div class="summary-card danger"><small>Overdue responses</small><strong>${overdue}</strong></div><div class="summary-card"><small>Schedule impacts</small><strong>${rows.filter((r) => r.schedule_impact).length}</strong></div></div><section class="card correspondence-register"><div class="card-head"><div><h2>Correspondence register</h2><p>Every status change is retained in the audit history.</p></div><div class="segmented">${['All', 'RFI', 'Submittal'].map((k) => `<button data-kind="${k}" class="${filter === k ? 'active' : ''}">${k}</button>`).join('')}</div></div><div class="table-wrap"><table><thead><tr><th>Reference</th><th>Project / title</th><th>Responsible</th><th>Due</th><th>Impact</th><th>Status</th><th></th></tr></thead><tbody>${rows.map((r) => `<tr class="${day(r.due_date) < data.today && !['Closed', 'Approved', 'Approved with comments', 'Rejected'].includes(r.status) ? 'correspondence-overdue' : ''}"><td data-label="Reference"><strong>${esc(r.number)}</strong><small>${esc(r.kind)} · ${esc(r.priority)}</small></td><td data-label="Project / title"><strong>${esc(projectName(r.project_id))}</strong><small>${esc(r.title)}</small></td><td data-label="Responsible">${esc(r.assigned_to || 'Unassigned')}</td><td data-label="Due">${day(r.due_date)}${day(r.due_date) < data.today ? '<small class="danger-text">Overdue</small>' : ''}</td><td data-label="Programme impact">${r.schedule_impact ? `<strong>${r.delay_days} day(s)</strong>` : 'None'}</td><td data-label="Status">${badge(r.status)}</td><td><button class="linkbutton" data-open="${r.id}">Open details</button></td></tr>`).join('') || '<tr><td colspan="7" class="empty">No correspondence found.</td></tr>'}</tbody></table></div></section>`;
    root.querySelector('#correspondence-new')?.addEventListener('click', createForm);
    root.querySelectorAll('[data-kind]').forEach(
      (b) =>
        (b.onclick = () => {
          filter = b.dataset.kind;
          draw();
        }),
    );
    root.querySelectorAll('[data-open]').forEach((b) => (b.onclick = () => open(b.dataset.open)));
    enhanceDataTables?.({ root, csrf, company, page: 'RFI and submittal register', toast });
  };
  const formFields = (r = {}) =>
    `<div class="form-grid"><label class="field">Type<select name="kind" ${r.id ? 'disabled' : ''}><option>RFI</option><option ${r.kind === 'Submittal' ? 'selected' : ''}>Submittal</option></select></label><label class="field">Project<select name="project_id" ${r.id ? 'disabled' : ''} required><option value="">Choose project</option>${projects.map((p) => `<option value="${p.id}" ${r.project_id === p.id ? 'selected' : ''}>${esc(p.code)} · ${esc(p.name)}</option>`).join('')}</select></label><label class="field wide controlled-document-field" ${r.kind === 'Submittal' ? '' : 'hidden'}>Controlled document and exact latest revision<select name="document_id" ${r.id ? 'disabled' : ''}><option value="">Choose an uploaded project document</option></select><small>Upload the drawing, method statement or material document in the project Documents tab first. The selected revision is frozen when this submittal is created.</small></label><label class="field wide">Title<input name="title" maxlength="200" value="${esc(r.title)}" required></label><label class="field">Category<input name="category" maxlength="100" value="${esc(r.category)}" placeholder="Drawing, material, method statement…"></label><label class="field">Priority<select name="priority">${['Low', 'Normal', 'High', 'Critical'].map((v) => `<option ${r.priority === v ? 'selected' : ''}>${v}</option>`).join('')}</select></label><label class="field">Due date<input name="due_date" type="date" value="${day(r.due_date)}" required></label><label class="field">Responsible person<input name="assigned_to" maxlength="200" value="${esc(r.assigned_to)}"></label><label class="field wide">Question / submission description<textarea name="description" rows="5" maxlength="4000">${esc(r.description)}</textarea></label><label class="check-row"><input name="schedule_impact" type="checkbox" ${r.schedule_impact ? 'checked' : ''}> This item may affect the programme</label><label class="field">Potential delay days<input name="delay_days" type="number" min="0" step="1" value="${r.delay_days || 0}"></label>${r.id ? '' : '<label class="field wide">Supporting files<input name="attachments" type="file" accept=".pdf,image/*" multiple></label>'}</div>`;
  const bindControlledDocument = (form, r = {}) => {
    const kind = form.elements.kind,
      project = form.elements.project_id,
      select = form.elements.document_id,
      field = form.querySelector('.controlled-document-field'),
      draw = () => {
        const isSubmittal = kind.value === 'Submittal';
        field.hidden = !isSubmittal;
        select.required = isSubmittal;
        const projectId = project.value || r.project_id,
          options = data.documents.filter((document) => document.project_id === projectId);
        select.innerHTML =
          '<option value="">Choose an uploaded project document</option>' +
          options
            .map(
              (document) =>
                `<option value="${document.id}" ${document.id === r.document_id ? 'selected' : ''}>${esc(document.reference || document.title)} · ${esc(document.revision_label || 'Revision ' + document.version)} · ${esc(document.approval_status)}</option>`,
            )
            .join('');
      };
    kind.addEventListener('change', draw);
    project.addEventListener('change', draw);
    draw();
  };
  const createForm = () => {
    modal(
      `<form id="correspondence-form"><div class="modal-header"><div><h2>New RFI or submittal</h2><p>Numbering is generated within the selected project.</p></div><button data-close aria-label="Close">×</button></div>${formFields()}<p class="form-error"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">Create draft</button></div></form>`,
    );
    bindControlledDocument(document.querySelector('#correspondence-form'));
    document.querySelector('#correspondence-form').onsubmit = async (event) => {
      event.preventDefault();
      event.submitter.disabled = true;
      try {
        const values = Object.fromEntries(new FormData(event.target));
        values.schedule_impact = event.target.elements.schedule_impact.checked;
        values.files = await files(event.target.elements.attachments);
        const row = await api('correspondence', 'POST', values);
        close();
        await reload();
        open(row.id);
        toast(`${row.number} created`);
      } catch (error) {
        event.target.querySelector('.form-error').textContent = error.message;
        event.submitter.disabled = false;
      }
    };
  };
  const open = (id) => {
    const r = data.records.find((x) => x.id === id);
    if (!r) return;
    const editable = r.status === 'Draft' && r.created_by === user.id;
    const reviewable =
      r.status === 'Submitted' && data.can_review && canReviewSubmission(user, r.created_by);
    const closable = r.kind === 'RFI' && r.status === 'Answered' && data.can_review;
    modal(
      `<div class="correspondence-detail"><div class="modal-header"><div><h2>${esc(r.number)} · ${esc(r.title)}</h2><p>${esc(projectName(r.project_id))} · Record version ${r.revision}</p></div><button data-close aria-label="Close">×</button></div><div class="detail-body"><div class="correspondence-status">${badge(r.status)} ${badge(r.priority)} ${r.schedule_impact ? '<span class="badge Rejected">Programme impact</span>' : ''}</div><dl class="detail-list"><div><dt>Responsible</dt><dd>${esc(r.assigned_to || 'Unassigned')}</dd></div><div><dt>Due date</dt><dd>${day(r.due_date)}</dd></div><div><dt>Category</dt><dd>${esc(r.category || 'Not specified')}</dd></div><div><dt>Potential delay</dt><dd>${r.schedule_impact ? `${r.delay_days} day(s)` : 'None'}</dd></div>${r.kind === 'Submittal' ? `<div><dt>Controlled revision</dt><dd>${esc(data.documents.find((document) => document.id === r.document_id && Number(document.version) === Number(r.document_revision))?.revision_label || 'Revision ' + r.document_revision)} · frozen revision ${r.document_revision}</dd></div>` : ''}</dl><section><h3>${r.kind === 'RFI' ? 'Question' : 'Submission details'}</h3><p class="report-notes">${esc(r.description) || 'No description.'}</p></section>${r.response ? `<section><h3>Response</h3><p class="report-notes">${esc(r.response)}</p></section>` : ''}${r.review_note ? `<section><h3>Review note</h3><p>${esc(r.review_note)}</p><small>${esc(r.reviewed_by_name)} · ${day(r.reviewed_at)}</small></section>` : ''}<section><h3>Attachments</h3>${r.attachments.map((a) => `<a class="document-file" href="/api/correspondence-files/${r.id}/${a.id}" download>${esc(a.name)}</a>`).join('') || '<p>No attachments.</p>'}</section><section><h3>Audit history</h3><div class="correspondence-history">${r.events.map((e) => `<article><strong>${esc(e.action)} · ${esc(e.to_status)}</strong><small>${esc(e.actor_name)} · ${day(e.created_at)}</small>${e.note ? `<p>${esc(e.note)}</p>` : ''}</article>`).join('')}</div></section></div><div class="modal-footer">${editable ? '<button class="btn secondary" id="correspondence-edit">Edit draft</button><button class="btn" data-action="submit">Submit</button>' : ''}${r.kind === 'Submittal' && r.status === 'Revise and resubmit' && r.created_by === user.id ? '<button class="btn" data-action="resubmit">Resubmit latest revision</button>' : ''}${reviewable ? (r.kind === 'RFI' ? '<button class="btn secondary danger" data-action="Rejected">Reject</button><button class="btn" data-action="Answered">Answer RFI</button>' : '<button class="btn secondary danger" data-action="Rejected">Reject</button><button class="btn secondary" data-action="Revise and resubmit">Revise & resubmit</button><button class="btn secondary" data-action="Approved with comments">Approve with comments</button><button class="btn" data-action="Approved">Approve</button>') : ''}${closable ? '<button class="btn" data-action="close">Close RFI</button>' : ''}</div></div>`,
    );
    document.querySelector('#correspondence-edit')?.addEventListener('click', () => edit(r));
    document
      .querySelectorAll('[data-action]')
      .forEach((b) => (b.onclick = () => act(r, b.dataset.action)));
  };
  const edit = (r) => {
    modal(
      `<form id="correspondence-edit-form"><div class="modal-header"><h2>Edit ${esc(r.number)}</h2><button data-close aria-label="Close">×</button></div>${formFields(r)}<p class="form-error"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">Save draft</button></div></form>`,
    );
    bindControlledDocument(document.querySelector('#correspondence-edit-form'), r);
    document.querySelector('#correspondence-edit-form').onsubmit = async (event) => {
      event.preventDefault();
      try {
        const values = Object.fromEntries(new FormData(event.target));
        values.action = 'save';
        values.revision = r.revision;
        values.schedule_impact = event.target.elements.schedule_impact.checked;
        await api(`correspondence/${r.id}`, 'PATCH', values);
        close();
        await reload();
        open(r.id);
        toast('Draft saved');
      } catch (error) {
        event.target.querySelector('.form-error').textContent = error.message;
      }
    };
  };
  const saveAction = async (r, action, response = '', review_note = '') => {
    try {
      await api(`correspondence/${r.id}`, 'PATCH', {
        action,
        revision: r.revision,
        response,
        review_note,
      });
      close();
      await reload();
      toast(`${r.number} updated`);
      return true;
    } catch (error) {
      toast(error.message);
      return false;
    }
  };
  const act = async (r, action) => {
    if (['submit', 'close', 'resubmit'].includes(action)) return saveAction(r, action);
    const formalResponse = r.kind === 'RFI' && action === 'Answered',
      reasonRequired = ['Rejected', 'Revise and resubmit'].includes(action);
    modal(
      `<form id="correspondence-decision-form"><div class="modal-header"><div><h2>${esc(action)} · ${esc(r.number)}</h2><p>${esc(r.title)} · frozen revision ${r.document_revision || 'not applicable'}</p></div><button type="button" data-close aria-label="Close">×</button></div><div class="form-grid"><label class="field wide">${formalResponse ? 'Formal response' : 'Response / review comments'}<textarea name="response" rows="5" maxlength="4000" ${formalResponse || reasonRequired ? 'required' : ''} placeholder="${formalResponse ? 'Record the formal answer issued to the requester' : reasonRequired ? 'Explain the required revision or rejection' : 'Record conditions or comments visible with the decision'}"></textarea></label><label class="field wide">Internal review note<textarea name="review_note" rows="3" maxlength="4000" placeholder="Optional internal verification note"></textarea></label></div><p class="accounts-note">The decision, reviewer, exact document revision and notes are retained in the audit history.</p><p class="form-error" role="alert"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn ${action === 'Rejected' ? 'danger' : ''}">Save ${esc(action.toLowerCase())}</button></div></form>`,
    );
    const form = document.querySelector('#correspondence-decision-form');
    form.onsubmit = async (event) => {
      event.preventDefault();
      event.submitter.disabled = true;
      const values = Object.fromEntries(new FormData(form));
      const saved = await saveAction(r, action, values.response, values.review_note);
      if (!saved && form.isConnected) event.submitter.disabled = false;
    };
  };
  try {
    await reload();
  } catch (error) {
    root.innerHTML = `<p class="form-error">${esc(error.message)}</p>`;
  }
}
