import { canReviewSubmission } from './review-access.js';
import {
  subcontractAttendanceRegister,
  bindSubcontractAttendance,
} from './subcontract-attendance-ui.js?v=running-packages1';
import {
  escapeHtml as e,
  formatNpr,
  formatQuantity,
  shortDate as day,
  statusBadge as badge,
} from './ui-utils.js';

const cash = formatNpr;
const controlSections = ['BOQ', 'Measurements', 'Client IPC', 'Variations', 'Subcontracts'];
let activeControlSection = 'BOQ';

function applyControlSection() {
  document.querySelectorAll('[data-control-section]').forEach((section) => {
    section.hidden = section.dataset.controlSection !== activeControlSection;
  });
  document.querySelectorAll('[data-controls-tab]').forEach((button) => {
    const selected = button.dataset.controlsTab === activeControlSection;
    button.classList.toggle('active', selected);
    button.setAttribute('aria-selected', String(selected));
  });
  const picker = document.querySelector('#controls-section-picker');
  if (picker) picker.value = activeControlSection;
}
export function controlsView({ records, projects, user, initialSection }) {
  if (controlSections.includes(initialSection)) activeControlSection = initialSection;
  const codes = records.cost_codes || [],
    items = records.boq_items || [],
    measurements = records.measurements || [],
    variations = records.variations || [],
    approved = measurements.filter((m) => m.status === 'Approved'),
    pending = measurements.filter((m) => m.status === 'Pending'),
    contract = items.reduce((n, i) => n + Number(i.revised_quantity) * Number(i.rate || 0), 0),
    certified = approved.reduce((n, m) => {
      const i = items.find((x) => x.id === m.boq_item_id);
      return n + Number(m.quantity) * Number(i?.rate || 0);
    }, 0),
    progress = items.length
      ? (items.reduce((n, i) => {
          const q = approved
              .filter((m) => m.boq_item_id === i.id)
              .reduce((s, m) => s + Number(m.quantity), 0),
            weight = Number(i.revised_quantity) * Number(i.rate || 1);
          return n + Math.min(1, q / Number(i.revised_quantity)) * weight;
        }, 0) /
          items.reduce((n, i) => n + Number(i.revised_quantity) * Number(i.rate || 1), 0)) *
        100
      : 0;
  const itemRows = items.map((i) => {
    const code = codes.find((c) => c.id === i.cost_code_id),
      measured = approved
        .filter((m) => m.boq_item_id === i.id)
        .reduce((n, m) => n + Number(m.quantity), 0),
      opening = Number(i.opening_quantity || 0),
      remaining = Math.max(0, Number(i.revised_quantity) - opening - measured),
      pct = Math.min(100, ((opening + measured) / Number(i.revised_quantity)) * 100);
    return `<tr><td><strong>${e(i.item_no)} · ${e(i.description)}</strong><small>${e(code?.code)} · ${e(code?.name)}</small></td><td>${formatQuantity(i.revised_quantity)} ${e(i.unit)}<small>Contract ${formatQuantity(i.contract_quantity)}</small></td>${records.can_view_values ? `<td>${cash(i.rate)}<small>${cash(Number(i.revised_quantity) * Number(i.rate))}</small></td>` : ''}<td>${formatQuantity(measured, 3)} ${e(i.unit)}${opening ? `<small>Opening quantity ${formatQuantity(opening, 3)} ${e(i.unit)}</small><small>Remaining ${formatQuantity(remaining, 3)} ${e(i.unit)}</small>` : ''}<div class="control-progress"><i style="width:${pct}%"></i></div><small>${pct.toFixed(1)}% ${opening ? 'complete' : 'certified'}</small></td><td>${records.can_measure ? `<button class="linkbutton" data-measure="${i.id}">Add measurement</button>` : ''}${records.can_manage ? `<button class="linkbutton" data-boq-opening="${i.id}">${opening ? 'Edit' : 'Set'} opening quantity</button>` : ''}</td></tr>`;
  });
  const measurementRows = [...measurements]
    .sort((a, b) => day(b.measurement_date).localeCompare(day(a.measurement_date)))
    .map((m) => {
      const i = items.find((x) => x.id === m.boq_item_id);
      return `<tr data-record-id="${e(m.id)}"><td>${day(m.measurement_date)}<small>${e(m.reference)}</small></td><td><strong>${e(i?.item_no)} · ${e(i?.description)}</strong><small>${e(projects.find((p) => p.id === m.project_id)?.name)} · ${e(m.location)}</small></td><td>${formatQuantity(m.quantity)} ${e(i?.unit)}</td>${records.can_view_values ? `<td>${cash(Number(m.quantity) * Number(i?.rate || 0))}</td>` : ''}<td>${badge(m.status)}<small>Submitted by ${e(m.submitted_by_name)}</small></td><td>${m.status === 'Pending' && records.can_approve && user?.id && canReviewSubmission(user, m.submitted_by) ? `<button class="linkbutton" data-review-measurement="${m.id}:Approved">Approve</button> <button class="linkbutton" data-review-measurement="${m.id}:Rejected">Reject</button>` : e(m.reviewed_by_name || 'Awaiting review')}</td></tr>`;
    });
  const variationRows = [...variations]
    .sort((a, b) => day(b.submitted_date).localeCompare(day(a.submitted_date)))
    .map(
      (v) =>
        `<tr data-record-id="${e(v.id)}"><td><strong>${e(v.variation_no)} · ${e(v.title)}</strong><small>${e(projects.find((p) => p.id === v.project_id)?.name)}</small></td><td>${e(v.reason)}<small>${e(v.description)}</small></td>${records.can_view_values ? `<td>${cash(v.cost_impact)}</td>` : ''}<td>${e(v.time_impact_days)} days</td><td>${badge(v.status)}<small>By ${e(v.submitted_by_name)}</small></td><td>${v.status === 'Pending' && records.can_approve && user?.id && canReviewSubmission(user, v.submitted_by) ? `<button class="linkbutton" data-review-variation="${v.id}:Approved">Approve</button> <button class="linkbutton" data-review-variation="${v.id}:Rejected">Reject</button>` : e(v.reviewed_by_name || 'Awaiting review')}</td></tr>`,
    );
  const variationSection = `<section class="card control-card"><div class="card-head"><div><h2>Variations & change orders</h2><p>Control scope, contract value and completion-time changes</p></div>${records.can_manage ? '<button class="btn" id="new-variation">+ Submit variation</button>' : ''}</div><div class="table-wrap"><table><thead><tr><th>Variation / project</th><th>Reason / scope</th>${records.can_view_values ? '<th>Cost impact</th>' : ''}<th>Time impact</th><th>Status</th><th>Review</th></tr></thead><tbody>${variationRows.join('') || '<tr><td colspan="6" class="empty">No variations submitted.</td></tr>'}</tbody></table></div></section>`;
  const sectionOptions = controlSections
    .map((section) => `<option value="${section}">${section}</option>`)
    .join('');
  const sectionTabs = controlSections
    .map(
      (section) =>
        `<button type="button" role="tab" data-controls-tab="${section}">${section}</button>`,
    )
    .join('');
  return `<div class="page-heading"><div><h1>BOQ & project controls</h1><p class="sub">Control contract quantities, measured work and certified progress for every project.</p></div><div class="actions">${records.can_manage ? '<button class="btn secondary" id="new-cost-code">Add cost code</button><button class="btn" id="new-boq-item">+ Add BOQ item</button>' : ''}${records.can_measure ? '<button class="btn" id="new-measurement">+ Record measurement</button>' : ''}</div></div><div class="control-stats"><article><span>BOQ items</span><b>${items.length}</b><small>${codes.length} cost codes</small></article><article><span>Certified progress</span><b>${progress.toFixed(1)}%</b><small>Weighted by revised BOQ value</small></article><article><span>Pending measurements</span><b>${pending.length}</b><small>Await authorized approval</small></article>${records.can_view_values ? `<article><span>Certified value</span><b>${cash(certified)}</b><small>of ${cash(contract)} revised BOQ value</small></article>` : ''}</div><label class="controls-section-picker" for="controls-section-picker"><span>Project controls section</span><select id="controls-section-picker">${sectionOptions}</select></label><div class="controls-tabs" role="tablist" aria-label="Project controls sections">${sectionTabs}</div><section class="card control-card" data-control-section="BOQ"><div class="card-head"><div><h2>Bill of quantities</h2><p>Approved measurements drive certified progress</p></div></div><div class="table-wrap"><table><thead><tr><th>BOQ item / cost code</th><th>Revised quantity</th>${records.can_view_values ? '<th>Rate / value</th>' : ''}<th>Certified quantity</th><th></th></tr></thead><tbody>${itemRows.join('') || '<tr><td colspan="5" class="empty">Create a cost code, then add your first BOQ item.</td></tr>'}</tbody></table></div></section><section class="card control-card" data-control-section="Measurements"><div class="card-head"><div><h2>Measurement certificates</h2><p>Submitted and reviewed site measurements</p></div></div><div class="table-wrap"><table><thead><tr><th>Date / reference</th><th>BOQ item / location</th><th>Quantity</th>${records.can_view_values ? '<th>Value</th>' : ''}<th>Status</th><th>Review</th></tr></thead><tbody>${measurementRows.join('') || '<tr><td colspan="6" class="empty">No measured work has been submitted.</td></tr>'}</tbody></table></div></section>`;
}
export function bindControls({ records, projects, user, api, modal, close, refresh, toast }) {
  const form = (title, body, path, message, method = 'POST') => {
    modal(
      `<form id="control-form"><div class="modal-header"><h2>${title}</h2><button type="button" data-close>×</button></div><div class="form-grid">${body}</div><p class="form-error"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">Save</button></div></form>`,
    );
    document.querySelector('#control-form').onsubmit = async (ev) => {
      ev.preventDefault();
      ev.submitter.disabled = true;
      try {
        const data = new FormData(ev.target),
          payload = Object.fromEntries(data);
        if (data.has('measurement_ids')) payload.measurement_ids = data.getAll('measurement_ids');
        await api(path, method, payload);
        close();
        await refresh();
        toast(message);
      } catch (err) {
        ev.target.querySelector('.form-error').textContent = err.message;
        ev.submitter.disabled = false;
      }
    };
  };
  const projectSelect = (name) =>
    `<label class="field">Project<select name="${name}" required><option value="">Select project</option>${projects.map((p) => `<option value="${p.id}">${e(p.name)}</option>`).join('')}</select></label>`;
  const certificates = records.client_certificates || [];
  if (records.can_view_client_certificates) {
    const usedMeasurements = new Set(
      certificates
        .filter((certificate) => ['Pending', 'Approved'].includes(certificate.status))
        .flatMap((certificate) => certificate.lines.map((line) => line.measurement_id)),
    );
    const available = (records.client_certificate_candidates || []).filter(
      (measurement) => !usedMeasurements.has(measurement.id),
    );
    const cards = [...certificates]
      .sort((a, b) => day(b.period_to).localeCompare(day(a.period_to)))
      .map(
        (certificate) =>
          `<article class="ipc-card"><div class="ipc-card-heading"><div><strong>${e(certificate.certificate_no)}</strong><small>${e(projects.find((project) => project.id === certificate.project_id)?.name)} · ${day(certificate.period_from)} to ${day(certificate.period_to)}</small></div>${badge(certificate.status)}</div><dl><div><dt>Gross work</dt><dd>${cash(certificate.gross_work)}</dd></div><div><dt>Retention</dt><dd>${cash(certificate.retention_amount)}</dd></div><div><dt>Tax</dt><dd>${cash(certificate.tax_amount)}</dd></div><div><dt>Net receivable</dt><dd><strong>${cash(certificate.net_receivable)}</strong></dd></div></dl><p>${certificate.lines.length} approved measurement(s) · Prepared by ${e(certificate.submitted_by_name)}</p><div class="ipc-actions"><button type="button" class="linkbutton" data-open-ipc="${certificate.id}">View certificate</button>${certificate.status === 'Pending' && records.can_approve_client_certificates && user?.id && canReviewSubmission(user, certificate.submitted_by) ? `<button type="button" class="linkbutton" data-review-ipc="${certificate.id}:Approved">Approve</button><button type="button" class="linkbutton danger-link" data-review-ipc="${certificate.id}:Rejected">Reject</button>` : ''}</div></article>`,
      )
      .join('');
    document
      .querySelector('.content .footer')
      ?.insertAdjacentHTML(
        'beforebegin',
        `<section class="card control-card ipc-section"><div class="card-head"><div><h2>Client interim payment certificates</h2><p>Approved measured work, contractual deductions and independently reviewed receivables</p></div>${records.can_prepare_client_certificates ? `<button class="btn" id="new-client-ipc" ${available.length ? '' : 'disabled'}>+ Prepare IPC</button>` : ''}</div>${!available.length && records.can_prepare_client_certificates ? '<p class="accounts-note ipc-empty-note">No approved unbilled measurements are currently available.</p>' : ''}<div class="ipc-grid">${cards || '<p class="empty">No client certificates prepared.</p>'}</div></section>`,
      );
    document.querySelector('#new-client-ipc')?.addEventListener('click', () => {
      const today = new Date().toISOString().slice(0, 10);
      modal(
        `<form id="client-ipc-form" class="client-ipc-form"><div class="modal-header"><div><h2>Prepare client IPC</h2><p>Select approved measurements. Amounts and deductions are calculated on the server.</p></div><button type="button" data-close aria-label="Close">×</button></div><div class="form-grid">${projectSelect('project_id')}<label class="field">Certificate number<input name="certificate_no" required maxlength="100" placeholder="IPC-001"></label><label class="field">Period from<input name="period_from" type="date" value="${today}" required></label><label class="field">Period to<input name="period_to" type="date" value="${today}" required></label><label class="field">Retention (%)<input name="retention_rate" type="number" min="0" max="100" step="0.001" value="5" required></label><label class="field">Advance recovery<input name="advance_recovery" type="number" min="0" step="0.01" value="0" required></label><label class="field">Other deductions<input name="other_deductions" type="number" min="0" step="0.01" value="0" required></label><label class="field">Tax / VAT added (%)<input name="tax_rate" type="number" min="0" max="100" step="0.001" value="13" required></label><label class="field wide">Certificate note<textarea name="note" rows="2" maxlength="2000"></textarea></label><fieldset class="wide ipc-measurements"><legend>Approved measurements to certify</legend>${available
          .map(
            (measurement) =>
              `<label data-ipc-measurement data-project="${measurement.project_id}"><input type="checkbox" name="measurement_ids" value="${measurement.id}"><span><strong>${e(measurement.reference)} · ${e(measurement.item_no)}</strong><small>${day(measurement.measurement_date)} · ${formatQuantity(measurement.quantity)} ${e(measurement.unit)} · ${cash(measurement.amount)}</small></span></label>`,
          )
          .join(
            '',
          )}</fieldset></div><p class="form-error" role="alert"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">Submit for review</button></div></form>`,
      );
      const ipcForm = document.querySelector('#client-ipc-form');
      const filterMeasurements = () => {
        ipcForm.querySelectorAll('[data-ipc-measurement]').forEach((label) => {
          label.hidden = label.dataset.project !== ipcForm.elements.project_id.value;
          if (label.hidden) label.querySelector('input').checked = false;
        });
      };
      ipcForm.elements.project_id.onchange = filterMeasurements;
      filterMeasurements();
      ipcForm.onsubmit = async (event) => {
        event.preventDefault();
        const measurement_ids = [
          ...ipcForm.querySelectorAll('[name="measurement_ids"]:checked'),
        ].map((input) => input.value);
        if (!measurement_ids.length) {
          ipcForm.querySelector('.form-error').textContent =
            'Select at least one approved measurement.';
          return;
        }
        event.submitter.disabled = true;
        try {
          await api('project-controls/client-certificates', 'POST', {
            ...Object.fromEntries(new FormData(ipcForm)),
            measurement_ids,
          });
          close();
          await refresh();
          toast('Client IPC submitted for review');
        } catch (error) {
          ipcForm.querySelector('.form-error').textContent = error.message;
          event.submitter.disabled = false;
        }
      };
    });
    document.querySelectorAll('[data-open-ipc]').forEach(
      (button) =>
        (button.onclick = () => {
          const certificate = certificates.find((row) => row.id === button.dataset.openIpc);
          const events = (records.client_certificate_events || []).filter(
            (event) => event.certificate_id === certificate.id,
          );
          modal(
            `<div class="modal-header"><div><h2>${e(certificate.certificate_no)}</h2><p>${e(projects.find((project) => project.id === certificate.project_id)?.name)} · ${day(certificate.period_from)} to ${day(certificate.period_to)}</p></div><button type="button" data-close>×</button></div><div class="detail-body ipc-detail"><div class="report-title">${badge(certificate.status)}<strong>Net receivable ${cash(certificate.net_receivable)}</strong></div><div class="table-wrap"><table><thead><tr><th>Measurement</th><th>BOQ item</th><th>Quantity</th><th>Rate</th><th>Amount</th></tr></thead><tbody>${certificate.lines.map((line) => `<tr><td>${e(line.measurement_reference)}<small>${day(line.measurement_date)}</small></td><td>${e(line.item_no)} · ${e(line.description)}</td><td>${formatQuantity(line.quantity)} ${e(line.unit)}</td><td>${cash(line.rate)}</td><td>${cash(line.amount)}</td></tr>`).join('')}</tbody></table></div><dl class="ipc-totals"><dt>Gross work</dt><dd>${cash(certificate.gross_work)}</dd><dt>Retention (${e(certificate.retention_rate)}%)</dt><dd>− ${cash(certificate.retention_amount)}</dd><dt>Advance recovery</dt><dd>− ${cash(certificate.advance_recovery)}</dd><dt>Other deductions</dt><dd>− ${cash(certificate.other_deductions)}</dd><dt>Tax (${e(certificate.tax_rate)}%)</dt><dd>+ ${cash(certificate.tax_amount)}</dd><dt>Net receivable</dt><dd><strong>${cash(certificate.net_receivable)}</strong></dd></dl><p>${e(certificate.note)}</p>${certificate.review_note ? `<p class="summary-note"><b>Review:</b> ${e(certificate.review_note)} · ${e(certificate.reviewed_by_name)}</p>` : ''}<h3>Certificate history</h3>${events.map((event) => `<p>${e(event.action)} · ${e(event.actor_name)} · ${day(event.created_at)}</p>`).join('')}</div>`,
          );
        }),
    );
    document.querySelectorAll('[data-review-ipc]').forEach(
      (button) =>
        (button.onclick = async () => {
          const [id, status] = button.dataset.reviewIpc.split(':');
          const review_note = prompt(
            status === 'Rejected' ? 'Enter rejection reason:' : 'Approval note (optional):',
          );
          if (status === 'Rejected' && !review_note) return;
          button.disabled = true;
          try {
            await api('project-controls/client-certificates/' + id, 'PATCH', {
              status,
              review_note: review_note || '',
            });
            await refresh();
            toast('Client IPC ' + status.toLowerCase());
          } catch (error) {
            toast(error.message);
            button.disabled = false;
          }
        }),
    );
  }
  const assignedSections = records.can_view_values
    ? records.cost_codes.filter((c) => c.subcontractor_name)
    : [];
  if (assignedSections.length) {
    document
      .querySelector('.content .footer')
      ?.insertAdjacentHTML(
        'beforebegin',
        `<section class="card control-card"><div class="card-head"><div><h2>BOQ section subcontractors</h2><p>Section packages assigned during BOQ import</p></div></div><div class="table-wrap"><table><thead><tr><th>Section</th><th>Project</th><th>Subcontractor</th><th>PAN / VAT</th><th>Items</th><th>Section value</th></tr></thead><tbody>${assignedSections.map((c) => `<tr><td><strong>${e(c.code)} · ${e(c.name)}</strong></td><td>${e(projects.find((p) => p.id === c.project_id)?.name)}</td><td>${e(c.subcontractor_name)}</td><td>${e(c.subcontractor_pan || '—')}</td><td>${records.boq_items.filter((i) => i.cost_code_id === c.id).length}</td><td>${cash(c.budget)}</td></tr>`).join('')}</tbody></table></div></section>`,
      );
  }
  if (records.can_manage && records.can_view_values) {
    document
      .querySelector('.page-heading .actions')
      ?.insertAdjacentHTML(
        'afterbegin',
        '<button class="btn secondary" id="import-boq">Import Excel BOQ</button>',
      );
    document.querySelector('#import-boq')?.addEventListener('click', () => {
      modal(
        `<form id="boq-upload"><div class="modal-header"><h2>Import BOQ from Excel</h2><button type="button" data-close>×</button></div><div class="form-grid">${projectSelect('project_id')}<label class="field wide">Excel BOQ (.xlsx)<input name="file" type="file" accept=".xlsx,.xls" required></label><div class="summary-note wide">For legacy .xls files such as your Durbar Marg sample, open the file in Excel and use Save As → Excel Workbook (.xlsx). The importer reads the first sheet and detects Description, Unit, Quantity, Rate and Amount columns.</div></div><p class="form-error"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">Preview sections</button></div></form>`,
      );
      document.querySelector('#boq-upload').onsubmit = async (ev) => {
        ev.preventDefault();
        const button = ev.submitter,
          file = ev.target.elements.file.files[0],
          projectId = ev.target.elements.project_id.value;
        button.disabled = true;
        try {
          if (file.size > 5000000) throw Error('Choose an Excel file smaller than 5 MB.');
          const content = await new Promise((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(reader.result);
              reader.onerror = () => reject(Error('Could not read this file'));
              reader.readAsDataURL(file);
            }),
            preview = await api('project-controls/import-preview', 'POST', {
              filename: file.name,
              content,
            });
          modal(
            `<form id="boq-import"><div class="modal-header"><h2>Review ${e(preview.sheet)} import</h2><button type="button" data-close>×</button></div><div class="summary-note">${preview.sections.length} sections · ${preview.items.length} measurable items · ${cash(preview.total)} · ${preview.ignored_rows} heading, narrative or subtotal rows ignored.</div><div class="table-wrap"><table><thead><tr><th>Section</th><th>Items</th><th>Assign subcontractor</th><th>PAN / VAT</th></tr></thead><tbody>${preview.sections.map((s) => `<tr data-import-section="${e(s.key)}"><td><strong>${e(s.code)} · ${e(s.name)}</strong><small>Source row ${e(s.source_row)}</small></td><td>${preview.items.filter((i) => i.section_key === s.key).length}</td><td><input name="subcontractor_name" maxlength="200" placeholder="Optional"></td><td><input name="subcontractor_pan" maxlength="50" placeholder="Optional"></td></tr>`).join('')}</tbody></table></div><p class="form-error"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">Import BOQ</button></div></form>`,
          );
          document.querySelector('#boq-import').onsubmit = async (submit) => {
            submit.preventDefault();
            submit.submitter.disabled = true;
            try {
              const sections = preview.sections.map((s) => {
                const row = document.querySelector(`[data-import-section="${s.key}"]`);
                return {
                  ...s,
                  subcontractor_name: row.querySelector('[name="subcontractor_name"]').value,
                  subcontractor_pan: row.querySelector('[name="subcontractor_pan"]').value,
                };
              });
              await api('project-controls/bulk-import', 'POST', {
                project_id: projectId,
                filename: preview.filename,
                sections,
                items: preview.items,
              });
              close();
              await refresh();
              toast(`${preview.items.length} BOQ items imported`);
            } catch (err) {
              document.querySelector('#boq-import .form-error').textContent = err.message;
              submit.submitter.disabled = false;
            }
          };
        } catch (err) {
          ev.target.querySelector('.form-error').textContent = err.message;
          button.disabled = false;
        }
      };
    });
  }
  const variations = records.variations || [],
    variationRows = [...variations]
      .sort((a, b) => day(b.submitted_date).localeCompare(day(a.submitted_date)))
      .map(
        (v) =>
          `<tr data-record-id="${e(v.id)}"><td><strong>${e(v.variation_no)} · ${e(v.title)}</strong><small>${e(projects.find((p) => p.id === v.project_id)?.name)}</small></td><td>${e(v.reason)}<small>${e(v.description)}</small></td>${records.can_view_values ? `<td>${cash(v.cost_impact)}</td>` : ''}<td>${e(v.time_impact_days)} days</td><td>${badge(v.status)}<small>By ${e(v.submitted_by_name)}</small></td><td>${v.status === 'Pending' && records.can_approve && user?.id && canReviewSubmission(user, v.submitted_by) ? `<button class="linkbutton" data-review-variation="${v.id}:Approved">Approve</button> <button class="linkbutton" data-review-variation="${v.id}:Rejected">Reject</button>` : e(v.reviewed_by_name || 'Awaiting review')}</td></tr>`,
      )
      .join('');
  const variationCard = `<section class="card control-card"><div class="card-head"><div><h2>Variations & change orders</h2><p>Scope, contract value and completion-time changes</p></div>${records.can_manage ? '<button class="btn" id="new-variation">+ Submit variation</button>' : ''}</div><div class="table-wrap"><table><thead><tr><th>Variation / project</th><th>Reason / scope</th>${records.can_view_values ? '<th>Cost impact</th>' : ''}<th>Time impact</th><th>Status</th><th>Review</th></tr></thead><tbody>${variationRows || '<tr><td colspan="6" class="empty">No variations submitted.</td></tr>'}</tbody></table></div></section>`;
  document.querySelector('.content .footer')?.insertAdjacentHTML('beforebegin', variationCard);
  const orders = records.subcontract_orders || [],
    claims = records.subcontract_claims || [];
  if (records.can_view_subcontract_values) {
    const orderRows = orders
      .map((o) => {
        const approved = claims
          .filter((c) => c.subcontract_order_id === o.id && c.status === 'Approved')
          .reduce((n, c) => n + Number(c.gross_amount), 0);
        return `<tr><td><strong>${e(o.work_order_no)} · ${e(o.subcontractor_name)}</strong><small>${e(o.contract_type || 'Labour only')} · PAN ${e(o.subcontractor_pan || '—')} · ${e(projects.find((p) => p.id === o.project_id)?.name)}</small></td><td>${e(o.scope)}<small>${day(o.start_date)} to ${day(o.end_date)}</small><small>Materials: ${e(o.material_responsibility || 'Not specified')}</small></td><td>${cash(o.contract_value)}<small>${cash(approved)} certified</small></td><td>${e(o.retention_rate)}%<small>Advance ${cash(o.advance_amount)}</small></td><td>${badge(o.status)}</td><td>${o.status === 'Active' && records.can_measure ? `<button class="linkbutton" data-new-subclaim="${o.id}">Add RA bill</button>` : ''}</td></tr>`;
      })
      .join('');
    const claimRows = [...claims]
      .sort((a, b) => day(b.period_end).localeCompare(day(a.period_end)))
      .map((c) => {
        const o = orders.find((x) => x.id === c.subcontract_order_id);
        return `<tr data-record-id="${e(c.id)}"><td><strong>${e(c.claim_no)}</strong><small>${day(c.period_end)} · ${e(o?.subcontractor_name)}</small></td><td>${e(c.work_description)}</td><td>${cash(c.gross_amount)}<small>Retention ${cash(c.retention_amount)} · Advance ${cash(c.advance_recovery)} · TDS ${cash(c.tds_amount)}</small></td><td><strong>${cash(c.net_payable)}</strong></td><td>${badge(c.status)}<small>By ${e(c.submitted_by_name)}</small></td><td>${c.status === 'Pending' && records.can_approve && user?.id && canReviewSubmission(user, c.submitted_by) ? `<button class="linkbutton" data-review-subclaim="${c.id}:Approved">Approve</button> <button class="linkbutton" data-review-subclaim="${c.id}:Rejected">Reject</button>` : e(c.reviewed_by_name || 'Awaiting review')}</td></tr>`;
      })
      .join('');
    const card = `<section class="card control-card"><div class="card-head"><div><h2>Subcontract work orders & RA bills</h2><p>Contract value, retention, advance recovery, TDS and certified payable</p></div>${records.can_manage ? '<button class="btn" id="new-subcontract">+ Work order</button>' : ''}</div><div class="table-wrap"><table><thead><tr><th>Work order / subcontractor</th><th>Scope / period</th><th>Contract / certified</th><th>Retention / advance</th><th>Status</th><th></th></tr></thead><tbody>${orderRows || '<tr><td colspan="6" class="empty">No subcontract work orders.</td></tr>'}</tbody></table></div><div class="card-head"><div><h2>Running-account bills</h2></div></div><div class="table-wrap"><table><thead><tr><th>Claim / period</th><th>Work certified</th><th>Gross / deductions</th><th>Net payable</th><th>Status</th><th>Review</th></tr></thead><tbody>${claimRows || '<tr><td colspan="6" class="empty">No subcontract claims submitted.</td></tr>'}</tbody></table></div></section>`;
    document.querySelector('.content .footer')?.insertAdjacentHTML('beforebegin', card);
  }
  const subWorkers = records.subcontract_workers || [],
    subAttendance = records.subcontract_attendance || [],
    subMeasurements = records.subcontract_measurements || [],
    subMaterials = records.subcontract_material_issues || [],
    itemName = (id) => {
      const item = (records.boq_items || []).find((entry) => entry.id === id);
      return item ? item.item_no + ' · ' + item.description : 'BOQ item';
    },
    orderName = (id) => {
      const order = orders.find((entry) => entry.id === id);
      return order ? order.work_order_no + ' · ' + order.subcontractor_name : 'Subcontract';
    },
    operationalOrderRows = orders
      .filter((order) => order.status === 'Active')
      .map(
        (order) =>
          `<tr><td><strong>${e(orderName(order.id))}</strong><small>${e(order.contract_type || 'Labour only')} · ${e(projects.find((project) => project.id === order.project_id)?.name)}</small></td><td>${e(order.scope)}<small>Materials: ${e(order.material_responsibility || 'Not specified')}</small></td><td>${records.can_manage_subcontract_workers ? `<button class="linkbutton" data-new-subworker="${order.id}">Add worker</button> ` : ''}${records.can_measure ? `<button class="linkbutton" data-new-submeasurement="${order.id}">Measure work</button>` : ''}</td></tr>`,
      )
      .join(''),
    workerRows = subWorkers
      .map((worker) => {
        const days = subAttendance.filter(
          (entry) => entry.worker_id === worker.id && entry.attendance_status !== 'Absent',
        ).length;
        return `<tr><td><strong>${e(worker.worker_code)} · ${e(worker.name)}</strong><small>${e(worker.trade)}</small></td><td>${e(orderName(worker.subcontract_order_id))}</td><td>${worker.safety_inducted ? 'Inducted' : 'Pending induction'}<small>${worker.ppe_issued ? 'PPE issued' : 'PPE pending'}</small></td><td>${days} day(s)<small>Joined ${day(worker.joined_date)}</small></td><td>${badge(worker.status)}</td><td>${worker.status === 'Active' ? `${records.can_record_subcontract_attendance ? `<button class="linkbutton" data-subattendance="${worker.id}">Attendance</button> ` : ''}${records.can_manage_subcontract_workers ? `<button class="linkbutton" data-release-subworker="${worker.id}">Release</button>` : ''}` : ''}</td></tr>`;
      })
      .join(''),
    measurementRows = [...subMeasurements]
      .sort((a, b) => day(b.measurement_date).localeCompare(day(a.measurement_date)))
      .map(
        (measurement) =>
          `<tr><td><strong>${e(measurement.reference)}</strong><small>${day(measurement.measurement_date)} · ${e(measurement.location)}</small></td><td>${e(orderName(measurement.subcontract_order_id))}<small>${e(itemName(measurement.boq_item_id))}</small></td><td>${formatQuantity(measurement.quantity)}${records.can_view_subcontract_values ? `<small>${cash(measurement.amount)}</small>` : ''}</td><td>${badge(measurement.status)}<small>${e(measurement.submitted_by_name)}</small></td><td>${measurement.status === 'Pending' && records.can_approve && canReviewSubmission(user, measurement.submitted_by) ? `<button class="linkbutton" data-review-submeasurement="${measurement.id}:Approved">Approve</button> <button class="linkbutton" data-review-submeasurement="${measurement.id}:Rejected">Reject</button>` : e(measurement.reviewed_by_name || 'Awaiting review')}</td></tr>`,
      )
      .join(''),
    materialRows = subMaterials
      .map((material) => {
        const tx = (records.subcontract_material_transactions || []).find(
          (entry) => entry.id === material.material_transaction_id,
        );
        return `<tr><td>${e(orderName(material.subcontract_order_id))}</td><td>${e(tx?.reference || material.material_transaction_id)}<small>${material.recoverable ? 'Recoverable from RA bill' : 'Company cost'}</small></td><td>${records.can_view_subcontract_values ? cash(material.recovery_amount) : 'Restricted'}</td><td>${material.claim_id ? 'Included in RA bill' : 'Unclaimed'}</td></tr>`;
      })
      .join(''),
    operationCard = `<section class="card control-card"><div class="card-head"><div><h2>Subcontract workforce & progress</h2><p>Workers remain outside company payroll; attendance supports safety and productivity records.</p></div>${records.can_link_subcontract_materials ? '<button class="btn secondary" id="link-submaterial">Link material issue</button>' : ''}</div><div class="table-wrap"><table><thead><tr><th>Active package</th><th>Scope / responsibility</th><th>Site action</th></tr></thead><tbody>${operationalOrderRows || '<tr><td colspan="3" class="empty">No active subcontract packages.</td></tr>'}</tbody></table></div><div class="card-head"><div><h2>Subcontract worker muster</h2></div></div><div class="table-wrap"><table><thead><tr><th>Worker / trade</th><th>Work order</th><th>Safety</th><th>Attendance</th><th>Status</th><th></th></tr></thead><tbody>${workerRows || '<tr><td colspan="6" class="empty">No subcontract workers registered.</td></tr>'}</tbody></table></div>${subcontractAttendanceRegister(records, user)}<div class="card-head"><div><h2>Subcontract measurements</h2><p>Approved measured quantities are available for the next RA bill.</p></div></div><div class="table-wrap"><table><thead><tr><th>Reference / location</th><th>Work order / BOQ</th><th>Quantity / value</th><th>Status</th><th>Review</th></tr></thead><tbody>${measurementRows || '<tr><td colspan="5" class="empty">No subcontract progress measured.</td></tr>'}</tbody></table></div><div class="card-head"><div><h2>Company materials issued to subcontractors</h2></div></div><div class="table-wrap"><table><thead><tr><th>Work order</th><th>Issue / responsibility</th><th>Recovery</th><th>Claim status</th></tr></thead><tbody>${materialRows || '<tr><td colspan="4" class="empty">No company material issues linked.</td></tr>'}</tbody></table></div></section>`;
  document.querySelector('.content .footer')?.insertAdjacentHTML('beforebegin', operationCard);
  document
    .querySelector('#new-cost-code')
    ?.addEventListener('click', () =>
      form(
        'Add project cost code',
        projectSelect('project_id') +
          '<p class="accounts-note wide">Code is assigned automatically when saved (WP-0001, WP-0002…). Existing and imported codes are preserved.</p><label class="field">Work section<input name="name" required placeholder="Reinforced concrete"></label><label class="field">Parent code<input name="parent_code" placeholder="Optional"></label>' +
          (records.can_view_values
            ? '<label class="field">Control budget (NPR)<input name="budget" type="number" min="0" step="0.01" value="0"></label>'
            : ''),
        'project-controls/cost-codes',
        'Cost code added',
      ),
    );
  document.querySelector('#new-boq-item')?.addEventListener('click', () => {
    form(
      'Add BOQ item',
      projectSelect('project_id') +
        '<label class="field">Cost code<select name="cost_code_id" required><option value="">Select cost code</option>' +
        records.cost_codes
          .map(
            (c) =>
              `<option value="${c.id}" data-project="${c.project_id}">${e(c.code)} · ${e(c.name)}</option>`,
          )
          .join('') +
        '</select></label><label class="field">Item number<input name="item_no" required></label><label class="field wide">Description<input name="description" required></label><label class="field">Unit<input name="unit" required placeholder="m³, m, kg, item"></label><label class="field">Contract quantity<input name="contract_quantity" type="number" min="0.001" step="0.001" required></label><label class="field">Revised quantity<input name="revised_quantity" type="number" min="0.001" step="0.001"></label>' +
        '<label class="field">Opening quantity<input name="opening_quantity" type="number" min="0" step="0.001"><small>Work completed before measurements were entered in the app.</small></label>' +
        (records.can_view_values
          ? '<label class="field">Contract rate (NPR)<input name="rate" type="number" min="0" step="0.01" required></label>'
          : ''),
      'project-controls/boq-items',
      'BOQ item added',
    );
    const project = document.querySelector('[name="project_id"]'),
      code = document.querySelector('[name="cost_code_id"]'),
      filter = () =>
        [...code.options].forEach((o, i) => {
          if (i) o.hidden = o.dataset.project !== project.value;
        });
    project.onchange = () => {
      code.value = '';
      filter();
    };
    filter();
  });
  document.querySelectorAll('[data-boq-opening]').forEach((button) => {
    button.onclick = () => {
      const item = records.boq_items.find((row) => row.id === button.dataset.boqOpening);
      form(
        'Opening BOQ quantity',
        `<p class="wide"><strong>${e(item.item_no)} · ${e(item.description)}</strong><br>Revised quantity ${formatQuantity(item.revised_quantity, 3)} ${e(item.unit)}</p><label class="field wide">Opening quantity<input name="opening_quantity" type="number" min="0" max="${e(item.revised_quantity)}" step="0.001" value="${e(item.opening_quantity ?? 0)}" required><small>Enter the work completed outside the app before the measurements recorded here. This quantity reduces the remaining BOQ balance.</small></label>`,
        'project-controls/boq-items/' + item.id,
        'Opening quantity saved',
        'PATCH',
      );
    };
  });
  const openMeasurement = (id) => {
    const available = records.boq_items.filter((i) => !id || i.id === id);
    form(
      'Record measured work',
      '<label class="field">BOQ item<select name="boq_item_id" required><option value="">Select item</option>' +
        available
          .map(
            (i) =>
              `<option value="${i.id}" ${i.id === id ? 'selected' : ''}>${e(i.item_no)} · ${e(i.description)} · ${e(projects.find((p) => p.id === i.project_id)?.name)}</option>`,
          )
          .join('') +
        '</select></label><label class="field">Measurement date<input name="measurement_date" type="date" value="' +
        new Date().toISOString().slice(0, 10) +
        '" required></label><label class="field">Measurement reference<input name="reference" required placeholder="MB-001"></label><label class="field">Measured quantity<input name="quantity" type="number" min="0.001" step="0.001" required></label><label class="field wide">Chainage / floor / location<input name="location"></label><label class="field wide">Measurement notes<textarea name="notes" rows="3"></textarea></label>',
      'project-controls/measurements',
      'Measurement submitted',
    );
  };
  document.querySelector('#new-measurement')?.addEventListener('click', () => openMeasurement());
  document
    .querySelectorAll('[data-measure]')
    .forEach((b) => (b.onclick = () => openMeasurement(b.dataset.measure)));
  document.querySelectorAll('[data-review-measurement]').forEach(
    (b) =>
      (b.onclick = async () => {
        const [id, status] = b.dataset.reviewMeasurement.split(':');
        b.disabled = true;
        try {
          await api('project-controls/measurements/' + id, 'PATCH', { status });
          await refresh();
          toast('Measurement ' + status.toLowerCase());
        } catch (err) {
          toast(err.message);
          b.disabled = false;
        }
      }),
  );
  document.querySelector('#new-variation')?.addEventListener('click', () => {
    form(
      'Submit variation / change order',
      projectSelect('project_id') +
        '<label class="field">Cost code<select name="cost_code_id"><option value="">General / unallocated</option>' +
        records.cost_codes
          .map(
            (c) =>
              `<option value="${c.id}" data-project="${c.project_id}">${e(c.code)} · ${e(c.name)}</option>`,
          )
          .join('') +
        '</select></label><label class="field">Variation number<input name="variation_no" required placeholder="VO-001"></label><label class="field">Submitted date<input name="submitted_date" type="date" value="' +
        new Date().toISOString().slice(0, 10) +
        '" required></label><label class="field wide">Title<input name="title" required></label><label class="field wide">Reason / instruction<input name="reason" required placeholder="Client instruction, unforeseen condition, design change…"></label><label class="field wide">Detailed scope change<textarea name="description" rows="3"></textarea></label>' +
        (records.can_view_values
          ? '<label class="field">Cost impact (NPR)<input name="cost_impact" type="number" min="0" step="0.01" value="0"></label>'
          : '') +
        '<label class="field">Time impact (days)<input name="time_impact_days" type="number" min="0" step="1" value="0" required></label>',
      'project-controls/variations',
      'Variation submitted',
    );
    const project = document.querySelector('[name="project_id"]'),
      code = document.querySelector('[name="cost_code_id"]'),
      filter = () =>
        [...code.options].forEach((o, i) => {
          if (i) o.hidden = o.dataset.project !== project.value;
        });
    project.onchange = () => {
      code.value = '';
      filter();
    };
    filter();
  });
  document.querySelectorAll('[data-review-variation]').forEach(
    (b) =>
      (b.onclick = async () => {
        const [id, status] = b.dataset.reviewVariation.split(':');
        b.disabled = true;
        try {
          await api('project-controls/variations/' + id, 'PATCH', { status });
          await refresh();
          toast('Variation ' + status.toLowerCase());
        } catch (err) {
          toast(err.message);
          b.disabled = false;
        }
      }),
  );
  document
    .querySelector('#new-subcontract')
    ?.addEventListener('click', () =>
      form(
        'Create subcontract work order',
        projectSelect('project_id') +
          '<label class="field">Work order number<input name="work_order_no" required placeholder="SC-WO-001"></label><label class="field">Subcontractor name<input name="subcontractor_name" required></label><label class="field">PAN / VAT number<input name="subcontractor_pan"></label><label class="field">Contract type<select name="contract_type" required><option>Labour only</option><option>Labour and material</option><option>Hybrid</option></select></label><label class="field wide">Scope of work<textarea name="scope" rows="3" required></textarea></label><label class="field wide">Material responsibility<textarea name="material_responsibility" rows="2" placeholder="Company supplies cement and steel; subcontractor supplies consumables"></textarea></label><label class="field wide">Equipment responsibility<textarea name="equipment_responsibility" rows="2" placeholder="Specify company and subcontractor equipment"></textarea></label><label class="field wide">Safety and onboarding requirements<textarea name="safety_requirements" rows="2"></textarea></label><label class="field">Start date<input name="start_date" type="date" required></label><label class="field">Completion date<input name="end_date" type="date" required></label><label class="field">Contract value (NPR)<input name="contract_value" type="number" min="0.01" step="0.01" required></label><label class="field">Retention (%)<input name="retention_rate" type="number" min="0" max="100" step="0.001" value="5" required></label><label class="field">Mobilisation advance (NPR)<input name="advance_amount" type="number" min="0" step="0.01" value="0" required></label>',
        'project-controls/subcontract-orders',
        'Subcontract work order created',
      ),
    );
  document.querySelectorAll('[data-new-subworker]').forEach(
    (button) =>
      (button.onclick = () => {
        const order = orders.find((entry) => entry.id === button.dataset.newSubworker);
        form(
          'Register subcontract worker',
          `<input type="hidden" name="subcontract_order_id" value="${e(order.id)}"><div class="summary-note wide">${e(orderName(order.id))} · Attendance is for safety and productivity only and will not create company payroll.</div><label class="field">Worker code<input name="worker_code" required maxlength="100"></label><label class="field">Worker name<input name="name" required maxlength="200"></label><label class="field">Trade / skill<input name="trade" required maxlength="150"></label><label class="field">Phone<input name="phone" maxlength="50"></label><label class="field">Identity reference<input name="identity_reference" maxlength="100"></label><label class="field">Emergency contact<input name="emergency_contact" maxlength="200"></label><label class="field">Joining date<input name="joined_date" type="date" value="${new Date().toISOString().slice(0, 10)}" required></label><label class="field checkbox-field"><input name="safety_inducted" type="checkbox"> Safety induction completed</label><label class="field checkbox-field"><input name="ppe_issued" type="checkbox"> PPE issued</label>`,
          'project-controls/subcontract-workers',
          'Subcontract worker registered',
        );
      }),
  );
  bindSubcontractAttendance({ records, form, modal, api, close, refresh, toast });
  document.querySelectorAll('[data-release-subworker]').forEach((button) => {
    button.onclick = () => {
      const worker = subWorkers.find((entry) => entry.id === button.dataset.releaseSubworker);
      modal(
        `<form id="release-subworker"><div class="modal-header"><h2>Release subcontract worker</h2><button type="button" data-close>×</button></div><div class="form-grid"><div class="summary-note wide">${e(worker.name)} will remain in historical attendance records.</div><label class="field">Release date<input name="released_date" type="date" value="${new Date().toISOString().slice(0, 10)}" required></label></div><p class="form-error"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn">Release</button></div></form>`,
      );
      document.querySelector('#release-subworker').onsubmit = async (event) => {
        event.preventDefault();
        try {
          await api('project-controls/subcontract-workers/' + worker.id, 'PATCH', {
            ...Object.fromEntries(new FormData(event.target)),
            status: 'Released',
          });
          close();
          await refresh();
          toast('Subcontract worker released');
        } catch (error) {
          event.target.querySelector('.form-error').textContent = error.message;
        }
      };
    };
  });
  document.querySelectorAll('[data-new-submeasurement]').forEach(
    (button) =>
      (button.onclick = () => {
        const order = orders.find((entry) => entry.id === button.dataset.newSubmeasurement),
          options = (records.boq_items || []).filter(
            (item) => item.project_id === order.project_id,
          );
        if (!options.length) return toast('Add a BOQ item before measuring subcontract work');
        form(
          'Measure subcontract progress',
          `<input type="hidden" name="subcontract_order_id" value="${e(order.id)}"><div class="summary-note wide">${e(orderName(order.id))} · This measurement requires approval before it can enter an RA bill.</div><label class="field wide">BOQ item<select name="boq_item_id" required>${options.map((item) => `<option value="${e(item.id)}">${e(item.item_no)} · ${e(item.description)} · balance ${formatQuantity(item.revised_quantity)} ${e(item.unit)}</option>`).join('')}</select></label><label class="field">Reference<input name="reference" required maxlength="100"></label><label class="field">Measurement date<input name="measurement_date" type="date" value="${new Date().toISOString().slice(0, 10)}" required></label><label class="field">Location<input name="location" required maxlength="300"></label><label class="field">Quantity<input name="quantity" type="number" min="0.001" step="0.001" required></label><label class="field">Agreed subcontract rate<input name="rate" type="number" min="0" step="0.01" required></label><label class="field wide">Measurement note<textarea name="note" rows="2" maxlength="1000"></textarea></label>`,
          'project-controls/subcontract-measurements',
          'Subcontract measurement submitted',
        );
      }),
  );
  document.querySelectorAll('[data-review-submeasurement]').forEach((button) => {
    button.onclick = async () => {
      const [id, status] = button.dataset.reviewSubmeasurement.split(':');
      button.disabled = true;
      try {
        await api('project-controls/subcontract-measurements/' + id, 'PATCH', { status });
        await refresh();
        toast('Subcontract measurement ' + status.toLowerCase());
      } catch (error) {
        toast(error.message, 'error');
        button.disabled = false;
      }
    };
  });
  document.querySelector('#link-submaterial')?.addEventListener('click', () => {
    const candidates = records.subcontract_material_candidates || [];
    if (!orders.length || !candidates.length)
      return toast('Create a subcontract and an unlinked material issue first');
    form(
      'Link company material issue',
      `<label class="field">Work order<select name="subcontract_order_id" required>${orders
        .filter((order) => order.status === 'Active')
        .map((order) => `<option value="${e(order.id)}">${e(orderName(order.id))}</option>`)
        .join(
          '',
        )}</select></label><label class="field wide">Material issue<select name="material_transaction_id" required>${candidates.map((transaction) => `<option value="${e(transaction.id)}">${day(transaction.transaction_date)} · ${e(transaction.reference)} · ${formatQuantity(transaction.quantity)} issued</option>`).join('')}</select></label><label class="field checkbox-field"><input name="recoverable" type="checkbox"> Recover value from subcontractor</label><label class="field">Recovery rate per unit<input name="recovery_rate" type="number" min="0" step="0.01" value="0" required></label><label class="field wide">Responsibility / recovery note<textarea name="note" rows="2" maxlength="1000"></textarea></label>`,
      'project-controls/subcontract-materials',
      'Material issue linked to subcontract',
    );
  });
  document.querySelectorAll('[data-new-subclaim]').forEach(
    (b) =>
      (b.onclick = () => {
        const o = orders.find((x) => x.id === b.dataset.newSubclaim);
        const used = new Set(
            (records.subcontract_claim_measurements || []).map((entry) => entry.measurement_id),
          ),
          availableMeasurements = subMeasurements.filter(
            (entry) =>
              entry.subcontract_order_id === o.id &&
              entry.status === 'Approved' &&
              !used.has(entry.id),
          ),
          pendingRecovery = subMaterials
            .filter(
              (entry) =>
                entry.subcontract_order_id === o.id && entry.recoverable && !entry.claim_id,
            )
            .reduce((sum, entry) => sum + Number(entry.recovery_amount), 0);
        form(
          'Submit subcontract RA bill',
          '<input type="hidden" name="subcontract_order_id" value="' +
            o.id +
            '"><label class="field">Work order<input value="' +
            e(o.work_order_no) +
            ' · ' +
            e(o.subcontractor_name) +
            '" disabled></label><label class="field">Claim number<input name="claim_no" required placeholder="RA-01"></label><label class="field">Period ending<input name="period_end" type="date" value="' +
            new Date().toISOString().slice(0, 10) +
            `" required></label><label class="field wide">Work completed / certified<textarea name="work_description" rows="3" required></textarea></label>${availableMeasurements.length ? `<fieldset class="field wide"><legend>Approved measurements to certify</legend>${availableMeasurements.map((measurement) => `<label class="checkbox-field"><input type="checkbox" name="measurement_ids" value="${e(measurement.id)}"> ${e(measurement.reference)} · ${e(itemName(measurement.boq_item_id))} · ${formatQuantity(measurement.quantity)} · ${cash(measurement.amount)}</label>`).join('')}</fieldset><p class="accounts-note wide">Select approved measurements to calculate gross value automatically. Leave all clear only for a legacy/manual certificate.</p>` : '<p class="summary-note wide">No unclaimed approved measurements. Enter a manual gross only for an authorized legacy adjustment.</p>'}<label class="field">Manual gross claim (NPR)<input name="gross_amount" type="number" min="0.01" step="0.01"></label><label class="field">Advance recovery (NPR)<input name="advance_recovery" type="number" min="0" step="0.01" value="0" required></label><label class="field">Material recovery (automatic)<input value="${cash(pendingRecovery)}" disabled></label><label class="field">Other deductions (NPR)<input name="other_deductions" type="number" min="0" step="0.01" value="0" required></label><label class="field">TDS rate (%)<input name="tds_rate" type="number" min="0" max="100" step="0.001" value="1.5" required></label>`,
          'project-controls/subcontract-claims',
          'RA bill submitted',
        );
      }),
  );
  document.querySelectorAll('[data-review-subclaim]').forEach(
    (b) =>
      (b.onclick = async () => {
        const [id, status] = b.dataset.reviewSubclaim.split(':');
        b.disabled = true;
        try {
          await api('project-controls/subcontract-claims/' + id, 'PATCH', { status });
          await refresh();
          toast('RA bill ' + status.toLowerCase());
        } catch (err) {
          toast(err.message);
          b.disabled = false;
        }
      }),
  );
  const sectionByHeading = {
    'BOQ section subcontractors': 'BOQ',
    'Client interim payment certificates': 'Client IPC',
    'Variations & change orders': 'Variations',
    'Subcontract work orders & RA bills': 'Subcontracts',
    'Subcontract workforce & progress': 'Subcontracts',
  };
  document.querySelectorAll('.control-card').forEach((section) => {
    if (section.dataset.controlSection) return;
    const heading = section.querySelector('h2')?.textContent.trim();
    if (sectionByHeading[heading]) section.dataset.controlSection = sectionByHeading[heading];
  });
  document.querySelectorAll('[data-controls-tab]').forEach((button) => {
    button.addEventListener('click', () => {
      activeControlSection = button.dataset.controlsTab;
      applyControlSection();
    });
  });
  document.querySelector('#controls-section-picker')?.addEventListener('change', (event) => {
    activeControlSection = event.target.value;
    applyControlSection();
  });
  applyControlSection();
}
