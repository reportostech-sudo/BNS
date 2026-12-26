import { addPartyLookup } from './party-picker.js';
const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const date = (v) => String(v || '').slice(0, 10),
  cash = (v) => 'NPR ' + Number(v || 0).toLocaleString('en-IN');
const input = (label, name, type = 'text', value = '', extra = '') =>
  `<label class="field">${label}<input name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`;
const fact = (label, value) => `<div><dt>${label}</dt><dd>${esc(value || '—')}</dd></div>`;
const statusTones = {
  Pending: 'Pending',
  Approved: 'Approved',
  Rejected: 'Rejected',
  Completed: 'Done',
};

function repairCard(record, meterUnit, claim) {
  const completed = record.status === 'Completed';
  const nextMeter =
    record.next_service_meter == null || record.next_service_meter === ''
      ? ''
      : Number(record.next_service_meter).toLocaleString('en-IN') +
        (meterUnit ? ' ' + meterUnit.toLowerCase() : '');
  return `<article class="maintenance-record">
    <header class="maintenance-record-heading">
      <h4>${esc(record.maintenance_type || 'Maintenance')}</h4>
      <span class="badge ${statusTones[record.status] || ''}">${esc(record.status)}</span>
    </header>
    <div class="maintenance-record-section">
      <h5>Reported issue</h5>
      <p>${esc(record.issue)}</p>
      <dl class="maintenance-record-facts">
        ${fact('Requested on', date(record.request_date))}
        ${fact('Requested by', record.requested_by_name)}
        ${fact('Urgency', record.urgency)}
        ${record.reviewed_by_name ? fact('Reviewed by', record.reviewed_by_name) : ''}
      </dl>
      ${record.rejection_reason ? `<h5>Rejection reason</h5><p>${esc(record.rejection_reason)}</p>` : ''}
    </div>
    <dl class="maintenance-record-facts maintenance-record-costs">
      ${fact('Estimated cost', record.estimated_cost == null ? '' : cash(record.estimated_cost))}
      ${record.approved_amount != null ? fact('Approved budget', cash(record.approved_amount)) : ''}
      ${completed ? fact('Actual cost', record.actual_cost == null ? 'Restricted' : cash(record.actual_cost)) : ''}
    </dl>
    ${
      completed
        ? `<div class="maintenance-record-section">
      <h5>Work completed</h5>
      <p>${esc(record.work_done)}</p>
      <dl class="maintenance-record-facts">
        ${fact('Workshop / mechanic', record.workshop)}
        ${fact('Completed on', date(record.completed_date))}
        ${fact('Receipt reference', record.receipt_reference)}
        ${fact('Next service date', date(record.next_service_date) || 'Not set')}
        ${nextMeter ? fact('Next service meter', nextMeter) : ''}
      </dl>
      ${
        record.invoice_photo
          ? `<button type="button" class="btn secondary maintenance-invoice" data-invoice-preview="Maintenance invoice">
        <img alt="" src="data:${esc(record.invoice_photo.type)};base64,${esc(record.invoice_photo.data)}">
        View maintenance invoice
      </button>`
          : ''
      }
    </div>`
        : ''
    }
    ${claim ? `<div class="maintenance-record-section"><button type="button" class="btn secondary" data-claim-open="${esc(claim.id)}">View insurance claim</button></div>` : ''}
    ${record.status === 'Approved' ? `<div class="maintenance-record-section"><button type="button" class="btn secondary" data-maintenance-complete="${esc(record.id)}">Record completed repair</button></div>` : ''}
  </article>`;
}

export function maintenanceHistory(records, id, meterUnit) {
  const claims = new Map(
    (records.equipment_insurance_claims || [])
      .filter((claim) => claim.maintenance_request_id)
      .map((claim) => [claim.maintenance_request_id, claim]),
  );
  return `<section class="equipment-detail-section"><h3>Maintenance requests and repairs</h3>${
    (records.equipment_maintenance_requests || [])
      .filter((r) => r.equipment_id === id)
      .map((record) => repairCard(record, meterUnit, claims.get(record.id)))
      .join('') || '<div class="empty">No maintenance requests recorded.</div>'
  }</section>`;
}
export function bindMaintenance({ machine, records, modal, api, can, close, refresh, toast }) {
  const open = (r) => {
    const complete = Boolean(r),
      today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kathmandu' });
    const canReport = !complete && records.can_report_insurance && machine.ownership === 'In-house';
    const insuranceFields = canReport
      ? `<label class="field wide"><span id="repair-incident-label">Did an accident or damage cause this request?</span>
          <select name="incident_type" aria-labelledby="repair-incident-label" aria-describedby="repair-incident-hint">
            <option value="">Select an answer</option>
            <option value="none">No</option>
            <option value="Accident">Yes, an accident</option>
            <option value="Damage">Yes, other damage</option>
            <option value="reported">Yes, already reported to the insurance register</option>
          </select>
          <small id="repair-incident-hint">Select Accident or Damage to open a new claim with this request.</small>
        </label>
        ${input('Incident date', 'incident_date', 'date', today, 'max="' + today + '"')}
        ${input('Incident location', 'incident_location', 'text', '', 'maxlength="250"')}
        ${input('Insurer filing deadline, if known', 'filing_deadline', 'date')}`
      : '';
    modal(
      `<form id="maintenance-form"><div class="modal-header"><h2>${complete ? 'Record maintenance completion' : 'Request maintenance'}</h2><button type="button" data-close>×</button></div><div class="form-grid">${complete ? `${input('Completed date', 'completed_date', 'date', today, 'required')}${input('Actual cost (NPR)', 'actual_cost', 'number', '', 'required min="0" step="0.01" max="' + esc(r.approved_amount) + '"')}${input('Workshop / mechanic', 'workshop', 'text', '', 'required')}${input('Invoice / receipt number', 'receipt_reference', 'text', '', 'required')}<label class="field wide">Work completed / parts replaced<textarea name="work_done" required maxlength="1500"></textarea></label>${input('Next service date', 'next_service_date', 'date')}${input('Next service meter', 'next_service_meter', 'number', '', 'min="0" step="0.01"')}<label class="field">Invoice photo<input name="invoice_photo" type="file" accept="image/jpeg,image/png,image/webp" capture="environment"><small>Maximum 3 MB</small></label>` : `${input('Request date', 'request_date', 'date', today, 'required')}<label class="field">Type<select name="maintenance_type"><option>Service</option><option>Repair</option><option>Breakdown</option><option>Inspection</option></select></label><label class="field">Urgency<select name="urgency"><option>Normal</option><option>Urgent</option><option>Stopped</option></select></label>${input('Estimated cost (NPR)', 'estimated_cost', 'number', '', 'required min="0" step="0.01"')}<label class="field wide">Problem / required service<textarea name="issue" required maxlength="1500"></textarea></label>${insuranceFields}`}</div><p class="form-error"></p><div class="modal-footer"><button class="btn">${complete ? 'Save completed repair' : 'Submit for approval'}</button></div></form>`,
    );
    const form = document.querySelector('#maintenance-form');
    if (canReport) {
      const { maintenance_type, incident_type, incident_date, incident_location, filing_deadline } =
        form.elements;
      const updateInsuranceFields = () => {
        incident_type.required = ['Repair', 'Breakdown'].includes(maintenance_type.value);
        const reporting = ['Accident', 'Damage'].includes(incident_type.value);
        for (const field of [incident_date, incident_location, filing_deadline]) {
          field.closest('label').hidden = !reporting;
          field.disabled = !reporting;
        }
        incident_date.required = incident_location.required = reporting;
      };
      maintenance_type.addEventListener('change', updateInsuranceFields);
      incident_type.addEventListener('change', updateInsuranceFields);
      updateInsuranceFields();
    }
    if (complete)
      addPartyLookup(form.elements.workshop, {
        api,
        canAdd: can?.('view:commerce') && can('manage:parties'),
      });
    form.dataset.draftRecord = r?.id || machine.id;
    form.onsubmit = async (event) => {
      event.preventDefault();
      event.submitter.disabled = true;
      try {
        let body = Object.fromEntries(new FormData(form));
        if (complete) {
          const photo = form.elements.invoice_photo.files[0];
          delete body.invoice_photo;
          if (photo) {
            if (photo.size > 3 * 1024 * 1024) throw Error('Photo must be under 3 MB');
            body.invoice_photo = {
              name: photo.name,
              data: await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(String(reader.result).split(',')[1]);
                reader.onerror = () => reject(Error('Cannot read photo'));
                reader.readAsDataURL(photo);
              }),
            };
          }
          body.status = 'Completed';
        } else {
          const { incident_type, incident_date, incident_location, filing_deadline, ...request } =
            body;
          body = { ...request, equipment_id: machine.id };
          if (['Accident', 'Damage'].includes(incident_type))
            body.insurance_incident = {
              incident_type,
              incident_date,
              incident_location,
              filing_deadline,
            };
        }
        const saved = await api(
          'site-resources/equipment-maintenance-requests' + (complete ? '/' + r.id : ''),
          complete ? 'PATCH' : 'POST',
          body,
        );
        close();
        await refresh();
        toast(
          saved.insurance_claim_id
            ? 'Maintenance requested and insurance claim opened'
            : complete
              ? 'Maintenance completion saved'
              : 'Maintenance requested',
        );
      } catch (error) {
        form.querySelector('.form-error').textContent = error.message;
        event.submitter.disabled = false;
      }
    };
  };
  document.querySelector('#request-maintenance')?.addEventListener('click', () => open());
  document
    .querySelectorAll('[data-maintenance-complete]')
    .forEach(
      (button) =>
        (button.onclick = () =>
          open(
            (records.equipment_maintenance_requests || []).find(
              (r) => r.id === button.dataset.maintenanceComplete,
            ),
          )),
    );
}
