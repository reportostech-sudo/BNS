import { formatQuantity } from './ui-utils.js';
const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character],
  );
const day = (value) => String(value || '').slice(0, 10);
const badge = (status) => `<span class="badge ${esc(status)}">${esc(status)}</span>`;

export async function loadSiteReportBuilder({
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
  let result;
  const projectName = (id) => projects.find((project) => project.id === id)?.name || 'Project';
  const reload = async () => {
    result = await api('site-report-builder');
    draw();
  };
  const draw = () => {
    root.innerHTML = `<div class="page-heading"><div><h1>Daily site-report builder</h1><p class="sub">Generate a reviewed management report from the day’s site registers</p></div></div><section class="card report-builder-create"><div class="card-head"><div><h2>Generate report snapshot</h2><p>Choose a project and day. Source records are captured into an immutable version.</p></div></div><form id="site-report-generate"><label class="field">Project<select name="project_id" required><option value="">Choose project</option>${projects.map((project) => `<option value="${project.id}">${esc(project.code + ' · ' + project.name)}</option>`).join('')}</select></label><label class="field">Report date<input name="report_date" type="date" max="${new Date(Date.now() + 20700000).toISOString().slice(0, 10)}" required></label><button class="btn" ${result.can_create ? '' : 'disabled'}>Generate draft</button></form></section><section class="card"><div class="card-head"><div><h2>Generated site reports</h2><p>Draft, review, approval and downloadable document history</p></div></div><div class="table-wrap"><table><thead><tr><th>Project / date</th><th>Version</th><th>Captured records</th><th>Prepared by</th><th>Status</th><th></th></tr></thead><tbody>${
      result.records
        .map(
          (report) =>
            `<tr><td><strong>${esc(projectName(report.project_id))}</strong><small>${day(report.report_date)}</small></td><td>v${report.version}<small>Edit revision ${report.revision}</small></td><td>${report.snapshot.progress.length} progress · ${report.snapshot.labour.summary.workers} workers · ${report.snapshot.equipment.length} equipment · ${report.snapshot.materials.length} material movements</td><td>${esc(report.created_by_name)}<small>${day(report.created_at)}</small></td><td>${badge(report.status)}</td><td><button class="linkbutton" data-site-report="${report.id}">Open report</button></td></tr>`,
        )
        .join('') || '<tr><td colspan="6" class="empty">No generated site reports yet.</td></tr>'
    }</tbody></table></div></section>`;
    const form = root.querySelector('#site-report-generate');
    form.elements.report_date.value = new Date(Date.now() + 20700000).toISOString().slice(0, 10);
    form.onsubmit = async (event) => {
      event.preventDefault();
      event.submitter.disabled = true;
      try {
        const report = await api(
          'site-report-builder',
          'POST',
          Object.fromEntries(new FormData(form)),
        );
        await reload();
        open(report.id);
        toast('Site report draft generated');
      } catch (error) {
        toast(error.message);
        event.submitter.disabled = false;
      }
    };
    root
      .querySelectorAll('[data-site-report]')
      .forEach((button) => (button.onclick = () => open(button.dataset.siteReport)));
    enhanceDataTables?.({ root, csrf, company, page: 'Generated site reports', toast });
  };
  const section = (title, body) =>
    `<section class="site-report-section"><h3>${esc(title)}</h3>${body}</section>`;
  const quantity = (value, unit = '') =>
    value == null || value === '' ? 'Not set' : `${formatQuantity(value)} ${esc(unit)}`.trim();
  const structuredRows = (rows, format, empty) =>
    (rows || []).map((row) => `<article>${format(row)}</article>`).join('') || `<p>${empty}</p>`;
  const open = (id) => {
    const report = result.records.find((item) => item.id === id);
    if (!report) return;
    const snapshot = report.snapshot;
    const editable = report.status === 'Draft' && report.created_by === user.id;
    const reviewable =
      report.status === 'Pending' && result.can_review && report.created_by !== user.id;
    modal(
      `<div class="site-report-preview"><div class="modal-header"><div><h2>Daily site management report</h2><p>${esc(snapshot.project.name)} · ${day(report.report_date)} · Version ${report.version}</p></div><button data-close aria-label="Close">×</button></div><div class="detail-body"><div class="report-title"><h2>${esc(snapshot.project.code)} · ${esc(snapshot.project.location || '')}</h2>${badge(report.status)}</div><div class="report-facts"><div><small>Detailed activities</small><b>${(report.activity_lines || []).length}</b></div><div><small>Workers captured</small><b>${snapshot.labour.summary.workers}</b></div><div><small>Equipment logs</small><b>${snapshot.equipment.length}</b></div><div><small>Photo evidence</small><b>${snapshot.photos.length}</b></div></div>${section('Executive summary', `<p class="report-notes">${esc(report.executive_summary) || 'No summary entered.'}</p>`)}${section(
        'Detailed work progress',
        structuredRows(
          report.activity_lines,
          (row) =>
            `<strong>${esc(row.activity)}${row.location ? ` · ${esc(row.location)}` : ''}</strong><small>${esc(row.work_package || 'No work package')} · planned ${quantity(row.planned_quantity, row.unit)} · achieved ${quantity(row.achieved_quantity, row.unit)} · variance ${quantity(row.variance, row.unit)}</small><p>${esc(row.remarks)}</p>`,
          'No detailed activities.',
        ),
      )}${section('Labour & attendance', `<p>${snapshot.labour.summary.entries} entries · ${snapshot.labour.summary.hours} regular hours · ${snapshot.labour.summary.overtime_hours} overtime hours</p>${snapshot.labour.rows.map((row) => `<article><strong>${esc(row.worker_name)} · ${esc(row.trade)}</strong><small>${esc(row.attendance_status)} · ${esc(row.verification_status)}</small><p>${esc(row.work_description)}</p></article>`).join('') || '<p>No accessible individual attendance.</p>'}`)}${section('Equipment', snapshot.equipment.map((row) => `<article><strong>${esc(row.name)} · ${esc(row.status)}</strong><small>${esc(row.approval_status)} · fuel ${formatQuantity(row.fuel_quantity)} L</small><p>${esc(row.work_description)}</p></article>`).join('') || '<p>No equipment logs.</p>')}${section('Materials', snapshot.materials.map((row) => `<article><strong>${esc(row.material_name)} · ${esc(row.type)}</strong><small>${formatQuantity(row.quantity)} ${esc(row.unit)} · ${esc(row.reference)}</small></article>`).join('') || '<p>No material movements.</p>')}${section('Safety & quality', [...snapshot.safety, ...snapshot.quality].map((row) => `<article><strong>${esc(row.kind)} · ${esc(row.title)}</strong><small>${esc(row.status)} · ${esc(row.responsible_person)}</small></article>`).join('') || '<p>No safety or quality activity captured.</p>')}${section(
        'Delays / blockers',
        structuredRows(
          report.delays,
          (row) =>
            `<strong>${esc(row.category)} · ${esc(row.description)}</strong><small>${esc(row.status)} · ${esc(row.lost_hours ?? 0)} lost hour(s) · owner: ${esc(row.owner || 'Not assigned')}</small><p>${esc(row.corrective_action)}</p>`,
          esc(report.delay_notes) || 'None entered.',
        ),
      )}${section(
        'Site instructions',
        structuredRows(
          report.site_instructions,
          (row) =>
            `<strong>${esc(row.reference || 'Instruction')} · ${esc(row.instruction)}</strong><small>${esc(row.status)} · issued by ${esc(row.issued_by || 'Not recorded')} · responsible: ${esc(row.responsible_person || 'Not assigned')}</small>`,
          'None entered.',
        ),
      )}${section(
        'Next-day plan',
        structuredRows(
          report.tomorrow_plan,
          (row) =>
            `<strong>${esc(row.activity)}${row.location ? ` · ${esc(row.location)}` : ''}</strong><small>${quantity(row.planned_quantity, row.unit)} · ${quantity(row.planned_workers, 'workers')} · responsible: ${esc(row.responsible_person || 'Not assigned')}</small><p>${esc(row.materials_equipment)}</p>`,
          esc(report.lookahead) || 'None entered.',
        ),
      )}${section(
        'Photo evidence',
        `<div class="site-report-photos">${
          snapshot.photos
            .filter((photo) => photo.type.startsWith('image/'))
            .map(
              (photo) =>
                `<figure><img src="/api/report-media/${esc(photo.id)}" alt="${esc(photo.caption || photo.name)}"><figcaption>${esc(photo.caption || photo.name)}</figcaption></figure>`,
            )
            .join('') || '<p>No photos attached to daily progress records.</p>'
        }</div>`,
      )}${report.review_note ? section('Review note', `<p>${esc(report.review_note)}</p><small>${esc(report.reviewed_by_name)} · ${day(report.reviewed_at)}</small>`) : ''}</div><div class="modal-footer site-report-actions"><a class="btn secondary" href="/api/site-report-builder/${report.id}/file?format=pdf" download>Download PDF</a><a class="btn secondary" href="/api/site-report-builder/${report.id}/file?format=xlsx" download>Download Excel</a>${editable ? '<button class="btn secondary" id="site-report-edit">Edit narrative</button><button class="btn" id="site-report-submit">Submit for review</button>' : ''}${reviewable ? '<button class="btn secondary danger" id="site-report-reject">Reject</button><button class="btn" id="site-report-approve">Approve</button>' : ''}</div></div>`,
    );
    document.querySelector('#site-report-edit')?.addEventListener('click', () => edit(report));
    document
      .querySelector('#site-report-submit')
      ?.addEventListener('click', () => act(report, 'submit'));
    document
      .querySelector('#site-report-approve')
      ?.addEventListener('click', () => act(report, 'approve'));
    document
      .querySelector('#site-report-reject')
      ?.addEventListener('click', () => act(report, 'reject'));
  };
  const edit = (report) => {
    const activityRow = (row = {}) =>
      `<div class="dpr-row" data-kind="activity"><label class="field">Activity<input name="activity" maxlength="300" value="${esc(row.activity)}" required></label><label class="field">Location / chainage<input name="location" maxlength="200" value="${esc(row.location)}"></label><label class="field">Work package / BOQ<input name="work_package" maxlength="200" value="${esc(row.work_package)}"></label><label class="field">Planned quantity<input name="planned_quantity" type="number" min="0" step="any" value="${esc(row.planned_quantity)}"></label><label class="field">Achieved quantity<input name="achieved_quantity" type="number" min="0" step="any" value="${esc(row.achieved_quantity)}"></label><label class="field">Unit<input name="unit" maxlength="40" value="${esc(row.unit)}"></label><label class="field">Responsible person<input name="responsible_person" maxlength="160" value="${esc(row.responsible_person)}"></label><label class="field wide">Remarks<textarea name="remarks" rows="2">${esc(row.remarks)}</textarea></label><input type="hidden" name="source_report_id" value="${esc(row.source_report_id)}"><button type="button" class="linkbutton danger" data-remove-row>Remove activity</button></div>`;
    const delayRow = (row = {}) =>
      `<div class="dpr-row" data-kind="delay"><label class="field">Category<select name="category">${['Material', 'Labour', 'Equipment', 'Drawing', 'Weather', 'Client', 'Subcontractor', 'Other'].map((item) => `<option ${row.category === item ? 'selected' : ''}>${item}</option>`).join('')}</select></label><label class="field wide">Description<textarea name="description" rows="2" required>${esc(row.description)}</textarea></label><label class="field">Affected activity<input name="affected_activity" value="${esc(row.affected_activity)}"></label><label class="field">Lost hours<input name="lost_hours" type="number" min="0" step="any" value="${esc(row.lost_hours)}"></label><label class="field">Owner<input name="owner" value="${esc(row.owner)}"></label><label class="field">Target date<input name="target_date" type="date" value="${esc(row.target_date)}"></label><label class="field">Status<select name="status"><option ${row.status !== 'Resolved' ? 'selected' : ''}>Open</option><option ${row.status === 'Resolved' ? 'selected' : ''}>Resolved</option></select></label><label class="field wide">Corrective action<textarea name="corrective_action" rows="2">${esc(row.corrective_action)}</textarea></label><button type="button" class="linkbutton danger" data-remove-row>Remove delay</button></div>`;
    const instructionRow = (row = {}) =>
      `<div class="dpr-row" data-kind="instruction"><label class="field">Reference<input name="reference" value="${esc(row.reference)}"></label><label class="field wide">Instruction / decision<textarea name="instruction" rows="2" required>${esc(row.instruction)}</textarea></label><label class="field">Issued by<input name="issued_by" value="${esc(row.issued_by)}"></label><label class="field">Responsible person<input name="responsible_person" value="${esc(row.responsible_person)}"></label><label class="field">Action due<input name="action_due" type="date" value="${esc(row.action_due)}"></label><label class="field">Status<select name="status"><option ${row.status !== 'Closed' ? 'selected' : ''}>Open</option><option ${row.status === 'Closed' ? 'selected' : ''}>Closed</option></select></label><button type="button" class="linkbutton danger" data-remove-row>Remove instruction</button></div>`;
    const planRow = (row = {}) =>
      `<div class="dpr-row" data-kind="plan"><label class="field">Activity<input name="activity" value="${esc(row.activity)}" required></label><label class="field">Location<input name="location" value="${esc(row.location)}"></label><label class="field">Planned quantity<input name="planned_quantity" type="number" min="0" step="any" value="${esc(row.planned_quantity)}"></label><label class="field">Unit<input name="unit" value="${esc(row.unit)}"></label><label class="field">Planned workers<input name="planned_workers" type="number" min="0" step="1" value="${esc(row.planned_workers)}"></label><label class="field">Responsible person<input name="responsible_person" value="${esc(row.responsible_person)}"></label><label class="field wide">Required materials / equipment<textarea name="materials_equipment" rows="2">${esc(row.materials_equipment)}</textarea></label><button type="button" class="linkbutton danger" data-remove-row>Remove plan</button></div>`;
    modal(
      `<form id="site-report-edit-form"><div class="modal-header"><h2>Edit detailed daily report</h2><button data-close aria-label="Close">×</button></div><div class="form-grid"><label class="field wide">Executive summary<textarea name="executive_summary" rows="4" maxlength="4000" required>${esc(report.executive_summary)}</textarea></label><div class="wide dpr-editor"><h3>Work activities</h3><div data-rows="activity">${(report.activity_lines || []).map(activityRow).join('')}</div><button type="button" class="btn secondary" data-add="activity">+ Activity</button><h3>Delays and blockers</h3><div data-rows="delay">${(report.delays || []).map(delayRow).join('')}</div><button type="button" class="btn secondary" data-add="delay">+ Delay</button><h3>Site instructions and decisions</h3><div data-rows="instruction">${(report.site_instructions || []).map(instructionRow).join('')}</div><button type="button" class="btn secondary" data-add="instruction">+ Instruction</button><h3>Tomorrow's plan</h3><div data-rows="plan">${(report.tomorrow_plan || []).map(planRow).join('')}</div><button type="button" class="btn secondary" data-add="plan">+ Planned activity</button></div><label class="field wide">Additional delay notes<textarea name="delay_notes" rows="3" maxlength="4000">${esc(report.delay_notes)}</textarea></label><label class="field wide">Additional look-ahead notes<textarea name="lookahead" rows="3" maxlength="4000">${esc(report.lookahead)}</textarea></label><p class="accounts-note wide">Labour, equipment, materials, safety and quality remain immutable source snapshots.</p></div><p class="form-error" id="site-report-error"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">Save detailed report</button></div></form>`,
    );
    const form = document.querySelector('#site-report-edit-form');
    const templates = {
      activity: activityRow,
      delay: delayRow,
      instruction: instructionRow,
      plan: planRow,
    };
    form.querySelectorAll('[data-add]').forEach(
      (button) =>
        (button.onclick = () => {
          form
            .querySelector(`[data-rows="${button.dataset.add}"]`)
            .insertAdjacentHTML('beforeend', templates[button.dataset.add]());
        }),
    );
    form.onclick = (event) =>
      event.target.closest('[data-remove-row]')?.closest('.dpr-row')?.remove();
    const collect = (kind) =>
      [...form.querySelectorAll(`[data-kind="${kind}"]`)].map((row) =>
        Object.fromEntries(
          [...row.querySelectorAll('[name]')].map((input) => [input.name, input.value]),
        ),
      );
    form.onsubmit = async (event) => {
      event.preventDefault();
      event.submitter.disabled = true;
      try {
        await api('site-report-builder/' + report.id, 'PATCH', {
          action: 'save',
          revision: report.revision,
          ...Object.fromEntries(new FormData(event.target)),
          activity_lines: collect('activity'),
          delays: collect('delay'),
          site_instructions: collect('instruction'),
          tomorrow_plan: collect('plan'),
        });
        close();
        await reload();
        open(report.id);
        toast('Report narrative saved');
      } catch (error) {
        document.querySelector('#site-report-error').textContent = error.message;
        event.submitter.disabled = false;
      }
    };
  };
  const act = async (report, action) => {
    const review_note = ['approve', 'reject'].includes(action)
      ? prompt(action === 'reject' ? 'Rejection reason:' : 'Approval note (optional):') || ''
      : '';
    if (action === 'reject' && !review_note) return;
    try {
      await api('site-report-builder/' + report.id, 'PATCH', {
        action,
        revision: report.revision,
        review_note,
      });
      close();
      await reload();
      toast(`Report ${{ submit: 'submitted', approve: 'approved', reject: 'rejected' }[action]}`);
    } catch (error) {
      toast(error.message);
    }
  };
  try {
    await reload();
  } catch (error) {
    root.innerHTML = `<p class="form-error">${esc(error.message)}</p>`;
  }
}
