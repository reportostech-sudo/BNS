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

function repairCard(record, meterUnit) {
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
    ${record.status === 'Approved' ? `<div class="maintenance-record-section"><button type="button" class="btn secondary" data-maintenance-complete="${esc(record.id)}">Record completed repair</button></div>` : ''}
  </article>`;
}

export function maintenanceHistory(records, id, meterUnit) {
  return `<section class="equipment-detail-section"><h3>Maintenance requests and repairs</h3>${
    (records.equipment_maintenance_requests || [])
      .filter((r) => r.equipment_id === id)
      .map((record) => repairCard(record, meterUnit))
      .join('') || '<div class="empty">No maintenance requests recorded.</div>'
  }</section>`;
}
export function bindMaintenance({ machine, records, modal, api, can, close, refresh, toast }) {
  const open = (r) => {
    const complete = Boolean(r),
      today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kathmandu' });
    modal(
      `<form id="maintenance-form"><div class="modal-header"><h2>${complete ? 'Record maintenance completion' : 'Request maintenance'}</h2><button type="button" data-close>×</button></div><div class="form-grid">${complete ? `${input('Completed date', 'completed_date', 'date', today, 'required')}${input('Actual cost (NPR)', 'actual_cost', 'number', '', 'required min="0" step="0.01" max="' + esc(r.approved_amount) + '"')}${input('Workshop / mechanic', 'workshop', 'text', '', 'required')}${input('Invoice / receipt number', 'receipt_reference', 'text', '', 'required')}<label class="field wide">Work completed / parts replaced<textarea name="work_done" required maxlength="1500"></textarea></label>${input('Next service date', 'next_service_date', 'date')}${input('Next service meter', 'next_service_meter', 'number', '', 'min="0" step="0.01"')}<label class="field">Invoice photo<input name="invoice_photo" type="file" accept="image/jpeg,image/png,image/webp" capture="environment"><small>Maximum 3 MB</small></label>` : `${input('Request date', 'request_date', 'date', today, 'required')}<label class="field">Type<select name="maintenance_type"><option>Service</option><option>Repair</option><option>Breakdown</option><option>Inspection</option></select></label><label class="field">Urgency<select name="urgency"><option>Normal</option><option>Urgent</option><option>Stopped</option></select></label>${input('Estimated cost (NPR)', 'estimated_cost', 'number', '', 'required min="0" step="0.01"')}<label class="field wide">Problem / required service<textarea name="issue" required maxlength="1500"></textarea></label>`}</div><p class="form-error"></p><div class="modal-footer"><button class="btn">${complete ? 'Save completed repair' : 'Submit for approval'}</button></div></form>`,
    );
    const form = document.querySelector('#maintenance-form');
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
        const body = Object.fromEntries(new FormData(form));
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
        } else body.equipment_id = machine.id;
        await api(
          'site-resources/equipment-maintenance-requests' + (complete ? '/' + r.id : ''),
          complete ? 'PATCH' : 'POST',
          body,
        );
        close();
        await refresh();
        toast(complete ? 'Maintenance completion saved' : 'Maintenance requested');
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
