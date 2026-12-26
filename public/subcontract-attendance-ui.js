import { workStageOptions } from './work-stage-selection.js';
import { canReviewSubmission } from './review-access.js';
import { escapeHtml as e, kathmanduToday, shortDate as day, statusBadge } from './ui-utils.js';

const endpoint = 'project-controls/subcontract-attendance';

export function subcontractAttendanceRegister(records, user) {
  const workers = new Map((records.subcontract_workers || []).map((row) => [row.id, row]));
  const orders = new Map((records.subcontract_orders || []).map((row) => [row.id, row]));
  const stages = new Map((records.subcontract_attendance_stages || []).map((row) => [row.id, row]));
  const rows = (records.subcontract_attendance || [])
    .slice()
    .sort((a, b) => day(b.work_date).localeCompare(day(a.work_date)))
    .map((row) => {
      const worker = workers.get(row.worker_id);
      const order = orders.get(row.subcontract_order_id);
      const status = row.verification_status || 'Pending';
      const canReview =
        status === 'Pending' &&
        records.can_verify_subcontract_attendance &&
        canReviewSubmission(user, row.created_by, row.updated_by);
      const canEdit =
        records.can_record_subcontract_attendance &&
        (status === 'Returned' || (status === 'Pending' && row.created_by === user?.id));
      const history = row.review_history?.entries || [];
      return `<tr data-subcontract-day="${e(day(row.work_date))}" data-subcontract-order="${e(row.subcontract_order_id)}" data-subcontract-status="${e(status)}">
      <td>${e(day(row.work_date))}<small>Recorded by ${e(row.created_by_name)}</small></td>
      <td><strong>${e(order?.subcontractor_name)}</strong><small>${e(order?.work_order_no)}</small></td>
      <td><strong>${e(worker?.name)}</strong><small>${e(worker?.worker_code)} · ${e(worker?.trade)}</small></td>
      <td>${e(row.attendance_status)}<small>${e(row.hours)} h + ${e(row.overtime_hours)} h overtime</small></td>
      <td><strong>${e(stages.get(row.milestone_id)?.title || row.work_description || 'Work not recorded')}</strong>
      ${row.milestone_id && row.work_description ? `<small>${e(row.work_description)}</small>` : ''}
      ${row.work_location ? `<small>${e(row.work_location)}</small>` : ''}</td>
      <td>${statusBadge(status)}${row.reviewed_by_name ? `<small>${e(row.reviewed_by_name)} · ${e(day(row.reviewed_at))}</small>` : ''}
      ${row.review_note ? `<small>${e(row.review_note)}</small>` : ''}
      ${
        history.length
          ? `<details><summary>Attendance history</summary><ul>${history
              .map(
                (entry) =>
                  `<li>${e({ verify: 'Verified', return: 'Returned', correct: 'Corrected' }[entry.action])} · ${e(entry.actor)} · ${e(day(entry.at))}${entry.note ? ': ' + e(entry.note) : ''}</li>`,
              )
              .join('')}</ul></details>`
          : ''
      }</td>
      <td>${canReview ? `<button type="button" class="linkbutton" data-review-subattendance="${e(row.id)}">Verify / return</button>` : ''}
      ${canEdit ? `<button type="button" class="linkbutton" data-correct-subattendance="${e(row.id)}">Edit attendance</button>` : ''}</td>
    </tr>`;
    });
  return `<section data-subcontract-attendance-register>
    <div class="card-head"><div><h2>Subcontract attendance register</h2><p>Review who worked for each contractor, on which stage and where.</p></div></div>
    <div class="filter-row">
      <label class="field">Work date<input type="date" data-attendance-filter="day"></label>
      <label class="field">Contractor / work order<select data-attendance-filter="order"><option value="">All work orders</option>${[
        ...orders.values(),
      ]
        .map(
          (order) =>
            `<option value="${e(order.id)}">${e(order.subcontractor_name)} · ${e(order.work_order_no)}</option>`,
        )
        .join('')}</select></label>
      <label class="field">Verification<select data-attendance-filter="status"><option value="">All statuses</option><option>Pending</option><option>Verified</option><option>Returned</option></select></label>
    </div>
    <div class="table-wrap"><table><thead><tr><th>Date</th><th>Contractor / order</th><th>Worker</th><th>Attendance</th><th>Work / location</th><th>Verification</th><th>Actions</th></tr></thead>
      <tbody>${rows.join('')}<tr data-subcontract-empty ${rows.length ? 'hidden' : ''}><td colspan="7" class="empty">No subcontract attendance matches.</td></tr></tbody></table></div>
  </section>`;
}

export function bindSubcontractAttendance({ records, form, modal, api, close, refresh, toast }) {
  const attendance = records.subcontract_attendance || [];
  const workers = records.subcontract_workers || [];
  const orders = records.subcontract_orders || [];
  const stages = records.subcontract_attendance_stages || [];
  const register = document.querySelector('[data-subcontract-attendance-register]');
  if (!register) return;
  const filters = [...register.querySelectorAll('[data-attendance-filter]')];
  function filter() {
    let visible = false;
    register.querySelectorAll('[data-subcontract-day]').forEach((row) => {
      row.hidden = filters.some(
        (field) =>
          field.value &&
          field.value !== row.getAttribute('data-subcontract-' + field.dataset.attendanceFilter),
      );
      if (!row.hidden) visible = true;
    });
    register.querySelector('[data-subcontract-empty]').hidden = visible;
  }
  filters.forEach((field) => {
    field.onchange = filter;
  });

  function openAttendance(worker, row) {
    const order = orders.find((entry) => entry.id === worker.subcontract_order_id);
    const workDate = row ? day(row.work_date) : kathmanduToday();
    const path = row ? endpoint + '/' + row.id : endpoint;
    const identification = row
      ? `<input type="hidden" name="action" value="correct"><input type="hidden" name="version" value="${e(row.version || 1)}">`
      : `<input type="hidden" name="worker_id" value="${e(worker.id)}">`;
    const workStages = stages.filter((stage) => stage.project_id === worker.project_id);
    const { stages: available, preferred } = workStageOptions(workStages, workDate, {
      selected: row?.milestone_id,
    });
    const selectedStage = row ? row.milestone_id : preferred.length === 1 ? preferred[0].id : '';
    form(
      row ? 'Edit subcontract attendance' : 'Record subcontract attendance',
      `${identification}
      <p class="summary-note wide">${e(worker.name)} · ${e(order?.subcontractor_name)} · ${e(order?.work_order_no)}</p>
      ${row ? `<p class="wide">Work date ${e(workDate)}</p>` : `<label class="field">Work date<input name="work_date" type="date" min="${e(day(worker.joined_date))}" max="${e(kathmanduToday())}" value="${e(workDate)}" required></label>`}
      <label class="field">Attendance<select name="attendance_status">${['Present', 'Half day', 'Absent'].map((label) => `<option ${label === row?.attendance_status ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
      <label class="field">Hours<input name="hours" type="number" min="0" max="24" step="0.01" value="${e(row?.hours ?? 8)}" required></label>
      <label class="field">Overtime hours<input name="overtime_hours" type="number" min="0" max="12" step="0.01" value="${e(row?.overtime_hours ?? 0)}" required></label>
      <label class="field">Work stage<select name="milestone_id"><option value="">No stage selected</option>${available
        .map(
          (stage) =>
            `<option value="${e(stage.id)}" ${stage.id === selectedStage ? 'selected' : ''}>${e(stage.title)}</option>`,
        )
        .join('')}</select></label>
      <label class="field">Work location<input name="work_location" maxlength="300" value="${e(row?.work_location)}"></label>
      <label class="field wide">Work performed<textarea name="work_description" rows="2" maxlength="1000">${e(row?.work_description)}</textarea></label>`,
      path,
      row ? 'Attendance updated for verification' : 'Subcontract attendance recorded',
      row ? 'PATCH' : 'POST',
    );
    const { elements } = document.querySelector('#control-form');
    const updateAbsent = () => {
      const absent = elements.attendance_status.value === 'Absent';
      for (const name of ['hours', 'overtime_hours', 'milestone_id'])
        elements[name].disabled = absent;
    };
    elements.attendance_status.onchange = updateAbsent;
    updateAbsent();
  }
  document.querySelectorAll('[data-subattendance]').forEach((button) => {
    button.onclick = () =>
      openAttendance(workers.find((row) => row.id === button.dataset.subattendance));
  });
  register.querySelectorAll('[data-correct-subattendance]').forEach((button) => {
    button.onclick = () => {
      const row = attendance.find((entry) => entry.id === button.dataset.correctSubattendance);
      openAttendance(
        workers.find((worker) => worker.id === row.worker_id),
        row,
      );
    };
  });
  register.querySelectorAll('[data-review-subattendance]').forEach((button) => {
    button.onclick = () => {
      const row = attendance.find((entry) => entry.id === button.dataset.reviewSubattendance);
      const worker = workers.find((entry) => entry.id === row.worker_id);
      const order = orders.find((entry) => entry.id === row.subcontract_order_id);
      const stage = stages.find((entry) => entry.id === row.milestone_id);
      modal(`<form id="review-subcontract-attendance"><div class="modal-header"><h2>Verify subcontract attendance</h2><button type="button" data-close aria-label="Close">×</button></div>
        <div class="form-grid"><div class="wide"><p>${e(worker?.name)} · ${e(order?.subcontractor_name)} · ${e(order?.work_order_no)}</p>
        <p>${e(day(row.work_date))} · ${e(row.attendance_status)} · ${e(row.hours)} h + ${e(row.overtime_hours)} h overtime</p>
        <p>${[stage?.title, row.work_location, row.work_description].filter(Boolean).map(e).join(' · ')}</p></div>
        <label class="field wide">Review note<textarea name="review_note" rows="3" maxlength="1000"></textarea><small>Enter a reason if returning the record.</small></label></div>
        <p class="form-error" role="alert"></p><div class="modal-footer"><button type="button" class="btn secondary" data-close>Cancel</button>
        <button class="btn secondary" value="return">Return for correction</button><button class="btn" value="verify">Verify attendance</button></div></form>`);
      const dialog = document.querySelector('#review-subcontract-attendance');
      dialog.onsubmit = async (event) => {
        event.preventDefault();
        const action = event.submitter.value;
        event.submitter.disabled = true;
        try {
          await api(endpoint + '/' + row.id, 'PATCH', {
            action,
            version: row.version || 1,
            review_note: dialog.elements.review_note.value,
          });
          close();
          await refresh();
          toast(
            action === 'verify'
              ? 'Subcontract attendance verified'
              : 'Attendance returned for correction',
          );
        } catch (error) {
          dialog.querySelector('.form-error').textContent = error.message;
          event.submitter.disabled = false;
        }
      };
    };
  });
}
