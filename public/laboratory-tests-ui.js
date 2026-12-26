import { canReviewSubmission } from './review-access.js';
import { readFieldFiles } from './field-drafts.js?v=machineretry1';

const e = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character],
  );
const today = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kathmandu' }).format(new Date());
const field = (name, label, type = 'text', required = true) =>
  `<label class="field">${label}<input name="${name}" type="${type}" ${required ? 'required' : ''}></label>`;

export async function loadLaboratoryTests(ctx, inspections) {
  const { root, api, modal, close, toast, projects, user, enhanceDataTables, csrf, company } = ctx;
  const data = await api('laboratory-tests');
  const saveForm = (title, content, submit, { evidence = false } = {}) => {
    modal(
      `<form id="laboratory-form"><div class="modal-header"><h2>${e(title)}</h2><button type="button" data-close>×</button></div><div class="form-grid laboratory-form">${content}${evidence ? '<label class="field wide">Signed report / evidence<input name="files" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" multiple required><small>PDF or site photos; maximum 5 files and 10 MB per submission.</small></label>' : ''}</div><p class="form-error" role="alert"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">Save</button></div></form>`,
    );
    const form = document.querySelector('#laboratory-form');
    form.onsubmit = async (event) => {
      event.preventDefault();
      event.submitter.disabled = true;
      try {
        const body = Object.fromEntries(new FormData(form));
        if (evidence)
          body.attachments = await readFieldFiles(form, form.elements.files.files, {
            maxFiles: 5,
            maxFile: 5 * 1024 * 1024,
            maxTotal: 10 * 1024 * 1024,
          });
        await submit(body, form);
        close();
        toast('Laboratory register updated');
        await ctx.reloadQuality();
      } catch (error) {
        form.querySelector('.form-error').textContent = error.message;
        event.submitter.disabled = false;
      }
    };
    return form;
  };
  const detail = (record) => {
    const canSubmit = data.can_submit && ['Awaiting result', 'Returned'].includes(record.status);
    const canReview =
      data.can_review &&
      record.status === 'Pending verification' &&
      canReviewSubmission(user, record.submitted_by);
    modal(
      `<div class="modal-header"><div><h2>${e(record.sample_reference)}</h2><p class="sub">${e(record.test_name)} · ${e(record.status)}</p></div><button type="button" data-close>×</button></div><div class="detail-body"><dl class="lab-facts"><div><dt>Standard</dt><dd>${e(record.standard)}</dd></div><div><dt>Laboratory</dt><dd>${e(record.laboratory)}</dd></div><div><dt>Sample location</dt><dd>${e(record.sample_location)}</dd></div><div><dt>Sampled</dt><dd>${e(record.sampled_date)} by ${e(record.sampled_by)}</dd></div><div><dt>Due</dt><dd>${e(record.due_date)}</dd></div><div><dt>Outcome</dt><dd class="lab-outcome ${String(record.outcome || '').toLowerCase()}">${e(record.outcome || 'Not submitted')}</dd></div></dl>${record.parameters.length ? `<div class="table-wrap"><table><thead><tr><th>Parameter</th><th>Limits</th><th>Result</th><th>Assessment</th></tr></thead><tbody>${record.parameters.map((parameter) => `<tr><td>${e(parameter.name)}</td><td>${e(parameter.minimum ?? '—')} – ${e(parameter.maximum ?? '—')} ${e(parameter.unit)}</td><td>${e(parameter.result)} ${e(parameter.unit)}</td><td>${parameter.pass ? 'Pass' : 'Fail'}</td></tr>`).join('')}</tbody></table></div>` : '<p class="empty">Results have not been submitted.</p>'}<div class="task-files">${record.attachments.map((attachment) => `<a href="/api/laboratory-test-files/${encodeURIComponent(attachment.id)}" target="_blank" rel="noopener"><span>${e(attachment.name)} ↗</span></a>`).join('')}</div><h3>Controlled history</h3>${record.events.map((event) => `<article class="report-event"><b>${e(event.action)} · ${e(event.actor_name)}</b><p>${e(event.note)}</p><small>${new Date(event.created_at).toLocaleString('en-GB')}</small></article>`).join('')}</div><div class="modal-footer">${canSubmit ? '<button class="btn" id="lab-submit">Submit results</button>' : ''}${canReview ? '<button class="btn secondary" id="lab-review">Verify results</button>' : ''}<button type="button" class="btn secondary" data-close>Close</button></div>`,
    );
    document.querySelector('#lab-submit')?.addEventListener('click', () => {
      const form = saveForm(
        'Submit laboratory results',
        `${field('tested_date', 'Test date', 'date')}${field('report_reference', 'Signed report reference')}<div class="wide"><div class="timeline-heading"><h3>Measured parameters</h3><button type="button" class="btn secondary" id="lab-add-parameter">+ Add parameter</button></div><div id="lab-parameters"></div></div><label class="field wide">Submission note<textarea name="note" maxlength="2000" rows="3"></textarea></label>`,
        (body, element) => {
          body.action = 'submit';
          body.version = record.version;
          body.parameters = [...element.querySelectorAll('[data-lab-parameter]')].map((row) =>
            Object.fromEntries(new FormData(row)),
          );
          return api('laboratory-tests/' + record.id, 'PATCH', body);
        },
        { evidence: true },
      );
      form.elements.tested_date.value = today();
      const add = () => {
        const row = document.createElement('fieldset');
        row.dataset.labParameter = '';
        row.className = 'lab-parameter';
        row.innerHTML = `${field('name', 'Parameter')}${field('unit', 'Unit')}${field('result', 'Result', 'number')}${field('minimum', 'Minimum', 'number', false)}${field('maximum', 'Maximum', 'number', false)}<button type="button" class="btn secondary">Remove</button>`;
        row.querySelectorAll('input[type=number]').forEach((input) => (input.step = 'any'));
        row.querySelector('button').onclick = () => row.remove();
        form.querySelector('#lab-parameters').append(row);
      };
      form.querySelector('#lab-add-parameter').onclick = add;
      add();
    });
    document.querySelector('#lab-review')?.addEventListener('click', () =>
      saveForm(
        'Independent result verification',
        '<label class="field wide">Decision<select name="status"><option>Verified</option><option>Returned</option></select></label><label class="field wide">Verification findings<textarea name="note" maxlength="2000" rows="4" required></textarea></label>',
        (body) =>
          api('laboratory-tests/' + record.id, 'PATCH', {
            ...body,
            action: 'review',
            version: record.version,
          }),
      ),
    );
  };
  root.insertAdjacentHTML(
    'beforeend',
    `<div class="timeline-heading"><div><h2>Laboratory tests</h2><p class="accounts-note">Track samples from inspection through signed results and verification.</p></div>${data.can_submit ? '<button class="btn" id="lab-new">+ Request laboratory test</button>' : ''}</div><div class="lab-cards">${data.records.map((record) => `<button class="lab-card" data-lab-id="${e(record.id)}"><span><b>${e(record.sample_reference)}</b><small>${e(projects.find((project) => project.id === record.project_id)?.name || '')}</small></span><span>${e(record.test_name)}<small>${e(record.laboratory)} · Due ${e(record.due_date)}</small></span><span class="lab-status">${e(record.status)}${record.outcome ? ' · ' + e(record.outcome) : ''}</span></button>`).join('') || '<p class="empty">No laboratory tests have been requested.</p>'}</div>`,
  );
  root
    .querySelectorAll('[data-lab-id]')
    .forEach(
      (button) =>
        (button.onclick = () =>
          detail(data.records.find((record) => record.id === button.dataset.labId))),
    );
  root.querySelector('#lab-new')?.addEventListener('click', () => {
    const available = inspections.filter((inspection) =>
      ['Material test', 'Site test', 'Work inspection'].includes(inspection.type),
    );
    const form = saveForm(
      'Request laboratory test',
      `<label class="field wide">Originating inspection<select name="inspection_id" required>${available.map((inspection) => `<option value="${e(inspection.id)}">${e(inspection.title)} · ${e(projects.find((project) => project.id === inspection.project_id)?.name || '')}</option>`).join('')}</select></label>${field('sample_reference', 'Unique sample reference')}${field('test_name', 'Test name')}${field('standard', 'Specification / standard')}${field('laboratory', 'Laboratory')}${field('sample_location', 'Sample location')}${field('sampled_by', 'Sampled by')}${field('sampled_date', 'Sample date', 'date')}${field('due_date', 'Result due date', 'date')}`,
      (body) => api('laboratory-tests', 'POST', body),
    );
    form.elements.sampled_date.value = today();
    form.elements.due_date.value = today();
  });
  enhanceDataTables({ root, csrf, company, page: 'Laboratory tests', toast });
}
