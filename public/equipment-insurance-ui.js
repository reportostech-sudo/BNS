import { escapeHtml as e, formatNpr, kathmanduToday, shortDate, statusBadge } from './ui-utils.js';
import { newSubmissionId } from './field-drafts.js';

const statuses = [
  'To file',
  'Submitted',
  'Under review',
  'Approved',
  'Settled',
  'Rejected',
  'Not claimed',
];
const closed = new Set(['Settled', 'Rejected', 'Not claimed']);
const filed = new Set(['Submitted', 'Under review', 'Approved', 'Settled', 'Rejected']);
const ownedEquipment = (records) =>
  (records.equipment || []).filter((row) => row.ownership === 'In-house');
const field = (label, name, type, value, attributes = '') =>
  `<label class="field">${label}<input name="${name}" type="${type}" value="${e(value)}" ${attributes}></label>`;
const area = (label, name, value, attributes = '') =>
  `<label class="field wide">${label}<textarea name="${name}" rows="3" ${attributes}>${e(value)}</textarea></label>`;
const options = (values, selected) =>
  values
    .map((value) => `<option ${value === selected ? 'selected' : ''}>${e(value)}</option>`)
    .join('');
const openedFirst = (a, b) =>
  Number(closed.has(a.status)) - Number(closed.has(b.status)) ||
  (a.follow_up_date || '9999').localeCompare(b.follow_up_date || '9999') ||
  b.incident_date.localeCompare(a.incident_date);

export function insuranceClaimsPanel({ records, projects, machine, table }) {
  if (!records.can_report_insurance) return '';
  const claims = (records.equipment_insurance_claims || [])
    .filter((row) => !machine || row.equipment_id === machine.id)
    .sort(openedFirst);
  if (machine && machine.ownership !== 'In-house' && !claims.length) return '';
  const canReport = machine ? machine.ownership === 'In-house' : ownedEquipment(records).length > 0;
  const today = kathmanduToday();
  const rows = claims.map((claim) => {
    const overdue =
      !closed.has(claim.status) &&
      ((claim.status === 'To file' && claim.filing_deadline && claim.filing_deadline < today) ||
        (claim.follow_up_date && claim.follow_up_date < today));
    const location =
      claim.project_id === null
        ? 'Head Office'
        : projects.find((project) => project.id === claim.project_id)?.name || 'Assigned project';
    return `<tr data-record-id="${e(claim.id)}">
      <td data-label="Incident"><strong>${e(claim.incident_type)} · ${e(claim.incident_date)}</strong><small>${e(claim.incident_location)}</small></td>
      <td data-label="Vehicle"><strong>${e(claim.equipment_name)}</strong><small>${e(claim.registration)} · ${e(location)}</small></td>
      <td data-label="Claim">${statusBadge(claim.status, true)}${claim.claim_number ? `<small>${e(claim.claim_number)}</small>` : ''}</td>
      <td data-label="Follow-up"><strong>${e(claim.owner_name || 'Equipment team')}</strong>
        ${claim.follow_up_date ? `<small>Follow up ${e(claim.follow_up_date)}</small>` : ''}
        ${claim.status === 'To file' && claim.filing_deadline ? `<small>File by ${e(claim.filing_deadline)}</small>` : ''}
        ${overdue ? statusBadge('Overdue') : ''}</td>
      <td data-label="Action"><button type="button" class="linkbutton" data-claim-open="${e(claim.id)}">View claim</button></td>
    </tr>`;
  });
  const openCount = claims.filter((row) => !closed.has(row.status)).length;
  const heading = machine ? 'h3' : 'h2';
  return `<section data-insurance-claims class="${machine ? 'equipment-detail-section' : 'card equipment-request-panel'}">
    <div class="${machine ? 'equipment-tab-actions' : 'card-head'}">
      <div><${heading}>Insurance claims</${heading}><p>${openCount} open · ${claims.length - openCount} closed</p></div>
      ${canReport ? `<button type="button" class="btn secondary" data-report-incident="${e(machine?.id || '')}">Report accident or damage</button>` : ''}
    </div>
    ${table(['Incident', 'Vehicle', 'Claim', 'Follow-up', 'Action'], rows, 'No insurance claims recorded.', 'equipment-request-table equipment-claims-table')}
  </section>`;
}

export function bindInsuranceClaims({ root, records, api, modal, close, refresh, toast }) {
  if (!root) return;
  const endpoint = 'site-resources/equipment-insurance-claims';
  function save(form, send, message) {
    form.onsubmit = async (event) => {
      event.preventDefault();
      event.submitter.disabled = true;
      try {
        await send(Object.fromEntries(new FormData(form)));
      } catch (error) {
        form.querySelector('.form-error').textContent = error.message;
        event.submitter.disabled = false;
        return;
      }
      close();
      toast(message);
      await refresh();
    };
  }
  function report(id) {
    const vehicles = ownedEquipment(records);
    const today = kathmanduToday();
    modal(`<form id="insurance-incident-form">
      <div class="modal-header"><h2>Report accident or damage</h2><button type="button" data-close aria-label="Close">×</button></div>
      <div class="form-grid">
        <label class="field">Company vehicle or equipment<select name="equipment_id" required>${id ? '' : '<option value="">Select vehicle or equipment</option>'}${vehicles
          .map(
            (vehicle) =>
              `<option value="${e(vehicle.id)}" ${vehicle.id === id ? 'selected' : ''}>${e(vehicle.name)} · ${e(vehicle.registration)}</option>`,
          )
          .join('')}</select></label>
        <label class="field">Incident type<select name="incident_type">${options(['Accident', 'Damage', 'Theft', 'Other'])}</select></label>
        ${field('Incident date', 'incident_date', 'date', today, `required max="${today}"`)}
        ${field('Incident location', 'incident_location', 'text', '', 'required maxlength="250"')}
        ${field('Insurer filing deadline, if known', 'filing_deadline', 'date', '')}
        ${area('What happened and what was damaged?', 'description', '', 'required maxlength="3000"')}
        ${area('Police report, photo folder or repair estimate references', 'document_references', '', 'maxlength="2000"')}
      </div>
      <p class="form-error" role="alert"></p>
      <div class="modal-footer"><button class="btn secondary" type="button" data-close>Cancel</button><button class="btn">Save incident</button></div>
    </form>`);
    const submissionId = newSubmissionId();
    save(
      document.querySelector('#insurance-incident-form'),
      (body) => api(endpoint, 'POST', { ...body, submission_id: submissionId }),
      'Incident saved to insurance claims',
    );
  }
  function view(claim) {
    if (!claim) return;
    const actions = claim.can_manage
      ? `<div class="form-grid">
      <label class="field">Claim status<select name="status">${options(statuses, claim.status)}</select></label>
      ${field('Claim owner', 'owner_name', 'text', claim.owner_name, 'maxlength="150"')}
      ${field('Insurer', 'insurer', 'text', claim.insurer, 'maxlength="200"')}
      ${field('Policy number', 'policy_number', 'text', claim.policy_number, 'maxlength="150"')}
      ${field('Insurer filing deadline', 'filing_deadline', 'date', claim.filing_deadline)}
      ${field('Next follow-up date', 'follow_up_date', 'date', claim.follow_up_date)}
      ${field('Insurer claim number', 'claim_number', 'text', claim.claim_number, 'maxlength="150"')}
      ${field('Submitted to insurer on', 'submitted_date', 'date', claim.submitted_date)}
      ${field('Claim amount (NPR)', 'claimed_amount', 'number', claim.claimed_amount, 'min="0" step="0.01"')}
      ${field('Settlement amount received (NPR)', 'settlement_amount', 'number', claim.settlement_amount, 'min="0" step="0.01"')}
      ${field('Settlement date', 'settled_date', 'date', claim.settled_date)}
      ${area('Police report, photo folder or repair estimate references', 'document_references', claim.document_references, 'maxlength="2000"')}
      ${area('Follow-up note', 'note', '', 'maxlength="2000"')}
    </div>`
      : '';
    const fact = (label, value) => `<div><dt>${label}</dt><dd>${e(value || '—')}</dd></div>`;
    const updates = (claim.activity?.updates || []).slice().reverse();
    modal(`<form id="insurance-claim-form">
      <div class="modal-header"><div><h2>${e(claim.incident_type)} insurance claim</h2><p>${e(claim.equipment_name)} · ${e(claim.registration)}</p></div><button type="button" data-close aria-label="Close">×</button></div>
      <div class="detail-body">
        <dl class="equipment-facts">
          ${fact('Incident date', claim.incident_date)}
          ${fact('Incident location', claim.incident_location)}
          ${fact('Reported by', claim.reported_by_name)}
          ${!claim.can_manage ? fact('Status', claim.status) + fact('Claim owner', claim.owner_name || 'Equipment team') + fact('Next follow-up', claim.follow_up_date) : ''}
          ${claim.settlement_amount != null ? fact('Settlement received', formatNpr(claim.settlement_amount)) : ''}
        </dl>
        <p class="insurance-claim-note">${e(claim.description)}</p>
        ${!claim.can_manage && claim.document_references ? `<p class="insurance-claim-note">${e(claim.document_references)}</p>` : ''}
        ${actions}
        ${
          updates.length
            ? `<section><h3>Claim history</h3><ul class="insurance-claim-note">${updates
                .map(
                  (update) =>
                    `<li><strong>${e(update.status)}</strong> · ${e(shortDate(update.updated_at))} · ${e(update.updated_by_name)}${update.note ? `<div>${e(update.note)}</div>` : ''}</li>`,
                )
                .join('')}</ul></section>`
            : ''
        }
        <p class="form-error" role="alert"></p>
      </div>
      <div class="modal-footer"><button class="btn secondary" type="button" data-close>${claim.can_manage ? 'Cancel' : 'Close'}</button>${claim.can_manage ? '<button class="btn">Save claim update</button>' : ''}</div>
    </form>`);
    if (!claim.can_manage) return;
    const form = document.querySelector('#insurance-claim-form');
    function updateFields() {
      const status = form.elements.status.value;
      for (const [name, visible, required] of [
        ['owner_name', true, !closed.has(status)],
        ['follow_up_date', !closed.has(status), true],
        ['claim_number', filed.has(status), false],
        ['submitted_date', filed.has(status), true],
        ['insurer', true, filed.has(status)],
        ['settlement_amount', status === 'Settled', true],
        ['settled_date', status === 'Settled', true],
      ]) {
        const input = form.elements[name];
        input.closest('label').hidden = !visible;
        input.disabled = !visible;
        input.required = visible && required;
      }
      form.elements.note.required =
        status !== claim.status && ['Rejected', 'Not claimed'].includes(status);
    }
    form.elements.status.onchange = updateFields;
    updateFields();
    save(
      form,
      (body) => api(endpoint + '/' + claim.id, 'PATCH', { ...body, version: claim.version }),
      'Insurance claim updated',
    );
  }
  root.querySelectorAll('[data-report-incident]').forEach((button) => {
    button.onclick = () => report(button.dataset.reportIncident);
  });
  root.querySelectorAll('[data-claim-open]').forEach((button) => {
    button.onclick = () =>
      view(records.equipment_insurance_claims.find((row) => row.id === button.dataset.claimOpen));
  });
}
