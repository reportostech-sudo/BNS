const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const date = (v) => String(v || '').slice(0, 10),
  cash = (v) => 'NPR ' + Number(v || 0).toLocaleString('en-IN');
const input = (label, name, type = 'text', value = '', extra = '') =>
  `<label class="field">${label}<input name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`;
export function maintenanceHistory(records, id) {
  return `<section class="equipment-detail-section"><h3>Maintenance requests and repairs</h3>${
    (records.equipment_maintenance_requests || [])
      .filter((r) => r.equipment_id === id)
      .map(
        (r) =>
          `<article class="pending-item"><strong>${esc(r.maintenance_type)} · ${esc(r.status)}</strong><p>${esc(r.issue)}</p><small>${date(r.request_date)} · ${esc(r.requested_by_name)} · ${esc(r.urgency)}</small><p>Estimate ${cash(r.estimated_cost)}${r.approved_amount != null ? ' · Approved ' + cash(r.approved_amount) : ''}</p>${r.reviewed_by_name ? `<small>Reviewed by ${esc(r.reviewed_by_name)} · ${esc(r.rejection_reason || '')}</small>` : ''}${r.status === 'Approved' ? `<button class="linkbutton" data-maintenance-complete="${r.id}">Record completed repair</button>` : ''}${r.status === 'Completed' ? `<p>${esc(r.work_done)} · ${esc(r.workshop)} · ${date(r.completed_date)}</p><small>Actual ${r.actual_cost != null ? cash(r.actual_cost) : 'Restricted'} · ${esc(r.receipt_reference)} · Next service ${date(r.next_service_date) || 'not set'} ${r.next_service_meter != null ? ' / meter ' + esc(r.next_service_meter) : ''}</small>${r.invoice_photo ? `<img tabindex="0" role="button" title="Click to view invoice" alt="Fuel invoice" style="max-width:180px;max-height:160px;object-fit:contain" src="data:${esc(r.invoice_photo.type)};base64,${esc(r.invoice_photo.data)}">` : ''}` : ''}</article>`,
      )
      .join('') || '<div class="empty">No maintenance requests recorded.</div>'
  }</section>`;
}
export function bindMaintenance({ machine, records, modal, api, close, refresh, toast }) {
  const open = (r) => {
    const complete = Boolean(r),
      today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kathmandu' });
    modal(
      `<form id="maintenance-form"><div class="modal-header"><h2>${complete ? 'Record maintenance completion' : 'Request maintenance'}</h2><button type="button" data-close>×</button></div><div class="form-grid">${complete ? `${input('Completed date', 'completed_date', 'date', today, 'required')}${input('Actual cost (NPR)', 'actual_cost', 'number', '', 'required min="0" step="0.01" max="' + esc(r.approved_amount) + '"')}${input('Workshop / mechanic', 'workshop', 'text', '', 'required')}${input('Invoice / receipt number', 'receipt_reference', 'text', '', 'required')}<label class="field wide">Work completed / parts replaced<textarea name="work_done" required maxlength="1500"></textarea></label>${input('Next service date', 'next_service_date', 'date')}${input('Next service meter', 'next_service_meter', 'number', '', 'min="0" step="0.01"')}<label class="field">Invoice photo<input name="invoice_photo" type="file" accept="image/jpeg,image/png,image/webp" capture="environment"><small>Maximum 3 MB</small></label>` : `${input('Request date', 'request_date', 'date', today, 'required')}<label class="field">Type<select name="maintenance_type"><option>Service</option><option>Repair</option><option>Breakdown</option><option>Inspection</option></select></label><label class="field">Urgency<select name="urgency"><option>Normal</option><option>Urgent</option><option>Stopped</option></select></label>${input('Estimated cost (NPR)', 'estimated_cost', 'number', '', 'required min="0" step="0.01"')}<label class="field wide">Problem / required service<textarea name="issue" required maxlength="1500"></textarea></label>`}</div><p class="form-error"></p><div class="modal-footer"><button class="btn">${complete ? 'Save completed repair' : 'Submit for approval'}</button></div></form>`,
    );
    const form = document.querySelector('#maintenance-form');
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
